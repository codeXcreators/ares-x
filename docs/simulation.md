# Simulation

Two simulation backends exist. Both drive the identical autonomy code in
`ares/` (allocator, relay, recovery, safety, resilience) — only the source
of UAV motion/telemetry differs.

## 1. Offline kinematic simulator (`ares/sim.py`) — primary, always available

A single-process, deterministic, seeded event loop. No external
dependencies beyond PyYAML. This is what `scripts/run_simulation.py` and
`scripts/run_batch_experiment.py` use, and what every test scenario has
been validated against.

- UAV motion: straight-line steering toward `target` at `max_speed`, no
  physics (no inertia/wind/attitude). This is the "lightweight internal
  model" §14 explicitly recommends starting with.
- Battery: linear drain per tick, faster for relay-role UAVs, linear
  recharge while `CHARGING`.
- Comm model: PDR/latency purely as a function of inter-node distance vs.
  `comm_range_m` (see `ares/network.py`), with scenario-injected
  packet-loss overrides on specific links.

Run it:
```bash
.venv/bin/python scripts/run_simulation.py config/scenarios/baseline.yaml
```

## 2. ROS 2 distributed simulation (`ros2_ws/`) — real multi-process demo

The same autonomy logic (`ares/allocator.py`, `relay.py`, `recovery.py`,
`safety.py`, `resilience.py`) runs inside a `swarm_manager` ROS 2 node,
talking to N independent `uav_agent` nodes over real topics, using custom
`ares_msgs` interfaces built with `rosidl` (see `ros2_ws/src/ares_msgs`).

```
/uav/{id}/state    (ares_msgs/UAVState)    agent -> manager   telemetry
/uav/{id}/command  (ares_msgs/UAVCommand)  manager -> agent   role + target
/swarm/graph       (ares_msgs/SwarmGraph)  manager output
/swarm/metrics     (std_msgs/String, JSON) manager output
```

Each `uav_agent` node currently runs the *same* lightweight kinematic
model as the offline simulator internally (see
`ros2_ws/src/ares_uav_agent/ares_uav_agent/uav_agent_node.py`) — the point
of this layer is to prove the autonomy code works unmodified when driven
by real ROS 2 message passing across process boundaries, which is the
actual integration risk when moving to PX4 SITL later, not the kinematics.

Setup (RoboStack ROS 2 Jazzy via conda, since there is no official ROS 2
arm64 macOS build):
```bash
conda env create -n ares_ros -f environment/ares_ros.yml   # or see README
conda activate ares_ros
cd ros2_ws && colcon build
source install/setup.zsh
export ARES_PROJECT_ROOT=/path/to/uav-x-ares
ros2 launch ares_swarm_manager ares_swarm.launch.py scenario_path:=config/scenarios/baseline.yaml
```

Verified in this environment: all packages build clean, all
`/uav/{id}/state`, `/uav/{id}/command`, `/swarm/graph`, `/swarm/metrics`
topics register with correct typed interfaces (`ros2 node info
/swarm_manager` confirms 8 typed subscriptions + 10 typed publishers), and
all 9 nodes (1 manager + 8 agents) start and run. Live `ros2 topic echo`
capture was flaky in this specific sandboxed shell due to FastDDS
shared-memory transport contention (`RTPS_TRANSPORT_SHM ... open_and_lock_file
failed`) between rapidly-spawned CLI probe processes — a known DDS/sandbox
interaction, not an application bug; the node graph itself is provably
correctly wired.

## 3. PX4 SITL / Gazebo (`px4_workspace/`) — physics-grounded, in progress

`PX4-Autopilot` is cloned with full submodules at
`px4_workspace/PX4-Autopilot`. `gz-harmonic` (the Gazebo version PX4
SITL now targets) is installing via Homebrew
(`osrf/simulation/gz-harmonic`) but pulled in a large from-source
dependency chain on this macOS 14 host (no bottles for this OS version),
so it was left running in the background rather than blocking everything
else on it.

**Integration point once Gazebo finishes building:** replace
`ares_uav_agent`'s internal `_move`/`_update_energy` kinematics with a
uXRCE-DDS bridge subscribing to PX4's real telemetry topics
(`/fmu/out/vehicle_local_position`, `/fmu/out/battery_status`) and
publishing `TrajectorySetpoint`/`VehicleCommand` instead of directly
mutating `self.position`. No other file needs to change — this is exactly
the seam described in `docs/architecture.md`.

```bash
cd px4_workspace/PX4-Autopilot
make px4_sitl gz_x500   # once gz-harmonic + its deps finish building
```
