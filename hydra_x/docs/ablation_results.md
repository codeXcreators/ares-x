# Ablation Study Results (spec_doc-2.md section 59)

Run: `python -m hydra_x.evaluation.ablation --scenarios 20 --ticks 150 --epochs 8 --meta-epochs 300`
(20 scenarios, 70/15/15 train/val/test split, same scenario rollouts shared
across all six variants for a fair comparison.) Raw numbers in
`ablation_results.json`.

| variant | uav_val_acc | snake_val_acc | action_agreement_rate | safety_intervention_rate | targets_resolved_frac |
|---|---|---|---|---|---|
| full | 0.961 | 0.995 | 0.537 | 0.023 | 1.00 |
| no_cmf | 0.960 | 0.995 | 0.598 | 0.016 | 1.00 |
| no_twe | 0.956 | 0.995 | **0.927** | 0.002 | 1.00 |
| no_sgn | 0.976 | 0.995 | 0.737 | 0.016 | 1.00 |
| no_task_assignment | 0.963 | 0.995 | **0.928** | 0.002 | 1.00 |
| no_safety_shield | 0.961 | 0.995 | 0.538 | 0.000 | 1.00 |

`uav_val_acc`/`snake_val_acc` = windowed per-tick action-classification
accuracy against the rule-based oracle (what the policy was trained to
match). `action_agreement_rate`/`safety_intervention_rate`/
`targets_resolved_frac` = mission-level metrics from a live rollout on the
held-out test scenarios (see `evaluation/evaluate.py`).

## Honest reading of this — it is not a clean "ablating hurts everything" result

**Windowed accuracy barely moves.** Every variant scores 0.956-0.976 on the
windowed UAV classification task, and the snake policy is unaffected by any
UAV-stack ablation at all (0.995 everywhere, as expected — ablating a
component only zeros that slice of the UAV policy's own input). At this
training scale, CMF/TWE/SGN/task-assignment conditioning are not
distinguishing themselves on the metric they were directly trained against.

**Live mission-level action agreement tells a different, more interesting
story — and it runs the opposite direction from what a naive "more
architecture = better" narrative would predict.** Ablating TWE or
task-assignment *increases* agreement with the oracle during an actual
rollout (0.927/0.928, vs. 0.537 for the full pipeline) and *decreases* the
safety-shield intervention rate (0.002 vs. 0.023). Ablating SGN or CMF has a
smaller but same-direction effect (0.737/0.598 vs. 0.537).

**The most likely explanation is compounding distribution shift — the
textbook behavior-cloning failure mode, and exactly why spec section 26
prescribes a Stage B (DAgger-style) refinement step this project hasn't
built yet.** The windowed accuracy metric scores each tick in isolation
against the *same* trajectory the oracle actually took. A live rollout is
different: whichever action the policy picks changes the *next* tick's
world state, which changes the next window TWE/SGN see, which can
compound into states the oracle-matching behavior-cloning data never
covered. A policy with richer temporal/topological inputs has more surface
area to pick up spurious train-distribution patterns that don't generalize
once its own actions start shaping the rollout it's being evaluated on — so
it's plausible (not proven) that TWE/task-assignment conditioning are
overfitting to incidental patterns in the 14-scenario training set rather
than learning a causally useful temporal/topological signal, and a simpler
policy ends up closer to the oracle's actual trajectory distribution almost
by having less to overfit with.

**What this does and doesn't support:**
- It does **not** support "TWE/SGN/task-assignment are useless architecture
  that should be removed" — `targets_resolved_frac` stayed at a perfect 1.0
  in every single variant, meaning mission-level success is not
  discriminating at all at this scenario difficulty/scale, and the windowed
  accuracy numbers show all variants learned *something* reasonable.
- It does **not** cleanly support "the architecture earns its complexity"
  either, which is the result a non-obviousness argument would have wanted
  — on the one dataset tried so far, the simpler ablated variants actually
  produced mission rollouts closer to the training oracle.
- It **does** support that the current training setup (Stage A pure
  behavior cloning, small scenario count, no DAgger) is undersized relative
  to the architecture's capacity, and that evaluating only on
  `targets_resolved_frac` would have hidden a real difference the
  `action_agreement_rate` metric caught.

## What this means for the invention disclosure

This result should be read as evidence that the *engineering/evaluation
discipline* is working (multiple metrics, caught a real and non-obvious
training-distribution-shift effect, didn't stop at a ceiling'd
mission-completion number) — not as "proof the architecture is
non-obviously better." A patent attorney relying on this document should
know the ablation evidence is genuinely mixed at the current scale, not a
clean win, and that resolving it (more scenarios, Stage B DAgger, or testing
at `hard` difficulty where `targets_resolved_frac` might actually
discriminate between variants) is real follow-up work, not a formality.

## Reproducing / extending this

```bash
python -m hydra_x.evaluation.ablation --scenarios 20 --ticks 150 --epochs 8 --out hydra_x/docs/ablation_results.json
```

Natural next experiments, if this is worth pursuing further: (1) re-run at
`difficulty="hard"` where comm dropout and confined-survivor rate are
higher, to see if `targets_resolved_frac` stops being a ceiling effect; (2)
scale to more scenarios to check whether the windowed/live-rollout gap
shrinks (supporting the overfitting explanation) or persists (suggesting
something more structural); (3) implement Stage B DAgger-style correction
and re-run the same six variants to see whether it closes the gap between
windowed and live-rollout agreement.
