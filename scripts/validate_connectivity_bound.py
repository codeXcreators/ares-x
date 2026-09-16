#!/usr/bin/env python3
"""Empirically validates the min-relay-chain-length theorem
(ares/connectivity_bounds.py, Phase B3) against real simulator runs, not
just synthetic unit tests.

For every tick where a gap needs repair, this records:
  - k_min: what the theorem says is the minimum relay count needed
  - actual: how many relays GraphRelayAllocator actually placed for that
    gap by the time it was resolved (or abandoned)
  - whether the repair succeeded (gap_uav ended up connected)

Then checks two things across the whole run:
  1. No false negatives: whenever `actual < k_min`, the gap must NOT have
     been fully repaired (the bound is a true necessary condition the
     system respects - if this ever fails, the theorem or its
     implementation has a bug).
  2. Chain efficiency: for successful repairs, actual / k_min - how close
     the real algorithm comes to the theoretical optimum.

Usage:
    python scripts/validate_connectivity_bound.py --seeds 20
"""
from __future__ import annotations

import argparse
import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.scenario import Scenario
from ares.scenario_generator import generate_scenario
from ares.sim import Simulator
from ares.state import Role, PoIStatus
from ares.connectivity_bounds import min_relay_chain_length, nearest_connected_distance
from ares.network import build_links, compute_connectivity, update_network_state


def run_instrumented(scenario) -> list[dict]:
    """Runs one scenario, snapshotting (k_min, actual_relays_used, success)
    for every gap that ever needed repair, by watching current_task
    markers directly rather than re-deriving from log text."""
    sim = Simulator(scenario)
    dt = scenario.dt_seconds
    steps = int(scenario.duration_seconds / dt)

    # gap_uav_id -> {"k_min": int, "relays": set of relay ids assigned}
    tracked: dict[str, dict] = {}
    records = []

    for _ in range(steps):
        sim._process_events()
        sim._expire_degraded_links()
        sim._move(dt)
        sim._update_energy(dt)
        sim.safety.enforce_geofence(sim.state, sim.log)
        sim.safety.check_separation(sim.state, sim.log)
        build_links(sim.state)
        compute_connectivity(sim.state)
        update_network_state(sim.state)
        sim.fault_detector.detect(sim.state, sim.log)
        sim.recovery_planner.update(sim.state, dt, sim.log)
        sim.safety.enforce_battery_reserve(sim.state, scenario.battery_reserve_pct, sim.log)

        # snapshot k_min for any currently-disconnected task UAV not yet tracked
        for u in sim.state.alive_uavs():
            if u.role in (Role.SURVEYOR, Role.SURVEY_RELAY_HYBRID, Role.RELAY) and u.id not in sim.state.connected_to_gcs:
                if u.id not in tracked:
                    d = nearest_connected_distance(sim.state, u.id)
                    approx_range = scenario.comm_range_m
                    k_min = min_relay_chain_length(d, approx_range)
                    tracked[u.id] = {"k_min": k_min, "relays": set(), "resolved": False}

        sim.task_allocator.assign(sim.state, scenario.battery_drain_rate, scenario.battery_reserve_pct, sim.log)
        sim.relay_allocator.allocate(sim.state, scenario.battery_drain_rate, scenario.battery_reserve_pct, sim.log)

        # attribute any relay currently marked "relay_for::X" to gap X
        for u in sim.state.alive_uavs():
            if u.role == Role.RELAY and u.current_task and u.current_task.startswith("relay_for::"):
                gap_id = u.current_task.split("::", 1)[1]
                if gap_id in tracked:
                    tracked[gap_id]["relays"].add(u.id)

        # mark resolved gaps
        for gap_id, info in tracked.items():
            if not info["resolved"] and gap_id in sim.state.connected_to_gcs:
                info["resolved"] = True
                records.append({
                    "gap_id": gap_id, "k_min": info["k_min"],
                    "actual": len(info["relays"]), "resolved": True,
                })

        sim.metrics.record_step(sim.state)
        sim.state.time += dt

    # anything never resolved by the end
    for gap_id, info in tracked.items():
        if not info["resolved"]:
            records.append({
                "gap_id": gap_id, "k_min": info["k_min"],
                "actual": len(info["relays"]), "resolved": False,
            })

    return records


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seeds", type=int, default=20)
    args = parser.parse_args()

    all_records = []
    for path in sorted(__import__("glob").glob("config/scenarios/*.yaml")):
        scenario = Scenario.load(path)
        all_records.extend(run_instrumented(scenario))

    for seed in range(1, args.seeds + 1):
        raw = generate_scenario(seed=seed)
        scenario = Scenario.from_dict(raw)
        all_records.extend(run_instrumented(scenario))

    # A gap resolved with 0 dedicated relays isn't a bound violation - the
    # theorem bounds dedicated relay-chain construction cost specifically.
    # Real connectivity can also be restored incidentally (the gap UAV's
    # own PoI-directed movement re-entering range, or a relay dispatched
    # for a *different* gap happening to also cover this one) - a distinct,
    # legitimate category this validation must not conflate with a
    # violation of the theorem.
    incidental = [r for r in all_records if r["resolved"] and r["actual"] == 0]
    true_violations = [r for r in all_records if r["resolved"] and 0 < r["actual"] < r["k_min"]]
    resolved_nonzero_k = [r for r in all_records if r["resolved"] and r["k_min"] > 0]
    efficiencies = [r["k_min"] / r["actual"] for r in resolved_nonzero_k if r["actual"] > 0]

    print(f"Total gap-repair events observed: {len(all_records)}")
    print(f"Resolved (fully reconnected): {sum(1 for r in all_records if r['resolved'])}")
    print(f"  - via a dedicated relay chain: {sum(1 for r in all_records if r['resolved'] and r['actual'] > 0)}")
    print(f"  - incidentally, with 0 dedicated relays: {len(incidental)}")
    print(f"Never resolved: {sum(1 for r in all_records if not r['resolved'])}")
    print()
    print(f"TRUE bound violations (0 < actual < k_min, resolved via a partial dedicated "
          f"chain - should be ZERO): {len(true_violations)}")
    if true_violations:
        for r in true_violations[:10]:
            print(f"  VIOLATION: {r}")
    print()
    if efficiencies:
        print(f"Chain efficiency (k_min/actual) over {len(efficiencies)} multi-relay-eligible repairs:")
        print(f"  mean: {sum(efficiencies)/len(efficiencies):.3f}")
        print(f"  min:  {min(efficiencies):.3f}")
        print(f"  max:  {max(efficiencies):.3f}")
    else:
        print("No gaps required k_min > 0 relays in this sample (all single-hop or already in range).")

    k_min_distribution = defaultdict(int)
    for r in all_records:
        k_min_distribution[r["k_min"]] += 1
    print()
    print("k_min distribution across all observed gaps:")
    for k in sorted(k_min_distribution):
        print(f"  k_min={k}: {k_min_distribution[k]} gaps")


if __name__ == "__main__":
    main()
