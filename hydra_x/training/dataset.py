"""Stage-A expert-demonstration dataset generation (spec_doc-2.md section 26).

Rolls the rule-based planner (rule_based/planner.py) out against the
simulator across many randomized scenarios and records, at every tick:
  - the meta-controller's expert phase label (planner.infer_phase)
  - each agent's raw feature vector + expert action (planner's decision)

Scenario-level train/val/test splitting (never per-frame) per section 25.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field

import numpy as np

from hydra_x.hsn.cmf import featurize_agent
from hydra_x.hsn.meta_controller import MISSION_PHASES, summarize_world
from hydra_x.hsn.policies import SNAKE_ACTIONS, TASK_TYPES, UAV_ACTIONS, task_onehot
from hydra_x.rule_based.planner import RuleBasedPlanner
from hydra_x.sim.scenario import generate_scenario
from hydra_x.sim.simulator import AgesSimulator
from hydra_x.hsn.adapters import to_command

ROLE_TASK_GUESS = {
    "scout": "scout_area", "relay": "act_as_relay", "carrier": "deploy_snake",
}


@dataclass
class DecisionSample:
    agent_id: str
    is_uav: bool
    raw_features: np.ndarray
    twe_h: np.ndarray
    sgn_emb: np.ndarray
    task_type: str
    action: str


@dataclass
class TickSample:
    meta_features: np.ndarray
    phase_label: str
    decisions: list[DecisionSample] = field(default_factory=list)


def _task_type_for(agent, decision, snake_deployed: bool) -> str:
    if agent.is_snake():
        return "confined_recon" if snake_deployed else "none"
    return ROLE_TASK_GUESS.get(agent.current_role, "none")


def rollout_scenario(scenario_id: str, seed: int, pipeline, ticks: int = 240, dt: float = 1.0,
                      difficulty: str = "normal") -> list[TickSample]:
    """`pipeline` supplies the frozen TWE/SGN projections (pipeline.twe,
    pipeline.sgn) used to enrich each sample; these are never trained, so
    reusing the exact instances that will run at inference time keeps
    train/inference features identical. CMF/meta/policy weights on the
    pipeline are irrelevant here (only twe/sgn are read)."""
    from hydra_x.hsn.sgn import SwarmGraphNetwork

    scenario = generate_scenario(scenario_id, seed, difficulty=difficulty)
    sim = AgesSimulator(scenario, dt=dt)
    planner = RuleBasedPlanner()
    pipeline.twe.reset()
    samples: list[TickSample] = []

    for _ in range(ticks):
        world = sim.snapshot()
        decisions = planner.decide(world)
        phase = planner.infer_phase(world)

        raw_feats = {aid: featurize_agent(world.agents[aid], world) for aid in decisions}
        edges = SwarmGraphNetwork.build_edges(world, list(raw_feats.keys()))
        sgn_embs, _ = pipeline.sgn.forward(raw_feats, edges)

        tick = TickSample(meta_features=summarize_world(world), phase_label=phase)
        for agent_id, decision in decisions.items():
            agent = world.agents[agent_id]
            task_type = _task_type_for(agent, decision, sim.snake.deployed)
            twe_h, _ = pipeline.twe.step(agent_id, raw_feats[agent_id], trend_scalars={
                "communication_quality": agent.communication_quality,
                "battery_percentage": agent.battery_percentage,
                "gas_level": agent.gas_level,
            })
            tick.decisions.append(DecisionSample(
                agent_id=agent_id, is_uav=agent.is_uav(),
                raw_features=raw_feats[agent_id], twe_h=twe_h, sgn_emb=sgn_embs[agent_id],
                task_type=task_type, action=decision.action,
            ))
        samples.append(tick)

        commands = {aid: to_command(world.agents[aid], d.action, world, d.target_id)
                    for aid, d in decisions.items()}
        sim.step(commands)

    return samples


def generate_dataset(scenario_ids: list[str], pipeline, ticks_per_scenario: int = 240,
                      difficulty: str = "normal", seed_base: int = 1000) -> list[TickSample]:
    all_samples: list[TickSample] = []
    for i, sid in enumerate(scenario_ids):
        all_samples += rollout_scenario(sid, seed_base + i, pipeline, ticks=ticks_per_scenario, difficulty=difficulty)
    return all_samples


def meta_arrays(samples: list[TickSample]) -> tuple[np.ndarray, np.ndarray]:
    X = np.stack([s.meta_features for s in samples])
    y = np.array([MISSION_PHASES.index(s.phase_label) for s in samples])
    return X, y


def policy_arrays(samples: list[TickSample], uav: bool):
    """Returns (raw_features [N, raw_dim], twe_h [N, hidden_dim],
    sgn_emb [N, embed_dim], task_types [N], action_idx [N])."""
    actions = UAV_ACTIONS if uav else SNAKE_ACTIONS
    X, H, G, tasks, y = [], [], [], [], []
    for s in samples:
        for d in s.decisions:
            if d.is_uav != uav:
                continue
            if d.action not in actions:
                continue  # safety-shield-only actions not in the policy's own action set are skipped
            X.append(d.raw_features)
            H.append(d.twe_h)
            G.append(d.sgn_emb)
            tasks.append(d.task_type)
            y.append(actions.index(d.action))
    if not X:
        return (np.zeros((0, 1)), np.zeros((0, 1)), np.zeros((0, 1)), [], np.array([]))
    return np.stack(X), np.stack(H), np.stack(G), tasks, np.array(y)


def task_onehot_batch(tasks: list[str]) -> np.ndarray:
    if not tasks:
        return np.zeros((0, len(TASK_TYPES)))
    return np.stack([task_onehot(t) for t in tasks])


# ---------------------------------------------------------------------------
# Full joint-training rollout format: unlike rollout_scenario above (which
# bakes in a frozen TWE/SGN's output at generation time), this keeps raw
# per-tick features + the comm graph so training/behavior_cloning.py's
# `train_full_hsn` can run real BPTT through TWE and a real backward pass
# through SGN -- both are being trained, so nothing about them can be
# pre-baked without going stale mid-training.
# ---------------------------------------------------------------------------

@dataclass
class AgentTick:
    task_type: str
    action: str


@dataclass
class ScenarioRollout:
    scenario_id: str
    raw_feats: list[dict[str, np.ndarray]]       # per tick: agent_id -> raw feature vector
    edges: list[list[tuple[str, str, np.ndarray]]]  # per tick: comm graph edges
    agent_ticks: list[dict[str, AgentTick]]       # per tick: agent_id -> expert (task_type, action)
    meta_features: list[np.ndarray]
    phase_labels: list[str]


def rollout_full(scenario_id: str, seed: int, ticks: int = 240, dt: float = 1.0,
                  difficulty: str = "normal") -> ScenarioRollout:
    scenario = generate_scenario(scenario_id, seed, difficulty=difficulty)
    sim = AgesSimulator(scenario, dt=dt)
    planner = RuleBasedPlanner()
    from hydra_x.hsn.sgn import SwarmGraphNetwork

    rollout = ScenarioRollout(scenario_id=scenario_id, raw_feats=[], edges=[], agent_ticks=[],
                               meta_features=[], phase_labels=[])

    for _ in range(ticks):
        world = sim.snapshot()
        decisions = planner.decide(world)
        phase = planner.infer_phase(world)

        raw_feats = {aid: featurize_agent(world.agents[aid], world) for aid in decisions}
        edges = SwarmGraphNetwork.build_edges(world, list(raw_feats.keys()))

        agent_ticks = {}
        for agent_id, decision in decisions.items():
            agent = world.agents[agent_id]
            task_type = _task_type_for(agent, decision, sim.snake.deployed)
            agent_ticks[agent_id] = AgentTick(task_type=task_type, action=decision.action)

        rollout.raw_feats.append(raw_feats)
        rollout.edges.append(edges)
        rollout.agent_ticks.append(agent_ticks)
        rollout.meta_features.append(summarize_world(world))
        rollout.phase_labels.append(phase)

        commands = {aid: to_command(world.agents[aid], d.action, world, d.target_id)
                    for aid, d in decisions.items()}
        sim.step(commands)

    return rollout


def generate_full_dataset(scenario_ids: list[str], ticks_per_scenario: int = 240,
                            difficulty: str = "normal", seed_base: int = 1000) -> list[ScenarioRollout]:
    return [rollout_full(sid, seed_base + i, ticks=ticks_per_scenario, difficulty=difficulty)
            for i, sid in enumerate(scenario_ids)]


def rollout_full_mixed(scenario_id: str, seed: int, pipeline, policy_prob: float,
                        ticks: int = 240, dt: float = 1.0, difficulty: str = "normal") -> ScenarioRollout:
    """Stage-B (DAgger-style, spec section 26) rollout: identical recording
    to `rollout_full` (every tick is ALWAYS labeled with the rule-based
    oracle's action, regardless of what actually moved the agents -- that
    label is the supervision signal), but the simulator is driven, with
    probability `policy_prob` per agent per tick, by the *current* HSN
    pipeline's own proposed action instead of the oracle's.

    This is the point of DAgger: `rollout_full`'s pure-oracle trajectories
    only ever visit states the oracle itself would reach, so a policy
    trained purely on them (Stage A behavior cloning) never sees, and never
    learns to recover from, the states its OWN imperfect actions lead to.
    Mixing the policy into the rollout -- while still labeling every state
    with what the oracle would have done there -- directly targets that
    compounding-distribution-shift failure mode (see
    docs/ablation_results.md for the empirical symptom this was built to
    fix: live-mission action agreement was *worse* than windowed imitation
    accuracy for the full architecture).
    """
    from hydra_x.hsn.sgn import SwarmGraphNetwork

    scenario = generate_scenario(scenario_id, seed, difficulty=difficulty)
    sim = AgesSimulator(scenario, dt=dt)
    planner = RuleBasedPlanner()
    pipeline.twe.reset()
    rng = random.Random(seed + 777)

    rollout = ScenarioRollout(scenario_id=scenario_id, raw_feats=[], edges=[], agent_ticks=[],
                               meta_features=[], phase_labels=[])

    for _ in range(ticks):
        world = sim.snapshot()
        oracle_decisions = planner.decide(world)
        phase = planner.infer_phase(world)

        raw_feats = {aid: featurize_agent(world.agents[aid], world) for aid in oracle_decisions}
        edges = SwarmGraphNetwork.build_edges(world, list(raw_feats.keys()))

        agent_ticks = {}
        for agent_id, decision in oracle_decisions.items():
            agent = world.agents[agent_id]
            task_type = _task_type_for(agent, decision, sim.snake.deployed)
            agent_ticks[agent_id] = AgentTick(task_type=task_type, action=decision.action)

        rollout.raw_feats.append(raw_feats)
        rollout.edges.append(edges)
        rollout.agent_ticks.append(agent_ticks)
        rollout.meta_features.append(summarize_world(world))
        rollout.phase_labels.append(phase)

        hsn_decisions = pipeline.decide(world) if policy_prob > 0 else {}
        commands = {}
        for agent_id, od in oracle_decisions.items():
            use_policy = policy_prob > 0 and agent_id in hsn_decisions and rng.random() < policy_prob
            d = hsn_decisions[agent_id] if use_policy else od
            agent = world.agents[agent_id]
            commands[agent_id] = to_command(agent, d.action, world, d.target_id)
        sim.step(commands)

    return rollout
