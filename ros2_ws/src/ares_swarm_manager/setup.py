import glob
from setuptools import setup, find_packages

package_name = "ares_swarm_manager"

setup(
    name=package_name,
    version="0.1.0",
    packages=find_packages(exclude=["test"]),
    data_files=[
        ("share/ament_index/resource_index/packages", [f"resource/{package_name}"]),
        (f"share/{package_name}", ["package.xml"]),
        (f"share/{package_name}/launch", glob.glob("launch/*.launch.py")),
    ],
    install_requires=["setuptools"],
    zip_safe=True,
    maintainer="ARES-X team",
    maintainer_email="trivikramnarayanan@gmail.com",
    description="Level-1 swarm intelligence node wrapping the ares Python autonomy engine.",
    license="Apache-2.0",
    entry_points={
        "console_scripts": [
            "swarm_manager_node = ares_swarm_manager.swarm_manager_node:main",
        ],
    },
)
