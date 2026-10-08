"""Deterministic rule-based mission planner (spec_doc-2.md section 47, Phase 2).

This is the project's first required milestone per spec section 66/47:
"establish expected behavior / create a test oracle / create demonstrations /
verify interfaces" before any learned component exists. It also doubles as
the FM-05 fallback ("neural inference unavailable -> fall back to
deterministic policy", section 52) and as the expert-demonstration source for
Stage-A behavior cloning (section 26) used to train the HSN policies.

Deliberately simple and auditable: every branch maps directly to one of the
spec's section-23 decision scenarios.
"""
from __future__ import annotations

from hydra_x.config import load_thresholds
from hydra_x.decision import Decision
from hydra_x.world_model.state import DeploymentState, Target, WorldState, dist

CONFIRMATIONS_TO_TRUST = 2


class RuleBasedPlanner:
    def __init__(self, thresholds: dict | None = None):
        self.thresholds = thresholds or load_thresholds()
        self._decision_seq = 0

    def _next_id(self) -> str:
        self._decision_seq += 1
        return f"dec_{self._decision_seq:05d}"

    def _pick_primary_target(self, world: WorldState) -> Target | None:
        candidates = [t for t in world.unresolved_targets() if t.confirmations >= 1]
        if not candidates:
            return None
        # Prefer confirmed-trusted targets, then by confidence.
        candidates.sort(key=lambda t: (t.confirmations >= CONFIRMATIONS_TO_TRUST, t.confidence), reverse=True)
        return candidates[0]

    def infer_phase(self, world: WorldState) -> str:
        """Expert mission-phase label for behavior-cloning the Meta-Controller
        (spec section 26, Stage A). Mirrors `decide`'s own branch selection so
        the label always matches the action set actually produced below.
        """
        snake = world.snake()
        s = self.thresholds["safety"]["snake"]
        if snake is not None:
            if snake.gas_level > s["max_gas"] or snake.temperature_c > s["max_temperature_c"]:
                return "HAZARD_RESPONSE"
            if snake.deployment_state == DeploymentState.DEPLOYED and snake.battery_percentage / 100.0 < s["min_battery_return"]:
                return "RECOVERY"

        target = self._pick_primary_target(world)
        if target is None:
            return "RECON"
        if not target.confined_opening_nearby and target.accessible_from_air is not False:
            return "OPEN_AREA_APPROACH"
        return "CONFINED_SEARCH"

    def decide(self, world: WorldState) -> dict[str, Decision]:
        uavs_by_role = {u.current_role: u for u in world.uavs()}
        scout = uavs_by_role.get("scout")
        relay = uavs_by_role.get("relay")
        carrier = uavs_by_role.get("carrier")
        snake = world.snake()
        decisions: dict[str, Decision] = {}

        target = self._pick_primary_target(world)

        if target is None:
            decisions.update(self._idle_scenario(scout, relay, carrier, snake))
        elif not target.confined_opening_nearby and target.accessible_from_air is not False:
            decisions.update(self._open_area_scenario(scout, relay, carrier, snake, target))
        else:
            decisions.update(self._confined_scenario(scout, relay, carrier, snake, target, world))

        self._apply_snake_health_overrides(decisions, snake)
        self._apply_relay_degradation(decisions, relay, snake)
        self._apply_uav_failure_handling(decisions, scout, relay, carrier)
        return decisions

    # ---- scenario branches (spec section 23) ---------------------------
    def _idle_scenario(self, scout, relay, carrier, snake) -> dict[str, Decision]:
        out = {}
        if scout:
            out[scout.agent_id] = self._mk(scout.agent_id, "SCOUT_AREA", 0.6, "No confirmed target yet; continue area search.")
        if relay:
            out[relay.agent_id] = self._mk(relay.agent_id, "ACT_AS_RELAY", 0.6, "Maintain network coverage while idle.")
        if carrier:
            out[carrier.agent_id] = self._mk(carrier.agent_id, "HOLD_POSITION", 0.6, "No deployment task yet.")
        if snake:
            out[snake.agent_id] = self._mk(snake.agent_id, "WAIT", 0.9, "No deployment requested.")
        return out

    def _open_area_scenario(self, scout, relay, carrier, snake, target: Target) -> dict[str, Decision]:
        out = {}
        if scout:
            action = "OBSERVE_TARGET" if dist(scout.position, target.position) < 10 else "APPROACH_TARGET"
            out[scout.agent_id] = self._mk(
                scout.agent_id, action, target.confidence,
                "Survivor candidate accessible from air; scout investigates directly.",
                target_id=target.target_id,
                factors={"survivor_detected": target.confidence, "uav_accessibility": True},
            )
        if carrier:
            out[carrier.agent_id] = self._mk(carrier.agent_id, "HOLD_POSITION", 0.6, "Snake not required for open-area target.")
        if relay:
            out[relay.agent_id] = self._mk(relay.agent_id, "ACT_AS_RELAY", 0.6, "Maintain link to scout during approach.")
        if snake:
            out[snake.agent_id] = self._mk(snake.agent_id, "WAIT", 0.9, "Target is reachable by air; snake not deployed.")
        return out

    def _confined_scenario(self, scout, relay, carrier, snake, target: Target, world: WorldState) -> dict[str, Decision]:
        out = {}
        snake_available = bool(snake) and snake.health_status.value == "normal" and not snake.payload_status == "deployed_fault"
        snake_safe = bool(snake) and snake.battery_percentage / 100.0 >= self.thresholds["safety"]["snake"]["min_battery_return"]

        if scout:
            out[scout.agent_id] = self._mk(
                scout.agent_id, "OBSERVE_TARGET", target.confidence,
                "Confined target; scout observes surrounding area while snake handles entry.",
                target_id=target.target_id,
            )

        if not snake_available or not snake_safe:
            if carrier:
                out[carrier.agent_id] = self._mk(
                    carrier.agent_id, "REQUEST_HELP", 0.5,
                    "Confined target requires snake but it is unavailable or unsafe to deploy.",
                    factors={"snake_available": snake_available, "snake_safe": snake_safe},
                )
            if relay:
                out[relay.agent_id] = self._mk(relay.agent_id, "ACT_AS_RELAY", 0.5, "Maintain network while awaiting assistance.")
            if snake:
                still_deployed = snake.movement_status == "moving"
                out[snake.agent_id] = self._mk(
                    snake.agent_id, "RETURN" if still_deployed else "WAIT", 0.8,
                    "Snake battery/health below safe deployment margin.",
                    factors={"snake_battery": snake.battery_percentage / 100.0},
                )
            return out

        if carrier and snake and not snake.movement_status == "moving" and snake.deployment_state != DeploymentState.DEPLOYED:
            d_to_opening = dist(carrier.position, target.position)
            if d_to_opening < 3.0:
                out[carrier.agent_id] = self._mk(
                    carrier.agent_id, "DEPLOY_SNAKE", target.confidence,
                    "Confined target requires a platform capable of entering the detected opening.",
                    target_id=target.target_id,
                    factors={"survivor_detected": target.confidence, "confined_opening_detected": True,
                             "uav_accessibility": False, "snake_available": True,
                             "snake_battery": snake.battery_percentage / 100.0},
                    required_conditions={"snake_battery_min": self.thresholds["safety"]["snake"]["min_battery_return"],
                                          "communication_min": self.thresholds["safety"]["snake"]["min_communication"]},
                )
                out[snake.agent_id] = self._mk(snake.agent_id, "DEPLOY", 0.9, "Carrier at deployment site.")
            else:
                out[carrier.agent_id] = self._mk(
                    carrier.agent_id, "APPROACH_DEPLOYMENT_SITE", target.confidence,
                    "Moving to deployment position near confined opening.", target_id=target.target_id,
                )
                out[snake.agent_id] = self._mk(snake.agent_id, "WAIT", 0.8, "Awaiting carrier to reach deployment site.")
        elif snake:
            d_to_target = dist(snake.position, target.position)
            action = "APPROACH_SURVIVOR" if d_to_target < 15 else "EXPLORE"
            out[snake.agent_id] = self._mk(
                snake.agent_id, action, target.confidence, "Snake deployed; continuing confined-space reconnaissance.",
                target_id=target.target_id,
            )
            if carrier:
                out[carrier.agent_id] = self._mk(carrier.agent_id, "SUPPORT_SNAKE", 0.6, "Carrier on standby to support/recover snake.")

        if relay:
            out[relay.agent_id] = self._mk(relay.agent_id, "ACT_AS_RELAY", 0.7, "Relay prioritised for snake communication.")
        return out

    # ---- cross-cutting conditions (scenarios 3-8) -----------------------
    def _apply_snake_health_overrides(self, decisions: dict[str, Decision], snake) -> None:
        if not snake:
            return
        s = self.thresholds["safety"]["snake"]
        battery_frac = snake.battery_percentage / 100.0
        if battery_frac < s["min_battery_return"] and snake.agent_id in decisions:
            decisions[snake.agent_id] = self._mk(
                snake.agent_id, "RETURN", 0.9,
                f"Snake battery {battery_frac:.0%} below return margin {s['min_battery_return']:.0%}.",
                factors={"snake_battery": battery_frac},
            )

    def _apply_relay_degradation(self, decisions: dict[str, Decision], relay, snake) -> None:
        if not relay or not snake:
            return
        if snake.communication_quality < self.thresholds["safety"]["snake"]["min_communication"] + 0.1:
            decisions[relay.agent_id] = self._mk(
                relay.agent_id, "REPOSITION", 0.8,
                f"Snake link quality {snake.communication_quality:.2f} degrading; repositioning relay closer.",
                factors={"snake_communication_quality": snake.communication_quality},
            )

    def _apply_uav_failure_handling(self, decisions: dict[str, Decision], scout, relay, carrier) -> None:
        for role_agent, label in ((scout, "scout"), (relay, "relay"), (carrier, "carrier")):
            if role_agent is not None and role_agent.health_status.value == "fault":
                decisions.pop(role_agent.agent_id, None)

    def _mk(self, agent_id: str, action: str, confidence: float, reason: str, *,
            target_id: str | None = None, factors: dict | None = None,
            required_conditions: dict | None = None) -> Decision:
        return Decision(
            decision_id=self._next_id(), agent_id=agent_id, action=action, confidence=confidence,
            target_id=target_id, reason=reason, factors=factors or {},
            required_conditions=required_conditions or {}, source="rule_based",
        )
