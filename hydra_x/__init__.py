"""HYDRA-X: heterogeneous UAV + snake swarm autonomy (ML/software stack only).

This package implements the simulation, world model, and HSN (Hybrid Swarm
Neuro-control) decision architecture described in spec_doc-2.md, scoped to
pure software/ML: perception->world-state fusion, temporal + topology
reasoning, mission-level decision making, and a deterministic safety shield.

No hardware, ROS2, or embedded integration lives here -- see spec_doc-2.md
section 31 onward for that layer, which is explicitly out of scope for this
package.
"""
