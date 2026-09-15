# ARES-X Architecture

See [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md) for the full design rationale.
This document describes what is actually implemented in `ares/`, module by
module, and how data flows through one simulation tick.

## Two-level autonomy

```
Simulator (sim.py)
 ├── Level 1 - Swarm Intelligence (runs once per tick, over the whole swarm)
 │    ├── allocator.py     TaskAllocator: PoI -> UAV assignment
 │    ├── relay.py         RelayAllocator: relay/backup role + position
 │    ├── recovery.py      FaultDetector, RecoveryPlanner
 │    └── resilience.py    Resilience potential map (used by relay.py)
 │
 └── Level 2 - UAV Autonomy (runs per-UAV, deterministic, safety-first)
      ├── sim.py::_move / _update_energy   kinematics + battery
      └── safety.py         SafetySupervisor: geofence, separation, RTB
```

## One simulation tick (`Simulator.run`, in order)

1. **Event injection** (`sim.py::_process_events`) — apply any scenario
   events due at the current time (UAV_FAILURE, LINK_DEGRADATION,
   NEW_PRIORITY_POI, UAV_RETURN).
2. **Expire degraded links** whose scenario-specified duration has elapsed.
3. **Move** every alive UAV toward its current target at `max_speed`.
4. **Update energy** — drain battery (relay roles drain faster), or charge
   if `CHARGING`.
5. **Safety supervisor** — clamp geofence violations, push apart UAVs closer
   than the minimum safe separation, count collisions.
6. **Rebuild the communication graph** (`network.py`) — recompute every
   link's distance/PDR/latency, BFS connectivity from GCS, classify global
   network state (HEALTHY/DEGRADED/CRITICAL/RECOVERING/DISCONNECTED).
7. **Fault detection** — mark any UAV with `health == FAILED` as `Role.FAILED`
   and release its task.
8. **Recovery tracking** — start/stop a recovery timer as the network state
   crosses the CRITICAL threshold and comes back.
9. **Battery reserve enforcement** — force any UAV below the safety reserve
   into `RETURN_TO_BASE`, regardless of what the planner wants.
10. **Task allocation** — assign unvisited PoIs (highest priority first) to
    idle/backup UAVs that can afford the round trip.
11. **Relay allocation** — repair any broken GCS path using the resilience
    potential map to pick *where* to send the winning candidate, and
    proactively stage a backup near any relay whose battery is getting low.
12. **Metrics recording** and time advance.

This ordering matters: task/relay allocation happen *after* safety and
energy enforcement so neither can violate a hard constraint, matching
PROJECT_CONTEXT.md §13's "safety validator has final say" rule.

## Data model

Everything is read from and written to one `SwarmState` object
(`state.py`). No module reaches into another module's internals — they all
go through this shared state and the `EventLog`. This is what makes
`TaskAllocator`/`RelayAllocator` swappable (see `ares/baselines.py`) without
touching `sim.py`.

## Where a PX4/Gazebo/ROS2 layer would plug in

Per PROJECT_CONTEXT.md §32, the autonomy code never touches simulator
internals. To swap the lightweight kinematic model for real PX4 SITL:

- Replace `Simulator._move` / `_update_energy` with a ROS 2 subscriber that
  updates `UAVState.position`/`battery` from `/uav/{id}/state` telemetry.
- Replace target-setting (`uav.target = ...`) with a publisher that sends a
  `MoveToRelayPosition`/`SurveyPoI` action goal instead of mutating state
  directly.
- Everything in `allocator.py`, `relay.py`, `recovery.py`, `safety.py`,
  `resilience.py` is unchanged — they only read/write `SwarmState`.

See `ros2_ws/` for the message/interface skeleton prepared for this.
