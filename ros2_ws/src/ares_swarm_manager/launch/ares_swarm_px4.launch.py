"""Launches the swarm manager bridged to a single real PX4 SITL vehicle via
px4_bridge_node, instead of the fake-kinematics uav_agent_node.

Prerequisite (run separately, in this order, before this launch file):
    1. MicroXRCEAgent udp4 -p 8888          (the uXRCE-DDS agent)
    2. cd px4_workspace/PX4-Autopilot && make px4_sitl gz_x500

This bridges exactly ONE vehicle (PX4 SITL's default topic namespace has
no per-vehicle prefix without additional multi-instance configuration) -
a real, physics-grounded proof that ares/'s allocator/relay/recovery/
safety code drives actual PX4 flight dynamics, not a claim that the full
8-UAV swarm runs through Gazebo yet. See docs/simulation.md.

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
