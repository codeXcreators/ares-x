"""Cross-Modal Fusion (CMF) -- spec_doc-2.md section 8.

Scope note: this project has no real camera/thermal/depth hardware or
perception dataset (that's explicitly out of scope per the user's request to
skip hardware). CMF therefore fuses *structured* telemetry + the world
model's already-associated observation tracks (targets/hazards, which carry
provenance per section 8.3/9.3) into a per-agent embedding, rather than
processing raw pixels. The learned part is a small MLP projection, so the
embedding space is still trained (via the behavior-cloning pipeline in
training/), not hand-tuned features passed straight to the policy.
"""
from __future__ import annotations

import numpy as np

from ares.control.mlp import MLP
from hydra_x.world_model.state import AgentState, WorldState, dist

ROLE_ORDER = ["scout", "relay", "carrier", "snake"]
WORLD_SCALE_M = 200.0


def featurize_agent(agent: AgentState, world: WorldState) -> np.ndarray:
    """Fixed-order raw feature vector for one agent (documented, not learned)."""
    role = agent.current_role if agent.is_uav() else "snake"
    role_onehot = [1.0 if role == r else 0.0 for r in ROLE_ORDER]

    targets = list(world.targets.values())
    if targets:
        nearest = min(targets, key=lambda t: dist(agent.position, t.position))
        t_conf = nearest.confidence
        t_dist = min(1.0, dist(agent.position, nearest.position) / WORLD_SCALE_M)
        t_confined = 1.0 if nearest.confined_opening_nearby else 0.0
    else:
        t_conf, t_dist, t_confined = 0.0, 1.0, 0.0

    hazards = list(world.hazards.values())
    if hazards:
        nh = min(hazards, key=lambda h: dist(agent.position, h.position))
        h_sev = nh.severity
        h_dist = min(1.0, dist(agent.position, nh.position) / WORLD_SCALE_M)
    else:
        h_sev, h_dist = 0.0, 1.0

    vel_mag = float(np.linalg.norm(agent.velocity))

    feats = [
        agent.battery_percentage / 100.0,
        agent.communication_quality,
        agent.packet_loss,
        min(1.0, agent.latency_ms / 200.0),
        agent.position[0] / WORLD_SCALE_M,
        agent.position[1] / WORLD_SCALE_M,
        agent.position[2] / 60.0,
        min(1.0, vel_mag / 8.0),
        1.0 if agent.is_uav() else 0.0,
        1.0 if agent.is_snake() else 0.0,
        *role_onehot,
        agent.gas_level,
        min(1.0, max(0.0, (agent.temperature_c - 15.0) / 60.0)),
        agent.joint_health,
        t_conf, t_dist, t_confined,
        h_sev, h_dist,
    ]
    return np.array(feats, dtype=float)


class CrossModalFusion:
    """Learned projection from raw per-agent features to a fixed-size embedding."""

    def __init__(self, embed_dim: int = 16, raw_dim: int | None = None,
                 weights: list[tuple[list, list]] | None = None, seed: int = 0):
        self.embed_dim = embed_dim
        self.raw_dim = raw_dim or self._infer_raw_dim()
        sizes = [self.raw_dim, 32, embed_dim]
        self.model = MLP(sizes, rng=np.random.default_rng(seed), weights=weights)

    @staticmethod
    def _infer_raw_dim() -> int:
        from hydra_x.world_model.state import AgentState, AgentType, WorldState
        dummy_agent = AgentState(agent_id="_dummy", agent_type=AgentType.UAV)
        dummy_world = WorldState()
        return int(featurize_agent(dummy_agent, dummy_world).shape[0])

    def encode(self, agent: AgentState, world: WorldState) -> np.ndarray:
        x = featurize_agent(agent, world).reshape(1, -1)
        return self.model.forward(x)[0]

    def encode_batch(self, agents: list[AgentState], world: WorldState) -> dict[str, np.ndarray]:
        return {a.agent_id: self.encode(a, world) for a in agents}

    def to_list(self):
        return self.model.to_list()
