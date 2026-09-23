"""Tests for adaptive flight controller frontend bridge & telemetry integration."""
import os
import pytest
from ares.scenario import Scenario
from ares.sim import Simulator
from ares.bridge import to_frontend_state
from ares.server import SimulationManager


@pytest.fixture
def baseline_scenario():
    path = os.path.join(os.path.dirname(__file__), "..", "config", "scenarios", "baseline.yaml")
    return Scenario.load(path)


def test_bridge_kinematic_mode(baseline_scenario):
    sim = Simulator(baseline_scenario, flight_model="kinematic")
    sim.step(0.2)
    state = to_frontend_state(sim)
    assert "uavs" in state
    assert len(state["uavs"]) > 0
    # In kinematic mode, adaptation fields are absent
    for uav in state["uavs"].values():
        assert "latent_z" not in uav
        assert "param_estimate" not in uav
    assert "twin" not in state


def test_bridge_dynamic_mode_and_twin(baseline_scenario):
    sim = Simulator(baseline_scenario, flight_model="dynamic", flight_controller="adaptive")
    twin_sim = Simulator(baseline_scenario, flight_model="dynamic", flight_controller="nominal")
    
    # Step past the 0.5s history buffer
    for _ in range(5):
        sim.step(0.2)
        twin_sim.step(0.2)
    
    state = to_frontend_state(sim, twin_sim=twin_sim)
    assert "twin" in state
    assert state["twin"]["controller"] == "nominal"
    assert len(state["twin"]["uavs"]) == len(state["uavs"])
    
    # Check that adaptive fields and command_accel are populated
    for uid, uav in state["uavs"].items():
        assert "latent_z" in uav
        assert len(uav["latent_z"]) == 8
        assert "param_estimate" in uav
        assert "gain" in uav["param_estimate"]
        assert "command_accel" in uav
        assert len(uav["command_accel"]) == 3


def test_server_simulation_manager_adaptive():
    mgr = SimulationManager()
    mgr.set_flight_controller("adaptive")
    assert mgr.sim is not None
    assert mgr.twin_sim is not None
    
    # Test dynamics injection
    mgr.inject_dynamics_change("uav_01", {"alpha": 0.75, "mass": 1.2})
    payload = mgr.get_current_state_payload()
    assert "twin" in payload
    # Event should be in events list
    dyn_events = [e for e in payload["events"] if "DYNAMICS_CHANGE" in e["title"]]
    assert len(dyn_events) > 0
    assert dyn_events[0]["category"] == "FAULT"
    assert dyn_events[0]["severity"] == "warning"
