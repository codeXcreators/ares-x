#!/usr/bin/env bash
# Bootstraps the pure-Python simulation environment (always works, no
# ROS2/PX4/Gazebo required). For the ROS 2 / PX4 layers see
# docs/simulation.md - those require conda/RoboStack and a much longer
# one-time setup that this script deliberately does not attempt silently.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Creating virtualenv (.venv)"
python3 -m venv .venv

echo "==> Installing dependencies"
.venv/bin/pip install --quiet --upgrade pip
.venv/bin/pip install -r requirements.txt

echo "==> Running tests"
.venv/bin/python -m pytest tests/ -q

echo "==> Running the baseline scenario"
.venv/bin/python scripts/run_simulation.py config/scenarios/baseline.yaml

echo
echo "Bootstrap complete. Next steps:"
echo "  .venv/bin/python scripts/run_batch_experiment.py   # compare policies"
echo "  .venv/bin/python dashboard/serve.py                # view results at http://localhost:8765/dashboard/"
echo "  see docs/simulation.md for the ROS 2 / PX4 layers"
