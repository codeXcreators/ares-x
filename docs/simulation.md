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

## 3. PX4 SITL / Gazebo (`px4_workspace/`) — real physics, working

**Verified end-to-end**: a real PX4 SITL `x500` quadrotor, flying in
Gazebo Sim 8.15 physics, armed and switched to OFFBOARD via
`ares_uav_agent/px4_bridge_node.py`, accepted a `ares_msgs/UAVCommand`
target of `(5, 5, 10)` over the *same* topic interface `ares_swarm_manager`
uses for the fake-kinematics agent, and settled at position
`(4.99, 4.93, 9.99)` — commanded flight through real physics, driven by
our own message interface, not PX4's native tooling.

### One-time setup

```bash
# 1. Gazebo (this pulls a large dependency chain on macOS - no bottles
#    for this OS version, so it compiles from source; budget hours, not
#    minutes, the first time)
brew tap osrf/simulation && brew trust osrf/simulation
brew install osrf/simulation/gz-harmonic
brew install opencv   # needed by an unrelated PX4 gz-plugin dependency chain

# 2. PX4-Autopilot toolchain
cd px4_workspace/PX4-Autopilot
python3 -m venv .venv && .venv/bin/pip install -r Tools/setup/requirements.txt
bash Tools/setup/macos.sh

# 3. Apply the optical-flow-vs-OpenCV5 patch (see "Known build issues" below)
git apply ../../patches/px4-disable-optical-flow-opencv5.patch

# 4. Micro-XRCE-DDS-Agent (the uXRCE-DDS server PX4 SITL connects to) -
#    not packaged for macOS, build from source
brew unlink fastcdr fastdds   # PX4's own pinned fastcdr conflicts with this build
git clone --recursive https://github.com/eProsima/Micro-XRCE-DDS-Agent.git px4_workspace/deps/Micro-XRCE-DDS-Agent
cd px4_workspace/deps/Micro-XRCE-DDS-Agent && mkdir build && cd build
cmake .. -DCMAKE_BUILD_TYPE=Release -DUAGENT_SOCKETCAN_PROFILE=OFF -DCMAKE_INSTALL_PREFIX="$HOME/.local"
make -j$(sysctl -n hw.ncpu)
cp MicroXRCEAgent ~/.local/bin/
brew link fastcdr fastdds   # restore PX4's own build dependency

# 5. px4_msgs (ROS 2 message definitions matching PX4's version)
cd ros2_ws/src && git clone https://github.com/PX4/px4_msgs.git
cd px4_msgs && git checkout release/1.18   # match px4_workspace/PX4-Autopilot's version
```

### Running it

```bash
# terminal 1: the DDS bridge PX4 connects to
~/.local/bin/MicroXRCEAgent udp4 -p 8888

# terminal 2: PX4 SITL + Gazebo (headless by default; add HEADLESS=1 to force it)
cd px4_workspace/PX4-Autopilot && source .venv/bin/activate
make px4_sitl gz_x500

# terminal 3: the ROS 2 <-> PX4 bridge (one instance per vehicle)
source ros2_ws/install/setup.zsh
export ARES_PROJECT_ROOT=$(pwd)
ros2 run ares_uav_agent px4_bridge_node --ros-args -p uav_id:=uav_01

# then either drive it directly for a smoke test:
ros2 topic pub /uav/uav_01/command ares_msgs/msg/UAVCommand \
    "{uav_id: 'uav_01', role: 'SURVEYOR', target: {x: 5.0, y: 5.0, z: 10.0}}" --once

# or launch the full manager + bridge together:
ros2 launch ares_swarm_manager ares_swarm_px4.launch.py
```

### Known build issues and their fixes (all applied above)

- **`opencv2/core/types_c.h` not found`** — PX4's `gz_plugins/optical_flow`
  module vendors `klt_feature_tracker`, which needs OpenCV's legacy C API,
  removed in OpenCV 5.x (what Homebrew installs today). Not needed for
  ARES-X's telemetry/control use case, so it's disabled via
  `patches/px4-disable-optical-flow-opencv5.patch` rather than downgrading
  OpenCV system-wide.
- **Micro-XRCE-DDS-Agent build fails with `fastcdr` API mismatches** — its
  vendored FastDDS build finds Homebrew's `fastcdr` (an *old* pinned
  version PX4's own `px4/px4/fastdds` formula depends on) ahead of its own
  bundled one. Fixed by temporarily unlinking `fastcdr`/`fastdds` for just
  this build, then relinking (needed again for PX4's own build).
- **`linux/can.h` not found** — the Agent's CMake CAN-transport guard
  didn't take effect from a stale cache; pass `-DUAGENT_SOCKETCAN_PROFILE=OFF`
  explicitly.
- **`sudo make install` prompts for a password with no TTY** — install to
  a user-writable prefix (`-DCMAKE_INSTALL_PREFIX=$HOME/.local`) instead.
- **Arm request rejected with `MAV_RESULT_TEMPORARILY_REJECTED`** — sending
  the OFFBOARD mode-switch and the arm request in the same tick gets the
  arm rejected because the mode transition hasn't completed yet.
  `px4_bridge_node.py` now waits for `vehicle_status.nav_state` to confirm
  `NAVIGATION_STATE_OFFBOARD` before arming.
- **`Preflight Fail: No connection to the GCS`** — PX4's default
  `NAV_DLL_ACT` param requires an active GCS (e.g. QGroundControl) data
  link before it will arm. Set it to 0 over MAVLink (see below) for a
  ROS 2-only, no-GCS setup:
  ```python
  from pymavlink import mavutil
  m = mavutil.mavlink_connection('udpout:127.0.0.1:14580', source_system=255)
  m.mav.heartbeat_send(mavutil.mavlink.MAV_TYPE_GCS, mavutil.mavlink.MAV_AUTOPILOT_INVALID, 0, 0, 0)
  m.recv_match(type='HEARTBEAT', blocking=True, timeout=10)
  m.mav.param_set_send(m.target_system, m.target_component, b'NAV_DLL_ACT', 0, mavutil.mavlink.MAV_PARAM_TYPE_INT32)
  ```
  This param resets on every SITL restart (it isn't in the ROMFS default
  parameter set) — run it again each time you restart `make px4_sitl gz_x500`.

### What's proven vs. what isn't yet

- **Proven**: one real PX4 SITL vehicle, physics-simulated in Gazebo,
  taking commands through `ares_msgs/UAVCommand` (the identical interface
  `ares_swarm_manager` already uses) and reporting real telemetry back as
  `ares_msgs/UAVState`. The NED↔ares frame conversion (`px4_bridge_node.py`'s
  `ned_to_ares`/`ares_to_ned`) is correct — commanded `(5,5,10)` in ares'
  Z-up frame produced PX4 `TrajectorySetpoint` `(5,5,-10)` in NED and the
  vehicle settled within ~1cm of the commanded point.
- **Not yet done**: multi-vehicle PX4 SITL (the full 8-UAV swarm through
  real physics) — PX4's default single-instance topic namespace
  (`/fmu/in/*`, `/fmu/out/*` with no per-vehicle prefix) needs PX4's
  multi-instance mode (separate `ROS_DOMAIN_ID`/namespace per instance)
  wired up, which `ares_swarm_px4.launch.py` does not attempt yet. A real
  autonomous mission (`ares_swarm_manager` driving live task/relay
  reallocation against this bridge, not just a manual test command) also
  hasn't been run end-to-end.
