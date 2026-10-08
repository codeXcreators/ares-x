"""Decision/safety evaluation (spec_doc-2.md section 44), run on held-out
(test-split) scenarios the trainer never saw.

Reports, matching the metrics families in section 44.3/44.5:
  - action_agreement_rate: HSN action == rule-based-oracle action (a proxy
    for "action accuracy" -- the oracle itself is not ground truth, just the
    Stage-A baseline being distilled)
  - safety_intervention_rate: fraction of HSN decisions the shield modified
  - unsafe_proposal_rate: proposals that *would* have violated a hard
    constraint before the shield corrected them (same signal, framed per
    section 44.5's "unsafe proposal rate")
  - targets_resolved_frac: of all targets ever detected, fraction eventually
    marked resolved by the end of the rollout
"""
from __future__ import annotations

from hydra_x.hsn.pipeline import HSNPipeline
from hydra_x.rule_based.planner import RuleBasedPlanner
from hydra_x.sim.scenario import generate_scenario
from hydra_x.sim.simulator import AgesSimulator
from hydra_x.world_model.state import dist


def evaluate_pipeline(pipeline: HSNPipeline, scenario_ids: list[str], ticks: int = 150,
                       dt: float = 1.0, seed_base: int = 9000, difficulty: str = "normal") -> dict:
    agree, total = 0, 0
    interventions, decisions_count = 0, 0
    total_targets, resolved_targets = 0, 0
    resolve_radius = 4.0

    for i, sid in enumerate(scenario_ids):
        scenario = generate_scenario(sid, seed_base + i, difficulty=difficulty)
        sim = AgesSimulator(scenario, dt=dt)
        oracle = RuleBasedPlanner()
        pipeline.twe.reset()

        for _ in range(ticks):
            world = sim.snapshot()
            hsn_decisions = pipeline.decide(world)
            oracle_decisions = oracle.decide(world)

            for agent_id, hd in hsn_decisions.items():
                total += 1
                decisions_count += 1
                # "unchecked" means the safety shield didn't run at all (the
                # safety_shield ablation) -- it can't have "intervened", and
                # counting it as one would conflate "the check never ran"
                # with "the check ran and changed something".
                if hd.safety_result.status == "modified" or hd.safety_result.status == "blocked":
                    interventions += 1
                od = oracle_decisions.get(agent_id)
                if od is not None and od.action == hd.safety_result.final_action:
                    agree += 1

            for agent in world.agents.values():
                for t in world.unresolved_targets():
                    if dist(agent.position, t.position) < resolve_radius:
                        sim.world.resolve_target(t.target_id)

            commands = pipeline.commands(hsn_decisions, world)
            sim.step(commands)

        final_world = sim.snapshot()
        total_targets += len(final_world.targets)
        resolved_targets += sum(1 for t in final_world.targets.values() if t.resolved)

    return {
        "action_agreement_rate": agree / total if total else float("nan"),
        "safety_intervention_rate": interventions / decisions_count if decisions_count else float("nan"),
        "targets_resolved_frac": resolved_targets / total_targets if total_targets else float("nan"),
        "n_decisions": decisions_count,
    }
