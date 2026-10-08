"""Swarm Graph Network (SGN) -- spec_doc-2.md section 14.

Single-layer graph-attention pass (hand-rolled numpy, GAT-style) over the
communication graph built from WorldState.communication edges, trained with
a full hand-derived backward pass (see `backward`) rather than treated as a
fixed random projection -- training/behavior_cloning.py's `train_full_hsn`
drives it jointly with CMF/TWE/the policies. Per section 14.5, the SGN's
attention values are deliberately NOT returned as the sole explanation:
`relay_score` is also computed from the raw, measurable edge features
(link_quality, distance) so decision explanations can cite both.

The graph per tick is tiny (3 UAVs + 1 snake), so the backward pass below
loops over nodes/edges directly rather than vectorizing -- clarity over
micro-performance given the scale.
"""
from __future__ import annotations

import numpy as np

GROUND_NODE = "ground"
LEAKY_SLOPE = 0.2


def _leaky_relu(x: float, slope: float = LEAKY_SLOPE) -> float:
    return x if x > 0 else slope * x


def _leaky_relu_grad(x: float, slope: float = LEAKY_SLOPE) -> float:
    return 1.0 if x > 0 else slope


class SwarmGraphNetwork:
    def __init__(self, node_dim: int, edge_dim: int = 3, out_dim: int | None = None,
                 seed: int = 0, weights: dict | None = None):
        self.node_dim = node_dim
        self.edge_dim = edge_dim
        self.out_dim = out_dim or node_dim
        rng = np.random.default_rng(seed)
        scale = np.sqrt(1.0 / node_dim)
        if weights is not None:
            self.W = np.array(weights["W"], float)
            self.a = np.array(weights["a"], float)
            self.edge_proj = np.array(weights["edge_proj"], float)
        else:
            self.W = rng.normal(0, scale, (node_dim, self.out_dim))
            self.a = rng.normal(0, scale, (2 * self.out_dim,))
            self.edge_proj = rng.normal(0, scale, (edge_dim,))
        self.zero_grad()

    def zero_grad(self) -> None:
        self.gW = np.zeros_like(self.W)
        self.ga = np.zeros_like(self.a)
        self.gedge_proj = np.zeros_like(self.edge_proj)

    def params(self) -> list[np.ndarray]:
        return [self.W, self.a, self.edge_proj]

    def grads(self) -> list[np.ndarray]:
        return [self.gW, self.ga, self.gedge_proj]

    def _neighbors(self, ids: list[str], edges: list[tuple[str, str, np.ndarray]]) -> dict[str, list[tuple[str, np.ndarray]]]:
        neighbors: dict[str, list[tuple[str, np.ndarray]]] = {i: [] for i in ids}
        idset = set(ids)
        for src, dst, ef in edges:
            if src in idset and dst in idset:
                neighbors[src].append((dst, ef))
                neighbors[dst].append((src, ef))
        return neighbors

    def forward(self, node_feats: dict[str, np.ndarray],
                edges: list[tuple[str, str, np.ndarray]]) -> tuple[dict[str, np.ndarray], dict[tuple[str, str], float]]:
        out, _, attn = self._forward_impl(node_feats, edges, cache=False)
        return out, attn

    def forward_cached(self, node_feats: dict[str, np.ndarray], edges: list[tuple[str, str, np.ndarray]]):
        """Returns (node_embeddings, cache) where cache is consumable by `backward`."""
        out, cache, _ = self._forward_impl(node_feats, edges, cache=True)
        return out, cache

    def _forward_impl(self, node_feats: dict[str, np.ndarray], edges: list[tuple[str, str, np.ndarray]], cache: bool):
        ids = list(node_feats.keys())
        Wh = {i: node_feats[i] @ self.W for i in ids}
        neighbors = self._neighbors(ids, edges)

        out: dict[str, np.ndarray] = {}
        attn: dict[tuple[str, str], float] = {}
        per_node_cache: dict[str, dict] = {}

        for i in ids:
            nbrs = neighbors[i]
            if not nbrs:
                pre = Wh[i]
                out[i] = np.tanh(pre)
                if cache:
                    per_node_cache[i] = {"Wh_i": Wh[i], "pre": pre, "out": out[i], "nbrs": [], "edges": [], "alphas": []}
                continue

            raws = []
            for j, ef in nbrs:
                concat = np.concatenate([Wh[i], Wh[j]])
                raw = float(concat @ self.a + ef @ self.edge_proj)
                raws.append(raw)
            es = np.array([_leaky_relu(r) for r in raws])
            alphas = np.exp(es - es.max())
            alphas = alphas / (alphas.sum() + 1e-9)

            agg = np.zeros(self.out_dim)
            for (j, _), alpha in zip(nbrs, alphas):
                agg += alpha * Wh[j]
                attn[(i, j)] = float(alpha)
            pre = Wh[i] + agg
            out[i] = np.tanh(pre)

            if cache:
                per_node_cache[i] = {
                    "Wh_i": Wh[i], "pre": pre, "out": out[i],
                    "nbrs": nbrs, "raws": raws, "alphas": alphas,
                }

        full_cache = {"ids": ids, "node_feats": node_feats, "Wh": Wh, "per_node": per_node_cache} if cache else None
        return out, full_cache, attn

    def backward(self, d_out: dict[str, np.ndarray], cache: dict) -> None:
        """Accumulates gradients into self.gW/ga/gedge_proj. `d_out` only needs
        entries for the node(s) whose output actually feeds a loss this step;
        missing entries are treated as zero gradient."""
        ids, Wh, per_node, node_feats = cache["ids"], cache["Wh"], cache["per_node"], cache["node_feats"]
        dWh_total: dict[str, np.ndarray] = {i: np.zeros(self.out_dim) for i in ids}

        for i in ids:
            d_o = d_out.get(i)
            if d_o is None:
                continue
            c = per_node[i]
            dpre = d_o * (1 - c["out"] ** 2)
            dWh_total[i] += dpre  # skip connection Wh_i
            nbrs = c["nbrs"]
            if not nbrs:
                continue
            alphas = c["alphas"]
            raws = c["raws"]
            dagg = dpre

            dalphas = np.array([float(dagg @ Wh[j]) for (j, _) in nbrs])
            for (j, _), alpha in zip(nbrs, alphas):
                dWh_total[j] += alpha * dagg

            # softmax backward
            dot = float(np.dot(alphas, dalphas))
            d_e = alphas * (dalphas - dot)

            for (j, ef), raw, de in zip(nbrs, raws, d_e):
                d_raw = de * _leaky_relu_grad(raw)
                concat = np.concatenate([Wh[i], Wh[j]])
                self.ga += concat * d_raw
                self.gedge_proj += ef * d_raw
                d_concat = d_raw * self.a
                dWh_total[i] += d_concat[: self.out_dim]
                dWh_total[j] += d_concat[self.out_dim:]

        for node in ids:
            h = node_feats[node].reshape(1, -1)
            self.gW += h.T @ dWh_total[node].reshape(1, -1)

    @staticmethod
    def build_edges(world, agent_ids: list[str]) -> list[tuple[str, str, np.ndarray]]:
        edges = []
        for edge in world.communication.values():
            if edge.a in agent_ids or edge.b in agent_ids:
                ef = np.array([edge.link_quality, 1.0 - edge.packet_loss, min(1.0, edge.latency_ms / 200.0)])
                edges.append((edge.a, edge.b, ef))
        return edges

    @staticmethod
    def relay_scores(world, uav_ids: list[str]) -> dict[str, float]:
        """Explicit (non-learned) relay suitability, combined with graph
        attention centrality by the caller for the final explanation."""
        scores = {}
        for edge in world.communication.values():
            for node in (edge.a, edge.b):
                if node in uav_ids:
                    scores[node] = max(scores.get(node, 0.0), edge.link_quality * (1.0 - edge.packet_loss))
        return scores

    def to_dict(self) -> dict:
        return {"W": self.W.tolist(), "a": self.a.tolist(), "edge_proj": self.edge_proj.tolist()}
