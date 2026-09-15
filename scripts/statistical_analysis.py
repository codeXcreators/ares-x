#!/usr/bin/env python3
"""Statistical significance testing for the policy comparison (Phase A
rigor upgrade - see docs/experiments.md).

A handful of seeds and a bare mean don't support a claim like "proposed
beats baseline_C." This script takes a comparison.csv (from
run_batch_experiment.py --generated N) and reports, per metric:

  - mean difference (proposed - baseline_C)
  - a bootstrap 95% confidence interval on that difference
  - a paired permutation test p-value (paired because the comparison
    naturally pairs up runs by (scenario, seed) - every policy sees the
    exact same scenario/seed, so a paired test is the correct one, not an
    unpaired two-sample test)

No external dependencies (no scipy/numpy required) so it runs in the same
bare venv as everything else.

Usage:
    python scripts/run_batch_experiment.py --generated 30 --seeds $(seq 1 30) \
        --out-dir results/processed/generated
    python scripts/statistical_analysis.py results/processed/generated/comparison.csv \
        --policy-a baseline_C --policy-b proposed
"""
from __future__ import annotations

import argparse
import csv
import random
import sys
from collections import defaultdict

METRICS = [
    "mission_completion_rate",
    "packet_delivery_ratio",
    "connectivity_availability",
    "collision_count",
    "overall_score",
]

N_BOOTSTRAP = 5000
N_PERMUTATIONS = 5000


def load_paired(csv_path: str, policy_a: str, policy_b: str) -> dict[str, list[tuple[float, float]]]:
    """Returns {metric: [(value_for_a, value_for_b), ...]} paired by
    (scenario, seed) - every scenario/seed combination that has data for
    both policies contributes one paired observation per metric."""
    rows = list(csv.DictReader(open(csv_path)))
    by_key = defaultdict(dict)
    for r in rows:
        key = (r["scenario"], r["seed"])
        by_key[key][r["policy"]] = r

    paired = {m: [] for m in METRICS}
    for key, policies in by_key.items():
        if policy_a not in policies or policy_b not in policies:
            continue
        for m in METRICS:
            va, vb = policies[policy_a].get(m), policies[policy_b].get(m)
            if va in (None, "", "None") or vb in (None, "", "None"):
                continue
            paired[m].append((float(va), float(vb)))
    return paired


def bootstrap_ci(diffs: list[float], rng: random.Random, n: int = N_BOOTSTRAP, alpha: float = 0.05) -> tuple[float, float]:
    if not diffs:
        return (float("nan"), float("nan"))
    means = []
    n_obs = len(diffs)
    for _ in range(n):
        sample = [diffs[rng.randrange(n_obs)] for _ in range(n_obs)]
        means.append(sum(sample) / n_obs)
    means.sort()
    lo = means[int((alpha / 2) * n)]
    hi = means[int((1 - alpha / 2) * n)]
    return (lo, hi)


def paired_permutation_p_value(diffs: list[float], rng: random.Random, n: int = N_PERMUTATIONS) -> float:
    """Two-sided paired permutation test: under the null hypothesis, the
    sign of each pair's difference is a coin flip. Count how often a
    random sign-flip produces a mean at least as extreme as observed."""
    if not diffs:
        return float("nan")
    observed = abs(sum(diffs) / len(diffs))
    at_least_as_extreme = 0
    for _ in range(n):
        flipped = [d if rng.random() < 0.5 else -d for d in diffs]
        if abs(sum(flipped) / len(flipped)) >= observed:
            at_least_as_extreme += 1
    return at_least_as_extreme / n


def analyze(csv_path: str, policy_a: str, policy_b: str, seed: int = 0) -> None:
    rng = random.Random(seed)
    paired = load_paired(csv_path, policy_a, policy_b)

    n_obs = len(next(iter(paired.values()), []))
    print(f"Paired comparison: {policy_b} vs {policy_a}  (n={n_obs} matched scenario/seed runs)\n")

    if n_obs < 5:
        print("WARNING: fewer than 5 paired observations - confidence intervals and "
              "p-values below are not meaningful. Run with more seeds.\n", file=sys.stderr)

    header = f"{'metric':<28}{'mean(' + policy_a + ')':>16}{'mean(' + policy_b + ')':>16}{'diff':>10}{'95% CI':>22}{'p-value':>10}"
    print(header)
    print("-" * len(header))

    for m in METRICS:
        pairs = paired[m]
        if not pairs:
            print(f"{m:<28}{'n/a':>16}{'n/a':>16}")
            continue
        vals_a = [p[0] for p in pairs]
        vals_b = [p[1] for p in pairs]
        diffs = [b - a for a, b in pairs]

        mean_a = sum(vals_a) / len(vals_a)
        mean_b = sum(vals_b) / len(vals_b)
        mean_diff = mean_b - mean_a

        ci_lo, ci_hi = bootstrap_ci(diffs, rng)
        p_value = paired_permutation_p_value(diffs, rng)

        sig = "*" if p_value < 0.05 and n_obs >= 5 else " "
        print(
            f"{m:<28}{mean_a:>16.4f}{mean_b:>16.4f}{mean_diff:>+10.4f}"
            f"{f'[{ci_lo:+.4f}, {ci_hi:+.4f}]':>22}{p_value:>9.4f}{sig}"
        )

    print("\n* = p < 0.05 (paired permutation test, two-sided)")
    print("CI excluding 0 and p < 0.05 together are the bar for 'statistically distinguishable' here -")
    print("neither alone is sufficient, and this is still just one seed distribution, not a full power analysis.")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("csv_path")
    parser.add_argument("--policy-a", default="baseline_C")
    parser.add_argument("--policy-b", default="proposed")
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()
    analyze(args.csv_path, args.policy_a, args.policy_b, args.seed)


if __name__ == "__main__":
    main()
