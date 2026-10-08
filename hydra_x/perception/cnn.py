"""Hand-rolled CNN layers (numpy, forward + backward), same no-torch
convention as ares/control/mlp.py and hydra_x/hsn/twe.py's GRU. Each layer
exposes `forward`, `backward`, `params()`, `grads()` so `Sequential` and the
generic `ares.control.mlp.Adam` optimizer work uniformly across all of them.

Gradients are verified against finite differences in
hydra_x/tests/test_cnn_gradients.py -- same discipline as the GRU/SGN
backward passes in hsn/, since a hand-derived backward pass that merely
"makes loss go down" isn't enough evidence it's actually correct.
"""
from __future__ import annotations

import numpy as np


class Conv2D:
    """x: [N, C_in, H, W] -> out: [N, C_out, H', W']. Implemented via
    shift-and-accumulate over the k*k kernel offsets (vectorized over
    N/C/H'/W'), not an explicit im2col matrix -- simpler to get right at the
    tiny image sizes this project uses (16x16-32x32)."""

    def __init__(self, in_channels: int, out_channels: int, kernel_size: int,
                 stride: int = 1, padding: int = 0, seed: int = 0,
                 weights: tuple[list, list] | None = None):
        self.in_channels, self.out_channels, self.k = in_channels, out_channels, kernel_size
        self.stride, self.padding = stride, padding
        if weights is not None:
            self.W = np.array(weights[0], float)
            self.b = np.array(weights[1], float)
        else:
            rng = np.random.default_rng(seed)
            scale = np.sqrt(2.0 / (in_channels * kernel_size * kernel_size))
            self.W = rng.normal(0, scale, (out_channels, in_channels, kernel_size, kernel_size))
            self.b = np.zeros(out_channels)
        self.gW = np.zeros_like(self.W)
        self.gb = np.zeros_like(self.b)

    def forward(self, x: np.ndarray) -> np.ndarray:
        N, C, H, W = x.shape
        p, s, k = self.padding, self.stride, self.k
        xp = np.pad(x, ((0, 0), (0, 0), (p, p), (p, p))) if p > 0 else x
        outH = (H + 2 * p - k) // s + 1
        outW = (W + 2 * p - k) // s + 1
        out = np.zeros((N, self.out_channels, outH, outW))
        for i in range(k):
            for j in range(k):
                xs = xp[:, :, i:i + s * outH:s, j:j + s * outW:s]  # [N, C, outH, outW]
                out += np.einsum('oc,nchw->nohw', self.W[:, :, i, j], xs)
        out += self.b[None, :, None, None]
        self._xp, self._outH, self._outW = xp, outH, outW
        return out

    def backward(self, dout: np.ndarray) -> np.ndarray:
        s, k, p = self.stride, self.k, self.padding
        outH, outW = self._outH, self._outW
        self.gb = dout.sum(axis=(0, 2, 3))
        self.gW = np.zeros_like(self.W)
        dxp = np.zeros_like(self._xp)
        for i in range(k):
            for j in range(k):
                xs = self._xp[:, :, i:i + s * outH:s, j:j + s * outW:s]
                self.gW[:, :, i, j] = np.einsum('nohw,nchw->oc', dout, xs)
                dxs = np.einsum('oc,nohw->nchw', self.W[:, :, i, j], dout)
                dxp[:, :, i:i + s * outH:s, j:j + s * outW:s] += dxs
        return dxp[:, :, p:dxp.shape[2] - p, p:dxp.shape[3] - p] if p > 0 else dxp

    def params(self) -> list[np.ndarray]:
        return [self.W, self.b]

    def grads(self) -> list[np.ndarray]:
        return [self.gW, self.gb]

    def to_list(self):
        return [self.W.tolist(), self.b.tolist()]


class MaxPool2D:
    def __init__(self, k: int = 2, stride: int = 2):
        self.k, self.stride = k, stride

    def forward(self, x: np.ndarray) -> np.ndarray:
        N, C, H, W = x.shape
        s, k = self.stride, self.k
        outH, outW = (H - k) // s + 1, (W - k) // s + 1
        best = np.full((N, C, outH, outW), -np.inf)
        best_i = np.zeros((N, C, outH, outW), dtype=int)
        best_j = np.zeros((N, C, outH, outW), dtype=int)
        for i in range(k):
            for j in range(k):
                xs = x[:, :, i:i + s * outH:s, j:j + s * outW:s]
                mask = xs > best
                best = np.where(mask, xs, best)
                best_i = np.where(mask, i, best_i)
                best_j = np.where(mask, j, best_j)
        self._x_shape, self._outH, self._outW = x.shape, outH, outW
        self._best_i, self._best_j = best_i, best_j
        return best

    def backward(self, dout: np.ndarray) -> np.ndarray:
        N, C, H, W = self._x_shape
        s, k, outH, outW = self.stride, self.k, self._outH, self._outW
        dx = np.zeros((N, C, H, W))
        for i in range(k):
            for j in range(k):
                mask = (self._best_i == i) & (self._best_j == j)
                sub = np.where(mask, dout, 0.0)
                dx[:, :, i:i + s * outH:s, j:j + s * outW:s] += sub
        return dx

    def params(self): return []
    def grads(self): return []


class ReLU:
    def forward(self, x: np.ndarray) -> np.ndarray:
        self._mask = x > 0
        return x * self._mask

    def backward(self, dout: np.ndarray) -> np.ndarray:
        return dout * self._mask

    def params(self): return []
    def grads(self): return []


class Flatten:
    def forward(self, x: np.ndarray) -> np.ndarray:
        self._shape = x.shape
        return x.reshape(x.shape[0], -1)

    def backward(self, dout: np.ndarray) -> np.ndarray:
        return dout.reshape(self._shape)

    def params(self): return []
    def grads(self): return []


class Dense:
    def __init__(self, in_dim: int, out_dim: int, activation: str | None = None,
                 seed: int = 0, weights: tuple[list, list] | None = None):
        self.activation = activation
        if weights is not None:
            self.W = np.array(weights[0], float)
            self.b = np.array(weights[1], float)
        else:
            rng = np.random.default_rng(seed)
            scale = np.sqrt(1.0 / in_dim)
            self.W = rng.normal(0, scale, (in_dim, out_dim))
            self.b = np.zeros(out_dim)
        self.gW = np.zeros_like(self.W)
        self.gb = np.zeros_like(self.b)

    def forward(self, x: np.ndarray) -> np.ndarray:
        self._x = x
        z = x @ self.W + self.b
        self._z = z
        if self.activation == "tanh":
            self._a = np.tanh(z)
            return self._a
        if self.activation == "relu":
            self._a = np.maximum(0, z)
            return self._a
        return z

    def backward(self, dout: np.ndarray) -> np.ndarray:
        if self.activation == "tanh":
            dz = dout * (1 - self._a ** 2)
        elif self.activation == "relu":
            dz = dout * (self._z > 0)
        else:
            dz = dout
        self.gW = self._x.T @ dz
        self.gb = dz.sum(axis=0)
        return dz @ self.W.T

    def params(self) -> list[np.ndarray]:
        return [self.W, self.b]

    def grads(self) -> list[np.ndarray]:
        return [self.gW, self.gb]

    def to_list(self):
        return [self.W.tolist(), self.b.tolist()]


class Sequential:
    def __init__(self, layers: list):
        self.layers = layers

    def forward(self, x: np.ndarray) -> np.ndarray:
        for layer in self.layers:
            x = layer.forward(x)
        return x

    def backward(self, dout: np.ndarray) -> np.ndarray:
        for layer in reversed(self.layers):
            dout = layer.backward(dout)
        return dout

    def params(self) -> list[np.ndarray]:
        return [p for layer in self.layers for p in layer.params()]

    def grads(self) -> list[np.ndarray]:
        return [g for layer in self.layers for g in layer.grads()]
