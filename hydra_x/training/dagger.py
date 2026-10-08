"""Stage B: DAgger-style data aggregation (spec_doc-2.md section 26).

Addresses the specific, measured problem found in the ablation study
(docs/ablation_results.md): Stage-A pure behavior cloning trains a policy
that matches the oracle well on a fixed, pre-recorded trajectory
(windowed accuracy 0.96+), but a *live* rollout driven by that same policy
drifts away from the oracle's trajectory over time (compounding error) --
a textbook distribution-shift symptom, not a bug in the architecture.

DAgger fixes this by re-rolling the training scenarios with the *current*
policy (partially) driving the simulator, while still recording what the
oracle would have done at every state actually visited -- so the next
training round sees labeled examples of exactly the states the policy's
own mistakes lead to, not just the oracle's own trajectory.

This implementation aggregates data across rounds (never discards earlier
rounds) and continues training the same pipeline in place across rounds
(cheaper than reinitializing from scratch each round, since the Stage-A
warm start is itself valuable); see module docstring caveats in
`dataset.py::rollout_full_mixed`.

Usage:
    python -m hydra_x.training.dagger --scenarios 20 --ticks 150
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from hydra_x.evaluation.evaluate import evaluate_pipeline
from hydra_x.hsn.meta_controller import MISSION_PHASES
from hydra_x.hsn.pipeline import HSNPipeline
from hydra_x.sim.scenario import scenario_split
from hydra_x.training.behavior_cloning import evaluate_full_accuracy, train_full_hsn, train_meta_controller
from hydra_x.training.dataset import generate_full_dataset, rollout_full_mixed

WEIGHTS_DIR = Path(__file__).parent.parent / "weights"
# Standard DAgger mixing schedule: round 0 is pure Stage-A (oracle-driven,
# policy_prob=0 -- just the ordinary behavior-cloning dataset); later rounds
# increasingly let the current policy drive the rollout, so training data
# increasingly reflects states the policy itself visits.
DEFAULT_SCHEDULE = [0.0, 0.3, 0.6, 1.0]


def run_dagger(pipeline: HSNPipeline, train_ids: list[str], val_ids: list[str], test_ids: list[str],
               ticks: int, schedule: list[float] = DEFAULT_SCHEDULE, epochs_per_round: int = 4,
               meta_epochs: int = 300, lr: float = 5e-3, meta_lr: float = 1e-2, window: int = 8,
               seed_base: int = 1000) -> dict:
    val_rollouts = generate_full_dataset(val_ids, ticks_per_scenario=ticks, seed_base=5000)

    aggregated: list = []
    history = []

    for round_idx, policy_prob in enumerate(schedule):
        print(f"\n=== DAgger round {round_idx}: policy_prob={policy_prob} ===")
        if policy_prob == 0.0:
            round_rollouts = generate_full_dataset(train_ids, ticks_per_scenario=ticks,
                                                    seed_base=seed_base + round_idx * 10_000)
        else:
            round_rollouts = [
                rollout_full_mixed(sid, seed_base + round_idx * 10_000 + i, pipeline, policy_prob, ticks=ticks)
                for i, sid in enumerate(train_ids)
            ]
        aggregated += round_rollouts
        print(f"  aggregated dataset now has {len(aggregated)} scenario rollouts "
              f"({len(round_rollouts)} new this round)")

        if round_idx == 0:
            Xm = np.stack([f for r in aggregated for f in r.meta_features])
            ym = np.array([MISSION_PHASES.index(p) for r in aggregated for p in r.phase_labels])
            train_meta_controller(pipeline.meta, Xm, ym, epochs=meta_epochs, lr=meta_lr)

        train_full_hsn(pipeline, aggregated, uav=True, window=window, epochs=epochs_per_round, lr=lr)
        uav_val_acc = evaluate_full_accuracy(pipeline, val_rollouts, uav=True, window=window)
        train_full_hsn(pipeline, aggregated, uav=False, window=window, epochs=epochs_per_round, lr=lr)
        snake_val_acc = evaluate_full_accuracy(pipeline, val_rollouts, uav=False, window=window)

        mission_metrics = evaluate_pipeline(pipeline, test_ids, ticks=ticks, seed_base=9000)
        print(f"  uav_val_acc={uav_val_acc:.3f}  snake_val_acc={snake_val_acc:.3f}  mission={mission_metrics}")
        history.append({
            "round": round_idx, "policy_prob": policy_prob, "n_aggregated_rollouts": len(aggregated),
            "uav_val_acc": uav_val_acc, "snake_val_acc": snake_val_acc, **mission_metrics,
        })

    return {"history": history}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scenarios", type=int, default=20)
    ap.add_argument("--ticks", type=int, default=150)
    ap.add_argument("--epochs-per-round", type=int, default=4)
    ap.add_argument("--meta-epochs", type=int, default=300)
    ap.add_argument("--lr", type=float, default=5e-3)
    ap.add_argument("--meta-lr", type=float, default=1e-2)
    ap.add_argument("--window", type=int, default=8)
    ap.add_argument("--out", type=str, default=None)
    args = ap.parse_args()

    train_ids, val_ids, test_ids = scenario_split(total=args.scenarios)
    print(f"scenario split: train={len(train_ids)} val={len(val_ids)} test={len(test_ids)}")

    pipeline = HSNPipeline(seed=0, window=args.window)
    result = run_dagger(pipeline, train_ids, val_ids, test_ids, ticks=args.ticks,
                         epochs_per_round=args.epochs_per_round, meta_epochs=args.meta_epochs,
                         lr=args.lr, meta_lr=args.meta_lr, window=args.window)

    print("\n=== summary across rounds ===")
    cols = ["round", "policy_prob", "uav_val_acc", "snake_val_acc", "action_agreement_rate",
            "safety_intervention_rate", "targets_resolved_frac"]
    print(" | ".join(cols))
    for row in result["history"]:
        print(" | ".join(f"{row.get(c):.3f}" if isinstance(row.get(c), float) else str(row.get(c)) for c in cols))

    if args.out:
        Path(args.out).write_text(json.dumps(result, indent=2))
        print(f"\nresults saved to {args.out}")

    WEIGHTS_DIR.mkdir(exist_ok=True)
    from hydra_x.training.train import save_weights
    save_weights(pipeline)
    print(f"weights saved to {WEIGHTS_DIR}")


if __name__ == "__main__":
    main()
