import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

import numpy as np

from hydra_x.perception.cnn import Conv2D, Dense, Flatten, MaxPool2D, ReLU, Sequential


def _finite_diff_check(net, x, eps=1e-5, tol=1e-6):
    out = net.forward(x)
    rng = np.random.default_rng(0)
    dout = rng.normal(size=out.shape)
    net.backward(dout)
    analytic = [g.copy() for g in net.grads()]

    def loss_fn():
        o = net.forward(x)
        return float((o * dout).sum())

    for p, a in zip(net.params(), analytic):
        it = np.nditer(p, flags=["multi_index"])
        for _ in it:
            idx = it.multi_index
            orig = p[idx]
            p[idx] = orig + eps
            lp = loss_fn()
            p[idx] = orig - eps
            lm = loss_fn()
            p[idx] = orig
            numeric = (lp - lm) / (2 * eps)
            denom = max(abs(numeric), 1e-6)
            assert abs(a[idx] - numeric) / denom < tol, f"grad mismatch at {idx}: analytic={a[idx]} numeric={numeric}"


def test_conv_relu_pool_dense_gradients_match_finite_difference():
    rng = np.random.default_rng(1)
    x = rng.normal(size=(2, 1, 8, 8)) * 0.5
    net = Sequential([
        Conv2D(1, 3, 3, stride=1, padding=1, seed=1),
        ReLU(),
        MaxPool2D(2, 2),
        Flatten(),
        Dense(3 * 4 * 4, 5, activation="tanh", seed=2),
    ])
    _finite_diff_check(net, x, tol=1e-3)


def test_two_conv_block_network_gradients_match_finite_difference():
    rng = np.random.default_rng(2)
    x = rng.normal(size=(1, 1, 16, 16)) * 0.5
    net = Sequential([
        Conv2D(1, 4, 3, stride=1, padding=1, seed=3),
        ReLU(),
        MaxPool2D(2, 2),
        Conv2D(4, 6, 3, stride=1, padding=1, seed=4),
        ReLU(),
        MaxPool2D(2, 2),
        Flatten(),
        Dense(6 * 4 * 4, 8, activation="relu", seed=5),
        Dense(8, 3, seed=6),
    ])
    _finite_diff_check(net, x, tol=1e-3)
