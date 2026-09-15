# UAV-X: Resilient BVLOS Swarm Challenge 2026
## Project Context and Autonomous Build Specification

**Project codename:** ARES-X  
**Expanded name:** Autonomous Resilient Emergency Swarm  
**Target:** UAV-X: Resilient BVLOS Swarm Challenge, PUSHPAK Grand Challenge 2026, Techfest IIT Bombay  
**Primary objective:** Build a simulation-first autonomous multi-UAV system that completes disaster-response missions while maintaining resilient end-to-end connectivity with a Ground Control Station (GCS), dynamically assigning relay/mission roles, recovering from UAV/link failures, and safely reconfiguring the swarm.

---

## 1. Source-of-Truth Challenge Requirements

The challenge asks for autonomous UAV swarms operating in a disaster environment where terrestrial communication infrastructure is disrupted. A GCS outside the affected region deploys multiple UAVs. UAVs have limited flight time and must survey assigned Points of Interest (PoIs), collect imagery/situational data, and continuously relay information back to the GCS through a resilient multi-hop aerial communication network.

The swarm must autonomously:

- survey all assigned disaster locations;
- maintain end-to-end communication with the GCS;
- dynamically assign relay UAVs;
- reconfigure the network when communication degrades or UAVs fail or return for recharging;
- prioritize newly emerging high-priority regions;
- complete the mission safely and within the allotted time.

### Competition scoring priorities

| Criterion | Weight |
|---|---:|
| Mission Completion | 25% |
| Communication Resilience | 25% |
| Autonomous Relay & Role Management | 20% |
| Fault Recovery & Swarm Reconfiguration | 15% |
| Safety & Collision Avoidance | 10% |
| Innovation & Technical Merit | 5% |

### Metrics explicitly mentioned by the challenge

- Mission completion rate
- Completion time
- Priority-weighted mission score
- Packet delivery ratio (PDR)
- Communication latency
- Connectivity availability
- Communication downtime
- Number of relay reallocations
- Recovery time
- Network reconfiguration efficiency
- Performance after UAV/link failures
- Collision count
- Minimum inter-UAV separation
- No UAV left without charge
- No UAV leaving the geofenced area

### Stage 1 deliverables

- 6–8 page technical proposal
- Software architecture
- Working proof-of-concept simulation
- Source code
- Installation instructions
- Demonstration video

The challenge permits simulation frameworks including PX4 SITL, ArduPilot SITL, Gazebo, AirSim, Isaac Sim, ROS/ROS 2, Webots, CoppeliaSim, ns-3, or equivalent.

**Important interpretation:** This project must not be a scripted animation. The architecture must be genuinely event-driven and autonomous. Hidden disturbances in later stages must be handled without manually changing mission code.

---

# 2. Product Vision

ARES-X is a **communication-aware multi-agent UAV autonomy platform for disaster response**.

Instead of treating flight planning, communication networking, battery management, and mission planning as separate problems, ARES-X treats them as one coupled optimization problem.

### Core thesis

> Every UAV movement is simultaneously a navigation decision, a communication decision, an energy decision, and a mission decision.

A UAV that can reach a PoI quickly but disconnects the swarm is not necessarily making a good decision.

The swarm therefore continuously optimizes:

**Mission progress + network survivability + energy availability + safety.**

---

# 3. High-Level System Architecture

```text
                           ┌──────────────────────────┐
                           │     GROUND CONTROL       │
                           │        STATION           │
                           ├──────────────────────────┤
                           │ Mission Console          │
                           │ Scenario Manager         │
                           │ Telemetry Collector      │
                           │ Metrics Engine            │
                           └────────────┬─────────────┘
                                        │
                              Mission / Telemetry API
                                        │
                     ┌──────────────────▼──────────────────┐
                     │          SWARM INTELLIGENCE         │
                     │                                      │
                     │ Mission Manager                     │
                     │ Priority Engine                     │
                     │ Role Allocation Engine              │
                     │ Communication-Aware Planner         │
                     │ Fault Detection & Recovery          │
                     │ Energy Manager                      │
                     │ Swarm Safety Supervisor             │
                     └───────────────┬──────────────────────┘
                                     │
                           Swarm State / Decisions
                                     │
                     ┌───────────────▼─────────────────────┐
                     │       DISTRIBUTED SWARM LAYER        │
                     │                                      │
                     │ Connectivity Graph Builder           │
                     │ Link Quality Estimator              │
                     │ Relay Selection                     │
                     │ Local Neighbor Manager              │
                     │ Distributed Health Monitor          │
                     └───────────────┬─────────────────────┘
                                     │
               ┌─────────────────────┼─────────────────────┐
               │                     │                     │
        ┌──────▼──────┐       ┌──────▼──────┐       ┌──────▼──────┐
        │    UAV 01   │       │    UAV 02   │       │    UAV N    │
        ├─────────────┤       ├─────────────┤       ├─────────────┤
        │ Role Agent  │       │ Role Agent  │       │ Role Agent  │
        │ Local Planner│      │ Local Planner│      │ Local Planner│
        │ Safety       │      │ Safety       │      │ Safety       │
        │ Energy       │      │ Energy       │      │ Energy       │
        │ Telemetry    │      │ Telemetry    │      │ Telemetry    │
        └──────┬──────┘       └──────┬──────┘       └──────┬──────┘
               │                     │                     │
         ┌─────▼─────┐         ┌─────▼─────┐         ┌─────▼─────┐
         │ PX4 SITL  │         │ PX4 SITL  │         │ PX4 SITL  │
         │ + Simulator│        │ + Simulator│        │ + Simulator│
         └───────────┘         └───────────┘         └───────────┘

            Communication simulation / network model
                        │
                        ▼
                 ┌──────────────┐
                 │ Network Layer│
                 │ PDR / Latency│
                 │ Loss / Range │
                 │ Outages      │
                 └──────────────┘
```

---

# 4. Core Design Principle: Two-Level Autonomy

Do not make one giant AI model control every UAV.

Use a **hierarchical architecture**.

## Level 1: Swarm intelligence

The global layer determines:

- mission priorities;
- UAV role assignments;
- relay topology;
- task allocation;
- recovery strategy;
- high-level target positions;
- network repair strategy.

## Level 2: UAV autonomy

Each UAV independently handles:

- local waypoint following;
- local collision avoidance;
- battery enforcement;
- geofence enforcement;
- local link monitoring;
- neighbor awareness;
- local emergency behavior.

This separation makes the system easier to debug and more defensible technically.

---

# 5. UAV Role Model

Each UAV has a dynamic role rather than a permanent identity.

Possible roles:

```text
IDLE
SURVEYOR
RELAY
SURVEY_RELAY_HYBRID
BACKUP_RELAY
EMERGENCY_RESPONDER
RETURN_TO_BASE
CHARGING / DOCKED
RECOVERING
FAILED
```

A role is determined from current state, not hard-coded permanently.

### Example role score

For UAV `u` and candidate role `r`:

```text
RoleScore(u,r) =
    w_b * BatterySuitability
  + w_c * ConnectivityContribution
  + w_d * DistanceSuitability
  + w_p * PrioritySuitability
  + w_r * RoleNecessity
  - w_e * EnergyCost
  - w_s * SafetyRisk
```

The implementation must keep weights configurable so experiments can compare policies.

---

# 6. Swarm as a Dynamic Communication Graph

Model the UAV network as a graph:

```text
G(t) = (V, E(t))
```

Where:

- `V` = active UAVs + GCS
- `E(t)` = communication links currently considered usable

Each edge should carry measured or simulated properties such as:

```text
range
RSSI / signal quality proxy
packet delivery ratio
latency
packet loss rate
jitter
link stability
```

The important quantity is not simply whether two UAVs can communicate. The system must determine whether the **entire GCS-to-task UAV path remains healthy**.

### Connectivity example

```text
GCS ── U1 ── U3 ── U7 ── Survey UAV
```

If U3 fails:

```text
GCS ── U1     X     U7 ── Survey UAV
```

The recovery engine must identify a replacement path, such as:

```text
GCS ── U1 ── U4 ── U7 ── Survey UAV
```

or reposition another aircraft to create that path.

---

# 7. Communication-Aware Mission Planning

This is one of the main differentiators of the project.

A conventional planner minimizes travel distance or time.

ARES-X should optimize a composite mission utility:

```text
MissionUtility =
      α * MissionProgress
    + β * CommunicationHealth
    + γ * PriorityCoverage
    + δ * EnergyMargin
    - ε * Risk
    - ζ * CommunicationDowntime
```

All terms must be normalized before combination.

The planner should be capable of rejecting a shorter route when that route creates an unacceptable network condition.

---

# 8. Connectivity Health Score

Create a normalized real-time connectivity score for each UAV and for the global swarm.

Example:

```text
ConnectivityHealth =
    a * PDR
  + b * NormalizedLinkAvailability
  + c * InverseNormalizedLatency
  + d * PathRedundancy
```

The exact coefficients must be configurable.

### Global network states

```text
HEALTHY
DEGRADED
CRITICAL
DISCONNECTED
RECOVERING
```

These states should trigger different behaviors.

---

# 9. Failure and Recovery Engine

Failure recovery is a first-class subsystem.

## Failure types to support

- UAV crash / hard failure
- UAV communication failure
- link outage
- packet-loss spike
- node leaving usable range
- UAV battery becoming critical
- UAV returning for recharge
- temporary sensor fault
- new high-priority PoI

## Recovery pipeline

```text
Telemetry
   ↓
Health Monitor
   ↓
Anomaly / Failure Detector
   ↓
Determine affected mission + network
   ↓
Rebuild communication graph
   ↓
Calculate network damage
   ↓
Choose recovery policy
   ↓
Reassign roles
   ↓
Reposition relay(s)
   ↓
Replan affected survey tasks
   ↓
Verify connectivity
   ↓
Resume mission
```

### Recovery objective

Minimize:

```text
recovery_time
mission_delay
communication_downtime
extra_energy
uncovered_priority_area
```

while maintaining safety constraints.

---

# 10. Redundancy and Predictive Relay Placement

Do not wait until a link breaks.

Add a concept called **proactive resilience**.

If the system predicts that a relay is becoming fragile because of battery, movement, or topology, it can pre-position a backup relay.

Example:

```text
Current:
GCS ─ U1 ─ U2 ─ U3 ─ U4
             |
          weak link

Prediction:
U2 may become unavailable in 20 s

Action:
U5 moves into a backup relay position

Result:
GCS ─ U1 ─ U5 ─ U3 ─ U4
```

This is stronger than a simple failure-response algorithm and gives the project a meaningful innovation angle.

---

# 11. Priority-Aware Disaster Mission Model

Each PoI should have a structured representation.

```json
{
  "id": "poi_017",
  "position": [x, y, z],
  "priority": 0.95,
  "status": "UNVISITED",
  "required_data": ["imagery", "thermal_proxy"],
  "deadline": 120,
  "risk": 0.25
}
```

PoIs can dynamically appear during the scenario.

Priority should affect allocation strongly.

Suggested classification:

```text
LOW
NORMAL
HIGH
CRITICAL
```

The system must be able to interrupt lower-priority work without collapsing network connectivity.

---

# 12. Battery and Energy Intelligence

Battery is a hard constraint, not merely a dashboard number.

Track:

```text
battery_percentage
estimated_remaining_flight_time
energy_to_target
energy_to_home
energy_to_safe_relay_position
energy_reserve
```

A UAV should not accept a mission if the predicted energy budget leaves insufficient reserve for safe return.

### Constraint

For a candidate action `a`:

```text
EstimatedEnergyAfter(a) >= SafetyReserve
```

No role allocation should violate this constraint.

---

# 13. Safety Supervisor

Safety logic must be deterministic and higher priority than mission optimization.

Safety constraints:

```text
Geofence
Minimum inter-UAV separation
Maximum altitude
Maximum velocity
Battery reserve
No-fly regions
Safe return / emergency landing rules
```

Architecture:

```text
AI / Planner Decision
        ↓
Safety Validator
   ├── allowed → execute
   └── unsafe  → reject / modify
```

Never allow an experimental AI policy to bypass the safety supervisor.

---

# 14. Recommended Simulation Stack

Use a modular stack so the simulator can evolve.

## Primary stack

```text
PX4 SITL
   +
Gazebo Sim
   +
ROS 2
   +
Python autonomy services
   +
C++ ROS 2 nodes where useful
```

## Communication simulation

Implement a lightweight internal network model first so the team can move quickly.

Later provide an optional `ns-3` adapter for higher-fidelity network experiments.

Do not block the whole project waiting for a perfect ns-3 integration.

## Visualization

Use RViz/Gazebo for the first engineering demo.

Build a lightweight web dashboard only after the autonomous core works.

---

# 15. Simulator Architecture

```text
                ┌──────────────────────┐
                │ Scenario Definition  │
                │ YAML / JSON          │
                └──────────┬───────────┘
                           ↓
                ┌──────────────────────┐
                │ Scenario Manager     │
                └──────────┬───────────┘
                           ↓
       ┌───────────────────┼───────────────────┐
       ↓                   ↓                   ↓
  UAV Simulator       Network Model       Event Injector
       │                   │                   │
       └───────────────────┼───────────────────┘
                           ↓
                ┌──────────────────────┐
                │ Swarm State Store    │
                └──────────┬───────────┘
                           ↓
                ┌──────────────────────┐
                │ Autonomy Engine      │
                └──────────┬───────────┘
                           ↓
                ┌──────────────────────┐
                │ Decision / Commands  │
                └──────────┬───────────┘
                           ↓
                ┌──────────────────────┐
                │ Metrics + Logging    │
                └──────────────────────┘
```

---

# 16. Event-Driven Scenario Engine

Scenarios must be reproducible from configuration files.

Example:

```yaml
scenario:
  name: earthquake_01
  duration_seconds: 600
  geofence:
    polygon: [...]

swarm:
  count: 10
  initial_positions: [...]
  battery_percent: 100

pois:
  - id: poi_01
    priority: 0.6
    position: [120, 80, 40]
  - id: poi_02
    priority: 0.95
    position: [240, 130, 40]

events:
  - time: 120
    type: UAV_FAILURE
    uav_id: uav_03

  - time: 180
    type: LINK_DEGRADATION
    link: [uav_02, uav_04]
    packet_loss: 0.45

  - time: 240
    type: NEW_PRIORITY_POI
    poi_id: poi_11
    priority: 1.0

  - time: 330
    type: UAV_RETURN
    uav_id: uav_06
```

The challenge team should be able to create new scenarios without modifying autonomy source code.

---

# 17. Deterministic Reproducibility

Every simulation run must record:

```text
scenario_id
random_seed
software_version
configuration_hash
UAV count
initial positions
failure events
network parameters
start/end timestamps
```

Given the same scenario and seed, the system should reproduce approximately the same outcome.

This is critical for technical evaluation and report generation.

---

# 18. Metrics Engine

Create metrics as a dedicated module, not scattered through the codebase.

### Mission metrics

```text
mission_completion_rate
completion_time
priority_weighted_score
average_task_delay
```

### Communication metrics

```text
packet_delivery_ratio
mean_latency
p95_latency
connectivity_availability
total_communication_downtime
number_of_disconnect_events
```

### Autonomy metrics

```text
relay_reallocations
role_changes
mean_reconfiguration_time
successful_recoveries
```

### Robustness metrics

```text
performance_before_failure
performance_after_failure
time_to_recover
mission_tasks_lost
```

### Safety metrics

```text
collision_count
minimum_inter_uav_distance
geofence_violations
battery_reserve_violations
```

Export both JSON and CSV.

---

# 19. Score Estimator

Implement a local approximation of the challenge scoring criteria.

```text
OverallScore =
    0.25 * MissionScore
  + 0.25 * CommunicationScore
  + 0.20 * AutonomyScore
  + 0.15 * RecoveryScore
  + 0.10 * SafetyScore
  + 0.05 * InnovationScore
```

This is a **team-side benchmarking score**, not a claim that it exactly reproduces the organizers' hidden implementation.

The implementation must clearly label it as an internal evaluator.

---

# 20. Autonomy Algorithm Strategy

Do not commit the project to one algorithm too early.

Build an algorithm interface:

```python
class TaskAllocator:
    def assign(self, swarm_state, tasks): ...

class RelayAllocator:
    def allocate(self, swarm_state, graph): ...

class RecoveryPlanner:
    def recover(self, failure_event, swarm_state): ...

class MissionPlanner:
    def plan(self, swarm_state, tasks): ...
```

Initial implementations should be deterministic and interpretable:

- greedy cost-based task allocation;
- graph-based relay selection;
- shortest-path / minimum-cost connectivity repair;
- battery-aware route planning;
- rule-based emergency priority handling.

Then add optimization/learning where it provides measurable benefit.

Potential advanced algorithms:

- Hungarian assignment
- min-cost flow
- Dijkstra / A* over dynamic communication/navigation graphs
- multi-objective optimization
- model predictive control
- graph neural network policies
- multi-agent reinforcement learning

The first working system should not depend on reinforcement learning training completing successfully.

---

# 21. Recommended Advanced Innovation: Resilience Potential Map

Create a continuously updated spatial map that estimates how useful each point in the environment is for maintaining the aerial network.

For each candidate position `p`, estimate:

```text
ResiliencePotential(p) =
    connectivity_gain
  + path_redundancy_gain
  + coverage_gain
  - energy_cost
  - collision_risk
  - latency_penalty
```

This produces a virtual **relay suitability field**.

A relay UAV can move toward high-value regions before a failure occurs.

This can become a core research contribution rather than merely another dashboard feature.

---

# 22. Recommended Advanced Innovation: Recovery Time Budget

For each disturbance, maintain a recovery budget:

```text
RecoveryBudget =
    MaximumAllowedDowntime
    - CurrentCommunicationDowntime
```

Recovery policies can be selected based on whether the swarm has:

```text
ample recovery time
limited recovery time
critical recovery time
```

This allows the same system to behave differently under mild degradation versus a near-catastrophic network break.

---

# 23. Recommended Advanced Innovation: Graceful Degradation

The swarm must not treat connectivity as simply ON/OFF.

Use states:

```text
100% Healthy
80% Healthy
60% Degraded
40% Critical
20% Emergency
0% Disconnected
```

Different thresholds can trigger different policies.

Example:

```text
Healthy:
normal mission execution

Degraded:
prefer communication-safe trajectories

Critical:
move backup relay
reduce nonessential tasks

Emergency:
restore GCS path first

Disconnected:
execute local contingency policy
```

---

# 24. Local Contingency Behavior

If a UAV temporarily loses the GCS path, it must not blindly continue.

Possible policy:

```text
Maintain safe flight
↓
Attempt neighbor discovery
↓
Move toward last known connectivity corridor
↓
Attempt reconnection
↓
If no recovery, return toward safe anchor / GCS direction
↓
Preserve battery reserve
```

The exact behavior must be configurable by scenario.

---

# 25. Swarm State Model

Maintain one canonical state representation.

```python
SwarmState
├── timestamp
├── gcs
├── uavs[]
├── communication_graph
├── active_tasks[]
├── pending_tasks[]
├── completed_tasks[]
├── failures[]
├── global_network_state
├── mission_state
└── safety_state
```

Each UAV state should include:

```python
UAVState
├── id
├── position
├── velocity
├── heading
├── battery
├── role
├── health
├── current_task
├── neighbors
├── link_metrics
├── home_position
├── flight_time_remaining
└── connectivity_path
```

---

# 26. API / Messaging Design

Use ROS 2 topics/services/actions for the robotics layer.

Conceptual interfaces:

```text
/swarm/state
/swarm/graph
/swarm/roles
/swarm/events
/swarm/metrics
/mission/tasks
/mission/priorities
/uav/{id}/state
/uav/{id}/command
/uav/{id}/links
/uav/{id}/safety
```

Actions should be used for longer-running behaviors such as:

```text
SurveyPoI
MoveToRelayPosition
ReturnToBase
RecoverConnectivity
```

The exact ROS interfaces can be finalized after the first simulator bootstrap.

---

# 27. Suggested Repository Structure

```text
uav-x-ares/
│
├── README.md
├── PROJECT_CONTEXT.md
├── LICENSE
├── docker-compose.yml
├── Makefile
├── .env.example
│
├── docs/
│   ├── architecture.md
│   ├── algorithms.md
│   ├── simulation.md
│   ├── scenarios.md
│   ├── metrics.md
│   └── experiments.md
│
├── config/
│   ├── swarm.yaml
│   ├── network.yaml
│   ├── safety.yaml
│   ├── planner.yaml
│   └── scenarios/
│       ├── baseline.yaml
│       ├── failure.yaml
│       ├── outage.yaml
│       └── emergency.yaml
│
├── ros2_ws/
│   └── src/
│       ├── ares_msgs/
│       ├── ares_swarm_manager/
│       ├── ares_mission_planner/
│       ├── ares_role_allocator/
│       ├── ares_relay_manager/
│       ├── ares_fault_manager/
│       ├── ares_safety/
│       ├── ares_network/
│       ├── ares_metrics/
│       └── ares_uav_agent/
│
├── simulator/
│   ├── scenario_engine/
│   ├── event_injector/
│   ├── environment/
│   ├── network_model/
│   └── plugins/
│
├── px4/
│   ├── models/
│   └── configs/
│
├── dashboard/
│   ├── app/
│   └── README.md
│
├── experiments/
│   ├── baseline/
│   ├── failure_recovery/
│   ├── packet_loss/
│   ├── relay_reallocation/
│   └── ablations/
│
├── results/
│   ├── raw/
│   ├── processed/
│   └── figures/
│
├── scripts/
│   ├── bootstrap.sh
│   ├── run_simulation.sh
│   ├── run_batch_experiment.sh
│   └── evaluate_run.py
│
└── tests/
    ├── unit/
    ├── integration/
    └── scenarios/
```

---

# 28. Development Phases

## Phase 0: Environment bootstrap

Goal: one UAV can take off, navigate, and land in simulation.

Deliverables:

- simulator launches;
- PX4 SITL launches;
- ROS 2 bridge works;
- one UAV can receive commands;
- one deterministic scenario runs from configuration.

## Phase 1: Multi-UAV simulation

Goal: 5–10 UAVs coexist safely.

Deliverables:

- spawn multiple UAVs;
- unique IDs;
- telemetry;
- neighbor detection;
- geofence;
- collision avoidance;
- battery simulation.

## Phase 2: Communication graph

Goal: build and visualize dynamic UAV/GCS connectivity.

Deliverables:

- links appear/disappear based on network model;
- PDR and latency metrics;
- graph connectivity computation;
- end-to-end GCS path detection.

## Phase 3: Mission planning

Goal: complete PoI survey mission without failures.

Deliverables:

- PoI assignment;
- route generation;
- priority handling;
- mission completion metrics.

## Phase 4: Dynamic relay allocation

Goal: UAVs dynamically become relays based on network demand.

Deliverables:

- relay scoring;
- role transitions;
- relay repositioning;
- communication-aware planning.

## Phase 5: Fault recovery

Goal: automatically survive UAV and link failures.

Deliverables:

- event injector;
- fault detector;
- graph repair;
- role reassignment;
- recovery time metrics.

## Phase 6: Emerging emergencies

Goal: introduce new high-priority PoIs during execution.

Deliverables:

- priority engine;
- task interruption;
- dynamic reallocations;
- mission reprioritization.

## Phase 7: Resilience optimization

Goal: proactive rather than reactive network management.

Add:

- redundancy score;
- resilience potential map;
- predictive relay placement;
- graceful degradation.

## Phase 8: Challenge benchmark suite

Goal: stress test against combinations of disturbances.

Run randomized scenarios with:

- multiple UAV failures;
- packet-loss bursts;
- relay failure;
- battery constraints;
- simultaneous emergency PoIs;
- partial outage regions.

## Phase 9: Stage 1 demo packaging

Produce:

- polished architecture diagram;
- reproducible installation;
- benchmark table;
- failure-recovery demonstration;
- communication metrics;
- technical proposal figures;
- short demo video.

---

# 29. Baseline Scenario

Create the first scenario immediately.

```text
Map: disaster zone with irregular obstacles / blocked terrestrial region
GCS: outside disaster area
UAVs: 8
PoIs: 12
Mission duration: 600 s
```

Initial roles should be assigned dynamically.

Target behavior:

```text
2–3 relay-capable UAVs
4–5 survey-capable UAVs
1 flexible backup / roaming UAV
```

Do not hard-code these roles. They are only initial expectations.

At `t = 180 s`, fail one relay-critical UAV.

At `t = 300 s`, introduce packet loss on a major link.

At `t = 400 s`, introduce a critical PoI.

The swarm should continue without human intervention.

---

# 30. First Demo Scenario

The first compelling demo should be short and deterministic:

```text
START
 ↓
8 UAVs deploy
 ↓
Swarm establishes mesh
 ↓
Survey begins
 ↓
One relay UAV fails
 ↓
Connectivity degrades
 ↓
Backup UAV is selected
 ↓
Backup UAV repositions
 ↓
Connectivity restored
 ↓
New critical PoI appears
 ↓
Mission planner reallocates survey UAV
 ↓
Relay topology adjusts
 ↓
Mission completes
 ↓
Metrics displayed
```

The demo should show measurable values, not just animation.

Example output:

```text
Mission Completion      100%
Priority Score          0.93
Connectivity Availability 98.4%
Mean PDR                97.8%
Mean Latency             41 ms
Recovery Time             3.2 s
Communication Downtime    1.7 s
Relay Reallocations       4
Collisions                0
Geofence Violations       0
Minimum Separation       18.6 m
```

Numbers above are illustrative only. Never fabricate them in reports; generate them from actual experiments.

---

# 31. Experiment Plan

Every major algorithmic change should be tested against baselines.

## Baseline A

Static relay allocation + static mission assignment.

## Baseline B

Dynamic task allocation, static relay positions.

## Baseline C

Dynamic relay allocation + deterministic mission planner.

## Proposed

Dynamic relay allocation + communication-aware mission planner + failure recovery + proactive resilience.

Compare:

```text
mission completion
communication availability
PDR
latency
recovery time
energy usage
safety incidents
```

This makes the final technical report far stronger.

---

# 32. Important Engineering Rule: Separate Simulation from Intelligence

Do not write autonomy code that directly manipulates simulator internals.

Bad:

```text
planner → directly teleport drone
```

Good:

```text
planner
   ↓
mission command
   ↓
ROS interface
   ↓
UAV controller
   ↓
PX4
   ↓
simulator physics
```

The intelligence layer should be simulator-agnostic as much as practical.

This will make later transfer to physical UAVs much easier.

---

# 33. Logging and Observability

Every decision should be explainable.

Log events such as:

```text
ROLE_CHANGE
TASK_ASSIGNMENT
RELAY_ASSIGNMENT
LINK_DEGRADED
UAV_FAILURE_DETECTED
RECOVERY_STARTED
RECOVERY_COMPLETED
PRIORITY_ESCALATED
SAFETY_OVERRIDE
RETURN_TO_BASE
```

Each event should contain:

```text
timestamp
source
trigger
old_state
new_state
reason
confidence if applicable
```

This enables the team to create clear technical evidence for judges.

---

# 34. AI Usage Strategy

AI should be introduced only after deterministic baselines work.

Potential AI modules:

### Option A: Learned task allocation

Predict which UAV is likely to be the best task candidate.

### Option B: Learned link-quality prediction

Predict near-future communication quality from position, relative velocity, and history.

### Option C: Multi-agent reinforcement learning

Learn movement/role policies under communication constraints.

### Option D: Graph neural network

Use the UAV communication graph as the input representation for network-aware decisions.

### Recommended approach for Stage 1

Use deterministic optimization + graph-based decision making first.

Expose AI as an optional policy layer so that failure of the learned model never prevents a safe mission.

---

# 35. What NOT to Build Initially

Do not spend the first week building:

- an elaborate web dashboard;
- computer vision models for humans/vehicles;
- photorealistic rendering;
- real drone hardware integration;
- LLM-based swarm control;
- full reinforcement-learning training pipelines;
- complex digital twins;
- unnecessary cloud infrastructure.

The competition's strongest scoring areas are mission completion, communication resilience, autonomous role management, and recovery. Build those first.

---

# 36. Definition of Done for Stage 1 Prototype

The prototype is considered ready when it can do all of the following automatically:

1. Start a configured disaster scenario.
2. Spawn the configured UAV swarm.
3. Establish the initial communication graph.
4. Assign survey tasks.
5. Assign relay roles.
6. Execute flight missions.
7. Monitor battery and link health.
8. Detect communication degradation.
9. Detect a UAV failure.
10. Rebuild the communication graph.
11. Reassign relay/mission roles.
12. Restore GCS-to-task connectivity.
13. Accept a new high-priority PoI.
14. Reallocate at least one UAV.
15. Avoid collisions and geofence violations.
16. Complete the mission.
17. Export machine-readable metrics.
18. Reproduce the same experiment using a fixed seed.
19. Generate a concise run summary.
20. Demonstrate measurable improvement over a static baseline.

---

# 37. Agent Instructions

The coding agent receiving this file should behave as the **lead robotics systems engineer** for ARES-X.

### Primary objective

Build a working Stage 1 simulation, not a documentation-only prototype.

### Execution rules

- Start by inspecting the host environment and available simulators.
- Prefer the simplest supported configuration that can run reliably on the available machine.
- Keep simulation, autonomy, networking, metrics, and visualization modular.
- Implement deterministic baselines before any ML/RL feature.
- Keep every important parameter configurable.
- Build scenario files so failure events can be changed without editing code.
- Add automated tests for allocation, graph connectivity, recovery, battery constraints, and safety constraints.
- Do not fake simulator telemetry or success metrics in the final architecture.
- Do not hard-code a successful failure-recovery sequence.
- Inject failures through the scenario engine.
- Measure actual recovery time and communication downtime.
- Use real simulator state whenever available.
- Produce reproducible runs.
- Prefer small vertical slices that run end-to-end over creating many disconnected modules.
- Keep interfaces stable and document them.
- Do not introduce an LLM into the control loop unless there is a clearly measured benefit.

### First implementation priority

Build this exact vertical slice first:

```text
Scenario YAML
   ↓
8 UAV simulation
   ↓
Telemetry
   ↓
Communication graph
   ↓
PoI allocation
   ↓
Dynamic relay selection
   ↓
UAV movement
   ↓
Injected relay failure
   ↓
Fault detection
   ↓
Graph rebuild
   ↓
Relay reallocation
   ↓
Connectivity recovery
   ↓
Mission completion
   ↓
Metrics JSON/CSV
```

Only after this works should the agent expand the feature set.

---

# 38. Engineering Quality Bar

The final system should feel like an early research-grade autonomy platform, not a college animation.

Priorities, in order:

```text
Correctness
→ Reproducibility
→ Resilience
→ Measurability
→ Safety
→ Performance
→ Visual polish
```

Every feature should answer one question:

> Does this improve autonomous disaster-response performance under communication and UAV failures?

If not, defer it.

---

# 39. Final Product Positioning

ARES-X should ultimately be presented as:

> **A resilient, communication-aware autonomous UAV swarm architecture for disaster response that dynamically allocates mission and relay roles, predicts and repairs network vulnerabilities, and safely reconfigures itself under failures, communication degradation, energy constraints, and emerging mission priorities.**

The strongest evidence will be a controlled experiment showing that ARES-X maintains significantly higher mission completion and communication availability, while recovering from disturbances faster than static or non-communication-aware baselines.

---

# 40. Challenge Alignment Matrix

| ARES-X Capability | UAV-X Requirement | Primary Evaluation Area |
|---|---|---|
| Dynamic PoI assignment | Survey assigned locations | Mission Completion |
| Priority engine | Prioritize emerging regions | Mission Completion |
| Communication graph | Maintain GCS connectivity | Communication Resilience |
| Dynamic relay allocator | Dynamically assign relays | Relay & Role Management |
| Fault detector | Respond to UAV/link failures | Fault Recovery |
| Graph repair | Reconfigure network | Communication Resilience / Recovery |
| Battery manager | Avoid depleted UAVs | Safety |
| Safety supervisor | Collision/geofence constraints | Safety |
| Proactive relay placement | Preserve future connectivity | Innovation / Resilience |
| Deterministic baseline + optimized policy | Demonstrate technical merit | Innovation |
| Metrics engine | Quantify PDR/latency/recovery | All categories |

---

## Reference

This project context is derived from the provided **UAV-X: Resilient BVLOS Swarm Challenge** document for PUSHPAK Grand Challenge 2026 / Techfest IIT Bombay. The challenge document states the mission scenario, autonomous requirements, stage deliverables, evaluation criteria, performance metrics, permitted simulation frameworks, and post-challenge support.
