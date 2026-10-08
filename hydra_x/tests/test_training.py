import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from hydra_x.hsn.pipeline import HSNPipeline
from hydra_x.training.behavior_cloning import train_cmf_and_policy, train_meta_controller
from hydra_x.training.dataset import generate_dataset, meta_arrays, policy_arrays, task_onehot_batch


def test_behavior_cloning_reduces_loss():
    pipeline = HSNPipeline(seed=0)
    samples = generate_dataset(["scn_tr1", "scn_tr2"], pipeline, ticks_per_scenario=30, difficulty="easy")

    Xm, ym = meta_arrays(samples)
    losses = train_meta_controller(pipeline.meta, Xm, ym, epochs=50, lr=1e-2)
    assert losses[-1] <= losses[0]

    raw_X, H, G, tasks, y = policy_arrays(samples, uav=True)
    T = task_onehot_batch(tasks)
    if raw_X.shape[0] > 0:
        losses_uav = train_cmf_and_policy(pipeline.cmf_uav, pipeline.uav_policy, raw_X, H, G, T, y, epochs=50, lr=1e-2)
        assert losses_uav[-1] <= losses_uav[0] + 1e-6
