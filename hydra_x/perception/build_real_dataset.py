"""Builds hydra_x/perception/data/real_thermal_patches.npz from real, public,
CC-licensed thermal object-detection datasets on Hugging Face:
Francesco/thermal-dogs-and-people-x6ejw, Francesco/thermal-cheetah-my4dp, and
Francesco/flir-camera-objects (the real FLIR ADAS thermal dataset -- its
"car" class is this project's first real example of the `hot_object` class:
a real localized non-biological heat source in a real thermal image, i.e.
the exact real-world false-positive pattern this whole classifier exists to
screen out, not synthetic Gaussian blobs standing in for it).
See real_data.py's module docstring for exactly what this data does and
doesn't cover.

Usage (two steps, since step 1 needs network access this training script
doesn't assume by default):

  1. Download + extract the two dataset tarballs into a working directory:

     python -c "
     import urllib.request, tarfile
     urls = {
         'dogs_people.tar.gz': 'https://huggingface.co/datasets/Francesco/thermal-dogs-and-people-x6ejw/resolve/main/dataset.tar.gz',
         'cheetah.tar.gz': 'https://huggingface.co/datasets/Francesco/thermal-cheetah-my4dp/resolve/main/dataset.tar.gz',
         'flir.tar.gz': 'https://huggingface.co/datasets/Francesco/flir-camera-objects/resolve/main/dataset.tar.gz',
     }
     for name, url in urls.items():
         req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
         with urllib.request.urlopen(req, timeout=120) as r, open(name, 'wb') as f:
             f.write(r.read())
         # FLIR's filenames contain ':' (timestamps), invalid on Windows --
         # sanitize on extraction rather than assume a POSIX filesystem.
         import re
         out_dir = name.replace('.tar.gz', '') + ('/extracted' if name == 'flir.tar.gz' else '')
         with tarfile.open(name) as tf:
             for m in tf.getmembers():
                 m.name = '/'.join(re.sub(r'[:<>\"|?*]', '_', p) for p in m.name.split('/'))
                 tf.extract(m, out_dir)
     "

  2. Run this script, pointing at that working directory:

     python -I hydra_x/perception/build_real_dataset.py <working_dir> hydra_x/perception/data/real_thermal_patches.npz

(-I isolates Python from any planted modules in the downloaded/extracted
data -- these are untrusted third-party archives.)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

PATCH_SIZE = 16
CLASSES = ["background", "human", "animal", "hot_object"]

DATASETS = [
    {
        "root_suffix": "dogs_people/home/zuppif/Documents/Work/RoboFlow/ODinW-RF100-challenge/rf100/thermal-dogs-and-people-x6ejw",
        "category_map": {"dog": "animal", "person": "human"},
    },
    {
        "root_suffix": "cheetah/home/zuppif/Documents/Work/RoboFlow/ODinW-RF100-challenge/rf100/thermal-cheetah-my4dp",
        "category_map": {"cheetah": "animal", "human": "human"},
    },
    {
        "root_suffix": "flir/extracted/home/zuppif/Documents/Work/RoboFlow/ODinW-RF100-challenge/rf100/flir-camera-objects",
        "category_map": {"car": "hot_object", "dog": "animal", "person": "human"},
        # FLIR has tens of thousands of annotations (mostly "car" and
        # "person") -- capping images per split keeps the combined dataset
        # balanced instead of letting FLIR's volume swamp the other two
        # datasets' contributions to the human/animal classes.
        "max_images_per_split": 350,
    },
]
SPLIT_DIRS = {"train": "train", "validation": "valid", "test": "test"}


def _box_free(cx: float, cy: float, half: float, boxes: list[tuple[float, float, float, float]]) -> bool:
    for (bx, by, bw, bh) in boxes:
        bx0, by0, bx1, by1 = bx, by, bx + bw, by + bh
        if not (cx + half < bx0 or cx - half > bx1 or cy + half < by0 or cy - half > by1):
            return False
    return True


CONTEXT_MARGIN = 0.15  # fraction of bbox size added as padding before resizing, so the classifier
                       # sees a little surrounding context instead of a tight crop with no edges


def _resize_region(arr: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> np.ndarray | None:
    H, W = arr.shape
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(W, x1), min(H, y1)
    if x1 - x0 < 2 or y1 - y0 < 2:
        return None
    region = Image.fromarray(arr[y0:y1, x0:x1].astype(np.uint8))
    return np.asarray(region.resize((PATCH_SIZE, PATCH_SIZE), Image.BILINEAR), dtype=float)


def _process_split(root: Path, category_map: dict, split_dir: str, rng: np.random.Generator,
                    max_images: int | None = None):
    ann_path = root / split_dir / "_annotations.coco.json"
    if not ann_path.exists():
        return [], []
    coco = json.loads(ann_path.read_text())
    cat_names = {c["id"]: c["name"] for c in coco["categories"]}
    images = {im["id"]: im for im in coco["images"]}
    anns_by_image: dict[int, list] = {}
    for ann in coco["annotations"]:
        anns_by_image.setdefault(ann["image_id"], []).append(ann)

    image_items = list(images.items())
    if max_images is not None and len(image_items) > max_images:
        idx = rng.choice(len(image_items), size=max_images, replace=False)
        image_items = [image_items[i] for i in idx]

    X, y = [], []
    for image_id, im_meta in image_items:
        img_path = root / split_dir / im_meta["file_name"]
        if not img_path.exists():
            continue
        try:
            img = Image.open(img_path).convert("L")  # grayscale: pixel intensity stands in for thermal
        except Exception:
            continue
        arr = np.asarray(img, dtype=float)
        H, W = arr.shape
        boxes = []
        for ann in anns_by_image.get(image_id, []):
            cat_name = cat_names.get(ann["category_id"], "")
            label = category_map.get(cat_name)
            bx, by, bw, bh = ann["bbox"]
            boxes.append((bx, by, bw, bh))
            if label is None:
                continue
            # Resize the full (context-padded) bbox region to PATCH_SIZE,
            # rather than a fixed-size crop at the bbox center -- a fixed
            # window truncates large/elongated objects to just their middle,
            # destroying exactly the shape cues (human vs. animal) the
            # classifier needs. This is the standard approach for turning
            # variable-size detections into a fixed-size classifier input.
            mx, my = bw * CONTEXT_MARGIN, bh * CONTEXT_MARGIN
            patch = _resize_region(arr, int(bx - mx), int(by - my), int(bx + bw + mx), int(by + bh + my))
            if patch is None:
                continue
            X.append(patch)
            y.append(CLASSES.index(label))

        # background crops: random regions (random scale too, so the
        # resize-to-PATCH_SIZE step sees similar scale variety to the
        # foreground crops) not overlapping any annotated bbox
        n_bg = max(1, len(boxes))
        tries, added = 0, 0
        while added < n_bg and tries < 25:
            tries += 1
            size = rng.uniform(PATCH_SIZE, max(PATCH_SIZE * 3, min(W, H) * 0.3))
            if W <= size or H <= size:
                size = min(W, H) - 1
            x0 = rng.uniform(0, W - size)
            y0 = rng.uniform(0, H - size)
            cx, cy = x0 + size / 2.0, y0 + size / 2.0
            if not _box_free(cx, cy, size / 2.0, boxes):
                continue
            patch = _resize_region(arr, int(x0), int(y0), int(x0 + size), int(y0 + size))
            if patch is None:
                continue
            X.append(patch)
            y.append(CLASSES.index("background"))
            added += 1
    return X, y


def main():
    working_dir = Path(sys.argv[1])
    out_path = Path(sys.argv[2])
    rng = np.random.default_rng(0)

    all_splits = {"train": ([], []), "validation": ([], []), "test": ([], [])}
    for ds in DATASETS:
        root = working_dir / ds["root_suffix"]
        max_images = ds.get("max_images_per_split")
        for split_key, split_dir in SPLIT_DIRS.items():
            X, y = _process_split(root, ds["category_map"], split_dir, rng, max_images=max_images)
            all_splits[split_key][0].extend(X)
            all_splits[split_key][1].extend(y)
            print(f"{ds['root_suffix'].split('/')[-1]} / {split_key}: {len(X)} patches")

    out = {}
    for split_key, (X, y) in all_splits.items():
        if not X:
            out[f"X_{split_key}"] = np.zeros((0, PATCH_SIZE, PATCH_SIZE))
            out[f"y_{split_key}"] = np.zeros((0,), dtype=int)
            continue
        Xa = np.stack(X)[:, None, :, :]
        ya = np.array(y, dtype=int)
        perm = rng.permutation(len(ya))
        out[f"X_{split_key}"] = Xa[perm]
        out[f"y_{split_key}"] = ya[perm]

    out_path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out_path, **out)
    for split_key in all_splits:
        counts = {c: int((out[f"y_{split_key}"] == i).sum()) for i, c in enumerate(CLASSES)}
        print(split_key, "total:", out[f"X_{split_key}"].shape[0], "class counts:", counts)
    print("saved to", out_path)


if __name__ == "__main__":
    main()
