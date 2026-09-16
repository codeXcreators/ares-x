"""Graph-based relay selection + proactive resilience (sections 9, 10, 20)."""
from __future__ import annotations

import math

from .state import SwarmState, Role, dist
from .network import GCS_ID
from .roles import relay_role_score
from .resilience import best_relay_position
from .eventlog import EventLog

CHAIN_SAFETY_FACTOR = 0.85  # consecutive hops target this fraction of comm_range, not the full range

def _load_proactive_margin() -> float:
    try:
        from . import config

        return config.load_proactive_battery_margin()
    except Exception:
        return 2.0


def _load_max_relay_fraction() -> float:
    try:
        from . import config

        return config.load_max_relay_fraction()
    except Exception:
        return 0.6


PROACTIVE_BATTERY_MARGIN = _load_proactive_margin()  # multiple of reserve_pct that triggers pre-positioning
MAX_RELAY_FRACTION = _load_max_relay_fraction()  # cap on the share of the swarm committed to RELAY/BACKUP_RELAY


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
        # Cap how many *additional* UAVs this tick's relay logic may commit,
        # so it can't starve task allocation of every free UAV chasing full
        # connectivity (PROJECT_CONTEXT.md section 7's MissionUtility
        # tradeoff - see docs/experiments.md's "Why mission completion is
        # 95% instead of 100%" for the failure mode this fixes: on one
        # scenario the old unbounded version committed all 8 UAVs to relay
        # duty and left nothing to survey a late-arriving PoI).
        alive = state.alive_uavs()
        committed = sum(1 for u in alive if u.role in (Role.RELAY, Role.BACKUP_RELAY))
        max_relays = max(1, int(len(alive) * MAX_RELAY_FRACTION))
        budget = max(0, max_relays - committed)

        budget = self._repair_broken_paths(state, base_drain_rate, reserve_pct, log, budget)
        if self.proactive:
            self._proactive_repositioning(state, reserve_pct, log, budget)

    def _candidates(self, state: SwarmState, budget: int | None = None) -> list:
        pool = [
            u
            for u in state.alive_uavs()
            if u.role in (Role.IDLE, Role.BACKUP_RELAY)
        ]
        return pool if budget is None else pool[:budget]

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

    def _gap_already_being_repaired(self, state: SwarmState, gap_uav_id: str) -> bool:
        """True if some relay is already en route for this gap (has
        current_task == 'relay_for::<gap_uav_id>') and hasn't reconnected
        it yet. Without this check, a gap that's still disconnected next
        tick (because the relay assigned to it hasn't physically arrived
        yet) looks exactly like a brand-new failure and gets a *second*
        relay dispatched to nearly the same spot, then a third the tick
        after, piling up UAVs on top of each other until the first one
        finally lands (see docs/experiments.md's "Bugs found and fixed")."""
        task_marker = f"relay_for::{gap_uav_id}"
        return any(
            u.current_task == task_marker and u.role in (Role.RELAY,)
            for u in state.alive_uavs()
        )

    def _relay_still_in_transit(self, u) -> bool:
        """A RELAY UAV just dispatched to a post is, by construction,
        disconnected from GCS until it physically arrives - that's an
        artifact of movement lag, not a real network failure. Without this
        check, a relay-in-transit looks exactly like a newly-broken path
        and gets its *own* rescue relay dispatched, which can itself be
        in transit and need another, cascading (see
        docs/experiments.md's "Bugs found and fixed")."""
        if u.role != Role.RELAY or not u.target:
            return False
        return dist(u.position, u.target) > 5.0

    def _repair_broken_paths(self, state: SwarmState, base_drain_rate: float, reserve_pct: float, log: EventLog, budget: int) -> int:
        """Returns the remaining budget after this pass, for
        _proactive_repositioning to respect too."""
        disconnected_task_uavs = [
            u
            for u in state.alive_uavs()
            if u.role in (Role.SURVEYOR, Role.SURVEY_RELAY_HYBRID, Role.RELAY)
            and u.id not in state.connected_to_gcs
            and not self._gap_already_being_repaired(state, u.id)
            and not self._relay_still_in_transit(u)
        ]
        if not disconnected_task_uavs or budget <= 0:
            return budget

        candidates = self._candidates(state, budget)
        budget_used_marker = len(candidates)
        # Tracks every relay target that's either already occupied (an
        # existing relay's parked position/target) or picked during this
        # tick's repair pass. Without the *existing* half of this, a later
        # tick's repair for a *different* gap can still converge on almost
        # the same spot as an already-parked relay - redundancy_gain
        # rewards being near an already-connected node, which perversely
        # attracts new relays to cluster on top of existing ones instead
        # of spreading out (see docs/experiments.md's "Bugs found and
        # fixed"). Within-tick-only deconfliction caught the same-tick
        # case but not this cross-tick one.
        assigned_targets_this_tick: list[list[float]] = [
            u.target
            for u in state.alive_uavs()
            if u.role == Role.RELAY and u.target
        ]
        for gap_uav in disconnected_task_uavs:
            if not candidates:
                break
            anchor = self._nearest_connected_point(state, gap_uav.position)
            self._repair_one_gap(
                state, anchor, gap_uav, candidates, base_drain_rate, reserve_pct, log, assigned_targets_this_tick
            )

        consumed = budget_used_marker - len(candidates)
        return budget - consumed

    def _deconflict_target(self, target: list[float], assigned_targets: list[list[float]]) -> list[float]:
        """Pushes `target` away from any target already claimed this tick
        that it would otherwise collide with. Iterates because pushing away
        from one conflict can create a new one against another target."""
        from .safety import MIN_SAFE_SEPARATION_M

        for _ in range(len(assigned_targets) + 1):
            conflict = next(
                (t for t in assigned_targets if dist(target, t) < MIN_SAFE_SEPARATION_M),
                None,
            )
            if conflict is None:
                return target
            d = dist(target, conflict)
            if d < 1e-6:
                direction = [1.0, 0.0, 0.0]
                d = 1.0
            else:
                direction = [(t - c) / d for t, c in zip(target, conflict)]
            push = MIN_SAFE_SEPARATION_M - d
            target = [t + direction[i] * push for i, t in enumerate(target)]
        return target

    def _clamp_to_range(self, chain_anchor: list[float], target: list[float], comm_range: float) -> list[float]:
        """The resilience map's grid search optimizes for connectivity/
        safety/coverage and can occasionally pick a point slightly outside
        comm range of the previous hop, defeating the point of chaining.
        Pull it back onto the effective-range boundary along the same
        direction rather than silently accepting a link that won't work."""
        effective_range = comm_range * CHAIN_SAFETY_FACTOR
        d = dist(chain_anchor, target)
        if d <= effective_range or d < 1e-9:
            return target
        scale = effective_range / d
        return [a + (t - a) * scale for a, t in zip(chain_anchor, target)]

    def _hops_needed(self, anchor: list[float], gap_point: list[float], comm_range: float) -> int:
        """How many intermediate relays are needed to bridge `anchor` to
        `gap_point`, given each hop can only cover `comm_range *
        CHAIN_SAFETY_FACTOR`. A gap narrower than one hop needs 1 relay
        (the original single-relay case); wider gaps need a chain."""
        effective_range = max(comm_range * CHAIN_SAFETY_FACTOR, 1.0)
        span = dist(anchor, gap_point)
        return max(1, math.ceil(span / effective_range) - 1)

    def _repair_one_gap(self, state, anchor, gap_uav, candidates, base_drain_rate, reserve_pct, log, assigned_targets_this_tick) -> None:
        """Repairs the path to `gap_uav`, placing a *chain* of relays when
        the gap is wider than one comm-range hop (section 9's requirement
        to rebuild the graph, not just patch the nearest single link)."""
        approx_range = candidates[0].comm_range if candidates else 120.0
        hops_needed = min(self._hops_needed(anchor, gap_uav.position, approx_range), len(candidates))

        chain_anchor = anchor
        for hop_index in range(hops_needed):
            if not candidates:
                return
            # Waypoint is recomputed each iteration relative to where the
            # chain *actually* is (chain_anchor), not the original anchor -
            # if an earlier hop's resilience-optimized position drifted
            # from the ideal even-spacing point (it usually does), later
            # waypoints must adapt or the chain stops lining up with
            # itself. remaining_hops includes this hop.
            remaining_hops = hops_needed - hop_index
            frac = 1.0 / (remaining_hops + 1)
            waypoint = [a + frac * (g - a) for a, g in zip(chain_anchor, gap_uav.position)]

            scored = sorted(
                candidates,
                key=lambda c: -relay_role_score(state, c, reserve_pct, gap_midpoint=waypoint),
            )
            chosen = scored[0]
            if self.use_resilience_map:
                target, potential = best_relay_position(
                    state, chain_anchor, waypoint, chosen, base_drain_rate, chosen.comm_range,
                    final_target=gap_uav.position,
                )
                target = self._clamp_to_range(chain_anchor, target, chosen.comm_range)
                is_last_hop = hop_index == hops_needed - 1
                if is_last_hop and dist(target, gap_uav.position) > chosen.comm_range * CHAIN_SAFETY_FACTOR:
                    # The resilience map optimized this hop's link back to
                    # chain_anchor but broke the final link to the actual
                    # gap_uav - fall back to the plain waypoint, which by
                    # construction (even spacing) satisfies both ends.
                    target = waypoint
            else:
                target = waypoint
                potential = 0.0

            target = self._deconflict_target(target, assigned_targets_this_tick)
            assigned_targets_this_tick.append(target)

            old_role = chosen.role
            chosen.role = Role.RELAY
            chosen.target = target
            chosen.current_task = f"relay_for::{gap_uav.id}"
            state.relay_reallocations += 1
            state.role_changes += 1
            candidates.remove(chosen)

            hop_note = f" [hop {hop_index+1}/{hops_needed}]" if hops_needed > 1 else ""
            log.emit(
                state.time,
                "RELAY_ASSIGNMENT",
                source=chosen.id,
                trigger="broken_gcs_path",
                old_state=old_role.value,
                new_state=chosen.role.value,
                reason=f"repositioning to bridge {gap_uav.id} back to GCS{hop_note} (resilience_potential={potential:.2f})",
            )
            chain_anchor = target

    def _proactive_repositioning(self, state: SwarmState, reserve_pct: float, log: EventLog, budget: int) -> None:
        active_relays = [
            u for u in state.alive_uavs() if u.role in (Role.RELAY, Role.SURVEY_RELAY_HYBRID)
        ]
        fragile = [r for r in active_relays if r.battery < reserve_pct * PROACTIVE_BATTERY_MARGIN]
        if not fragile or budget <= 0:
            return

        candidates = self._candidates(state, budget)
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
