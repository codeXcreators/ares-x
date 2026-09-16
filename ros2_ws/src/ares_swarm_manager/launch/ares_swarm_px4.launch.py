"""Launches the swarm manager bridged to a single real PX4 SITL vehicle via
px4_bridge_node, instead of the fake-kinematics uav_agent_node.

Prerequisite (run separately, in this order, before this launch file):
    1. MicroXRCEAgent udp4 -p 8888          (the uXRCE-DDS agent)
    2. cd px4_workspace/PX4-Autopilot && make px4_sitl gz_x500

This bridges exactly ONE vehicle. PX4 multi-instance spawning/telemetry
works (see docs/simulation.md's "Multi-vehicle SITL"), but the ROS2 DDS
*command* path only reliably reaches PX4 instance 0 so far - a specific
unresolved uXRCE-DDS bug, not a design limitation of this launch file.
Bumping px4_instance here for a second vehicle will connect but won't
reliably control it yet.

    ros2 launch ares_swarm_manager ares_swarm_px4.launch.py
"""
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        DeclareLaunchArgument("scenario_path", default_value="config/scenarios/baseline.yaml"),
        DeclareLaunchArgument("uav_id", default_value="uav_01"),
        Node(
            package="ares_swarm_manager",
            executable="swarm_manager_node",
            name="swarm_manager",
            output="screen",
            parameters=[{"scenario_path": LaunchConfiguration("scenario_path")}],
        ),
        Node(
            package="ares_uav_agent",
            executable="px4_bridge_node",
            name="px4_bridge",
            output="screen",
            parameters=[{"uav_id": LaunchConfiguration("uav_id")}],
        ),
    ])
