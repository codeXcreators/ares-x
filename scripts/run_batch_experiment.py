#!/usr/bin/env python3
"""Experiment plan runner (PROJECT_CONTEXT.md section 31).

Runs Baselines A/B/C and the Proposed policy across every scenario in
config/scenarios/ (or a --scenario override) for multiple seeds, and writes
a comparison table to results/processed/comparison.csv plus a JSON with
full per-run summaries.

    Baseline A: static relay allocation + static mission assignment
    Baseline B: dynamic task allocation, static relay positions
    Baseline C: dynamic relay allocation + deterministic mission planner,
                but no resilience-potential-map / proactive pre-positioning
    Proposed:   full ARES-X stack (dynamic relay + comm-aware planner +
                fault recovery + proactive resilience)
"""
from __future__ import annotations

import argparse
import copy
import csv
import glob
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.scenario import Scenario
from ares.sim import Simulator
from ares.allocator import GreedyPriorityAllocator
from ares.relay import GraphRelayAllocator
from ares.baselines import StaticTaskAllocator, StaticRelayAllocator


def build_policy(name: str):
    if name == "baseline_A":
        return StaticTaskAllocator(), StaticRelayAllocator()
    if name == "baseline_B":
        return GreedyPriorityAllocator(), StaticRelayAllocator()
    if name == "baseline_C":
        return GreedyPriorityAllocator(), GraphRelayAllocator(use_resilience_map=False, proactive=False)
    if name == "proposed":
        return GreedyPriorityAllocator(), GraphRelayAllocator(use_resilience_map=True, proactive=True)
    raise ValueError(f"unknown policy {name}")


POLICIES = ["baseline_A", "baseline_B", "baseline_C", "proposed"]


def run_one(scenario_path: str, policy_name: str, seed: int) -> dict:
    scenario = Scenario.load(scenario_path)
    scenario = copy.deepcopy(scenario)
    scenario.seed = seed
    task_allocator, relay_allocator = build_policy(policy_name)
    sim = Simulator(scenario, task_allocator=task_allocator, relay_allocator=relay_allocator)
    summary = sim.run()
    summary["policy"] = policy_name
    summary["scenario"] = scenario.name
    summary["seed"] = seed
    return summary


def flatten(summary: dict) -> dict:
    row = {
        "scenario": summary["scenario"],
        "policy": summary["policy"],
        "seed": summary["seed"],
        "mission_completion_rate": summary["mission"]["mission_completion_rate"],
        "priority_weighted_score": summary["mission"]["priority_weighted_score"],
        "completion_time_s": summary["mission"]["completion_time_s"],
        "packet_delivery_ratio": summary["communication"]["packet_delivery_ratio"],
        "connectivity_availability": summary["communication"]["connectivity_availability"],
        "total_communication_downtime_s": summary["communication"]["total_communication_downtime_s"],
        "number_of_disconnect_events": summary["communication"]["number_of_disconnect_events"],
        "relay_reallocations": summary["autonomy"]["relay_reallocations"],
        "mean_reconfiguration_time_s": summary["autonomy"]["mean_reconfiguration_time_s"],
        "successful_recoveries": summary["autonomy"]["successful_recoveries"],
        "collision_count": summary["safety"]["collision_count"],
        "geofence_violations": summary["safety"]["geofence_violations"],
        "overall_score": summary["internal_score_estimate"]["overall_score"],
    }
    return row


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--scenario", default=None, help="single scenario YAML; default = all in config/scenarios")
    parser.add_argument("--seeds", type=int, nargs="+", default=[1, 2, 3, 4, 5])
    parser.add_argument("--policies", nargs="+", default=POLICIES)
    parser.add_argument("--out-dir", default="results/processed")
    args = parser.parse_args()

    scenario_paths = [args.scenario] if args.scenario else sorted(glob.glob("config/scenarios/*.yaml"))
    os.makedirs(args.out_dir, exist_ok=True)

    all_summaries = []
    rows = []
    for sp in scenario_paths:
        for policy in args.policies:
            for seed in args.seeds:
                print(f"running {os.path.basename(sp)} :: {policy} :: seed={seed}", file=sys.stderr)
                summary = run_one(sp, policy, seed)
                all_summaries.append(summary)
                rows.append(flatten(summary))

    json_path = os.path.join(args.out_dir, "comparison.json")
    csv_path = os.path.join(args.out_dir, "comparison.csv")

    with open(json_path, "w") as f:
        json.dump(all_summaries, f, indent=2)

    with open(csv_path, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        for r in rows:
            writer.writerow(r)

    print(f"\nWrote {json_path}\nWrote {csv_path}")
    print_aggregate_table(rows)


def print_aggregate_table(rows: list[dict]) -> None:
    from collections import defaultdict

    by_policy = defaultdict(list)
    for r in rows:
        by_policy[r["policy"]].append(r)

    metrics = [
        "mission_completion_rate",
        "packet_delivery_ratio",
        "connectivity_availability",
        "mean_reconfiguration_time_s",
        "collision_count",
        "overall_score",
    ]
    print("\n=== Aggregate (mean across scenarios x seeds) ===")
    header = f"{'policy':<12}" + "".join(f"{m:>28}" for m in metrics)
    print(header)
    for policy in POLICIES:
        if policy not in by_policy:
            continue
        rs = by_policy[policy]
        line = f"{policy:<12}"
        for m in metrics:
            vals = [r[m] for r in rs if r[m] is not None]
            avg = sum(vals) / len(vals) if vals else float("nan")
            line += f"{avg:>28.4f}"
        print(line)


if __name__ == "__main__":
    main()
