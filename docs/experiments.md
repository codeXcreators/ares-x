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
| `proposed` | dynamic | dynamic, full resilience map + proactive staging, capped relay commitment |

## Results — 4 fixed scenarios x 3 seeds

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | mean collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|
| baseline_A | 78.9% | 56.0% | 62.2% | never recovered | 0.25 | 0.512 |
| baseline_B | 100% | 56.0% | 60.1% | never recovered | 0.25 | 0.573 |
| baseline_C | 100% | 62.2% | 47.6% | 1.3 | 0.25 | 0.678 |
| **proposed** | **100%** | **74.8%** | **69.5%** | 2.1 | **0.00** | **0.738** |

## Results — 30 randomized-geometry scenarios (`ares/scenario_generator.py`)

The fixed scenarios above all spread UAVs out non-overlapping by
construction (`sim.py`'s circular initial spread), so they never exercised
UAV density the way a randomized 6-12 UAV, variable-area scenario does.
Running random seeds through the *same* code surfaced problems the fixed
scenarios completely hid — see "Bugs found and fixed" below.

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | mean collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|
| baseline_A | 83.0% | 53.4% | 33.0% | 136.7 | 0.03 | 0.501 |
| baseline_B | 100% | 52.6% | 33.2% | 170.8 | 0.03 | 0.548 |
| baseline_C | 100% | 60.8% | 54.6% | 61.4 | 0.13 | 0.696 |
| **proposed** | **100%** | **63.8%** | **54.9%** | 67.8 | 0.10 | 0.697 |

All four policies now reach 100% mission completion on this sweep — see
"The relay-commitment cap" below for what changed.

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

**Result across 40 randomized seeds:**

| metric | mean(baseline_C) | mean(proposed) | diff | 95% CI | p-value |
|---|---:|---:|---:|---:|---:|
| mission_completion_rate | 1.000 | 1.000 | +0.000 | [+0.000, +0.000] | 1.00 |
| **packet_delivery_ratio** | 0.605 | 0.646 | **+0.041** | **[+0.024, +0.057]** | **<0.001** |
| connectivity_availability | 0.510 | 0.513 | +0.004 | [-0.031, +0.040] | 0.85 |
| collision_count | 0.125 | 0.075 | -0.050 | [-0.125, +0.000] | 0.50 |
| overall_score | 0.693 | 0.689 | -0.003 | [-0.025, +0.017] | 0.75 |

**Only `packet_delivery_ratio` is statistically distinguishable from
noise.** This held both before and after the relay-commitment-cap fix
below (if anything the PDR advantage got slightly *stronger*, from
p=0.001 to p<0.001, and mission completion's earlier -0.2pp gap closed to
exactly 0.000). Connectivity availability's apparent gain has a confidence
interval that comfortably includes zero — across the natural seed-to-seed
variance of randomized topologies, that difference is not something you
could bet on repeating. Collisions and overall score show no significant
difference either.

**This is the headline finding, not a footnote.** The 4-fixed-scenario
table above supports "proposed clearly wins on those four specific
hand-built layouts" — true, and still worth reporting — but it's a much
narrower claim than "the resilience map improves connectivity," which
this statistical test does not support at n=40. The one contribution that
holds up under proper testing is **packet delivery ratio**. Any writeup
(the technical proposal, a demo narration, a judge-facing summary) should
lead with that, not with connectivity.

## The relay-commitment cap (`config/planner.yaml::max_relay_fraction`)

Earlier revisions of this document reported a real mission-completion gap
on the `comms_outage_region` scenario (and a smaller one on the
randomized sweep): relay allocation had no upper bound on how many UAVs
it would commit to relay duty, so on some layouts it committed *every*
free UAV to maintaining connectivity and left nothing for task allocation
to assign a late-arriving PoI to.

Fixed by capping relay/backup-relay commitment to `max_relay_fraction`
(default 0.6) of the alive swarm (`ares/relay.py::GraphRelayAllocator.allocate`).
When the cap is reached, further repairs and proactive staging simply
don't happen that tick — a UAV goes without a relay rather than every UAV
becoming one. Effect on the numbers above:

- Fixed-scenario mission completion: unchanged at 100% (the cap didn't
  need to bind on scenarios small enough to already work).
- `comms_outage_region` specifically: 80% → 100% (the scenario that
  originally motivated this fix).
- Randomized 30-seed sweep: mission completion for `proposed` went from
  99.0% → **100%**, matching the static baselines exactly instead of
  trailing them.
- Connectivity availability on the randomized sweep dropped for *both*
  `baseline_C` (70.5% → 54.6%) and `proposed` (73.2% → 54.9%) by comparable
  amounts after this fix — expected, since capping relay commitment means
  fewer UAVs maintaining links by design. Both policies pay this same
  cost; it isn't specific to the resilience map.
- The PDR advantage - the one statistically significant finding - was
  unaffected by this fix, which is itself informative: PDR benefits from
  where relays are *placed*, not from how *many* there are.

Regression tests: `tests/test_relay_commitment_cap.py` verifies the cap is
never exceeded and that abundant idle supply doesn't get fully consumed
when the cap should bind.

## Bugs found and fixed

Building multi-hop relay chains and then stress-testing with randomized
geometry surfaced four more real defects, found in this order (each fix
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
   a late-arriving PoI (later superseded by the relay-commitment cap as
   the more general fix for the same class of problem).

All four are covered by regression tests: `tests/test_relay_chain.py`
(#1, #2) and `tests/test_relay_deconfliction.py` (#3, #4).

## Fixed scenarios don't vary with seed

None of the current allocator/relay/recovery logic consumes randomness,
and the four hand-built scenarios in `config/scenarios/` have fixed UAV/
PoI/event positions - so running them with different `--seeds` values
produces bit-identical output every time. This is why
`ares/scenario_generator.py` exists: it produces a genuinely different
topology (UAV count, PoI layout, failure timing/targets) per seed, which
is what makes the randomized-sweep tables above statistically meaningful
rather than N copies of the same 4 runs under different labels.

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
   hand-built scenarios missed entirely** - both the 579/636-collision
   failures and the mission-completion starvation the commitment cap
   fixes. This is the concrete case for `ares/scenario_generator.py`
   existing at all, not a theoretical nice-to-have.

4. **The only statistically significant advantage of the resilience map
   is packet delivery ratio.** Not connectivity availability, not mission
   completion, not overall score. This is stated as the project's actual,
   defensible research finding - a bounded, specific, evidenced claim,
   not the broader "improves resilience" story a reader might assume from
   the module's name.

## Suggested next experiments (not yet run)

- Increase n well beyond 40 (bootstrap CIs on `connectivity_availability`
  are still wide) to check whether the trend firms up or stays a wash -
  don't assume 40 seeds settled the question either way.
- Sweep `max_relay_fraction` itself to find where the mission-completion /
  connectivity-availability tradeoff actually sits, rather than the
  single hand-picked default of 0.6.
- Re-tune `config/planner.yaml`'s resilience weights against the
  randomized scenario distribution (with the statistical test as the
  acceptance gate, not just the raw mean) rather than the single
  `baseline` geometry they were originally picked against.
- Sweep `comm_range_m` and UAV count to find the ARES-X operating envelope
  vs. the two static baselines.
