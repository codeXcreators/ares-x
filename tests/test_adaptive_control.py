"""Tests for the point-mass plant and the adaptive controller (SPEC-02)."""
import os

import numpy as np

from ares.control.adaptive_controller import (
    AdaptiveDroneController, AdaptiveModel, AdaptivePolicy, ControlConfig,
    HistoryBuffer, HISTORY_LEN, NominalPolicy, OraclePolicy,
)
from ares.control.mlp import MLP
from ares.control.training import collect, train
from ares.dynamics import GRAVITY, PointMassQuad, VehicleParams, clip_accel
from ares.state import UAVState

CFG = ControlConfig()
WEIGHTS = os.path.join(os.path.dirname(__file__), "..", "ares", "control", "adaptive_weights.json")


def _run(policy, params, goal, steps=1500, start=(0.0, 0.0, 0.0)):
    plant = PointMassQuad(params, CFG.dt, CFG.a_max)
    plant.reset(p=np.array([start], float))
    policy.reset(params.n)
    goal = np.array([goal], float)
    for _ in range(steps):
        u, _ = policy.act(plant.p, plant.observe_velocity(), goal)
        plant.step(u)
    return plant


def test_nominal_vehicle_hovers_with_zero_command():
    plant = PointMassQuad(VehicleParams.nominal(1))
    for _ in range(100):
        plant.step(np.zeros((1, 3)))
    assert np.allclose(plant.v, 0.0) and np.allclose(plant.p, 0.0)


def test_thrust_loss_makes_uncompensated_hover_sink():
    """k < 1 with u = 0: sinks at (1 - k) g."""
    plant = PointMassQuad(VehicleParams.single(alpha=0.8))
    plant.step(np.zeros((1, 3)))
    assert np.isclose(plant.accel(np.zeros((1, 3)))[0, 2], -(1 - 0.8) * GRAVITY)


def test_drag_is_quadratic_and_opposes_velocity():
    plant = PointMassQuad(VehicleParams.single(drag_coeff=0.14))
    plant.reset(v=np.array([[4.0, 0.0, 0.0]]))
    a = plant.accel(np.zeros((1, 3)))[0]
    assert np.isclose(a[0], -0.14 * 16.0) and a[0] < 0


def test_command_saturation():
    u = clip_accel(np.array([[30.0, 40.0, 0.0]]), 10.0)
    assert np.isclose(np.linalg.norm(u), 10.0)


def test_oracle_reaches_goal_under_perturbation():
    prm = VehicleParams.single(alpha=0.86, mass=1.15, drag_coeff=0.14, wind=(0.4, -0.3, 0.1))
    plant = _run(OraclePolicy(prm, CFG), prm, (10.0, 5.0, 3.0))
    assert np.linalg.norm(plant.p[0] - [10.0, 5.0, 3.0]) < 0.05


def test_nominal_pd_has_steady_state_error_under_thrust_loss():
    """The failure the adaptive controller exists to fix."""
    prm = VehicleParams.single(alpha=0.86, mass=1.15)
    plant = _run(NominalPolicy(CFG), prm, (0.0, 0.0, 5.0))
    assert abs(plant.p[0, 2] - 5.0) > 0.2


def test_history_buffer_fills_after_history_len_transitions():
    h = HistoryBuffer(2, CFG.dt)
    for i in range(HISTORY_LEN + 1):
        h.observe(np.zeros((2, 3)))
        assert h.full == (i >= HISTORY_LEN)
        h.record_action(np.zeros((2, 3)))
    assert h.window().shape == (2, HISTORY_LEN * 9)


def test_mlp_backward_matches_numerical_gradient():
    rng = np.random.default_rng(0)
    net = MLP([4, 5, 3], rng)
    x, y = rng.normal(size=(6, 4)), rng.normal(size=(6, 3))
    loss = lambda: float(((net.forward(x) - y) ** 2).mean())
    net.backward(2.0 * (net.forward(x) - y) / y.size)
    w = net.W[0]
    analytic = net.gW[0][1, 2]
    eps = 1e-6
    w[1, 2] += eps
    hi = loss()
    w[1, 2] -= 2 * eps
    lo = loss()
    w[1, 2] += eps
    assert np.isclose(analytic, (hi - lo) / (2 * eps), rtol=1e-4)


def test_untrained_model_is_exactly_nominal_until_trained():
    """Residual heads start ~0, so before training the adaptive policy must
    not do anything wild."""
    model = AdaptiveModel(rng=np.random.default_rng(0))
    prm = VehicleParams.nominal(1)
    a = _run(AdaptivePolicy(model, CFG), prm, (5.0, 0.0, 0.0), steps=1000)
    b = _run(NominalPolicy(CFG), prm, (5.0, 0.0, 0.0), steps=1000)
    assert np.linalg.norm(a.p - b.p) < 0.5


def test_quick_training_reduces_dynamics_error():
    logs = []
    model, meta = train(seed=1, n_envs=200, n_steps=500, dyn_epochs=8, policy_epochs=4,
                        dagger_rounds=0, log=logs.append)
    rng = np.random.default_rng(99)
    prm = VehicleParams.sample(100, rng)
    d = collect(prm, OraclePolicy(prm, CFG), 300, rng, CFG, act_noise=1.0, sample_p=0.1)
    pred = model.predict_accel(d["v"], d["u"], model.encode(d["win"]))
    err_model = ((pred - d["a_next"]) ** 2).mean()
    err_nominal = ((d["u"] - d["a_next"]) ** 2).mean()
    assert err_model < 0.5 * err_nominal


def test_shipped_weights_beat_nominal_under_perturbation():
    prm = VehicleParams.single(alpha=0.86, mass=1.15, drag_coeff=0.14)
    model = AdaptiveModel.load(WEIGHTS)
    adaptive = _run(AdaptivePolicy(model, CFG), prm, (0.0, 0.0, 5.0))
    nominal = _run(NominalPolicy(CFG), prm, (0.0, 0.0, 5.0))
    assert abs(adaptive.p[0, 2] - 5.0) < 0.1 < abs(nominal.p[0, 2] - 5.0)


def test_drone_controller_interface_returns_command_and_latent():
    ctrl = AdaptiveDroneController(weights_path=WEIGHTS)
    uav = UAVState(id="uav_01", position=[0.0, 0.0, 10.0], home_position=[0.0, 0.0, 0.0])
    for _ in range(HISTORY_LEN + 3):
        cmd, z = ctrl.step(uav, np.array([10.0, 0.0, 10.0]))
    assert cmd.accel.shape == (3,) and z.shape == (ctrl.z_dim,)
    assert np.linalg.norm(cmd.accel) <= CFG.a_max + 1e-9


# ---- simulator integration (opt-in dynamic flight model) -------------------

def _mini_scenario(events=None, duration=60):
    from ares.scenario import Scenario
    return Scenario.from_dict({
        "scenario": {"name": "mini", "seed": 3, "duration_seconds": duration, "dt_seconds": 1.0,
                     "geofence": {"min": [-100, -100, 0], "max": [200, 200, 100]}},
        "gcs": {"position": [0, 0, 0]},
        "swarm": {"count": 2, "max_speed_mps": 8.0, "comm_range_m": 200.0,
                  "battery_drain_rate_pct_per_s": 0.01, "home_position": [0, 0, 0]},
        "pois": [{"id": "poi_01", "position": [40, 20, 20], "priority": 0.9, "deadline": 200}],
        "events": events or [],
    })


def test_default_simulator_has_no_flight_model():
    from ares.sim import Simulator
    assert Simulator(_mini_scenario()).flight is None


def test_dynamic_flight_completes_a_poi_and_exposes_latent():
    from ares.sim import Simulator
    sim = Simulator(_mini_scenario(duration=90), flight_model="dynamic", flight_controller="adaptive")
    sim.run()
    # the allocator re-arms PoIs once all are done (patrol loop), so check the
    # event log for a completed survey, not the end-of-run status
    assert any("survey of poi_01 complete" in e.reason for e in sim.log.entries)
    assert set(sim.flight.latent) == {"uav_01", "uav_02"}


def test_dynamics_change_event_applies_and_is_logged():
    from ares.sim import Simulator
    ev = [{"time": 5, "type": "DYNAMICS_CHANGE", "uav_id": "uav_01", "alpha": 0.7, "mass": 1.2}]
    sim = Simulator(_mini_scenario(ev, duration=10), flight_model="dynamic", flight_controller="nominal")
    sim.run()
    i = sim.flight.ids.index("uav_01")
    assert np.isclose(sim.flight.params.gain[i], 0.7 / 1.2)
    assert np.isclose(sim.flight.params.gain[1 - i], 1.0)  # other UAV untouched
    assert any(e.event_type == "DYNAMICS_CHANGE" for e in sim.log.entries)


def test_dynamics_change_event_is_ignored_by_kinematic_sim():
    from ares.sim import Simulator
    ev = [{"time": 5, "type": "DYNAMICS_CHANGE", "uav_id": "all", "alpha": 0.5}]
    sim = Simulator(_mini_scenario(ev, duration=10))
    sim.run()
    assert not any(e.event_type == "DYNAMICS_CHANGE" for e in sim.log.entries)


def test_grounded_uav_does_not_sink_through_the_floor():
    from ares.sim import Simulator
    sc = _mini_scenario([{"time": 0, "type": "DYNAMICS_CHANGE", "uav_id": "all", "alpha": 0.7}], duration=1)
    sim = Simulator(sc, flight_model="dynamic", flight_controller="nominal")
    for u in sim.state.uavs.values():
        u.position = [0.0, 0.0, 0.0]
        u.target = None
    for _ in range(20):
        sim.step()
    assert all(u.position[2] >= 0.0 for u in sim.state.uavs.values())
    assert sim.state.geofence_violations == 0


def test_invalid_flight_options_are_rejected():
    import pytest
    from ares.sim import Simulator
    with pytest.raises(ValueError):
        Simulator(_mini_scenario(), flight_model="warp")
    with pytest.raises(ValueError):
        Simulator(_mini_scenario(), flight_model="dynamic", flight_controller="magic")


# ---- readable parameter estimate, per-UAV speed limits, arrival radius -----

def test_param_head_recovers_thrust_gain_on_unseen_vehicles():
    """Thrust gain is the parameter the estimate is trusted for."""
    model = AdaptiveModel.load(WEIGHTS)
    rng = np.random.default_rng(4242)
    prm = VehicleParams.sample(200, rng)
    d = collect(prm, OraclePolicy(prm, CFG), 300, rng, CFG, act_noise=1.0, sample_p=0.1)
    est = model.estimate_params(model.encode(d["win"]))
    truth = d["theta"]
    r2 = 1.0 - ((est[:, 0] - truth[:, 0]) ** 2).mean() / truth[:, 0].var()
    assert r2 > 0.9


def test_drone_controller_exposes_named_estimate():
    ctrl = AdaptiveDroneController(weights_path=WEIGHTS)
    uav = UAVState(id="u", position=[0.0, 0.0, 10.0], home_position=[0.0, 0.0, 0.0])
    for _ in range(HISTORY_LEN + 3):
        _, z = ctrl.step(uav, np.array([10.0, 0.0, 10.0]))
    est = ctrl.estimate_params(z)
    assert set(est) == {"gain", "drag", "bias_x", "bias_y", "bias_z"}


def test_flight_model_uses_each_uavs_speed_capped_at_trained_range():
    from ares.flight import V_MAX_TRAINED
    from ares.sim import Simulator
    sim = Simulator(_mini_scenario(), flight_model="dynamic", flight_controller="nominal")
    sim.state.uavs["uav_01"].max_speed = 20.0  # above the trained range
    from ares.flight import DynamicFlightModel
    fm = DynamicFlightModel(sim.state, controller="nominal")
    assert fm.cfg.v_max[fm.ids.index("uav_01"), 0] == V_MAX_TRAINED
    assert fm.cfg.v_max[fm.ids.index("uav_02"), 0] == 8.0  # scenario max_speed


def test_high_speed_adaptive_still_reaches_goal_under_perturbation():
    prm = VehicleParams.single(alpha=0.86, mass=1.15, drag_coeff=0.14)
    cfg = ControlConfig(v_max=12.0)
    plant = PointMassQuad(prm, cfg.dt, cfg.a_max)
    plant.reset()
    pol = AdaptivePolicy(AdaptiveModel.load(WEIGHTS), cfg)
    pol.reset(1)
    goal = np.array([[150.0, 60.0, 20.0]])
    for _ in range(4000):
        u, _ = pol.act(plant.p, plant.observe_velocity(), goal)
        plant.step(u)
    assert np.linalg.norm(plant.p - goal) < 0.5


def test_arrival_radius_is_configurable_and_defaults_to_config():
    from ares import sim as sim_mod
    from ares.sim import Simulator
    assert Simulator(_mini_scenario()).arrival_radius_m == sim_mod.POI_ARRIVAL_RADIUS_M
    assert Simulator(_mini_scenario(), arrival_radius_m=0.5).arrival_radius_m == 0.5


def test_tight_arrival_radius_needs_the_adaptive_controller():
    """The scenario where precision matters: with a degraded vehicle and a
    0.75 m survey radius, nominal PD (which sags ~1 m) never registers the
    survey, adaptive does."""
    from ares.sim import Simulator
    ev = [{"time": 0, "type": "DYNAMICS_CHANGE", "uav_id": "all", "alpha": 0.75, "mass": 1.2, "drag_coeff": 0.14}]

    def surveyed(ctrl):
        sim = Simulator(_mini_scenario(ev, duration=120), flight_model="dynamic",
                        flight_controller=ctrl, arrival_radius_m=0.75)
        sim.run()
        return any("survey of poi_01 complete" in e.reason for e in sim.log.entries)

    assert surveyed("adaptive")
    assert not surveyed("nominal")
