import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from hydra_x.decision import Decision
from hydra_x.hsn.safety_shield import SafetyShield
from hydra_x.world_model.state import AgentState, AgentType, WorldState


def _snake(**kwargs):
    defaults = dict(agent_id="snake_01", agent_type=AgentType.SNAKE, battery_percentage=100.0,
                     communication_quality=1.0, gas_level=0.0, temperature_c=20.0, joint_health=1.0)
    defaults.update(kwargs)
    return AgentState(**defaults)


def test_high_gas_forces_retreat():
    shield = SafetyShield()
    snake = _snake(gas_level=0.9)
    decision = Decision(decision_id="d1", agent_id="snake_01", action="EXPLORE", confidence=0.8)
    result = shield.validate(decision, snake, WorldState())
    assert result.action == "RETREAT"
    assert result.safety_result.status == "modified"
    assert any("gas" in v for v in result.safety_result.violations)


def test_low_snake_battery_forces_return():
    shield = SafetyShield()
    snake = _snake(battery_percentage=10.0)
    decision = Decision(decision_id="d2", agent_id="snake_01", action="EXPLORE", confidence=0.8)
    result = shield.validate(decision, snake, WorldState())
    assert result.action == "RETURN"


def test_approved_when_nothing_violated():
    shield = SafetyShield()
    snake = _snake()
    decision = Decision(decision_id="d3", agent_id="snake_01", action="EXPLORE", confidence=0.8)
    result = shield.validate(decision, snake, WorldState())
    assert result.action == "EXPLORE"
    assert result.safety_result.status == "approved"
    assert result.safety_result.violations == []


def test_uav_low_battery_forces_rtb():
    shield = SafetyShield()
    uav = AgentState(agent_id="uav_00", agent_type=AgentType.UAV, battery_percentage=5.0,
                      communication_quality=1.0)
    decision = Decision(decision_id="d4", agent_id="uav_00", action="SCOUT_AREA", confidence=0.8)
    result = shield.validate(decision, uav, WorldState())
    assert result.action == "RETURN_TO_BASE"
