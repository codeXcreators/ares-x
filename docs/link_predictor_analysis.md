# Learned Link-Quality Predictor (Phase B1) — an honest negative result

PROJECT_CONTEXT.md §34 Option B names this directly: "predict near-future
communication quality from position, relative velocity, and history."
This was built, trained, and evaluated properly — and **it does not beat
the naive baseline**. That is the actual finding, reported as found.

## The task

Predict a link's PDR `horizon` ticks in the future from features
available *now*: current distance, its recent rate of change, comm
range, endpoint battery, endpoint relay status. This is deliberately
**not** "predict PDR from current distance" — `ares/network.py`'s PDR is
already a deterministic, noise-free function of instantaneous distance,
so a model trained to reproduce that would be circular and prove nothing.
Predicting `horizon` ticks ahead requires genuine extrapolation from
motion.

- `scripts/generate_link_training_data.py`: runs randomized-geometry
  episodes (`ares/scenario_generator.py`) through the real `Simulator`,
  recording (features, future-PDR label) pairs — 343,907 rows from 40
  episodes.
- `ares/link_predictor.py`: ridge-regularized polynomial regression
  (closed-form via `numpy.linalg.solve`), not a full neural network — a
  deliberate choice given the feature/data complexity here, not a cut
  corner (see the module docstring).
- `scripts/train_link_predictor.py`: splits by **episode** (seed), not by
  row, so the held-out test set is topologies the model never saw —
  splitting by row would leak information since consecutive rows within
  one episode are highly correlated.

## The baseline it has to beat

"Assume distance doesn't change over the horizon" — i.e., reuse
`ares/network.py`'s own instantaneous PDR formula with zero
extrapolation. This is the bar: if a model that's allowed to see the
distance's *rate of change* can't beat a model that ignores it entirely,
the extrapolation isn't adding anything.

## Result

```
Train: 247,125 rows from 30 episodes
Test:  96,782 rows from 10 held-out episodes (never seen during training)

Test MSE (learned):   0.00915
Test MSE (baseline):  0.00801
Improvement over baseline: -14.2%
```

**The learned model is 14% worse than the naive baseline**, and this held
up under scrutiny, not just a first bad run:

- Checked across ridge strengths spanning 4 orders of magnitude
  (λ = 0.01, 0.1, 1, 10, 100) — result is stable at -14% to -13.9%,
  ruling out under/over-regularization as the cause.
- Checked a shorter prediction horizon (2 ticks instead of 5) — the gap
  got *worse* (-270%), not better, ruling out "horizon too long for
  extrapolation to matter" as an easy fix.

One real bug was found and fixed during this work, documented in
`ares/link_predictor.py`'s docstring: an early version standardized the
bias/intercept column along with the real features, which zeroed it out
entirely (a constant column's mean equals itself, so standardizing it
subtracts it to exactly zero) — silently deleting the model's intercept
and producing a dramatically worse fit (test MSE 0.149, -1755% vs
baseline). Fixing that recovered the -14.2% result above, which is the
honest, non-buggy number — not a further improvement, just correcting a
result that was worse for the wrong reason.

## Why the baseline likely wins

UAVs in this simulator move in straight lines toward fixed targets at
constant speed *between* reassignments, but reassignment (arriving at a
PoI, completing a relay chain, hitting a battery reserve) happens
frequently and changes direction or velocity abruptly. A rate-based
linear extrapolation is correct while a UAV is mid-flight toward a stable
target, but **systematically overshoots right when a UAV is about to
arrive and stop or turn** — exactly the moments PDR is changing fastest
and most worth predicting well. The "distance unchanged" baseline never
overshoots in this way, because it never extrapolates at all; it's simply
wrong by a smaller, more consistent margin during motion instead of a
larger, direction-dependent one at arrivals. The net effect across a
whole dataset of many arrivals and reassignments favors the
conservative baseline.

## What this means for the project

- **This predictor is not wired into `ares/resilience.py` or
  `ares/relay.py`.** Given it doesn't beat the baseline it was built to
  beat, integrating it would make the resilience map's placement
  decisions worse, not better — so it stays a standalone, tested,
  honestly-negative research artifact, not a shipped feature.
- This is exactly the kind of result PROJECT_CONTEXT.md §34's "AI Usage
  Strategy" anticipates and guards against: *"Expose AI as an optional
  policy layer so that failure of the learned model never prevents a
  safe mission."* The deterministic model in `ares/network.py` remains
  the one actually used, precisely because this learned alternative
  failed its own evaluation bar.
- A genuinely promising follow-up, not attempted here: predict
  **arrival/reassignment events** as a feature (e.g., "ticks until this
  UAV's current target is reached") and let the model condition its
  extrapolation on that — directly targeting the failure mode identified
  above, rather than a blind rate-based extrapolation.

## Reproducing this

```bash
python scripts/generate_link_training_data.py --seeds 40 --horizon 5 \
    --out results/processed/link_training_data.csv
python scripts/train_link_predictor.py \
    --data results/processed/link_training_data.csv \
    --out ares/link_predictor_weights.json
```

`tests/test_link_predictor.py` covers the model's mechanics (fit/predict
shapes, output bounds, save/load round-trip) on a synthetic learnable
relationship — correctness tests, not performance tests, since the
honest performance finding here is negative.
