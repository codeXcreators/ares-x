# Invention Disclosure — HYDRA-X Heterogeneous Swarm Decision Architecture (HSN)

**STATUS: CONFIDENTIAL DRAFT. Prepared to assist a qualified patent
agent/attorney — this document is not legal advice, has not been reviewed
by one, and is not itself a patent application.**

| Field | Value |
|---|---|
| Prepared | 2026-10-09 |
| Prepared by | AI-assisted drafting (Claude, via this repository's development session) under direction of the project team |
| Inventors (to be confirmed/completed by the team) | **[FILL IN: full legal names, roles, and specific contributions of every team member who contributed inventive concepts — required before any filing]** |
| Assignee (to be confirmed) | **[FILL IN: individual(s) or entity that will own the IP — e.g. the team, a university, a company]** |
| Jurisdiction(s) of interest | **[FILL IN — e.g. India (Patents Act, 1970) given the Techfest/PUSHPAK context; others if commercialization is planned elsewhere]** |
| Disclosure status as of this document | Not publicly disclosed. Repository (`codeXcreators/ares-x`) is private on GitHub. Keep it that way until a patent professional has advised otherwise — see `IP_NEXT_STEPS.md`. |

---

## 1. Title

**A Heterogeneous Multi-Agent Swarm Decision Architecture with Temporal and
Topological World-State Reasoning, Deterministic Terminal Safety Projection,
and Trainable Graph/Recurrent Perception Fusion for Disaster-Response
Robotics**

(Working title — a patent attorney will likely refine this to match
whatever the broadest defensible claim turns out to be.)

---

## 2. Field of the Invention

Autonomous multi-robot systems; specifically, mission-level decision
architectures for heterogeneous robot teams (aerial + ground/confined-space)
operating under uncertain perception, degrading communication, and
safety-critical constraints, with application to disaster search-and-rescue.

---

## 3. Background / Problem Being Solved

Disaster response increasingly uses robot teams, but systems in the public
literature and known commercial products tend to fall into one of two
categories:

- **Single-embodiment systems**: a fleet of UAVs, or a single ground robot,
  without a unified architecture for deciding *which kind of robot* should
  handle a given sub-task when the team is heterogeneous (aerial agents that
  cannot enter confined spaces, plus a confined-space agent that cannot
  survey wide areas).
- **End-to-end learned systems**: policies trained to map perception
  directly to action, without an explicit, auditable, deterministic safety
  layer that is provably independent of the learned policy — a significant
  concern for any system that could be deployed near survivors, operators,
  or occupied structures.

See `spec_doc-2.md` (sections 1-4) for the original problem framing this
project worked from, and the "prior art" caveat in section 10 below before
relying on any novelty claim here.

---

## 4. Summary of the Invention

The system (implemented in `hydra_x/`) is a decision architecture — "HSN",
for Hybrid Swarm Neuro-control — that sits between heterogeneous robot
perception and heterogeneous robot action, and is intended to generalize
across embodiments (aerial scout/relay/carrier UAVs and a confined-space
"snake" ground robot in the current reduction to practice). It combines,
in a specific pipeline arrangement with specific interfaces between stages:

```
Perception (CMF) -> [Temporal encoder (TWE) + Topology encoder (SGN)]
    -> Mission-phase classifier (Meta-Controller)
    -> Deterministic capability-matched task assignment
    -> Per-embodiment-type learned policy
    -> Deterministic embodiment adapter
    -> Deterministic terminal safety shield
    -> Execution
```

The claimed novelty is not any single component in isolation (recurrent
networks, graph attention, rule-based safety layers, and behavior cloning
are each independently well known) but the **specific combination,
interface contract, and training procedure** described below, several
elements of which were arrived at only after discovering and fixing real
bugs during this project's own development (documented in
`hydra_x/README.md`'s "Bugs found and fixed" section) — which is itself
useful evidence that the combination was non-trivial to get right.

---

## 5. Detailed Description of the Distinct Inventive Elements

For each element: what it is, where the code is, why it's not just "the
textbook version" of the underlying technique, and what would need a formal
prior-art search before a claim is drafted around it.

### 5.1 Decoupled temporal/topological encoders feeding a trainable
    heterogeneous-policy stack with a single split gradient

**Where:** `hydra_x/hsn/pipeline.py`, `hydra_x/hsn/twe.py`, `hydra_x/hsn/sgn.py`,
`hydra_x/training/behavior_cloning.py::train_full_hsn`.

**What it is:** A temporal encoder (GRU) and a topological/graph encoder
(single-layer graph attention over the live communication graph) each
consume the *same* raw per-agent feature vector independently (not each
other's outputs), while a separate perception-fusion projection (CMF) also
consumes it and is trained per-embodiment-type (one projection for UAVs,
one for the confined-space agent). All three outputs are concatenated into
one input vector for a per-embodiment-type action-classification policy,
and **a single classification loss's gradient is split by concatenation
offset** and backpropagated independently into the temporal encoder (via
full backpropagation-through-time over a fixed sliding window), the
topological encoder (via a full hand-derived backward pass through the
graph-attention layer), and the perception-fusion projection — all three
trained jointly from one loss, with no component treated as a frozen
feature extractor.

**Why this isn't just "a multi-input neural net":** the specific
decoupling — temporal and topological reasoning both read the *same* raw
observation stream rather than reading a perception embedding — removes a
training circular dependency (the perception embedding's own gradient would
otherwise need to flow back out through the recurrent/graph layers) while
still letting all three be trained from a single downstream loss via
gradient splitting at a known input-vector offset. This is an architectural
and training-procedure choice, not an application of a known algorithm; a
novelty search should specifically look for prior art on *gradient-splitting
across independently-structured encoders trained from one downstream loss*
in a multi-agent/robotics context, not just "does graph attention + GRU
exist" (it does, separately).

**Reduction to practice evidence:** both the GRU backward-through-time and
the graph-attention backward pass are hand-derived (not from an autodiff
framework) and independently verified against finite-difference gradient
checks to ~1e-9/1e-10 relative error (`hydra_x/tests/test_cnn_gradients.py`
covers the CNN case with the same discipline; the GRU/GAT checks were run
during development — see git history / session logs for the verification
scripts). A real bug was caught this way: an inference-time implementation
mismatch between training's fixed-window BPTT and an earlier
continuously-stateful inference path, which silently passed all unit tests
and only showed up as degraded held-out mission performance (see
`hydra_x/README.md`, bug #2). Catching this and documenting the fix is
itself evidence of actual (not merely conceptual) reduction to practice.

### 5.2 Capability-gated, conflict-resolving task assignment as a
    deterministic layer independent of the learned policy

**Where:** `hydra_x/hsn/task_assignment.py`.

**What it is:** A task-assignment layer that sits between the mission-phase
classifier and the per-embodiment policies, using a hard capability gate
(an agent lacking a required capability scores effectively negative
infinity, never selectable) combined with a soft score (distance, battery,
communication quality, existing-commitment penalty), with exclusive-task
commitment tracking so two heterogeneous agents cannot both be assigned the
same exclusive task (e.g., two UAVs both deciding to be the one that
deploys the confined-space robot).

**Why potentially non-obvious:** deliberately keeping this layer
*non-learned* and placed as a hard architectural boundary between a learned
mission classifier and learned per-agent policies — so that capability
mismatches are categorically prevented rather than merely discouraged by
training signal — is a specific design choice defensible as improving
safety/auditability over an end-to-end learned task-assignment policy.

### 5.3 Deterministic terminal safety shield with explicit, versioned,
    non-model safety invariants, downstream of a learned policy, upstream
    of execution

**Where:** `hydra_x/hsn/safety_shield.py`, `hydra_x/config.py`,
`hydra_x/configs/thresholds.yaml`.

**What it is:** A rule-based layer that is the *only* component permitted to
change a proposed action before execution, driven by versioned
configuration (never hardcoded thresholds), applied identically regardless
of whether the proposed action came from the rule-based planner or the
learned HSN pipeline (both produce the same `Decision` object type — see
`hydra_x/decision.py`).

**Why potentially non-obvious:** the specific property that the shield is
*decision-source-agnostic* (same validation code path for a hand-written
rule-based fallback and for a learned policy's output) is what gives the
"shield-aware" claim family (per the original spec's section 56 framing)
its teeth — it is a structural guarantee, not a training-time penalty, that
the safety layer's behavior doesn't depend on which upstream component
produced the proposal.

### 5.4 Heat-signature false-positive screening with an explicit negative
    class and no-target-creation guarantee

**Where:** `hydra_x/perception/` (CNN, candidate extraction, detector),
`hydra_x/world_model/fusion.py` (the explicit `animal`/`hot_object` rejection
branch), `hydra_x/sim/simulator.py` (thermal detection wiring).

**What it is:** A classical-candidate-extraction-plus-trained-classifier
pipeline for thermal/heat-signature detection with an explicit architectural
guarantee (not merely a training objective) that only a `human`-classified
detection can ever create a trackable target/survivor record; `animal` and
`hot_object` classifications are logged (for auditability) but are
structurally prevented from entering the target-tracking data structure at
all.

**Why potentially non-obvious:** most thermal detection work targets
accuracy/recall on the positive (human) class; the specific contribution
here is an architectural non-bypassable separation between "detected
something hot" and "this is eligible to become a mission target," which is
a safety/false-alarm-reduction design pattern as much as a perception
result. The classifier itself (hand-rolled CNN, trained on real thermal
imagery from public datasets plus synthetic data for the one class with no
available real source) is reduction-to-practice evidence, not itself the
novel claim — see section 10 on prior art for why a generic "CNN classifies
thermal images" claim would not survive scrutiny.

### 5.5 Mission-phase-conditioned, capability-and-phase-joint task typing as
    policy conditioning input

**Where:** `hydra_x/hsn/meta_controller.py`, `hydra_x/hsn/pipeline.py`
(`PHASE_TASK_MAP`), `hydra_x/hsn/policies.py` (`task_onehot`).

**What it is:** The per-agent policy's input is conditioned not just on
perception/temporal/topological embeddings but on a one-hot encoding of the
*task type* that the deterministic task-assignment layer (5.2) has assigned
that specific agent, which is itself derived from a *learned* mission-phase
classification (5.1's Meta-Controller) combined with a *deterministic*
phase-to-required-capability lookup table. This closes the loop: a learned
global assessment (what phase is the mission in) deterministically
constrains what an individual learned policy is even told its job is.

---

## 6. Experimental / Reduction-to-Practice Evidence

(Full numbers and methodology in `hydra_x/README.md` — summarized here for
disclosure purposes; an attorney will want the underlying test runs
reproducible, which they are via `hydra_x/training/train.py` and
`hydra_x/perception/train.py`.)

- End-to-end mission completion (targets_resolved_frac): 100% across all
  evaluated held-out test scenarios in both reported training runs.
- Safety-shield intervention rate: dropped from ~50% to ~1% after fixing a
  real communication-model calibration bug — evidence that the layered
  architecture (5.3) surfaces and absorbs upstream errors rather than
  failing silently.
- Thermal human-vs-animal-vs-false-positive classifier: 94.6% accuracy on a
  held-out split of **real** thermal photographs (not synthetic) from two
  public datasets, 79.2% human recall, with only 1/24 real humans
  misclassified as an animal.
- All hand-derived backward passes (GRU BPTT, graph-attention backward, CNN
  conv/pool backward) independently verified against finite-difference
  gradient checks.
- 27 automated regression tests, covering world-model fusion, the
  rule-based planner, the simulator, the safety shield, the full HSN
  pipeline, gradient correctness, and the thermal detector's real-data
  screening behavior.
- **Ablation studies have now been run** (remove TWE/SGN/CMF/task
  -assignment/safety-shield one at a time; full results and methodology in
  `hydra_x/docs/ablation_results.md`) — **and the result is genuinely mixed,
  which should be disclosed to counsel as-is rather than summarized as a
  clean win.** Windowed per-tick imitation accuracy barely differs across
  variants (0.956-0.976). Live-mission action agreement with the oracle
  *improves* when TWE or task-assignment conditioning is removed (0.93 vs.
  0.54 for the full pipeline) — the opposite of what a simple
  "more-architecture-is-better" non-obviousness argument would want.
  `targets_resolved_frac` (mission completion) stayed at a perfect 1.0 in
  every variant, meaning it doesn't discriminate between variants at the
  tested scenario difficulty. The most likely explanation is compounding
  distribution shift (a textbook behavior-cloning limitation, not a defect
  specific to this architecture) given only Stage-A training was run — see
  `ablation_results.md` for the full reasoning and recommended follow-up
  (Stage B DAgger-style training, harder scenarios, more data). **An
  attorney should not rely on "ablations prove non-obviousness" as currently
  written** — the honest claim this evidence supports is narrower: the
  evaluation methodology itself (multiple independent metrics, not stopping
  at a ceiling'd completion-rate number) surfaced a real, specific,
  quantified limitation that a cruder evaluation would have missed, which is
  evidence of rigor but not yet evidence of the architecture's superiority.

---

## 7. Illustrative (Non-Binding) Draft Claim Language

**These are drafting aids for an attorney, not claims ready for filing.**
Claim scope, dependent-claim structure, and legal sufficiency require a
qualified patent professional.

1. *A method for coordinating a plurality of heterogeneous autonomous
   agents, comprising: maintaining a shared world-state representation
   populated from provenance-tagged observations from each of said agents;
   encoding said world-state, independently, through a temporal encoder and
   a topology encoder, each operating on a common raw per-agent feature
   representation; classifying a mission phase from said world-state;
   assigning tasks to agents via a deterministic process gated by
   per-agent declared capabilities and said mission phase; selecting, for
   each agent, an action via a learned policy conditioned on said temporal
   encoding, said topology encoding, a per-agent perception-fusion
   encoding, and said assigned task; and validating said selected action
   against a deterministic, configuration-driven safety ruleset prior to
   execution, said validating being performed identically regardless of
   whether said action originated from said learned policy or a
   deterministic fallback.*
2. *The method of claim 1, wherein gradients from a single downstream
   classification loss are propagated separately into said temporal
   encoder via backpropagation-through-time over a fixed-length window, into
   said topology encoder via a backward pass through a graph-attention
   operation, and into said perception-fusion encoding, without said
   temporal or topology encoders receiving said perception-fusion
   encoding as input.*
3. *The method of claim 1, wherein said heterogeneous agents include at
   least one aerial agent and at least one confined-space ground agent, and
   wherein said deterministic task assignment prevents more than one agent
   from being assigned an exclusive deployment task for said confined-space
   agent.*
4. *A method for heat-signature-based detection in an autonomous robotic
   system, comprising: extracting candidate hot regions from a thermal
   image via a non-learned threshold-and-connected-component process;
   classifying each candidate region, via a trained classifier, into at
   least a human class and a non-human class; and structurally preventing
   any classification other than said human class from creating a
   trackable mission target, while still recording said non-human
   classifications for audit purposes.*

---

## 8. Prior Art — Explicit Disclaimer

**No formal prior-art or freedom-to-operate search has been performed for
this document.** The drafting above reflects awareness of generally known
adjacent fields (swarm robotics, multi-agent reinforcement learning,
shielded/safe RL, graph neural networks for multi-robot communication,
thermal human detection) but is not a substitute for one. Known adjacent
areas a professional search should specifically cover:

- Safe/shielded reinforcement learning literature (the general concept of a
  deterministic safety layer wrapping a learned policy is well established;
  the claim here must rest on the *specific* decision-source-agnostic,
  capability-gated combination, not the general concept).
- Graph neural networks for multi-robot/swarm communication topology
  (well-studied; novelty must rest on the specific decoupled-training
  arrangement in section 5.1, not "using a GNN for robot comms").
- Heterogeneous multi-robot task allocation (a large existing literature;
  novelty must rest on the specific capability-gate-plus-phase-conditioning
  combination).
- Thermal/IR human detection for search-and-rescue (an active commercial
  and research area; novelty here, if any, is narrow — the architectural
  target-creation guarantee in 5.4, not the detection task itself).

Treat every "potentially non-obvious" phrase above as exactly that —
potential, unverified, and the reason a real search is the very next step.

---

## 9. Commercial / Application Context

Originally developed for a disaster-response swarm competition context
(per `spec_doc-2.md`, referencing a Techfest/PUSHPAK-style challenge).
Potential application areas beyond the original competition context:
search-and-rescue services, infrastructure inspection with heterogeneous
aerial/confined-space robots, industrial confined-space entry supported by
aerial survey — **[team to expand based on actual commercialization
intent, which changes what claim scope is worth pursuing]**.

---

## 10. Inventorship and Record-Keeping — Action Items for the Team

Patent law cares about *who actually conceived* each inventive element and
*when*, not who wrote the code. Before relying on this document:

1. Have every team member who contributed a design decision (not just code)
   review section 5 and annotate which elements they personally conceived,
   and approximately when.
2. Keep dated, signed (even informally, e.g. a committed-and-tagged git
   history in the private repo) records from here forward — this document
   itself should be committed with a clear date as one data point, but
   contemporaneous design notes/chat logs/whiteboard photos from *before*
   this document are better evidence of conception dates if they exist.
3. Do not add any collaborator to the private GitHub repo, or discuss this
   work in any public or semi-public forum (including with mentors/judges
   outside a confidentiality understanding), without treating it as a
   disclosure-risk decision — see `IP_NEXT_STEPS.md`.
