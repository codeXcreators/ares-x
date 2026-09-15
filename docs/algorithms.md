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
- *Proactive pre-positioning* (§10): if an active relay's battery drops
  below `2x` the safety reserve, stage a backup near it before it fails.

## Resilience Potential Map (`ares/resilience.py`)

The project's core innovation per §21. For a grid of candidate points
around a connectivity gap:

```
ResiliencePotential(p) =
    w_c * connectivity_gain(p)     # how many disconnected UAVs it would rescue
  + w_r * redundancy_gain(p)       # how much mesh redundancy it adds
  + w_v * coverage_gain(p)         # proximity to future PoI work
  - w_e * energy_cost(p)           # candidate's fuel to reach p
  - w_k * collision_risk(p)        # proximity to other UAVs
  - w_l * latency_penalty(p)       # hop distance from GCS
```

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
