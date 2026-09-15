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

**Revision note:** an earlier version of this document reported `proposed`
as, at best, a mixed bag against `baseline_C` (sometimes more collisions,
slower recovery, no clear win). That turned out to be two real bugs in
`ares/resilience.py`, not a property of the algorithm — see "Bugs found
and fixed" below. The numbers here are post-fix.

Aggregate (mean across all scenarios and seeds):

| policy | mission completion | PDR | connectivity avail. | mean reconfig (s) | mean collisions | overall score |
|---|---:|---:|---:|---:|---:|---:|
| baseline_A | 78.9% | 55.9% | 62.2% | never recovered | 0.25 | 0.510 |
| baseline_B | 100% | 56.0% | 60.1% | never recovered | 0.25 | 0.570 |
| baseline_C | 100% | 60.1% | 89.9% | 40.4 | 0.50 | 0.694 |
| **proposed** | 95.0% | **66.1%** | **99.6%** | **2.5** | **0.00** | **0.730** |

`proposed` now clearly and consistently beats `baseline_C` on every
communication/safety/recovery metric — this is a real result of fixing
bugs, not of re-tuning weights to win a benchmark. The one metric where it
doesn't win is mission completion (95.0% vs. 100%), and that has a
specific, understood cause — see below, not swept into the aggregate.

## Bugs found and fixed while building multi-hop chain repair

Building multi-hop relay chains (Phase A engineering work) surfaced two
real defects in the resilience-potential-map that were silently capping
its performance:

1. **`_connectivity_gain` counted idle standby UAVs as "needing
   reconnection."** It summed over *any* alive UAV not in
   `connected_to_gcs`, including `IDLE`/`BACKUP_RELAY` drones that don't
   need a path at all. This rewarded a relay for parking near a cluster of
   idle drones instead of progressing toward the actual disconnected task
   UAV — directly responsible for the "resilience map sometimes does
   worse" results in the previous revision. Fixed by filtering to
   `SURVEYOR`/`SURVEY_RELAY_HYBRID`/`RELAY` roles only.
2. **No gradient pulling a multi-hop chain toward its actual destination.**
   `latency_penalty` discourages straying from GCS, but nothing
   countered it until a hop happened to land within direct comm range of
   the final disconnected UAV — for gaps needing 2+ relay hops, this
   collapsed the whole chain back near the anchor. Fixed by adding a
   `progress_gain` term (a smooth, always-present pull toward the real
   target, not just a comm-range cliff) plus a chain-construction fix so
   each hop's waypoint is computed relative to where the chain *actually
   is*, not the original anchor's fixed fractional offset — the two had to
   be fixed together, since the second bug was invisible until the first
   one stopped masking it.

Both are covered by `tests/test_relay_chain.py`, which confirms every hop
of a multi-relay chain across a 350m gap (comm_range=120m) stays within
range end-to-end, and that a gap narrow enough for one relay doesn't
spuriously trigger chaining.

## Why mission completion is 95% instead of 100%

On `comms_outage_region`, `proposed` completes only 4/5 PoIs. This is a
genuine resource-contention effect, not a bug: the resilience map is now
so effective at maintaining connectivity that **all 8 UAVs end up
committed to `RELAY` duty** by the time a new priority-0.95 PoI
(`poi_12`) is injected at t=320s — there is no idle/backup UAV left for
the task allocator to assign it to. `baseline_C`'s weaker (buggy) relay
placement, by contrast, leaves more UAVs in reserve, incidentally freeing
one up for `poi_12` when it appears.

This is exactly the mission-vs-connectivity tension PROJECT_CONTEXT.md §7
names as the central design problem (`MissionUtility` trading off
`MissionProgress` against `CommunicationHealth`) — the current relay
allocator has no upper bound on how many UAVs it's willing to commit to
relay duty, so it will happily starve task allocation entirely if that's
what full connectivity costs. A future version should cap relay
commitment (e.g., reserve a minimum number of UAVs as IDLE/task-eligible)
or let the task allocator bid for UAVs currently staged as
`BACKUP_RELAY` when a high-priority PoI needs one.

## Honest findings

1. **Dynamic task allocation alone (B vs A) fixes mission completion**
   (85.7% → 100% on `baseline`) because Baseline A's one-shot static
   assignment can strand a PoI when its assignee never gets there.

2. **Dynamic relay allocation (B/A vs C/proposed) is what makes recovery
   possible at all.** A and B never complete a single recovery across any
   scenario — their static relay positions can't respond to injected
   failures, so the network stays degraded for the rest of the run.
   `mean_reconfiguration_time_s = None` (not 0 — see `docs/metrics.md`)
   correctly scores this as worse than any measured recovery time.

3. **Once the resilience-map bugs were fixed, it dominates plain
   graph-based repair on every metric except mission completion**, where
   it trades some coverage for near-total connectivity via an unbounded
   appetite for relay UAVs (see above). This is a real, specific,
   actionable tradeoff — not a vague "it depends."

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
