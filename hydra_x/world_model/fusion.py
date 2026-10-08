"""Observation -> WorldState fusion (spec_doc-2.md sections 8-9).

Key rule from the spec (section 8.2): a raw sensor observation is never
dropped straight onto a local image region. It first becomes a timestamped
Observation object with provenance (source, position, coordinate frame,
confidence/uncertainty); only then does the WorldModel perform spatial and
temporal fusion into the shared WorldState.

This module is deliberately simple/deterministic (nearest-neighbour target
association by distance + confirmation counting, exponential-decay comms
features). The learned components (temporal trend detection, topology
reasoning) live in hsn/twe.py and hsn/sgn.py, which consume the WorldState
history this module produces rather than duplicating fusion logic.
"""
from __future__ import annotations

import math
from dataclasses import replace
from typing import Iterable

from hydra_x.world_model.state import (
    AgentState,
    CommEdge,
    Hazard,
    Observation,
    Target,
    WorldState,
    dist,
)

# Observations within this radius of an existing target are treated as
# re-detections of the same target rather than a new one.
TARGET_ASSOCIATION_RADIUS_M = 3.0
HAZARD_ASSOCIATION_RADIUS_M = 2.0
CONFIRMATIONS_TO_RESOLVE_ACCESS = 2


class WorldModel:
    """Owns the running WorldState and ingests telemetry/observations into it."""

    def __init__(self, mission: dict | None = None) -> None:
        self.state = WorldState(mission=mission or {})
        self._target_seq = 0
        self._hazard_seq = 0

    # ---- telemetry ----------------------------------------------------
    def ingest_agent_state(self, agent: AgentState) -> None:
        self.state.agents[agent.agent_id] = agent
        self.state.timestamp = max(self.state.timestamp, agent.timestamp)

    def ingest_comm_edge(self, edge: CommEdge) -> None:
        key = f"{edge.a}:{edge.b}"
        self.state.communication[key] = edge

    # ---- observations ---------------------------------------------------
    def ingest_observation(self, obs: Observation) -> None:
        """Fuse a single provenance-carrying Observation into the world state."""
        self.state.timestamp = max(self.state.timestamp, obs.timestamp)

        if obs.sensor_type in ("gas", "temperature", "thermal_hazard"):
            self._fuse_hazard(obs)
        elif obs.observation_type in ("person", "survivor", "survivor_candidate"):
            self._fuse_target(obs)
        elif obs.observation_type == "opening":
            self._fuse_opening(obs)
        elif obs.observation_type in ("animal", "hot_object"):
            # Deliberately NOT fused into a Target: the thermal detector
            # (perception/) exists specifically to tell these apart from a
            # human heat signature. Logging them (below) makes the rejection
            # visible/auditable instead of silently dropping the detection.
            self.state.events.append({
                "type": "THERMAL_FALSE_POSITIVE_SCREENED" if obs.observation_type == "hot_object" else "THERMAL_NON_HUMAN_SCREENED",
                "observation_id": obs.observation_id, "observation_type": obs.observation_type,
                "source_agent": obs.source_agent, "confidence": obs.confidence, "timestamp": obs.timestamp,
            })
        # Other observation types (rubble, building_damage, ...) are kept in
        # the raw event log for explainability but don't need dedicated
        # structured tracks for the HSN pipeline.
        self.state.events.append({
            "type": "OBSERVATION",
            "observation_id": obs.observation_id,
            "source_agent": obs.source_agent,
            "sensor_type": obs.sensor_type,
            "timestamp": obs.timestamp,
        })

    def _nearest(self, position: list[float], candidates: Iterable, radius: float):
        best, best_d = None, radius
        for c in candidates:
            d = dist(position, c.position)
            if d <= best_d:
                best, best_d = c, d
        return best

    def _fuse_target(self, obs: Observation) -> None:
        existing = self._nearest(obs.position, self.state.targets.values(), TARGET_ASSOCIATION_RADIUS_M)
        if existing is None:
            self._target_seq += 1
            tid = f"target_{self._target_seq:03d}"
            self.state.targets[tid] = Target(
                target_id=tid,
                position=list(obs.position),
                confidence=obs.confidence,
                confirmations=1,
                last_seen=obs.timestamp,
            )
            self.state.events.append({"type": "TARGET_DETECTED", "target_id": tid, "timestamp": obs.timestamp})
        else:
            existing.confirmations += 1
            existing.confidence = max(existing.confidence, obs.confidence)
            existing.last_seen = obs.timestamp
            # Weighted re-centre on repeated detections.
            existing.position = [
                0.7 * p + 0.3 * o for p, o in zip(existing.position, obs.position)
            ]

    def _fuse_opening(self, obs: Observation) -> None:
        target = self._nearest(obs.position, self.state.targets.values(), TARGET_ASSOCIATION_RADIUS_M * 2)
        if target is not None:
            target.confined_opening_nearby = True
            # A confined opening next to a candidate survivor means aerial
            # access to that specific candidate is not viable.
            target.accessible_from_air = False

    def _fuse_hazard(self, obs: Observation) -> None:
        hazard_type = "gas" if obs.sensor_type == "gas" else "temperature"
        severity = float(obs.value) if isinstance(obs.value, (int, float)) else 0.0
        existing = self._nearest(obs.position, self.state.hazards.values(), HAZARD_ASSOCIATION_RADIUS_M)
        if existing is None or existing.hazard_type != hazard_type:
            self._hazard_seq += 1
            hid = f"hazard_{self._hazard_seq:03d}"
            self.state.hazards[hid] = Hazard(
                hazard_id=hid, hazard_type=hazard_type, position=list(obs.position),
                severity=severity, confidence=obs.confidence, last_updated=obs.timestamp,
            )
        else:
            existing.severity = severity
            existing.confidence = obs.confidence
            existing.last_updated = obs.timestamp

    def mark_target_accessible(self, target_id: str, accessible: bool) -> None:
        if target_id in self.state.targets:
            self.state.targets[target_id].accessible_from_air = accessible

    def resolve_target(self, target_id: str) -> None:
        if target_id in self.state.targets:
            self.state.targets[target_id].resolved = True

    def snapshot(self) -> WorldState:
        """Returns the current WorldState (callers must not mutate it in place)."""
        return self.state
