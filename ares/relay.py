"""Graph-based relay selection + proactive resilience (sections 9, 10, 20)."""
from __future__ import annotations

from .state import SwarmState, Role, dist
from .network import GCS_ID
from .roles import relay_role_score
from .resilience import best_relay_position
from .eventlog import EventLog

def _load_proactive_margin() -> float:
    try:
        from . import config

        return config.load_proactive_battery_margin()
    except Exception:
        return 2.0


PROACTIVE_BATTERY_MARGIN = _load_proactive_margin()  # multiple of reserve_pct that triggers pre-positioning


class RelayAllocator:
    def allocate(
        self,
        state: SwarmState,
        base_drain_rate: float,
        reserve_pct: float,
        log: EventLog,
    ) -> None:
        raise NotImplementedError


class GraphRelayAllocator(RelayAllocator):
    """Reactively repairs broken GCS paths and (optionally) proactively
    pre-positions a backup relay when an active relay's battery is running
    low. `use_resilience_map=False` and `proactive=False` are used by the
    Baseline C comparison policy (section 31) to isolate the contribution
    of the resilience-potential-map innovation from plain dynamic relay
    allocation."""

    def __init__(self, use_resilience_map: bool = True, proactive: bool = True) -> None:
        self.use_resilience_map = use_resilience_map
        self.proactive = proactive

    def allocate(self, state: SwarmState, base_drain_rate: float, reserve_pct: float, log: EventLog) -> None:
        self._repair_broken_paths(state, base_drain_rate, reserve_pct, log)
        if self.proactive:
            self._proactive_repositioning(state, reserve_pct, log)

    def _candidates(self, state: SwarmState) -> list:
        return [
            u
            for u in state.alive_uavs()
            if u.role in (Role.IDLE, Role.BACKUP_RELAY)
        ]

    def _nearest_connected_point(self, state: SwarmState, from_pos: list[float]) -> list[float]:
        best = state.gcs_position
        best_d = dist(from_pos, state.gcs_position)
        for uid in state.connected_to_gcs:
            u = state.uavs.get(uid)
            if not u:
                continue
            d = dist(from_pos, u.position)
            if d < best_d:
                best_d = d
                best = u.position
        return best

    def _repair_broken_paths(self, state: SwarmState, base_drain_rate: float, reserve_pct: float, log: EventLog) -> None:
        disconnected_task_uavs = [
            u
            for u in state.alive_uavs()
            if u.role in (Role.SURVEYOR, Role.SURVEY_RELAY_HYBRID, Role.RELAY)
            and u.id not in state.connected_to_gcs
        ]
        if not disconnected_task_uavs:
            return

        candidates = self._candidates(state)
        for gap_uav in disconnected_task_uavs:
            if not candidates:
                break
            anchor = self._nearest_connected_point(state, gap_uav.position)

            # Rank candidates by relay suitability first, then let the
            # resilience potential map (section 21) pick *where* the winner
            # should actually go rather than a naive geometric midpoint.
            scored = sorted(
                candidates,
                key=lambda c: -relay_role_score(state, c, reserve_pct, gap_midpoint=gap_uav.position),
            )
            chosen = scored[0]
            if self.use_resilience_map:
                target, potential = best_relay_position(
                    state, anchor, gap_uav.position, chosen, base_drain_rate, chosen.comm_range
                )
            else:
                target = [(a + b) / 2.0 for a, b in zip(anchor, gap_uav.position)]
                potential = 0.0

            old_role = chosen.role
            chosen.role = Role.RELAY
            chosen.target = target
            chosen.current_task = f"relay_for::{gap_uav.id}"
            state.relay_reallocations += 1
            state.role_changes += 1
            candidates.remove(chosen)

            log.emit(
                state.time,
                "RELAY_ASSIGNMENT",
                source=chosen.id,
                trigger="broken_gcs_path",
                old_state=old_role.value,
                new_state=chosen.role.value,
                reason=f"repositioning to bridge {gap_uav.id} back to GCS (resilience_potential={potential:.2f})",
            )

    def _proactive_repositioning(self, state: SwarmState, reserve_pct: float, log: EventLog) -> None:
        active_relays = [
            u for u in state.alive_uavs() if u.role in (Role.RELAY, Role.SURVEY_RELAY_HYBRID)
        ]
        fragile = [r for r in active_relays if r.battery < reserve_pct * PROACTIVE_BATTERY_MARGIN]
        if not fragile:
            return

        candidates = self._candidates(state)
        for relay in fragile:
            if not candidates:
                break
            scored = sorted(
                candidates,
                key=lambda c: -relay_role_score(state, c, reserve_pct, gap_midpoint=relay.position),
            )
            chosen = scored[0]
            old_role = chosen.role
            chosen.role = Role.BACKUP_RELAY
            chosen.target = relay.position
            chosen.is_backup = True
            candidates.remove(chosen)

            log.emit(
                state.time,
                "PROACTIVE_RELAY_STAGING",
                source=chosen.id,
                trigger="fragile_relay_battery",
                old_state=old_role.value,
                new_state=chosen.role.value,
                reason=f"pre-positioning backup for fragile relay {relay.id} (battery={relay.battery:.1f}%)",
                confidence=0.7,
            )
