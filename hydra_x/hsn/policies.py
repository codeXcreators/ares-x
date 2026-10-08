"""Agent-specific policies -- spec_doc-2.md sections 17, 22.

Learned MLP classifiers (behavior-cloned from the rule-based oracle, see
training/) over [CMF embedding, TWE hidden state, SGN embedding, task-type
one-hot] -> a discrete action from the agent's own action space. The AI layer
stops at the abstract action; translating e.g. APPROACH_TARGET into an actual
navigation target is the embodiment adapter's job (adapters.py), not the
policy's (section 18: "the AI layer should not produce raw servo values").
"""
from __future__ import annotations

import numpy as np

from ares.control.mlp import MLP

UAV_ACTIONS = [
    "SCOUT_AREA", "MAP_AREA", "APPROACH_TARGET", "OBSERVE_TARGET", "HOLD_POSITION",
    "REPOSITION", "ACT_AS_RELAY", "SUPPORT_SNAKE", "APPROACH_DEPLOYMENT_SITE",
    "DEPLOY_SNAKE", "RECOVER_SNAKE", "RETURN_TO_BASE", "REQUEST_HELP",
]

SNAKE_ACTIONS = [
    "WAIT", "DEPLOY", "ENTER_OPENING", "MOVE_FORWARD", "TURN", "EXPLORE",
    "APPROACH_SURVIVOR", "TRANSMIT_VIDEO", "RETREAT", "RETURN", "STOP",
    "REQUEST_RELAY", "REQUEST_ASSISTANCE",
]

TASK_TYPES = ["none", "scout_area", "act_as_relay", "deploy_snake", "confined_recon", "recover_snake"]


def task_onehot(task_type: str | None) -> np.ndarray:
    idx = TASK_TYPES.index(task_type) if task_type in TASK_TYPES else 0
    v = np.zeros(len(TASK_TYPES))
    v[idx] = 1.0
    return v


class _ActionPolicy:
    action_space: list[str] = []

    def __init__(self, cmf_dim: int, twe_dim: int, sgn_dim: int, seed: int = 0,
                 weights: list[tuple[list, list]] | None = None):
        input_dim = cmf_dim + twe_dim + sgn_dim + len(TASK_TYPES)
        sizes = [input_dim, 32, 24, len(self.action_space)]
        self.model = MLP(sizes, rng=np.random.default_rng(seed), weights=weights)

    def _features(self, cmf_emb: np.ndarray, twe_h: np.ndarray, sgn_emb: np.ndarray, task_type: str | None) -> np.ndarray:
        return np.concatenate([cmf_emb, twe_h, sgn_emb, task_onehot(task_type)])

    def predict(self, cmf_emb: np.ndarray, twe_h: np.ndarray, sgn_emb: np.ndarray,
                task_type: str | None = None) -> tuple[str, float, np.ndarray]:
        x = self._features(cmf_emb, twe_h, sgn_emb, task_type).reshape(1, -1)
        logits = self.model.forward(x)[0]
        probs = np.exp(logits - logits.max())
        probs /= probs.sum()
        idx = int(np.argmax(probs))
        return self.action_space[idx], float(probs[idx]), probs

    def to_list(self):
        return self.model.to_list()


class UAVPolicy(_ActionPolicy):
    action_space = UAV_ACTIONS


class SnakePolicy(_ActionPolicy):
    action_space = SNAKE_ACTIONS
