# AGES-X: Heterogeneous Swarm Intelligence + Deployable Snake Reconnaissance
## Complete Project Specification

**Document:** `spec_doc.md`  
**Version:** 1.0  
**Status:** Team Engineering Specification  
**System:** AGES-X disaster-response heterogeneous autonomous swarm  
**Primary Platforms:** 3 UAVs + 1 deployable snake reconnaissance module  
**Primary AI Architecture:** HSN — Hybrid Swarm Neuro-control Architecture  
**Development Strategy:** Simulation-first, hardware-in-the-loop, then controlled field validation

---

# 0. Purpose of This Document

This document is the engineering source of truth for the AGES-X autonomy project.

It defines:

- system objectives and scope
- the three-UAV + snake system architecture
- the HSN AI architecture
- perception and world-state representation
- temporal reasoning
- communication-topology reasoning
- hierarchical mission control
- UAV and snake policies
- safety shielding
- simulation and training strategy
- interfaces and message contracts
- datasets and experiment tracking
- testing and evaluation
- hardware/software integration
- team responsibilities
- milestones and acceptance criteria
- future research and IP direction

This document is intended to be actionable by an ML engineer, robotics engineer, embedded engineer, simulation engineer, backend/infra engineer, and frontend/operator-interface engineer without requiring a second high-level architecture document.

---

# 1. Project Vision

AGES-X is a heterogeneous autonomous disaster-response swarm designed to combine the strengths of aerial and confined-space robotic systems.

The baseline system contains:

```text
                    AGES-X
                       |
        +--------------+--------------+
        |              |              |
      UAV-01         UAV-02         UAV-03
      Scout          Relay          Carrier
      /Map           /Comms         /Payload
                                        |
                                        v
                                  Snake Robot
```

The key capability is not simply operating three drones and a snake independently.

The goal is to build a **mission-level autonomous system that decides which agent should perform which task based on:**

- what each agent can observe
- what each agent can physically do
- where each agent is
- remaining battery/resource state
- communication topology
- environmental hazards
- mission objective
- uncertainty in perception and state
- previous actions and events

The intended loop is:

```text
OBSERVE
   ↓
UNDERSTAND
   ↓
ESTIMATE WORLD STATE
   ↓
REASON OVER TIME
   ↓
REASON OVER SWARM TOPOLOGY
   ↓
ASSIGN TASKS
   ↓
SELECT AGENT-SPECIFIC ACTION
   ↓
VALIDATE SAFETY
   ↓
EXECUTE
   ↓
OBSERVE AGAIN
```

The snake is the first confined-space payload and should be treated as a **modular embodiment/capability**, not as a one-off exception to the architecture.

---

# 2. Problem Statement

UAVs provide:

- rapid area coverage
- aerial visibility
- mapping
- survivor detection
- thermal/depth observation where available
- communication relay capability
- rapid repositioning

However, UAVs cannot directly enter many:

- collapsed-building voids
- narrow debris gaps
- tunnels
- pipes
- cavities
- confined interior spaces

A snake-like robot can access some of these environments, but it is constrained by:

- battery
- communication range
- speed
- terrain/traversability
- gas/temperature exposure
- limited field of view
- mechanical health
- recovery requirements

AGES-X therefore needs an autonomy system that understands **heterogeneous agent capability** and dynamically chooses the most appropriate agent.

Example:

```text
Possible survivor detected
        ↓
Is survivor accessible from air?
        ├── YES → UAV investigates
        |
        └── NO
             ↓
      Is confined opening accessible?
             ├── NO → Request alternate action
             |
             └── YES
                  ↓
             Is snake available?
                  ├── NO → Continue aerial assessment
                  |
                  └── YES
                       ↓
                 Deploy snake
```

---

# 3. System Goals

## 3.1 Primary Goals

1. Coordinate three UAVs and one deployable snake.
2. Build a shared world-state representation.
3. Fuse visual observations with telemetry and scalar sensors.
4. Model uncertainty explicitly.
5. Reason over recent state/action history.
6. Reason over communication topology.
7. Dynamically assign and reassign agent roles.
8. Support snake deployment into confined spaces.
9. Maintain a communication path to the snake.
10. Apply a deterministic safety layer to AI recommendations.
11. Support simulation-first ML development.
12. Log all state, decisions, safety overrides, and operator overrides.

## 3.2 Secondary Goals

- thermal perception
- depth perception
- multi-target tracking
- survivor localization
- dynamic relay selection
- battery-aware task allocation
- learned terrain/traversability estimation
- adaptive search strategy
- reinforcement learning in simulation
- edge deployment
- future modular payloads

## 3.3 Non-Goals for Initial Release

The initial release will not attempt to:

- directly learn raw motor PWM from RGB video
- replace certified flight-control logic
- replace low-level collision avoidance
- guarantee structural safety of damaged buildings
- perform unsupervised real-world rescue without human override
- make unbounded high-risk decisions outside configured mission constraints

The AI system operates at the **mission and task level**.

---

# 4. Design Principles

The entire project follows these principles.

## P1 — Hierarchical autonomy

AI selects mission/task-level actions.

Low-level controllers handle:

- flight stabilization
- path following
- obstacle avoidance
- motor control
- servo control
- snake gait execution

## P2 — Heterogeneous agents

UAVs and the snake must have explicit:

- capabilities
- limitations
- state
- health
- communication state

## P3 — Safety outside the policy

Safety constraints must not depend solely on the neural policy.

## P4 — Simulation before autonomy hardware

Every autonomous behavior must first be reproducible in simulation.

## P5 — Explainability through state and rationale

Every autonomous decision must be traceable to:

- relevant state
- selected agent
- selected action
- confidence
- constraints
- safety checks

## P6 — Graceful degradation

Loss of one UAV must not automatically terminate the entire mission.

## P7 — Modular payload architecture

New payloads should be addable without rewriting the core mission intelligence.

---

# 5. Operational Concept

## 5.1 Mission Lifecycle

```text
MISSION_INIT
     ↓
SYSTEM_HEALTH_CHECK
     ↓
INITIAL_RECON
     ↓
AREA_MAPPING
     ↓
TARGET_DETECTION
     ↓
TARGET_CLASSIFICATION
     ↓
TASK_ASSIGNMENT
     ↓
TASK_EXECUTION
     ↓
REASSESSMENT
     ↓
MISSION_CONTINUE
     │
     ├── survivor resolved → mission update
     ├── hazard → safe response
     ├── agent failure → role reassignment
     └── mission complete → recovery
     ↓
MISSION_TERMINATE
     ↓
POST-MISSION LOGGING
```

## 5.2 Mission Objectives

The mission manager must support configurable objectives such as:

```text
SEARCH_AND_LOCATE
SURVIVOR_CONFIRMATION
CONFINED_SPACE_RECON
HAZARD_ASSESSMENT
AREA_MAPPING
COMMUNICATION_RELAY
PAYLOAD_DEPLOYMENT
POST-DISASTER_REASSESSMENT
```

---

# 6. Agent Architecture

# 6.1 UAV-01 — Scout

Primary role:

- wide-area observation
- mapping
- first-pass search
- survivor/hazard detection

Typical actions:

```text
SCOUT_AREA
MAP_AREA
OBSERVE_TARGET
APPROACH_TARGET
REPOSITION
HOLD_POSITION
RETURN_TO_BASE
```

# 6.2 UAV-02 — Relay

Primary role:

- communication support
- network coverage
- data relay

Typical actions:

```text
ACT_AS_RELAY
REPOSITION
HOLD_POSITION
OBSERVE_TARGET
SUPPORT_SNAKE
RETURN_TO_BASE
```

Its role may be dynamically reassigned.

# 6.3 UAV-03 — Snake Carrier

Primary role:

- transport/deploy snake
- support confined-space reconnaissance

Typical actions:

```text
APPROACH_DEPLOYMENT_SITE
HOLD_DEPLOYMENT_POSITION
DEPLOY_SNAKE
SUPPORT_SNAKE
ACT_AS_RELAY
REPOSITION
RECOVER_SNAKE
RETURN_TO_BASE
```

# 6.4 Snake

Primary role:

- confined-space reconnaissance
- visual inspection
- environmental sensing
- survivor communication

Typical actions:

```text
WAIT
DEPLOY
ENTER_OPENING
MOVE_FORWARD
MOVE_BACKWARD
TURN
EXPLORE
APPROACH_SURVIVOR
TRANSMIT_VIDEO
ENABLE_AUDIO
RETREAT
RETURN
STOP
REQUEST_RELAY
REQUEST_ASSISTANCE
ABORT
```

---

# 7. HSN Architecture

## 7.1 Architecture Overview

The proposed HSN architecture contains:

1. CMF — Cross-Modal Fusion
2. World Model — shared world-state representation
3. TWE — Temporal World-State Encoder
4. SGN — Swarm Graph Network
5. Meta-Controller
6. Task Assignment / Conflict Resolution
7. Agent-specific policies
8. Embodiment adapters
9. Safety Shield
10. Execution feedback loop

```text
                         RAW OBSERVATIONS
                                |
             +------------------+------------------+
             |                  |                  |
          UAV-01             UAV-02             UAV-03
             |                  |                  |
             +------------------+------------------+
                                |
                              SNAKE
                                |
                                v
                    PER-AGENT PERCEPTION
                                |
                                v
                        OBSERVATION OBJECTS
                                |
                                v
                         WORLD MODEL
                                |
                   +------------+------------+
                   |                         |
                   v                         v
              TWE MODULE                 SGN MODULE
            temporal state            swarm topology
                   |                         |
                   +------------+------------+
                                |
                                v
                         META-CONTROLLER
                                |
                                v
                    TASK ASSIGNMENT /
                    CONFLICT RESOLUTION
                                |
            +-------------------+-------------------+
            |                   |                   |
            v                   v                   v
       UAV POLICY           UAV POLICY          SNAKE POLICY
            |                   |                   |
       UAV ADAPTER          UAV ADAPTER        SNAKE ADAPTER
            \                   |                   /
             +------------------+------------------+
                                |
                                v
                         SAFETY SHIELD
                                |
                                v
                       EXECUTABLE ACTION
                                |
                                v
                             AGENTS
                                |
                                v
                            FEEDBACK
                                |
                                +--------> WORLD MODEL
```

---

# 8. Cross-Modal Fusion (CMF)

## 8.1 Purpose

CMF converts heterogeneous observations into a structured agent-local representation.

Inputs may include:

- RGB images
- thermal images
- depth
- LiDAR/depth-derived measurements
- gas concentration
- temperature
- humidity
- audio events
- GPS
- IMU
- odometry
- battery
- communication telemetry

## 8.2 Important Architecture Rule

Not every sensor observation should be mapped directly to a local image region.

For example:

```text
UAV camera:
sees collapsed building

Snake sensor:
detects high gas concentration
deep inside building
```

These observations must first become **timestamped observation objects** with provenance, position, coordinate frame, and uncertainty.

Then the World Model performs spatial/temporal fusion.

## 8.3 Observation Object

Recommended contract:

```json
{
  "observation_id": "obs_00182",
  "source_agent": "snake_01",
  "timestamp": "2026-10-09T00:00:00Z",
  "sensor_type": "gas",
  "value": 0.72,
  "confidence": 0.91,
  "uncertainty": 0.08,
  "position": [14.2, 7.3, -1.4],
  "coordinate_frame": "snake_local",
  "world_reference": "mission_map_v1"
}
```

## 8.4 CMF Output

```text
visual embedding
sensor embedding
agent-state embedding
uncertainty features
observation metadata
```

CMF should preserve source information so later modules can reason about observation reliability.

---

# 9. World Model

The World Model is the central state representation consumed by the decision architecture.

## 9.1 Responsibilities

- maintain agent states
- fuse observations
- track detected entities
- track hazards
- maintain agent capabilities
- maintain mission state
- maintain communication topology inputs
- preserve uncertainty
- maintain spatial and temporal alignment

## 9.2 WORLD_STATE

```json
{
  "mission": {},
  "environment": {},
  "agents": [],
  "targets": [],
  "hazards": [],
  "communication": {},
  "resources": {},
  "events": []
}
```

## 9.3 Observation Provenance

Every fused observation must preserve:

```text
source_agent
source_sensor
timestamp
position
orientation
coordinate_frame
confidence
uncertainty
processing_model
```

This prevents the decision system from treating every sensor value as equally reliable.

---

# 10. UAV State Schema

Recommended standardized state:

```json
{
  "agent_id": "uav_03",
  "agent_type": "uav",
  "timestamp": 0,
  "position": [0, 0, 0],
  "orientation": [0, 0, 0],
  "velocity": [0, 0, 0],
  "heading": 0,
  "battery_percentage": 68,
  "estimated_remaining_time_sec": 840,
  "payload_type": "snake",
  "payload_status": "available",
  "camera_status": "healthy",
  "thermal_status": "unavailable",
  "depth_status": "healthy",
  "gps_status": "healthy",
  "communication_quality": 0.91,
  "rssi_dbm": -57,
  "packet_loss": 0.03,
  "latency_ms": 42,
  "current_role": "carrier",
  "current_task": "standby",
  "health_status": "normal"
}
```

---

# 11. Snake State Schema

```json
{
  "agent_id": "snake_01",
  "agent_type": "snake",
  "timestamp": 0,
  "position": [0, 0, 0],
  "orientation": [0, 0, 0],
  "battery_percentage": 73,
  "estimated_remaining_time_sec": 420,
  "gas_level": 0.18,
  "temperature_c": 31.4,
  "humidity_percentage": 48,
  "camera_status": "healthy",
  "microphone_status": "healthy",
  "speaker_status": "healthy",
  "communication_quality": 0.76,
  "packet_loss": 0.08,
  "joint_health": 0.97,
  "movement_status": "moving",
  "current_task": "explore_void",
  "health_status": "normal"
}
```

---

# 12. Agent Capability Model

The decision system must never choose an action an agent cannot physically perform.

## 12.1 UAV Capability Example

```json
{
  "agent_id": "uav_03",
  "capabilities": {
    "aerial_navigation": true,
    "wide_area_observation": true,
    "mapping": true,
    "thermal_detection": false,
    "depth_detection": true,
    "payload_delivery": true,
    "snake_deployment": true,
    "confined_space_entry": false,
    "communication_relay": true
  }
}
```

## 12.2 Snake Capability Example

```json
{
  "agent_id": "snake_01",
  "capabilities": {
    "confined_space_entry": true,
    "visual_recon": true,
    "gas_detection": true,
    "temperature_detection": true,
    "audio_communication": true,
    "wide_area_mapping": false,
    "aerial_navigation": false,
    "survivor_extraction": false
  }
}
```

---

# 13. Temporal World-State Encoder (TWE)

## 13.1 Purpose

The TWE provides temporal memory.

A single frame cannot reliably determine:

- whether battery is rapidly dropping
- whether gas is increasing
- whether communication is degrading
- whether a target is moving
- whether an agent has repeatedly failed an action
- whether an area has already been explored

## 13.2 Input

TWE should receive a rolling context window containing:

```text
world_state(t-k ... t)
observations(t-k ... t)
actions(t-k ... t-1)
events(t-k ... t)
mission_phase
```

## 13.3 Example

```text
t0: communication = 0.90
t1: communication = 0.84
t2: communication = 0.77
t3: communication = 0.65
t4: communication = 0.52
```

The decision system should infer:

```text
communication_degrading = true
```

rather than treating the last value as an isolated scalar.

## 13.4 Model Candidates

Baseline:

- GRU/LSTM

Research model:

- causal Temporal Transformer

The team should benchmark both.

---

# 14. Swarm Graph Network (SGN)

## 14.1 Purpose

The SGN represents the swarm as a dynamic graph.

## 14.2 Graph

```text
G = (V, E)
```

Nodes:

```text
UAV-01
UAV-02
UAV-03
Snake
```

Edges represent relevant communication or operational relationships.

Example:

```text
UAV-01 <----> UAV-02
    \           |
     \          |
      \         |
       > UAV-03 <----> Snake
```

## 14.3 Edge Features

Each edge may contain:

```text
RSSI
latency
packet_loss
bandwidth
distance
line_of_sight_estimate
link_quality
```

## 14.4 Node Features

```text
position
battery
role
health
capabilities
current_task
communication_state
mission relevance
```

## 14.5 SGN Output

The graph representation should support:

- relay selection
- task allocation
- role reassignment
- degraded-network reasoning
- swarm coordination

The SGN's attention values should not be presented as the sole explanation mechanism. Explanations should combine graph scores with explicit measurable factors.

---

# 15. Meta-Controller

The Meta-Controller determines:

- mission phase
- high-level objective
- task priority
- agent allocation requirements
- mode transitions

Example output:

```json
{
  "mission_phase": "confined_search",
  "priority": "high",
  "required_capabilities": [
    "confined_space_entry",
    "video_streaming",
    "gas_detection"
  ]
}
```

---

# 16. Task Assignment and Conflict Resolution

A dedicated task-assignment layer sits between the Meta-Controller and local agent policies.

## 16.1 Purpose

Prevent conflicts such as:

```text
Meta-controller:
deploy snake

UAV-02:
choose itself as carrier

UAV-03:
choose itself as carrier
```

## 16.2 Assignment Inputs

```text
required capabilities
agent availability
distance
battery
communication
health
payload
current task
mission priority
risk
```

## 16.3 Assignment Output

```json
{
  "task_id": "task_218",
  "task_type": "deploy_snake",
  "assigned_agent": "uav_03",
  "support_agents": ["uav_02"],
  "priority": "critical",
  "deadline": 120
}
```

---

# 17. Hierarchical Policy

The decision hierarchy is:

```text
Mission Objective
       ↓
Meta-Controller
       ↓
Task Assignment
       ↓
Agent-specific Policy
       ↓
Embodiment Adapter
       ↓
Safety Shield
       ↓
Execution
```

The same mission concept can therefore map to different actions.

Example:

```text
High-level goal:
Investigate confined survivor location
```

UAV:

```text
APPROACH_DEPLOYMENT_SITE
```

Snake:

```text
ENTER_OPENING
```

Relay UAV:

```text
ACT_AS_RELAY
```

---

# 18. Embodiment Adapters

Embodiment adapters convert abstract mission actions into platform-specific commands.

## 18.1 UAV Adapter

Input:

```text
APPROACH_TARGET
REPOSITION
ACT_AS_RELAY
```

Output:

```text
navigation target
position setpoint
velocity limits
yaw target
task mode
```

## 18.2 Snake Adapter

Input:

```text
ENTER_OPENING
RETREAT
TURN
EXPLORE
```

Output:

```text
gait selection
heading
speed
body configuration
stop condition
```

The AI layer should not produce raw servo values.

---

# 19. Safety Shield

## 19.1 Purpose

The Safety Shield is a deterministic final layer between neural policy output and physical execution.

```text
Neural Proposal
       ↓
Safety Checks
       ↓
Allowed?
   /       \
 YES       NO
  |         |
  v         v
EXECUTE   SAFE ALTERNATIVE
```

## 19.2 Safety Categories

### Battery

Examples:

```text
snake battery below minimum return margin
UAV battery below reserve
```

### Communication

```text
snake communication below safe threshold
critical control link lost
relay unavailable
```

### Gas

```text
gas > configured hazard threshold
```

### Temperature

```text
temperature > configured equipment limit
```

### Mechanical Health

```text
joint_health below configured threshold
movement fault
deployment fault
```

### Geometric/Navigation

```text
collision risk
invalid path
unsafe landing location
geofenced region
```

## 19.3 Discrete Action Shield

Example:

```text
PROPOSED:
ENTER_OPENING

RULE:
gas > critical_threshold

RESULT:
RETREAT
```

## 19.4 Continuous Action Projection

For continuous commands:

```text
position target
speed
altitude
turn rate
```

the shield should project the proposed command into the safe action set.

Conceptually:

a* = argmin over safe actions of d(a, aproposed)

The distance metric must be defined per action type, for example:

- positional deviation
- energy cost
- time cost
- risk cost
- mission deviation

## 19.5 Safety Invariant Model

Safety constraints should be encoded separately from learned weights.

Examples:

```text
IF gas > critical:
    snake action ∈ {RETREAT, STOP}

IF communication < minimum:
    snake action ∈ {HOLD, RETREAT, REQUEST_RELAY}

IF battery < return_margin:
    agent action ∈ {RETURN, RECOVER}

IF collision risk > critical:
    movement action = SAFE_STOP / REPLAN
```

---

# 20. Safe Alternative Selection

A failed AI action must not simply become a random fallback.

The fallback should be selected according to:

```text
mission safety
agent survivability
communication preservation
energy preservation
minimum mission regression
```

Priority order for dangerous conditions:

```text
1. Stop harmful motion
2. Preserve agent
3. Preserve communication
4. Recover / retreat
5. Replan mission
6. Resume exploration
```

---

# 21. Explainability

Every decision must generate a structured explanation.

Example:

```json
{
  "agent": "uav_03",
  "action": "deploy_snake",
  "confidence": 0.94,
  "factors": {
    "survivor_detected": 0.94,
    "confined_opening_detected": 0.91,
    "uav_accessibility": false,
    "snake_available": true,
    "snake_battery": 0.73,
    "communication_quality": 0.91
  },
  "decision_reason": "Confined target requires a platform capable of entering the detected opening.",
  "safety_result": "approved"
}
```

Do not use raw neural attention values as the only explanation.

---

# 22. Action Space

## 22.1 UAV Actions

```text
SCOUT_AREA
MAP_AREA
APPROACH_TARGET
OBSERVE_TARGET
HOLD_POSITION
REPOSITION
LAND
TAKEOFF
ACT_AS_RELAY
SUPPORT_SNAKE
APPROACH_DEPLOYMENT_SITE
DEPLOY_SNAKE
RECOVER_SNAKE
RETURN_TO_BASE
REQUEST_HELP
ABORT_MISSION
```

## 22.2 Snake Actions

```text
WAIT
DEPLOY
ENTER_OPENING
MOVE_FORWARD
MOVE_BACKWARD
TURN
EXPLORE
APPROACH_SURVIVOR
TRANSMIT_VIDEO
ENABLE_AUDIO
RETREAT
RETURN
STOP
REQUEST_RELAY
REQUEST_ASSISTANCE
ABORT
```

---

# 23. Decision Scenarios

## Scenario 1 — Survivor in Open Area

Observation:

```text
survivor = true
confined_opening = false
UAV access = safe
```

Expected behavior:

```text
Scout UAV → APPROACH_TARGET / OBSERVE_TARGET
Carrier UAV → HOLD
Relay UAV → MAINTAIN_NETWORK
Snake → WAIT
```

---

## Scenario 2 — Survivor in Confined Opening

Observation:

```text
survivor = possible
confined_opening = true
UAV access = unavailable
snake = available
```

Expected behavior:

```text
Carrier UAV → DEPLOY_SNAKE
Snake → ENTER_OPENING
Relay UAV → ACT_AS_RELAY
Scout UAV → OBSERVE_SURROUNDING_AREA
```

---

## Scenario 3 — Snake Communication Degrading

```text
communication:
0.90 → 0.80 → 0.68 → 0.55
```

Expected behavior:

```text
SGN detects topology degradation
        ↓
Meta-controller raises communication priority
        ↓
Relay candidate selected
        ↓
Relay UAV repositions
        ↓
Snake pauses or slows if required
```

---

## Scenario 4 — High Gas

```text
snake gas:
0.20 → 0.31 → 0.47 → critical
```

Expected behavior:

```text
Safety Shield
        ↓
block ENTER / EXPLORE continuation
        ↓
RETREAT / STOP
        ↓
Carrier UAV prepares recovery
        ↓
World Model marks region hazardous
```

---

## Scenario 5 — Low Snake Battery

```text
battery = 15%
```

Expected behavior:

```text
block new deep exploration
        ↓
RETURN
        ↓
carrier prepares recovery
```

---

## Scenario 6 — Relay UAV Failure

```text
UAV-02 = unavailable
```

Expected behavior:

```text
SGN updates graph
        ↓
find alternate relay
        ↓
reassign role
        ↓
snake exploration continues if safe
```

---

## Scenario 7 — Carrier UAV Failure

Expected behavior:

```text
snake remains in safe state
        ↓
find alternative recovery-capable UAV
        ↓
or keep snake stationary until operator intervention
```

---

## Scenario 8 — Conflicting Tasks

Two agents are selected for the same exclusive task.

Expected behavior:

```text
Task Assignment layer
        ↓
resolve using:
capability
distance
battery
communication
risk
current commitments
        ↓
single primary agent
optional support agents
```

---

# 24. Data Strategy

The training system requires two major dataset families.

## 24.1 Perception Dataset

Labels can include:

```text
person
rubble
opening
building damage
smoke
fire
water
vehicle
landing zone
hazard
```

Optional:

```text
thermal human
crack
traversability
entrance
exit
```

## 24.2 Decision Dataset

Each sample represents a state/action decision.

Example:

```json
{
  "world_state": {},
  "history": [],
  "mission": {},
  "candidate_actions": [],
  "expert_action": {
    "agent": "uav_03",
    "action": "deploy_snake"
  }
}
```

---

# 25. Dataset Split Rules

Never randomly split individual frames from the same scenario between train and test.

Use scenario-level splitting:

```text
TRAIN:
disaster layouts 001-070

VALIDATION:
disaster layouts 071-085

TEST:
disaster layouts 086-100
```

The test set must contain:

- unseen layouts
- unseen obstacle arrangements
- unseen communication failures
- unseen battery states
- unseen hazard combinations

This is necessary to evaluate generalization rather than memorization.

---

# 26. Training Strategy

## Stage A — Expert Demonstration / Supervised Baseline

Construct expert labels from:

- deterministic rules
- robotics experts
- scenario designers
- mission heuristics

Baseline models:

```text
Decision Tree
Random Forest
XGBoost / LightGBM
MLP policy network
```

Purpose:

- establish baseline performance
- validate action representation
- create initial demonstrations

---

## Stage B — Temporal and Interactive Refinement

Introduce:

- TWE
- sequential state
- previous-action history
- corrective demonstrations

Possible techniques:

- DAgger-style data aggregation
- sequence classification
- behavior cloning with temporal context

Objective:

```text
reduce compounding errors
improve temporal decisions
```

---

## Stage C — Shielded Reinforcement Learning

Introduce RL only inside simulation initially.

Loop:

```text
STATE
  ↓
POLICY
  ↓
PROPOSED ACTION
  ↓
SAFETY SHIELD
  ↓
EXECUTED ACTION
  ↓
SIMULATION
  ↓
REWARD
  ↓
POLICY UPDATE
```

The reward should penalize frequent safety intervention so the learned policy becomes naturally safer.

---

# 27. Reward Function

Future RL objective:

```text
R =
w1 * survivor_progress
+ w2 * exploration_progress
+ w3 * communication_quality
+ w4 * mission_completion
+ w5 * information_gain

- w6 * energy_usage
- w7 * collision_risk
- w8 * hazard_exposure
- w9 * unnecessary_motion
- w10 * communication_loss
- w11 * failed_deployment
- w12 * safety_intervention
```

Weights are experimental parameters, not fixed assumptions.

The first RL implementation should use a simpler reward and add complexity only after debugging.

---

# 28. Simulation Architecture

Simulation is mandatory.

Recommended conceptual stack:

```text
                 AGES-X AI
                     |
                   ROS 2
                     |
          +----------+----------+
          |                     |
       UAV Simulation       Snake Simulation
          |                     |
          +----------+----------+
                     |
               Disaster World
                     |
               Scenario Engine
```

Candidate environments can include:

- Gazebo / Gazebo Harmonic
- NVIDIA Isaac Sim
- AirSim where appropriate

Final simulator selection should be based on team hardware, ROS 2 integration, rendering needs, and compute budget.

---

# 29. Simulation Requirements

Simulation must support:

- 3 UAV agents
- 1 snake agent
- communication graph
- battery depletion
- sensor noise
- perception uncertainty
- obstacles
- rubble
- confined openings
- survivor targets
- gas hazards
- temperature hazards
- agent failure
- communication failure
- delayed telemetry
- packet loss
- mission reset

---

# 30. Domain Randomization

For robust transfer, randomize:

```text
lighting
camera noise
sensor noise
object positions
rubble layouts
opening geometry
weather
wind
communication latency
packet loss
battery state
gas distribution
temperature
initial agent positions
```

The objective is to prevent the policy from overfitting to one simulator configuration.

---

# 31. Hardware Architecture

## 31.1 UAV Layer

Each UAV should expose:

```text
flight controller
telemetry
camera
optional thermal
optional depth
companion computer
communications
payload interface
```

## 31.2 Snake Layer

Baseline reference configuration:

```text
Raspberry Pi
Pi Camera
8 × SG90 servos
PCA9685
MQ-2
MCP3008
DHT22
USB microphone
speaker
battery
3D-printed segmented body
```

The exact mechanical/electrical implementation is subject to prototype validation.

---

# 32. Snake Module Mechanical Concept

The reference snake concept uses segmented construction with alternating joint orientations to enable three-dimensional serpentine motion.

Conceptually:

```text
[Head]
  |
[Segment-H]
  |
[Segment-V]
  |
[Segment-H]
  |
[Segment-V]
  |
[Segment-H]
  |
[Tail]
```

The initial prototype may use approximately 8 servo-driven joints with a configurable number of printed body segments.

Design requirements:

- mechanically replaceable segments
- accessible electronics
- modular sensor mount
- protected camera
- strain relief
- safe cable routing
- recovery point
- deployment-compatible attachment

---

# 33. Snake Deployment Interface

The carrier UAV requires a modular payload interface.

Minimum interfaces:

```text
MECHANICAL
- payload retention
- release mechanism
- recovery interface

ELECTRICAL
- optional payload charging/power
- payload state sensing

DATA
- payload identification
- telemetry
- deployment status

CONTROL
- deploy
- abort
- recover
```

Deployment states:

```text
STOWED
ARMED
READY
DEPLOYING
DEPLOYED
ABORT
RECOVERING
RECOVERED
FAULT
```

---

# 34. Communication Architecture

The swarm network should support:

```text
UAV ↔ UAV
UAV ↔ Snake
UAV ↔ Ground Station
Snake ↔ Ground Station via relay
```

Preferred topology is dynamic.

Example:

```text
        Ground
          |
        UAV-01
        /     \
     UAV-02   UAV-03
                |
              Snake
```

If UAV-02 fails:

```text
        Ground
          |
        UAV-01
          |
        UAV-03
          |
        Snake
```

The SGN should reason over these changing relationships.

---

# 35. Communication Metrics

Track:

```text
RSSI
latency
packet loss
bandwidth
link availability
distance
estimated link reliability
```

A communication edge should have a confidence/reliability score.

---

# 36. Graceful Degradation

The system must support graceful degradation.

## Full Connectivity

```text
global coordination enabled
```

## Partial Connectivity

```text
local autonomy continues
periodic synchronization
```

## Lost Global Coordinator

The swarm elects or assigns another coordinator.

The election mechanism must consider:

```text
battery
compute availability
communication reach
agent health
mission role
```

## Snake Link Lost

The snake must transition to a locally safe behavior:

```text
HOLD
RETREAT
or
STOP
```

depending on configured state and hazard conditions.

It must not continue uncontrolled exploration.

---

# 37. Distributed / Edge Architecture

The recommended architecture is distributed.

```text
                 GLOBAL COORDINATION
                 +------------------+
                 | Meta-controller  |
                 | SGN              |
                 | World summary    |
                 +--------+---------+
                          |
        +-----------------+-----------------+
        |                 |                 |
        v                 v                 v
     UAV-01            UAV-02            UAV-03
   local state        local state       local state
   local policy       local policy      local policy
   local safety       local safety      local safety
                                             |
                                             v
                                          SNAKE
                                        local safety
```

Important:

The system should not require one UAV to remain the single point of failure for all autonomy.

A coordinator may exist, but local agents must remain capable of safe degraded operation.

---

# 38. Software Repository Structure

Recommended:

```text
ages-x/
│
├── apps/
│   ├── ground_station/
│   └── mission_manager/
│
├── perception/
│   ├── vision/
│   ├── thermal/
│   ├── depth/
│   ├── hazard/
│   └── tracking/
│
├── world_model/
│   ├── schemas/
│   ├── fusion/
│   ├── tracking/
│   └── provenance/
│
├── hsn/
│   ├── cmf/
│   ├── twe/
│   ├── sgn/
│   ├── meta_controller/
│   ├── task_assignment/
│   ├── policies/
│   ├── adapters/
│   └── safety_shield/
│
├── uav/
│   ├── interface/
│   ├── navigation/
│   ├── telemetry/
│   └── payload/
│
├── snake/
│   ├── interface/
│   ├── gait/
│   ├── navigation/
│   ├── sensors/
│   └── telemetry/
│
├── simulation/
│   ├── worlds/
│   ├── agents/
│   ├── scenarios/
│   ├── failures/
│   └── domain_randomization/
│
├── datasets/
│   ├── perception/
│   ├── decisions/
│   └── scenarios/
│
├── training/
│   ├── supervised/
│   ├── temporal/
│   ├── graph/
│   └── reinforcement_learning/
│
├── evaluation/
│   ├── perception/
│   ├── decisions/
│   ├── safety/
│   └── mission/
│
├── configs/
│   ├── simulation/
│   ├── thresholds/
│   ├── models/
│   └── missions/
│
├── schemas/
│   ├── agent_state.json
│   ├── world_state.json
│   ├── observation.json
│   └── decision.json
│
├── experiments/
│
└── docs/
```

---

# 39. Core Message Contracts

## 39.1 Telemetry

```json
{
  "timestamp": 0,
  "agent_id": "uav_03",
  "agent_type": "uav",
  "message_type": "telemetry",
  "state": {},
  "capabilities": {}
}
```

## 39.2 Observation

```json
{
  "timestamp": 0,
  "observation_id": "obs_0001",
  "agent_id": "uav_01",
  "sensor": "rgb_camera",
  "observation_type": "person",
  "value": {},
  "confidence": 0.94,
  "uncertainty": 0.05,
  "position": [0, 0, 0],
  "frame": "uav_local"
}
```

## 39.3 Mission Decision

```json
{
  "timestamp": 0,
  "decision_id": "dec_0001",
  "agent_id": "uav_03",
  "task_id": "task_001",
  "action": "deploy_snake",
  "target_id": "opening_07",
  "priority": "high",
  "confidence": 0.94,
  "reason": "confined_target",
  "required_conditions": {
    "snake_battery_min": 0.30,
    "communication_min": 0.60
  },
  "safety_result": "pending"
}
```

## 39.4 Safety Result

```json
{
  "decision_id": "dec_0001",
  "status": "approved",
  "original_action": "deploy_snake",
  "final_action": "deploy_snake",
  "violations": [],
  "rules_checked": [
    "deployment_health",
    "battery_margin",
    "communication_margin"
  ]
}
```

---

# 40. ROS 2 Interface Concept

The exact ROS 2 message definitions may evolve, but logical topics/services should include:

```text
/agents/{id}/telemetry
/agents/{id}/observations
/agents/{id}/capabilities
/world/state
/world/events
/swarm/graph
/mission/state
/mission/tasks
/decision/proposals
/decision/validated
/safety/events
```

Actions/services:

```text
assign_task
deploy_snake
recover_snake
abort_mission
pause_autonomy
resume_autonomy
reconfigure_relay
```

---

# 41. Ground Station

The operator dashboard should show:

```text
MISSION
 ├── mission phase
 ├── objective
 └── elapsed time

MAP
 ├── UAVs
 ├── snake
 ├── targets
 ├── hazards
 └── explored zones

AGENT STATUS
 ├── battery
 ├── health
 ├── communication
 ├── role
 └── current task

AI
 ├── current decision
 ├── confidence
 ├── decision factors
 └── safety result

NETWORK
 ├── communication graph
 ├── RSSI
 ├── packet loss
 └── relay selection

CONTROLS
 ├── pause
 ├── override
 ├── reassign
 ├── recover
 └── abort
```

---

# 42. Human-in-the-Loop

Human override is required.

Operator actions:

```text
APPROVE
PAUSE
OVERRIDE
REASSIGN
RECOVER
ABORT
```

The system must make it clear when:

```text
AI proposed action
Safety modified action
Human modified action
```

All interventions are logged.

---

# 43. Logging

Every mission should be replayable from logs.

Required fields:

```text
timestamp
agent_id
mission_id
position
battery
health
sensor state
communication
world state
observation IDs
decision
confidence
task
action
safety result
operator intervention
execution result
```

Log versions of:

- model
- configuration
- policy
- safety-rule set
- simulator version
- scenario ID

This is required for reproducible experiments.

---

# 44. Metrics

## 44.1 Perception

```text
precision
recall
mAP
false-positive rate
false-negative rate
latency
tracking stability
```

## 44.2 World Model

```text
state consistency
observation fusion latency
spatial alignment error
temporal alignment error
uncertainty calibration
```

## 44.3 Decision Model

```text
action accuracy
agent-selection accuracy
task-assignment accuracy
decision latency
mission completion rate
replanning success
```

## 44.4 Communication

```text
network uptime
packet loss
average latency
relay-selection success
communication recovery time
```

## 44.5 Safety

```text
unsafe proposal rate
unsafe execution rate
safety interception rate
collision count
hazard exposure
failed deployment rate
safe-recovery rate
```

## 44.6 Resource Efficiency

```text
energy per mission
distance travelled
time to survivor
snake exploration distance
communication energy cost
unnecessary movement
```

---

# 45. Success Criteria

Stage 1 is successful when the system can repeatedly demonstrate:

1. Initialize three UAV agents and the snake.
2. Establish initial swarm roles.
3. Build a unified world state.
4. Detect a survivor candidate.
5. Detect a confined opening.
6. Select the snake when UAV access is inadequate.
7. Assign a carrier UAV.
8. Assign a relay UAV.
9. Execute simulated snake deployment.
10. Maintain communication during snake exploration.
11. Detect communication degradation.
12. Reposition or reassign relay.
13. Detect a simulated gas hazard.
14. Trigger a safe snake retreat.
15. Detect low snake battery.
16. Initiate recovery.
17. Handle relay-UAV failure.
18. Handle carrier-UAV failure.
19. Record every decision and safety event.
20. Replay the mission from logs.

---

# 46. Acceptance Test: Full Demonstration

The canonical demonstration should be:

```text
START
  ↓
3 UAVs launch / initialize
  ↓
Scout UAV maps disaster area
  ↓
Possible survivor detected
  ↓
World Model identifies confined opening
  ↓
Meta-Controller changes mission phase
  ↓
Task Assignment selects carrier UAV
  ↓
SGN selects communication relay
  ↓
Carrier deploys snake
  ↓
Snake enters confined opening
  ↓
Snake streams video + sensors
  ↓
Relay UAV maintains network
  ↓
Gas concentration rises
  ↓
TWE detects worsening trend
  ↓
Decision policy proposes retreat
  ↓
Safety Shield validates retreat
  ↓
Snake retreats
  ↓
Carrier recovers snake
  ↓
Mission log generated
```

This should become the flagship simulation/competition demonstration.

---

# 47. Development Phases

# Phase 0 — Architecture Freeze

Deliver:

```text
agent schemas
world schema
action schema
mission states
safety rules
repository structure
simulation interfaces
```

Exit criteria:

- all teams agree on contracts

---

# Phase 1 — Perception + State

Build:

```text
vision baseline
telemetry simulator
observation objects
world model
```

Exit criteria:

```text
image + telemetry
      ↓
world state
```

---

# Phase 2 — Rule-Based Mission Baseline

Implement deterministic decision logic.

Example:

```python
if survivor_detected and confined_opening:
    if snake_available and snake_safe:
        action = "deploy_snake"
    else:
        action = "request_assistance"

elif survivor_detected:
    action = "approach_target"

elif communication_degrading:
    action = "reposition_relay"

elif snake_battery_low:
    action = "recover_snake"

else:
    action = "continue_scouting"
```

Purpose:

- establish expected behavior
- create test oracle
- create demonstrations
- verify interfaces

---

# Phase 3 — HSN Perception and Temporal Model

Build:

```text
CMF
TWE
world-state sequence representation
```

Benchmark against rule-based and non-temporal baselines.

---

# Phase 4 — SGN

Build:

```text
dynamic swarm graph
communication features
node embeddings
edge embeddings
relay reasoning
```

Test:

- normal network
- packet loss
- latency
- agent dropout

---

# Phase 5 — Meta-Controller + Task Assignment

Build:

```text
mission phases
role assignment
task priority
conflict resolution
dynamic reassignment
```

---

# Phase 6 — Hierarchical Policies

Build:

```text
UAV policy
Snake policy
UAV embodiment adapter
Snake embodiment adapter
```

No direct neural motor control in the first implementation.

---

# Phase 7 — Safety Shield

Implement:

```text
battery rules
gas rules
temperature rules
communication rules
collision rules
deployment rules
```

Add:

```text
discrete action filter
continuous action projection
```

---

# Phase 8 — Shielded RL

Only after the previous phases are stable.

Build:

```text
simulation reward
policy optimization
shield intervention penalty
domain randomization
failure injection
```

---

# Phase 9 — Hardware-in-the-Loop

Connect:

- real flight controller
- companion computer
- snake electronics
- telemetry
- simulation-generated commands

The neural policy remains bounded by the safety layer.

---

# Phase 10 — Controlled Real-World Testing

Progression:

```text
bench test
↓
static robot test
↓
controlled snake movement
↓
single-UAV test
↓
two-agent test
↓
three-UAV simulation + one physical agent
↓
full controlled field scenario
```

Real-world autonomous deployment must use configured safety boundaries and operator override.

---

# 48. Team Workstreams

## Team A — Perception / Computer Vision

Responsibilities:

- object detection
- survivor detection
- opening detection
- hazard detection
- tracking
- uncertainty estimation

Output:

```text
image → observation objects
```

---

## Team B — World Model / Data

Responsibilities:

- schemas
- state fusion
- provenance
- tracking
- event handling
- persistence

Output:

```text
observation stream → WORLD_STATE
```

---

## Team C — HSN / ML

Responsibilities:

- CMF
- TWE
- SGN
- Meta-Controller
- training
- inference
- experiment tracking

Output:

```text
WORLD_STATE + HISTORY → proposed decision
```

---

## Team D — Mission Planning

Responsibilities:

- task assignment
- role management
- conflict resolution
- mission state machine
- replanning

Output:

```text
decision → task plan
```

---

## Team E — UAV

Responsibilities:

- flight integration
- telemetry
- navigation
- payload interface
- communication relay
- deployment support

Output:

```text
task → safe UAV execution
```

---

## Team F — Snake Robotics

Responsibilities:

- mechanical design
- body segments
- gait control
- sensor integration
- camera
- audio
- telemetry
- deployment interface

Output:

```text
task → safe snake execution
```

---

## Team G — Simulation

Responsibilities:

- environments
- agent models
- sensor simulation
- communication simulation
- scenario generation
- failure injection
- domain randomization

Output:

```text
repeatable disaster missions
```

---

## Team H — Ground Station / Systems

Responsibilities:

- operator UI
- system monitoring
- telemetry visualization
- mission controls
- logging
- deployment

Output:

```text
operator ↔ AGES-X
```

---

# 49. Team Dependency Graph

```text
Perception
    ↓
World Model
    ↓
HSN
    ↓
Task Assignment
    ↓
Agent Policies
    ↓
UAV/Snake Adapters
    ↓
Safety Shield
    ↓
Execution
    ↓
Telemetry
    └──────────────→ World Model
```

Simulation supports every layer.

Ground Station observes and controls the whole stack.

---

# 50. Experiment Tracking

Every ML experiment must record:

```text
experiment_id
dataset_version
scenario_split
model_version
hyperparameters
random_seed
simulator_version
safety_config
training_duration
metrics
failure cases
checkpoint
```

Models should never be deployed without a version identifier.

---

# 51. Reproducibility Requirements

A result is considered reproducible only when the team can identify:

```text
code commit
dataset version
scenario
model checkpoint
configuration
random seed
simulator version
safety ruleset
```

---

# 52. Failure Modes

## FM-01 — Vision false positive

Response:

```text
require temporal confirmation
reduce confidence
avoid irreversible action
```

## FM-02 — Vision false negative

Response:

```text
multi-view observation
continued search
```

## FM-03 — Telemetry stale

Response:

```text
mark state stale
reduce decision confidence
apply safe behavior
```

## FM-04 — Communication loss

Response:

```text
SGN updates graph
reassign relay
agent enters safe local mode
```

## FM-05 — Neural inference unavailable

Response:

```text
fall back to deterministic policy
```

## FM-06 — Safety Shield failure

Response:

```text
physical/low-level failsafe remains active
```

## FM-07 — Carrier UAV unavailable

Response:

```text
find alternate compatible UAV
or hold/recover with operator support
```

## FM-08 — Snake mechanical fault

Response:

```text
stop gait
retreat if possible
request recovery
```

---

# 53. Fallback Architecture

The autonomy system must degrade in layers:

```text
Level 1
Full HSN autonomy

Level 2
HSN without global coordinator
local policies + local world state

Level 3
Temporal model unavailable
graph + deterministic planner

Level 4
ML unavailable
rule-based mission planner

Level 5
Mission AI unavailable
operator control

Level 6
Critical hardware issue
physical failsafe / emergency stop
```

The system must never treat AI availability as a prerequisite for basic physical safety.

---

# 54. Security and Integrity

The system should eventually include:

- authenticated agent identity
- signed mission commands
- model/version integrity
- secure telemetry
- command authorization
- operator authentication
- protected logs
- deployment audit trail

Security is not the primary Stage 1 ML deliverable but should be designed into interfaces.

---

# 55. Configuration

No safety thresholds should be hardcoded in model code.

Use versioned configuration:

```yaml
safety:
  snake:
    min_battery_return: 0.30
    min_communication: 0.60
    max_gas: configurable
    max_temperature: configurable

uav:
  min_battery_return: configurable
  min_communication: configurable

mission:
  max_time: configurable
```

Values must be validated against hardware and field-test evidence before operational use.

---

# 56. IP / Research Position

The current architecture should be treated as a **novelty hypothesis**, not as a completed patentability conclusion.

Potentially differentiating architectural combination:

```text
temporal world-state encoding
+
communication-topology-aware graph reasoning
+
hierarchical heterogeneous policies
+
embodiment-specific adapters
+
deterministic terminal safety projection
+
shield-aware policy optimization
```

Potential invention families for later legal analysis:

### Family A
Heterogeneous swarm decision system.

### Family B
Temporal + topology-aware mission control method.

### Family C
Deterministic safety projection for learned swarm policies.

### Family D
UAV-deployed confined-space robot integration.

### Family E
Shield-aware training and policy refinement.

Formal novelty, inventive step, and freedom-to-operate require an appropriate prior-art review and legal analysis.

---

# 57. Research Questions

The project should explicitly investigate:

1. Does temporal memory improve agent/task selection over single-frame models?
2. Does explicit communication topology improve relay and role decisions?
3. Does hierarchical policy structure improve heterogeneous control?
4. Does an embodiment adapter improve transfer between UAV and snake action spaces?
5. How much safety intervention is required before and after shield-aware training?
6. How does the policy perform under unseen disaster layouts?
7. How robust is the system to sensor uncertainty?
8. How robust is it to communication degradation?
9. What is the best coordinator/failover strategy?
10. How much performance is lost under edge compute constraints?

---

# 58. Baselines

Every major improvement must be compared against baselines.

Minimum:

```text
Baseline A:
rule-based planner

Baseline B:
single-frame ML policy

Baseline C:
ML policy + TWE

Baseline D:
ML policy + TWE + SGN

Baseline E:
full HSN without shield

Baseline F:
full HSN + shield

Baseline G:
full HSN + shield-aware training
```

This gives the project scientifically useful ablations.

---

# 59. Required Ablation Studies

At minimum:

```text
Remove TWE
Remove SGN
Remove CMF
Remove task assignment
Remove safety shield
Remove uncertainty
Remove action history
Remove communication features
```

Compare:

```text
mission completion
decision accuracy
safety
communication uptime
energy
latency
```

---

# 60. Edge Deployment

The deployment architecture should support:

```text
Cloud/offboard training
        ↓
Model export
        ↓
Quantization / optimization
        ↓
Companion computer
        ↓
Local inference
```

The decision system must be able to operate without requiring continuous cloud connectivity.

Cloud resources may be used for:

- training
- dataset management
- experiment tracking
- model analysis

Critical runtime control should not depend on cloud availability.

---

# 61. Model Optimization

Later-stage optimization may include:

- ONNX export
- TensorRT where compatible
- quantization
- pruning
- distillation
- reduced temporal context
- reduced graph size
- edge batching

Target:

```text
low latency
bounded memory
predictable runtime
```

---

# 62. Runtime State Machine

Global:

```text
BOOT
 ↓
SELF_TEST
 ↓
READY
 ↓
RECON
 ↓
SEARCH
 ↓
TARGET_FOUND
 ↓
ASSESS
 ↓
ASSIGN
 ↓
EXECUTE
 ↓
MONITOR
 ├── CONTINUE
 ├── REPLAN
 ├── RECOVER
 ├── ABORT
 └── COMPLETE
```

Snake:

```text
STOWED
 ↓
READY
 ↓
DEPLOYING
 ↓
ACTIVE
 ↓
EXPLORING
 ↓
RETREATING
 ↓
RECOVERING
 ↓
STOWED
```

---

# 63. Decision Latency Budget

The system should track latency by stage:

```text
sensor acquisition
→ perception
→ world-state fusion
→ TWE
→ SGN
→ meta-controller
→ task assignment
→ policy
→ safety shield
→ command transmission
```

The target budget should be defined experimentally for each platform and action class rather than assumed globally.

Critical safety actions should have a shorter deterministic path than normal AI reasoning.

---

# 64. Safety-Critical Path

```text
Sensors / health telemetry
        ↓
Safety monitor
        ↓
Hard constraint check
        ↓
Emergency action
```

This path must not depend on:

- LLM inference
- cloud services
- long Transformer sequences
- non-deterministic external APIs

The neural policy is not the sole safety mechanism.

---

# 65. First Three Demonstrations

The team should build these before pursuing advanced RL.

## Demo A — Open-Area Rescue

```text
UAV detects person
→ UAV approaches
→ snake remains unused
```

## Demo B — Confined Rescue

```text
UAV detects person
→ opening too narrow
→ carrier deploys snake
→ relay maintains communication
→ snake explores
```

## Demo C — Adaptive Failure Response

```text
snake explores
→ communication degrades
→ SGN selects new relay
→ gas increases
→ TWE detects trend
→ policy proposes retreat
→ safety shield approves retreat
→ snake recovered
```

Demo C should become the strongest demonstration of the HSN architecture.

---

# 66. Initial Milestone Definition

The first major milestone is not “train a neural network.”

It is:

```text
IMAGE + TELEMETRY + SENSOR DATA
              ↓
       UNIFIED WORLD STATE
              ↓
       BASELINE DECISION ENGINE
              ↓
       VALIDATED HIGH-LEVEL ACTION
              ↓
        SIMULATED EXECUTION
              ↓
            LOGGING
```

Only after this pipeline works reliably should the team replace components with learned models.

---

# 67. Minimum Viable HSN

The minimum meaningful HSN implementation is:

```text
Perception
  +
World Model
  +
TWE
  +
SGN
  +
Meta-Controller
  +
Task Assignment
  +
One UAV policy
  +
Snake policy
  +
Safety Shield
  +
Simulator
```

A system without the World Model, topology reasoning, or safety layer should be considered an intermediate prototype rather than the final HSN architecture.

---

# 68. Definition of Done

The project is “Done” for the initial full prototype when:

```text
[ ] 3 UAVs are represented as heterogeneous agents
[ ] Snake is represented as a heterogeneous ground agent
[ ] Capability models are implemented
[ ] Observation provenance is implemented
[ ] Unified WORLD_STATE is implemented
[ ] Survivor detection works in simulation
[ ] Confined-opening detection works in simulation
[ ] Communication graph is simulated
[ ] TWE uses state + action history
[ ] SGN reasons over communication topology
[ ] Meta-controller manages mission phases
[ ] Task Assignment resolves conflicts
[ ] UAV policy executes high-level actions
[ ] Snake policy executes high-level actions
[ ] Embodiment adapters work
[ ] Safety Shield validates every proposed action
[ ] Rule-based fallback works
[ ] Relay reassignment works
[ ] Snake retreat works
[ ] Snake recovery works
[ ] Battery failure scenario works
[ ] Communication failure scenario works
[ ] Hazard scenario works
[ ] Full mission is replayable from logs
[ ] Metrics are automatically generated
[ ] Human override works
```

---

# 69. Final Architecture

The intended final architecture is:

```text
                         ┌──────────────────────┐
                         │     MISSION GOAL     │
                         └──────────┬───────────┘
                                    │
                                    v
                         ┌──────────────────────┐
                         │   MISSION MANAGER    │
                         └──────────┬───────────┘
                                    │
                 ┌──────────────────┴──────────────────┐
                 │                                     │
                 v                                     v
        ┌──────────────────┐                  ┌──────────────────┐
        │ PER-AGENT        │                  │ WORLD MODEL      │
        │ PERCEPTION       │                  │                  │
        │                  │                  │ state + events   │
        │ RGB / IR / depth │                  │ provenance       │
        │ scalar sensors   │                  │ uncertainty      │
        └─────────┬────────┘                  └────────┬─────────┘
                  │                                    │
                  └────────────────┬───────────────────┘
                                   │
                 ┌─────────────────┴─────────────────┐
                 v                                   v
        ┌──────────────────┐                ┌──────────────────┐
        │ TWE              │                │ SGN              │
        │ temporal state   │                │ swarm topology   │
        │ + action history │                │ communication    │
        └─────────┬────────┘                └─────────┬────────┘
                  │                                   │
                  └────────────────┬──────────────────┘
                                   v
                         ┌──────────────────────┐
                         │   META-CONTROLLER    │
                         └──────────┬───────────┘
                                    │
                                    v
                         ┌──────────────────────┐
                         │ TASK ASSIGNMENT /    │
                         │ CONFLICT RESOLUTION  │
                         └──────────┬───────────┘
                                    │
                 ┌──────────────────┼──────────────────┐
                 │                  │                  │
                 v                  v                  v
          ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
          │ UAV POLICY  │    │ UAV POLICY  │    │ SNAKE POLICY│
          └──────┬──────┘    └──────┬──────┘    └──────┬──────┘
                 │                  │                  │
                 v                  v                  v
          ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
          │ UAV ADAPTER │    │ UAV ADAPTER │    │ SNAKE ADAPTER
          └──────┬──────┘    └──────┬──────┘    └──────┬──────┘
                 │                  │                  │
                 └──────────────────┼──────────────────┘
                                    v
                         ┌──────────────────────┐
                         │    SAFETY SHIELD     │
                         │                      │
                         │ hard constraints     │
                         │ action filtering     │
                         │ safe projection      │
                         └──────────┬───────────┘
                                    │
                                    v
                         ┌──────────────────────┐
                         │      EXECUTION       │
                         └──────────┬───────────┘
                                    │
                         ┌──────────┼───────────┐
                         │          │           │
                         v          v           v
                       UAV-01    UAV-02       UAV-03
                                                   |
                                                   v
                                                SNAKE
                                                   |
                                                   v
                                              OBSERVATION
                                                   |
                                                   └──────→ WORLD MODEL
```

---

# 70. Project North Star

The project should ultimately demonstrate this capability:

> **AGES-X observes a disaster environment through multiple heterogeneous agents, builds a temporally consistent and uncertainty-aware world model, reasons over swarm communication topology, decides which platform is best suited to each task, dynamically coordinates UAVs and a confined-space snake robot, validates proposed actions through deterministic safety constraints, and continuously replans as the environment and agent states change.**

The snake is not the intelligence.

The UAVs are not the intelligence.

The intelligence is the **shared heterogeneous decision architecture** that understands the capabilities and limitations of every available embodiment.

The core abstraction is:

```text
                OBSERVE
                   ↓
              UNDERSTAND
                   ↓
             BUILD WORLD MODEL
                   ↓
            REMEMBER OVER TIME
                   ↓
            UNDERSTAND THE SWARM
                   ↓
             ASSIGN THE TASK
                   ↓
          SELECT THE RIGHT AGENT
                   ↓
          SELECT THE RIGHT ACTION
                   ↓
             CHECK SAFETY
                   ↓
                EXECUTE
                   ↓
               OBSERVE
                   ↓
                UPDATE
                   ↓
              REPLAN
```

This is the target architecture for AGES-X.
