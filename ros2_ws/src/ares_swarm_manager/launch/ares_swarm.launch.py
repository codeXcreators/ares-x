"""Launches the swarm manager + one uav_agent node per UAV in the scenario.

    ros2 launch ares_swarm_manager ares_swarm.launch.py scenario_path:=config/scenarios/baseline.yaml
"""
import math
import os
import sys

from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node

PROJECT_ROOT = os.environ.get(
    "ARES_PROJECT_ROOT", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "..", ".."))
)
sys.path.insert(0, PROJECT_ROOT)

from ares.scenario import Scenario  # noqa: E402


def generate_launch_description():
    scenario_path_arg = DeclareLaunchArgument(
        "scenario_path", default_value="config/scenarios/baseline.yaml"
    )

    # Scenario is read here (launch-generation time) purely to know how many
    # UAV agent nodes to spawn and where to start them - the swarm_manager
    # node re-reads the same file at runtime for the actual mission data.
    scenario_path_default = "config/scenarios/baseline.yaml"
    scenario = Scenario.load(os.path.join(PROJECT_ROOT, scenario_path_default))

    nodes = [
        scenario_path_arg,
        Node(
            package="ares_swarm_manager",
            executable="swarm_manager_node",
            name="swarm_manager",
            output="screen",
            parameters=[{"scenario_path": LaunchConfiguration("scenario_path")}],
        ),
    ]

    for i in range(scenario.uav_count):
        angle = 2 * math.pi * i / scenario.uav_count
        uid = f"uav_{i+1:02d}"
        nodes.append(
            Node(
                package="ares_uav_agent",
                executable="uav_agent_node",
                name=f"uav_agent_{uid}",
                output="screen",
                parameters=[{
                    "uav_id": uid,
                    "start_x": float(scenario.gcs_position[0] + 15.0 * math.cos(angle)),
                    "start_y": float(scenario.gcs_position[1] + 15.0 * math.sin(angle)),
                    "start_z": float(scenario.gcs_position[2] + 30.0),
                    "home_x": float(scenario.home_position[0]),
                    "home_y": float(scenario.home_position[1]),
                    "home_z": float(scenario.home_position[2]),
                    "max_speed": float(scenario.max_speed_mps),
                    "battery_drain_rate": float(scenario.battery_drain_rate),
                    "battery_percent": float(scenario.battery_percent),
                }],
            )
        )

    return LaunchDescription(nodes)
