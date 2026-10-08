"""Task Assignment / Conflict Resolution -- spec_doc-2.md section 16.

Deliberately NOT a learned module. The spec frames this as the layer that
prevents two agents from both choosing themselves for the same exclusive
task (section 16.1) -- that's a constrained-matching problem with legible
inputs (capability, distance, battery, comms, current commitments), and
solving it with an auditable greedy/scoring algorithm keeps task assignment
independently inspectable from whatever the policies predict, per principle
P5 (explainability) and P3 (safety outside the learned policy).
"""
from __future__ import annotations

from hydra_x.world_model.state import AgentState, WorldState, dist

EXCLUSIVE_TASKS = {"deploy_snake", "confined_recon"}


def _score(agent: AgentState, required_capabilities: list[str], target_pos: list[float] | None,
           already_committed: bool) -> float:
    if required_capabilities and not all(agent.has_capability(c) for c in required_capabilities):
        return -1e9  # hard capability gate
    distance_term = 0.0
    if target_pos is not None:
        d = dist(agent.position, target_pos)
        distance_term = -min(1.0, d / 200.0)
    battery_term = agent.battery_percentage / 100.0
    comm_term = agent.communication_quality
    busy_penalty = 0.3 if already_committed else 0.0
    return 1.0 * distance_term + 0.6 * battery_term + 0.4 * comm_term - busy_penalty


class TaskAssignment:
    def __init__(self):
        self._seq = 0
        self.commitments: dict[str, str] = {}  # agent_id -> task_type

    def _next_task_id(self) -> str:
        self._seq += 1
        return f"task_{self._seq:04d}"

    def assign(self, task_type: str, required_capabilities: list[str], world: WorldState,
               target_pos: list[float] | None = None, priority: str = "normal", deadline: float = 120.0) -> dict:
        candidates = list(world.agents.values())
        scored = sorted(
            candidates,
            key=lambda a: _score(a, required_capabilities, target_pos, self.commitments.get(a.agent_id) not in (None, task_type)),
            reverse=True,
        )
        feasible = [a for a in scored if _score(a, required_capabilities, target_pos, False) > -1e8]
        if not feasible:
            return {
                "task_id": self._next_task_id(), "task_type": task_type, "assigned_agent": None,
                "support_agents": [], "priority": priority, "deadline": deadline,
                "reason": "no agent meets required capabilities",
            }

        primary = feasible[0]
        support = [a.agent_id for a in feasible[1:3] if a.agent_id != primary.agent_id]

        if task_type in EXCLUSIVE_TASKS:
            self.commitments[primary.agent_id] = task_type

        return {
            "task_id": self._next_task_id(),
            "task_type": task_type,
            "assigned_agent": primary.agent_id,
            "support_agents": support,
            "priority": priority,
            "deadline": deadline,
        }

    def release(self, agent_id: str) -> None:
        self.commitments.pop(agent_id, None)
