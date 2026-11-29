"""
Graph generation and retrieval endpoints.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.schemas.models import CityGraph, GraphGenerateRequest
from app.services.graph_service import InvalidGridConfigurationError, generate_city_graph
from app.services.pune_service import load_pune_graph
from app.simulation.traffic_state import traffic_state

router = APIRouter(prefix="/api/graph", tags=["graph"])


@router.post("/generate", response_model=CityGraph)
def generate_graph(req: GraphGenerateRequest) -> CityGraph:
    """Generate a deterministic city road graph and store it in active session state."""
    try:
        graph = generate_city_graph(
            node_count=req.node_count,
            seed=req.seed,
            grid_rows=req.grid_rows,
            grid_cols=req.grid_cols,
            density=req.density,
        )
    except InvalidGridConfigurationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return traffic_state.set_graph(graph)


@router.post("/pune", response_model=CityGraph)
def load_pune_city_graph() -> CityGraph:
    """Load the OpenStreetMap/OSRM-derived Pune City road network into session state."""
    graph = load_pune_graph()
    return traffic_state.set_graph(graph)


@router.get("/current", response_model=CityGraph)
def get_current_graph() -> CityGraph:
    """Return the active in-memory city graph with live traffic mutations."""
    graph = traffic_state.get_graph()
    if graph is None:
        raise HTTPException(
            status_code=404,
            detail="No city graph loaded. Call POST /api/graph/generate first.",
        )
    return graph
