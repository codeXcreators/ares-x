# Algorithms

Per PROJECT_CONTEXT.md §20, every algorithm sits behind an interface so it
can be swapped without touching the simulator. This document describes
what is actually implemented, not the full menu of options mentioned in
the spec.

## TaskAllocator (`ares/allocator.py`)

**Implemented: `GreedyPriorityAllocator`.** Deterministic, O(P·U) per tick:

1. Sort unvisited PoIs by priority, descending.
2. For each PoI, filter candidate UAVs to `IDLE`/`BACKUP_RELAY` with no
   current task, then to those with `has_sufficient_reserve()` (§12) for
   the round trip.
3. Assign the nearest surviving candidate.

**Not implemented (documented as future work, §20):** Hungarian assignment,
min-cost flow. The interface (`TaskAllocator.assign`) is stable, so either
can be dropped in as a second subclass.

## RelayAllocator (`ares/relay.py`)

**Implemented: `GraphRelayAllocator`.**

- *Reactive repair*: for every task-relevant UAV that lost its GCS path,
  rank `IDLE`/`BACKUP_RELAY` candidates by `relay_role_score()` (§5's
  weighted formula), then use the **resilience potential map**
  (`ares/resilience.py`, §21) to choose where the winning candidate should
  actually fly, rather than the geometric midpoint.
- *Multi-hop chaining*: if the gap between the nearest connected node and
  the disconnected UAV is wider than one comm-range hop,
  `_repair_one_gap()` computes how many relays are needed
  (`ceil(span / (comm_range * 0.85)) - 1`) and places them one at a time,
  recomputing each waypoint relative to where the chain *actually is*
  (not the original anchor's fixed fractional offset — an earlier version
  used fixed fractions and the chain would drift apart from itself once
  any hop's resilience-optimized position deviated from the ideal even
  spacing). A hard clamp keeps each hop within `comm_range * 0.85` of the
  previous one, and the last hop falls back to the plain interpolated
  waypoint if the resilience-optimized point would break the final link
  to the disconnected UAV. See `tests/test_relay_chain.py`.
- *Target deconfliction*: `_deconflict_target()` pushes a newly-chosen
  relay position away from every already-occupied relay target (seeded
  with existing relays' targets, not just ones assigned this tick), and
  `_gap_already_being_repaired()`/`_relay_still_in_transit()` stop the
  allocator from re-dispatching a relay for a gap that already has one en
  route, or treating a relay still flying to its own post as a fresh
  network failure needing a rescue relay of its own. Without these,
  randomized-geometry stress testing found runs with 500+ collisions in a
  single run (see `docs/experiments.md`). See
  `tests/test_relay_deconfliction.py`.
- *Proactive pre-positioning* (§10): if an active relay's battery drops
  below `2x` the safety reserve, stage a backup near it before it fails.

## Resilience Potential Map (`ares/resilience.py`)

The project's core innovation per §21. For a grid of candidate points
around a connectivity gap:

```
ResiliencePotential(p) =
    w_c * connectivity_gain(p)     # how many disconnected *task-relevant* UAVs it would rescue
  + w_r * redundancy_gain(p)       # how much mesh redundancy it adds
  + w_v * coverage_gain(p)         # proximity to future PoI work
  + w_p * progress_gain(p)         # smooth pull toward the real target (no hard range cutoff)
  - w_e * energy_cost(p)           # candidate's fuel to reach p
  - w_k * collision_risk(p)        # proximity to other UAVs
  - w_l * latency_penalty(p)       # hop distance from GCS
```

`connectivity_gain` only counts UAVs with role `SURVEYOR`/
`SURVEY_RELAY_HYBRID`/`RELAY` that are disconnected — an earlier version
counted *any* disconnected alive UAV, including idle standby drones that
don't need reconnecting, which rewarded a relay for parking near an idle
cluster instead of progressing toward the UAV that actually needed help
(see `docs/experiments.md`'s "Bugs found and fixed"). `progress_gain` was
added for the same reason: `latency_penalty` alone gives a multi-hop chain
nothing to counteract its pull back toward GCS until a hop happens to land
within `connectivity_gain`'s hard comm-range cutoff of the final target.

`best_relay_position()` grid-searches a 5x5 sample around the geometric
midpoint plus the midpoint itself and returns the highest-scoring point.
This is intentionally a coarse grid search, not a continuous optimizer —
correct and fast beats clever and slow for a Stage 1 baseline (§38).

## FaultDetector / RecoveryPlanner (`ares/recovery.py`)

Deterministic, rule-based:

- `FaultDetector`: any UAV with `health == FAILED` is marked `Role.FAILED`
  and its task is released back to the pool immediately.
- `RecoveryPlanner`: tracks how long `global_network_state` stays at
  CRITICAL/DISCONNECTED/RECOVERING, emitting `RECOVERY_STARTED` /
  `RECOVERY_COMPLETED` and feeding `mean_reconfiguration_time_s`.

## SafetySupervisor (`ares/safety.py`)

Not "an algorithm" in the optimization sense — deterministic checks that
run *after* every planning step and can override it (§13):
geofence clamp, minimum-separation push-apart + collision counting,
and forced `RETURN_TO_BASE` under the battery reserve constraint.

## Baselines used for comparison (`ares/baselines.py`)

`StaticTaskAllocator` and `StaticRelayAllocator` implement Baselines A/B
from §31 — one-shot assignment with no reconsideration, used only to prove
the dynamic policies actually help (see `docs/experiments.md`).

## What section 20/34's "advanced" list intentionally excludes for Stage 1

Dijkstra/A* over the comm graph, multi-objective optimization, MPC, GNN
policies, and MARL are **not implemented**. Per §34, AI is only introduced
after the deterministic baseline is solid, and per §35 this project should
not depend on RL training completing. `network.py`'s BFS already answers
"is there a path to GCS" in O(V+E), which is all the current allocator
needs; a shortest-path/A* upgrade would matter once multiple simultaneous
gaps compete for the same backup UAVs, which the baseline scenario does
not yet stress.
