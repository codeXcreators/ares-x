import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

import json
from pathlib import Path

import numpy as np

from hydra_x.perception.detector import ThermalDetector, extract_candidates
from hydra_x.perception.thermal_sim import generate_scene
from hydra_x.sim.scenario import Animal, DisasterScenario, Survivor
from hydra_x.sim.simulator import AgesSimulator
from hydra_x.world_model.fusion import WorldModel
from hydra_x.world_model.state import Observation

WEIGHTS_PATH = Path(__file__).parent.parent / "weights" / "thermal_cnn.json"


def _trained_detector() -> ThermalDetector:
    weights = json.loads(WEIGHTS_PATH.read_text()) if WEIGHTS_PATH.exists() else None
    return ThermalDetector(weights=weights)


def test_candidate_extraction_finds_hot_blob():
    rng = np.random.default_rng(0)
    frame, label, (cy, cx) = generate_scene(rng, label="human")
    candidates = extract_candidates(frame)
    assert len(candidates) >= 1
    nearest = min(candidates, key=lambda c: (c[0] - cy) ** 2 + (c[1] - cx) ** 2)
    assert abs(nearest[0] - cy) < 4 and abs(nearest[1] - cx) < 4


def test_candidate_extraction_empty_on_pure_background():
    rng = np.random.default_rng(0)
    frame = np.full((24, 24), 15.0) + rng.normal(0, 0.3, (24, 24))
    assert extract_candidates(frame, threshold=29.0) == []


def test_trained_detector_classifies_synthetic_hot_object_above_chance():
    # hot_object is trained purely on synthetic data (no real source exists),
    # so this is the one class where testing against thermal_sim's generator
    # is actually representative of the training distribution.
    detector = _trained_detector()
    rng = np.random.default_rng(42)
    correct, total = 0, 0
    for _ in range(40):
        frame, _, _ = generate_scene(rng, label="hot_object")
        dets = detector.detect(frame)
        total += 1
        if dets and dets[0].predicted_class == "hot_object":
            correct += 1
    assert correct / total > 0.5  # well above the 1/4 random-chance baseline for 4 classes


def test_trained_detector_classifies_real_held_out_test_set_above_chance():
    # The real held-out test split (human/animal/background, from
    # perception/data/real_thermal_patches.npz) is what this model is mainly
    # trained to perform on -- this is the test that actually matters.
    from hydra_x.perception.real_data import load_real_thermal_patches

    detector = _trained_detector()
    X_test, y_test = load_real_thermal_patches()["test"]
    logits = np.stack([detector.net.forward(x[None]) for x in X_test])[:, 0, :]
    preds = np.argmax(logits, axis=1)
    acc = float((preds == y_test).mean())
    assert acc > 0.7  # well above the 1/4 random-chance baseline for 4 classes


def test_simulator_screens_animal_detections_from_targets():
    scenario = DisasterScenario(
        scenario_id="scn_animal_test", seed=1,
        survivors=[], animals=[Animal(animal_id="animal_00", position=[20.0, 20.0, 0.0])],
    )
    sim = AgesSimulator(scenario, dt=1.0)
    sim.apply_commands({"uav_00": {"target_position": [20.0, 20.0, 30.0]}})
    for _ in range(60):
        sim.step()
    assert sim.world.state.targets == {}


def test_simulator_detects_real_survivor_as_target():
    scenario = DisasterScenario(
        scenario_id="scn_survivor_test", seed=2,
        survivors=[Survivor(survivor_id="survivor_00", position=[20.0, 20.0, 0.0], confined=False)],
    )
    sim = AgesSimulator(scenario, dt=1.0)
    sim.apply_commands({"uav_00": {"target_position": [20.0, 20.0, 30.0]}})
    for _ in range(60):
        sim.step()
    assert len(sim.world.state.targets) >= 1
