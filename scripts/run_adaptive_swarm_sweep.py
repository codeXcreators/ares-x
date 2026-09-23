#!/usr/bin/env python3
"""Multi-seed swarm-level sweep of the flight controllers.

For each generated scenario (ares/scenario_generator.py, varying swarm size,
geometry, PoIs, failures) and each dynamics condition, runs the simulator with
the kinematic model (reference) and the dynamic flight model under nominal PD /
adaptive / oracle controllers. Runs are paired: the same scenario + the same
injected dynamics events for every variant.

Metrics come from the event log, not the end-of-run status: the allocator
re-arms PoIs for a patrol loop once all are done, so "completion rate at the
last tick" depends on where in the loop the run ended.

    python scripts/run_adaptive_swarm_sweep.py --seeds 20
"""
import argparse
import json
import math
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

ROOT = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, ROOT)

from ares.scenario import Scenario  # noqa: E402
from ares.scenario_generator import generate_scenario  # noqa: E402
from ares.sim import Simulator  # noqa: E402

OUT = os.path.join(ROOT, "results", "processed", "adaptive_swarm_sweep.json")
SURVEY_RE = re.compile(r"survey of (\S+) complete")

CONDITIONS = ("clean", "fleet_degraded", "partial_degraded", "precision_degraded")
# extra Simulator kwargs per condition. `precision_degraded` is a deliberate
# stress test, not a typical mission: the fleet is degraded AND surveys need
# 0.75 m arrival accuracy (vs the default 5 m), so tracking precision matters.
CONDITION_KWARGS = {"precision_degraded": {"arrival_radius_m": 0.75}}
# (label, flight_model, flight_controller, velocity_aware_safety)
VARIANTS = (
    ("kinematic", "kinematic", None, None),
    ("dyn/nominal", "dynamic", "nominal", None),
    ("dyn/adaptive", "dynamic", "adaptive", None),
    ("dyn/oracle", "dynamic", "oracle", None),
    ("dyn/adaptive legacy-safety", "dynamic", "adaptive", False),
)
# surveys_completed is recorded per run but excluded from the comparison: the
# kinematic mover never re-triggers arrival for a UAV already sitting on its
# target, so its survey count is not comparable to the dynamic model's.
METRICS = ("coverage_fraction", "coverage_time_s", "priority_score",
           "connectivity_availability", "collisions", "min_separation_m", "geofence_violations")


def dynamics_events(condition: str, uav_ids: list[str], seed: int) -> list[dict]:
    if condition == "clean":
        return []
    rng = np.random.default_rng(seed)
    t = 100
    if condition in ("fleet_degraded", "precision_degraded"):
        return [{"time": t, "type": "DYNAMICS_CHANGE", "uav_id": "all",
                 "alpha": 0.75, "mass": 1.2, "drag_coeff": 0.14, "wind": [0.4, -0.3, 0.1]}]
    # partial_degraded: ~30% of the swarm, each with its own random severity
    k = max(1, round(0.3 * len(uav_ids)))
    return [{"time": t + 25 * i, "type": "DYNAMICS_CHANGE", "uav_id": uid,
             "alpha": float(rng.uniform(0.7, 0.9)), "mass": float(rng.uniform(1.1, 1.3)),
             "drag_coeff": float(rng.uniform(0.08, 0.2))}
            for i, uid in enumerate(rng.choice(uav_ids, k, replace=False))]


def coverage(sim: Simulator) -> tuple[float, float, int]:
    """(fraction of PoIs surveyed at least once, time all were first covered
    or the run length if some never were, total surveys completed)."""
    first: dict[str, float] = {}
    surveys = 0
    for e in sim.log.entries:
        m = SURVEY_RE.search(e.reason) if e.event_type == "TASK_ASSIGNMENT" else None
        if m:
            surveys += 1
            first.setdefault(m.group(1), getattr(e, "timestamp", getattr(e, "time", 0.0)))
    # only PoIs that exist at the end (injected ones included) count
    n = len(sim.state.pois)
    covered = [p for p in sim.state.pois if p in first]
    horizon = sim.scenario.duration_seconds
    t_all = max(first[p] for p in covered) if n and len(covered) == n else horizon
    return (len(covered) / n if n else 1.0), float(t_all), surveys


def run_one(args: tuple) -> dict:
    seed, condition, label, model, ctrl, va = args
    d = generate_scenario(seed)
    ids = [f"uav_{i + 1:02d}" for i in range(d["swarm"]["count"])]
    d["events"] = sorted(d["events"] + dynamics_events(condition, ids, seed), key=lambda e: e["time"])
    kw = {} if ctrl is None else {"flight_model": model, "flight_controller": ctrl}
    if va is not None:
        kw["velocity_aware_safety"] = va
    kw.update(CONDITION_KWARGS.get(condition, {}))
    sim = Simulator(Scenario.from_dict(d), **kw)
    r = sim.run()
    frac, t_all, surveys = coverage(sim)
    return {"seed": seed, "condition": condition, "variant": label,
            "coverage_fraction": frac, "coverage_time_s": t_all, "surveys_completed": surveys,
            "priority_score": r["mission"]["priority_weighted_score"],
            "connectivity_availability": r["communication"]["connectivity_availability"],
            "collisions": r["safety"]["collision_count"],
            "min_separation_m": r["safety"]["minimum_inter_uav_distance_m"],
            "geofence_violations": r["safety"]["geofence_violations"]}


def ci95(x: np.ndarray) -> float:
    return 1.96 * x.std(ddof=1) / math.sqrt(len(x)) if len(x) > 1 else float("nan")


def summarize(rows: list[dict]) -> dict:
    out: dict = {}
    for cond in CONDITIONS:
        out[cond] = {"variants": {}, "paired": {}}
        by = {lab: sorted([r for r in rows if r["condition"] == cond and r["variant"] == lab],
                          key=lambda r: r["seed"]) for lab, *_ in VARIANTS}
        for lab, rs in by.items():
            out[cond]["variants"][lab] = {
                m: {"mean": float(np.mean([r[m] for r in rs])), "ci95": float(ci95(np.array([r[m] for r in rs])))}
                for m in METRICS}
        for a, b in (("dyn/adaptive", "dyn/nominal"), ("dyn/adaptive", "dyn/oracle"),
                     ("dyn/adaptive", "dyn/adaptive legacy-safety"), ("dyn/nominal", "kinematic")):
            out[cond]["paired"][f"{a} - {b}"] = {}
            for m in METRICS:
                diff = np.array([x[m] - y[m] for x, y in zip(by[a], by[b])])
                out[cond]["paired"][f"{a} - {b}"][m] = {
                    "mean_diff": float(diff.mean()), "ci95": float(ci95(diff)),
                    "wins": int((diff > 0).sum()), "losses": int((diff < 0).sum()), "ties": int((diff == 0).sum())}
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", type=int, default=20)
    ap.add_argument("--first-seed", type=int, default=1000)  # disjoint from tuning scenarios
    ap.add_argument("--workers", type=int, default=min(12, os.cpu_count() or 1))
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()

    jobs = [(s, c, *v) for s in range(args.first_seed, args.first_seed + args.seeds)
            for c in CONDITIONS for v in VARIANTS]
    print(f"{len(jobs)} runs on {args.workers} workers", flush=True)
    with ProcessPoolExecutor(args.workers) as ex:
        rows = list(ex.map(run_one, jobs, chunksize=2))

    summary = summarize(rows)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w") as f:
        json.dump({"seeds": args.seeds, "rows": rows, "summary": summary}, f, indent=1)

    cols = ("coverage_fraction", "coverage_time_s", "collisions", "min_separation_m")
    for cond in CONDITIONS:
        print(f"\n== {cond} (n={args.seeds}, mean +/- 95% CI) ==")
        print(f"{'variant':28s}" + "".join(f"{c:>26s}" for c in cols))
        for lab, *_ in VARIANTS:
            v = summary[cond]["variants"][lab]
            print(f"{lab:28s}" + "".join(f"{v[c]['mean']:>17.2f} +/-{v[c]['ci95']:5.2f}" for c in cols))
        for pair, mets in summary[cond]["paired"].items():
            print(f"  paired {pair}: " + "  ".join(
                f"{c}={mets[c]['mean_diff']:+.2f}+/-{mets[c]['ci95']:.2f}"
                f" (W{mets[c]['wins']}/L{mets[c]['losses']})" for c in ("coverage_fraction", "collisions")))
    print(f"\nwrote {os.path.relpath(args.out, ROOT)}")


if __name__ == "__main__":
    main()
