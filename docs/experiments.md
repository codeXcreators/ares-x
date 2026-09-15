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

## Actual results (baseline scenario, seeds 1-3 — identical across seeds, see note below)

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | recoveries | collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|---:|
| baseline_A | 85.7% | 38.5% | 75.5% | never recovered | 0 | **1** | 0.492 |
| baseline_B | 100% | 38.7% | 67.2% | never recovered | 0 | **1** | 0.527 |
| baseline_C | 100% | **61.1%** | 60.7% | **78.7** | 3 | 1 | **0.677** |
| proposed | 100% | 43.6% | 61.5% | 115.5 | 2 | **0** | 0.646 |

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

3. **The resilience-potential-map (`proposed`) trades some reconfiguration
   speed for safety.** Counter to the naive expectation that "more
   sophisticated relay placement should recover faster," `proposed`'s mean
   reconfiguration time (115.5s) is *slower* than plain graph-based repair
   (`baseline_C`, 78.7s) on this scenario. The grid search in
   `resilience.py::best_relay_position` explicitly penalizes candidate
   positions close to other UAVs (`collision_risk`) and rewards
   connectivity/redundancy over raw distance — it is not optimizing for
   speed. This shows up directly in the **collision count: 0 for
   `proposed` vs. 1 for every other policy**, including the graph-only
   `baseline_C`. This is a real, measured safety/speed tradeoff, not a bug
   to be tuned away without deciding which the team actually wants to
   optimize for.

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

- Sweep `comm_range_m` and UAV count to find the ARES-X operating envelope
  vs. the two static baselines.
- Multiple simultaneous relay failures (the current scenario only fails
  one UAV) — this is where the one-hop-at-a-time repair limitation noted
  in `README.md` should show up as a measurable regression.
- A scenario with randomized start positions per seed, to make the batch
  sweep meaningful rather than three identical repeats.
