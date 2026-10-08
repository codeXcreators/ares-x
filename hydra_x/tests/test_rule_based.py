import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from hydra_x.rule_based.planner import RuleBasedPlanner
from hydra_x.world_model.state import AgentState, AgentType, Target, WorldState


def _uav(agent_id, role, position=(0.0, 0.0, 30.0), battery=100.0, comm=1.0):
    from hydra_x.sim.agents import UAV_CAPABILITIES
    a = AgentState(agent_id=agent_id, agent_type=AgentType.UAV, position=list(position),
                   battery_percentage=battery, communication_quality=comm, current_role=role)
    a.capabilities = dict(UAV_CAPABILITIES[role])
    return a


def _snake(battery=100.0, comm=1.0, gas=0.0, position=(0.0, 0.0, 0.0)):
    from hydra_x.sim.agents import SNAKE_CAPABILITIES
    a = AgentState(agent_id="snake_01", agent_type=AgentType.SNAKE, position=list(position),
                   battery_percentage=battery, communication_quality=comm, gas_level=gas)
    a.capabilities = dict(SNAKE_CAPABILITIES)
    return a


def _world(*agents, targets=None):
    w = WorldState()
    for a in agents:
        w.agents[a.agent_id] = a
    for t in (targets or []):
        w.targets[t.target_id] = t
    return w


def test_idle_scenario_scouts_when_no_target():
    world = _world(_uav("uav_00", "scout"), _uav("uav_01", "relay"), _uav("uav_02", "carrier"), _snake())
    decisions = RuleBasedPlanner().decide(world)
    assert decisions["uav_00"].action == "SCOUT_AREA"
    assert decisions["snake_01"].action == "WAIT"


def test_open_area_survivor_sends_scout_to_approach():
    target = Target(target_id="target_001", position=[50, 50, 0], confidence=0.9, confirmations=2)
    world = _world(_uav("uav_00", "scout", position=(0, 0, 30)), _uav("uav_01", "relay"),
                    _uav("uav_02", "carrier"), _snake(), targets=[target])
    decisions = RuleBasedPlanner().decide(world)
    assert decisions["uav_00"].action in ("APPROACH_TARGET", "OBSERVE_TARGET")
    assert decisions["snake_01"].action == "WAIT"


def test_confined_target_deploys_snake_when_carrier_at_site():
    target = Target(target_id="target_001", position=[10, 10, 0], confidence=0.9,
                     confirmations=2, confined_opening_nearby=True, accessible_from_air=False)
    carrier = _uav("uav_02", "carrier", position=(10, 10, 0))
    world = _world(_uav("uav_00", "scout"), _uav("uav_01", "relay"), carrier,
                    _snake(position=(10, 10, 0)), targets=[target])
    decisions = RuleBasedPlanner().decide(world)
    assert decisions["uav_02"].action == "DEPLOY_SNAKE"
    assert decisions["snake_01"].action == "DEPLOY"


def test_low_snake_battery_forces_return():
    target = Target(target_id="target_001", position=[10, 10, 0], confidence=0.9,
                     confirmations=2, confined_opening_nearby=True, accessible_from_air=False)
    snake = _snake(battery=15.0, position=(10, 10, 0))
    snake.movement_status = "moving"
    from hydra_x.world_model.state import DeploymentState
    snake.deployment_state = DeploymentState.DEPLOYED
    world = _world(_uav("uav_00", "scout"), _uav("uav_01", "relay"),
                    _uav("uav_02", "carrier", position=(10, 10, 0)), snake, targets=[target])
    decisions = RuleBasedPlanner().decide(world)
    assert decisions["snake_01"].action == "RETURN"


def test_degrading_snake_comm_repositions_relay():
    target = Target(target_id="target_001", position=[10, 10, 0], confidence=0.9,
                     confirmations=2, confined_opening_nearby=True, accessible_from_air=False)
    snake = _snake(comm=0.4, position=(10, 10, 0))
    snake.movement_status = "moving"
    world = _world(_uav("uav_00", "scout"), _uav("uav_01", "relay"),
                    _uav("uav_02", "carrier", position=(10, 10, 0)), snake, targets=[target])
    decisions = RuleBasedPlanner().decide(world)
    assert decisions["uav_01"].action == "REPOSITION"
