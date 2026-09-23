#!/usr/bin/env python3
"""Train the adaptive controller and write ares/control/adaptive_weights.json.

    python scripts/train_adaptive_controller.py            # full run
    python scripts/train_adaptive_controller.py --quick    # smoke run
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ares.control.training import train  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), "..", "ares", "control", "adaptive_weights.json")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()

    kw = dict(seed=args.seed)
    if args.quick:
        kw.update(n_envs=150, n_steps=400, dyn_epochs=6, policy_epochs=6,
                  dagger_rounds=1, dagger_envs=80, dagger_steps=300)
    model, meta = train(**kw)
    model.save(args.out, meta)
    print(f"saved {args.out}\n{meta}")


if __name__ == "__main__":
    main()
