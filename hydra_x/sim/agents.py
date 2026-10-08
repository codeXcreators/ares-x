"""Minimal agent kinematics/sensor/battery simulation for HYDRA-X (spec section 29).

Deliberately simple point-mass motion (this is a decision-architecture
testbed, not a flight dynamics simulator -- ares-x's ares/dynamics.py already
covers physically-grounded UAV dynamics for that purpose). What matters here
is that agents have believable battery drain, noisy sensors, and a
communication quality that degrades with distance/obstruction so the HSN
layers (TWE, SGN, safety shield) have real signal to react to.
"""
from __future__ import annotations

import math
import random

from hydra_x.world_model.state import AgentState, AgentType, DeploymentState, HealthStatus, dist

GROUND_STATION = [0.0, 0.0, 0.0]

UAV_CAPABILITIES = {
    "scout": {
        "aerial_navigation": True, "wide_area_observation": True, "mapping": True,
        "thermal_detection": True, "depth_detection": True, "payload_delivery": False,
        "snake_deployment": False, "confined_space_entry": False, "communication_relay": True,
    },
    "relay": {
        "aerial_navigation": True, "wide_area_observation": False, "mapping": False,
        "thermal_detection": False, "depth_detection": False, "payload_delivery": False,
        "snake_deployment": False, "confined_space_entry": False, "communication_relay": True,
    },
    "carrier": {
        "aerial_navigation": True, "wide_area_observation": True, "mapping": False,
        "thermal_detection": False, "depth_detection": True, "payload_delivery": True,
        "snake_deployment": True, "confined_space_entry": False, "communication_relay": True,
    },
}

SNAKE_CAPABILITIES = {
    "confined_space_entry": True, "visual_recon": True, "gas_detection": True,
    "temperature_detection": True, "audio_communication": True,
    "wide_area_mapping": False, "aerial_navigation": False, "survivor_extraction": False,
}

UAV_MAX_SPEED = 8.0  # m/s
SNAKE_MAX_SPEED = 0.6  # m/s
UAV_BATTERY_DRAIN_PER_SEC = 100.0 / (18 * 60)  # ~18 min flight time
SNAKE_BATTERY_DRAIN_PER_SEC = 100.0 / (12 * 60)  # ~12 min on battery


class AgentSim:
    def __init__(self, agent_id: str, agent_type: AgentType, position: list[float], rng: random.Random):
        self.rng = rng
        self.target: list[float] | None = None
        self.state = AgentState(
            agent_id=agent_id, agent_type=agent_type, position=list(position),
            battery_percentage=100.0,
        )

    def set_target(self, position: list[float]) -> None:
        self.target = list(position)

    def step(self, dt: float, max_speed: float, battery_drain_per_sec: float) -> None:
        if self.target is not None:
            to_target = [t - p for t, p in zip(self.target, self.state.position)]
            d = math.sqrt(sum(c * c for c in to_target))
            if d > 1e-6:
                step_dist = min(max_speed * dt, d)
                self.state.velocity = [c / d * (step_dist / dt if dt > 0 else 0) for c in to_target]
                self.state.position = [p + c / d * step_dist for p, c in zip(self.state.position, to_target)]
        else:
            self.state.velocity = [0.0, 0.0, 0.0]

        self.state.battery_percentage = max(0.0, self.state.battery_percentage - battery_drain_per_sec * dt)
        self.state.estimated_remaining_time_sec = (
            self.state.battery_percentage / battery_drain_per_sec if battery_drain_per_sec > 0 else 1e9
        )
        if self.state.battery_percentage <= 0.0:
            self.state.health_status = HealthStatus.FAULT
        self.state.timestamp += dt


class UAVSim(AgentSim):
    def __init__(self, agent_id: str, role: str, position: list[float], rng: random.Random):
        super().__init__(agent_id, AgentType.UAV, position, rng)
        self.role = role
        self.state.current_role = role
        self.state.capabilities = dict(UAV_CAPABILITIES[role])
        if role == "carrier":
            self.state.payload_type = "snake"
            self.state.payload_status = "available"
            self.state.deployment_state = DeploymentState.STOWED

    def step(self, dt: float) -> None:
        super().step(dt, UAV_MAX_SPEED, UAV_BATTERY_DRAIN_PER_SEC)


class SnakeSim(AgentSim):
    def __init__(self, agent_id: str, position: list[float], rng: random.Random):
        super().__init__(agent_id, AgentType.SNAKE, position, rng)
        self.state.capabilities = dict(SNAKE_CAPABILITIES)
        self.deployed = False
        self.state.movement_status = "idle"
        self.state.joint_health = 1.0

    def step(self, dt: float, gas_sources, nearest_gas_severity: float = 0.0) -> None:
        if not self.deployed:
            self.state.velocity = [0.0, 0.0, 0.0]
            self.state.timestamp += dt
            return
        super().step(dt, SNAKE_MAX_SPEED, SNAKE_BATTERY_DRAIN_PER_SEC)
        self.state.movement_status = "moving" if self.target else "holding"
        self.state.gas_level = nearest_gas_severity
        self.state.temperature_c = 20.0 + 15.0 * nearest_gas_severity + self.rng.uniform(-0.5, 0.5)
        # Small chance of mechanical wear per tick of movement.
        if self.target and self.rng.random() < 0.0005:
            self.state.joint_health = max(0.0, self.state.joint_health - self.rng.uniform(0.05, 0.2))
            if self.state.joint_health < 0.4:
                self.state.health_status = HealthStatus.DEGRADED


def comm_quality_for(position: list[float], rng: random.Random, dropout_prob: float = 0.0) -> tuple[float, float, float, float]:
    """Simple log-distance link model to the ground station.
    Returns (quality in [0,1], rssi_dbm, packet_loss, latency_ms).

    Calibrated so quality stays near 1.0 within the scenario's normal
    operating radius (scenarios span up to ~300m from the ground station,
    see sim/scenario.py's bounds) and only degrades meaningfully beyond
    that -- an earlier version of this formula gave only ~0.22 quality at
    just 10m, which permanently tripped the UAV safety shield's
    min_communication threshold for any UAV that moved away from the
    ground station at all (i.e. any UAV actually doing its job).
    """
    d = max(1.0, dist(position, GROUND_STATION))
    path_loss_db = 20.0 * math.log10(d)
    rssi = -20.0 - path_loss_db + rng.uniform(-2.0, 2.0)
    quality = max(0.0, min(1.0, 1.0 - (max(0.0, -rssi - 50.0) / 40.0)))
    if rng.random() < dropout_prob:
        quality *= 0.3
    packet_loss = max(0.0, min(1.0, (1.0 - quality) * 0.6))
    latency = 15.0 + (1.0 - quality) * 150.0
    return quality, rssi, packet_loss, latency
