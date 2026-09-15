# Experiments

`scripts/run_batch_experiment.py` runs the four policies from
PROJECT_CONTEXT.md §31 across every scenario in `config/scenarios/` and
multiple seeds, and writes `results/processed/comparison.{json,csv}`.

```bash
.venv/bin/python scripts/run_batch_experiment.py --scenario config/scenarios/baseline.yaml --seeds 1 2 3
```

## Policies

| policy | task allocation | relay allocation |
|---|---|---|
| `baseline_A` | one-shot static (§31 Baseline A) | one-shot static, fixed geometric positions |
| `baseline_B` | dynamic (`GreedyPriorityAllocator`) | one-shot static |
| `baseline_C` | dynamic | dynamic, resilience map + proactive staging **disabled** |
| `proposed` | dynamic | dynamic, full resilience map + proactive staging |

## Actual results — 4 scenarios x 3 seeds (`baseline`, `failure`, `outage`, `emergency`)

Aggregate (mean across all scenarios and seeds):

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | mean collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|
| baseline_A | 78.9% | 55.9% | 62.2% | never recovered | 0.25 | 0.510 |
| baseline_B | 100% | 56.0% | 60.1% | never recovered | 0.25 | 0.570 |
| baseline_C | 100% | **61.0%** | **89.9%** | **40.6** | 0.75 | **0.687** |
| proposed | 95.0% | 53.3% | 90.3% | 58.3 | 0.75 | 0.644 |

Per-scenario breakdown (seed 1), because the aggregate hides real
disagreement between scenarios:

| scenario | policy | mission | collisions | reconfig (s) |
|---|---|---:|---:|---:|
| baseline | baseline_A | 85.7% | 1 | never |
| baseline | baseline_B | 100% | 1 | never |
| baseline | baseline_C | 100% | 1 | 78.7 |
| baseline | **proposed** | 100% | **0** | 115.5 |
| emergency | baseline_A | 50.0% | 0 | never |
| emergency | baseline_B | 100% | 0 | never |
| emergency | baseline_C | 100% | 2 | never |
| emergency | **proposed** | 100% | **2** | never |
| outage | baseline_A | 80.0% | 0 | never |
| outage | baseline_B | 100% | 0 | never |
| outage | baseline_C | 100% | 0 | 2.5 |
| outage | **proposed** | **80.0%** | 0 | 1.0 |
| failure | baseline_A | 100% | 0 | never |
| failure | baseline_B | 100% | 0 | never |
| failure | baseline_C | 100% | 0 | never |
| failure | **proposed** | 100% | **1** | never |

**`proposed` does not uniformly dominate `baseline_C` — this is reported
as found, not tuned away.** On `outage`, `proposed` completes only 80% of
PoIs (tied with the weakest static baseline), and on `emergency`/`failure`
it has *more* collisions than plain graph-based repair, not fewer. Only on
the original `baseline` scenario does the resilience-map's collision
avoidance clearly pay off. Two credible explanations, neither yet
confirmed:

1. The resilience-map's `collision_risk` and `coverage_gain` terms
   (`resilience.py`) can pull a relay toward a position that's locally
   safer/more useful but slower to reach, causing enough delay under
   compounding failures (`failure.yaml`'s two near-simultaneous UAV
   losses) that a task UAV runs out of the tighter 5x5 grid-search budget
   before a good spot is found and falls back to something worse than the
   naive midpoint would have been.
2. The weights in `config/planner.yaml` were hand-picked once against the
   single `baseline` scenario and never re-tuned against the other three —
   they may simply be overfit to that one geometry.

This is exactly the kind of result the experiment harness exists to
surface (§31's whole point). Don't read the aggregate table alone as "the
resilience map underperforms" or "it wins" — read the per-scenario table
and treat weight tuning across scenario diversity as unfinished work, not
this write-up rounding it off to a clean story.

## Honest findings — not smoothed over

1. **Dynamic task allocation alone (B vs A) fixes mission completion**
   (85.7% → 100%) because Baseline A's one-shot static assignment can
   strand a PoI when its assignee never gets there. This is the cleanest,
   least surprising result.

2. **Dynamic relay allocation (B/A vs C/proposed) is what actually recovers
   the network at all.** A and B *never complete a single recovery* in
   this scenario — their static relay positions can't respond to the t=180s
   relay failure, so the network stays degraded for the rest of the run.
   `mean_reconfiguration_time_s = None` (not 0 — see `docs/metrics.md`)
   correctly scores this as worse than any measured recovery time, not
   better.

3. **The resilience-potential-map's safety/speed tradeoff is scenario-
   dependent, not a clean universal win.** See the per-scenario table
   above — it only clearly pays off (fewer collisions, at a reconfiguration
   speed cost) on the original `baseline` scenario. On the other three it
   is a wash or worse. Treat "the resilience map improves safety" as a
   scenario-specific finding until the weights are re-tuned across the
   full scenario set, not a settled property of the algorithm.

4. **Seeds 1-3 produce identical results.** None of the current
   allocator/relay/recovery logic consumes randomness — see
   `docs/scenarios.md`'s determinism note. This is expected for a
   fully-deterministic Stage 1 baseline (§20/§34 explicitly ask for
   deterministic-first), but it also means the current experiment sweep is
   not yet stress-testing anything seed-sensitive. A useful next step is a
   scenario generator that randomizes UAV start positions / PoI geometry
   per seed, so the batch experiment actually exercises different
   topologies rather than replaying the same run three times.

## Suggested next experiments (not yet run)

- Re-tune `config/planner.yaml`'s resilience weights against all four
  scenarios jointly (or per-scenario-family), instead of the single
  `baseline` geometry they were originally picked against.
- Sweep `comm_range_m` and UAV count to find the ARES-X operating envelope
  vs. the two static baselines.
- A scenario generator that randomizes UAV start positions / PoI geometry
  per seed, so the batch sweep exercises different topologies instead of
  replaying the same four runs with different seed numbers that the
  current deterministic policies ignore.
