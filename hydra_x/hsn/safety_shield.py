"""Safety Shield -- spec_doc-2.md sections 19-20.

Deterministic, final layer between any proposed decision (rule-based or
learned) and execution. Thresholds come from hydra_x/config.py (section 55:
"no safety threshold should be hardcoded in model code"). Only the discrete
action shield (section 19.3) is implemented -- continuous-command projection
(section 19.4) is explicitly out of scope here since this project has no
continuous low-level control surface (that lives in the flight
controller/embedded layer, which is excluded per the user's hardware
exclusion).
"""
from __future__ import annotations

from hydra_x.config import load_thresholds
from hydra_x.decision import Decision, SafetyResult
from hydra_x.world_model.state import AgentState, WorldState

# Priority order for a dangerous condition (spec section 20):
# 1. stop harmful motion  2. preserve agent  3. preserve communication
# 4. recover/retreat  5. replan  6. resume exploration
SNAKE_SAFE_SET_GAS = {"RETREAT", "STOP"}
SNAKE_SAFE_SET_COMM = {"WAIT", "RETREAT", "REQUEST_RELAY", "STOP"}
UAV_SAFE_SET_COMM = {"HOLD_POSITION", "RETURN_TO_BASE"}


class SafetyShield:
    def __init__(self, thresholds: dict | None = None):
        self.thresholds = thresholds or load_thresholds()

    def validate(self, decision: Decision, agent: AgentState, world: WorldState) -> Decision:
        result = SafetyResult(
            original_action=decision.action, final_action=decision.action, status="approved",
        )
        rules_checked: list[str] = []
        violations: list[str] = []
        final_action = decision.action

        if agent.is_snake():
            s = self.thresholds["safety"]["snake"]
            rules_checked += ["gas", "temperature", "communication", "battery", "joint_health"]

            if agent.gas_level > s["max_gas"]:
                violations.append(f"gas {agent.gas_level:.2f} > max {s['max_gas']:.2f}")
                if final_action not in SNAKE_SAFE_SET_GAS:
                    final_action = "RETREAT"

            if agent.temperature_c > s["max_temperature_c"]:
                violations.append(f"temperature {agent.temperature_c:.1f} > max {s['max_temperature_c']:.1f}")
                if final_action not in SNAKE_SAFE_SET_GAS:
                    final_action = "RETREAT"

            if agent.communication_quality < s["min_communication"]:
                violations.append(f"communication {agent.communication_quality:.2f} < min {s['min_communication']:.2f}")
                if final_action not in SNAKE_SAFE_SET_COMM:
                    final_action = "REQUEST_RELAY" if final_action not in ("ENTER_OPENING", "EXPLORE", "MOVE_FORWARD") else "RETREAT"

            if agent.battery_percentage / 100.0 < s["min_battery_return"]:
                violations.append(f"battery {agent.battery_percentage:.0f}% below return margin")
                final_action = "RETURN"

            if agent.joint_health < s["min_joint_health"]:
                violations.append(f"joint_health {agent.joint_health:.2f} below min {s['min_joint_health']:.2f}")
                final_action = "STOP"

        else:
            u = self.thresholds["safety"]["uav"]
            rules_checked += ["battery", "communication"]

            if agent.battery_percentage / 100.0 < u["min_battery_return"]:
                violations.append(f"battery {agent.battery_percentage:.0f}% below return margin")
                final_action = "RETURN_TO_BASE"

            if agent.communication_quality < u["min_communication"] and final_action not in UAV_SAFE_SET_COMM:
                violations.append(f"communication {agent.communication_quality:.2f} < min {u['min_communication']:.2f}")
                final_action = "HOLD_POSITION"

        result.rules_checked = rules_checked
        result.violations = violations
        result.final_action = final_action
        result.status = "approved" if not violations else ("modified" if final_action != decision.action else "modified")
        if not violations:
            result.status = "approved"

        decision.action = final_action
        decision.safety_result = result
        return decision
