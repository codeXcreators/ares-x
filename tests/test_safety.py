import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.state import SwarmState, UAVState, Role
from ares.safety import SafetySupervisor, COLLISION_DISTANCE_M
from ares.eventlog import EventLog


def test_geofence_clamps_position():
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["u1"] = UAVState(id="u1", position=[1000, 1000, 1000], home_position=[0, 0, 0])
    supervisor = SafetySupervisor(geofence_min=[-50, -50, 0], geofence_max=[500, 500, 100])
    supervisor.enforce_geofence(state, EventLog())
    assert state.uavs["u1"].position == [500, 500, 100]
    assert state.geofence_violations == 1


def test_collision_detected_when_too_close():
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["u1"] = UAVState(id="u1", position=[0, 0, 0], home_position=[0, 0, 0])
    state.uavs["u2"] = UAVState(id="u2", position=[1, 0, 0], home_position=[0, 0, 0])
    supervisor = SafetySupervisor(geofence_min=[-1000] * 3, geofence_max=[1000] * 3)
    supervisor.check_separation(state, EventLog())
    assert state.collisions == 1


def test_no_collision_when_far_apart():
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["u1"] = UAVState(id="u1", position=[0, 0, 0], home_position=[0, 0, 0])
    state.uavs["u2"] = UAVState(id="u2", position=[100, 0, 0], home_position=[0, 0, 0])
    supervisor = SafetySupervisor(geofence_min=[-1000] * 3, geofence_max=[1000] * 3)
    supervisor.check_separation(state, EventLog())
    assert state.collisions == 0


def test_battery_reserve_triggers_return_to_base():
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["u1"] = UAVState(id="u1", position=[10, 0, 0], home_position=[0, 0, 0], battery=15.0, role=Role.SURVEYOR)
    supervisor = SafetySupervisor(geofence_min=[-1000] * 3, geofence_max=[1000] * 3)
    supervisor.enforce_battery_reserve(state, reserve_pct=20.0, log=EventLog())
    assert state.uavs["u1"].role == Role.RETURN_TO_BASE
