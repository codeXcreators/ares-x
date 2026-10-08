"""Entry point: full Stage-A behavior cloning for the whole HSN pipeline.

Usage:
    python -m hydra_x.training.train --scenarios 20 --ticks 150 --epochs 8

Generates expert rollouts (rule_based.RuleBasedPlanner driving the
simulator), then trains -- with real gradients, nothing left as a frozen
random projection:
  - Meta-Controller: supervised softmax classifier over world summaries.
  - CMF + TWE (GRU, full BPTT) + SGN (graph attention, full backward) +
    UAVPolicy: jointly, per `training.behavior_cloning.train_full_hsn`.
  - CMF + TWE + SGN + SnakePolicy: same, with the snake's own CMF/policy
    (TWE and SGN cells are shared across both calls, so a single pair of
    recurrent/graph weights ends up trained on the union of UAV + snake
    experience).

Reports train/val accuracy for every component and saves every trained
component's weights to hydra_x/weights/. Finally evaluates the resulting
pipeline on the held-out test split (never seen during training) with
evaluation/evaluate.py's decision-agreement / safety-intervention / mission
-progress metrics.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from hydra_x.evaluation.evaluate import evaluate_pipeline
from hydra_x.hsn.pipeline import HSNPipeline
from hydra_x.sim.scenario import scenario_split
from hydra_x.training.behavior_cloning import (
    accuracy,
    evaluate_full_accuracy,
    train_full_hsn,
    train_meta_controller,
)
from hydra_x.training.dataset import generate_full_dataset, meta_arrays

WEIGHTS_DIR = Path(__file__).parent.parent / "weights"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scenarios", type=int, default=20, help="total scenarios (split 70/15/15 train/val/test)")
    ap.add_argument("--ticks", type=int, default=150)
    ap.add_argument("--epochs", type=int, default=8, help="epochs for the full BPTT/SGN joint trainer")
    ap.add_argument("--meta-epochs", type=int, default=300)
    ap.add_argument("--lr", type=float, default=5e-3)
    ap.add_argument("--meta-lr", type=float, default=1e-2)
    ap.add_argument("--window", type=int, default=8, help="TWE BPTT unroll length")
    args = ap.parse_args()

    train_ids, val_ids, test_ids = scenario_split(total=args.scenarios)
    print(f"scenario split: train={len(train_ids)} val={len(val_ids)} test={len(test_ids)}")

    pipeline = HSNPipeline(seed=0)

    print("rolling out expert (rule-based) demonstrations...")
    train_rollouts = generate_full_dataset(train_ids, ticks_per_scenario=args.ticks, difficulty="normal", seed_base=1000)
    val_rollouts = generate_full_dataset(val_ids, ticks_per_scenario=args.ticks, difficulty="normal", seed_base=5000)
    print(f"  {len(train_rollouts)} train scenarios, {len(val_rollouts)} val scenarios, {args.ticks} ticks each")

    # --- Meta-Controller (single-step supervised, no BPTT needed) ---
    print("training meta-controller...")
    train_samples_flat = [
        (rollout.meta_features[t], rollout.phase_labels[t])
        for rollout in train_rollouts for t in range(len(rollout.phase_labels))
    ]
    val_samples_flat = [
        (rollout.meta_features[t], rollout.phase_labels[t])
        for rollout in val_rollouts for t in range(len(rollout.phase_labels))
    ]
    import numpy as np
    from hydra_x.hsn.meta_controller import MISSION_PHASES
    Xm_tr = np.stack([f for f, _ in train_samples_flat])
    ym_tr = np.array([MISSION_PHASES.index(p) for _, p in train_samples_flat])
    Xm_val = np.stack([f for f, _ in val_samples_flat])
    ym_val = np.array([MISSION_PHASES.index(p) for _, p in val_samples_flat])

    losses = train_meta_controller(pipeline.meta, Xm_tr, ym_tr, epochs=args.meta_epochs, lr=args.meta_lr)
    print(f"  final train loss={losses[-1]:.4f}  "
          f"train_acc={accuracy(pipeline.meta.model.forward, Xm_tr, ym_tr):.3f}  "
          f"val_acc={accuracy(pipeline.meta.model.forward, Xm_val, ym_val):.3f}")

    # --- UAV: CMF + TWE(BPTT) + SGN(backward) + policy, jointly ---
    print("training UAV stack (CMF + TWE + SGN + policy, joint BPTT)...")
    uav_losses = train_full_hsn(pipeline, train_rollouts, uav=True, window=args.window,
                                 epochs=args.epochs, lr=args.lr)
    print(f"  per-epoch loss: {[round(l, 4) for l in uav_losses]}")
    print(f"  train_acc={evaluate_full_accuracy(pipeline, train_rollouts, uav=True, window=args.window):.3f}  "
          f"val_acc={evaluate_full_accuracy(pipeline, val_rollouts, uav=True, window=args.window):.3f}")

    # --- Snake: CMF + TWE(BPTT) + SGN(backward) + policy, jointly ---
    print("training snake stack (CMF + TWE + SGN + policy, joint BPTT)...")
    snake_losses = train_full_hsn(pipeline, train_rollouts, uav=False, window=args.window,
                                   epochs=args.epochs, lr=args.lr)
    print(f"  per-epoch loss: {[round(l, 4) for l in snake_losses]}")
    print(f"  train_acc={evaluate_full_accuracy(pipeline, train_rollouts, uav=False, window=args.window):.3f}  "
          f"val_acc={evaluate_full_accuracy(pipeline, val_rollouts, uav=False, window=args.window):.3f}")

    WEIGHTS_DIR.mkdir(exist_ok=True)
    save_weights(pipeline)
    print(f"weights saved to {WEIGHTS_DIR}")

    print("evaluating trained pipeline on held-out test scenarios (never used in training)...")
    metrics = evaluate_pipeline(pipeline, test_ids, ticks=args.ticks, seed_base=9000)
    print(f"  {metrics}")


def save_weights(pipeline: HSNPipeline) -> None:
    (WEIGHTS_DIR / "cmf_uav.json").write_text(json.dumps(pipeline.cmf_uav.to_list()))
    (WEIGHTS_DIR / "cmf_snake.json").write_text(json.dumps(pipeline.cmf_snake.to_list()))
    (WEIGHTS_DIR / "meta_controller.json").write_text(json.dumps(pipeline.meta.to_list()))
    (WEIGHTS_DIR / "uav_policy.json").write_text(json.dumps(pipeline.uav_policy.to_list()))
    (WEIGHTS_DIR / "snake_policy.json").write_text(json.dumps(pipeline.snake_policy.to_list()))
    (WEIGHTS_DIR / "twe.json").write_text(json.dumps(pipeline.twe.cell.to_dict()))
    (WEIGHTS_DIR / "sgn.json").write_text(json.dumps(pipeline.sgn.to_dict()))


def load_weights(pipeline: HSNPipeline) -> None:
    """Replaces every trained component on `pipeline` with one reconstructed
    from the weights saved in hydra_x/weights/ (in place, same attribute names)."""
    from hydra_x.hsn.cmf import CrossModalFusion
    from hydra_x.hsn.meta_controller import MetaController
    from hydra_x.hsn.policies import SnakePolicy, UAVPolicy
    from hydra_x.hsn.sgn import SwarmGraphNetwork
    from hydra_x.hsn.twe import GRUCell

    def _load(path):
        return json.loads((WEIGHTS_DIR / path).read_text())

    pipeline.cmf_uav = CrossModalFusion(embed_dim=pipeline.cmf_uav.embed_dim,
                                         raw_dim=pipeline.cmf_uav.raw_dim, weights=_load("cmf_uav.json"))
    pipeline.cmf_snake = CrossModalFusion(embed_dim=pipeline.cmf_snake.embed_dim,
                                           raw_dim=pipeline.cmf_snake.raw_dim, weights=_load("cmf_snake.json"))
    pipeline.meta = MetaController(weights=_load("meta_controller.json"))
    pipeline.uav_policy = UAVPolicy(pipeline.cmf_uav.embed_dim, pipeline.twe.hidden_dim, pipeline.sgn.out_dim,
                                     weights=_load("uav_policy.json"))
    pipeline.snake_policy = SnakePolicy(pipeline.cmf_snake.embed_dim, pipeline.twe.hidden_dim, pipeline.sgn.out_dim,
                                         weights=_load("snake_policy.json"))
    pipeline.twe.cell = GRUCell(pipeline.twe.cell.input_dim, pipeline.twe.hidden_dim, weights=_load("twe.json"))
    sgn_w = _load("sgn.json")
    pipeline.sgn = SwarmGraphNetwork(node_dim=pipeline.sgn.node_dim, edge_dim=pipeline.sgn.edge_dim,
                                      out_dim=pipeline.sgn.out_dim, weights=sgn_w)


if __name__ == "__main__":
    main()
