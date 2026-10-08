"""Event-loop simulator tying scenario + agents + world model together
(spec_doc-2.md section 28-29).

This is the "repeatable disaster missions" box from the spec's simulation
architecture diagram. It does not know about HSN/rule-based decision making
at all -- it only accepts embodiment-adapter-style commands
(`{"uav_01": {"target_position": [...]}, ...}`) and produces fresh
Observation/AgentState telemetry each tick. Decision logic lives in
rule_based/ and hsn/, which both consume `world.snapshot()` and emit
commands back into `apply_commands`.
"""
from __future__ import annotations

import random

from hydra_x.sim.agents import SnakeSim, UAVSim, comm_quality_for
from hydra_x.sim.scenario import DisasterScenario
from hydra_x.world_model.fusion import WorldModel
from hydra_x.world_model.state import CommEdge, DeploymentState, Observation, dist

UAV_ROLES = ["scout", "relay", "carrier"]
SNAKE_LINK_RANGE_M = 45.0
GAS_HAZARD_DETECT_RADIUS = 20.0
THERMAL_DETECT_RADIUS = 20.0

_thermal_detector = None
_thermal_weights_warned = False


def _get_thermal_detector():
    """Lazily loads a single shared ThermalDetector (trained weights from
    hydra_x/weights/thermal_cnn.json if present -- run
    `python -m hydra_x.perception.train` to produce them). Shared across all
    AgesSimulator instances so rollout generation doesn't reload/reinit a CNN
    thousands of times."""
    global _thermal_detector, _thermal_weights_warned
    if _thermal_detector is None:
        import json
        from pathlib import Path
        from hydra_x.perception.detector import ThermalDetector

        weights_path = Path(__file__).parent.parent / "weights" / "thermal_cnn.json"
        weights = json.loads(weights_path.read_text()) if weights_path.exists() else None
        if weights is None and not _thermal_weights_warned:
            print("[hydra_x] WARNING: no trained thermal_cnn.json found -- thermal detections will be "
                  "from an UNTRAINED network (near-random). Run `python -m hydra_x.perception.train` first.")
            _thermal_weights_warned = True
        _thermal_detector = ThermalDetector(weights=weights)
    return _thermal_detector


class AgesSimulator:
    def __init__(self, scenario: DisasterScenario, dt: float = 0.5):
        self.scenario = scenario
        self.dt = dt
        self.t = 0.0
        self.rng = random.Random(scenario.seed)
        self.world = WorldModel(mission={"scenario_id": scenario.scenario_id, "phase": "RECON"})

        base = [scenario.bounds[0] * 0.1, scenario.bounds[1] * 0.1, 30.0]
        self.uavs = {
            f"uav_{i:02d}": UAVSim(f"uav_{i:02d}", role, [base[0] + i * 5, base[1], base[2]], self.rng)
            for i, role in enumerate(UAV_ROLES)
        }
        self.snake = SnakeSim("snake_01", [base[0], base[1], 0.0], self.rng)
        self._obs_seq = 0
        self._deploy_requested = False

        for uav in self.uavs.values():
            self.world.ingest_agent_state(uav.state)
        self.world.ingest_agent_state(self.snake.state)

    # ------------------------------------------------------------------
    def apply_commands(self, commands: dict[str, dict]) -> None:
        """`commands` maps agent_id -> adapter output, e.g.
        {"uav_02": {"target_position": [x, y, z]},
         "uav_02": {"deploy_snake": True},
         "snake_01": {"target_position": [...], "retreat": True}}.
        """
        for agent_id, cmd in commands.items():
            if agent_id in self.uavs:
                uav = self.uavs[agent_id]
                if "target_position" in cmd:
                    uav.set_target(cmd["target_position"])
                if cmd.get("deploy_snake"):
                    uav.state.deployment_state = DeploymentState.DEPLOYING
                    self._deploy_requested = True
            elif agent_id == self.snake.state.agent_id:
                if cmd.get("retreat") or cmd.get("stop"):
                    self.snake.target = None
                elif "target_position" in cmd:
                    self.snake.set_target(cmd["target_position"])

    def _nearest_gas_severity(self, position: list[float]) -> float:
        best = 0.0
        for g in self.scenario.gas_sources:
            d = dist(position, g.position)
            if d <= g.radius:
                proximity = 1.0 - d / g.radius
                severity = min(1.0, proximity * g.ramp_rate * self.t)
                best = max(best, severity)
        return best

    def _handle_deployment(self) -> None:
        carrier = next((u for u in self.uavs.values() if u.role == "carrier"), None)
        if carrier is None:
            return
        if carrier.state.deployment_state == DeploymentState.DEPLOYING:
            if dist(carrier.state.position, self.snake.state.position) < 3.0 and not self.snake.deployed:
                self.snake.deployed = True
                self.snake.state.position = list(carrier.state.position)
                carrier.state.deployment_state = DeploymentState.DEPLOYED
                carrier.state.payload_status = "deployed"
                self.world.state.events.append({"type": "SNAKE_DEPLOYED", "timestamp": self.t})
            elif not self.snake.deployed:
                # carrier must get to the deployment site first (handled by its
                # own target_position command); keep snake riding along.
                self.snake.state.position = list(carrier.state.position)

    def _gen_observation(self, source_agent: str, sensor_type: str, observation_type: str,
                          value, position: list[float], confidence: float, uncertainty: float = 0.05) -> Observation:
        self._obs_seq += 1
        return Observation(
            observation_id=f"obs_{self._obs_seq:05d}",
            source_agent=source_agent,
            timestamp=self.t,
            sensor_type=sensor_type,
            observation_type=observation_type,
            value=value,
            confidence=confidence,
            uncertainty=uncertainty,
            position=list(position),
            coordinate_frame="world",
        )

    def step(self, commands: dict[str, dict] | None = None) -> None:
        if commands:
            self.apply_commands(commands)

        for uav in self.uavs.values():
            uav.step(self.dt)
        self._handle_deployment()
        gas_at_snake = self._nearest_gas_severity(self.snake.state.position) if self.snake.deployed else 0.0
        self.snake.step(self.dt, self.scenario.gas_sources, gas_at_snake)
        self.t += self.dt

        # Telemetry + comms.
        for uav in self.uavs.values():
            q, rssi, ploss, lat = comm_quality_for(uav.state.position, self.rng, self.scenario.comm_dropout_prob)
            uav.state.communication_quality = q
            uav.state.packet_loss = ploss
            uav.state.latency_ms = lat
            uav.state.timestamp = self.t
            self.world.ingest_agent_state(uav.state)
            self.world.ingest_comm_edge(CommEdge(
                a=uav.state.agent_id, b="ground", rssi_dbm=rssi, latency_ms=lat,
                packet_loss=ploss, distance=dist(uav.state.position, [0, 0, 0]), link_quality=q,
            ))

        if self.snake.deployed:
            nearest_uav = min(self.uavs.values(), key=lambda u: dist(u.state.position, self.snake.state.position))
            d = dist(nearest_uav.state.position, self.snake.state.position)
            link_quality = max(0.0, 1.0 - d / SNAKE_LINK_RANGE_M) * nearest_uav.state.communication_quality
            self.snake.state.communication_quality = link_quality
            self.snake.state.packet_loss = max(0.0, (1.0 - link_quality) * 0.7)
            self.world.ingest_comm_edge(CommEdge(
                a=self.snake.state.agent_id, b=nearest_uav.state.agent_id,
                distance=d, link_quality=link_quality, packet_loss=self.snake.state.packet_loss,
            ))
        self.snake.state.timestamp = self.t
        self.world.ingest_agent_state(self.snake.state)

        self._generate_perception_observations()

    def _generate_perception_observations(self) -> None:
        scout = next((u for u in self.uavs.values() if u.role == "scout"), None)
        observers = [u for u in self.uavs.values() if u.state.capabilities.get("wide_area_observation")]
        for survivor in self.scenario.survivors:
            for uav in observers:
                d = dist(uav.state.position[:2] + [0.0], survivor.position)
                if d <= survivor.detect_radius and self.rng.random() < 0.3:
                    conf = max(0.3, min(0.97, 1.0 - d / survivor.detect_radius))
                    obs = self._gen_observation(
                        uav.state.agent_id, "rgb_camera", "person", True, survivor.position, conf,
                    )
                    self.world.ingest_observation(obs)

        for opening in self.scenario.openings:
            for uav in observers:
                d = dist(uav.state.position[:2] + [0.0], opening.position)
                if d <= opening.detect_radius and self.rng.random() < 0.2:
                    obs = self._gen_observation(
                        uav.state.agent_id, "depth_camera", "opening", True, opening.position, 0.8,
                    )
                    self.world.ingest_observation(obs)

        if self.snake.deployed:
            severity = self.snake.state.gas_level
            if severity > 0.02:
                obs = self._gen_observation(
                    self.snake.state.agent_id, "gas", "hazard", severity, self.snake.state.position,
                    confidence=0.9, uncertainty=0.1,
                )
                self.world.ingest_observation(obs)

        self._generate_thermal_observations()

    def _generate_thermal_observations(self) -> None:
        """Real detections from a trained CNN (hydra_x/perception/), not a
        scripted dice roll: renders a synthetic thermal frame (ground-truth
        labeled by whichever scenario entity -- survivor/animal/gas source --
        is nearest, or unlabeled background if nothing is in range), runs it
        through the classical-candidate-extraction + CNN pipeline, and emits
        an Observation per real detection the model returns. Animal and
        hot_object detections are emitted too, but fusion.py intentionally
        does NOT turn them into targets -- the whole point is demonstrating
        the false-positive screen, not just detecting "heat"."""
        import numpy as np
        from hydra_x.perception.thermal_sim import generate_scene

        thermal_uavs = [u for u in self.uavs.values() if u.state.capabilities.get("thermal_detection")]
        if not thermal_uavs:
            return
        detector = _get_thermal_detector()
        np_rng = np.random.default_rng(self.rng.getrandbits(32))

        for uav in thermal_uavs:
            if self.rng.random() >= 0.3:
                continue
            candidates = (
                [("human", s.position, s.detect_radius) for s in self.scenario.survivors]
                + [("animal", a.position, a.detect_radius) for a in self.scenario.animals]
                + [("hot_object", g.position, g.radius) for g in self.scenario.gas_sources]
            )
            in_range = [(label, pos, dist(uav.state.position[:2] + [0.0], pos))
                        for label, pos, radius in candidates
                        if dist(uav.state.position[:2] + [0.0], pos) <= max(radius, THERMAL_DETECT_RADIUS)]
            if in_range:
                label, entity_pos, _ = min(in_range, key=lambda x: x[2])
            else:
                label, entity_pos = "background", None

            frame, _, _ = generate_scene(np_rng, label=label)
            for det in detector.detect(frame):
                if det.predicted_class == "background":
                    continue
                position = entity_pos if entity_pos is not None else list(uav.state.position)
                # "human" -> "person" keeps vocabulary consistent with the
                # existing RGB-camera path (world_model/fusion.py's
                # _fuse_target dispatch); "animal"/"hot_object" are passed
                # through unchanged so fusion.py can specifically recognize
                # and reject them instead of treating any heat as a survivor.
                observation_type = "person" if det.predicted_class == "human" else det.predicted_class
                obs = self._gen_observation(
                    uav.state.agent_id, "thermal_camera", observation_type, True,
                    position, det.confidence, uncertainty=1.0 - det.confidence,
                )
                self.world.ingest_observation(obs)

    def snapshot(self):
        return self.world.snapshot()
