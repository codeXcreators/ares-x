#!/usr/bin/env python3
"""Evaluates one run's metrics.json against the Stage 1 Definition of Done
checklist (PROJECT_CONTEXT.md section 36, items that are machine-checkable
from a metrics/event export). Exits non-zero if any check fails, so it can
gate CI or a pre-submission checklist.

    python scripts/evaluate_run.py results/raw/baseline_earthquake_01_metrics.json \
        results/raw/baseline_earthquake_01_events.json
"""
from __future__ import annotations

import argparse
import json
import sys


def evaluate(metrics: dict, events: list[dict]) -> list[tuple[str, bool, str]]:
    checks = []

    checks.append((
        "17. Export machine-readable metrics",
        all(k in metrics for k in ("mission", "communication", "autonomy", "safety")),
        "metrics.json has mission/communication/autonomy/safety sections",
    ))

    event_types = {e["event_type"] for e in events}
    checks.append((
        "8-9. Detect communication degradation / UAV failure",
        "UAV_FAILURE_DETECTED" in event_types or "LINK_DEGRADED" in event_types,
        f"event log contains detection events: {sorted(event_types & {'UAV_FAILURE_DETECTED', 'LINK_DEGRADED'})}",
    ))

    checks.append((
        "10-11. Rebuild graph / reassign relay roles",
        "RELAY_ASSIGNMENT" in event_types,
        "event log contains RELAY_ASSIGNMENT entries",
    ))

    checks.append((
        "12. Restore GCS-to-task connectivity",
        metrics["autonomy"]["successful_recoveries"] > 0 or metrics["communication"]["connectivity_availability"] > 0.9,
        f"successful_recoveries={metrics['autonomy']['successful_recoveries']}, "
        f"connectivity_availability={metrics['communication']['connectivity_availability']:.2f}",
    ))

    checks.append((
        "13-14. Accept new priority PoI / reallocate a UAV",
        "PRIORITY_ESCALATED" in event_types,
        "event log contains a PRIORITY_ESCALATED entry (or scenario has no such event)",
    ))

    checks.append((
        "15. Avoid collisions and geofence violations",
        metrics["safety"]["collision_count"] == 0 and metrics["safety"]["geofence_violations"] == 0,
        f"collisions={metrics['safety']['collision_count']}, geofence_violations={metrics['safety']['geofence_violations']}",
    ))

    checks.append((
        "16. Complete the mission",
        metrics["mission"]["mission_completion_rate"] >= 0.8,
        f"mission_completion_rate={metrics['mission']['mission_completion_rate']:.2f}",
    ))

    checks.append((
        "20. Demonstrate improvement over a static baseline",
        None,  # not checkable from a single run's metrics.json
        "requires results/processed/comparison.csv - run scripts/run_batch_experiment.py",
    ))

    return checks


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("metrics_json")
    parser.add_argument("events_json")
    args = parser.parse_args()

    with open(args.metrics_json) as f:
        metrics = json.load(f)
    with open(args.events_json) as f:
        events = json.load(f)

    checks = evaluate(metrics, events)

    print(f"Definition-of-Done check for {metrics.get('run_metadata', {}).get('scenario_id', '?')}\n")
    failed = 0
    for name, passed, detail in checks:
        if passed is None:
            symbol = "?"
        elif passed:
            symbol = "OK"
        else:
            symbol = "FAIL"
            failed += 1
        print(f"  [{symbol:>4}] {name}\n         {detail}")

    print(f"\n{len(checks) - failed}/{len(checks)} checkable items passed (failures: {failed})")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
