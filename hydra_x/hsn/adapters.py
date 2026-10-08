"""Embodiment adapters -- spec_doc-2.md section 18.

Deterministic translation of an abstract action (+ WorldState context) into
the platform-specific command dict the simulator understands
(target_position / deploy_snake / retreat / stop). This is intentionally the
only place abstract actions become concrete positions/flags -- neither the
policies nor the safety shield should need to know the simulator's command
schema.
"""
from __future__ import annotations

from hydra_x.world_model.state import AgentState, WorldState, dist

HOVER_STANDOFF_M = 8.0
GROUND_STATION = [0.0, 0.0, 0.0]


def _nearest_target(agent: AgentState, world: WorldState):
    targets = list(world.targets.values())
    if not targets:
        return None
    return min(targets, key=lambda t: dist(agent.position, t.position))


def uav_adapter(agent: AgentState, action: str, world: WorldState, target_id: str | None = None) -> dict:
    target = world.targets.get(target_id) if target_id else _nearest_target(agent, world)
    snake = world.snake()

    if action in ("APPROACH_TARGET", "OBSERVE_TARGET", "APPROACH_DEPLOYMENT_SITE"):
        if target is not None:
            return {"target_position": list(target.position)}
        return {}
    if action == "DEPLOY_SNAKE":
        cmd = {"deploy_snake": True}
        if target is not None:
            cmd["target_position"] = list(target.position)
        return cmd
    if action in ("ACT_AS_RELAY", "REPOSITION"):
        if snake is not None and snake.movement_status == "moving":
            midpoint = [(g + s) / 2 for g, s in zip(GROUND_STATION, snake.position)]
            return {"target_position": midpoint}
        if target is not None:
            midpoint = [(g + t) / 2 for g, t in zip(GROUND_STATION, target.position)]
            return {"target_position": midpoint}
        return {}
    if action in ("SCOUT_AREA", "MAP_AREA"):
        # Simple outward spiral from current position; a real implementation
        # would consult a coverage planner, which is out of this project's
        # ML scope.
        import math
        t = world.timestamp
        angle = t * 0.05
        radius = min(90.0, 20.0 + t * 0.2)
        return {"target_position": [radius * math.cos(angle) + 100.0, radius * math.sin(angle) + 100.0, 30.0]}
    if action in ("HOLD_POSITION", "SUPPORT_SNAKE"):
        return {"target_position": list(agent.position)}
    if action == "RETURN_TO_BASE":
        return {"target_position": list(GROUND_STATION[:2]) + [30.0]}
    if action == "RECOVER_SNAKE":
        if snake is not None:
            return {"target_position": list(snake.position)}
        return {}
    # REQUEST_HELP and anything unmapped: hold.
    return {"target_position": list(agent.position)}


def snake_adapter(agent: AgentState, action: str, world: WorldState, target_id: str | None = None) -> dict:
    target = world.targets.get(target_id) if target_id else _nearest_target(agent, world)

    if action in ("ENTER_OPENING", "EXPLORE", "MOVE_FORWARD", "APPROACH_SURVIVOR", "TRANSMIT_VIDEO"):
        if target is not None:
            return {"target_position": list(target.position)}
        return {}
    if action in ("RETREAT", "RETURN"):
        return {"retreat": True}
    if action == "STOP":
        return {"stop": True}
    if action == "DEPLOY":
        return {}
    # WAIT, TURN, REQUEST_RELAY, REQUEST_ASSISTANCE: stay put.
    return {}


def to_command(agent: AgentState, action: str, world: WorldState, target_id: str | None = None) -> dict:
    if agent.is_uav():
        return uav_adapter(agent, action, world, target_id)
    return snake_adapter(agent, action, world, target_id)
