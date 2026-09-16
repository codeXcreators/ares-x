# ARES-X: A Communication-Aware Autonomous UAV Swarm for Disaster Response

**Stage 1 Technical Proposal — UAV-X: Resilient BVLOS Swarm Challenge**
**PUSHPAK Grand Challenge 2026, Techfest IIT Bombay**

---

## 1. Problem and Approach

The challenge requires a UAV swarm to survey disaster points of interest
(PoIs) while maintaining a resilient multi-hop communication link back to
a Ground Control Station (GCS) through terrain with disrupted terrestrial
infrastructure, autonomously reassigning relay roles and recovering from
UAV or link failures.

ARES-X's core thesis: **flight, communication, energy, and mission
planning are one coupled optimization problem, not four separate ones.**
A UAV that reaches a PoI fastest but strands the swarm without a GCS path
has not made a good decision. Every module in this system reads and writes
one shared `SwarmState` so that task allocation, relay placement, fault
recovery, and safety enforcement all see the same picture of the world on
every tick.

## 2. System Architecture

Two-level autonomy, per the challenge's implicit requirement that this be
genuinely distributed rather than one monolithic controller:

- **Level 1 — Swarm Intelligence** (`ares/allocator.py`, `relay.py`,
  `recovery.py`, `resilience.py`): global task assignment, relay topology,
  and recovery strategy.
- **Level 2 — UAV Autonomy** (`ares/safety.py`, `energy.py`, per-node
  kinematics): local waypoint following, battery enforcement, geofence
  enforcement — deterministic and safety-first, capable of overriding
  Level 1 decisions.

```
Scenario YAML -> SwarmState init -> [event injection -> movement -> energy
-> safety -> comm graph rebuild -> fault detection -> recovery tracking ->
task allocation -> relay allocation -> metrics] per tick -> metrics export
```

Three interchangeable execution backends run the *identical* autonomy
code (`ares/`):

1. **Offline kinematic simulator** (`ares/sim.py`) — single-process,
   deterministic, the source of truth for all results in this document.
2. **ROS 2 distributed nodes** (`ros2_ws/`) — the same allocator/relay/
   recovery/safety code running inside a `swarm_manager` node, talking to
   independent `uav_agent` nodes over real topics with custom `ares_msgs`
   interfaces (built and verified with `colcon`/`rosidl`).
3. **PX4 SITL / Gazebo** (`px4_workspace/`) — physics-grounded telemetry,
   integration in progress; see §7.

## 3. Communication Model

The UAV network is modeled as a dynamic graph `G(t) = (V, E(t))` with GCS
as a virtual node. Each edge carries a distance-derived PDR and latency
(`ares/network.py`); a scenario can additionally inject packet-loss
overrides on specific links to simulate localized outages. Connectivity is
computed via BFS from GCS each tick, and a weighted **connectivity health**
score (`0.6*coverage + 0.4*avg_PDR`, both configurable in
`config/network.yaml`) classifies the swarm into HEALTHY / DEGRADED /
CRITICAL / RECOVERING / DISCONNECTED states, each intended to trigger
different downstream behavior (§13 of PROJECT_CONTEXT.md).

## 4. Role Assignment and Relay Placement

Roles (`IDLE`, `SURVEYOR`, `RELAY`, `BACKUP_RELAY`, `RETURN_TO_BASE`, ...)
are computed from current state every tick, never hard-coded. Task
allocation (`GreedyPriorityAllocator`) assigns the highest-priority
unvisited PoI to the nearest UAV that can afford the round trip under the
battery-reserve constraint (`EstimatedEnergyAfter(a) >= SafetyReserve`).

Relay placement is ARES-X's primary technical contribution: the
**Resilience Potential Map** (`ares/resilience.py`, PROJECT_CONTEXT.md
§21). Rather than sending a backup UAV to the literal geometric midpoint
of a broken link, a 5x5 grid around that midpoint is scored on:

```
ResiliencePotential(p) = w_c*connectivity_gain(p) + w_r*redundancy_gain(p)
  + w_v*coverage_gain(p) + w_p*progress_gain(p) - w_e*energy_cost(p)
  - w_k*collision_risk(p) - w_l*latency_penalty(p)
```

and the relay is sent to the highest-scoring point. When a gap spans more
than one comm-range hop, the allocator chains multiple relays, each hop's
waypoint recomputed relative to where the chain actually is (not a fixed
original offset), with a hard clamp keeping every consecutive pair within
comm range. A second mechanism, **proactive pre-positioning**, stages a
backup relay near any active relay whose battery has dropped below a
configurable multiple of the safety reserve, before it fails rather than
after.

## 5. Fault Detection and Recovery

`FaultDetector` marks any UAV reporting `health=FAILED` as `Role.FAILED`
and immediately releases its task back to the pool. `RecoveryPlanner`
tracks how long the network stays at CRITICAL/DISCONNECTED and logs
`RECOVERY_STARTED`/`RECOVERY_COMPLETED`, producing a measured
`mean_reconfiguration_time_s` — never asserted or hand-entered.

## 6. Experimental Validation

`scripts/run_batch_experiment.py` compares four policies (PROJECT_CONTEXT.md
§31) across four scenarios (`baseline`, `failure` — two near-simultaneous
relay failures, `outage` — overlapping degraded links, `emergency` — three
cascading priority-1.0 PoIs) and multiple seeds:

| policy | task allocation | relay allocation |
|---|---|---|
| Baseline A | static, one-shot | static, fixed geometric positions |
| Baseline B | dynamic | static |
| Baseline C | dynamic | dynamic, resilience map disabled |
| **Proposed** | dynamic | dynamic, full resilience map + proactive staging |

**Headline result:** static relay allocation (A, B) *never completes a
single recovery* after the injected relay failure across all four
scenarios — the network stays degraded for the remainder of the run.
Dynamic relay allocation (C, Proposed) is what makes recovery possible at
all. This is the central, unambiguous finding: **communication-aware,
adaptive relay placement is necessary, not merely helpful.**

The resilience-map's specific contribution went through an honest
correction during development. An initial pass across all four hand-built
scenarios found it winning inconsistently against plain graph-based
repair, which led to discovering and fixing four real defects — a
connectivity-scoring bug that rewarded relays for parking near idle
standby UAVs, a missing gradient that collapsed multi-hop chains back
toward their anchor, and two relay-coordination bugs (target collisions
and cascading rescue-relay dispatch) that randomized-geometry stress
testing surfaced as 500+ collisions in a single run. That same stress
testing also found relay allocation had no upper bound on how many UAVs
it would commit to relay duty, occasionally starving task allocation of a
free UAV for a late-arriving PoI — fixed with a configurable commitment
cap (`config/planner.yaml::max_relay_fraction`). Full account of all five
fixes in `docs/experiments.md`'s "Bugs found and fixed" and "The
relay-commitment cap."

After those fixes, the proposed policy clearly wins on all four hand-built
scenarios (mission completion, PDR, connectivity, recovery time, zero
collisions) and matches the static baselines' 100% mission completion on
a 30-seed randomized sweep, closing a gap that existed before the cap.
But a hand-built scenario set is small and hand-picked, so we built a
second check: `ares/scenario_generator.py` produces genuinely randomized
topologies per seed, and `scripts/statistical_analysis.py` runs a paired
bootstrap CI and permutation test rather than trusting a raw mean across a
few seeds.

**The resilience-potential-map trades connectivity availability for
packet delivery ratio — a real, measured tradeoff, not a free win.**
Across 40 randomized seeds (re-measured after a relay-chain-extension bug
fix described in `docs/connectivity_analysis.md`, which changed this
finding from "connectivity is an open question" to "connectivity is a
measured regression"): packet delivery ratio improves significantly
(+3.5 points, p=0.004), but connectivity availability is significantly
*worse* (-10.1 points, p=0.026), as is the internal overall score
(p=0.024). Mechanistically, this traces to the same effect
`docs/connectivity_analysis.md` measures directly: resilience-map-guided
chain placement optimizes per-hop link quality over raw progress toward
the target, producing better individual links but slower, less complete
chains when a gap keeps growing. This is reported as the project's actual
headline finding, stated as a tradeoff a team must deliberately choose,
not smoothed into either "the resilience map wins" or "the resilience map
loses" - it does neither uniformly. Full numbers: `docs/experiments.md`.

## 7. Simulation Stack and What Remains

Per the challenge's own guidance not to block on a "perfect" simulator
integration, Stage 1 validation runs on a lightweight internal kinematic
+ distance-based communication model. This is deliberately not final:

- **ROS 2 (done):** `ares_msgs` custom interfaces build via `colcon`;
  `ares_swarm_manager` and `ares_uav_agent` nodes run the same autonomy
  code over real topics; full 9-node graph launches and topic/type wiring
  is verified (`ros2 node info`).
- **PX4 SITL / Gazebo (working end-to-end, one vehicle):** a real PX4 SITL
  `x500` quadrotor, physics-simulated in Gazebo Sim 8.15, driven by
  `ares_swarm_manager`'s actual task allocator (not a manual test command)
  through `ares_uav_agent/px4_bridge_node.py` — the allocator assigned a
  real PoI as the target, the vehicle flew there through real physics, and
  the manager's own arrival-detection logic correctly observed real
  telemetry crossing the arrival radius and marked the task complete. Same
  `ares_msgs` interface the fake-kinematics agent uses, so no other module
  needed to change. **Multi-vehicle status:** 3 real PX4 vehicles spawn
  and report correct telemetry simultaneously in one Gazebo world; the
  ROS2 *control* path only reliably reaches instance 0 so far — a specific
  uXRCE-DDS client bug for prefixed multi-instance namespaces, not yet
  root-caused. See `docs/simulation.md`.

## 7a. Formal Connectivity-Guarantee Analysis

A second research contribution alongside the statistically-validated PDR
result: a provable, algorithm-independent lower bound on relay count.
Given a disconnected UAV at distance D from the nearest connected point
and communication range R, **no relay-placement algorithm — this one, a
hypothetical GNN policy, or a human operator — can bridge the gap with
fewer than `k_min = ceil(D/(s·R)) - 1` relays**, proved directly from the
triangle inequality (`ares/connectivity_bounds.py`). This was empirically
validated by instrumenting the real simulator across 5 fixed scenarios
(including one built specifically to force `k_min ≥ 2` in a live run,
which surfaced and fixed a real bug — a relay chain was sized once at
first detection and never re-extended as the gap UAV kept flying further
away) and 30 randomized seeds: **zero bound violations across 196 real
gap-repair events**, with the deployed algorithm averaging 80.2% chain
efficiency against the theoretical optimum — lower than an earlier,
easier-only measurement (98.2%), and reported as such: the drop is a
real, quantified cost of reactive incremental chain extension, not a
flaw in the theorem. Full derivation, proof, and validation results:
`docs/connectivity_analysis.md`.

## 7b. Learned Link-Quality Predictor — an Honest Negative Result

PROJECT_CONTEXT.md §34 Option B names this directly: predict near-future
link quality from position, velocity, and history. Built and evaluated
properly (ridge-regularized polynomial regression, trained on 343,907
real simulator-generated examples, tested on 10 fully held-out episodes)
against the correct bar — a naive "distance won't change" baseline — **it
lost, by 14.2%, consistently across four orders of magnitude of
regularization strength.** Root cause: UAVs move in straight lines
between task reassignments but change direction abruptly and often,
and a rate-based extrapolation systematically overshoots at exactly those
moments. It is not wired into the relay allocator, because doing so would
make its decisions worse, not better — exactly the failure mode
PROJECT_CONTEXT.md §34's "expose AI as an optional layer so failure never
prevents a safe mission" anticipates. Full writeup, including a real bug
found and fixed along the way (a standardization step that silently
deleted the model's intercept), in `docs/link_predictor_analysis.md`.

## 8. Why This Design Is Defensible

- **Deterministic first** (§20/§34): every algorithm shipped is
  rule-based and interpretable; no result depends on RL training
  converging.
- **Safety cannot be overridden**: `SafetySupervisor` runs after every
  planning step and force-corrects geofence/separation/battery violations
  regardless of what the allocator/relay logic wants.
- **Nothing is scripted**: all four scenarios are YAML; failures, link
  degradation, and priority escalation are injected by a generic event
  processor, and every metric in this document is measured from an actual
  run, not hand-entered (`scripts/evaluate_run.py` gates this
  mechanically against a Definition-of-Done checklist).
- **Configurable by design**: every weight and threshold named in
  PROJECT_CONTEXT.md §5/§8/§13/§19/§21 lives in `config/*.yaml`, not a
  hardcoded constant.

## 9. Stage 2 Priorities

1. **Root-cause the multi-instance uXRCE-DDS command bug** — PX4's client
   stalls creating pub/sub entities for prefixed namespaces after the
   participant is created; direct MAVLink control and telemetry both work
   for every instance, isolating this to the DDS command path specifically.
2. **A multi-UAV live mission with real relay decisions**, once the above
   is fixed — the single-vehicle live mission (task allocator → real
   flight → arrival detection) is done; relay allocation controlling real
   flight has not been exercised since it needs 2+ real vehicles.
2a. ~~Exercise the connectivity-bound theorem against a wider-gap
    scenario~~ — **done**: `config/scenarios/wide_gap_multihop.yaml`
    forces `k_min ≥ 2` in a live run and found a real bug (relay chains
    weren't re-extended as a gap UAV kept moving further away). Remaining
    follow-up: the randomized-geometry generator has never organically
    produced a `k_min ≥ 2` gap across 30 seeds - only this one hand-built
    scenario exercises it live.
3. **Understand why the resilience map's connectivity benefit doesn't
   clear statistical significance** — investigate whether more seeds firm
   up the trend, or whether it's a genuinely marginal effect the current
   design can't reliably produce.
4. Re-tune resilience-map weights against the randomized scenario
   distribution (with the statistical test as the acceptance gate, not
   the raw mean) rather than the single `baseline` geometry they were
   originally picked against.
5. Sweep `max_relay_fraction` to find where the mission-completion /
   connectivity-availability tradeoff actually sits, rather than the
   single hand-picked default of 0.6.
6. A learned link-quality predictor or formal connectivity-guarantee
   analysis, if the team wants a research contribution beyond engineering
   rigor — neither has been started.
