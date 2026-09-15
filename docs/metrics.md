# Metrics

All metrics come from `ares/metrics.py::MetricsEngine`, recorded every
tick and summarized at the end of a run. Nothing here is hand-entered or
adjusted after the fact — `scripts/run_simulation.py` prints and writes
exactly what `MetricsEngine.summarize()` returns.

## Mission

| metric | meaning |
|---|---|
| `mission_completion_rate` | fraction of PoIs with `status == COMPLETE` |
| `completion_time_s` | timestamp the last PoI was completed (`None` if incomplete) |
| `priority_weighted_score` | completed PoIs' priority sum / total priority sum |

## Communication

| metric | meaning |
|---|---|
| `packet_delivery_ratio` | mean PDR across all active links, averaged over the run |
| `mean_latency_ms` / `p95_latency_ms` | derived from `network._latency_from_distance` |
| `connectivity_availability` | fraction of ticks where `global_network_state` was HEALTHY or DEGRADED |
| `total_communication_downtime_s` | total time spent at CRITICAL/DISCONNECTED/RECOVERING (`RecoveryPlanner`) |
| `number_of_disconnect_events` | count of transitions *into* DISCONNECTED |

## Autonomy

| metric | meaning |
|---|---|
| `relay_reallocations` | count of `RelayAllocator` reassignments (reactive + proactive) |
| `role_changes` | count of any role transition, any cause |
| `mean_reconfiguration_time_s` | mean time from CRITICAL onset to recovery; **`None` means zero recoveries ever completed — never treat as "instant," it is the worst case, not the best** |
| `successful_recoveries` | count of completed CRITICAL→healthy transitions |

## Safety

| metric | meaning |
|---|---|
| `collision_count` | ticks where two UAVs were within `COLLISION_DISTANCE_M` (3m) |
| `minimum_inter_uav_distance_m` | closest approach observed, across the whole run |
| `geofence_violations` | count of position clamps |
| `battery_reserve_violations` | count of forced `RETURN_TO_BASE` events triggered by hitting the reserve floor |

## Internal score estimator (`ares/metrics.py::overall_score`)

```
OverallScore = 0.25*Mission + 0.25*Comm + 0.20*Autonomy + 0.15*Recovery + 0.10*Safety + 0.05*Innovation
```

This mirrors the challenge's published weights (PROJECT_CONTEXT.md §19)
but is explicitly **not a reproduction of the organizers' hidden scoring**
— every summary JSON labels it `INTERNAL_BENCHMARK_ONLY_NOT_OFFICIAL`. Use
it only for relative comparison between policies/scenarios in this repo,
never to predict a competition score.

## Where output goes

- `scripts/run_simulation.py` → `results/raw/<scenario>_{metrics.json,timeseries.csv,events.json,events.csv}`
- `scripts/run_batch_experiment.py` → `results/processed/comparison.{json,csv}`
- `dashboard/` renders `results/raw/` directly (see `docs/simulation.md`)
