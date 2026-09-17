"""Deterministic safety supervisor - higher priority than mission optimization
(section 13). Nothing in allocator/relay/recovery is allowed to bypass this."""
from __future__ import annotations

from .state import SwarmState, Role, dist
from .eventlog import EventLog

def _load_safety_config() -> dict:
    try:
        from . import config

        return config.load_safety_config()
    except Exception:
        return {"collision_distance_m": 3.0, "min_safe_separation_m": 8.0}


_SAFETY_CFG = _load_safety_config()
COLLISION_DISTANCE_M = _SAFETY_CFG["collision_distance_m"]
MIN_SAFE_SEPARATION_M = _SAFETY_CFG["min_safe_separation_m"]


class SafetySupervisor:
    def __init__(self, geofence_min: list[float], geofence_max: list[float]):
        self.geofence_min = geofence_min
        self.geofence_max = geofence_max

    def enforce_geofence(self, state: SwarmState, log: EventLog) -> None:
        for u in state.alive_uavs():
            clamped = list(u.position)
            violated = False
            for i in range(3):
                if clamped[i] < self.geofence_min[i]:
                    clamped[i] = self.geofence_min[i]
                    violated = True
                elif clamped[i] > self.geofence_max[i]:
                    clamped[i] = self.geofence_max[i]
                    violated = True
            if violated:
                state.geofence_violations += 1
                u.position = clamped
                log.emit(
                    state.time,
                    "SAFETY_OVERRIDE",
                    source=u.id,
                    trigger="geofence",
                    old_state="out_of_bounds",
                    new_state="clamped",
                    reason="position clamped to geofence boundary",
                )

    def check_separation(self, state: SwarmState, log: EventLog) -> None:
        """Counts a collision below COLLISION_DISTANCE_M *and* always
        pushes the pair apart below MIN_SAFE_SEPARATION_M (which is always
        the larger threshold) - previously the push-apart only ran in the
        d < MIN_SAFE_SEPARATION_M branch and was skipped entirely once a
        pair got closer than COLLISION_DISTANCE_M, so a genuine collision
        was never corrected and re-counted every tick for the rest of the
        run (98+ collisions in one generated-scenario run traced back to
        exactly this)."""
        alive = state.alive_uavs()
        for i, a in enumerate(alive):
            for b in alive[i + 1 :]:
                d = dist(a.position, b.position)
                if d < state.min_separation_observed:
                    state.min_separation_observed = d

                if d < COLLISION_DISTANCE_M:
                    state.collisions += 1
                    log.emit(
                        state.time,
                        "SAFETY_OVERRIDE",
                        source=f"{a.id},{b.id}",
                        trigger="min_separation",
                        old_state="proximity_violation",
                        new_state="collision_recorded",
                        reason=f"separation {d:.2f}m < {COLLISION_DISTANCE_M}m",
                    )

                if d < MIN_SAFE_SEPARATION_M:
                    if d < 1e-6:
                        # exactly coincident: no direction to push along,
                        # pick an arbitrary axis rather than divide by zero
                        dx = [1.0, 0.0, 0.0]
                        norm = 1.0
                    else:
                        dx = [bi - ai for ai, bi in zip(a.position, b.position)]
                        norm = d
                    push = (MIN_SAFE_SEPARATION_M - d) / 2.0
                    a.position = [
                        ai - push * (dxi / norm) for ai, dxi in zip(a.position, dx)
                    ]
                    b.position = [
                        bi + push * (dxi / norm) for bi, dxi in zip(b.position, dx)
                    ]

    def enforce_battery_reserve(
        self, state: SwarmState, reserve_pct: float, log: EventLog
    ) -> None:
        for u in state.alive_uavs():
            if u.role in (Role.RETURN_TO_BASE, Role.CHARGING):
                continue
            # Distance-aware dynamic RTB: guarantee enough energy to fly back to home base
            d_home = dist(u.position, u.home_position)
            fly_home_time = d_home / max(u.max_speed, 1.0)
            est_drain_rate = 0.03
            energy_to_home = fly_home_time * est_drain_rate
            rtb_threshold = reserve_pct + energy_to_home

            if u.battery <= rtb_threshold:
                old_role = u.role
                u.role = Role.RETURN_TO_BASE
                u.current_task = None
                u.target = list(u.home_position)
                log.emit(
                    state.time,
                    "RETURN_TO_BASE",
                    source=u.id,
                    trigger="battery_reserve",
                    old_state=old_role.value,
                    new_state=Role.RETURN_TO_BASE.value,
                    reason=f"battery {u.battery:.1f}% <= dynamic RTB threshold {rtb_threshold:.1f}% (reserve {reserve_pct}% + {energy_to_home:.1f}% return cost)",
                )
