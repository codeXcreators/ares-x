# Demo Script (for the Stage 1 demonstration video)

This follows PROJECT_CONTEXT.md §30's demo shape exactly, using the real
`baseline.yaml` scenario and real measured output — no numbers here are
invented; they come from `results/raw/baseline_earthquake_01_metrics.json`
after running `scripts/run_simulation.py`.

## Recording checklist

1. `cd uav-x-ares && .venv/bin/python scripts/run_simulation.py config/scenarios/baseline.yaml`
   — record the terminal: scenario load, tick progress if verbose, and the
   final JSON summary printing.
2. `.venv/bin/python dashboard/serve.py`, open `http://localhost:8765/dashboard/`
   — record the dashboard: summary cards, connectivity-health chart, the
   decision log table scrolled to the t=180s failure and the
   `RECOVERY_COMPLETED` entry.
3. (Once available) ROS 2 layer: `ros2 launch ares_swarm_manager
   ares_swarm.launch.py` — record `ros2 topic list` showing the live
   `/uav/*/state`, `/swarm/graph` topics, proving this isn't just a
   single-process script.
4. `.venv/bin/python scripts/evaluate_run.py results/raw/baseline_earthquake_01_metrics.json results/raw/baseline_earthquake_01_events.json`
   — record the Definition-of-Done checklist passing.

## Narration outline

**[0:00 - 0:20] Problem framing**
"UAV-X asks for a swarm that surveys disaster PoIs while keeping a
resilient link back to the GCS, through terrain with no working ground
infrastructure — reassigning relay roles and recovering from failures
autonomously. ARES-X treats flight, communication, energy, and mission
planning as one coupled problem instead of four separate ones."

**[0:20 - 0:50] Architecture**
"Two-level autonomy: swarm intelligence decides task assignment, relay
topology, and recovery strategy; per-UAV autonomy handles local waypoint
following, battery, and geofence enforcement, and can override the
planner if safety is at risk. [show docs/architecture.md diagram]"

**[0:50 - 1:30] Live run — nominal phase**
"Eight UAVs deploy from the GCS. The task allocator assigns the six PoIs
by priority; the relay allocator keeps a path back to GCS live. [show
dashboard connectivity-health chart holding near 1.0]"

**[1:30 - 2:00] Injected failure**
"At t=180 seconds, the scenario engine — not scripted code — kills a
relay-critical UAV outright. [show the UAV_FAILURE_DETECTED log entry]
Connectivity health drops; the network state moves to CRITICAL."

**[2:00 - 2:30] Autonomous recovery**
"The relay allocator's resilience-potential-map scores candidate
positions for the best replacement relay location — not just the nearest
point — and a backup UAV repositions. [show RELAY_ASSIGNMENT log entry
with its resilience_potential score, then RECOVERY_COMPLETED]. Recovery
time here was measured at real seconds, not asserted — see the metrics
JSON."

**[2:30 - 2:50] Emerging priority**
"At t=400s a new priority-1.0 PoI appears mid-mission. The task allocator
interrupts lower-priority work to cover it without collapsing
connectivity. [show PRIORITY_ESCALATED log entry and the PoI later marked
COMPLETE]"

**[2:50 - 3:20] Results, honestly**
"Final numbers: [read straight off metrics.json — mission completion,
PDR, connectivity availability, recovery time, collision count]. We also
ran this against three weaker baselines — static relay allocation never
recovers from the same failure at all. [show docs/experiments.md table]
We also found the resilience map's safety benefit doesn't hold uniformly
across every scenario yet — that's flagged as Stage 2 work, not hidden."

**[3:20 - 3:40] What's next**
"This is validated on a lightweight kinematic simulator today; the same
autonomy code already runs unmodified inside real ROS 2 nodes, and PX4
SITL/Gazebo integration is in progress for physics-grounded telemetry."

## Notes for whoever records this

- Every number spoken must come from an actual `results/raw/*.json` file
  produced by a run made shortly before recording, not this document's
  cached example numbers (results change as the code evolves — check
  `docs/experiments.md`'s date/commit against `git log` before quoting it).
- Do not claim the internal score estimate (`overall_score`) is the
  competition's real score — say "internal benchmark" out loud, matching
  the `INTERNAL_BENCHMARK_ONLY_NOT_OFFICIAL` label in the JSON.
