"""
Multi-ambulance fleet dispatch endpoint (Phase 6).
Delegates shortest-path cost matrix and optimal Bitmask-DP / greedy matching
to the compiled C++17 engine.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.schemas.models import DispatchAssignRequest, DispatchAssignResponse
from app.services.engine_service import (
    EngineExecutionError,
    EngineTimeoutError,
    EngineUnavailableError,
    assign_ambulances,
)
from app.simulation.traffic_state import NoGraphLoadedError, traffic_state

router = APIRouter(prefix="/api/dispatch", tags=["dispatch"])


@router.post("/assign", response_model=DispatchAssignResponse)
def assign_dispatch_endpoint(req: DispatchAssignRequest) -> DispatchAssignResponse:
    """Assign available ambulances to emergency incidents on the active city graph."""
    try:
        graph = traffic_state.get_graph_snapshot()
    except NoGraphLoadedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        return assign_ambulances(graph=graph, req=req)
    except EngineTimeoutError as exc:
        raise HTTPException(status_code=504, detail=str(exc)) from exc
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except EngineExecutionError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
