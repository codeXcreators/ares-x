cmake_minimum_required(VERSION 3.8)
project(ares_msgs)

find_package(ament_cmake REQUIRED)
find_package(rosidl_default_generators REQUIRED)
find_package(std_msgs REQUIRED)
find_package(geometry_msgs REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "msg/UAVState.msg"
  "msg/LinkMetric.msg"
  "msg/SwarmGraph.msg"
  "msg/RoleAssignment.msg"
  "msg/UAVCommand.msg"
  "action/SurveyPoI.action"
  "action/MoveToRelayPosition.action"
  "action/ReturnToBase.action"
  "action/RecoverConnectivity.action"
  DEPENDENCIES std_msgs geometry_msgs
)

ament_package()
