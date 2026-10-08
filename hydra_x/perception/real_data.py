"""Loader for real thermal imagery patches (hydra_x/perception/data/real_thermal_patches.npz).

Provenance: built from two public, CC-licensed thermal object-detection
datasets on Hugging Face (downloaded and processed once; see
`docs/real_thermal_dataset.md` for the exact build script and process):

  - Francesco/thermal-dogs-and-people-x6ejw (license: cc) -- real thermal
    camera images with bounding-box annotations for "person" and "dog".
  - Francesco/thermal-cheetah-my4dp (license: cc) -- real thermal camera
    images with bounding-box annotations for "human" and "cheetah".

Both are originally Roboflow/RF100 object-detection datasets, re-purposed
here as a classification problem: a PATCH_SIZE x PATCH_SIZE crop centered on
each annotated bounding box (dog/cheetah -> "animal", person/human ->
"human"), plus random non-overlapping crops from the same images as
"background" negatives.

IMPORTANT CAVEATS (do not skip these when deciding how much to trust this):
  - There is no real "hot_object" (fire/engine/sun-glare false-positive)
    class in either source dataset -- that class remains purely synthetic
    (perception/thermal_sim.py). A model trained on this data has not seen
    a single real example of the single most important real-world
    false-positive category for thermal survivor detection.
  - Pixel intensity (0-255 grayscale) is used as a stand-in for calibrated
    temperature -- these are consumer/research thermal camera JPEGs, not
    calibrated radiometric data, so there's no real "this pixel is 37C"
    guarantee the way the synthetic generator's ground truth has.
  - Total real data is small (~680 train / 199 val / 117 test patches) and
    imbalanced toward "background" -- not enough on its own to be a
    confident claim of real-world generalization, though it is substantially
    better evidence than synthetic-only training.
  - These datasets were not collected for disaster/SAR scenarios
    specifically (the dogs-and-people set looks like general outdoor thermal
    footage, the cheetah set is wildlife-monitoring-style), so domain shift
    to an actual post-disaster scene (rubble, structural heat, smoke) is
    unaddressed.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np

DATA_PATH = Path(__file__).parent / "data" / "real_thermal_patches.npz"
CLASSES = ["background", "human", "animal", "hot_object"]


def load_real_thermal_patches() -> dict[str, tuple[np.ndarray, np.ndarray]]:
    """Returns {"train": (X, y), "validation": (X, y), "test": (X, y)} with
    X shape [N, 1, 16, 16] (grayscale) and y integer class indices into
    CLASSES (no "hot_object" examples will ever appear -- see module
    docstring)."""
    if not DATA_PATH.exists():
        raise FileNotFoundError(
            f"{DATA_PATH} not found -- run the dataset build process described in "
            "docs/real_thermal_dataset.md to regenerate it from the source HF datasets."
        )
    data = np.load(DATA_PATH)
    return {
        "train": (data["X_train"], data["y_train"]),
        "validation": (data["X_validation"], data["y_validation"]),
        "test": (data["X_test"], data["y_test"]),
    }
