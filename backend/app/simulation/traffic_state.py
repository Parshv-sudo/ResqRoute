"""
In-memory traffic and graph state manager.
Holds the active CityGraph session and provides thread-safe congestion and
road-closure mutations by edge_id, plus incremental edge-delta tracking for D* Lite.
No database is used.
"""

from __future__ import annotations

import threading
from typing import Any
from app.schemas.models import CityGraph, Edge


class NoGraphLoadedError(RuntimeError):
    """Raised when an operation requires a generated graph but none is loaded."""


class EdgeNotFoundError(KeyError):
    """Raised when a traffic update references an unknown edge_id."""


class TrafficState:
    """Thread-safe container for the current CityGraph and edge index."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._graph: CityGraph | None = None
        self._edges_by_id: dict[int, Edge] = {}
        # Maps edge_id -> (prev_congestion_multiplier, prev_blocked) since last D* Lite solve
        self._pending_dstar_deltas: dict[int, tuple[float, bool]] = {}

    def set_graph(self, graph: CityGraph) -> CityGraph:
        with self._lock:
            self._graph = graph
            self._edges_by_id = {edge.id: edge for edge in graph.edges}
            self._pending_dstar_deltas.clear()
            return self._graph

    def get_graph(self) -> CityGraph | None:
        with self._lock:
            return self._graph

    def get_graph_snapshot(self) -> CityGraph:
        """Return a deep copy of the current graph for stateless engine calls."""
        with self._lock:
            if self._graph is None:
                raise NoGraphLoadedError(
                    "No city graph loaded. Call POST /api/graph/generate first."
                )
            return self._graph.model_copy(deep=True)

    def update_congestion(self, edge_id: int, multiplier: float) -> Edge:
        with self._lock:
            if self._graph is None:
                raise NoGraphLoadedError(
                    "No city graph loaded. Call POST /api/graph/generate first."
                )
            edge = self._edges_by_id.get(edge_id)
            if edge is None:
                raise EdgeNotFoundError(f"Edge id {edge_id} does not exist in current graph.")
            if edge_id not in self._pending_dstar_deltas:
                self._pending_dstar_deltas[edge_id] = (edge.congestion_multiplier, edge.blocked)
            edge.congestion_multiplier = multiplier
            return edge.model_copy()

    def set_blocked(self, edge_id: int, blocked: bool) -> Edge:
        with self._lock:
            if self._graph is None:
                raise NoGraphLoadedError(
                    "No city graph loaded. Call POST /api/graph/generate first."
                )
            edge = self._edges_by_id.get(edge_id)
            if edge is None:
                raise EdgeNotFoundError(f"Edge id {edge_id} does not exist in current graph.")
            if edge_id not in self._pending_dstar_deltas:
                self._pending_dstar_deltas[edge_id] = (edge.congestion_multiplier, edge.blocked)
            edge.blocked = blocked
            return edge.model_copy()

    def consume_dstar_deltas(self) -> list[dict[str, Any]]:
        """Return and clear pending edge deltas for incremental D* Lite replanning."""
        with self._lock:
            deltas = [
                {
                    "edge_id": eid,
                    "prev_congestion_multiplier": prev_mult,
                    "prev_blocked": prev_blk,
                }
                for eid, (prev_mult, prev_blk) in self._pending_dstar_deltas.items()
            ]
            self._pending_dstar_deltas.clear()
            return deltas

    def clear(self) -> None:
        with self._lock:
            self._graph = None
            self._edges_by_id = {}
            self._pending_dstar_deltas.clear()


# Module-level singleton shared by FastAPI routers
traffic_state = TrafficState()
