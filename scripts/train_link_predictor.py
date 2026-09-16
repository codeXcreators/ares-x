#!/usr/bin/env python3
"""Trains the learned link-quality predictor (Phase B1) and reports
whether it actually beats the naive "distance won't change" baseline -
the bar this model has to clear to be worth using at all.

Splits by seed (episode), not by row, so the test set is genuinely
held-out topologies the model never saw during training - splitting by
row would leak information since consecutive rows within one episode are
highly correlated (same UAVs, smoothly changing distances).

Usage:
    python scripts/generate_link_training_data.py --seeds 40 --out results/processed/link_training_data.csv
    python scripts/train_link_predictor.py --data results/processed/link_training_data.csv \
        --out ares/link_predictor_weights.json
"""
from __future__ import annotations

import argparse
import csv
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.link_predictor import LinkQualityPredictor, FEATURE_NAMES


def load_data(path: str) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    seeds, X, y = [], [], []
    with open(path) as f:
        for row in csv.DictReader(f):
            seeds.append(int(row["seed"]))
            X.append([float(row[name]) for name in FEATURE_NAMES])
            y.append(float(row["label_pdr"]))
    return np.array(seeds), np.array(X), np.array(y), np.array(FEATURE_NAMES)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="results/processed/link_training_data.csv")
    parser.add_argument("--out", default="ares/link_predictor_weights.json")
    parser.add_argument("--test-fraction", type=float, default=0.25)
    parser.add_argument("--ridge-lambda", type=float, default=1.0)
    parser.add_argument("--horizon", type=int, default=5)
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()

    seeds, X, y, _ = load_data(args.data)
    unique_seeds = np.unique(seeds)
    rng = np.random.default_rng(args.seed)
    rng.shuffle(unique_seeds)
    n_test_seeds = max(1, int(len(unique_seeds) * args.test_fraction))
    test_seeds = set(unique_seeds[:n_test_seeds].tolist())

    test_mask = np.isin(seeds, list(test_seeds))
    train_mask = ~test_mask

    X_train, y_train = X[train_mask], y[train_mask]
    X_test, y_test = X[test_mask], y[test_mask]

    print(f"Train: {len(X_train)} rows from {len(unique_seeds) - n_test_seeds} episodes")
    print(f"Test:  {len(X_test)} rows from {n_test_seeds} held-out episodes (never seen during training)")

    model = LinkQualityPredictor(horizon=args.horizon)
    model.fit(X_train, y_train, ridge_lambda=args.ridge_lambda)

    train_pred = model.predict(X_train)
    test_pred = model.predict(X_test)
    model.train_mse = float(np.mean((train_pred - y_train) ** 2))
    model.test_mse = float(np.mean((test_pred - y_test) ** 2))

    # Baseline: "PDR won't change" - predict using distance_now as if it
    # were the distance at t+horizon (i.e. reuse network.py's own
    # instantaneous formula with no extrapolation at all). This is the bar
    # a "predicts the FUTURE" model has to clear - if it can't beat this,
    # the extrapolation isn't adding anything.
    from ares.network import _pdr_from_distance

    baseline_pred = np.array([
        _pdr_from_distance(x[FEATURE_NAMES.index("distance_now")], x[FEATURE_NAMES.index("comm_range")])
        for x in X_test
    ])
    model.baseline_test_mse = float(np.mean((baseline_pred - y_test) ** 2))

    print()
    print(f"Train MSE:            {model.train_mse:.5f}")
    print(f"Test MSE (learned):   {model.test_mse:.5f}")
    print(f"Test MSE (baseline):  {model.baseline_test_mse:.5f}  (assumes distance unchanged over the horizon)")
    improvement = (1 - model.test_mse / model.baseline_test_mse) * 100 if model.baseline_test_mse > 0 else float("nan")
    print(f"Improvement over baseline: {improvement:+.1f}%")

    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    model.save(args.out)
    print(f"\nSaved model to {args.out}")


if __name__ == "__main__":
    main()
