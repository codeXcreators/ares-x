# Experiments

`scripts/run_batch_experiment.py` runs the four policies from
PROJECT_CONTEXT.md §31 across scenarios and seeds and writes a comparison
table. Two modes:

```bash
# the 4 general-purpose comparison scenarios (NOT --scenario config/scenarios/*.yaml -
# see note below on why the other 2 files in that directory are excluded here)
.venv/bin/python scripts/run_batch_experiment.py --seeds 1 2 3 \
    --scenario config/scenarios/baseline.yaml
# (repeat --scenario for failure.yaml, outage.yaml, emergency.yaml, or run
# each separately and combine - run_batch_experiment.py's default glob
# picks up every file in config/scenarios/, which now includes two
# special-purpose scenarios not meant for general policy comparison)

# randomized-geometry scenarios (ares/scenario_generator.py) - use this
# for anything seed-sensitive, since the fixed scenarios don't vary with
# seed (see "Fixed scenarios don't vary with seed" below)
.venv/bin/python scripts/run_batch_experiment.py --generated 30 --seeds $(seq 1 30) --out-dir results/processed/generated
```

**Note on `config/scenarios/`'s two special-purpose files:**
`px4_single_vehicle_demo.yaml` (1 UAV, for driving a real PX4 vehicle
through `ares_swarm_manager` - see `docs/simulation.md`) and
`wide_gap_multihop.yaml` (20 UAVs, deliberately adversarial, built to
exercise the connectivity-bound theorem at `k_min ≥ 2` - see
`docs/connectivity_analysis.md`) are not part of the 4-scenario policy
comparison below. Running `run_batch_experiment.py` with no `--scenario`
flag now picks up all 6 files in that directory by default, which will
skew the aggregate numbers below (in particular, `wide_gap_multihop.yaml`
has a handful of residual collisions from its deliberately extreme
20-UAV/tight-corridor design, inflating `collision_count` for any policy
run against it) - always pass `--scenario` explicitly, or use
`--generated`, for anything meant to reproduce the tables in this
document.

## Policies

| policy | task allocation | relay allocation |
|---|---|---|
| `baseline_A` | one-shot static (§31 Baseline A) | one-shot static, fixed geometric positions |
| `baseline_B` | dynamic (`GreedyPriorityAllocator`) | one-shot static |
| `baseline_C` | dynamic | dynamic, resilience map + proactive staging **disabled** |
| `proposed` | dynamic | dynamic, full resilience map + proactive staging, capped relay commitment |

## Results — 4 fixed scenarios x 3 seeds

Re-measured after the relay-chain-extension fix (see
`docs/connectivity_analysis.md`'s "A second real bug found while trying
to exercise `k_min ≥ 2`") - that fix changed behavior on these original 4
scenarios too, not just the new wide-gap one, so these numbers moved from
earlier revisions of this table. Excludes `px4_single_vehicle_demo.yaml`
and `wide_gap_multihop.yaml` (see note above on why).

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | mean collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|
| baseline_A | 78.9% | 59.7% | 62.2% | never recovered | 0.25 | 0.517 |
| baseline_B | 100% | 59.8% | 60.1% | never recovered | 0.25 | 0.577 |
| baseline_C | 100% | 59.2% | 47.6% | 1.5 | 0.25 | 0.664 |
| **proposed** | **100%** | **68.0%** | **77.9%** | 15.7 | **0.00** | **0.733** |

`proposed`'s mean reconfiguration time increased (2.1s → 15.7s) relative
to the previous measurement — a direct, expected consequence of the
chain-extension fix: gaps that previously stopped being tracked once
under-resourced now stay "in progress" longer while the allocator
genuinely finishes building a sufficient chain, instead of prematurely
looking resolved. Connectivity availability improved correspondingly
(69.5% → 77.9%), since chains are now more often actually sufficient
rather than falling short.

## Results — 30 randomized-geometry scenarios (`ares/scenario_generator.py`)

The fixed scenarios above all spread UAVs out non-overlapping by
construction (`sim.py`'s circular initial spread), so they never exercised
UAV density the way a randomized 6-12 UAV, variable-area scenario does.
Running random seeds through the *same* code surfaced problems the fixed
scenarios completely hid — see "Bugs found and fixed" below.

Re-measured after the relay-chain-extension fix (`docs/connectivity_analysis.md`):

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | mean collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|
| baseline_A | 83.0% | 54.4% | 32.5% | 233.0 | 0.10 | 0.492 |
| baseline_B | 100% | 53.5% | 30.3% | 117.0 | 0.10 | 0.539 |
| baseline_C | 100% | 61.8% | 64.6% | 34.1 | 0.30 | 0.703 |
| **proposed** | **100%** | **64.5%** | **51.4%** | 42.1 | 0.33 | 0.682 |

All four policies still reach 100% mission completion on this sweep (the
relay-commitment cap fix from before still holds). Note `baseline_C` now
*beats* `proposed` on connectivity availability in the raw mean (64.6% vs
51.4%) — see the statistical test below for whether that's a real effect
or seed noise (it's real, and it's the headline finding of this document).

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

**Result across 40 randomized seeds, re-measured after the
relay-chain-extension fix — this changed the headline finding, not just
the numbers:**

| metric | mean(baseline_C) | mean(proposed) | diff | 95% CI | p-value |
|---|---:|---:|---:|---:|---:|
| mission_completion_rate | 1.000 | 1.000 | +0.000 | [+0.000, +0.000] | 1.00 |
| **packet_delivery_ratio** | 0.606 | 0.641 | **+0.035** | **[+0.012, +0.062]** | **0.004** |
| **connectivity_availability** | 0.625 | 0.524 | **-0.101** | **[-0.190, -0.018]** | **0.026** |
| collision_count | 0.250 | 0.275 | +0.025 | [-0.125, +0.175] | 1.00 |
| **overall_score** | 0.711 | 0.688 | **-0.023** | **[-0.042, -0.004]** | **0.024** |

**`proposed` now shows a statistically significant connectivity
*disadvantage*, not merely a lack of proven advantage.** Earlier
revisions of this document (before the relay-chain-extension fix) found
connectivity availability's apparent gain wasn't statistically
significant (p=0.85) and reported that as the headline caveat. After the
fix, the picture is more specific and less flattering: `proposed` is
significantly *worse* on connectivity availability (-10.1 points,
p=0.026) and on the internal overall score (p=0.024), while still
significantly *better* on packet delivery ratio (+3.5 points, p=0.004).
This is a real tradeoff, not an absence of evidence either way.

**Why**: `docs/connectivity_analysis.md`'s empirical validation of the
connectivity-bound theorem found the resilience-map-guided chain
extension is measurably less efficient (mean 0.802, dropping as low as
0.083) than plain graph-based repair when a gap keeps growing - the
map's placement optimizes for connectivity-gain/collision-risk/coverage
at each step rather than pure progress toward the target, which produces
better individual link quality (higher PDR) but a slower-forming, less
complete chain overall (lower aggregate connectivity availability) on a
sweep where gaps often keep moving. This is a specific, mechanistic
explanation, not a post-hoc rationalization - it's the same effect
measured two different ways (a resource-efficiency metric in one
document, a policy-comparison statistic in this one).

**This is the actual headline finding, not a footnote, and it changed
between revisions of this document.** The earlier "only PDR is
significant, connectivity is an open question" framing is superseded:
connectivity is no longer an open question, it's a measured, significant
regression. `proposed` should be described as **trading connectivity
availability for packet delivery ratio**, not as a strict improvement -
whoever presents this needs to decide, deliberately, whether that
tradeoff is worth it for the target use case, not assume the resilience
map is a free win.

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
