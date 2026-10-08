"""Lightweight disaster-scenario generation (spec_doc-2.md sections 24-25, 29-30).

Scenarios are randomized-geometry layouts (not frame samples) so that
train/validation/test splits can be done at the *scenario* level per spec
section 25 -- never by shuffling individual timesteps from the same layout
across splits.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field


@dataclass
class Survivor:
    survivor_id: str
    position: list[float]
    confined: bool  # True => only reachable through a narrow opening, not by air
    detect_radius: float = 18.0


@dataclass
class GasSource:
    hazard_id: str
    position: list[float]
    radius: float = 12.0
    ramp_rate: float = 0.015  # severity increase per second once a snake is nearby


@dataclass
class Opening:
    opening_id: str
    position: list[float]
    survivor_id: str
    detect_radius: float = 10.0


@dataclass
class Animal:
    """A non-human heat signature (wildlife, livestock). Exists so the
    thermal detector (perception/) has real negative cases to screen out --
    a real disaster-response system that can't tell a dog from a survivor is
    actively dangerous (wasted snake deployments, missed real survivors
    while chasing false alarms)."""
    animal_id: str
    position: list[float]
    detect_radius: float = 18.0


@dataclass
class DisasterScenario:
    scenario_id: str
    seed: int
    bounds: tuple[float, float, float] = (200.0, 200.0, 60.0)
    survivors: list[Survivor] = field(default_factory=list)
    gas_sources: list[GasSource] = field(default_factory=list)
    openings: list[Opening] = field(default_factory=list)
    animals: list[Animal] = field(default_factory=list)
    comm_latency_base_ms: float = 20.0
    comm_dropout_prob: float = 0.0  # probability per tick of a spurious relay dropout
    wind: list[float] = field(default_factory=lambda: [0.0, 0.0, 0.0])
    duration_sec: float = 300.0


def generate_scenario(scenario_id: str, seed: int, *, difficulty: str = "normal") -> DisasterScenario:
    """Procedurally generates a scenario. `difficulty` controls domain
    randomization ranges (spec section 30): more hazard severity / comm
    dropout / confined survivors at higher difficulty.
    """
    rng = random.Random(seed)
    bx, by, bz = 200.0, 200.0, 60.0
    n_survivors = rng.randint(1, 3)
    survivors: list[Survivor] = []
    openings: list[Opening] = []
    for i in range(n_survivors):
        pos = [rng.uniform(10, bx - 10), rng.uniform(10, by - 10), 0.0]
        confined = rng.random() < (0.5 if difficulty == "normal" else 0.75)
        sid = f"survivor_{i:02d}"
        survivors.append(Survivor(survivor_id=sid, position=pos, confined=confined))
        if confined:
            opening_pos = [pos[0] + rng.uniform(-2, 2), pos[1] + rng.uniform(-2, 2), 0.0]
            openings.append(Opening(opening_id=f"opening_{i:02d}", position=opening_pos, survivor_id=sid))

    n_hazards = rng.randint(0, 2) if difficulty == "normal" else rng.randint(1, 3)
    gas_sources = [
        GasSource(
            hazard_id=f"gas_{i:02d}",
            position=[rng.uniform(10, bx - 10), rng.uniform(10, by - 10), 0.0],
            ramp_rate=rng.uniform(0.01, 0.03),
        )
        for i in range(n_hazards)
    ]

    n_animals = rng.randint(0, 2)
    animals = [
        Animal(animal_id=f"animal_{i:02d}", position=[rng.uniform(10, bx - 10), rng.uniform(10, by - 10), 0.0])
        for i in range(n_animals)
    ]

    comm_dropout_prob = {"easy": 0.0, "normal": 0.002, "hard": 0.01}.get(difficulty, 0.002)
    wind = [rng.uniform(-1.0, 1.0), rng.uniform(-1.0, 1.0), 0.0] if difficulty != "easy" else [0.0, 0.0, 0.0]

    return DisasterScenario(
        scenario_id=scenario_id,
        seed=seed,
        bounds=(bx, by, bz),
        survivors=survivors,
        gas_sources=gas_sources,
        openings=openings,
        animals=animals,
        comm_dropout_prob=comm_dropout_prob,
        wind=wind,
    )


def scenario_split(total: int = 100, train_frac: float = 0.70, val_frac: float = 0.15):
    """Returns (train_ids, val_ids, test_ids) scenario-id ranges per spec section 25."""
    n_train = int(total * train_frac)
    n_val = int(total * val_frac)
    train_ids = [f"scn_{i:03d}" for i in range(1, n_train + 1)]
    val_ids = [f"scn_{i:03d}" for i in range(n_train + 1, n_train + n_val + 1)]
    test_ids = [f"scn_{i:03d}" for i in range(n_train + n_val + 1, total + 1)]
    return train_ids, val_ids, test_ids
