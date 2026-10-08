"""Canonical HYDRA-X state model (spec_doc-2.md sections 9-12).

Dataclasses only -- no fusion/decision logic here (see fusion.py / hsn/).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional


class AgentType(str, Enum):
    UAV = "uav"
    SNAKE = "snake"


class HealthStatus(str, Enum):
    NORMAL = "normal"
    DEGRADED = "degraded"
    FAULT = "fault"


class DeploymentState(str, Enum):
    """Snake payload deployment state machine (spec section 33)."""
    STOWED = "STOWED"
    ARMED = "ARMED"
    READY = "READY"
    DEPLOYING = "DEPLOYING"
    DEPLOYED = "DEPLOYED"
    ABORT = "ABORT"
    RECOVERING = "RECOVERING"
    RECOVERED = "RECOVERED"
    FAULT = "FAULT"


def dist(a: list[float], b: list[float]) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


@dataclass
class AgentState:
    """Union state for UAV and snake agents (spec sections 10-11)."""
    agent_id: str
    agent_type: AgentType
    timestamp: float = 0.0
    position: list[float] = field(default_factory=lambda: [0.0, 0.0, 0.0])
    orientation: list[float] = field(default_factory=lambda: [0.0, 0.0, 0.0])
    velocity: list[float] = field(default_factory=lambda: [0.0, 0.0, 0.0])
    battery_percentage: float = 100.0
    estimated_remaining_time_sec: float = 0.0
    communication_quality: float = 1.0
    packet_loss: float = 0.0
    latency_ms: float = 0.0
    current_role: str = "unassigned"
    current_task: str = "standby"
    health_status: HealthStatus = HealthStatus.NORMAL
    capabilities: dict = field(default_factory=dict)

    # UAV-specific (ignored / default for snakes)
    payload_type: Optional[str] = None
    payload_status: str = "none"
    deployment_state: DeploymentState = DeploymentState.STOWED

    # Snake-specific (ignored / default for UAVs)
    gas_level: float = 0.0
    temperature_c: float = 20.0
    joint_health: float = 1.0
    movement_status: str = "idle"

    def is_uav(self) -> bool:
        return self.agent_type == AgentType.UAV

    def is_snake(self) -> bool:
        return self.agent_type == AgentType.SNAKE

    def has_capability(self, name: str) -> bool:
        return bool(self.capabilities.get(name, False))


@dataclass
class Observation:
    """Timestamped observation object with provenance (spec section 8.3)."""
    observation_id: str
    source_agent: str
    timestamp: float
    sensor_type: str
    value: object
    confidence: float = 1.0
    uncertainty: float = 0.0
    position: list[float] = field(default_factory=lambda: [0.0, 0.0, 0.0])
    coordinate_frame: str = "world"
    world_reference: str = "mission_map_v1"
    observation_type: str = ""


@dataclass
class Target:
    """A detected survivor/target candidate, tracked over time."""
    target_id: str
    position: list[float]
    target_type: str = "survivor_candidate"
    confidence: float = 0.0
    confirmations: int = 0
    accessible_from_air: Optional[bool] = None
    confined_opening_nearby: bool = False
    last_seen: float = 0.0
    resolved: bool = False


@dataclass
class Hazard:
    """A detected environmental hazard (gas, heat, structural, etc.)."""
    hazard_id: str
    hazard_type: str
    position: list[float]
    severity: float = 0.0
    confidence: float = 0.0
    last_updated: float = 0.0


@dataclass
class CommEdge:
    """A directed/undirected communication edge between two agents (spec section 14.3)."""
    a: str
    b: str
    rssi_dbm: float = -50.0
    latency_ms: float = 20.0
    packet_loss: float = 0.0
    distance: float = 0.0
    link_quality: float = 1.0


@dataclass
class WorldState:
    """Unified world-state representation (spec section 9.2)."""
    mission: dict = field(default_factory=dict)
    environment: dict = field(default_factory=dict)
    agents: dict[str, AgentState] = field(default_factory=dict)
    targets: dict[str, Target] = field(default_factory=dict)
    hazards: dict[str, Hazard] = field(default_factory=dict)
    communication: dict[str, CommEdge] = field(default_factory=dict)
    resources: dict = field(default_factory=dict)
    events: list[dict] = field(default_factory=list)
    timestamp: float = 0.0

    def agents_by_type(self, agent_type: AgentType) -> list[AgentState]:
        return [a for a in self.agents.values() if a.agent_type == agent_type]

    def uavs(self) -> list[AgentState]:
        return self.agents_by_type(AgentType.UAV)

    def snake(self) -> Optional[AgentState]:
        snakes = self.agents_by_type(AgentType.SNAKE)
        return snakes[0] if snakes else None

    def unresolved_targets(self) -> list[Target]:
        return [t for t in self.targets.values() if not t.resolved]
