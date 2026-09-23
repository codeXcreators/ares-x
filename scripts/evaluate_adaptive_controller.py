#!/usr/bin/env python3
"""Held-out evaluation of the adaptive controller (SPEC-02 section 5).

1. Forward-dynamics error: model f(v, u, E(history)) vs the static nominal
   predictor a = u, on unseen vehicles (acceptance: >= 40% lower error under
   +/-15% mass/thrust perturbation).
2. Latent checks: a shuffled-z ablation (causal: does z matter?) and R^2 of
   the parameter-estimation head / a linear probe against the true parameters.
3. Closed-loop waypoint missions: nominal PD vs adaptive vs oracle bound,
   across parameter regimes, with paired vehicles (same params/waypoints
   for every controller).

Uses seeds disjoint from training. Writes results/processed/adaptive_control_eval.json.
"""
import argparse
import json
import os
import sys

import numpy as np

ROOT = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, ROOT)

from ares.control.adaptive_controller import (  # noqa: E402
    AdaptiveModel, AdaptivePolicy, ControlConfig, NominalPolicy, OraclePolicy, THETA_NAMES,
)
from ares.control.training import ARENA_HI, ARENA_LO, V_NOISE, collect  # noqa: E402
from ares.dynamics import EVAL_15, NOMINAL, TRAIN, ParamRanges, PointMassQuad, VehicleParams  # noqa: E402

WEIGHTS = os.path.join(ROOT, "ares", "control", "adaptive_weights.json")
OUT = os.path.join(ROOT, "results", "processed", "adaptive_control_eval.json")
EVAL_SEED = 987654  # disjoint from training seeds (0..)
LEGS, LEG_TIMEOUT_S, ARRIVE_R, ARRIVE_V, HOLD_S = 3, 40.0, 1.0, 1.0, 5.0
SPEED_LIMITS = (6.0, 12.0)  # cruise-speed caps evaluated, m/s


def prediction_eval(model, ranges, rng, cfg, n_envs=2000):
    params = VehicleParams.sample(n_envs, rng, ranges)
    d = collect(params, OraclePolicy(params, cfg), 600, rng, cfg, act_noise=1.0, sample_p=0.02)
    z = model.encode(d["win"])
    pred = model.predict_accel(d["v"], d["u"], z)
    mse_model = float(((pred - d["a_next"]) ** 2).mean())
    mse_nominal = float(((d["u"] - d["a_next"]) ** 2).mean())
    # causal ablation: give each sample another vehicle's z. If z carried no
    # physics this would not hurt; it should be far worse than the true z.
    shuffled = model.predict_accel(d["v"], d["u"], z[rng.permutation(len(z))])
    mse_shuffled_z = float(((shuffled - d["a_next"]) ** 2).mean())
    floor = 2 * V_NOISE ** 2 / cfg.dt ** 2  # irreducible: measurement noise on a finite difference
    # linear readout of true theta from z (fit/eval on disjoint halves)
    fit = _vehicle_split(d["theta"])
    zb = np.column_stack([z, np.ones(len(z))])
    coef, *_ = np.linalg.lstsq(zb[fit], d["theta"][fit], rcond=None)
    res = d["theta"][~fit] - zb[~fit] @ coef
    var = d["theta"][~fit].var(axis=0)
    r2 = 1.0 - (res ** 2).mean(axis=0) / np.maximum(var, 1e-12)
    est = model.estimate_params(z)
    head_r2 = 1.0 - ((est - d["theta"]) ** 2).mean(axis=0) / np.maximum(d["theta"].var(axis=0), 1e-12)
    return {
        "samples": int(len(z)),
        "mse_nominal": mse_nominal, "mse_model": mse_model, "mse_shuffled_z": mse_shuffled_z, "noise_floor": floor,
        "error_reduction_pct": 100.0 * (1.0 - mse_model / mse_nominal),
        "error_reduction_above_floor_pct": 100.0 * (1.0 - max(mse_model - floor, 0) / max(mse_nominal - floor, 1e-12)),
        "z_probe_linear_r2": dict(zip(THETA_NAMES, [float(x) for x in r2])),
        "param_head_r2": dict(zip(THETA_NAMES, [float(x) for x in head_r2])),
    }


def _vehicle_split(theta):
    """Boolean fit-mask that keeps every sample of a vehicle on one side
    (its gain value is unique per vehicle), so probes are scored on unseen
    vehicles rather than unseen timesteps of seen vehicles."""
    return (theta[:, 0] * 1e9).astype(np.int64) % 2 == 0


def mission_eval(make_policy, params, rng_seed, cfg):
    """Paired missions: identical start/waypoints per seed for every policy."""
    rng = np.random.default_rng(rng_seed)
    n = params.n
    starts = rng.uniform(ARENA_LO, ARENA_HI, (n, 3))
    wps = rng.uniform(ARENA_LO, ARENA_HI, (n, LEGS, 3))
    plant = PointMassQuad(params, cfg.dt, cfg.a_max, V_NOISE, np.random.default_rng(rng_seed + 1))
    plant.reset(p=starts)
    policy = make_policy(params)
    policy.reset(n)

    leg = np.zeros(n, int)
    leg_steps = np.zeros(n, int)
    leg_time = np.full((n, LEGS), LEG_TIMEOUT_S)
    reached = np.zeros((n, LEGS), bool)
    hold_err, hold_cnt, hold_steps = np.zeros(n), np.zeros(n), np.zeros(n, int)
    timeout_steps = int(LEG_TIMEOUT_S / cfg.dt)
    hold_total = int(HOLD_S / cfg.dt)
    idx = np.arange(n)

    for _ in range(LEGS * timeout_steps + hold_total):
        active = leg < LEGS
        goal = wps[idx, np.minimum(leg, LEGS - 1)]
        v_obs = plant.observe_velocity()
        u, _ = policy.act(plant.p, v_obs, goal)
        plant.step(u)
        err = np.linalg.norm(goal - plant.p, axis=1)

        leg_steps += active
        arrived = active & (err < ARRIVE_R) & (np.linalg.norm(plant.v, axis=1) < ARRIVE_V)
        timed_out = active & ~arrived & (leg_steps >= timeout_steps)
        for m, ok in ((arrived, True), (timed_out, False)):
            i = np.where(m)[0]
            if len(i):
                leg_time[i, leg[i]] = np.minimum(leg_steps[i] * cfg.dt, LEG_TIMEOUT_S)
                reached[i, leg[i]] = ok
        adv = arrived | timed_out
        leg = np.where(adv, leg + 1, leg)
        leg_steps = np.where(adv, 0, leg_steps)

        holding = ~active
        hold_steps += holding
        rec = holding & (hold_steps > hold_total // 2)
        hold_err += np.where(rec, err, 0.0)
        hold_cnt += rec
    return {
        "leg_success_rate": float(reached.mean()),
        "mission_success_rate": float(reached.all(axis=1).mean()),
        "mean_leg_time_s": float(leg_time.mean()),
        "hold_error_m": float((hold_err / np.maximum(hold_cnt, 1)).mean()),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", default=WEIGHTS)
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--envs", type=int, default=300)
    args = ap.parse_args()

    cfg = ControlConfig()
    model = AdaptiveModel.load(args.weights)
    results = {"prediction": {}, "missions": {}}

    print("== forward-dynamics prediction error (held-out) ==")
    for name, rng_ranges in (("eval_15pct", EVAL_15), ("train_range", TRAIN)):
        r = prediction_eval(model, rng_ranges, np.random.default_rng(EVAL_SEED), cfg)
        results["prediction"][name] = r
        print(f"{name:12s} nominal={r['mse_nominal']:.3f}  model={r['mse_model']:.3f}  "
              f"shuffled_z={r['mse_shuffled_z']:.3f}  floor={r['noise_floor']:.3f}  "
              f"reduction={r['error_reduction_pct']:.1f}%")
        for key, label in (("z_probe_linear_r2", "linear probe of z"), ("param_head_r2", "param head")):
            r2 = {k: round(v, 2) for k, v in r[key].items()}
            print(f"{'':12s}R2 {label}: {r2}")

    interview = ParamRanges(alpha=(0.86, 0.86), mass=(1.15, 1.15), drag=(0.14, 0.14))
    regimes = {"nominal": NOMINAL, "interview_case": interview, "eval_15pct": EVAL_15, "train_range": TRAIN}
    print("\n== closed-loop waypoint missions (paired) ==")
    print(f"{'regime':15s}{'vmax':>5s} {'controller':14s}{'mission_ok':>11s}{'leg_ok':>8s}{'leg_time_s':>11s}{'hold_err_m':>11s}")
    for vmax in SPEED_LIMITS:
        vcfg = ControlConfig(v_max=vmax)
        makers = {
            "nominal_pd": lambda p: NominalPolicy(vcfg),
            "adaptive": lambda p: AdaptivePolicy(model, vcfg),
            "oracle_bound": lambda p: OraclePolicy(p, vcfg),
        }
        for rname, ranges in regimes.items():
            params = VehicleParams.sample(args.envs, np.random.default_rng(EVAL_SEED + 7), ranges)
            key = f"{rname}@{vmax:g}"
            results["missions"][key] = {}
            for cname, mk in makers.items():
                m = mission_eval(mk, params, EVAL_SEED + 11, vcfg)
                results["missions"][key][cname] = m
                print(f"{rname:15s}{vmax:5.0f} {cname:14s}{m['mission_success_rate']:11.2f}{m['leg_success_rate']:8.2f}"
                      f"{m['mean_leg_time_s']:11.2f}{m['hold_error_m']:11.3f}")

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w") as f:
        json.dump(results, f, indent=2)
    print(f"\nwrote {os.path.relpath(args.out, ROOT)}")


if __name__ == "__main__":
    main()
