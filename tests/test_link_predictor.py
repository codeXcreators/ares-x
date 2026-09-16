import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import numpy as np

from ares.link_predictor import LinkQualityPredictor, FEATURE_NAMES


def _toy_dataset(n=200, seed=0):
    """A simple toy relationship (not the real simulator) purely to test
    the model's mechanics - fitting, predicting, saving, loading -
    independent of whether it beats the baseline on real data (it
    currently doesn't; see docs/link_predictor_analysis.md)."""
    rng = np.random.default_rng(seed)
    X = rng.uniform(0, 1, size=(n, len(FEATURE_NAMES)))
    y = np.clip(0.5 + 0.3 * X[:, 0] - 0.2 * X[:, 1], 0, 1)
    return X, y


def test_fit_and_predict_shapes():
    X, y = _toy_dataset()
    model = LinkQualityPredictor()
    model.fit(X, y)
    preds = model.predict(X)
    assert preds.shape == y.shape


def test_predictions_are_bounded_to_valid_pdr_range():
    X, y = _toy_dataset()
    model = LinkQualityPredictor()
    model.fit(X, y)
    # feed wildly out-of-distribution inputs, including negative distances
    weird_X = np.array([[-500.0, 1000.0, 1.0, -50.0, 200.0, 5.0, -5.0]])
    preds = model.predict(weird_X)
    assert 0.0 <= preds[0] <= 1.0


def test_predict_before_fit_raises():
    model = LinkQualityPredictor()
    import pytest
    with pytest.raises(RuntimeError):
        model.predict(np.zeros((1, len(FEATURE_NAMES))))


def test_predict_one_matches_batch_predict():
    X, y = _toy_dataset()
    model = LinkQualityPredictor()
    model.fit(X, y)
    row = X[5]
    single = model.predict_one(*row)
    batch = model.predict(row.reshape(1, -1))[0]
    assert abs(single - batch) < 1e-9


def test_save_load_roundtrip_produces_identical_predictions(tmp_path):
    X, y = _toy_dataset()
    model = LinkQualityPredictor(horizon=7)
    model.fit(X, y)
    preds_before = model.predict(X)

    path = str(tmp_path / "model.json")
    model.save(path)
    loaded = LinkQualityPredictor.load(path)
    preds_after = loaded.predict(X)

    assert loaded.horizon == 7
    assert np.allclose(preds_before, preds_after)


def test_fit_on_learnable_relationship_beats_predicting_the_mean():
    """Sanity check the mechanics actually fit *something* - on an
    easy, genuinely learnable synthetic relationship (unlike the real
    link-quality extrapolation task), the model must at least beat a
    constant-mean predictor. This is a floor, not a claim about the real
    task's difficulty."""
    X, y = _toy_dataset(n=500)
    model = LinkQualityPredictor()
    model.fit(X, y)
    preds = model.predict(X)
    model_mse = float(np.mean((preds - y) ** 2))
    mean_mse = float(np.mean((y.mean() - y) ** 2))
    assert model_mse < mean_mse
