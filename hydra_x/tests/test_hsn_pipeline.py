import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from hydra_x.hsn.pipeline import HSNPipeline
from hydra_x.hsn.policies import SNAKE_ACTIONS, UAV_ACTIONS
from hydra_x.sim.scenario import generate_scenario
from hydra_x.sim.simulator import AgesSimulator


def test_pipeline_produces_valid_decisions_for_every_agent():
    scenario = generate_scenario("scn_pipe", seed=7, difficulty="normal")
    sim = AgesSimulator(scenario, dt=1.0)
    pipeline = HSNPipeline(seed=0)

    for _ in range(5):
        world = sim.snapshot()
        decisions = pipeline.decide(world)
        assert set(decisions.keys()) == set(world.agents.keys())
        for agent_id, decision in decisions.items():
            agent = world.agents[agent_id]
            allowed = UAV_ACTIONS if agent.is_uav() else SNAKE_ACTIONS
            assert decision.action in allowed
            assert decision.safety_result.status in ("approved", "modified", "blocked")
        commands = pipeline.commands(decisions, world)
        sim.step(commands)


def test_pipeline_safety_shield_overrides_dangerous_snake_state():
    scenario = generate_scenario("scn_pipe2", seed=8, difficulty="normal")
    sim = AgesSimulator(scenario, dt=1.0)
    pipeline = HSNPipeline(seed=0)
    sim.snake.deployed = True
    sim.snake.state.gas_level = 0.95

    world = sim.snapshot()
    decisions = pipeline.decide(world)
    snake_decision = decisions[sim.snake.state.agent_id]
    assert snake_decision.action in ("RETREAT", "STOP")
    assert snake_decision.safety_result.status == "modified"
