#!/usr/bin/env python3
"""Generates training data for the learned link-quality predictor
(Phase B1, PROJECT_CONTEXT.md section 34 Option B).

The task: predict a link's PDR `horizon` ticks in the future, from
features available *now* (current distance, its recent rate of change,
comm range, endpoint battery/role). This is deliberately NOT "predict PDR
from current distance" - our simulated PDR is already a deterministic,
noise-free function of current distance (ares/network.py), so a model
that just re-derives that formula would be circular and uninteresting.
Predicting `horizon` ticks ahead requires genuine extrapolation from
motion, which is exactly the "position, relative velocity, and history"
framing PROJECT_CONTEXT.md section 34 describes.

Runs many randomized-geometry episodes (ares/scenario_generator.py) and
records one training example per active-or-near-active link per tick:

    features: [distance_now, distance_rate_of_change, comm_range,
               battery_a, battery_b, a_is_relay, b_is_relay]
    label:    actual PDR `horizon` ticks later (ground truth, from
              replaying the deterministic simulator forward)

Usage:
    python scripts/generate_link_training_data.py --seeds 60 --horizon 5 \
        --out results/processed/link_training_data.csv
"""
from __future__ import annotations

import argparse
import csv
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.scenario import Scenario
from ares.scenario_generator import generate_scenario
from ares.sim import Simulator
from ares.state import Role, dist
from ares.network import build_links, compute_connectivity, update_network_state, _pdr_from_distance

FEATURE_NAMES = [
    "distance_now", "distance_rate", "comm_range",
    "battery_a", "battery_b", "a_is_relay", "b_is_relay",
]
META_NAMES = ["seed"]


def _snapshot_link_state(sim: Simulator) -> dict[tuple[str, str], dict]:
    """One entry per pair of alive UAVs within 1.5x comm range (a bit wider
    than the hard cutoff, so the dataset includes links that are *about*
    to come into or fall out of range - the genuinely interesting cases
    for a predictive model, not just already-stable links)."""
    alive = sim.state.alive_uavs()
    snap = {}
    for i, a in enumerate(alive):
        for b in alive[i + 1:]:
            comm_range = min(a.comm_range, b.comm_range)
            d = dist(a.position, b.position)
            if d > comm_range * 1.5:
                continue
            snap[(a.id, b.id)] = {
                "distance": d,
                "comm_range": comm_range,
                "battery_a": a.battery,
                "battery_b": b.battery,
                "a_is_relay": 1.0 if a.role in (Role.RELAY, Role.BACKUP_RELAY) else 0.0,
                "b_is_relay": 1.0 if b.role in (Role.RELAY, Role.BACKUP_RELAY) else 0.0,
            }
    return snap


def run_episode(scenario, horizon: int, dt: float, seed: int) -> list[dict]:
    sim = Simulator(scenario)
    steps = int(scenario.duration_seconds / dt)

    history: list[dict[tuple[str, str], dict]] = []
    rows = []

    for step in range(steps):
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
        sim.task_allocator.assign(sim.state, scenario.battery_drain_rate, scenario.battery_reserve_pct, sim.log)
        sim.relay_allocator.allocate(sim.state, scenario.battery_drain_rate, scenario.battery_reserve_pct, sim.log)

        snap = _snapshot_link_state(sim)
        history.append(snap)

        # once we have `horizon` steps of future data, emit training rows
        # for whatever was observed `horizon` steps ago
        if step >= horizon:
            past = history[step - horizon]
            prev = history[step - horizon - 1] if step - horizon - 1 >= 0 else past
            for pair, info in past.items():
                prev_d = prev.get(pair, {}).get("distance", info["distance"])
                distance_rate = (info["distance"] - prev_d) / dt

                future = snap.get(pair)
                future_distance = future["distance"] if future else float("inf")
                label_pdr = _pdr_from_distance(future_distance, info["comm_range"])

                rows.append({
                    "seed": seed,
                    "distance_now": info["distance"],
                    "distance_rate": distance_rate,
                    "comm_range": info["comm_range"],
                    "battery_a": info["battery_a"],
                    "battery_b": info["battery_b"],
                    "a_is_relay": info["a_is_relay"],
                    "b_is_relay": info["b_is_relay"],
                    "label_pdr": label_pdr,
                })

        sim.state.time += dt

    return rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seeds", type=int, default=60)
    parser.add_argument("--horizon", type=int, default=5, help="ticks ahead to predict")
    parser.add_argument("--out", default="results/processed/link_training_data.csv")
    args = parser.parse_args()

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    all_rows = []
    for seed in range(1, args.seeds + 1):
        raw = generate_scenario(seed=seed)
        scenario = Scenario.from_dict(raw)
        rows = run_episode(scenario, args.horizon, scenario.dt_seconds, seed)
        all_rows.extend(rows)
        print(f"seed {seed}: {len(rows)} rows (running total {len(all_rows)})", file=sys.stderr)

    with open(args.out, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=META_NAMES + FEATURE_NAMES + ["label_pdr"])
        writer.writeheader()
        for r in all_rows:
            writer.writerow(r)

    print(f"\nWrote {len(all_rows)} rows to {args.out}")


if __name__ == "__main__":
    main()
