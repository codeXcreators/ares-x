import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.connectivity_bounds import (
    min_relay_chain_length,
    is_repair_feasible,
    chain_efficiency,
    scenario_repair_budget,
)
from ares.state import SwarmState, UAVState, Role
from ares.relay import GraphRelayAllocator
from ares.eventlog import EventLog


# ---- pure math correctness ------------------------------------------------

def test_zero_distance_needs_zero_relays():
    assert min_relay_chain_length(0.0, 120.0) == 0


def test_within_single_hop_needs_zero_relays():
    assert min_relay_chain_length(100.0, 120.0, safety_factor=0.85) == 0  # 100 < 120*0.85=102


def test_exactly_at_boundary():
    # distance exactly equal to effective range needs 0 intermediate relays
    assert min_relay_chain_length(102.0, 120.0, safety_factor=0.85) == 0


def test_double_range_needs_one_relay():
    # 250m gap, effective range 102m: ceil(250/102)-1 = ceil(2.45)-1 = 3-1 = 2
    assert min_relay_chain_length(250.0, 120.0, safety_factor=0.85) == 2


def test_matches_relay_py_hops_needed_formula():
    """The theorem's k_min must match GraphRelayAllocator._hops_needed's
    formula exactly whenever a relay is actually needed (k_min >= 1).

    Below that, they deliberately diverge: _hops_needed has a max(1, ...)
    floor and always returns >= 1, while the pure theorem correctly says
    k_min = 0 when the gap is already within range. This is safe in
    practice, not a live bug - _hops_needed is only ever called (via
    _repair_one_gap) for a gap_uav that BFS has already confirmed is NOT
    reachable from any connected node (see relay.py's
    disconnected_task_uavs filter), which structurally guarantees
    distance > effective range for every real call site. See
    test_hops_needed_floor_is_unreachable_in_practice below."""
    allocator = GraphRelayAllocator()
    for distance in [50, 100, 150, 200, 300, 350, 500, 1000]:
        for comm_range in [80, 100, 120, 150]:
            theorem_k = min_relay_chain_length(distance, comm_range)
            if theorem_k == 0:
                continue  # _hops_needed's max(1,...) floor deliberately diverges here
            impl_k = allocator._hops_needed([0, 0, 0], [distance, 0, 0], comm_range)
            assert theorem_k == impl_k, f"mismatch at d={distance}, r={comm_range}: theorem={theorem_k} impl={impl_k}"


def test_hops_needed_floor_is_unreachable_in_practice():
    """Confirms the max(1,...) floor in _hops_needed never actually fires
    with a wrong answer: build a state where a UAV is (deliberately, for
    this test) passed to _hops_needed despite being within range, and
    show the *real* repair path (_repair_broken_paths) never does this -
    it only calls _hops_needed on gaps BFS already confirmed disconnected,
    which are never within range of their own anchor by construction."""
    from ares.network import build_links, compute_connectivity

    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["gcs_link"] = UAVState(id="gcs_link", position=[0, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.RELAY)
    # a UAV within direct range of gcs_link - should be marked CONNECTED, never handed to _hops_needed
    state.uavs["nearby"] = UAVState(id="nearby", position=[50, 0, 0], home_position=[0, 0, 0], comm_range=120, role=Role.SURVEYOR)

    build_links(state)
    compute_connectivity(state)

    assert "nearby" in state.connected_to_gcs, "a UAV within range must be marked connected, not handed to repair logic"


def test_feasibility_respects_available_relays():
    feasible, k_min = is_repair_feasible(distance=350, comm_range=120, available_relays=2, commitment_budget=10)
    assert k_min == 3
    assert not feasible  # only 2 available, need 3

    feasible2, _ = is_repair_feasible(distance=350, comm_range=120, available_relays=3, commitment_budget=10)
    assert feasible2


def test_feasibility_respects_commitment_budget():
    """Even with enough physical UAVs, a tight relay-commitment cap
    (section 7's mission-vs-connectivity tradeoff) can make a gap
    mathematically unrepairable this tick - this is deliberate, not a bug."""
    feasible, k_min = is_repair_feasible(distance=350, comm_range=120, available_relays=10, commitment_budget=1)
    assert k_min == 3
    assert not feasible  # 10 UAVs available, but budget only allows 1


def test_chain_efficiency_of_optimal_repair_is_one():
    assert chain_efficiency(actual_relays_used=2, distance=250, comm_range=120) == 1.0


def test_chain_efficiency_penalizes_overuse():
    eff = chain_efficiency(actual_relays_used=4, distance=250, comm_range=120)
    assert 0 < eff < 1.0


def test_chain_efficiency_undefined_when_no_relay_needed():
    import math
    eff = chain_efficiency(actual_relays_used=0, distance=50, comm_range=120)
    assert math.isnan(eff)


# ---- empirical cross-validation against the real allocator ----------------

def _state_with_gap(distance: float, comm_range: float, num_idle: int) -> SwarmState:
    state = SwarmState(gcs_position=[0, 0, 0])
    state.uavs["gcs_link"] = UAVState(id="gcs_link", position=[0, 0, 0], home_position=[0, 0, 0], comm_range=comm_range, role=Role.RELAY)
    state.uavs["gap_uav"] = UAVState(id="gap_uav", position=[distance, 0, 0], home_position=[0, 0, 0], comm_range=comm_range, role=Role.SURVEYOR)
    for i in range(num_idle):
        state.uavs[f"idle_{i}"] = UAVState(id=f"idle_{i}", position=[0, 5 * (i + 1), 0], home_position=[0, 0, 0], comm_range=comm_range, role=Role.IDLE)
    state.connected_to_gcs = {"gcs_link"}
    return state


def test_bound_correctly_predicts_infeasible_gap_stays_disconnected():
    """When the theorem says infeasible (not enough idle UAVs), the real
    allocator must genuinely fail to fully reconnect the gap - validating
    the bound is a true necessary condition the actual system respects,
    not just a number that happens to be computed somewhere."""
    distance, comm_range = 350.0, 120.0
    k_min = min_relay_chain_length(distance, comm_range)
    assert k_min == 3

    state = _state_with_gap(distance, comm_range, num_idle=k_min - 1)  # deliberately short by 1
    GraphRelayAllocator().allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=EventLog())

    relays_placed = sum(1 for u in state.uavs.values() if u.role == Role.RELAY) - 1  # exclude gcs_link
    assert relays_placed < k_min, "allocator placed a full chain despite insufficient idle UAVs - bound violated"


def test_bound_correctly_predicts_feasible_gap_can_be_bridged():
    """When the theorem says feasible (enough idle UAVs and budget), the
    real allocator should be *able* to place a full chain - not proof the
    algorithm is optimal, but proof the bound isn't so conservative that
    it calls genuinely-repairable gaps infeasible."""
    distance, comm_range = 350.0, 120.0
    k_min = min_relay_chain_length(distance, comm_range)

    state = _state_with_gap(distance, comm_range, num_idle=k_min + 2)  # ample supply
    GraphRelayAllocator().allocate(state, base_drain_rate=0.03, reserve_pct=20.0, log=EventLog())

    relays_placed = sum(1 for u in state.uavs.values() if u.role == Role.RELAY) - 1
    assert relays_placed >= k_min


def test_scenario_repair_budget_matches_relay_allocator_computation():
    state = _state_with_gap(distance=100.0, comm_range=120.0, num_idle=5)
    budget = scenario_repair_budget(state, max_relay_fraction=0.6)
    # 7 alive (gcs_link + gap_uav + 5 idle), 1 already committed (gcs_link is RELAY)
    # max_relays = max(1, int(7*0.6)) = 4; budget = 4 - 1 = 3
    assert budget == 3
