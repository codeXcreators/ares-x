# Experiments

`scripts/run_batch_experiment.py` runs the four policies from
PROJECT_CONTEXT.md §31 across scenarios and seeds and writes a comparison
table. Two modes:

```bash
# fixed hand-built scenarios (config/scenarios/*.yaml)
.venv/bin/python scripts/run_batch_experiment.py --seeds 1 2 3

# randomized-geometry scenarios (ares/scenario_generator.py) - use this
# for anything seed-sensitive, since the fixed scenarios don't vary with
# seed (see "Fixed scenarios don't vary with seed" below)
.venv/bin/python scripts/run_batch_experiment.py --generated 30 --seeds $(seq 1 30) --out-dir results/processed/generated
```

## Policies

| policy | task allocation | relay allocation |
|---|---|---|
| `baseline_A` | one-shot static (§31 Baseline A) | one-shot static, fixed geometric positions |
| `baseline_B` | dynamic (`GreedyPriorityAllocator`) | one-shot static |
| `baseline_C` | dynamic | dynamic, resilience map + proactive staging **disabled** |
| `proposed` | dynamic | dynamic, full resilience map + proactive staging |

## Results — 4 fixed scenarios x 3 seeds

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | mean collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|
| baseline_A | 78.9% | 56.0% | 62.2% | never recovered | 0.25 | 0.512 |
| baseline_B | 100% | 56.0% | 60.1% | never recovered | 0.25 | 0.573 |
| baseline_C | 100% | 62.2% | 53.5% | 36.0 | 0.00 | 0.661 |
| **proposed** | **100%** | **74.9%** | **75.4%** | 36.5 | **0.00** | **0.715** |

`proposed` now beats plain graph-based repair (`baseline_C`) on mission
completion (tied), PDR, connectivity availability, and overall score, with
zero collisions on either policy across all four scenarios. This table
went through four real bug fixes to get here (see below); none of these
numbers were reached by tuning weights to win the comparison — each
revision of this table is honest about what changed and why.

## Results — 30 randomized-geometry scenarios (`ares/scenario_generator.py`)

The fixed scenarios above all spread UAVs out non-overlapping by
construction (`sim.py`'s circular initial spread), so they never exercised
UAV density the way a randomized 6-12 UAV, variable-area scenario does.
Running 30 random seeds through the *same* code surfaced problems the
fixed scenarios completely hid:

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | mean collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|
| baseline_A | 83.0% | 53.4% | 33.0% | 136.7 | 0.03 | 0.501 |
| baseline_B | 100% | 52.6% | 33.2% | 170.8 | 0.03 | 0.548 |
| baseline_C | 98.2% | 60.4% | 70.5% | 51.5 | 0.13 | 0.717 |
| **proposed** | **99.0%** | **62.6%** | **73.2%** | 65.4 | 0.23 | 0.709 |

Collision counts here are post-fix; before the fixes below, two of the
first 15 random seeds produced **579 and 636 collisions in a single run**
(mean collision count of 42-81 across just 15 seeds) — a catastrophic
safety failure that zero fixed scenarios ever triggered.

## Bugs found and fixed

Building multi-hop relay chains and then stress-testing with randomized
geometry surfaced four real defects, found in this order (each fix
exposed the next):

1. **`_connectivity_gain` counted idle standby UAVs as "needing
   reconnection."** It summed over *any* alive UAV not in
   `connected_to_gcs`, including `IDLE`/`BACKUP_RELAY` drones that don't
   need a path at all. This rewarded a relay for parking near a cluster of
   idle drones instead of progressing toward the actual disconnected task
   UAV. Fixed by filtering to `SURVEYOR`/`SURVEY_RELAY_HYBRID`/`RELAY`
   roles only (`ares/resilience.py::_connectivity_gain`).

2. **No gradient pulling a multi-hop chain toward its actual destination.**
   `latency_penalty` discourages straying from GCS, but nothing countered
   it until a hop happened to land within direct comm range of the final
   disconnected UAV — for gaps needing 2+ relay hops, this collapsed the
   whole chain back near the anchor. Fixed by adding a `progress_gain` term
   (smooth, no hard cutoff) plus recomputing each hop's waypoint relative
   to the chain's *actual current position*, not a fixed original-anchor
   fraction (`ares/relay.py::_repair_one_gap`).

3. **Relay targets could collide with each other.** Two distinct
   disconnected UAVs near each other independently produced near-identical
   resilience-optimal relay positions (bug #1's fix made this worse, not
   better — `redundancy_gain` rewards being close to already-connected
   nodes, which now included other freshly-placed relays). Worse: a gap
   still disconnected on the *next* tick (because its relay hadn't arrived
   yet) looked like a brand-new failure and got a *second* relay dispatched
   on top of the first, then a third, etc. Together these produced two
   generated scenarios with 579 and 636 collisions in one run. Fixed with
   `_deconflict_target()` (pushes a new target away from every
   already-occupied relay position, seeded with *existing* relay targets
   so it catches cross-tick conflicts, not just same-tick ones) and
   `_gap_already_being_repaired()` (skips a gap that already has a relay
   en route). Collisions on the pathological seeds dropped from 636 → 1.

4. **A relay-in-transit looked like its own network failure.** After
   fix #3, one pathological seed still produced 636 collisions - a relay
   dispatched to a post is disconnected from GCS until it physically
   arrives (movement takes several ticks), and that transient disconnection
   looked exactly like a new gap needing *its own* rescue relay, which
   could itself be in transit and need another - a cascading fan-out with
   no natural stopping point. Fixed by excluding `RELAY`-role UAVs still
   more than 5m from their target from the "needs repair" filter
   (`ares/relay.py::_relay_still_in_transit`). This also fixed
   `comms_outage_region`'s mission completion (80% → 100%) as a side
   effect - the cascade had been tying up a UAV that's now free to cover
   a late-arriving PoI.

All four are covered by regression tests: `tests/test_relay_chain.py`
(#1, #2) and `tests/test_relay_deconfliction.py` (#3, #4).

## Fixed scenarios don't vary with seed

None of the current allocator/relay/recovery logic consumes randomness,
and the four hand-built scenarios in `config/scenarios/` have fixed UAV/
PoI/event positions - so running them with different `--seeds` values
produces bit-identical output every time. This is why
`ares/scenario_generator.py` exists: it produces a genuinely different
topology (UAV count, PoI layout, failure timing/targets) per seed, which
is what makes the 30-seed table above statistically meaningful rather than
30 copies of the same 4 runs under different labels.

## Why `proposed` still doesn't clear 100% on the randomized sweep

99.0% aggregate mission completion (vs. baseline_B's 100%) reflects the
same mission-vs-connectivity tension named in PROJECT_CONTEXT.md §7's
`MissionUtility` formula: relay allocation has no upper bound on how many
UAVs it will commit to relay duty, so in a dense/small-area random layout
it can occasionally still commit enough UAVs to starve task allocation of
a free surveyor for a late PoI. This is smaller and rarer now (1
percentage point, vs. the 5-point gap on the fixed `outage` scenario
before fix #4) but not eliminated. Bounding relay commitment, or letting
task allocation reclaim a `BACKUP_RELAY`-staged UAV for a high-priority
PoI, remains a real Stage 2 item.

## Honest findings

1. **Dynamic task allocation alone (B vs A) fixes mission completion**
   because Baseline A's one-shot static assignment can strand a PoI when
   its assignee never gets there.

2. **Dynamic relay allocation (B/A vs C/proposed) is what makes recovery
   possible at all.** A and B never complete a single recovery on the
   fixed scenarios - their static relay positions can't respond to
   injected failures, so the network stays degraded for the rest of the
   run. `mean_reconfiguration_time_s = None` (not 0 - see
   `docs/metrics.md`) correctly scores this as worse than any measured
   recovery time.

3. **Randomized stress testing found real, severe bugs that four
   hand-built scenarios missed entirely.** The 579/636-collision failures
   only appeared once UAV density and geometry varied beyond what a human
   author happened to write into `config/scenarios/*.yaml`. This is the
   concrete case for `ares/scenario_generator.py` existing at all, not a
   theoretical nice-to-have.

4. **After all four fixes, `proposed` clearly and consistently beats
   plain graph-based repair** on PDR, connectivity availability, and
   (on fixed scenarios) recovery time and mission completion, at a small,
   specific, still-present cost in mission completion on dense randomized
   layouts due to unbounded relay commitment.

## Statistical significance testing (`scripts/statistical_analysis.py`)

A bare mean across a handful of seeds doesn't support a claim like
"proposed beats baseline_C." `scripts/statistical_analysis.py` runs a
paired bootstrap confidence interval and a paired permutation test (paired
because every policy runs on the *same* scenario/seed, not independent
samples) on a `comparison.csv` from `run_batch_experiment.py --generated N`.

```bash
python scripts/run_batch_experiment.py --generated 40 --seeds $(seq 1 40) \
    --policies baseline_C proposed --out-dir results/processed/generated_stats
python scripts/statistical_analysis.py results/processed/generated_stats/comparison.csv
```

**Result across 40 randomized seeds — and this substantially changes the
headline claim above:**

| metric | mean(baseline_C) | mean(proposed) | diff | 95% CI | p-value |
|---|---:|---:|---:|---:|---:|
| mission_completion_rate | 0.983 | 0.982 | -0.002 | [-0.021, +0.017] | 1.00 |
| **packet_delivery_ratio** | 0.599 | 0.634 | **+0.036** | **[+0.018, +0.054]** | **0.001** |
| connectivity_availability | 0.672 | 0.695 | +0.023 | [-0.021, +0.068] | 0.33 |
| collision_count | 0.125 | 0.175 | +0.050 | [-0.100, +0.250] | 0.87 |
| overall_score | 0.715 | 0.704 | -0.011 | [-0.032, +0.008] | 0.30 |

**Only `packet_delivery_ratio` is statistically distinguishable from noise.**
Connectivity availability looked like a clear win in the raw means (67.2%
vs. 69.5%), but its confidence interval comfortably includes zero (p=0.33)
- across the natural seed-to-seed variance of randomized topologies, that
difference is not something you could bet on repeating. Mission
completion, collisions, and overall score show no significant difference
at all on this sample.

**This materially changes the honest claim this project can make.** The
4-fixed-scenario table above supports "proposed clearly wins on those four
specific hand-built layouts" - true, and still worth reporting, but it's a
much narrower claim than "the resilience map improves connectivity," which
this statistical test does not support at n=40. The one contribution that
does hold up under proper testing is packet delivery ratio - worth leading
with in the technical proposal instead of the broader (and, it turns out,
statistically unsupported) connectivity claim.

## Suggested next experiments (not yet run)

- Increase n well beyond 40 (bootstrap CIs on `connectivity_availability`
  are still wide) to check whether the trend firms up or stays a wash -
  don't assume 40 seeds settled the question either way.
- Bound relay commitment (cap the fraction of UAVs allowed on relay duty,
  or let task allocation reclaim a `BACKUP_RELAY`) and re-test whether that
  moves connectivity_availability's confidence interval off of straddling
  zero.
- Re-tune `config/planner.yaml`'s resilience weights against the
  randomized scenario distribution (with the statistical test as the
  acceptance gate, not just the raw mean) rather than the single
  `baseline` geometry they were originally picked against.
- Sweep `comm_range_m` and UAV count to find the ARES-X operating envelope
  vs. the two static baselines.
