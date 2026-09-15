"""Level-2 per-UAV autonomy ROS 2 node.

Owns exactly one UAV's local state: consumes role/target commands from the
swarm manager and publishes telemetry. Movement/battery here use the same
lightweight kinematic model as `ares/sim.py` so behavior matches the
offline simulator - this is the file to replace with a PX4 SITL /
uXRCE-DDS telemetry bridge when moving off the internal kinematic model
(see PROJECT_CONTEXT.md section 32 / docs/architecture.md).
"""
from __future__ import annotations

import math
import os
import sys

import rclpy
from rclpy.node import Node
from geometry_msgs.msg import Point, Vector3

from ares_msgs.msg import UAVState as UAVStateMsg
from ares_msgs.msg import UAVCommand

PROJECT_ROOT = os.environ.get(
    "ARES_PROJECT_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "..", ".."))
)
sys.path.insert(0, PROJECT_ROOT)

TICK_HZ = 5.0
ARRIVAL_RADIUS_M = 5.0
CHARGE_RATE_PCT_PER_S = 0.4


class UAVAgentNode(Node):
    def __init__(self) -> None:
        super().__init__("uav_agent")

        self.declare_parameter("uav_id", "uav_01")
        self.declare_parameter("start_x", 0.0)
        self.declare_parameter("start_y", 0.0)
        self.declare_parameter("start_z", 30.0)
        self.declare_parameter("home_x", 0.0)
        self.declare_parameter("home_y", 0.0)
        self.declare_parameter("home_z", 0.0)
        self.declare_parameter("max_speed", 10.0)
        self.declare_parameter("battery_drain_rate", 0.03)
        self.declare_parameter("battery_percent", 100.0)

        self.uav_id = self.get_parameter("uav_id").get_parameter_value().string_value
        self.position = [
            self.get_parameter("start_x").value,
            self.get_parameter("start_y").value,
            self.get_parameter("start_z").value,
        ]
        self.home = [
            self.get_parameter("home_x").value,
            self.get_parameter("home_y").value,
            self.get_parameter("home_z").value,
        ]
        self.max_speed = self.get_parameter("max_speed").value
        self.battery_drain_rate = self.get_parameter("battery_drain_rate").value
        self.battery = self.get_parameter("battery_percent").value

        self.role = "IDLE"
        self.current_task = ""
        self.target = None
        self.health = "OK"

        self.state_pub = self.create_publisher(UAVStateMsg, f"/uav/{self.uav_id}/state", 10)
        self.create_subscription(UAVCommand, f"/uav/{self.uav_id}/command", self._on_command, 10)

        self.timer = self.create_timer(1.0 / TICK_HZ, self._tick)
        self.get_logger().info(f"uav_agent up: {self.uav_id} at {self.position}")

    def _on_command(self, msg: UAVCommand) -> None:
        self.role = msg.role
        self.current_task = msg.current_task
        self.target = [msg.target.x, msg.target.y, msg.target.z]

    def _tick(self) -> None:
        dt = 1.0 / TICK_HZ
        self._move(dt)
        self._update_energy(dt)
        self._publish_state()

    def _move(self, dt: float) -> None:
        if not self.target or self.health == "FAILED":
            return
        d = math.dist(self.position, self.target)
        if d < 1e-6:
            return
        step = min(self.max_speed * dt, d)
        direction = [(t - p) / d for p, t in zip(self.position, self.target)]
        self.position = [p + direction[i] * step for i, p in enumerate(self.position)]

        if math.dist(self.position, self.target) < ARRIVAL_RADIUS_M and self.role == "RETURN_TO_BASE":
            self.role = "CHARGING"

    def _update_energy(self, dt: float) -> None:
        if self.health == "FAILED":
            return
        if self.role == "CHARGING":
            self.battery = min(100.0, self.battery + CHARGE_RATE_PCT_PER_S * dt)
            if self.battery >= 100.0:
                self.role = "IDLE"
        else:
            rate = self.battery_drain_rate
            if self.role in ("RELAY", "SURVEY_RELAY_HYBRID", "BACKUP_RELAY"):
                rate *= 1.15
            self.battery = max(0.0, self.battery - rate * dt)

    def _publish_state(self) -> None:
        msg = UAVStateMsg()
        msg.id = self.uav_id
        msg.position = Point(x=self.position[0], y=self.position[1], z=self.position[2])
        msg.velocity = Vector3(x=0.0, y=0.0, z=0.0)
        msg.battery = float(self.battery)
        msg.role = self.role
        msg.health = self.health
        msg.current_task = self.current_task
        self.state_pub.publish(msg)


def main(args=None) -> None:
    rclpy.init(args=args)
    node = UAVAgentNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
