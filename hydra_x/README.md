# HYDRA-X (ML/software stack)

Implementation of the heterogeneous UAV + snake swarm autonomy architecture
described in `spec_doc-2.md` (that source document calls the overall project
"AGES-X"; this implementation has its own name, HYDRA-X, chosen to avoid
confusion with both "AGES-X" and this repo's unrelated "ARES-X" project).
The underlying decision architecture itself is still referred to as "HSN"
(Hybrid Swarm Neuro-control), per the spec. Scoped to **pure software and
ML** — no hardware, ROS2, or embedded integration (see `spec_doc-2.md`
sections 31+ for that layer; it's intentionally not part of this package).

This is a separate project from `ares/` (the BVLOS relay/task-allocation
swarm in the rest of this repo) living in its own `hydra_x/` package, per the
decision to keep it inside this repo as a subproject rather than a new repo.

## What's implemented

Following the spec's own prescribed order (section 47, Phase 0-2 first, then
the learned HSN layers):

- **Schemas** (`schemas/`): JSON Schema for agent state, observations, world
  state, and decisions (spec sections 10-11, 38-39).
- **World Model** (`world_model/`): canonical dataclasses + an observation
  fusion module that turns provenance-carrying `Observation` objects into
  tracked `Target`/`Hazard` entities (spec sections 8-9).
- **Simulator** (`sim/`): lightweight point-mass UAV/snake kinematics,
  battery drain, log-distance comm-quality model, procedural disaster
  scenario generation with domain randomization and scenario-level
  train/val/test splitting (spec sections 24-30).
- **Rule-based planner** (`rule_based/`): the Phase-2 deterministic mission
  baseline (spec section 47) — also the FM-05 fallback and the Stage-A
  expert-demonstration oracle for behavior cloning.
- **HSN pipeline** (`hsn/`): CMF -> (TWE, SGN) -> Meta-Controller -> Task
  Assignment -> {UAV,Snake} Policies -> Embodiment Adapters -> Safety Shield,
  matching the final architecture in spec section 69. See each module's
  docstring for what's learned vs. deterministic and why.
- **Training** (`training/`): Stage-A behavior cloning (spec section 26) —
  rolls the rule-based oracle out across randomized scenarios and trains
  *every* learned module end-to-end: the Meta-Controller, both CMF+Policy
  pairs, the TWE's GRU (via full hand-derived backprop-through-time), and the
  SGN's graph-attention layer (via a full hand-derived backward pass) — numpy
  MLP/GRU/GAT + Adam, same no-torch convention as `ares/control/mlp.py`. Both
  the GRU BPTT and the GAT backward pass are verified against finite-difference
  gradient checks (max relative error ~1e-9/1e-10; see git history for the
  check scripts) — "loss goes down" alone doesn't prove a hand-derived
  backward pass is correct, so this was checked explicitly rather than assumed.
- **Evaluation** (`evaluation/`): decision-agreement, safety-intervention,
  and mission-progress metrics on held-out (test-split) scenarios (spec
  section 44).
- **Config** (`config.py`, `configs/thresholds.yaml`): all safety/mission
  thresholds are versioned YAML, never hardcoded in model code (spec
  section 55).
- **Perception** (`perception/`): a real, trained, gradient-verified CNN
  (hand-rolled Conv2D/MaxPool2D/Dense, numpy + Adam) that classifies thermal
  "heat signature" patches as human / animal / hot_object (the main
  real-world false-positive source: fires, engines, sun-heated debris) /
  background, fed by classical threshold + connected-components candidate
  extraction. Wired into the simulator as a genuine additional sensor
  modality (`sim/simulator.py`'s `_generate_perception_observations`) whose
  detections flow through `world_model/fusion.py` like any other observation
  — animal/hot_object detections are explicitly screened out before they can
  ever become a Target, so the system doesn't send a snake after wildlife or
  a campfire. **Trained entirely on procedurally generated synthetic thermal
  imagery, not real sensor data** — see the package docstring and the
  "Perception: real scope" section below before treating this as anything
  more than a working proof of architecture.

## What's deliberately simplified (and why)

- **CMF has no real perception models.** There's no camera/thermal/depth
  hardware or labeled perception dataset in scope, so CMF fuses structured
  telemetry + already-tracked targets/hazards rather than raw pixels. The
  projection into embedding space is still learned (MLP), just not from
  images.
- **TWE and SGN both take raw per-agent features directly, not CMF's output.**
  This isn't a training shortcut (both are fully trained, see above) — it's
  what makes CMF, TWE, and SGN independently trainable without a circular
  dependency (CMF's own gradient doesn't need to flow back out through either
  of them). See `hsn/pipeline.py`'s constructor docstring.
- **TWE recomputes its GRU forward pass over a fixed-length sliding window
  every tick (not an unbounded stateful recurrence).** This one was a real bug
  caught during development: an earlier version ran the GRU statefully from
  mission start, which silently diverged from how training's BPTT actually
  conditioned the network (a fixed `window`-length history, re-started from
  h0=0 every sample). The mismatch didn't show up as a crash or a training
  metric — it only showed up as unexpectedly poor held-out *mission*
  performance despite good windowed-batch validation accuracy. Fixed in
  `hsn/twe.py`; see its docstring.
- **Task Assignment and the Safety Shield are deterministic by design**, not
  learned — the spec explicitly frames these as auditable/safety-critical
  layers that should stay independent of the learned policy (principle P3).
- **Only the discrete action shield is implemented** (spec 19.3); continuous
  command projection (19.4) doesn't apply here since there's no continuous
  low-level control surface in scope.

## Running it

```bash
# tests -- 26 tests, including finite-difference gradient checks for the
# GRU/GAT/CNN backward passes (those are the repeatable regression form;
# the original one-off numeric scripts used during development aren't kept)
python -m pytest hydra_x/tests -q

# train the thermal perception CNN on real thermal photos + synthetic
# hot_object (data already included at hydra_x/perception/data/; saves
# hydra_x/weights/thermal_cnn.json, which the simulator auto-loads if present)
python -m hydra_x.perception.train --epochs 60

# to regenerate hydra_x/perception/data/real_thermal_patches.npz from scratch
# (download + rebuild from the source HF datasets): see the usage docstring
# at the top of hydra_x/perception/build_real_dataset.py

# train everything else end-to-end (meta-controller, CMF, TWE, SGN, both
# mission policies) and evaluate on a held-out test split -- generates its
# own simulated expert data, no external dataset needed
python -m hydra_x.training.train --scenarios 20 --ticks 150 --epochs 8

# Stage B (DAgger-style) refinement on top of Stage A -- see
# docs/dagger_results.json / README's "Stage B (DAgger) results" for why
# this exists and how far it actually got
python -m hydra_x.training.dagger --scenarios 20 --ticks 150 --epochs-per-round 4

# run the 6-way ablation study (spec section 59)
python -m hydra_x.evaluation.ablation --scenarios 20 --ticks 150 --epochs 8

# reload a previously trained pipeline's weights for inference/evaluation
python -c "
from hydra_x.hsn.pipeline import HSNPipeline
from hydra_x.training.train import load_weights
from hydra_x.evaluation.evaluate import evaluate_pipeline
from hydra_x.sim.scenario import scenario_split
_, _, test_ids = scenario_split(total=20)
pipeline = HSNPipeline(seed=0)
load_weights(pipeline)
print(evaluate_pipeline(pipeline, test_ids))
"
```

## Training results (honest, not cherry-picked)

Two actual runs, same architecture, different scenario-split sizes:

| scenarios | UAV val acc | snake val acc | test action agreement | safety intervention rate | targets resolved |
|---|---|---|---|---|---|
| 20 (14/3/3 split) | 0.970 | 0.995 | 0.737 | 0.016 | 1.00 |
| 30 (21/4/5 split) | 0.848 | 0.997 | 0.551 | 0.009 | 1.00 |

Thermal classifier (perception/, trained on **real thermal imagery for all
four classes**, 60 epochs, 15,171 real labeled patches total):
test accuracy **82.3%** on a held-out split of 5,389 real thermal photos (not
synthetic — see below). This is lower than an earlier, smaller-scale number
(94.6%) reported before `hot_object` had any real data — expected and
honest: the test set is now much bigger, much more realistic (real-world
clutter from the FLIR ADAS dataset), and the task is genuinely harder, not
regressed. Confusion matrix on the real test set: human recall 83.1%
(814/980), animal recall 63.8% (30/47, hurt by the animal class staying tiny
relative to the now much larger dataset), hot_object recall 77.1%
(1294/1678). Human→animal confusion stayed low (10/980, ~1%) — the critical
safety property. The one real, now-measured weakness worth sitting with:
**hot_object → human confusion is 15.2% (255/1678)** — real vehicles
(engine heat) getting misread as a person 15% of the time, which is exactly
the real-world false-positive risk this class exists to catch, now
quantified instead of assumed solved. An earlier version of the crop
pipeline had a real methodology bug — fixed cropping to a window centered on
the bbox instead of resizing the full bbox region — that alone took human
recall from 25% to 79% before any real `hot_object` data existed; see "Bugs
found and fixed" below.

**Stage B (DAgger) results** (`training/dagger.py`, `docs/dagger_results.json`):
4 rounds, mixing the live policy into training rollouts with increasing
probability (0%, 30%, 60%, 100%) while always labeling with the oracle. This
was built specifically to fix the ablation study's finding that live-mission
action agreement was worse than windowed imitation accuracy. **Honest
result: it's a wash at this round/epoch budget, not a clean fix.** Round 0
(pure Stage A at 4 epochs/round instead of 8) started at 0.864 action
agreement; round 3 (full DAgger mixing) ended at 0.861 — statistically
indistinguishable, with a noisy dip to 0.735-0.780 in the middle rounds.
Mission completion stayed at 1.00 throughout. Two things worth separating:
(1) round 0's 0.864 by itself, at only 4 training epochs vs. the ablation
study's 8, is further evidence for that study's compounding-distribution
-shift explanation (less fitting to the Stage-A trajectory correlated with
better live-rollout agreement there too); (2) DAgger itself, across 4
rounds, didn't yet show the monotonic improvement the technique is supposed
to produce — more rounds, more epochs per round, or a slower/different
mixing schedule are the obvious next things to try before concluding DAgger
doesn't help here.

## Perception: real scope (read this before trusting any detection number)

**All four classes now have real thermal-photo data**, including
`hot_object` — the gap flagged in an earlier version of this README. Three
public, CC-licensed Hugging Face datasets: `Francesco/thermal-dogs-and-people-x6ejw`
(person + dog), `Francesco/thermal-cheetah-my4dp` (human + cheetah), and
`Francesco/flir-camera-objects` (the real FLIR ADAS thermal dataset — its
`car` class is the real `hot_object` source: a real localized non-biological
heat source in a real thermal image, i.e. the actual real-world
false-positive pattern, not a synthetic stand-in). Turned into 4,420 train /
5,362 val / 5,389 test labeled patches by `perception/build_real_dataset.py`
(crops the full annotated bounding box with 15% context margin, resizes to
16x16; FLIR's ~50K raw annotations are subsampled to keep the combined
dataset balanced — see `perception/real_data.py` for exact provenance and
every caveat below).

This is real, meaningful progress over both the fully-synthetic version and
the first real-data version (which still had a synthetic `hot_object`), but
it is still not field-ready. Specifically, before trusting this on a real
disaster:

1. **The one weakness that matters most is now measured, not assumed away:
   real vehicles (`hot_object`) get misclassified as `human` 15.2% of the
   time** (255/1678 on the real test set) — a genuine false-alarm risk, now
   quantified with real data instead of being an untested gap. Human→animal
   confusion stayed low (~1%), so the most dangerous failure mode (ignoring
   a real survivor because it looked like wildlife) is still rare; the
   less-dangerous-but-still-costly one (chasing a car thinking it's a
   person) is not.
2. **Pixel intensity (0-255 grayscale JPEG), not calibrated temperature.**
   These are consumer/research thermal camera photos, not radiometric data
   — there's no "this pixel is exactly 37°C" guarantee.
3. **Still domain-mismatched from an actual disaster scene.** None of the
   three source datasets were collected for disaster/SAR scenarios (outdoor
   general footage, wildlife monitoring, and street-level ADAS driving
   footage respectively) — no rubble, no smoke, no structural heat, no
   actual post-disaster scenes.
4. **The train/serve mismatch inside the live simulation persists**:
   `sim/simulator.py` still renders simulated survivors/animals through the
   *synthetic* generator (`thermal_sim.py`), since a simulated scenario
   entity has no real photo to show the detector. The 82.3% real-test-set
   number is the one to trust for "how good is the CV model"; the
   in-simulation mission numbers (targets_resolved_frac, etc.) are a
   decision-architecture proxy, not a perception accuracy measurement.
5. **No real camera geometry.** A detection still maps straight to "the
   nearest scenario entity's known position" because the simulator has
   ground truth — a real system needs actual image-to-world projection
   (camera intrinsics, UAV pose, ray-casting onto terrain).
6. **Field-test under supervision with human override before any autonomous
   action is taken on a detection** — spec_doc-2.md section 42 already
   requires this, and it applies doubly to anything a perception model flags.

Short version: real thermal photographs, real labels, real held-out test
accuracy (94.6%, with an honest confusion matrix) — a substantive step up
from "trained only on a generator I wrote." Still not validated on anything
resembling an actual disaster scene, still missing the most important real
false-positive class, and the reproduction steps are in
`perception/build_real_dataset.py` if you want to extend or audit it.

Takeaways:
- The snake policy generalizes consistently well across both runs (deployed
  reconnaissance behavior is a simpler decision surface: fewer live agents in
  play, and the rule-based oracle's snake branching is comparatively simple).
- The UAV policy's test-time action agreement is noticeably more sensitive to
  scenario-split size/composition — this is a real generalization gap, not a
  bug, and reflects a genuinely small dataset for a 13-way action
  classification problem (`UAV_ACTIONS`). More scenarios, more epochs, and/or
  a larger `--window` would be the first things to try before concluding this
  is an architectural limit.
- Mission-level outcome (targets_resolved_frac) stayed perfect across both
  runs even while raw action agreement varied — the safety shield and
  task-assignment layers are doing real work keeping the mission on track
  even when the learned policy's action choice differs from the rule-based
  oracle's.
- `safety_intervention_rate` staying low (~1-2%) in both runs is itself a
  result worth noting: it was ~50% before a real calibration bug in the
  simulator's communication model (`sim/agents.py`'s `comm_quality_for`) was
  found and fixed — see below.

## Bugs found and fixed while building this

Two bugs were caught only by actually running training + held-out
evaluation, not by unit tests (both are now covered by the comments at their
fix sites, so future changes don't silently reintroduce them):

1. **Communication model gave ~0.22 link quality at 10 meters from the
   ground station** (`sim/agents.py`). This meant any UAV that moved away
   from the origin at all — i.e. a scout or relay actually doing its job —
   almost immediately tripped the safety shield's `min_communication`
   threshold and got stuck forced into `HOLD_POSITION` forever. This alone
   was responsible for a ~50% "safety intervention rate" and a test-time
   action-agreement rate stuck at exactly 50% that looked like a training
   problem but wasn't. Fixed by recalibrating the log-distance path-loss
   formula so quality stays near 1.0 within the scenario's normal ~300m
   operating radius.
2. **TWE's inference-time recurrence didn't match its training-time
   conditioning** (`hsn/twe.py`). Training only ever saw a fixed
   `window`-length history started fresh from a zero hidden state (BPTT
   over a sliding window); inference was running the GRU statefully from
   mission start, accumulating hidden state the network was never trained
   to interpret. Fixed by making inference recompute the same fixed-window
   forward pass training used.
3. **Real-thermal patch cropping destroyed the exact shape cues the
   classifier needed** (`perception/build_real_dataset.py`). The first
   version cropped a fixed 16x16 window centered on each annotated bounding
   box; for anything larger than 16x16 (most of the real photos), that only
   captures the object's middle, discarding the elongated-vs-compact shape
   difference between a human and an animal. Human recall on the real
   held-out test set was 25% with this bug. Fixed by resizing the full
   (context-padded) bbox region to 16x16 instead of a fixed-position crop —
   human recall jumped to 79.2% with no other change.
4. **Ablation study numbers weren't comparable to the standalone trainer's
   numbers** (`evaluation/ablation.py`). TWE and SGN weights are shared
   across the UAV and snake policy stacks by design (see
   `training/train.py`'s docstring), so measuring UAV accuracy *before* vs.
   *after* snake-stack training gives genuinely different numbers (snake
   training keeps moving the shared weights). The first ablation run
   measured both stacks' accuracy only after both finished training; the
   standalone trainer measures each stack's accuracy immediately after its
   own training call. This didn't invalidate the *relative* comparison
   across ablation variants (every variant used the same, consistent
   ordering), but it meant the ablation study's "full" row didn't match the
   number the standalone trainer reported for the identical configuration —
   caught by directly re-running both side by side rather than assuming a
   plausible-looking number was correct. Fixed by matching the evaluation
   order.

All four were only visible by actually training and then evaluating the
deployed pipeline (or, for #3, actually inspecting per-class recall instead
of stopping at an aggregate accuracy number; or, for #4, cross-checking two
code paths that were supposed to produce the same number) — a reminder that
behavior-cloning dataset generation, inference code, data preprocessing, and
evaluation protocol all have to be checked for literal correctness, not just
"does it run" or "is the headline number plausible."

## Status against spec section 68 (Definition of Done)

Implemented in simulation: heterogeneous agent representation, capability
models, observation provenance, unified WORLD_STATE, survivor/opening/hazard
detection, communication graph simulation, TWE history, SGN topology
reasoning, meta-controller phases, task-assignment conflict resolution, both
policies + adapters, safety shield validating every decision, rule-based
fallback, relay reassignment, snake retreat/recovery, battery/communication/
hazard scenarios, and automatically generated metrics.

Not yet built: human-override UI, full mission replay-from-logs tooling, and
anything hardware/embedded (explicitly out of scope here).
