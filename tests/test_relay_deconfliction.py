import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.state import SwarmState, UAVState, Role, dist
from ares.relay import GraphRelayAllocator
from ares.eventlog import EventLog


def test_two_nearby_gaps_do_not_get_relays_dispatched_on_top_of_each_other():
    """Regression: two distinct disconnected UAVs close to each other used
    to independently converge on nearly identical resilience-optimal relay
    positions within the same tick."""
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["gcs_link"] = UAVState(id="gcs_link", position=[50, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.RELAY)
    state.uavs["gap_a"] = UAVState(id="gap_a", position=[200, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.SURVEYOR)
    state.uavs["gap_b"] = UAVState(id="gap_b", position=[205, 5, 0], home_position=[0, 0, 0], comm_range=120, role=Role.SURVEYOR)
    for i in range(4):
        state.uavs[f"backup_{i}"] = UAVState(id=f"backup_{i}", position=[0, 10 * i, 0], home_position=[0, 0, 0], comm_range=120, role=Role.IDLE)
    state.connected_to_gcs = {"gcs_link"}

    GraphRelayAllocator().allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=EventLog())

    relays = [u for u in state.uavs.values() if u.role == Role.RELAY and u.id != "gcs_link" and u.target]
    for i, a in enumerate(relays):
        for b in relays[i + 1:]:
            assert dist(a.target, b.target) >= 7.9, f"{a.id} and {b.id} relay targets collide"


def test_gap_already_being_repaired_is_not_dispatched_a_second_time():
    """Regression: a gap that's still disconnected on the *next* tick
    (because the relay assigned to it hasn't arrived yet) used to look
    like a brand-new failure and get a second relay dispatched on top of
    the first, repeating every tick until the first one landed."""
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["gcs_link"] = UAVState(id="gcs_link", position=[50, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.RELAY)
    state.uavs["gap_a"] = UAVState(id="gap_a", position=[200, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.SURVEYOR)
    for i in range(4):
        state.uavs[f"backup_{i}"] = UAVState(id=f"backup_{i}", position=[0, 10 * i, 0], home_position=[0, 0, 0], comm_range=120, role=Role.IDLE)
    state.connected_to_gcs = {"gcs_link"}

    allocator = GraphRelayAllocator()
    log = EventLog()
    allocator.allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=log)
    relays_after_first = {u.id for u in state.uavs.values() if u.role == Role.RELAY} - {"gcs_link"}
    assert len(relays_after_first) >= 1

    # gap_a is still not in connected_to_gcs (repair hasn't "landed" yet in
    # this synthetic test - we never re-ran build_links/compute_connectivity)
    allocator.allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=log)
    relays_after_second = {u.id for u in state.uavs.values() if u.role == Role.RELAY} - {"gcs_link"}

    assert relays_after_second == relays_after_first, (
        "a second relay was dispatched for the same still-in-flight gap"
    )
