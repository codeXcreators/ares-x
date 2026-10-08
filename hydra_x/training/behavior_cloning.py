"""Stage-A behavior cloning (spec_doc-2.md section 26).

Trains the learned pieces of the HSN pipeline against the rule-based
planner's expert actions/phase labels:
  - MetaController: plain supervised softmax classifier.
  - CrossModalFusion + {UAV,Snake}Policy: trained *jointly* -- the policy's
    loss gradient is backpropagated through the policy MLP and then, for the
    slice of its input that came from CMF, through CMF's MLP too. TWE/SGN
    stay frozen (see pipeline.py's docstring for why).

All networks are the hand-rolled numpy MLP from ares/control/mlp.py, trained
with full-batch Adam -- consistent with the rest of the repo's "no torch,
small nets, numpy + Adam" convention (ares/link_predictor.py, ares/control).
"""
from __future__ import annotations

import numpy as np

from ares.control.mlp import Adam


def _softmax(logits: np.ndarray) -> np.ndarray:
    z = logits - logits.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


def _ce_loss_and_grad(logits: np.ndarray, y: np.ndarray) -> tuple[float, np.ndarray]:
    n = logits.shape[0]
    probs = _softmax(logits)
    loss = -np.log(np.clip(probs[np.arange(n), y], 1e-9, 1.0)).mean()
    grad = probs.copy()
    grad[np.arange(n), y] -= 1.0
    grad /= n
    return float(loss), grad


def train_meta_controller(meta, X: np.ndarray, y: np.ndarray, epochs: int = 200, lr: float = 1e-2) -> list[float]:
    opt = Adam(meta.model.params(), lr=lr)
    losses = []
    for _ in range(epochs):
        logits = meta.model.forward(X)
        loss, grad = _ce_loss_and_grad(logits, y)
        meta.model.backward(grad)
        opt.step(meta.model.grads())
        losses.append(loss)
    return losses


def train_cmf_and_policy(cmf, policy, raw_X: np.ndarray, twe_H: np.ndarray, sgn_G: np.ndarray,
                           task_onehots: np.ndarray, y: np.ndarray, epochs: int = 200, lr: float = 1e-2) -> list[float]:
    if raw_X.shape[0] == 0:
        return []
    cmf_opt = Adam(cmf.model.params(), lr=lr)
    policy_opt = Adam(policy.model.params(), lr=lr)
    embed_dim = cmf.embed_dim
    losses = []
    for _ in range(epochs):
        cmf_emb = cmf.model.forward(raw_X)
        policy_input = np.concatenate([cmf_emb, twe_H, sgn_G, task_onehots], axis=1)
        logits = policy.model.forward(policy_input)
        loss, grad = _ce_loss_and_grad(logits, y)

        grad_input = policy.model.backward(grad)
        policy_opt.step(policy.model.grads())

        grad_cmf_emb = grad_input[:, :embed_dim]
        cmf.model.backward(grad_cmf_emb)
        cmf_opt.step(cmf.model.grads())

        losses.append(loss)
    return losses


def _build_windows(rollouts, uav: bool, window: int):
    """Collects (scenario_idx, agent_id, end_tick) triples for every tick
    where `agent_id` has >= `window` ticks of history *within that scenario*
    (never crossing scenario boundaries, since TWE state must reset per
    scenario) and an expert action in the policy's own action space."""
    from hydra_x.hsn.policies import SNAKE_ACTIONS, UAV_ACTIONS
    actions = UAV_ACTIONS if uav else SNAKE_ACTIONS

    samples = []
    for s_idx, rollout in enumerate(rollouts):
        first_seen: dict[str, int] = {}
        for t, agent_ticks in enumerate(rollout.agent_ticks):
            for agent_id in agent_ticks:
                first_seen.setdefault(agent_id, t)
        for t, agent_ticks in enumerate(rollout.agent_ticks):
            for agent_id, at in agent_ticks.items():
                is_uav_agent = agent_id.startswith("uav_")
                if is_uav_agent != uav or at.action not in actions:
                    continue
                if t - first_seen[agent_id] + 1 < window:
                    continue
                samples.append((s_idx, agent_id, t))
    return samples


def train_full_hsn(pipeline, rollouts, uav: bool, window: int = 8, epochs: int = 5,
                    lr: float = 5e-3, seed: int = 0, log_every: int = 1,
                    ablate: frozenset[str] = frozenset()) -> list[float]:
    """Joint behavior-cloning trainer: real BPTT through TWE (GRU), a real
    backward pass through SGN (graph attention), plus the existing CMF +
    policy backprop -- every learned module in the HSN pipeline is trained
    from a single per-sample loss, not just CMF/policy/meta-controller.

    One Adam optimizer per trained component; all four get updated from the
    same classification loss by splitting the policy's input gradient into
    its CMF/TWE/SGN slices (see pipeline.py for why the input is exactly
    [cmf_emb, twe_h, sgn_emb, task_onehot]).

    `ablate`: subset of {"cmf","twe","sgn"} (spec section 59's required
    ablation studies) -- that component's slice is forced to zero for both
    forward and backward (its own optimizer simply isn't stepped, since a
    zeroed-out branch has nothing useful to learn), so the policy and the
    other two components still train around a consistently-zero input,
    matching what `HSNPipeline(ablate=...)` does at inference time.
    """
    from hydra_x.hsn.policies import SNAKE_ACTIONS, UAV_ACTIONS, task_onehot

    actions = UAV_ACTIONS if uav else SNAKE_ACTIONS
    cmf = pipeline.cmf_uav if uav else pipeline.cmf_snake
    policy = pipeline.uav_policy if uav else pipeline.snake_policy
    cell = pipeline.twe.cell
    sgn = pipeline.sgn
    embed_dim, hidden_dim = cmf.embed_dim, pipeline.twe.hidden_dim

    cmf_opt = Adam(cmf.model.params(), lr=lr)
    policy_opt = Adam(policy.model.params(), lr=lr)
    gru_opt = Adam(cell.params(), lr=lr)
    sgn_opt = Adam(sgn.params(), lr=lr)

    samples = _build_windows(rollouts, uav=uav, window=window)
    if not samples:
        return []
    rng = np.random.default_rng(seed)
    losses = []

    for epoch in range(epochs):
        order = rng.permutation(len(samples))
        epoch_loss = 0.0
        for idx in order:
            s_idx, agent_id, end_t = samples[idx]
            rollout = rollouts[s_idx]

            raw_seq = np.stack([rollout.raw_feats[t][agent_id] for t in range(end_t - window + 1, end_t + 1)])
            at = rollout.agent_ticks[end_t][agent_id]
            y = np.array([actions.index(at.action)])
            T = task_onehot("none" if "task_assignment" in ablate else at.task_type).reshape(1, -1)

            raw_end = rollout.raw_feats[end_t]
            edges_end = rollout.edges[end_t]

            # forward
            cmf_emb = cmf.model.forward(raw_seq[-1].reshape(1, -1))
            h_final, gru_caches = cell.forward_sequence(raw_seq)  # [1, hidden_dim]
            sgn_out, sgn_cache = sgn.forward_cached(raw_end, edges_end)
            sgn_emb = sgn_out[agent_id].reshape(1, -1)

            if "cmf" in ablate:
                cmf_emb = np.zeros_like(cmf_emb)
            if "twe" in ablate:
                h_final = np.zeros_like(h_final)
            if "sgn" in ablate:
                sgn_emb = np.zeros_like(sgn_emb)

            policy_input = np.concatenate([cmf_emb, h_final, sgn_emb, T], axis=1)
            logits = policy.model.forward(policy_input)
            loss, grad = _ce_loss_and_grad(logits, y)
            epoch_loss += loss

            grad_input = policy.model.backward(grad)
            policy_opt.step(policy.model.grads())

            d_cmf = grad_input[:, :embed_dim]
            d_twe = grad_input[:, embed_dim:embed_dim + hidden_dim]
            d_sgn = grad_input[:, embed_dim + hidden_dim:embed_dim + hidden_dim + sgn.out_dim]

            if "cmf" not in ablate:
                cmf.model.backward(d_cmf)
                cmf_opt.step(cmf.model.grads())

            if "twe" not in ablate:
                cell.zero_grad()
                cell.backward_through_time(gru_caches, d_twe)
                gru_opt.step(cell.grads())

            if "sgn" not in ablate:
                sgn.zero_grad()
                sgn.backward({agent_id: d_sgn[0]}, sgn_cache)
                sgn_opt.step(sgn.grads())

        epoch_loss /= len(samples)
        losses.append(epoch_loss)
        if log_every and epoch % log_every == 0:
            pass  # caller (train.py) prints progress; keep this function quiet/testable
    return losses


def evaluate_full_accuracy(pipeline, rollouts, uav: bool, window: int = 8,
                            ablate: frozenset[str] = frozenset()) -> float:
    """Forward-only accuracy of the jointly-trained CMF+TWE+SGN+policy stack
    (no gradient), used for train/val reporting in training/train.py."""
    from hydra_x.hsn.policies import SNAKE_ACTIONS, UAV_ACTIONS, task_onehot

    actions = UAV_ACTIONS if uav else SNAKE_ACTIONS
    cmf = pipeline.cmf_uav if uav else pipeline.cmf_snake
    policy = pipeline.uav_policy if uav else pipeline.snake_policy
    cell = pipeline.twe.cell
    sgn = pipeline.sgn

    samples = _build_windows(rollouts, uav=uav, window=window)
    if not samples:
        return float("nan")
    correct = 0
    for s_idx, agent_id, end_t in samples:
        rollout = rollouts[s_idx]
        raw_seq = np.stack([rollout.raw_feats[t][agent_id] for t in range(end_t - window + 1, end_t + 1)])
        at = rollout.agent_ticks[end_t][agent_id]
        y = actions.index(at.action)
        T = task_onehot("none" if "task_assignment" in ablate else at.task_type).reshape(1, -1)
        raw_end = rollout.raw_feats[end_t]
        edges_end = rollout.edges[end_t]

        cmf_emb = cmf.model.forward(raw_seq[-1].reshape(1, -1))
        h_final, _ = cell.forward_sequence(raw_seq)
        sgn_out, _ = sgn.forward(raw_end, edges_end)
        sgn_emb = sgn_out[agent_id].reshape(1, -1)
        if "cmf" in ablate:
            cmf_emb = np.zeros_like(cmf_emb)
        if "twe" in ablate:
            h_final = np.zeros_like(h_final)
        if "sgn" in ablate:
            sgn_emb = np.zeros_like(sgn_emb)
        logits = policy.model.forward(np.concatenate([cmf_emb, h_final, sgn_emb, T], axis=1))
        if int(np.argmax(logits[0])) == y:
            correct += 1
    return correct / len(samples)


def accuracy(model_forward, X: np.ndarray, y: np.ndarray) -> float:
    if X.shape[0] == 0:
        return float("nan")
    logits = model_forward(X)
    preds = np.argmax(logits, axis=1)
    return float((preds == y).mean())
