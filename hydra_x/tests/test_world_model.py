import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from hydra_x.world_model.fusion import WorldModel
from hydra_x.world_model.state import Observation


def _obs(obs_id, sensor_type, observation_type, value, position, confidence=0.9):
    return Observation(
        observation_id=obs_id, source_agent="uav_00", timestamp=0.0,
        sensor_type=sensor_type, observation_type=observation_type, value=value,
        confidence=confidence, position=position,
    )


def test_target_association_merges_nearby_detections():
    wm = WorldModel()
    wm.ingest_observation(_obs("o1", "rgb_camera", "person", True, [10.0, 10.0, 0.0]))
    wm.ingest_observation(_obs("o2", "rgb_camera", "person", True, [10.5, 10.2, 0.0]))
    assert len(wm.state.targets) == 1
    target = next(iter(wm.state.targets.values()))
    assert target.confirmations == 2


def test_distant_detections_create_separate_targets():
    wm = WorldModel()
    wm.ingest_observation(_obs("o1", "rgb_camera", "person", True, [10.0, 10.0, 0.0]))
    wm.ingest_observation(_obs("o2", "rgb_camera", "person", True, [100.0, 100.0, 0.0]))
    assert len(wm.state.targets) == 2


def test_opening_marks_target_not_accessible_from_air():
    wm = WorldModel()
    wm.ingest_observation(_obs("o1", "rgb_camera", "person", True, [10.0, 10.0, 0.0]))
    wm.ingest_observation(_obs("o2", "depth_camera", "opening", True, [10.5, 10.0, 0.0], confidence=0.8))
    target = next(iter(wm.state.targets.values()))
    assert target.confined_opening_nearby is True
    assert target.accessible_from_air is False


def test_gas_observation_creates_hazard():
    wm = WorldModel()
    wm.ingest_observation(_obs("o1", "gas", "hazard", 0.4, [5.0, 5.0, 0.0]))
    assert len(wm.state.hazards) == 1
    hazard = next(iter(wm.state.hazards.values()))
    assert hazard.severity == 0.4
