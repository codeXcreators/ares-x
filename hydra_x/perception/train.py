"""Trains the thermal patch classifier (perception/cnn.py) on a HYBRID of
real thermal imagery (perception/real_data.py -- human/animal/background,
sourced from two public HF datasets, see that module's docstring for exact
provenance and caveats) and synthetic imagery (perception/thermal_sim.py --
the only source for "hot_object", since no real false-positive-source
thermal dataset was available). Reports train/val/test accuracy and a
confusion matrix so the human-vs-animal-vs-false-positive tradeoff is
visible, not just an aggregate accuracy number.

Usage:
    python -m hydra_x.perception.train --synthetic-hot-object-per-class 200 --epochs 40
    python -m hydra_x.perception.train --no-real-data --n-per-class 400  # old synthetic-only mode
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from ares.control.mlp import Adam
from hydra_x.perception.detector import build_thermal_cnn, cnn_to_weights
from hydra_x.perception.real_data import load_real_thermal_patches
from hydra_x.perception.thermal_sim import CLASSES, generate_patch_dataset

WEIGHTS_PATH = Path(__file__).parent.parent / "weights" / "thermal_cnn.json"


def _ce_loss_and_grad(logits: np.ndarray, y: np.ndarray):
    n = logits.shape[0]
    z = logits - logits.max(axis=1, keepdims=True)
    probs = np.exp(z)
    probs /= probs.sum(axis=1, keepdims=True)
    loss = -np.log(np.clip(probs[np.arange(n), y], 1e-9, 1.0)).mean()
    grad = probs.copy()
    grad[np.arange(n), y] -= 1.0
    grad /= n
    return float(loss), grad


def confusion_matrix(net, X: np.ndarray, y: np.ndarray) -> np.ndarray:
    logits = net.forward(X)
    preds = np.argmax(logits, axis=1)
    cm = np.zeros((len(CLASSES), len(CLASSES)), dtype=int)
    for t, p in zip(y, preds):
        cm[t, p] += 1
    return cm


def _merge(*pairs):
    Xs = [X for X, y in pairs if len(y)]
    ys = [y for X, y in pairs if len(y)]
    if not Xs:
        return np.zeros((0, 1, 16, 16)), np.zeros((0,), dtype=int)
    X = np.concatenate(Xs, axis=0)
    y = np.concatenate(ys, axis=0)
    rng = np.random.default_rng(0)
    perm = rng.permutation(len(y))
    return X[perm], y[perm]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n-per-class", type=int, default=400,
                     help="synthetic images per class (all 4 classes if --no-real-data, else just hot_object)")
    ap.add_argument("--no-real-data", action="store_true",
                     help="fall back to the old fully-synthetic training mode")
    ap.add_argument("--epochs", type=int, default=40)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--batch-size", type=int, default=32)
    args = ap.parse_args()

    if args.no_real_data:
        print("generating FULLY SYNTHETIC thermal dataset (train/val/test = separate seeds)...")
        X_tr, y_tr = generate_patch_dataset(args.n_per_class, seed=1)
        X_val, y_val = generate_patch_dataset(max(50, args.n_per_class // 4), seed=2)
        X_test, y_test = generate_patch_dataset(max(50, args.n_per_class // 4), seed=3)
    else:
        print("loading real thermal patches (human/animal/background) + synthetic hot_object...")
        real = load_real_thermal_patches()
        hot_n_tr = max(50, args.n_per_class // 2)
        hot_n_val = max(15, hot_n_tr // 4)
        hot_n_test = max(15, hot_n_tr // 4)
        Xh_tr, yh_tr = generate_patch_dataset(hot_n_tr, seed=1)
        Xh_val, yh_val = generate_patch_dataset(hot_n_val, seed=2)
        Xh_test, yh_test = generate_patch_dataset(hot_n_test, seed=3)
        hot_idx = CLASSES.index("hot_object")
        hot_tr_mask = yh_tr == hot_idx
        hot_val_mask = yh_val == hot_idx
        hot_test_mask = yh_test == hot_idx

        X_tr, y_tr = _merge(real["train"], (Xh_tr[hot_tr_mask], yh_tr[hot_tr_mask]))
        X_val, y_val = _merge(real["validation"], (Xh_val[hot_val_mask], yh_val[hot_val_mask]))
        X_test, y_test = _merge(real["test"], (Xh_test[hot_test_mask], yh_test[hot_test_mask]))

    print(f"  train={len(y_tr)} val={len(y_val)} test={len(y_test)}  classes={CLASSES}")
    for split_name, y in (("train", y_tr), ("val", y_val), ("test", y_test)):
        counts = {c: int((y == i).sum()) for i, c in enumerate(CLASSES)}
        print(f"  {split_name} class counts: {counts}")

    net = build_thermal_cnn(seed=0)
    opt = Adam(net.params(), lr=args.lr)

    n = len(y_tr)
    for epoch in range(args.epochs):
        order = np.random.default_rng(epoch).permutation(n)
        epoch_loss = 0.0
        for start in range(0, n, args.batch_size):
            idx = order[start:start + args.batch_size]
            logits = net.forward(X_tr[idx])
            loss, grad = _ce_loss_and_grad(logits, y_tr[idx])
            net.backward(grad)
            opt.step(net.grads())
            epoch_loss += loss * len(idx)
        epoch_loss /= n
        if epoch % 5 == 0 or epoch == args.epochs - 1:
            val_preds = np.argmax(net.forward(X_val), axis=1)
            val_acc = float((val_preds == y_val).mean())
            print(f"  epoch {epoch:3d}  train_loss={epoch_loss:.4f}  val_acc={val_acc:.3f}")

    test_preds = np.argmax(net.forward(X_test), axis=1)
    test_acc = float((test_preds == y_test).mean())
    print(f"final test_acc={test_acc:.3f}")

    cm = confusion_matrix(net, X_test, y_test)
    print("confusion matrix (rows=true, cols=predicted):")
    print("           " + "  ".join(f"{c:>10s}" for c in CLASSES))
    for i, c in enumerate(CLASSES):
        print(f"{c:>10s} " + "  ".join(f"{cm[i, j]:>10d}" for j in range(len(CLASSES))))

    human_recall = cm[CLASSES.index("human")].sum() and cm[CLASSES.index("human"), CLASSES.index("human")] / cm[CLASSES.index("human")].sum()
    human_as_animal = cm[CLASSES.index("human"), CLASSES.index("animal")]
    human_as_hotobj = cm[CLASSES.index("human"), CLASSES.index("hot_object")]
    print(f"human recall={human_recall:.3f}  human misclassified as animal={human_as_animal}  as hot_object={human_as_hotobj}")

    WEIGHTS_PATH.parent.mkdir(exist_ok=True)
    WEIGHTS_PATH.write_text(json.dumps(cnn_to_weights(net)))
    print(f"weights saved to {WEIGHTS_PATH}")


if __name__ == "__main__":
    main()
