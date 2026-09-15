# ARES-X — Autonomous Resilient Emergency Swarm

Stage 1 prototype for the **UAV-X: Resilient BVLOS Swarm Challenge** (PUSHPAK
Grand Challenge 2026, Techfest IIT Bombay). Full design rationale lives in
[PROJECT_CONTEXT.md](PROJECT_CONTEXT.md).

This is a **pure-Python, simulation-first** implementation of the vertical
slice described there: a communication-aware multi-UAV autonomy stack that
surveys disaster PoIs while keeping a resilient multi-hop link back to the
GCS, dynamically reassigning relay/survey roles and repairing the network
graph after failures — all driven by a scenario file, with no scripted or
faked outcomes.

The PX4/Gazebo/ROS 2 stack named as the "primary stack" in the spec is
intentionally deferred: the autonomy logic here (`ares/`) never touches
simulator internals directly, so it can later sit behind a ROS 2/PX4 adapter
without modification (see `PROJECT_CONTEXT.md` §32).

## Quickstart

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

.venv/bin/python scripts/run_simulation.py config/scenarios/baseline.yaml
.venv/bin/python -m pytest tests/ -q
```

Output lands in `results/raw/<scenario_name>_{metrics.json,timeseries.csv,events.json,events.csv}`.

## What the baseline scenario demonstrates

`config/scenarios/baseline.yaml`: 8 UAVs, 6 PoIs (+1 injected mid-run), 600s.

- **t=180s** — `uav_02` (a relay) is killed outright (`UAV_FAILURE`)
- **t=300s** — a link is degraded with 45% packet loss for 60s
- **t=400s** — a new priority-1.0 PoI appears
- **t=450s** — a UAV is recalled to base

None of this is scripted response — the fault detector, recovery planner,
and relay allocator react to the resulting graph state each timestep. The
`RECOVERY_STARTED`/`RECOVERY_COMPLETED` log entries and `mean_reconfiguration_time_s`
metric are measured, not asserted.

## Architecture

```
ares/
├── scenario.py    Scenario/PoI/Event loading from YAML — no code changes for new scenarios
├── state.py        Canonical SwarmState / UAVState / PoI data model
├── network.py       Comm graph builder, PDR/latency model, connectivity health (§6, §8)
├── energy.py         Battery accounting + safety-reserve constraint (§12)
├── roles.py           RoleScore-style relay suitability scoring (§5)
├── allocator.py         TaskAllocator interface + greedy priority-based impl (§20)
├── relay.py               RelayAllocator: reactive graph repair + proactive pre-positioning (§9, §10)
├── recovery.py              FaultDetector + RecoveryPlanner: detects failures, measures recovery time
├── safety.py                 SafetySupervisor: geofence, separation, battery reserve (§13) — deterministic, overrides everything else
├── metrics.py                 MetricsEngine + internal score estimator (§18, §19)
├── eventlog.py                Structured explainable decision log (§33)
└── sim.py                      Event-driven simulation loop tying it all together
```

Two-level split per §4: `sim.py` + `relay.py`/`allocator.py`/`recovery.py` are
the "swarm intelligence" layer; per-UAV kinematics/battery/safety in
`sim.py`/`safety.py`/`energy.py` are the "UAV autonomy" layer. They only
communicate through `SwarmState`.

## Interfaces designed for extension (§20)

`TaskAllocator` and `RelayAllocator` are abstract base classes with one
concrete deterministic implementation each (`GreedyPriorityAllocator`,
`GraphRelayAllocator`). Swap in Hungarian assignment, min-cost flow, or a
learned policy later without touching `sim.py`.

## Status vs. the 9-phase roadmap in PROJECT_CONTEXT.md

- **Phase 0-6 (this repo, working now):** scenario engine, multi-UAV sim,
  comm graph, mission planning, dynamic relay allocation, fault recovery,
  emerging-priority PoIs.
- **Phase 7 (partial):** proactive relay pre-positioning is implemented
  (`relay.py::_proactive_repositioning`); the full "resilience potential
  map" spatial field (§21) is not yet built.
- **Phase 8-9 (not started):** randomized benchmark suite across baselines
  A/B/C vs. proposed (§31), and PX4/Gazebo/ROS2 adapter for the physical/
  photorealistic demo layer.

## Known limitations (be honest about these before claiming Stage 1 done)

- Movement/comm model is a lightweight kinematic + distance-based PDR model,
  not PX4/Gazebo physics — matches §14's explicit guidance to not block on
  that first, but must be layered in before final submission if the
  challenge requires simulator-grounded telemetry.
- Relay repair currently patches one broken hop at a time; multi-hop chain
  reconstruction after a central relay fails can take longer than ideal (see
  baseline run's `mean_reconfiguration_time_s`) — a Phase 7/8 target for
  improvement, not hidden or smoothed over in the metrics.
- No experiment harness yet comparing against Baselines A/B/C (§31).
