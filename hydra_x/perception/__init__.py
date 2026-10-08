"""Thermal perception stack (spec_doc-2.md sections 8, 24.1 "thermal human").

IMPORTANT SCOPE NOTE: the CNN here is trained entirely on procedurally
generated *synthetic* thermal imagery (perception/thermal_sim.py) -- there is
no real thermal camera, no real labeled SAR dataset, and no field validation
anywhere in this repo. This package demonstrates a real, gradient-verified,
trained detection pipeline (classical blob extraction + a trained CNN
classifier), not a field-ready perception system. See this package's README
section for what would actually be required before trusting it on a real
mission.
"""
from hydra_x.perception.cnn import Conv2D, MaxPool2D, Dense
from hydra_x.perception.detector import ThermalDetector, Detection

__all__ = ["Conv2D", "MaxPool2D", "Dense", "ThermalDetector", "Detection"]
