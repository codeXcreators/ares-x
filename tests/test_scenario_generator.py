import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.scenario import Scenario
from ares.scenario_generator import generate_scenario
from ares.sim import Simulator


def test_same_seed_produces_identical_scenario():
    a = generate_scenario(seed=42)
    b = generate_scenario(seed=42)
    assert a == b


def test_different_seeds_produce_different_topologies():
    a = generate_scenario(seed=1)
    b = generate_scenario(seed=2)
    assert a["swarm"]["count"] != b["swarm"]["count"] or a["pois"] != b["pois"]


def test_generated_scenario_loads_and_runs():
    raw = generate_scenario(seed=7)
    scenario = Scenario.from_dict(raw)
    sim = Simulator(scenario)
    summary = sim.run()
    assert summary["scenario_time_s"] == scenario.duration_seconds


def test_generated_scenario_has_no_out_of_bounds_pois():
    raw = generate_scenario(seed=99)
    scenario = Scenario.from_dict(raw)
    for p in scenario.pois:
        for i in range(2):
            assert scenario.geofence_min[i] <= p.position[i] <= scenario.geofence_max[i]


def test_many_seeds_all_run_without_crashing():
    for seed in range(10):
        raw = generate_scenario(seed=seed)
        scenario = Scenario.from_dict(raw)
        sim = Simulator(scenario)
        sim.run()  # just must not raise
