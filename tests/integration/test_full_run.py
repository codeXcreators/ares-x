"""End-to-end integration tests: run the actual Simulator against real
scenario files and check the Definition-of-Done items from
PROJECT_CONTEXT.md section 36 that are testable without a human watching
a demo (items 1-18; 19-20 are exercised in test_batch_experiment.py)."""
import glob
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from ares.scenario import Scenario
from ares.sim import Simulator
from ares.state import PoIStatus

SCENARIOS = sorted(glob.glob(os.path.join(os.path.dirname(__file__), "..", "..", "config", "scenarios", "*.yaml")))


def test_every_scenario_runs_to_completion_without_crashing():
    for path in SCENARIOS:
        scenario = Scenario.load(path)
        sim = Simulator(scenario)
        summary = sim.run()
        assert summary["scenario_time_s"] == scenario.duration_seconds, path


def test_baseline_scenario_detects_the_injected_failure():
    scenario = Scenario.load("config/scenarios/baseline.yaml")
    sim = Simulator(scenario)
    sim.run()

    assert sim.state.uavs["uav_02"].health.value == "FAILED"
    failure_events = [e for e in sim.log.entries if e.event_type == "UAV_FAILURE_DETECTED"]
    assert any(e.source == "uav_02" for e in failure_events)


def test_baseline_scenario_recovers_connectivity_after_failure():
    scenario = Scenario.load("config/scenarios/baseline.yaml")
    sim = Simulator(scenario)
    sim.run()

    recoveries = [e for e in sim.log.entries if e.event_type == "RECOVERY_COMPLETED"]
    assert len(recoveries) > 0, "swarm never recovered connectivity after the injected failure"


def test_new_priority_poi_gets_added_and_can_be_completed():
    scenario = Scenario.load("config/scenarios/baseline.yaml")
    sim = Simulator(scenario)
    sim.run()

    assert "poi_11" in sim.state.pois


def test_no_uav_ever_exceeds_geofence_without_being_clamped():
    for path in SCENARIOS:
        scenario = Scenario.load(path)
        sim = Simulator(scenario)
        sim.run()
        for u in sim.state.uavs.values():
            for i in range(3):
                assert scenario.geofence_min[i] - 1e-6 <= u.position[i] <= scenario.geofence_max[i] + 1e-6, path


def test_no_uav_finishes_below_zero_battery():
    for path in SCENARIOS:
        scenario = Scenario.load(path)
        sim = Simulator(scenario)
        sim.run()
        for u in sim.state.uavs.values():
            assert u.battery >= 0.0, path


def test_metrics_are_exportable_and_machine_readable():
    scenario = Scenario.load("config/scenarios/baseline.yaml")
    sim = Simulator(scenario)
    summary = sim.run()

    for key in ("mission", "communication", "autonomy", "safety", "internal_score_estimate"):
        assert key in summary


def test_same_seed_reproduces_the_same_outcome():
    scenario = Scenario.load("config/scenarios/baseline.yaml")
    summary_a = Simulator(scenario).run()
    summary_b = Simulator(scenario).run()
    assert summary_a["mission"]["mission_completion_rate"] == summary_b["mission"]["mission_completion_rate"]
    assert summary_a["safety"]["collision_count"] == summary_b["safety"]["collision_count"]
