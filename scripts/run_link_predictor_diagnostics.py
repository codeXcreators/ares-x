#!/usr/bin/env python3
"""Runs a scenario with the trained LinkQualityPredictor (Phase B1) wired
into the live simulator as a diagnostic-only observer, and reports how its
predictions compared to actual PDR.

This does not change simulator behavior in any way - the predictor is a
documented negative result (see docs/link_predictor_analysis.md, loses to
a naive baseline by 14.2%) and is not consulted by any allocator. This
script exists only to make that predictor observable against live runtime
data, since "trained but never called from anywhere" is a fair criticism
of leaving it as untouched dead code.
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from ares.scenario import Scenario
from ares.sim import Simulator


def main():
    scenario_path = sys.argv[1] if len(sys.argv) > 1 else "config/scenarios/baseline.yaml"
    scenario = Scenario.load(scenario_path)
    sim = Simulator(scenario, enable_link_predictor_diagnostics=True)

    errors = []
    dt = scenario.dt_seconds
    steps = int(scenario.duration_seconds / dt)
    for _ in range(steps):
        sim.step(dt)
        for pair, rec in sim.link_quality_predictions.items():
            errors.append(abs(rec["predicted_pdr"] - rec["actual_pdr"]))

    if not errors:
        print("No links observed - scenario produced no connectivity.")
        return

    mae = sum(errors) / len(errors)
    print(f"Scenario: {scenario_path}")
    print(f"Link-tick observations: {len(errors)}")
    print(f"Predictor mean absolute error vs actual PDR: {mae:.4f}")
    print("Reminder: this predictor is a documented negative result and is")
    print("NOT used by any allocator decision - see docs/link_predictor_analysis.md")


if __name__ == "__main__":
    main()
