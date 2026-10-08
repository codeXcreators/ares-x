"""Temporal World-State Encoder (TWE) -- spec_doc-2.md section 13.

Per-agent recurrent memory over raw per-agent features, implemented as a
small hand-rolled GRU cell (numpy, no autograd framework -- same convention
as ares/control/mlp.py), trained with full backprop-through-time (BPTT) over
a fixed window (training/behavior_cloning.py's `train_full_hsn`). Section
13.3's own example ("communication dropping 0.90 -> 0.52 should be read as
`communication_degrading = true`, not an isolated scalar") is deliberately
also computed as an explicit linear-trend feature alongside the learned
hidden state: the learned GRU state is what feeds the policy, but the
explicit slope is what gets reported in `decision.factors` for
explainability (principle P5: never rely on opaque internals as the sole
explanation).
"""
from __future__ import annotations

from collections import deque

import numpy as np

GRU_HIDDEN_DIM_DEFAULT = 16
TREND_WINDOW = 8


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-x))


class GRUCell:
    """GRU with forward (inference + cached-for-training) and full BPTT backward."""

    def __init__(self, input_dim: int, hidden_dim: int, rng: np.random.Generator | None = None,
                 weights: dict | None = None):
        self.input_dim, self.hidden_dim = input_dim, hidden_dim
        rng = rng or np.random.default_rng(0)
        scale = np.sqrt(1.0 / hidden_dim)
        if weights is not None:
            self.Wz, self.Uz, self.bz = (np.array(weights[k], float) for k in ("Wz", "Uz", "bz"))
            self.Wr, self.Ur, self.br = (np.array(weights[k], float) for k in ("Wr", "Ur", "br"))
            self.Wh, self.Uh, self.bh = (np.array(weights[k], float) for k in ("Wh", "Uh", "bh"))
        else:
            self.Wz = rng.normal(0, scale, (input_dim, hidden_dim))
            self.Uz = rng.normal(0, scale, (hidden_dim, hidden_dim))
            self.bz = np.zeros(hidden_dim)
            self.Wr = rng.normal(0, scale, (input_dim, hidden_dim))
            self.Ur = rng.normal(0, scale, (hidden_dim, hidden_dim))
            self.br = np.zeros(hidden_dim)
            self.Wh = rng.normal(0, scale, (input_dim, hidden_dim))
            self.Uh = rng.normal(0, scale, (hidden_dim, hidden_dim))
            self.bh = np.zeros(hidden_dim)
        self._zero_grads()

    def _zero_grads(self) -> None:
        self.gWz = np.zeros_like(self.Wz); self.gUz = np.zeros_like(self.Uz); self.gbz = np.zeros_like(self.bz)
        self.gWr = np.zeros_like(self.Wr); self.gUr = np.zeros_like(self.Ur); self.gbr = np.zeros_like(self.br)
        self.gWh = np.zeros_like(self.Wh); self.gUh = np.zeros_like(self.Uh); self.gbh = np.zeros_like(self.bh)

    def step(self, x: np.ndarray, h_prev: np.ndarray) -> np.ndarray:
        z = _sigmoid(x @ self.Wz + h_prev @ self.Uz + self.bz)
        r = _sigmoid(x @ self.Wr + h_prev @ self.Ur + self.br)
        h_tilde = np.tanh(x @ self.Wh + (r * h_prev) @ self.Uh + self.bh)
        return (1 - z) * h_prev + z * h_tilde

    def step_cached(self, x: np.ndarray, h_prev: np.ndarray) -> tuple[np.ndarray, dict]:
        """Forward one step, returning (h, cache) for later BPTT."""
        z = _sigmoid(x @ self.Wz + h_prev @ self.Uz + self.bz)
        r = _sigmoid(x @ self.Wr + h_prev @ self.Ur + self.br)
        rh = r * h_prev
        h_tilde = np.tanh(x @ self.Wh + rh @ self.Uh + self.bh)
        h = (1 - z) * h_prev + z * h_tilde
        cache = {"x": x, "h_prev": h_prev, "z": z, "r": r, "h_tilde": h_tilde, "rh": rh}
        return h, cache

    def forward_sequence(self, x_seq: np.ndarray, h0: np.ndarray | None = None) -> tuple[np.ndarray, list[dict]]:
        """x_seq: [T, batch, input_dim] (or [T, input_dim] for batch=1, auto-expanded).
        Returns (h_final [batch, hidden_dim], caches[T])."""
        if x_seq.ndim == 2:
            x_seq = x_seq[:, None, :]
        T, batch = x_seq.shape[0], x_seq.shape[1]
        h = h0 if h0 is not None else np.zeros((batch, self.hidden_dim))
        caches = []
        for t in range(T):
            h, cache = self.step_cached(x_seq[t], h)
            caches.append(cache)
        return h, caches

    def backward_through_time(self, caches: list[dict], dh_final: np.ndarray) -> None:
        """Accumulates parameter gradients (self.gWz, ...) via BPTT given the
        gradient of the loss w.r.t. the final hidden state. Gradient w.r.t.
        intermediate inputs is not returned (raw features aren't trainable)."""
        dh = dh_final
        for cache in reversed(caches):
            x, h_prev, z, r, h_tilde, rh = (cache[k] for k in ("x", "h_prev", "z", "r", "h_tilde", "rh"))

            dh_tilde = dh * z
            dz = dh * (h_tilde - h_prev)
            dh_prev_total = dh * (1 - z)

            dh_tilde_pre = dh_tilde * (1 - h_tilde ** 2)
            self.gWh += x.T @ dh_tilde_pre
            self.gUh += rh.T @ dh_tilde_pre
            self.gbh += dh_tilde_pre.sum(axis=0)
            d_rh = dh_tilde_pre @ self.Uh.T
            dr = d_rh * h_prev
            dh_prev_total += d_rh * r

            dz_pre = dz * z * (1 - z)
            self.gWz += x.T @ dz_pre
            self.gUz += h_prev.T @ dz_pre
            self.gbz += dz_pre.sum(axis=0)
            dh_prev_total += dz_pre @ self.Uz.T

            dr_pre = dr * r * (1 - r)
            self.gWr += x.T @ dr_pre
            self.gUr += h_prev.T @ dr_pre
            self.gbr += dr_pre.sum(axis=0)
            dh_prev_total += dr_pre @ self.Ur.T

            dh = dh_prev_total

    def params(self) -> list[np.ndarray]:
        return [self.Wz, self.Uz, self.bz, self.Wr, self.Ur, self.br, self.Wh, self.Uh, self.bh]

    def grads(self) -> list[np.ndarray]:
        return [self.gWz, self.gUz, self.gbz, self.gWr, self.gUr, self.gbr, self.gWh, self.gUh, self.gbh]

    def zero_grad(self) -> None:
        self._zero_grads()

    def to_dict(self) -> dict:
        return {
            "Wz": self.Wz.tolist(), "Uz": self.Uz.tolist(), "bz": self.bz.tolist(),
            "Wr": self.Wr.tolist(), "Ur": self.Ur.tolist(), "br": self.br.tolist(),
            "Wh": self.Wh.tolist(), "Uh": self.Uh.tolist(), "bh": self.bh.tolist(),
        }


class TemporalWorldEncoder:
    """Maintains, per agent, a fixed-length sliding window of raw feature
    vectors and recomputes the GRU forward pass over that window from a
    zero initial state on every call to `step`.

    This is deliberately NOT a continuously-accumulating stateful recurrence
    (i.e. NOT "run the GRU once per tick forever, carrying hidden state from
    mission start"): training (training/behavior_cloning.py's
    `train_full_hsn`, via BPTT) only ever sees a fixed `window`-length history
    re-started from h0=0, so inference has to reproduce exactly that, or the
    policy would be fed a hidden-state distribution it never saw in training.
    An earlier version of this class used genuine unbounded recurrence here,
    which silently diverged from the training-time computation and tanked
    held-out accuracy -- see hydra_x/README.md.
    """

    def __init__(self, input_dim: int, hidden_dim: int = GRU_HIDDEN_DIM_DEFAULT,
                 seed: int = 0, weights: dict | None = None, window: int = TREND_WINDOW):
        self.hidden_dim = hidden_dim
        self.window = window
        self.cell = GRUCell(input_dim, hidden_dim, rng=np.random.default_rng(seed), weights=weights)
        self._raw_window: dict[str, deque] = {}
        self._trend_window: dict[str, deque] = {}

    def reset(self, agent_id: str | None = None) -> None:
        if agent_id is None:
            self._raw_window.clear()
            self._trend_window.clear()
        else:
            self._raw_window.pop(agent_id, None)
            self._trend_window.pop(agent_id, None)

    def step(self, agent_id: str, raw_features: np.ndarray,
              trend_scalars: dict[str, float] | None = None) -> tuple[np.ndarray, dict[str, float]]:
        dq = self._raw_window.setdefault(agent_id, deque(maxlen=self.window))
        dq.append(raw_features)
        seq = list(dq)
        if len(seq) < self.window:
            seq = [seq[0]] * (self.window - len(seq)) + seq  # pad by repeating earliest frame
        raw_seq = np.stack(seq)
        h, _ = self.cell.forward_sequence(raw_seq)
        h = h[0]

        trends: dict[str, float] = {}
        if trend_scalars:
            window = self._trend_window.setdefault(agent_id, deque(maxlen=TREND_WINDOW))
            window.append(dict(trend_scalars))
            if len(window) >= 3:
                xs = np.arange(len(window), dtype=float)
                for key in trend_scalars:
                    ys = np.array([w[key] for w in window], dtype=float)
                    slope = np.polyfit(xs, ys, 1)[0]
                    trends[f"{key}_slope"] = float(slope)
                    trends[f"{key}_degrading"] = bool(slope < -0.01) if key != "gas_level" else bool(slope > 0.01)
        return h, trends
