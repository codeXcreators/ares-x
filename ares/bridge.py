"""Bridge layer: converts canonical ares SwarmState into the frontend schema
expected by the Next.js Mission Command Center (types/swarm.ts).
"""
from __future__ import annotations

import math
from typing import Optional

from ares.sim import Simulator
from ares.state import SwarmState, Role, Health, PoIStatus, dist
from ares.network import GCS_ID


def map_role(role: Role) -> str:
    if role == Role.IDLE:
        return "IDLE"
    if role == Role.SURVEYOR:
        return "SURVEYOR"
    if role == Role.RELAY:
        return "RELAY"
    if role == Role.BACKUP_RELAY:
        return "BACKUP_RELAY"
    if role == Role.EMERGENCY_RESPONDER:
        return "EMERGENCY"
    if role in (Role.RETURN_TO_BASE, Role.CHARGING):
        return "RTB"
    if role == Role.FAILED:
        return "FAILED"
    # fallback for hybrid or recovering
    return "RELAY"


def map_network_state(net_state_value: str) -> str:
    if net_state_value in ("HEALTHY", "DEGRADED", "CRITICAL", "RECOVERING", "DISCONNECTED"):
        return net_state_value
    return "HEALTHY"


def compute_uav_pdr(uav_id: str, state: SwarmState) -> float:
    if uav_id not in state.connected_to_gcs:
        return 0.0
    uav = state.uavs.get(uav_id)
    if not uav or not uav.connectivity_path:
        return 0.0
    
    path = uav.connectivity_path
    pdr_product = 1.0
    for i in range(len(path) - 1):
        a, b = path[i], path[i + 1]
        k = tuple(sorted((a, b)))
        if k in state.links:
            pdr_product *= state.links[k].pdr
        else:
            return 0.0
    return max(0.0, min(1.0, pdr_product))


def to_frontend_state(
    sim: Simulator,
    scenario_name: str = "baseline",
    session_id: str = "live_session",
    is_paused: bool = False,
    twin_sim: Simulator | None = None,
) -> dict:
    state = sim.state
    sc = sim.scenario

    # 1. GCS info
    gcs_pos = list(state.gcs_position)
    if len(gcs_pos) == 2:
        gcs_pos.append(15.0)

    # 2. UAVs dictionary
    uavs_dict = {}
    for uid, uav in state.uavs.items():
        pos = [round(x, 1) for x in uav.position]
        vel = [round(x, 1) for x in uav.velocity]
        target = [round(x, 1) for x in uav.target] if uav.target else list(pos)
        
        # Risk assessment
        if uav.health == Health.FAILED:
            risk = "HIGH"
            health_score = 0.0
        elif uav.battery < 20.0 or uav.health == Health.DEGRADED:
            risk = "HIGH"
            health_score = 0.5
        elif uav.battery < 45.0:
            risk = "MEDIUM"
            health_score = 0.8
        else:
            risk = "LOW"
            health_score = 1.0

        pdr = compute_uav_pdr(uid, state)
        path = [
            "GCS_ALPHA" if node == GCS_ID else node for node in uav.connectivity_path
        ] if uid in state.connected_to_gcs and uav.alive else []

        uavs_dict[uid] = {
            "id": uid,
            "position": pos,
            "velocity": vel,
            "target_position": target,
            "battery": round(max(0.0, min(100.0, uav.battery)), 1),
            "role": map_role(uav.role),
            "health": health_score,
            "health_state": uav.health.value,
            "risk": risk,
            "current_task": uav.current_task,
            "path_to_gcs": path,
            "end_to_end_pdr": round(pdr, 3),
        }
        # adaptive-controller latent, only present with the dynamic flight model
        flight = getattr(sim, "flight", None)
        if flight is not None and uid in flight.latent:
            uavs_dict[uid]["latent_z"] = [round(x, 3) for x in flight.latent[uid]]
        if flight is not None and uid in flight.param_estimate:
            uavs_dict[uid]["param_estimate"] = flight.param_estimate[uid]
        if flight is not None and getattr(flight, "command_accel", None) and uid in flight.command_accel:
            uavs_dict[uid]["command_accel"] = [round(x, 2) for x in flight.command_accel[uid]]

    # 3. PoIs dictionary
    pois_dict = {}
    initial_poi_ids = {spec.id for spec in sc.pois}
    for pid, poi in state.pois.items():
        if poi.status == PoIStatus.COMPLETE:
            status = "COMPLETED"
        elif poi.status in (PoIStatus.ASSIGNED, PoIStatus.IN_PROGRESS) or poi.assigned_uav:
            status = "IN_PROGRESS"
        else:
            status = "PENDING"

        pos = [round(x, 1) for x in poi.position]
        pois_dict[pid] = {
            "id": pid,
            "name": f"PoI {pid} (P={poi.priority:.1f})",
            "position": pos,
            "priority": round(poi.priority, 2),
            "status": status,
            "assigned_uav": poi.assigned_uav,
            "deadline": poi.deadline or None,
            "completed_at": poi.completed_at,
            "emergency": pid not in initial_poi_ids,
        }

    # 4. Links list
    links_list = []
    for (a, b), lk in state.links.items():
        dist_val = max(1.0, lk.distance)
        # Standard free-space / log-distance path loss approximation for RSSI display
        rssi = round(-40.0 - 20.0 * math.log10(dist_val), 1)
        rssi = max(-95.0, min(-30.0, rssi))

        links_list.append({
            "uav_a": a,
            "uav_b": b,
            "distance_m": round(lk.distance, 1),
            "rssi_dbm": rssi,
            "pdr": round(lk.pdr, 3),
            "latency_ms": round(lk.latency_ms, 1),
            "los": True,
            "active": True,
            "status": "DEGRADED" if (a, b) in state.degraded_links else "ACTIVE",
        })

    for (a, b), effect in state.degraded_links.items():
        if not effect.get("outage"):
            continue
        pos_a = state.gcs_position if a == GCS_ID else state.uavs[a].position
        pos_b = state.gcs_position if b == GCS_ID else state.uavs[b].position
        links_list.append({
            "uav_a": a, "uav_b": b, "distance_m": round(dist(pos_a, pos_b), 1),
            "rssi_dbm": None, "pdr": 0.0, "latency_ms": None, "los": False,
            "active": False, "status": "OUTAGE",
        })

    # 5. Challenge Metrics
    all_pdrs = [lk.pdr for lk in state.links.values()]
    mean_pdr = (sum(all_pdrs) / len(all_pdrs) * 100.0) if all_pdrs else 0.0

    all_lats = [lk.latency_ms for lk in state.links.values()]
    mean_lat = (sum(all_lats) / len(all_lats)) if all_lats else 0.0

    total_pois = len(state.pois)
    completed_pois = sum(1 for p in state.pois.values() if p.status == PoIStatus.COMPLETE)
    mission_completion_rate = (completed_pois / total_pois) if total_pois > 0 else 1.0

    # Weight scores
    sum_pri_all = sum(p.priority for p in state.pois.values())
    sum_pri_done = sum(p.priority for p in state.pois.values() if p.status == PoIStatus.COMPLETE)
    pri_score = (sum_pri_done / sum_pri_all) if sum_pri_all > 0 else 1.0

    # MTTR & recovery metrics
    tracker = sim.recovery_planner.tracker
    recovery_times = tracker.recovery_times
    mttr = (sum(recovery_times) / len(recovery_times)) if recovery_times else 0.0
    recoveries_count = tracker.recoveries_completed
    total_downtime = tracker.total_downtime

    # Overall score estimator
    mission_subscore = pri_score * 100.0
    comm_subscore = mean_pdr
    role_subscore = max(50.0, 100.0 - sim.state.role_changes * 2.0)
    recovery_subscore = 100.0 if mttr == 0 else max(40.0, 100.0 - mttr * 2.0)
    safety_subscore = 100.0 if (state.collisions == 0 and state.geofence_violations == 0) else 50.0
    innovation_subscore = 92.0

    overall = (
        0.25 * mission_subscore
        + 0.25 * comm_subscore
        + 0.20 * role_subscore
        + 0.15 * recovery_subscore
        + 0.10 * safety_subscore
        + 0.05 * innovation_subscore
    )

    metrics_obj = {
        "session_id": session_id,
        "mission_time_s": round(state.time, 1),
        "mission_completion_rate": round(mission_completion_rate * 100.0, 1),
        "priority_weighted_score": round(pri_score * 100.0, 1),
        "mean_pdr": round(mean_pdr, 1),
        "mean_latency_ms": round(mean_lat, 1),
        "connectivity_availability": round(sim.metrics.available_steps / max(1, len(sim.metrics.samples)) * 100, 1),
        "connected_fraction_pct": round(len(state.connected_to_gcs) / max(1, len(state.alive_uavs())) * 100, 1),
        "total_downtime_s": round(total_downtime, 1),
        "relay_reallocations": state.relay_reallocations,
        "recoveries_count": recoveries_count,
        "mttr_s": round(mttr, 2),
        "collision_count": state.collisions,
        "min_separation_m": round(state.min_separation_observed, 1)
        if math.isfinite(state.min_separation_observed) else None,
        "overall_score": round(overall, 1),

        "subscores": {
            "mission": round(mission_subscore, 1),
            "communication": round(comm_subscore, 1),
            "role_management": round(role_subscore, 1),
            "fault_recovery": round(recovery_subscore, 1),
            "safety": round(safety_subscore, 1),
            "innovation": round(innovation_subscore, 1),
        },
    }

    # 6. Events list (most recent 40)
    events_list = []
    category_map = {
        "UAV_FAILURE_INJECTED": ("FAULT", "warning"),
        "LINK_OUTAGE": ("COMM_DEGRADE", "danger"),
        "LINK_DISTURBANCE_EXPIRED": ("COMM_DEGRADE", "info"),
        "UAV_FAILURE_DETECTED": ("FAULT", "danger"),
        "LINK_DEGRADED": ("COMM_DEGRADE", "warning"),
        "PRIORITY_ESCALATED": ("PRIORITY", "warning"),
        "RECOVERY_STARTED": ("RECOVERY", "warning"),
        "RECOVERY_COMPLETED": ("RESTORED", "success"),
        "RELAY_ASSIGNMENT": ("MISSION", "info"),
        "TASK_ASSIGNMENT": ("MISSION", "info"),
        "RETURN_TO_BASE": ("SAFETY", "warning"),
        "SEPARATION_VIOLATION": ("SAFETY", "danger"),
        "GEOFENCE_VIOLATION": ("SAFETY", "danger"),
        "DYNAMICS_CHANGE": ("FAULT", "warning"),
    }

    for seq, ev in enumerate(sim.log.entries[-80:], start=max(0, len(sim.log.entries) - 80)):
        cat, sev = category_map.get(ev.event_type, ("MISSION", "info"))
        t_val = getattr(ev, "timestamp", getattr(ev, "time", state.time))
        events_list.append({
            "seq": seq,
            "event_type": ev.event_type,
            "source": ev.source,
            "timestamp": round(t_val, 1),
            "category": cat,
            "title": f"{ev.event_type}: {ev.source}",
            "description": f"{ev.reason} (old: {ev.old_state} -> new: {ev.new_state})",
            "severity": sev,
        })


    payload = {
        "timestamp": round(state.time, 1),
        "scenario": scenario_name,
        "mission_name": sc.name,
        "seed": sc.seed,
        "duration_seconds": sc.duration_seconds,
        "mode": "simulation",
        "flight_controller": sim.flight.controller if sim.flight else "kinematic",
        "geofence": {"min": sc.geofence_min, "max": sc.geofence_max},
        "global_network_state": map_network_state(state.global_network_state.value),
        "gcs": {
            "id": "GCS_ALPHA",
            "position": gcs_pos,
        },
        "uavs": uavs_dict,
        "pois": pois_dict,
        "links": links_list,
        "metrics": metrics_obj,
        "events": events_list,
        "is_paused": is_paused,
    }

    if twin_sim is not None:
        twin_uavs = {}
        for tuid, tuav in twin_sim.state.uavs.items():
            twin_uavs[tuid] = {
                "id": tuid,
                "position": [round(x, 1) for x in tuav.position],
                "velocity": [round(x, 1) for x in tuav.velocity],
            }
        payload["twin"] = {
            "controller": "nominal",
            "uavs": twin_uavs,
        }

    return payload
