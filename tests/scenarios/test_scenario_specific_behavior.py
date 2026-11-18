"""Scenario-specific assertions - each of these checks the *particular*
disturbance a scenario file is designed to inject actually fires and is
handled, not just "the sim doesn't crash" (that's tests/integration/)."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from ares.scenario import Scenario
from ares.network import build_links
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


def test_seeded_disturbance_schedule_resolves_at_simulator_start():
    scenario = Scenario.load("config/scenarios/stage2_compound.yaml")
    first = Simulator(scenario).events
    assert first == Simulator(scenario).events
    scenario.seed += 1
    second = Simulator(scenario).events

    assert [event.time for event in first if event.type != "LINK_OUTAGE"] == [5, 18, 20]
    assert 10 <= first[1].time <= 15
    assert 10 <= second[1].time <= 15
    assert first[1].time != second[1].time


def test_overlapping_gcs_outage_expires_before_degradation():
    sim = Simulator(Scenario.load("config/scenarios/stage2_compound.yaml"))
    key = ("__gcs__", "uav_01")
    build_links(sim.state)
    nominal = sim.state.links[key]

    for now in (5, 15, 25, 40):
        sim.state.time = now
        sim._expire_degraded_links()
        sim._process_events()
        build_links(sim.state)
        if now == 15:
            assert key not in sim.state.links
        elif now < 40:
            assert sim.state.links[key].pdr == pytest.approx(nominal.pdr * 0.65)
            assert sim.state.links[key].latency_ms == pytest.approx(nominal.latency_ms + 60)
        else:
            assert sim.state.links[key] == nominal

    expired = [entry for entry in sim.log.entries if entry.event_type == "LINK_DISTURBANCE_EXPIRED"]
    assert [(entry.timestamp, entry.old_state, entry.new_state) for entry in expired] == [
        (25, "outage", "degraded"),
        (40, "degraded", "nominal"),
    ]
    assert not sim.state.uavs["uav_02"].alive
    assert "emergency_01" in sim.state.pois


def test_compound_mission_retains_completed_surveys():
    sim = Simulator(Scenario.load("config/scenarios/stage2_compound.yaml"))
    summary = sim.run()

    assert summary["mission"]["mission_completion_rate"] == 1.0
    assert sim.state.pois["survey_01"].completed_at < 18
    assert sim.state.pois["emergency_01"].completed_at > 20
    assert [
        (entry.event_type, entry.timestamp)
        for entry in sim.log.entries if entry.source == "uav_02" and entry.event_type.startswith("UAV_FAILURE")
    ] == [("UAV_FAILURE_INJECTED", 18), ("UAV_FAILURE_DETECTED", 18)]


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
