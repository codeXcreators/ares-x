"""Procedural synthetic thermal scene generator.

THIS IS SYNTHETIC DATA, NOT REAL THERMAL CAMERA DATA. There is no real
labeled thermal/SAR dataset sourced or available in this environment. This
generator exists so the CNN in perception/cnn.py has *something* principled
to train on, with known ground truth and a documented generative model, in
the same "simulation-first" spirit as the rest of hydra_x/sim/. Treat any
accuracy numbers from this pipeline as "does the architecture work," not
"is this safe to point at a real disaster."

Physical reasoning behind the class profiles (approximate, illustrative,
NOT calibrated against real thermal imagery):
  - human: ~36-38C core, a few pixels across, roughly vertical/elongated
    blob (standing or lying posture), fairly stable/uniform temperature.
  - animal: ~37-39C, smaller and more compact/circular than a human,
    lower total thermal "mass" (smaller warm area).
  - hot_object (the main real-world false-positive source: fires, engines,
    sun-heated metal/rubble): wide temperature range (40-90C), irregular
    hot-edged shape, often hotter and smaller/sharper than a biological
    signature -- this is deliberately made *confusable* with human/animal
    at the edges of its temperature range, since real thermal false
    positives are exactly this kind of ambiguous case (spec FM-01).
  - background: cold ambient clutter (terrain/rubble), no hot blob.
"""
from __future__ import annotations

import numpy as np

CLASSES = ["background", "human", "animal", "hot_object"]
FRAME_SIZE = 24
PATCH_SIZE = 16


def _smooth(field: np.ndarray, passes: int = 2) -> np.ndarray:
    out = field.copy()
    for _ in range(passes):
        out = (out + np.roll(out, 1, 0) + np.roll(out, -1, 0) +
               np.roll(out, 1, 1) + np.roll(out, -1, 1)) / 5.0
    return out


def _draw_blob(frame: np.ndarray, cy: float, cx: float, radius: float, peak_temp: float,
               ambient: float, elongation: float = 1.0) -> None:
    ys, xs = np.mgrid[0:frame.shape[0], 0:frame.shape[1]]
    dy = (ys - cy) / elongation
    dx = (xs - cx)
    r2 = dy ** 2 + dx ** 2
    blob = (peak_temp - ambient) * np.exp(-r2 / (2 * radius ** 2))
    np.maximum(frame, ambient + blob, out=frame)


def generate_scene(rng: np.random.Generator, label: str | None = None) -> tuple[np.ndarray, str, tuple[float, float]]:
    """Returns (frame [FRAME_SIZE, FRAME_SIZE], class_label, blob_center_rc).
    If `label` is given, forces that class; otherwise picks uniformly."""
    label = label or rng.choice(CLASSES)
    ambient = rng.uniform(8.0, 22.0)
    frame = ambient + rng.normal(0, 0.6, (FRAME_SIZE, FRAME_SIZE))
    frame = _smooth(frame, passes=1)

    # occasional background clutter even on non-"background" frames (rubble
    # edges, sun glare) so the classifier can't just threshold on "any heat".
    if rng.random() < 0.4:
        cy, cx = rng.uniform(2, FRAME_SIZE - 2, size=2)
        _draw_blob(frame, cy, cx, radius=rng.uniform(1.5, 3.0),
                   peak_temp=ambient + rng.uniform(3, 10), ambient=ambient)

    cy, cx = rng.uniform(FRAME_SIZE * 0.3, FRAME_SIZE * 0.7, size=2)
    if label == "human":
        _draw_blob(frame, cy, cx, radius=rng.uniform(1.8, 2.6),
                   peak_temp=rng.uniform(35.5, 38.5), ambient=ambient, elongation=rng.uniform(1.3, 1.8))
    elif label == "animal":
        _draw_blob(frame, cy, cx, radius=rng.uniform(1.0, 1.7),
                   peak_temp=rng.uniform(36.5, 39.5), ambient=ambient, elongation=rng.uniform(0.9, 1.2))
    elif label == "hot_object":
        _draw_blob(frame, cy, cx, radius=rng.uniform(0.8, 3.5),
                   peak_temp=rng.uniform(40.0, 90.0), ambient=ambient, elongation=rng.uniform(0.6, 2.2))
    # "background": no foreground blob at (cy, cx) at all.

    frame += rng.normal(0, 0.4, frame.shape)  # sensor noise
    return frame, label, (cy, cx)


def generate_patch_dataset(n_per_class: int, seed: int = 0) -> tuple[np.ndarray, np.ndarray]:
    """Generates labeled PATCH_SIZE x PATCH_SIZE single-channel patches
    (cropped around the scene's blob location) for training the classifier.
    Returns (X [N,1,PATCH_SIZE,PATCH_SIZE], y [N] int class index)."""
    rng = np.random.default_rng(seed)
    X, y = [], []
    half = PATCH_SIZE // 2
    for label in CLASSES:
        for _ in range(n_per_class):
            frame, _, (cy, cx) = generate_scene(rng, label=label)
            cy_i, cx_i = int(round(cy)), int(round(cx))
            padded = np.pad(frame, half, mode="edge")
            patch = padded[cy_i:cy_i + PATCH_SIZE, cx_i:cx_i + PATCH_SIZE]
            X.append(patch[None, :, :])
            y.append(CLASSES.index(label))
    X = np.stack(X)
    y = np.array(y)
    perm = rng.permutation(len(y))
    return X[perm], y[perm]
