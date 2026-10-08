"""Shared decision/explanation contract (spec_doc-2.md sections 21, 39.3-39.4).

Both the rule-based planner (Phase 2 baseline / FM-05 fallback) and the HSN
pipeline emit `Decision` objects in this same shape, so the safety shield,
embodiment adapters, and evaluation code are decision-source-agnostic.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional


@dataclass
class SafetyResult:
    status: str = "pending"  # approved | modified | blocked | pending
    original_action: str = ""
    final_action: str = ""
    violations: list[str] = field(default_factory=list)
    rules_checked: list[str] = field(default_factory=list)


@dataclass
class Decision:
    decision_id: str
    agent_id: str
    action: str
    confidence: float = 1.0
    task_id: Optional[str] = None
    target_id: Optional[str] = None
    priority: str = "normal"
    reason: str = ""
    factors: dict = field(default_factory=dict)
    required_conditions: dict = field(default_factory=dict)
    safety_result: SafetyResult = field(default_factory=SafetyResult)
    source: str = "rule_based"  # rule_based | hsn

    def to_dict(self) -> dict:
        return {
            "decision_id": self.decision_id,
            "agent_id": self.agent_id,
            "task_id": self.task_id,
            "action": self.action,
            "target_id": self.target_id,
            "priority": self.priority,
            "confidence": self.confidence,
            "reason": self.reason,
            "factors": self.factors,
            "required_conditions": self.required_conditions,
            "safety_result": {
                "status": self.safety_result.status,
                "original_action": self.safety_result.original_action,
                "final_action": self.safety_result.final_action,
                "violations": list(self.safety_result.violations),
                "rules_checked": list(self.safety_result.rules_checked),
            },
            "source": self.source,
        }
