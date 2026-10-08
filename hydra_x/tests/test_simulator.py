import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from hydra_x.sim.scenario import generate_scenario
from hydra_x.sim.simulator import AgesSimulator


def test_agents_move_toward_target_and_drain_battery():
    scenario = generate_scenario("scn_test", seed=1, difficulty="easy")
    sim = AgesSimulator(scenario, dt=1.0)
    uav = sim.uavs["uav_00"]
    start_pos = list(uav.state.position)
    start_batt = uav.state.battery_percentage

    sim.apply_commands({"uav_00": {"target_position": [start_pos[0] + 100, start_pos[1], start_pos[2]]}})
    for _ in range(10):
        sim.step()

    assert uav.state.position[0] > start_pos[0]
    assert uav.state.battery_percentage < start_batt


def test_snake_deploys_when_carrier_reaches_it():
    scenario = generate_scenario("scn_test2", seed=2, difficulty="easy")
    sim = AgesSimulator(scenario, dt=1.0)
    carrier = sim.uavs["uav_02"]
    snake_pos = list(sim.snake.state.position)

    sim.apply_commands({"uav_02": {"target_position": snake_pos, "deploy_snake": True}})
    for _ in range(50):
        sim.step()
        if sim.snake.deployed:
            break

    assert sim.snake.deployed is True


def test_comm_quality_degrades_with_distance():
    scenario = generate_scenario("scn_test3", seed=3, difficulty="easy")
    sim = AgesSimulator(scenario, dt=1.0)
    near = sim.uavs["uav_00"]
    far = sim.uavs["uav_01"]
    near.state.position = [5.0, 0.0, 10.0]
    far.state.position = [500.0, 500.0, 10.0]
    sim.step()
    assert near.state.communication_quality > far.state.communication_quality
