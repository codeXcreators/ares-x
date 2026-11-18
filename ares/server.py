"""ARES-X Live Autonomy Simulation Server
Exposes a high-performance FastAPI + WebSocket server streaming real-time SwarmState
at 10Hz to the Next.js Mission Command Center frontend, and handling bidirectional
operator commands (playback control, scenario selection, disturbance injection).
"""
from __future__ import annotations

import asyncio
import glob
import gzip
import json
import logging
import os
import re
import subprocess
import sys
from pathlib import Path
from uuid import uuid4
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Literal, Optional, Set

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# Ensure repository root is on sys.path
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from ares.scenario import Scenario, ScenarioEvent
from ares.network import GCS_ID
from ares.sim import Simulator
from ares.state import Health, Role, PoI, PoIStatus, dist
from ares.bridge import to_frontend_state

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("ares.server")

SCENARIOS_DIR = os.path.join(REPO_ROOT, "config", "scenarios")
RESULTS_RAW_DIR = os.path.join(REPO_ROOT, "results", "raw")
RECORDINGS_DIR = Path(RESULTS_RAW_DIR) / "recordings"


def source_revision() -> str | None:
    try:
        return subprocess.check_output(
            ["git", "-C", REPO_ROOT, "rev-parse", "HEAD"], text=True, timeout=3,
            stderr=subprocess.DEVNULL,
        ).strip()
    except (OSError, subprocess.SubprocessError):
        return None


SOURCE_REVISION = source_revision()


class SimulationManager:
    def __init__(self):
        self.scenario_name = "baseline"
        self.scenario_path = os.path.join(SCENARIOS_DIR, "baseline.yaml")
        self.scenario: Optional[Scenario] = None
        self.sim: Optional[Simulator] = None
        self.twin_sim: Optional[Simulator] = None
        self.flight_controller: str = os.environ.get("ARES_FLIGHT", "kinematic")
        self.is_paused: bool = False
        self.is_stopped: bool = False
        self.session_id: str = "live_session"
        self.active_websockets: Set[WebSocket] = set()
        self.loop_task: Optional[asyncio.Task] = None
        self.recorded_frames: list[dict] = []
        self.max_recorded_frames: int = 4000
        self.dt_step: float = 0.2

    def _init_sims(self):
        if not self.scenario:
            return
        flight_model = "dynamic" if self.flight_controller in ("nominal", "adaptive", "oracle") else "kinematic"
        sim_kwargs = {}
        if flight_model == "dynamic":
            sim_kwargs["flight_model"] = "dynamic"
            sim_kwargs["flight_controller"] = self.flight_controller
        self.sim = Simulator(self.scenario, **sim_kwargs)
        if flight_model == "dynamic":
            self.twin_sim = Simulator(self.scenario, flight_model="dynamic", flight_controller="nominal")
        else:
            self.twin_sim = None

    def set_flight_controller(self, controller: str):
        if controller not in ("kinematic", "nominal", "adaptive", "oracle"):
            logger.warning(f"Unknown flight controller {controller}")
            return
        self.flight_controller = controller
        self.reset()
        logger.info(f"Switched flight controller to {controller}")

    def load_scenario(self, scenario_name: str, seed: int | None = None) -> bool:
        if not re.fullmatch(r"[\w.-]+", scenario_name) or scenario_name in {".", ".."}:
            return False
        filename = scenario_name if scenario_name.endswith(".yaml") else f"{scenario_name}.yaml"
        path = os.path.join(SCENARIOS_DIR, filename)
        if not os.path.exists(path):
            # Try finding by scenario name inside files
            for f in glob.glob(os.path.join(SCENARIOS_DIR, "*.yaml")):
                try:
                    s = Scenario.load(f)
                    if s.name == scenario_name or os.path.basename(f) == filename:
                        path = f
                        break
                except Exception:
                    continue

        if not os.path.exists(path):
            return False

        self.scenario_name = os.path.splitext(os.path.basename(path))[0]
        self.scenario_path = path
        self.scenario = Scenario.load(path)
        if seed is not None:
            self.scenario.seed = seed
        self.reset()
        logger.info(f"Loaded scenario '{self.scenario_name}' from {path} (flight={self.flight_controller})")
        return True

    def reset(self):
        if self.scenario is None and os.path.isfile(self.scenario_path):
            self.scenario = Scenario.load(self.scenario_path)
        if self.scenario:
            self._init_sims()
            self.is_paused = False
            self.is_stopped = False
            self.recorded_frames.clear()
            self.session_id = uuid4().hex
            self.recorded_frames.append(self.get_current_state_payload())
            logger.info(f"Simulation reset to t=0 (controller={self.flight_controller}).")

    def inject_uav_failure(self, target_uav: str, reason: str = "Operator injected failure"):
        if not self.sim:
            return
        state = self.sim.state
        uav = state.uavs.get(target_uav)
        if uav and uav.alive:
            uav.health = Health.FAILED
            uav.role = Role.FAILED
            uav.current_task = None
            uav.target = None
            self.sim.log.emit(
                state.time,
                "UAV_FAILURE_DETECTED",
                source=uav.id,
                trigger="manual_operator_injection",
                old_state=Health.OK.value,
                new_state=Health.FAILED.value,
                reason=reason,
            )
            # Recompute connectivity & detect fault
            self.sim.fault_detector.detect(state, self.sim.log)
            logger.info(f"Injected failure on {target_uav}")

        if self.twin_sim:
            t_state = self.twin_sim.state
            t_uav = t_state.uavs.get(target_uav)
            if t_uav and t_uav.alive:
                t_uav.health = Health.FAILED
                t_uav.role = Role.FAILED
                t_uav.current_task = None
                t_uav.target = None
                self.twin_sim.fault_detector.detect(t_state, self.twin_sim.log)

    def inject_dynamics_change(self, target: str | None = None, params: dict | None = None):
        if not self.sim:
            return
        params = params or {}
        change = dict(params)
        if target and target != "all":
            change["uav_id"] = target
        else:
            change["uav_id"] = "all"

        if self.sim.flight is not None:
            affected = self.sim.flight.apply_change(change)
            changes = {k: change[k] for k in ("alpha", "mass", "drag_coeff", "wind") if k in change}
            self.sim.log.emit(
                self.sim.state.time,
                "DYNAMICS_CHANGE",
                source=",".join(affected),
                trigger="manual_operator_injection",
                old_state="nominal",
                new_state="perturbed",
                reason=str(changes),
            )
            logger.info(f"Injected dynamics change {changes} on {affected}")

        if self.twin_sim and self.twin_sim.flight is not None:
            affected_twin = self.twin_sim.flight.apply_change(change)
            changes = {k: change[k] for k in ("alpha", "mass", "drag_coeff", "wind") if k in change}
            self.twin_sim.log.emit(
                self.twin_sim.state.time,
                "DYNAMICS_CHANGE",
                source=",".join(affected_twin),
                trigger="manual_operator_injection",
                old_state="nominal",
                new_state="perturbed",
                reason=str(changes),
            )

    def inject_packet_loss(self, center: list[float] | None = None, radius: float = 400.0, loss_rate: float = 0.65):
        if not self.sim:
            return
        state = self.sim.state
        affected = 0
        for a, b in state.links:
            if center is not None:
                pos_a = state.uavs[a].position if a in state.uavs else state.gcs_position
                pos_b = state.uavs[b].position if b in state.uavs else state.gcs_position
                d_a = dist(pos_a, center)
                d_b = dist(pos_b, center)
                if min(d_a, d_b) > radius:
                    continue
            self.sim.disturb_link(
                a, b, packet_loss=loss_rate,
                trigger="manual_operator_injection",
            )
            affected += 1
        logger.info(f"Injected packet loss on {affected} links (rate={loss_rate})")

    def inject_emergency_poi(self, pid: str | None = None, name: str | None = None, position: list[float] | None = None, priority: float = 1.0):
        if not self.sim:
            return
        state = self.sim.state
        if not pid:
            pid = f"POI_SOS_{len(state.pois)+1:02d}"
        if not position:
            position = [1550.0, 1250.0, 30.0]

        state.pois[pid] = PoI(
            id=pid,
            position=position,
            priority=priority,
            required_data=["imagery", "thermal"],
            deadline=state.time + 180.0,
            risk=0.4,
            status=PoIStatus.UNVISITED,
        )
        self.sim.log.emit(
            state.time,
            "PRIORITY_ESCALATED",
            source=pid,
            trigger="manual_operator_injection",
            old_state="none",
            new_state="UNVISITED",
            reason=f"Emergency SOS PoI injected with priority={priority}",
        )
        logger.info(f"Injected emergency PoI {pid} at {position} (priority={priority})")

    def get_current_state_payload(self) -> dict:
        if not self.sim:
            return {}
        payload = to_frontend_state(
            sim=self.sim,
            scenario_name=self.scenario_name,
            session_id=self.session_id,
            is_paused=self.is_paused,
            twin_sim=self.twin_sim,
        )
        payload["source_revision"] = SOURCE_REVISION
        if self.sim.state.time + 1e-8 >= self.sim.scenario.duration_seconds:
            payload["mission_status"] = "FINISHED"
        elif self.is_stopped:
            payload["mission_status"] = "STOPPED"
        else:
            payload["mission_status"] = "PAUSED" if self.is_paused else "RUNNING"
        return payload

    def playback(self, action: str) -> None:
        if action == "RESET":
            self.reset()
        elif action == "STOP":
            self.is_stopped = self.is_paused = True
        elif action == "PAUSE":
            self.is_paused = True
        elif action == "RESUME" and self.sim and not self.is_stopped:
            self.is_paused = self.sim.state.time + 1e-8 >= self.sim.scenario.duration_seconds


sim_mgr = SimulationManager()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Load default baseline scenario and start 10Hz loop
    sim_mgr.load_scenario("baseline")
    sim_mgr.loop_task = asyncio.create_task(simulation_tick_loop())
    logger.info("Simulation server started.")
    yield
    # Shutdown
    if sim_mgr.loop_task:
        sim_mgr.loop_task.cancel()
    logger.info("Simulation server stopped.")


app = FastAPI(title="ARES-X Simulation Backend", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


async def simulation_tick_loop():
    while True:
        try:
            await asyncio.sleep(0.1)  # 10Hz tick rate
            if not sim_mgr.sim:
                continue
            if sim_mgr.is_paused:
                await asyncio.sleep(0.9)
                if sim_mgr.is_paused and sim_mgr.active_websockets:
                    await broadcast(sim_mgr.get_current_state_payload())
                continue

            # Advance simulator
            dt = min(sim_mgr.dt_step, sim_mgr.sim.scenario.duration_seconds - sim_mgr.sim.state.time)
            if dt <= 1e-8:
                sim_mgr.is_paused = True
                continue
            sim_mgr.sim.step(dt=dt)
            if sim_mgr.twin_sim:
                sim_mgr.twin_sim.step(dt=dt)

            # Auto-loop or pause when duration reached
            if sim_mgr.scenario and sim_mgr.sim.state.time + 1e-8 >= sim_mgr.scenario.duration_seconds:
                sim_mgr.is_paused = True

            payload = sim_mgr.get_current_state_payload()

            # Save frame for replay buffer
            sim_mgr.recorded_frames.append(payload)
            if len(sim_mgr.recorded_frames) > sim_mgr.max_recorded_frames:
                sim_mgr.recorded_frames.pop(0)

            # Broadcast to all connected WebSockets
            if sim_mgr.active_websockets:
                await broadcast(payload)

        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Error in simulation loop: {e}", exc_info=True)


# ==============================================================================
# REST API Endpoints
# ==============================================================================

async def broadcast(payload: dict) -> None:
    message = json.dumps(payload)
    for ws in list(sim_mgr.active_websockets):
        try:
            await ws.send_text(message)
        except Exception:
            sim_mgr.active_websockets.discard(ws)


@app.get("/api/health")
async def health_check():
    return {
        "status": "online",
        "scenario": sim_mgr.scenario_name,
        "is_paused": sim_mgr.is_paused,
        "clients_connected": len(sim_mgr.active_websockets),
        "sim_time": sim_mgr.sim.state.time if sim_mgr.sim else 0.0,
    }


@app.get("/api/scenarios")
async def list_scenarios():
    scenarios = []
    for filepath in sorted(glob.glob(os.path.join(SCENARIOS_DIR, "*.yaml"))):
        basename = os.path.splitext(os.path.basename(filepath))[0]
        try:
            sc = Scenario.load(filepath)
            scenarios.append({
                "id": basename,
                "name": sc.name,
                "file": os.path.basename(filepath),
                "uav_count": sc.uav_count,
                "num_pois": len(sc.pois),
                "duration_seconds": sc.duration_seconds,
                "seed": sc.seed,
            })
        except Exception:
            scenarios.append({
                "id": basename,
                "name": basename,
                "file": os.path.basename(filepath),
            })
    return {"scenarios": scenarios}


class ScenarioSelectRequest(BaseModel):
    scenario: str
    seed: int | None = Field(default=None, ge=0, le=2**32 - 1)


@app.post("/api/scenarios/select")
async def select_scenario(req: ScenarioSelectRequest):
    success = sim_mgr.load_scenario(req.scenario, req.seed)
    if not success:
        raise HTTPException(status_code=404, detail=f"Scenario '{req.scenario}' not found")
    # Broadcast new state immediately
    payload = sim_mgr.get_current_state_payload()
    if sim_mgr.active_websockets:
        await broadcast(payload)
    return {"status": "ok", "scenario": sim_mgr.scenario_name}


class PlaybackRequest(BaseModel):
    action: Literal["PAUSE", "RESUME", "RESET", "STOP"]


@app.post("/api/sim/playback")
async def control_playback(req: PlaybackRequest):
    sim_mgr.playback(req.action)
    payload = sim_mgr.get_current_state_payload()
    if sim_mgr.active_websockets:
        await broadcast(payload)
    return {"status": "ok", "is_paused": sim_mgr.is_paused}


class ControllerRequest(BaseModel):
    controller: Literal["kinematic", "nominal", "adaptive", "oracle"]


@app.post("/api/sim/controller")
async def select_controller(req: ControllerRequest):
    sim_mgr.set_flight_controller(req.controller)
    await broadcast(sim_mgr.get_current_state_payload())
    return {"controller": sim_mgr.flight_controller}


class DisturbanceRequest(BaseModel):
    type: Literal["UAV_FAILURE", "LINK_OUTAGE", "LINK_DEGRADATION", "NEW_PRIORITY_POI", "DYNAMICS_CHANGE"]
    time: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    uav_id: str | None = None
    link: tuple[str, str] | None = None
    duration: float = Field(default=30, gt=0, le=3600)
    packet_loss: float = Field(default=0.65, ge=0, le=1)
    delay_ms: float = Field(default=0, ge=0, le=60_000)
    poi_id: str | None = Field(default=None, pattern=r"^[\w-]{1,48}$")
    position: tuple[float, float, float] | None = None
    priority: float = Field(default=1, ge=0, le=1)
    alpha: float | None = Field(default=None, gt=0, le=1)
    mass: float | None = Field(default=None, gt=0, le=3)
    drag_coeff: float | None = Field(default=None, ge=0, le=3)


class DisturbanceBatch(BaseModel):
    run_id: str
    events: list[DisturbanceRequest] = Field(min_length=1, max_length=20)


@app.post("/api/disturbances/inject", status_code=202)
async def schedule_disturbances(req: DisturbanceBatch):
    sim = sim_mgr.sim
    if not sim or req.run_id != sim_mgr.session_id or sim_mgr.is_stopped:
        raise HTTPException(409, "Select an active simulation run")
    nodes = {*sim.state.uavs, GCS_ID}
    reserved_ids = {*sim.state.pois, *(event.data["poi_id"] for event in sim.events
                                    if event.type == "NEW_PRIORITY_POI")}
    staged = []
    for request in req.events:
        data = request.model_dump(exclude_none=True)
        when = sim.state.time if request.time is None else request.time
        if when < sim.state.time - 0.051 or when >= sim.scenario.duration_seconds - 1e-8:
            raise HTTPException(422, "Injection time must be within the remaining simulation")
        if request.type == "UAV_FAILURE" and request.uav_id not in sim.state.uavs:
            raise HTTPException(422, "Choose a UAV in this run")
        if request.type == "DYNAMICS_CHANGE" and (
            sim.flight is None or request.uav_id not in {*sim.state.uavs, "all"}
            or all(value is None for value in (request.alpha, request.mass, request.drag_coeff))
        ):
            raise HTTPException(422, "Choose a dynamic flight controller, vehicle and perturbation")
        if request.type in {"LINK_OUTAGE", "LINK_DEGRADATION"} and (
            not request.link or request.link[0] == request.link[1] or not set(request.link) <= nodes
        ):
            raise HTTPException(422, "Choose two distinct endpoints in this run")
        if request.type == "NEW_PRIORITY_POI":
            if not request.poi_id or request.poi_id in reserved_ids:
                raise HTTPException(422, "Enter a unique PoI ID")
            if not request.position or not all(
                low <= value <= high for value, low, high in zip(
                    request.position, sim.scenario.geofence_min, sim.scenario.geofence_max
                )
            ):
                raise HTTPException(422, "PoI position must be within the geofence")
            reserved_ids.add(request.poi_id)
        staged.append(ScenarioEvent(time=max(when, sim.state.time), type=request.type, data=data))
    sim.schedule_events(staged)
    if sim_mgr.twin_sim:
        sim_mgr.twin_sim.schedule_events(staged)
    return {"scheduled": [round(event.time, 3) for event in staged]}


def recording_info(frames: list[dict]) -> dict:
    first, last = frames[0], frames[-1]
    return {
        "session_id": last["metrics"]["session_id"], "frames": len(frames),
        "first_ts": first["timestamp"], "last_ts": last["timestamp"],
        "scenario": last["scenario"], "seed": last["seed"],
        "flight_controller": last["flight_controller"], "source_revision": last["source_revision"],
    }


class SaveRecordingRequest(BaseModel):
    run_id: str


@app.post("/api/runs/save", status_code=201)
async def save_recording(req: SaveRecordingRequest):
    if not sim_mgr.recorded_frames or not sim_mgr.sim or req.run_id != sim_mgr.session_id:
        raise HTTPException(409, "No telemetry frames are available")
    frames = list(sim_mgr.recorded_frames)
    current = sim_mgr.get_current_state_payload()
    if current["timestamp"] == frames[-1]["timestamp"]:
        frames[-1] = current
    else:
        frames.append(current)
    meta = recording_info(frames)
    events = [asdict(event) for event in sim_mgr.sim.log.entries]
    schedule = [{**event.data, "scheduled_time": event.time} for event in sim_mgr.sim.events]
    await asyncio.to_thread(write_recording, meta, frames, events, schedule)
    return meta


def write_recording(meta: dict, frames: list[dict], events: list[dict], schedule: list[dict]) -> None:
    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
    path = RECORDINGS_DIR / f"{meta['session_id']}.json.gz"
    tmp = path.with_suffix(f".{uuid4().hex}.tmp")
    try:
        with gzip.open(tmp, "wt", encoding="utf-8") as out:
            json.dump({"meta": meta, "frames": frames, "events": events, "schedule": schedule},
                      out, allow_nan=False)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


@app.get("/api/runs")
def list_runs():
    runs = []
    for path in sorted(RECORDINGS_DIR.glob("*.json.gz"), key=lambda item: item.stat().st_mtime, reverse=True):
        try:
            with gzip.open(path, "rt", encoding="utf-8") as recording:
                runs.append(json.load(recording)["meta"])
        except (OSError, ValueError, KeyError):
            logger.warning("Skipping unreadable recording %s", path.name)
    return {"runs": runs}


@app.get("/api/runs/{session_id}")
def get_run_frames(session_id: str):
    if not re.fullmatch(r"[0-9a-f]{32}", session_id):
        raise HTTPException(404, "Recording not found")
    try:
        with gzip.open(RECORDINGS_DIR / f"{session_id}.json.gz", "rt", encoding="utf-8") as recording:
            return json.load(recording)
    except FileNotFoundError:
        raise HTTPException(404, "Recording not found")


# ==============================================================================
# WebSocket Endpoint for Live Frontend Telemetry & Control
# ==============================================================================

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    sim_mgr.active_websockets.add(websocket)
    logger.info(f"Client connected. Active clients: {len(sim_mgr.active_websockets)}")

    # Send initial state immediately
    initial_payload = sim_mgr.get_current_state_payload()
    if initial_payload:
        await websocket.send_text(json.dumps(initial_payload))

    try:
        while True:
            text = await websocket.receive_text()
            try:
                msg = json.loads(text)
                action = msg.get("action")
                logger.info(f"WebSocket command received: {action} (data={msg})")

                if action in {"PAUSE", "RESUME", "RESET", "STOP"}:
                    sim_mgr.playback(action)
                elif action == "SET_FLIGHT":
                    controller = msg.get("controller", "adaptive")
                    sim_mgr.set_flight_controller(controller)
                elif action == "SELECT_SCENARIO":
                    sc_name = msg.get("scenario")
                    if sc_name:
                        sim_mgr.load_scenario(sc_name)
                elif action == "INJECT":
                    inject_type = msg.get("type")
                    target = msg.get("target")
                    params = msg.get("params", {})

                    if inject_type == "UAV_FAILURE":
                        sim_mgr.inject_uav_failure(target or "uav_03", reason=params.get("reason", "Motor failure"))
                    elif inject_type == "DYNAMICS_CHANGE":
                        sim_mgr.inject_dynamics_change(target=target, params=params)
                    elif inject_type == "PACKET_LOSS":
                        center = params.get("center", [1100, 900, 40])
                        radius = params.get("radius", 400.0)
                        loss_rate = params.get("loss_rate", 0.65)
                        sim_mgr.inject_packet_loss(center=center, radius=radius, loss_rate=loss_rate)
                    elif inject_type == "EMERGENCY_POI":
                        sim_mgr.inject_emergency_poi(
                            pid=params.get("id"),
                            name=params.get("name"),
                            position=params.get("position", [1550, 1250, 30]),
                            priority=params.get("priority", 1.0),
                        )

                # Immediately send updated state following command
                await websocket.send_text(json.dumps(sim_mgr.get_current_state_payload()))

            except json.JSONDecodeError:
                pass

    except WebSocketDisconnect:
        sim_mgr.active_websockets.discard(websocket)
        logger.info(f"Client disconnected. Remaining: {len(sim_mgr.active_websockets)}")
    except Exception as e:
        sim_mgr.active_websockets.discard(websocket)
        logger.error(f"WebSocket error: {e}")
