"""HSN pipeline wiring -- spec_doc-2.md section 69 (final architecture).

CMF -> (TWE, SGN) -> Meta-Controller -> Task Assignment -> Agent Policies ->
Embodiment Adapters -> Safety Shield -> Execution (commands handed back to
the simulator). This module only wires the pieces together; each stage's
logic lives in its own file so it can be trained/tested/ablated
independently (spec section 59, required ablation studies).
"""
from __future__ import annotations

import numpy as np

from hydra_x.decision import Decision
from hydra_x.hsn.adapters import to_command
from hydra_x.hsn.cmf import CrossModalFusion, featurize_agent
from hydra_x.hsn.meta_controller import MetaController
from hydra_x.hsn.policies import SnakePolicy, UAVPolicy
from hydra_x.hsn.safety_shield import SafetyShield
from hydra_x.hsn.sgn import SwarmGraphNetwork
from hydra_x.hsn.task_assignment import TaskAssignment
from hydra_x.hsn.twe import TemporalWorldEncoder
from hydra_x.world_model.state import WorldState, dist

PHASE_TASK_MAP = {
    "CONFINED_SEARCH": {"scout": ("scout_area", []), "relay": ("act_as_relay", ["communication_relay"]),
                         "carrier": ("deploy_snake", ["snake_deployment"])},
    "RECOVERY": {"scout": ("scout_area", []), "relay": ("act_as_relay", ["communication_relay"]),
                 "carrier": ("recover_snake", ["snake_deployment"])},
}
DEFAULT_TASK = {"scout": ("scout_area", []), "relay": ("act_as_relay", ["communication_relay"]),
                 "carrier": ("scout_area", [])}


ABLATABLE_COMPONENTS = {"cmf", "twe", "sgn", "task_assignment", "safety_shield"}


class HSNPipeline:
    def __init__(self, embed_dim: int = 16, hidden_dim: int = 16, seed: int = 0, window: int = 8,
                 ablate: frozenset[str] = frozenset()):
        """`ablate`: subset of ABLATABLE_COMPONENTS to disable, for the
        required ablation studies (spec section 59). "cmf"/"twe"/"sgn" zero
        that component's contribution to the policy input (both at train
        time, via training/behavior_cloning.py's ablate-aware trainer, and
        here at inference time) rather than removing it structurally, so the
        policy's input dimensionality -- and therefore weight shapes -- stay
        identical across ablation variants and comparisons are apples-to
        -apples. "task_assignment" forces every agent's task-type
        conditioning to "none". "safety_shield" skips validation entirely
        (the pipeline's raw proposal is executed unmodified) -- only
        meaningful to measure at the mission level (evaluation/evaluate.py),
        not at the windowed-policy-accuracy level.
        """
        assert ablate <= ABLATABLE_COMPONENTS, f"unknown ablation target(s): {ablate - ABLATABLE_COMPONENTS}"
        self.ablate = ablate
        # Separate CMF projections per agent type: UAVs and the snake have
        # different sensor/capability profiles, so sharing one projection
        # would force a multi-task compromise for no benefit here.
        self.cmf_uav = CrossModalFusion(embed_dim=embed_dim, seed=seed)
        self.cmf_snake = CrossModalFusion(embed_dim=embed_dim, seed=seed + 10)
        raw_dim = self.cmf_uav.raw_dim
        # TWE (recurrent) and SGN (graph attention) both operate on the raw
        # per-agent features (not on CMF's output), so CMF/TWE/SGN can each
        # be trained independently without a circular dependency. All three
        # -- plus the policies and meta-controller -- are genuinely trained
        # (real BPTT through the GRU, real backward through the graph
        # attention layer): see training/behavior_cloning.py's
        # `train_full_hsn`. `window` must match whatever window the stack
        # was trained with (TemporalWorldEncoder recomputes its GRU forward
        # pass over a fixed-length sliding window each tick, not an
        # unbounded recurrence -- see twe.py's docstring for why).
        self.twe = TemporalWorldEncoder(input_dim=raw_dim, hidden_dim=hidden_dim, seed=seed + 1, window=window)
        self.sgn = SwarmGraphNetwork(node_dim=raw_dim, out_dim=embed_dim, seed=seed + 2)
        self.meta = MetaController(seed=seed + 3)
        self.task_assignment = TaskAssignment()
        self.uav_policy = UAVPolicy(embed_dim, hidden_dim, embed_dim, seed=seed + 4)
        self.snake_policy = SnakePolicy(embed_dim, hidden_dim, embed_dim, seed=seed + 5)
        self.safety_shield = SafetyShield()
        self._decision_seq = 0

    def _next_id(self) -> str:
        self._decision_seq += 1
        return f"dec_hsn_{self._decision_seq:05d}"

    def _nearest_target_id(self, agent, world: WorldState) -> str | None:
        targets = list(world.targets.items())
        if not targets:
            return None
        return min(targets, key=lambda kv: dist(agent.position, kv[1].position))[0]

    def decide(self, world: WorldState) -> dict[str, Decision]:
        agents = list(world.agents.values())
        raw_feats = {a.agent_id: featurize_agent(a, world) for a in agents}
        cmf_embs = {}
        for a in agents:
            cmf = self.cmf_uav if a.is_uav() else self.cmf_snake
            emb = cmf.model.forward(raw_feats[a.agent_id].reshape(1, -1))[0]
            cmf_embs[a.agent_id] = np.zeros_like(emb) if "cmf" in self.ablate else emb
        edges = SwarmGraphNetwork.build_edges(world, list(raw_feats.keys()))
        sgn_embs, attn = self.sgn.forward(raw_feats, edges)
        if "sgn" in self.ablate:
            sgn_embs = {k: np.zeros_like(v) for k, v in sgn_embs.items()}
        meta_out = self.meta.predict(world)
        phase = meta_out["mission_phase"]
        task_map = PHASE_TASK_MAP.get(phase, DEFAULT_TASK)

        confined_targets = [t for t in world.targets.values() if t.confined_opening_nearby]
        open_targets = [t for t in world.targets.values() if not t.confined_opening_nearby]
        target_pos = (confined_targets[0].position if confined_targets
                       else (open_targets[0].position if open_targets else None))

        assigned_tasks: dict[str, dict] = {}
        if "task_assignment" not in self.ablate:
            for role, (task_type, req_caps) in task_map.items():
                task = self.task_assignment.assign(task_type, req_caps, world, target_pos,
                                                    priority=meta_out["priority"])
                if task["assigned_agent"]:
                    assigned_tasks[task["assigned_agent"]] = task

        decisions: dict[str, Decision] = {}
        for agent in agents:
            cmf_emb = cmf_embs[agent.agent_id]
            trend_scalars = {
                "communication_quality": agent.communication_quality,
                "battery_percentage": agent.battery_percentage,
                "gas_level": agent.gas_level,
            }
            twe_h, trends = self.twe.step(agent.agent_id, raw_feats[agent.agent_id], trend_scalars)
            if "twe" in self.ablate:
                twe_h = np.zeros_like(twe_h)
            sgn_emb = sgn_embs.get(agent.agent_id, cmf_emb)
            task = assigned_tasks.get(agent.agent_id)
            task_type = task["task_type"] if task else "none"

            if agent.is_uav():
                action, confidence, _ = self.uav_policy.predict(cmf_emb, twe_h, sgn_emb, task_type)
            else:
                action, confidence, _ = self.snake_policy.predict(cmf_emb, twe_h, sgn_emb, task_type)

            target_id = self._nearest_target_id(agent, world)
            factors = {
                "mission_phase": phase,
                "mission_phase_confidence": meta_out["confidence"],
                **trends,
            }
            decision = Decision(
                decision_id=self._next_id(), agent_id=agent.agent_id, action=action,
                confidence=confidence, task_id=task["task_id"] if task else None,
                target_id=target_id, priority=meta_out["priority"],
                reason=f"HSN policy selected {action} for phase {phase}.",
                factors=factors,
                required_conditions={}, source="hsn",
            )
            if "safety_shield" not in self.ablate:
                decision = self.safety_shield.validate(decision, agent, world)
            else:
                # No validation ran at all -- distinct from "approved" (which
                # means the shield ran and found nothing to change). final_action
                # must still mirror the raw proposal so downstream code (action
                # agreement comparisons, command generation) sees the real
                # unmodified action rather than SafetyResult's empty default.
                decision.safety_result.status = "unchecked"
                decision.safety_result.original_action = decision.action
                decision.safety_result.final_action = decision.action
            decisions[agent.agent_id] = decision
        return decisions

    def commands(self, decisions: dict[str, Decision], world: WorldState) -> dict[str, dict]:
        out = {}
        for agent_id, decision in decisions.items():
            agent = world.agents.get(agent_id)
            if agent is None:
                continue
            out[agent_id] = to_command(agent, decision.action, world, decision.target_id)
        return out
