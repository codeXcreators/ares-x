"""Meta-Controller -- spec_doc-2.md section 15.

The mission-phase classifier is learned (MLP over a world-summary feature
vector, trained via behavior cloning against the rule-based planner's
implicit phase labels -- see training/dataset.py). `priority` and
`required_capabilities` are deterministic lookups keyed off the predicted
phase: these are mission-ontology facts ("confined_search needs
confined_space_entry"), not something that should be left to a classifier to
reinvent, and keeping them deterministic means they're independently
auditable from the learned phase prediction.
"""
from __future__ import annotations

import numpy as np

from ares.control.mlp import MLP
from hydra_x.world_model.state import WorldState

MISSION_PHASES = [
    "RECON",
    "AREA_MAPPING",
    "OPEN_AREA_APPROACH",
    "CONFINED_SEARCH",
    "HAZARD_RESPONSE",
    "RECOVERY",
    "COMPLETE",
]

_REQUIRED_CAPABILITIES = {
    "RECON": ["wide_area_observation"],
    "AREA_MAPPING": ["mapping", "wide_area_observation"],
    "OPEN_AREA_APPROACH": ["wide_area_observation", "aerial_navigation"],
    "CONFINED_SEARCH": ["confined_space_entry", "visual_recon", "communication_relay"],
    "HAZARD_RESPONSE": ["gas_detection", "temperature_detection"],
    "RECOVERY": ["payload_delivery", "snake_deployment"],
    "COMPLETE": [],
}

SUMMARY_DIM = 9


def summarize_world(world: WorldState) -> np.ndarray:
    uavs = world.uavs()
    snake = world.snake()
    targets = list(world.targets.values())
    hazards = list(world.hazards.values())

    mean_batt = float(np.mean([a.battery_percentage for a in uavs])) / 100.0 if uavs else 0.0
    min_comm = float(min((a.communication_quality for a in uavs), default=1.0))
    snake_batt = (snake.battery_percentage / 100.0) if snake else 1.0
    snake_comm = snake.communication_quality if snake else 1.0
    n_unresolved = min(1.0, len(world.unresolved_targets()) / 3.0)
    max_confined_conf = max((t.confidence for t in targets if t.confined_opening_nearby), default=0.0)
    max_open_conf = max((t.confidence for t in targets if not t.confined_opening_nearby), default=0.0)
    max_hazard = max((h.severity for h in hazards), default=0.0)
    mission_time_frac = min(1.0, world.timestamp / 600.0)

    return np.array([
        mean_batt, min_comm, snake_batt, snake_comm, n_unresolved,
        max_confined_conf, max_open_conf, max_hazard, mission_time_frac,
    ], dtype=float)


class MetaController:
    def __init__(self, input_dim: int = SUMMARY_DIM, seed: int = 0,
                 weights: list[tuple[list, list]] | None = None):
        sizes = [input_dim, 24, len(MISSION_PHASES)]
        self.model = MLP(sizes, rng=np.random.default_rng(seed), weights=weights)

    def predict(self, world: WorldState) -> dict:
        x = summarize_world(world).reshape(1, -1)
        logits = self.model.forward(x)[0]
        probs = np.exp(logits - logits.max())
        probs /= probs.sum()
        idx = int(np.argmax(probs))
        phase = MISSION_PHASES[idx]
        confidence = float(probs[idx])

        hazard_level = summarize_world(world)[7]
        if hazard_level > 0.5 or phase == "HAZARD_RESPONSE":
            priority = "critical"
        elif phase in ("CONFINED_SEARCH", "RECOVERY"):
            priority = "high"
        elif phase == "COMPLETE":
            priority = "low"
        else:
            priority = "normal"

        return {
            "mission_phase": phase,
            "confidence": confidence,
            "priority": priority,
            "required_capabilities": list(_REQUIRED_CAPABILITIES[phase]),
            "probs": {p: float(pr) for p, pr in zip(MISSION_PHASES, probs)},
        }

    def to_list(self):
        return self.model.to_list()
