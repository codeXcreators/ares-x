from setuptools import setup, find_packages

package_name = "ares_uav_agent"

setup(
    name=package_name,
    version="0.1.0",
    packages=find_packages(exclude=["test"]),
    data_files=[
        ("share/ament_index/resource_index/packages", [f"resource/{package_name}"]),
        (f"share/{package_name}", ["package.xml"]),
    ],
    install_requires=["setuptools"],
    zip_safe=True,
    maintainer="ARES-X team",
    maintainer_email="trivikramnarayanan@gmail.com",
    description="Level-2 per-UAV autonomy node.",
    license="Apache-2.0",
    entry_points={
        "console_scripts": [
            "uav_agent_node = ares_uav_agent.uav_agent_node:main",
            "px4_bridge_node = ares_uav_agent.px4_bridge_node:main",
        ],
    },
)
