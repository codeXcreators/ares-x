#!/usr/bin/env python3
"""Run a scenario end-to-end and export metrics + event log.

Usage:
    python scripts/run_simulation.py config/scenarios/baseline.yaml
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.scenario import Scenario
from ares.sim import Simulator


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("scenario_path")
    parser.add_argument("--out-dir", default="results/raw")
    parser.add_argument("--seed", type=int, help="override the scenario seed")
    args = parser.parse_args()

    scenario = Scenario.load(args.scenario_path)
    if args.seed is not None:
        scenario.seed = args.seed
    sim = Simulator(scenario)
    summary = sim.run()

    os.makedirs(args.out_dir, exist_ok=True)
    run_id = scenario.name
    metrics_json = os.path.join(args.out_dir, f"{run_id}_metrics.json")
    metrics_csv = os.path.join(args.out_dir, f"{run_id}_timeseries.csv")
    log_json = os.path.join(args.out_dir, f"{run_id}_events.json")
    log_csv = os.path.join(args.out_dir, f"{run_id}_events.csv")

    summary["run_metadata"] = {
        "scenario_id": scenario.name,
        "random_seed": scenario.seed,
        "uav_count": scenario.uav_count,
        "duration_seconds": scenario.duration_seconds,
        "num_pois": len(scenario.pois),
        "num_events": len(sim.events),
        "event_schedule": [
            {**event.data, "scheduled_time": event.time}
            for event in sim.events
        ],
    }

    sim.metrics.export(metrics_json, metrics_csv, summary)
    sim.log.to_json(log_json)
    sim.log.to_csv(log_csv)

    print(json.dumps(summary, indent=2))
    print(f"\nWrote: {metrics_json}\nWrote: {metrics_csv}\nWrote: {log_json}\nWrote: {log_csv}")


if __name__ == "__main__":
    main()
