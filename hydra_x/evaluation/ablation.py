"""Required ablation studies (spec_doc-2.md section 59).

Trains the full HSN pipeline and five single-component-ablated variants
(remove CMF / TWE / SGN / task assignment / safety shield, one at a time)
on the *same* train/val/test scenario split and expert rollouts, then
reports windowed policy accuracy (train/val) and mission-level metrics
(test) for each variant side by side.

This is both an engineering sanity check and, per spec section 56/59,
direct evidence for a non-obviousness argument: if removing a component
measurably hurts mission outcomes, that's concrete support for "this
component matters," not just an architectural assertion.

Usage:
    python -m hydra_x.evaluation.ablation --scenarios 16 --ticks 120 --epochs 6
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
from hydra_x.training.dataset import generate_full_dataset

VARIANTS = {
    "full": frozenset(),
    "no_cmf": frozenset({"cmf"}),
    "no_twe": frozenset({"twe"}),
    "no_sgn": frozenset({"sgn"}),
    "no_task_assignment": frozenset({"task_assignment"}),
    "no_safety_shield": frozenset({"safety_shield"}),
}
# safety_shield ablation doesn't affect training (the shield only runs at
# pipeline.decide() time, never inside train_full_hsn), so it trains exactly
# like "full" and is only distinguished at the evaluate_pipeline() step.
TRAINING_ABLATE = {name: (ablate - {"safety_shield"}) for name, ablate in VARIANTS.items()}


def run(scenarios: int, ticks: int, epochs: int, meta_epochs: int, lr: float, meta_lr: float, window: int) -> dict:
    train_ids, val_ids, test_ids = scenario_split(total=scenarios)
    print(f"scenario split: train={len(train_ids)} val={len(val_ids)} test={len(test_ids)}")

    print("rolling out expert demonstrations (shared across all ablation variants)...")
    train_rollouts = generate_full_dataset(train_ids, ticks_per_scenario=ticks, seed_base=1000)
    val_rollouts = generate_full_dataset(val_ids, ticks_per_scenario=ticks, seed_base=5000)

    Xm_tr = np.stack([f for r in train_rollouts for f in r.meta_features])
    ym_tr = np.array([MISSION_PHASES.index(p) for r in train_rollouts for p in r.phase_labels])

    results = {}
    for name, ablate in VARIANTS.items():
        print(f"\n=== variant: {name} (ablate={sorted(ablate) or 'none'}) ===")
        pipeline = HSNPipeline(seed=0, window=window, ablate=ablate)
        train_meta_controller(pipeline.meta, Xm_tr, ym_tr, epochs=meta_epochs, lr=meta_lr)

        # IMPORTANT: TWE/SGN weights are shared across the UAV and snake
        # stacks (by design -- see training/train.py's module docstring), so
        # UAV accuracy measured before vs. after snake-stack training gives
        # different numbers (snake training keeps moving the shared
        # TWE/SGN weights). Evaluating each stack's accuracy immediately
        # after *its own* training call -- matching training/train.py's
        # order -- keeps this ablation study's numbers comparable to the
        # standalone trainer's reported numbers, not just internally
        # consistent across ablation variants.
        train_ablate = TRAINING_ABLATE[name]
        train_full_hsn(pipeline, train_rollouts, uav=True, window=window, epochs=epochs, lr=lr, ablate=train_ablate)
        uav_val_acc = evaluate_full_accuracy(pipeline, val_rollouts, uav=True, window=window, ablate=train_ablate)

        train_full_hsn(pipeline, train_rollouts, uav=False, window=window, epochs=epochs, lr=lr, ablate=train_ablate)
        snake_val_acc = evaluate_full_accuracy(pipeline, val_rollouts, uav=False, window=window, ablate=train_ablate)

        mission_metrics = evaluate_pipeline(pipeline, test_ids, ticks=ticks, seed_base=9000)

        print(f"  uav_val_acc={uav_val_acc:.3f}  snake_val_acc={snake_val_acc:.3f}  mission={mission_metrics}")
        results[name] = {
            "ablate": sorted(ablate),
            "uav_val_acc": uav_val_acc,
            "snake_val_acc": snake_val_acc,
            **mission_metrics,
        }
    return results


def print_table(results: dict) -> str:
    cols = ["uav_val_acc", "snake_val_acc", "action_agreement_rate", "safety_intervention_rate", "targets_resolved_frac"]
    lines = ["| variant | " + " | ".join(cols) + " |", "|---" * (len(cols) + 1) + "|"]
    for name, r in results.items():
        row = [name] + [f"{r[c]:.3f}" if isinstance(r.get(c), (int, float)) and not np.isnan(r.get(c, np.nan)) else "nan" for c in cols]
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scenarios", type=int, default=16)
    ap.add_argument("--ticks", type=int, default=120)
    ap.add_argument("--epochs", type=int, default=6)
    ap.add_argument("--meta-epochs", type=int, default=200)
    ap.add_argument("--lr", type=float, default=5e-3)
    ap.add_argument("--meta-lr", type=float, default=1e-2)
    ap.add_argument("--window", type=int, default=8)
    ap.add_argument("--out", type=str, default=None, help="optional path to write results JSON")
    args = ap.parse_args()

    results = run(args.scenarios, args.ticks, args.epochs, args.meta_epochs, args.lr, args.meta_lr, args.window)
    table = print_table(results)
    print("\n" + table)

    if args.out:
        Path(args.out).write_text(json.dumps(results, indent=2))
        print(f"\nresults saved to {args.out}")


if __name__ == "__main__":
    main()
