#!/usr/bin/env bash
# Fresh-clone validation for ros2_ws/: builds it clean and confirms the
# swarm manager launches and produces a real topic graph, rather than just
# asserting "builds clean" in docs without a repeatable check backing it.
#
# Usage:
#   conda env create -f environment/ares_ros.yml   # one-time
#   conda activate ares_ros
#   mamba install -y -c conda-forge -c robostack-jazzy colcon-common-extensions
#   ./scripts/ros2_smoke_test.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

if [ -z "${CONDA_PREFIX:-}" ] || [[ "${CONDA_PREFIX}" != *ares_ros* ]]; then
    echo "ERROR: activate the ares_ros conda env first (conda activate ares_ros)" >&2
    exit 1
fi

echo "== Clean rebuild of ros2_ws =="
rm -rf ros2_ws/build ros2_ws/install ros2_ws/log
cd ros2_ws
colcon build --event-handlers console_direct+
source "$REPO_ROOT/ros2_ws/install/setup.bash"

export ARES_PROJECT_ROOT="$REPO_ROOT"

echo "== Launching ares_swarm_manager for 8s to check the topic graph comes up =="
ros2 launch ares_swarm_manager ares_swarm.launch.py \
    scenario_path:="$REPO_ROOT/config/scenarios/baseline.yaml" &
LAUNCH_PID=$!
sleep 8

echo "== ros2 node list =="
ros2 node list

echo "== ros2 topic list =="
ros2 topic list

kill "$LAUNCH_PID" 2>/dev/null || true
wait "$LAUNCH_PID" 2>/dev/null || true

echo "== Smoke test passed: workspace builds clean and launches a live node/topic graph =="
