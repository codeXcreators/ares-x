import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.state import SwarmState, UAVState, PoI, Role, Health, PoIStatus, NetworkState
from ares.recovery import FaultDetector, RecoveryPlanner
from ares.eventlog import EventLog


def test_fault_detector_marks_role_failed_and_releases_task():
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["u1"] = UAVState(id="u1", position=[0, 0, 0], home_position=[0, 0, 0], role=Role.RELAY, health=Health.FAILED)
    state.pois["p1"] = PoI(id="p1", position=[10, 0, 0], priority=0.5, required_data=[], deadline=100, risk=0.1, status=PoIStatus.ASSIGNED, assigned_uav="u1")

    FaultDetector().detect(state, EventLog())

    assert state.uavs["u1"].role == Role.FAILED
    assert state.pois["p1"].status == PoIStatus.UNVISITED
    assert state.pois["p1"].assigned_uav is None


def test_recovery_planner_measures_downtime_and_recovery_time():
    state = SwarmState(gcs_position=[0, 0, 0])
    planner = RecoveryPlanner()
    log = EventLog()

    state.time = 10.0
    state.global_network_state = NetworkState.CRITICAL
    planner.update(state, dt=1.0, log=log)
    assert planner.tracker.active_since == 10.0

    state.time = 15.0
    state.global_network_state = NetworkState.CRITICAL
    planner.update(state, dt=1.0, log=log)

    state.time = 20.0
    state.global_network_state = NetworkState.HEALTHY
    planner.update(state, dt=1.0, log=log)

    assert planner.tracker.recoveries_completed == 1
    assert planner.tracker.recovery_times == [10.0]
    assert planner.tracker.active_since is None
