import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.state import SwarmState, UAVState, Role, dist
from ares.relay import GraphRelayAllocator
from ares.eventlog import EventLog


def _wide_gap_state(num_backups: int = 8):
    """GCS-connected relay at x=50, a task UAV stranded at x=400, and a
    pool of idle backups near the GCS. comm_range=120 means a single relay
    cannot bridge this gap - multi-hop chaining is required.

    num_backups defaults large enough that MAX_RELAY_FRACTION (section
    "relay commitment cap") doesn't bind against the 3-relay chain this
    gap needs - these tests are about hop-spacing correctness, not the
    cap; test_relay_commitment_cap.py exercises the cap itself.
    """
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["gcs_link"] = UAVState(id="gcs_link", position=[50, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.RELAY)
    state.uavs["surveyor"] = UAVState(id="surveyor", position=[400, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.SURVEYOR)
    for i in range(num_backups):
        state.uavs[f"backup_{i}"] = UAVState(id=f"backup_{i}", position=[0, 10 * i, 0], home_position=[0, 0, 0], comm_range=120, role=Role.IDLE)
    state.connected_to_gcs = {"gcs_link"}
    return state


def test_multi_hop_repair_places_more_than_one_relay():
    state = _wide_gap_state()
    GraphRelayAllocator().allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=EventLog())

    relays = [u for u in state.uavs.values() if u.role == Role.RELAY and u.id != "gcs_link"]
    assert len(relays) > 1, "a 350m gap over a 120m comm range needs more than one relay"


def test_multi_hop_chain_stays_within_comm_range_end_to_end():
    state = _wide_gap_state()
    allocator = GraphRelayAllocator()
    allocator.allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=EventLog())

    relays = sorted(
        (u for u in state.uavs.values() if u.role == Role.RELAY and u.id != "gcs_link" and u.target),
        key=lambda u: u.target[0],
    )
    chain = [state.uavs["gcs_link"].position] + [r.target for r in relays] + [state.uavs["surveyor"].position]

    for a, b in zip(chain, chain[1:]):
        hop_distance = dist(a, b)
        assert hop_distance <= 120.0, f"chain hop {a}->{b} is {hop_distance:.1f}m, exceeds comm_range=120"


def test_single_hop_gap_still_uses_exactly_one_relay():
    """Regression guard: chaining logic must not fire for a gap that a
    single relay can already bridge."""
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["gcs_link"] = UAVState(id="gcs_link", position=[50, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.RELAY)
    # genuinely out of range of gcs_link (120m gap > 102m effective range),
    # not just manually marked disconnected while actually in range
    state.uavs["surveyor"] = UAVState(id="surveyor", position=[170, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.SURVEYOR)
    for i in range(3):
        state.uavs[f"backup_{i}"] = UAVState(id=f"backup_{i}", position=[0, i, 0], home_position=[0, 0, 0], comm_range=120, role=Role.IDLE)
    state.connected_to_gcs = {"gcs_link"}

    GraphRelayAllocator().allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=EventLog())

    relays = [u for u in state.uavs.values() if u.role == Role.RELAY and u.id != "gcs_link"]
    assert len(relays) == 1
