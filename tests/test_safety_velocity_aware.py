"""Velocity-aware separation checking (swept detection + predictive deconfliction)."""
from ares.eventlog import EventLog
from ares.safety import MIN_SAFE_SEPARATION_M, SafetySupervisor
from ares.state import SwarmState, UAVState


def _pair(pa, pb, va=(0.0, 0.0, 0.0), vb=(0.0, 0.0, 0.0)):
    st = SwarmState()
    st.uavs["a"] = UAVState(id="a", position=list(pa), home_position=[0, 0, 0], velocity=list(va))
    st.uavs["b"] = UAVState(id="b", position=list(pb), home_position=[0, 0, 0], velocity=list(vb))
    return st


def _sup(velocity_aware):
    return SafetySupervisor([-1e3] * 3, [1e3] * 3, velocity_aware=velocity_aware)


def test_fast_crossing_between_ticks_is_missed_by_default_but_caught_swept():
    """Two UAVs swap places within one tick: end-of-tick separation is 12 m
    (fine), but they passed through each other."""
    def run(velocity_aware):
        st = _pair((-6, 0, 0), (6, 0, 0))
        sup = _sup(velocity_aware)
        sup.begin_tick(st)
        st.uavs["a"].position, st.uavs["b"].position = [6.0, 0.0, 0.0], [-6.0, 0.0, 0.0]
        sup.check_separation(st, EventLog())
        return st.collisions
    assert run(False) == 0
    assert run(True) == 1


def test_predictive_deconfliction_deflects_a_closing_pair_before_they_meet():
    # 40 m apart, closing at 24 m/s head-on: violation in ~1.3 s
    st = _pair((-20, 0, 0), (20, 0, 0), va=(12, 0, 0), vb=(-12, 0, 0))
    sup = _sup(True)
    sup.begin_tick(st)
    sup.check_separation(st, EventLog())
    assert sup.predictive_deconflictions == 1
    ya, yb = st.uavs["a"].position[1], st.uavs["b"].position[1]
    assert abs(ya - yb) > 1.0          # pushed apart sideways
    assert st.collisions == 0


def test_non_closing_pair_is_left_alone():
    st = _pair((0, 0, 0), (20, 0, 0), va=(-5, 0, 0), vb=(5, 0, 0))  # moving apart
    sup = _sup(True)
    sup.begin_tick(st)
    sup.check_separation(st, EventLog())
    assert sup.predictive_deconflictions == 0
    assert st.uavs["a"].position == [0, 0, 0]


def test_close_pair_is_still_pushed_to_min_safe_separation():
    st = _pair((0, 0, 0), (2, 0, 0))
    sup = _sup(True)
    sup.begin_tick(st)
    sup.check_separation(st, EventLog())
    a, b = st.uavs["a"].position, st.uavs["b"].position
    assert abs(b[0] - a[0]) >= MIN_SAFE_SEPARATION_M - 1e-9


def test_default_supervisor_behaviour_is_unchanged():
    st = _pair((-20, 0, 0), (20, 0, 0), va=(12, 0, 0), vb=(-12, 0, 0))
    sup = _sup(False)
    sup.begin_tick(st)
    sup.check_separation(st, EventLog())
    assert st.uavs["a"].position == [-20, 0, 0]  # no predictive action
    assert sup.predictive_deconflictions == 0


def test_simulator_defaults_velocity_aware_only_for_dynamic_flight():
    try:
        from tests.test_adaptive_control import _mini_scenario
    except ImportError:
        import test_adaptive_control
        _mini_scenario = test_adaptive_control._mini_scenario
    from ares.sim import Simulator
    assert Simulator(_mini_scenario()).safety.velocity_aware is False
    assert Simulator(_mini_scenario(), flight_model="dynamic", flight_controller="nominal").safety.velocity_aware is True
    assert Simulator(_mini_scenario(), flight_model="dynamic", flight_controller="nominal",
                     velocity_aware_safety=False).safety.velocity_aware is False
