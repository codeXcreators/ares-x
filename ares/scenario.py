"""Scenario loading: turns a YAML file into plain dataclasses.

The autonomy code never reads YAML directly - everything scenario-specific
flows through this module so new scenarios never require code changes.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
import random
from typing import Any
import yaml


@dataclass
class PoISpec:
    id: str
    position: list[float]
    priority: float
    required_data: list[str] = field(default_factory=list)
    deadline: float = 0.0
    risk: float = 0.0


@dataclass
class ScenarioEvent:
    time: float
    type: str
    data: dict[str, Any]
    time_window: tuple[float, float] | None = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ScenarioEvent":
        if "time_window" not in data:
            return cls(data["time"], data["type"], data)
        if "time" in data:
            raise ValueError("A scenario event must specify time or time_window, not both")
        start, end = data["time_window"]
        if not (math.isfinite(start) and math.isfinite(end) and 0 <= start <= end):
            raise ValueError("time_window must contain ordered, finite, nonnegative seconds")
        return cls(start, data["type"], data, (start, end))


@dataclass
class Scenario:
    name: str
    seed: int
    duration_seconds: float
    dt_seconds: float
    geofence_min: list[float]
    geofence_max: list[float]
    gcs_position: list[float]
    uav_count: int
    battery_percent: float
    max_speed_mps: float
    comm_range_m: float
    battery_drain_rate: float
    battery_drain_rate_relay_bonus: float
    battery_reserve_pct: float
    home_position: list[float]
    pois: list[PoISpec]
    events: list[ScenarioEvent]
    # optional true-vehicle parameters for the dynamic flight model
    # (alpha, mass, drag_coeff, wind); ignored by the kinematic simulator
    dynamics: dict[str, Any] | None = None
    repeat_surveys: bool = True

    def resolve_events(self) -> list[ScenarioEvent]:
        rng = random.Random(self.seed)
        events = [
            event if event.time_window is None else ScenarioEvent(
                rng.uniform(*event.time_window), event.type, event.data
            )
            for event in self.events
        ]
        return sorted(events, key=lambda event: event.time)

    @staticmethod
    def load(path: str) -> "Scenario":
        with open(path) as f:
            raw = yaml.safe_load(f)
        return Scenario.from_dict(raw)

    @staticmethod
    def from_dict(raw: dict) -> "Scenario":
        sc = raw["scenario"]
        swarm = raw["swarm"]
        gcs = raw["gcs"]

        pois = [
            PoISpec(
                id=p["id"],
                position=p["position"],
                priority=p["priority"],
                required_data=p.get("required_data", []),
                deadline=p.get("deadline", 0.0),
                risk=p.get("risk", 0.0),
            )
            for p in raw.get("pois", [])
        ]

        events = sorted(
            (
                ScenarioEvent.from_dict(e)
                for e in raw.get("events", [])
            ),
            key=lambda e: e.time,
        )

        return Scenario(
            name=sc["name"],
            seed=sc.get("seed", 0),
            duration_seconds=sc["duration_seconds"],
            dt_seconds=sc.get("dt_seconds", 1.0),
            geofence_min=sc["geofence"]["min"],
            geofence_max=sc["geofence"]["max"],
            gcs_position=gcs["position"],
            uav_count=swarm["count"],
            battery_percent=swarm.get("battery_percent", 100.0),
            max_speed_mps=swarm.get("max_speed_mps", 10.0),
            comm_range_m=swarm.get("comm_range_m", 120.0),
            battery_drain_rate=swarm.get("battery_drain_rate_pct_per_s", 0.03),
            battery_drain_rate_relay_bonus=swarm.get(
                "battery_drain_rate_relay_bonus", 0.0
            ),
            battery_reserve_pct=swarm.get("battery_reserve_pct", 20.0),
            home_position=swarm.get("home_position", gcs["position"]),
            pois=pois,
            events=events,
            dynamics=raw.get("dynamics"),
            repeat_surveys=sc.get("repeat_surveys", True),
        )
