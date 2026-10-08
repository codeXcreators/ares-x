"""Versioned configuration loading (spec_doc-2.md section 55).

No safety threshold should be hardcoded in the rule-based planner, HSN
modules, or safety shield -- they all read from `load_thresholds()`.
"""
from __future__ import annotations

from pathlib import Path

import yaml

_CONFIG_DIR = Path(__file__).parent / "configs"

_DEFAULTS = {
    "safety": {
        "snake": {
            "min_battery_return": 0.30,
            "min_communication": 0.60,
            "max_gas": 0.55,
            "max_temperature_c": 55.0,
            "min_joint_health": 0.40,
        },
        "uav": {
            "min_battery_return": 0.20,
            "min_communication": 0.35,
        },
    },
    "mission": {
        "max_time_sec": 600,
        "target_association_radius_m": 3.0,
    },
    "task_assignment": {
        "carrier_role": "carrier",
        "relay_role": "relay",
        "scout_role": "scout",
    },
}


def _deep_merge(base: dict, override: dict) -> dict:
    out = dict(base)
    for k, v in override.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load_thresholds(path: Path | None = None) -> dict:
    path = path or (_CONFIG_DIR / "thresholds.yaml")
    if not path.exists():
        return _DEFAULTS
    with open(path, "r") as f:
        loaded = yaml.safe_load(f) or {}
    return _deep_merge(_DEFAULTS, loaded)
