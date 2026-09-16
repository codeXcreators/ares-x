"""PX4 SITL telemetry/control bridge - the real physics-grounded
replacement for uav_agent_node.py's internal kinematic model.

Subscribes to PX4's real uXRCE-DDS topics (vehicle_local_position,
battery_status) and republishes them as ares_msgs/UAVState, exactly like
uav_agent_node.py does from its fake kinematics - so ares_swarm_manager
needs zero changes to consume either. Converts ares_msgs/UAVCommand
targets into PX4 TrajectorySetpoint messages via offboard control mode.

This is the seam PROJECT_CONTEXT.md section 32 and docs/architecture.md
describe: swap the UAV's motion source, keep every allocator/relay/
recovery/safety module in ares/ completely unchanged.

One instance of this node bridges exactly one PX4 SITL vehicle instance.
PX4 multi-vehicle SITL launches each vehicle as `bin/px4 -i N`: instance 0
(the default, no -i flag) publishes unprefixed /fmu/in|out/* topics,
instances N>0 publish under /px4_N/fmu/in|out/* - see
docs/simulation.md's "Multi-vehicle SITL" section for the exact launch
recipe. The `px4_instance` parameter here selects which vehicle this node
bridges.

KNOWN LIMITATION: telemetry (/fmu/out/*) has been verified correct for
instance 0, 1, and 2 simultaneously. Commands (/fmu/in/*) have only been
verified reliable for instance 0. IMPORTANT: before relaunching a
previously-killed instance N, `rm -rf
px4_workspace/PX4-Autopilot/build/px4_sitl_default/rootfs/N` - a stale
persisted parameter file there can silently hang PX4's startup script
before it even reaches uxrce_dds_client start (this was bug #1, found and
fixed - see docs/simulation.md). Even with a clean rootfs and confirmed
DDS entity creation (verified via the Agent's own log), command delivery
for N>0 still doesn't reliably reach PX4 - this is bug #2, narrowed to
"routing after entity creation" but not yet root-caused. Direct MAVLink
control on the per-instance port works fine as a diagnostic, ruling out
PX4-side health.
See docs/simulation.md.
"""
from __future__ import annotations

import os
import sys

import rclpy
from rclpy.node import Node
from rclpy.qos import QoSProfile, ReliabilityPolicy, DurabilityPolicy, HistoryPolicy
from geometry_msgs.msg import Point, Vector3

from px4_msgs.msg import (
    VehicleLocalPosition,
    BatteryStatus,
    OffboardControlMode,
    TrajectorySetpoint,
    VehicleCommand,
    VehicleStatus,
)

from ares_msgs.msg import UAVState as UAVStateMsg
from ares_msgs.msg import UAVCommand

PROJECT_ROOT = os.environ.get(
    "ARES_PROJECT_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "..", ".."))
)
sys.path.insert(0, PROJECT_ROOT)

# PX4 uses NED (North-East-Down); ares/ uses a plain local ENU-ish frame
# with Z-up (see sim.py's kinematics). This bridge does the one conversion
# point so nothing in ares/ needs to know PX4 exists.
def ned_to_ares(x: float, y: float, z: float) -> tuple[float, float, float]:
    return (x, y, -z)


def ares_to_ned(x: float, y: float, z: float) -> tuple[float, float, float]:
    return (x, y, -z)


PX4_QOS = QoSProfile(
    reliability=ReliabilityPolicy.BEST_EFFORT,
    durability=DurabilityPolicy.TRANSIENT_LOCAL,
    history=HistoryPolicy.KEEP_LAST,
    depth=1,
)


class PX4BridgeNode(Node):
    def __init__(self) -> None:
        super().__init__("px4_bridge")

        self.declare_parameter("uav_id", "uav_01")
        self.declare_parameter("battery_full_capacity_ah", 1.0)
        self.declare_parameter("px4_instance", 0)
        self.uav_id = self.get_parameter("uav_id").get_parameter_value().string_value
        px4_instance = self.get_parameter("px4_instance").get_parameter_value().integer_value
        # PX4's own convention: instance 0 is unprefixed, N>0 is /px4_N/...
        self.px4_prefix = "" if px4_instance == 0 else f"/px4_{px4_instance}"

        self.role = "IDLE"
        self.current_task = ""
        self.target = None
        self.latest_position = [0.0, 0.0, 0.0]
        self.armed = False
        self.in_offboard_mode = False
        self.offboard_setpoint_counter = 0
        self._offboard_requested = False

        # --- from PX4 ---
        self.create_subscription(
            VehicleLocalPosition, f"{self.px4_prefix}/fmu/out/vehicle_local_position_v1", self._on_local_position, PX4_QOS
        )
        self.create_subscription(
            BatteryStatus, f"{self.px4_prefix}/fmu/out/battery_status_v1", self._on_battery, PX4_QOS
        )
        self.create_subscription(
            VehicleStatus, f"{self.px4_prefix}/fmu/out/vehicle_status_v4", self._on_status, PX4_QOS
        )

        # --- to PX4 ---
        self.offboard_mode_pub = self.create_publisher(OffboardControlMode, f"{self.px4_prefix}/fmu/in/offboard_control_mode", PX4_QOS)
        self.trajectory_pub = self.create_publisher(TrajectorySetpoint, f"{self.px4_prefix}/fmu/in/trajectory_setpoint", PX4_QOS)
        self.command_pub = self.create_publisher(VehicleCommand, f"{self.px4_prefix}/fmu/in/vehicle_command", PX4_QOS)

        # --- to/from ares_swarm_manager (identical interface to uav_agent_node) ---
        self.state_pub = self.create_publisher(UAVStateMsg, f"/uav/{self.uav_id}/state", 10)
        self.create_subscription(UAVCommand, f"/uav/{self.uav_id}/command", self._on_ares_command, 10)

        self.timer = self.create_timer(0.1, self._tick)  # 10Hz, matches PX4 offboard minimum rate
        self.get_logger().info(f"px4_bridge up: bridging PX4 SITL <-> ares/{self.uav_id}")

    # ---- PX4 -> ares -------------------------------------------------

    def _on_local_position(self, msg: VehicleLocalPosition) -> None:
        x, y, z = ned_to_ares(msg.x, msg.y, msg.z)
        self.latest_position = [x, y, z]
        self._publish_ares_state()

    def _on_battery(self, msg: BatteryStatus) -> None:
        self._battery_pct = msg.remaining * 100.0

    def _on_status(self, msg: VehicleStatus) -> None:
        self.armed = msg.arming_state == VehicleStatus.ARMING_STATE_ARMED
        self.in_offboard_mode = msg.nav_state == VehicleStatus.NAVIGATION_STATE_OFFBOARD

    def _publish_ares_state(self) -> None:
        out = UAVStateMsg()
        out.id = self.uav_id
        out.position = Point(x=self.latest_position[0], y=self.latest_position[1], z=self.latest_position[2])
        out.velocity = Vector3(x=0.0, y=0.0, z=0.0)
        out.battery = float(getattr(self, "_battery_pct", 100.0))
        out.role = self.role
        out.health = "OK"
        out.current_task = self.current_task
        self.state_pub.publish(out)

    # ---- ares -> PX4 ---------------------------------------------------

    def _on_ares_command(self, msg: UAVCommand) -> None:
        self.role = msg.role
        self.current_task = msg.current_task
        self.target = [msg.target.x, msg.target.y, msg.target.z]

    def _tick(self) -> None:
        self._publish_offboard_heartbeat()
        # PX4 requires a continuous, *valid* (non-NaN) setpoint stream before
        # it will accept OFFBOARD or an arm request - if the swarm manager
        # hasn't assigned a target yet, hold the current position rather
        # than send nothing, or PX4 silently rejects both requests below
        # with no error surfaced here (discovered by testing this exact
        # startup sequence against live SITL, not from documentation).
        self._publish_trajectory_setpoint(self.target or self.latest_position)

        # Request OFFBOARD once a few setpoints have streamed (PX4 needs a
        # steady stream before it accepts the mode switch), then wait for
        # PX4 to *confirm* nav_state == OFFBOARD before arming. Sending
        # both in the same tick gets the arm request rejected
        # (MAV_RESULT_TEMPORARILY_REJECTED) because the mode transition
        # hasn't completed yet - found by testing this exact sequence
        # against live SITL: the ack for command 400 came back result=1
        # every time until this was split into two steps.
        if self.offboard_setpoint_counter == 10 and not self._offboard_requested:
            self._engage_offboard_mode()
            self._offboard_requested = True
        elif self._offboard_requested and self.in_offboard_mode and not self.armed:
            self._arm()
        self.offboard_setpoint_counter += 1

    def _publish_offboard_heartbeat(self) -> None:
        msg = OffboardControlMode()
        msg.position = True
        msg.velocity = False
        msg.acceleration = False
        msg.attitude = False
        msg.body_rate = False
        msg.timestamp = int(self.get_clock().now().nanoseconds / 1000)
        self.offboard_mode_pub.publish(msg)

    def _publish_trajectory_setpoint(self, target_ares_frame: list[float]) -> None:
        x, y, z = ares_to_ned(*target_ares_frame)
        msg = TrajectorySetpoint()
        msg.position = [float(x), float(y), float(z)]
        msg.timestamp = int(self.get_clock().now().nanoseconds / 1000)
        self.trajectory_pub.publish(msg)

    def _send_vehicle_command(self, command: int, param1: float = 0.0, param2: float = 0.0) -> None:
        msg = VehicleCommand()
        msg.command = command
        msg.param1 = param1
        msg.param2 = param2
        msg.target_system = 1
        msg.target_component = 1
        msg.source_system = 1
        msg.source_component = 1
        msg.from_external = True
        msg.timestamp = int(self.get_clock().now().nanoseconds / 1000)
        self.command_pub.publish(msg)

    def _engage_offboard_mode(self) -> None:
        self._send_vehicle_command(VehicleCommand.VEHICLE_CMD_DO_SET_MODE, param1=1.0, param2=6.0)
        self.get_logger().info("requested OFFBOARD mode")

    def _arm(self) -> None:
        self._send_vehicle_command(VehicleCommand.VEHICLE_CMD_COMPONENT_ARM_DISARM, param1=1.0)
        self.get_logger().info("requested ARM")


def main(args=None) -> None:
    rclpy.init(args=args)
    node = PX4BridgeNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
