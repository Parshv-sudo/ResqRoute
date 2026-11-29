"""
Route computation endpoint.
Delegates all shortest-path execution to the compiled C++17 binary.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.schemas.models import RouteComputeRequest, RouteComputeResponse
from app.services.engine_service import (
    EngineExecutionError,
    EngineTimeoutError,
    EngineUnavailableError,
    compute_route,
)
from app.simulation.traffic_state import NoGraphLoadedError, traffic_state

router = APIRouter(prefix="/api/route", tags=["route"])


@router.post("/compute", response_model=RouteComputeResponse)
def compute_route_endpoint(req: RouteComputeRequest) -> RouteComputeResponse:
    """Compute a route on the active city graph using the C++ algorithm engine."""
    try:
        graph = traffic_state.get_graph_snapshot()
    except NoGraphLoadedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    deltas = traffic_state.consume_dstar_deltas() if req.algorithm == "dstar_lite" else None

    try:
        return compute_route(
            graph=graph,
            algorithm=req.algorithm,
            source=req.source,
            destination=req.destination,
            dstar_replan_deltas=deltas,
        )
    except EngineTimeoutError as exc:
        raise HTTPException(status_code=504, detail=str(exc)) from exc
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except EngineExecutionError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
