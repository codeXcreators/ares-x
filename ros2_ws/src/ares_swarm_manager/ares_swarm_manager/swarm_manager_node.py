"""Level-1 swarm intelligence ROS 2 node.

Bridges the pure-Python `ares` autonomy engine (task/relay allocation,
fault detection, recovery tracking, safety) onto real ROS 2 topics so it
can drive real UAV agent nodes instead of the offline `Simulator` loop in
`ares/sim.py`.

Subscribes:  /uav/{id}/state   (ares_msgs/UAVState)  - telemetry in
Publishes:   /uav/{id}/command (ares_msgs/UAVCommand) - role/target out
             /swarm/graph      (ares_msgs/SwarmGraph)
             /swarm/roles      (ares_msgs/RoleAssignment) on every change
             /swarm/metrics    (std_msgs/String, JSON)

This node runs the *identical* allocator/relay/recovery/safety code from
`ares/`, just driven by ROS 2 telemetry instead of the internal kinematic
model - swapping in real PX4 SITL telemetry later only requires changing
what publishes to /uav/{id}/state, not this node.
"""
from __future__ import annotations

import json
import os
import sys

import rclpy
from rclpy.node import Node
from std_msgs.msg import String
from geometry_msgs.msg import Point

from ares_msgs.msg import UAVState as UAVStateMsg
from ares_msgs.msg import UAVCommand, SwarmGraph, LinkMetric as LinkMetricMsg

PROJECT_ROOT = os.environ.get(
    "ARES_PROJECT_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "..", ".."))
)
sys.path.insert(0, PROJECT_ROOT)

from ares.scenario import Scenario  # noqa: E402
from ares.state import SwarmState, UAVState, PoI, PoIStatus, Role, Health, dist  # noqa: E402
from ares.network import build_links, compute_connectivity, update_network_state  # noqa: E402
from ares.allocator import GreedyPriorityAllocator  # noqa: E402
from ares.relay import GraphRelayAllocator  # noqa: E402
from ares.recovery import FaultDetector, RecoveryPlanner  # noqa: E402
from ares.safety import SafetySupervisor  # noqa: E402
from ares.eventlog import EventLog  # noqa: E402

TICK_HZ = 2.0
ARRIVAL_RADIUS_M = 5.0


class SwarmManagerNode(Node):
    def __init__(self) -> None:
        super().__init__("swarm_manager")

        self.declare_parameter("scenario_path", "config/scenarios/baseline.yaml")
        scenario_path = self.get_parameter("scenario_path").get_parameter_value().string_value
        self.scenario = Scenario.load(os.path.join(PROJECT_ROOT, scenario_path))

        self.state = SwarmState(gcs_position=list(self.scenario.gcs_position))
        for p in self.scenario.pois:
            self.state.pois[p.id] = PoI(
                id=p.id, position=list(p.position), priority=p.priority,
                required_data=list(p.required_data), deadline=p.deadline, risk=p.risk,
            )
        for i in range(self.scenario.uav_count):
            uid = f"uav_{i+1:02d}"
            self.state.uavs[uid] = UAVState(
                id=uid,
                position=list(self.scenario.gcs_position),
                home_position=list(self.scenario.home_position),
                battery=self.scenario.battery_percent,
                max_speed=self.scenario.max_speed_mps,
                comm_range=self.scenario.comm_range_m,
            )
            self.create_subscription(
                UAVStateMsg, f"/uav/{uid}/state", self._make_state_cb(uid), 10
            )

        self.command_pubs = {
            uid: self.create_publisher(UAVCommand, f"/uav/{uid}/command", 10)
            for uid in self.state.uavs
        }
        self.graph_pub = self.create_publisher(SwarmGraph, "/swarm/graph", 10)
        self.metrics_pub = self.create_publisher(String, "/swarm/metrics", 10)

        self.log = EventLog()
        self.task_allocator = GreedyPriorityAllocator()
        self.relay_allocator = GraphRelayAllocator()
        self.fault_detector = FaultDetector()
        self.recovery_planner = RecoveryPlanner()
        self.safety = SafetySupervisor(self.scenario.geofence_min, self.scenario.geofence_max)

        self._received_telemetry: set[str] = set()
        self.timer = self.create_timer(1.0 / TICK_HZ, self._tick)
        self.get_logger().info(
            f"swarm_manager up: {len(self.state.uavs)} UAVs expected, scenario={self.scenario.name}"
        )

    def _make_state_cb(self, uid: str):
        def cb(msg: UAVStateMsg) -> None:
            u = self.state.uavs[uid]
            u.position = [msg.position.x, msg.position.y, msg.position.z]
            u.velocity = [msg.velocity.x, msg.velocity.y, msg.velocity.z]
            u.battery = msg.battery
            u.health = Health(msg.health) if msg.health else u.health
            self._received_telemetry.add(uid)

        return cb

    def _tick(self) -> None:
        dt = 1.0 / TICK_HZ
        self.state.time += dt

        self.safety.enforce_geofence(self.state, self.log)
        self.safety.check_separation(self.state, self.log)

        build_links(self.state)
        compute_connectivity(self.state)
        update_network_state(self.state)

        self.fault_detector.detect(self.state, self.log)
        self.recovery_planner.update(self.state, dt, self.log)
        self.safety.enforce_battery_reserve(self.state, self.scenario.battery_reserve_pct, self.log)
        self._check_arrivals()

        self.task_allocator.assign(self.state, self.scenario.battery_drain_rate, self.scenario.battery_reserve_pct, self.log)
        self.relay_allocator.allocate(self.state, self.scenario.battery_drain_rate, self.scenario.battery_reserve_pct, self.log)

        self._publish_commands()
        self._publish_graph()
        self._publish_metrics()

    def _check_arrivals(self) -> None:
        """The per-UAV agent node only knows its own position/target - PoI
        completion state lives here, in the swarm manager, so arrival
        detection for task purposes happens on this side of the wire."""
        for u in self.state.alive_uavs():
            if not u.current_task or u.current_task not in self.state.pois:
                continue
            poi = self.state.pois[u.current_task]
            if poi.status == PoIStatus.COMPLETE:
                continue
            if dist(u.position, poi.position) < ARRIVAL_RADIUS_M:
                poi.status = PoIStatus.COMPLETE
                poi.completed_at = self.state.time
                u.role = Role.IDLE
                u.current_task = None
                u.target = None
                self.log.emit(
                    self.state.time, "TASK_ASSIGNMENT", source=u.id, trigger="arrival",
                    old_state=PoIStatus.ASSIGNED.value, new_state=PoIStatus.COMPLETE.value,
                    reason=f"survey of {poi.id} complete",
                )

    def _publish_commands(self) -> None:
        for uid, u in self.state.uavs.items():
            msg = UAVCommand()
            msg.uav_id = uid
            msg.role = u.role.value
            msg.current_task = u.current_task or ""
            target = u.target or u.position
            msg.target = Point(x=float(target[0]), y=float(target[1]), z=float(target[2]))
            self.command_pubs[uid].publish(msg)

    def _publish_graph(self) -> None:
        msg = SwarmGraph()
        msg.global_network_state = self.state.global_network_state.value
        msg.connected_to_gcs = list(self.state.connected_to_gcs)
        links = []
        for (a, b), link in self.state.links.items():
            lm = LinkMetricMsg()
            lm.node_a, lm.node_b = a, b
            lm.distance_m = float(link.distance)
            lm.pdr = float(link.pdr)
            lm.latency_ms = float(link.latency_ms)
            links.append(lm)
        msg.links = links
        self.graph_pub.publish(msg)

    def _publish_metrics(self) -> None:
        payload = {
            "time": self.state.time,
            "network_state": self.state.global_network_state.value,
            "connected_count": len(self.state.connected_to_gcs),
            "relay_reallocations": self.state.relay_reallocations,
            "collisions": self.state.collisions,
        }
        self.metrics_pub.publish(String(data=json.dumps(payload)))


def main(args=None) -> None:
    rclpy.init(args=args)
    node = SwarmManagerNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
