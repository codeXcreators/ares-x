import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.state import SwarmState, UAVState
from ares.network import build_links, compute_connectivity, update_network_state, GCS_ID


def make_state(positions):
    state = SwarmState(gcs_position=[0, 0, 0])
    for i, pos in enumerate(positions):
        uid = f"uav_{i}"
        state.uavs[uid] = UAVState(id=uid, position=pos, home_position=[0, 0, 0], comm_range=100.0)
    return state


def test_direct_link_to_gcs():
    state = make_state([[50, 0, 0]])
    build_links(state)
    compute_connectivity(state)
    assert "uav_0" in state.connected_to_gcs


def test_out_of_range_uav_is_disconnected():
    state = make_state([[500, 0, 0]])
    build_links(state)
    compute_connectivity(state)
    assert "uav_0" not in state.connected_to_gcs


def test_multi_hop_connectivity():
    # uav_0 bridges GCS to uav_1, which is out of GCS's direct range
    state = make_state([[80, 0, 0], [160, 0, 0]])
    build_links(state)
    compute_connectivity(state)
    assert "uav_0" in state.connected_to_gcs
    assert "uav_1" in state.connected_to_gcs


def test_degraded_link_reduces_pdr():
    state = make_state([[80, 0, 0], [160, 0, 0]])
    build_links(state)
    key = tuple(sorted(("uav_0", "uav_1")))
    baseline_pdr = state.links[key].pdr

    state.degraded_links[key] = {"packet_loss": 0.9, "expire_time": 999}
    build_links(state)
    degraded_pdr = state.links[key].pdr

    assert degraded_pdr < baseline_pdr


def test_network_state_disconnected_when_no_links():
    state = make_state([[10000, 0, 0]])
    build_links(state)
    compute_connectivity(state)
    update_network_state(state)
    assert state.global_network_state.value == "DISCONNECTED"
