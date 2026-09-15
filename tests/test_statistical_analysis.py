import csv
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))

from statistical_analysis import load_paired, bootstrap_ci, paired_permutation_p_value


def write_csv(path, rows):
    with open(path, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["scenario", "policy", "seed", "mission_completion_rate",
                                                "packet_delivery_ratio", "connectivity_availability",
                                                "collision_count", "overall_score"])
        writer.writeheader()
        for r in rows:
            writer.writerow(r)


def make_row(scenario, policy, seed, value):
    return {
        "scenario": scenario, "policy": policy, "seed": seed,
        "mission_completion_rate": value, "packet_delivery_ratio": value,
        "connectivity_availability": value, "collision_count": 0, "overall_score": value,
    }


def test_load_paired_matches_by_scenario_and_seed(tmp_path):
    csv_path = str(tmp_path / "comparison.csv")
    rows = [
        make_row("s1", "A", "1", 0.5),
        make_row("s1", "B", "1", 0.8),
        make_row("s2", "A", "1", 0.6),
        make_row("s2", "B", "1", 0.6),
    ]
    write_csv(csv_path, rows)

    paired = load_paired(csv_path, "A", "B")
    assert paired["mission_completion_rate"] == [(0.5, 0.8), (0.6, 0.6)]


def test_load_paired_skips_unmatched_rows(tmp_path):
    csv_path = str(tmp_path / "comparison.csv")
    rows = [
        make_row("s1", "A", "1", 0.5),
        make_row("s1", "B", "1", 0.8),
        make_row("s2", "A", "1", 0.6),  # no matching B row for s2
    ]
    write_csv(csv_path, rows)

    paired = load_paired(csv_path, "A", "B")
    assert len(paired["mission_completion_rate"]) == 1


def test_bootstrap_ci_of_constant_difference_is_a_point():
    diffs = [0.1] * 50
    rng = random.Random(0)
    lo, hi = bootstrap_ci(diffs, rng, n=500)
    assert abs(lo - 0.1) < 1e-9
    assert abs(hi - 0.1) < 1e-9


def test_bootstrap_ci_widens_with_variance():
    rng = random.Random(0)
    tight = [0.1 + rng.gauss(0, 0.001) for _ in range(50)]
    rng2 = random.Random(0)
    wide = [0.1 + rng2.gauss(0, 0.5) for _ in range(50)]

    lo_t, hi_t = bootstrap_ci(tight, random.Random(1), n=1000)
    lo_w, hi_w = bootstrap_ci(wide, random.Random(1), n=1000)
    assert (hi_w - lo_w) > (hi_t - lo_t)


def test_permutation_p_value_low_for_consistent_large_difference():
    diffs = [0.5] * 30  # every single pair favors B by the same large margin
    rng = random.Random(0)
    p = paired_permutation_p_value(diffs, rng, n=2000)
    assert p < 0.05


def test_permutation_p_value_high_for_pure_noise():
    rng = random.Random(0)
    diffs = [rng.gauss(0, 1.0) for _ in range(30)]  # centered on zero, no real effect
    p = paired_permutation_p_value(diffs, random.Random(1), n=2000)
    assert p > 0.05
