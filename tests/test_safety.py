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


def test_colliding_uavs_get_pushed_apart_not_just_counted():
    """Regression: a pair closer than COLLISION_DISTANCE_M used to be
    counted every tick forever with no corrective action, since push-apart
    only ran in the (now-removed) elif branch for the wider
    MIN_SAFE_SEPARATION_M threshold."""
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["u1"] = UAVState(id="u1", position=[0, 0, 0], home_position=[0, 0, 0])
    state.uavs["u2"] = UAVState(id="u2", position=[1, 0, 0], home_position=[0, 0, 0])
    supervisor = SafetySupervisor(geofence_min=[-1000] * 3, geofence_max=[1000] * 3)

    supervisor.check_separation(state, EventLog())
    assert state.collisions == 1

    from ares.state import dist
    from ares.safety import MIN_SAFE_SEPARATION_M

    d_after = dist(state.uavs["u1"].position, state.uavs["u2"].position)
    assert d_after > 1.0, "colliding pair was not pushed apart at all"

    # running it repeatedly should converge toward the safe separation,
    # not stay collided forever
    for _ in range(20):
        supervisor.check_separation(state, EventLog())
    d_final = dist(state.uavs["u1"].position, state.uavs["u2"].position)
    assert d_final >= MIN_SAFE_SEPARATION_M - 1e-6


def test_exactly_coincident_uavs_do_not_crash():
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["u1"] = UAVState(id="u1", position=[5, 5, 5], home_position=[0, 0, 0])
    state.uavs["u2"] = UAVState(id="u2", position=[5, 5, 5], home_position=[0, 0, 0])
    supervisor = SafetySupervisor(geofence_min=[-1000] * 3, geofence_max=[1000] * 3)

    supervisor.check_separation(state, EventLog())  # must not raise (division by zero)
    assert state.collisions == 1


def test_battery_reserve_triggers_return_to_base():
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["u1"] = UAVState(id="u1", position=[10, 0, 0], home_position=[0, 0, 0], battery=15.0, role=Role.SURVEYOR)
    supervisor = SafetySupervisor(geofence_min=[-1000] * 3, geofence_max=[1000] * 3)
    supervisor.enforce_battery_reserve(state, reserve_pct=20.0, log=EventLog())
    assert state.uavs["u1"].role == Role.RETURN_TO_BASE
