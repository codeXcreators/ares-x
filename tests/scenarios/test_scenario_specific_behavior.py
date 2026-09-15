"""Scenario-specific assertions - each of these checks the *particular*
disturbance a scenario file is designed to inject actually fires and is
handled, not just "the sim doesn't crash" (that's tests/integration/)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from ares.scenario import Scenario
from ares.sim import Simulator


def test_failure_scenario_kills_both_scheduled_uavs():
    scenario = Scenario.load("config/scenarios/failure.yaml")
    sim = Simulator(scenario)
    sim.run()

    assert sim.state.uavs["uav_02"].health.value == "FAILED"
    assert sim.state.uavs["uav_05"].health.value == "FAILED"
    assert sim.state.uavs["uav_08"].health.value == "FAILED"


def test_failure_scenario_survives_compounding_failures():
    """Section 28 Phase 8's 'multiple UAV failures' robustness case: the
    swarm should still complete some mission work despite losing 3 of 10
    UAVs to failure, not just detect the failures."""
    scenario = Scenario.load("config/scenarios/failure.yaml")
    sim = Simulator(scenario)
    summary = sim.run()

    assert summary["mission"]["mission_completion_rate"] > 0.0


def test_outage_scenario_applies_both_degraded_links():
    scenario = Scenario.load("config/scenarios/outage.yaml")
    sim = Simulator(scenario)

    # patch run to inspect mid-run state at the moment both links should
    # be degraded (t=170, after both LINK_DEGRADATION events at 100/150)
    dt = scenario.dt_seconds
    steps_to_170 = int(170 / dt)
    for _ in range(steps_to_170):
        sim._process_events()
        sim._expire_degraded_links()
        sim.state.time += dt

    assert tuple(sorted(("uav_01", "uav_03"))) in sim.state.degraded_links
    assert tuple(sorted(("uav_02", "uav_04"))) in sim.state.degraded_links


def test_emergency_scenario_injects_all_three_priority_pois():
    scenario = Scenario.load("config/scenarios/emergency.yaml")
    sim = Simulator(scenario)
    sim.run()

    for poi_id in ("poi_em_1", "poi_em_2", "poi_em_3"):
        assert poi_id in sim.state.pois
        assert sim.state.pois[poi_id].priority >= 0.95


def test_emergency_scenario_prioritizes_critical_pois_over_low_priority_ones():
    """Section 11: 'priority should affect allocation strongly.' The three
    injected priority~1.0 PoIs should all be completed even though the
    scenario also has lower-priority baseline PoIs competing for UAVs."""
    scenario = Scenario.load("config/scenarios/emergency.yaml")
    sim = Simulator(scenario)
    sim.run()

    from ares.state import PoIStatus

    for poi_id in ("poi_em_1", "poi_em_2", "poi_em_3"):
        assert sim.state.pois[poi_id].status == PoIStatus.COMPLETE, (
            f"{poi_id} (priority-escalated) was not completed"
        )
