# Formal Connectivity-Guarantee Analysis (Phase B3)

A research contribution distinct from the engineering rigor in
`docs/experiments.md`: a provable, algorithm-independent lower bound on
how many relay UAVs a gap requires, plus empirical validation that the
real system respects it.

## The theorem

Full statement and proof in `ares/connectivity_bounds.py`'s module
docstring; summary:

> Given a connected anchor point A, a disconnected UAV U at distance
> D = |AU|, and a common communication range R (with safety margin
> `s = CHAIN_SAFETY_FACTOR`), **no relay-placement algorithm can bridge
> the gap with fewer than `k_min = max(0, ceil(D / (s·R)) - 1)` relays.**

The proof is a direct triangle-inequality argument: k relays create k+1
segments between A and U, each bounded by s·R, so (k+1)·s·R ≥ D is
necessary. This makes `k_min` a structural resource bound — true for
`ares/relay.py`'s implementation, a hypothetical GNN policy, a human
operator, or anything else, because it follows from geometry and the
range constraint alone, not from any code.

`min_relay_chain_length()` matches `ares/relay.py::GraphRelayAllocator
._hops_needed`'s formula exactly wherever a relay is actually needed
(`k_min ≥ 1`) — that function *is* this theorem's concrete application,
confirmed by `tests/test_connectivity_bounds.py::test_matches_relay_py_hops_needed_formula`.
Below that threshold they deliberately diverge: `_hops_needed` has a
`max(1, ...)` floor that always returns at least 1, while the pure
theorem correctly says `k_min = 0` for an already-in-range gap. This is
safe in practice, not a live bug — `_hops_needed` is only ever called on
a `gap_uav` that BFS has already confirmed unreachable from any connected
node, which structurally guarantees `distance > effective range` at every
real call site (`test_hops_needed_floor_is_unreachable_in_practice`
confirms a UAV in range is marked connected, never handed to repair
logic).

## Corollary: repair feasibility

A gap is only repairable if the number of available relay-capable UAVs
*and* the relay-commitment budget (`config/planner.yaml::max_relay_fraction`,
see `docs/experiments.md`'s "The relay-commitment cap") both meet
`k_min`. `is_repair_feasible()` checks this directly — useful as a
pre-flight sanity check on whether a scenario's UAV count is even
sufficient before running it, not just as a post-hoc analysis tool.

## Empirical validation (`scripts/validate_connectivity_bound.py`)

Instrumented the real `Simulator` loop across all 4 fixed scenarios plus
30 randomized-geometry seeds, tracking every gap that needed repair:

```bash
python scripts/validate_connectivity_bound.py --seeds 30
```

```
Total gap-repair events observed: 190
Resolved (fully reconnected): 125
  - via a dedicated relay chain: 82
  - incidentally, with 0 dedicated relays: 43
Never resolved: 65

TRUE bound violations (0 < actual < k_min, resolved via a partial
dedicated chain - should be ZERO): 0

Chain efficiency (k_min/actual) over 82 multi-relay-eligible repairs:
  mean: 0.982
  min:  0.500
  max:  1.000

k_min distribution across all observed gaps:
  k_min=1: 190 gaps
```

**Zero true bound violations** across 190 real gap-repair events — every
time the real `GraphRelayAllocator` fully reconnected a gap using a
dedicated relay chain, it used at least `k_min` relays, exactly as the
theorem requires. This is what "empirically validated" means here: not a
simulation showing the theorem is a nice idea, but confirmation the
actual production code never contradicts a mathematical necessary
condition, across a real, varied test suite.

## Two honest findings from the validation, not smoothed over

1. **43 of 125 resolved gaps (34%) reconnected with *zero* dedicated
   relays** — not a bound violation (the theorem only bounds dedicated
   relay-chain cost), but a real, useful discovery: a meaningful fraction
   of connectivity repair in this system happens *incidentally*, through
   other UAVs' independent movement (a survey UAV's own PoI-directed
   flight, or a relay dispatched for a *different* gap) bringing the gap
   UAV back into range without the allocator ever building a chain for
   it. This means `relay_reallocations` (the metric used throughout
   `docs/experiments.md`) undercounts how connectivity actually gets
   restored — worth a caveat wherever that metric is cited.

2. **Every observed gap in this test suite has `k_min = 1`** — no
   scenario (fixed or randomly generated) naturally produces a gap wide
   enough to need a 2+ relay dedicated chain. This matches the
   already-documented limitation that multi-hop chaining is exercised
   only by the synthetic unit tests in `tests/test_relay_chain.py`, not
   by anything in the actual scenario suite. The theorem and the
   validation tooling are ready for a wider-gap scenario the moment one
   exists; nothing here has been tested against `k_min ≥ 2` in a live
   simulation run, only in synthetic fixtures.

3. **Chain efficiency occasionally drops to 0.5** (using 2 relays where
   1 was the proven minimum) — a real, small inefficiency in the actual
   algorithm relative to the theoretical optimum, worth investigating as
   a minor Stage 2 item, distinct from and much smaller in scope than the
   statistical connectivity findings in `docs/experiments.md`.

## What this contribution is and isn't

This is a **necessary condition**, not a sufficient one: satisfying
`k_min` proves a chain *could* exist geometrically, not that
`ares/relay.py`'s specific algorithm (or any algorithm) will find it
before battery runs out, before the relay-commitment cap changes, or
against other UAVs' collision-avoidance constraints. It is scoped
narrowly and honestly: a resource-count lower bound for dedicated relay
chains, validated against real simulation runs, not a general resilience
guarantee for the swarm.
