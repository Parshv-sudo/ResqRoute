"""
Dynamic traffic simulation endpoints (congestion multipliers and road closures).
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.schemas.models import (
    TrafficBlockRequest,
    TrafficUpdateRequest,
    TrafficUpdateResponse,
)
from app.simulation.traffic_state import (
    EdgeNotFoundError,
    NoGraphLoadedError,
    traffic_state,
)

router = APIRouter(prefix="/api/traffic", tags=["traffic"])


@router.post("/update", response_model=TrafficUpdateResponse)
def update_traffic(req: TrafficUpdateRequest) -> TrafficUpdateResponse:
    """Set the congestion multiplier (>= 1.0) on a directed road edge."""
    try:
        edge = traffic_state.update_congestion(req.edge_id, req.congestion_multiplier)
    except NoGraphLoadedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except EdgeNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return TrafficUpdateResponse(
        success=True,
        edge_id=edge.id,
        congestion_multiplier=edge.congestion_multiplier,
        blocked=edge.blocked,
        error=None,
    )


@router.post("/block", response_model=TrafficUpdateResponse)
def block_road(req: TrafficBlockRequest) -> TrafficUpdateResponse:
    """Block (close) or restore a directed road edge."""
    try:
        edge = traffic_state.set_blocked(req.edge_id, req.blocked)
    except NoGraphLoadedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except EdgeNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return TrafficUpdateResponse(
        success=True,
        edge_id=edge.id,
        congestion_multiplier=edge.congestion_multiplier,
        blocked=edge.blocked,
        error=None,
    )
