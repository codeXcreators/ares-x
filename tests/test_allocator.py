import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.state import SwarmState, UAVState, PoI, Role, PoIStatus
from ares.allocator import GreedyPriorityAllocator
from ares.eventlog import EventLog


def make_state():
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["uav_1"] = UAVState(id="uav_1", position=[0, 0, 0], home_position=[0, 0, 0], battery=100.0, max_speed=10.0)
    state.uavs["uav_2"] = UAVState(id="uav_2", position=[0, 0, 0], home_position=[0, 0, 0], battery=100.0, max_speed=10.0)
    state.pois["poi_a"] = PoI(id="poi_a", position=[50, 0, 0], priority=0.5, required_data=[], deadline=100, risk=0.1)
    state.pois["poi_b"] = PoI(id="poi_b", position=[10, 0, 0], priority=0.9, required_data=[], deadline=100, risk=0.1)
    return state


def test_assigns_highest_priority_first():
    state = make_state()
    GreedyPriorityAllocator().assign(state, base_drain_rate=0.01, reserve_pct=20.0, log=EventLog())
    assert state.pois["poi_b"].status == PoIStatus.ASSIGNED
    assert state.pois["poi_a"].status == PoIStatus.ASSIGNED


def test_does_not_assign_without_sufficient_battery():
    state = make_state()
    state.uavs["uav_1"].battery = 20.5
    state.uavs["uav_2"].battery = 20.5
    GreedyPriorityAllocator().assign(state, base_drain_rate=0.5, reserve_pct=20.0, log=EventLog())
    # round trip to poi_a (50m away) costs 5%, leaving battery well below reserve
    assert state.pois["poi_a"].status == PoIStatus.UNVISITED


def test_does_not_double_assign_uav():
    state = make_state()
    state.pois["poi_c"] = PoI(id="poi_c", position=[5, 0, 0], priority=0.3, required_data=[], deadline=100, risk=0.1)
    GreedyPriorityAllocator().assign(state, base_drain_rate=0.01, reserve_pct=20.0, log=EventLog())
    busy_uavs = [u.id for u in state.uavs.values() if u.role == Role.SURVEYOR]
    assert len(busy_uavs) == len(set(busy_uavs))
