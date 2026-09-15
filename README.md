# ARES-X — Autonomous Resilient Emergency Swarm

Stage 1 prototype for the **UAV-X: Resilient BVLOS Swarm Challenge** (PUSHPAK
Grand Challenge 2026, Techfest IIT Bombay). Full design rationale lives in
[PROJECT_CONTEXT.md](PROJECT_CONTEXT.md); implementation detail lives in
[docs/](docs/).

A communication-aware multi-UAV autonomy stack that surveys disaster PoIs
while keeping a resilient multi-hop link back to the GCS, dynamically
reassigning relay/survey roles and repairing the network graph after
failures — driven entirely by scenario files, with no scripted or faked
outcomes.

## Three layers, one autonomy core

| Layer | What it is | Status |
|---|---|---|
| `ares/` | Pure-Python offline simulator: kinematics + comm graph + allocator/relay/recovery/safety | **Working** — this is the source of truth, fully tested |
| `ros2_ws/` | The same autonomy code (`ares/`) wrapped in real ROS 2 nodes (`ares_msgs`, `ares_swarm_manager`, `ares_uav_agent`) talking over real topics | **Working** — builds clean, all nodes launch, topic graph verified |
| `px4_workspace/` | PX4 SITL + Gazebo for physics-grounded telemetry | **In progress** — PX4-Autopilot cloned; Gazebo (`gz-harmonic`) building from source in the background (see `docs/simulation.md`) |

The autonomy code (`ares/allocator.py`, `relay.py`, `recovery.py`,
`safety.py`, `resilience.py`) is identical across all three — only the
source of UAV telemetry/motion changes. See `docs/architecture.md` for the
exact seam where PX4 plugs in.

## Quickstart — pure Python (always works, no external deps beyond PyYAML)

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

.venv/bin/python scripts/run_simulation.py config/scenarios/baseline.yaml
.venv/bin/python -m pytest tests/ -q

# compare dynamic vs static baselines (section 31)
.venv/bin/python scripts/run_batch_experiment.py --scenario config/scenarios/baseline.yaml

# view results
.venv/bin/python dashboard/serve.py   # http://localhost:8765/dashboard/
```

Output lands in `results/raw/<scenario_name>_{metrics.json,timeseries.csv,events.json,events.csv}`
and `results/processed/comparison.{json,csv}`.

## Quickstart — ROS 2 distributed demo

```bash
# one-time: ROS 2 Jazzy via RoboStack conda (no official arm64 macOS ROS 2 build)
conda env create -f environment/ares_ros.yml
conda activate ares_ros
mamba install -y -c conda-forge -c robostack-jazzy colcon-common-extensions

cd ros2_ws && colcon build && source install/setup.zsh
export ARES_PROJECT_ROOT=$(cd .. && pwd)
ros2 launch ares_swarm_manager ares_swarm.launch.py scenario_path:=config/scenarios/baseline.yaml
```

See `docs/simulation.md` for what's been verified here vs. what's still a
known sandbox quirk (DDS `topic echo` flakiness, unrelated to the code).

## What the baseline scenario demonstrates

`config/scenarios/baseline.yaml`: 8 UAVs, 6 PoIs (+1 injected mid-run), 600s.

- **t=180s** — `uav_02` (a relay) is killed outright (`UAV_FAILURE`)
- **t=300s** — a link is degraded with 45% packet loss for 60s
- **t=400s** — a new priority-1.0 PoI appears
- **t=450s** — a UAV is recalled to base

None of this is scripted response — the fault detector, recovery planner,
and relay allocator react to the resulting graph state each timestep. The
`RECOVERY_STARTED`/`RECOVERY_COMPLETED` log entries and
`mean_reconfiguration_time_s` metric are measured, not asserted. See
`docs/experiments.md` for the actual (not cherry-picked) comparison
against static baselines — the resilience-potential-map policy now wins on
connectivity, recovery speed, and collisions, at a real, understood cost
in mission completion when it commits too many UAVs to relay duty.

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
├── resilience.py            Resilience Potential Map — predictive relay placement (§21)
├── baselines.py               Static Task/Relay allocators for the A/B comparison (§31)
├── recovery.py                  FaultDetector + RecoveryPlanner: detects failures, measures recovery time
├── safety.py                     SafetySupervisor: geofence, separation, battery reserve (§13) — deterministic, overrides everything else
├── metrics.py                     MetricsEngine + internal score estimator (§18, §19)
├── eventlog.py                    Structured explainable decision log (§33)
└── sim.py                          Event-driven simulation loop tying it all together

ros2_ws/src/
├── ares_msgs/            Custom messages/actions (UAVState, SwarmGraph, UAVCommand, SurveyPoI, ...) — builds with colcon/rosidl
├── ares_swarm_manager/   Level-1 node: same ares/ allocator+relay+recovery+safety, driven by ROS topics
└── ares_uav_agent/       Level-2 node: per-UAV kinematics + telemetry (PX4 bridge plugs in here)

px4_workspace/PX4-Autopilot/   Full PX4 SITL source, cloned with submodules
```

Two-level split per §4: `sim.py` + `relay.py`/`allocator.py`/`recovery.py` are
the "swarm intelligence" layer; per-UAV kinematics/battery/safety in
`sim.py`/`safety.py`/`energy.py` are the "UAV autonomy" layer. They only
communicate through `SwarmState` (or, in `ros2_ws/`, through the
equivalent ROS 2 topics).

## Interfaces designed for extension (§20)

`TaskAllocator` and `RelayAllocator` are abstract base classes.
Implementations shipped: `GreedyPriorityAllocator`/`GraphRelayAllocator`
(proposed, dynamic) and `StaticTaskAllocator`/`StaticRelayAllocator`
(Baselines A/B). Swap in Hungarian assignment, min-cost flow, or a learned
policy later without touching `sim.py` or the ROS 2 nodes.

## Status vs. the 9-phase roadmap in PROJECT_CONTEXT.md

- **Phase 0-6:** done — scenario engine, multi-UAV sim, comm graph, mission
  planning, dynamic relay allocation, fault recovery, emerging-priority PoIs.
- **Phase 7:** done — resilience potential map (`resilience.py`), proactive
  pre-positioning, and multi-hop chain repair all implemented. After fixing
  two real bugs surfaced during chain-repair testing (see
  `docs/experiments.md`), it clearly beats plain graph-based repair on
  connectivity, recovery speed, and collisions, at the cost of sometimes
  starving task allocation of free UAVs — a specific, understood tradeoff.
- **Phase 8:** partial — `scripts/run_batch_experiment.py` runs the four
  policies from §31 across all four scenarios (`baseline`, `failure`,
  `outage`, `emergency`) and multiple seeds. Seeds don't yet vary results
  since the current allocators don't consume randomness (see
  `docs/experiments.md`'s note on this); no randomized-geometry scenario
  generator yet.
- **Phase 9 / PX4-Gazebo:** in progress — see the table above and
  `docs/simulation.md`.

## Known limitations (be honest about these, not smoothed over)

- **Relay allocation has no cap on how many UAVs it commits to relay
  duty.** On `comms_outage_region`, the resilience-map policy ends up with
  *all 8 UAVs* on relay duty, leaving nobody free to survey a late-arriving
  priority PoI — mission completion drops to 95% aggregate even though
  connectivity/safety are near-perfect. This is a real, understood
  mission-vs-connectivity tradeoff (PROJECT_CONTEXT.md §7), not yet solved
  — see `docs/experiments.md`.
- PX4/Gazebo physics are not yet wired in; `ares_uav_agent` uses the same
  lightweight kinematic model as the offline simulator. The ROS 2 layer
  proves the autonomy code survives real message-passing, not that it
  survives real flight dynamics.
- Multi-hop relay chaining is implemented and tested
  (`tests/test_relay_chain.py`) but only exercised by a synthetic unit
  test so far — no scenario yet has a gap wide enough to require 2+ chained
  relays in practice.
- `ros2 topic echo` was flaky against this specific sandboxed shell (DDS
  shared-memory transport contention between rapidly-spawned CLI
  processes) — verified instead via `ros2 node info` showing the correct
  typed pub/sub graph. Worth re-checking live echo on a normal machine.
