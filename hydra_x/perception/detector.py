"""Thermal detection pipeline: classical candidate-region extraction (no ML,
fully auditable) feeding a trained CNN classifier (perception/cnn.py).

This mirrors a real, legitimate classical-CV-plus-learned-classifier
architecture (threshold/connected-components for candidate regions, then a
small CNN to tell human vs. animal vs. a hot false-positive source apart) --
it's just trained on synthetic data (thermal_sim.py), not a real sensor feed.
See perception/__init__.py's docstring for that scope boundary.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from hydra_x.perception.cnn import Conv2D, Dense, Flatten, MaxPool2D, ReLU, Sequential
from hydra_x.perception.thermal_sim import CLASSES, PATCH_SIZE

CANDIDATE_THRESHOLD_C = 29.0
MIN_COMPONENT_PIXELS = 2


@dataclass
class Detection:
    center_rc: tuple[float, float]
    predicted_class: str
    confidence: float
    probs: dict


def _connected_components(mask: np.ndarray) -> list[list[tuple[int, int]]]:
    """Simple 4-connectivity flood fill -- frames are tiny (24x24), so a
    plain stack-based flood fill is fast enough and easy to verify by eye."""
    visited = np.zeros_like(mask, dtype=bool)
    components = []
    H, W = mask.shape
    for r0 in range(H):
        for c0 in range(W):
            if not mask[r0, c0] or visited[r0, c0]:
                continue
            stack = [(r0, c0)]
            visited[r0, c0] = True
            comp = []
            while stack:
                r, c = stack.pop()
                comp.append((r, c))
                for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nr, nc = r + dr, c + dc
                    if 0 <= nr < H and 0 <= nc < W and mask[nr, nc] and not visited[nr, nc]:
                        visited[nr, nc] = True
                        stack.append((nr, nc))
            components.append(comp)
    return components


def extract_candidates(frame: np.ndarray, threshold: float = CANDIDATE_THRESHOLD_C,
                        min_pixels: int = MIN_COMPONENT_PIXELS) -> list[tuple[float, float]]:
    """Returns a list of (row, col) centroids for connected hot regions."""
    mask = frame > threshold
    centroids = []
    for comp in _connected_components(mask):
        if len(comp) < min_pixels:
            continue
        rs = [p[0] for p in comp]
        cs = [p[1] for p in comp]
        centroids.append((float(np.mean(rs)), float(np.mean(cs))))
    return centroids


def build_thermal_cnn(seed: int = 0, weights: list | None = None) -> Sequential:
    """weights, if given, is [conv1_w, conv2_w, dense1_w, dense2_w] where
    each is a (W_list, b_list) pair from that layer's `to_list()`."""
    w = weights or [None, None, None, None]
    return Sequential([
        Conv2D(1, 8, 3, stride=1, padding=1, seed=seed, weights=w[0]),
        ReLU(),
        MaxPool2D(2, 2),
        Conv2D(8, 16, 3, stride=1, padding=1, seed=seed + 1, weights=w[1]),
        ReLU(),
        MaxPool2D(2, 2),
        Flatten(),
        Dense(16 * (PATCH_SIZE // 4) * (PATCH_SIZE // 4), 32, activation="relu", seed=seed + 2, weights=w[2]),
        Dense(32, len(CLASSES), seed=seed + 3, weights=w[3]),
    ])


def cnn_to_weights(net: Sequential) -> list:
    param_layers = [l for l in net.layers if l.params()]
    return [l.to_list() for l in param_layers]


class ThermalDetector:
    def __init__(self, seed: int = 0, weights: list | None = None,
                 confidence_threshold: float = 0.5):
        self.net = build_thermal_cnn(seed=seed, weights=weights)
        self.confidence_threshold = confidence_threshold

    def classify_patch(self, patch: np.ndarray) -> tuple[str, float, dict]:
        logits = self.net.forward(patch[None, None, :, :])[0]
        probs = np.exp(logits - logits.max())
        probs /= probs.sum()
        idx = int(np.argmax(probs))
        return CLASSES[idx], float(probs[idx]), {c: float(p) for c, p in zip(CLASSES, probs)}

    def detect(self, frame: np.ndarray) -> list[Detection]:
        half = PATCH_SIZE // 2
        padded = np.pad(frame, half, mode="edge")
        detections = []
        for (cy, cx) in extract_candidates(frame):
            cy_i, cx_i = int(round(cy)), int(round(cx))
            patch = padded[cy_i:cy_i + PATCH_SIZE, cx_i:cx_i + PATCH_SIZE]
            if patch.shape != (PATCH_SIZE, PATCH_SIZE):
                continue
            cls, conf, probs = self.classify_patch(patch)
            if cls == "background" or conf < self.confidence_threshold:
                continue
            detections.append(Detection(center_rc=(cy, cx), predicted_class=cls, confidence=conf, probs=probs))
        return detections
