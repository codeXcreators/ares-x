import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.state import SwarmState, UAVState, Role
from ares.relay import GraphRelayAllocator, MAX_RELAY_FRACTION
from ares.eventlog import EventLog


def _swarm_with_multiple_disconnected_surveyors(count: int, backup_count: int | None = None) -> SwarmState:
    """A GCS-connected relay plus `count` disconnected surveyors, each
    needing its own relay, and `backup_count` idle backups available
    (defaults to exactly `count` - just enough to fully repair every gap
    if commitment were unbounded)."""
    if backup_count is None:
        backup_count = count
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["gcs_link"] = UAVState(id="gcs_link", position=[50, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.RELAY)
    for i in range(count):
        state.uavs[f"surveyor_{i}"] = UAVState(
            id=f"surveyor_{i}", position=[140, 20 * i, 0], home_position=[0, 0, 0], comm_range=120, role=Role.SURVEYOR
        )
    for i in range(backup_count):
        state.uavs[f"backup_{i}"] = UAVState(
            id=f"backup_{i}", position=[0, 20 * i, 0], home_position=[0, 0, 0], comm_range=120, role=Role.IDLE
        )
    state.connected_to_gcs = {"gcs_link"}
    return state


def test_relay_commitment_never_exceeds_the_configured_fraction():
    """With enough disconnected gaps to want every idle UAV as a relay,
    the allocator must still stop short of committing more than
    MAX_RELAY_FRACTION of the swarm - the failure mode this caps is a
    relay allocator with no incentive to leave any UAV for task
    allocation (docs/experiments.md's mission-vs-connectivity tradeoff)."""
    state = _swarm_with_multiple_disconnected_surveyors(count=8)
    total_alive = len(state.alive_uavs())

    GraphRelayAllocator().allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=EventLog())

    committed = sum(1 for u in state.alive_uavs() if u.role in (Role.RELAY, Role.BACKUP_RELAY))
    max_allowed = max(1, int(total_alive * MAX_RELAY_FRACTION))
    assert committed <= max_allowed, (
        f"committed {committed}/{total_alive} UAVs to relay duty, exceeding the "
        f"{MAX_RELAY_FRACTION:.0%} cap ({max_allowed} allowed)"
    )


def test_cap_leaves_at_least_one_uav_free_when_supply_exceeds_the_cap():
    """The whole point of the cap: when idle-UAV *supply* comfortably
    exceeds what the cap would allow to commit, at least one should remain
    IDLE/task-eligible rather than every single one being pulled into
    relay duty just because demand exists for them."""
    # 8 gaps (modest demand) but 30 idle backups (supply that dwarfs any
    # plausible cap) - if the cap weren't binding, demand alone wouldn't
    # explain committing all 30.
    state = _swarm_with_multiple_disconnected_surveyors(count=8, backup_count=30)

    GraphRelayAllocator().allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=EventLog())

    free = [u for u in state.alive_uavs() if u.role == Role.IDLE]
    assert len(free) > 0, "relay allocation committed every single UAV despite abundant idle supply"
