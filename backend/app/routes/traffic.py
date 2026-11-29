"""
Dynamic traffic simulation endpoints (congestion multipliers and road closures).
"""

from __future__ import annotations

from typing import Literal
from fastapi import APIRouter, HTTPException, Response

from app.schemas.models import (
    PunePresetRequest,
    PuneSyncRequest,
    PuneTrafficStatusResponse,
    TrafficBlockRequest,
    TrafficUpdateRequest,
    TrafficUpdateResponse,
)
from app.services.pune_service import (
    TomTomConfigError,
    TomTomUpstreamError,
    apply_pune_preset,
    fetch_tomtom_tile,
    sync_tomtom_pune_traffic,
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


@router.post("/preset", response_model=PuneTrafficStatusResponse)
def apply_traffic_preset(req: PunePresetRequest) -> PuneTrafficStatusResponse:
    """Apply a realistic Pune corridor traffic preset (clearly marked as simulation)."""
    try:
        graph, stats = apply_pune_preset(traffic_state, req.preset)
    except NoGraphLoadedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return PuneTrafficStatusResponse(
        success=True,
        source=stats["source"],
        label=stats["label"],
        updated_edges=stats["updated_edges"],
        congested_edges=stats["congested_edges"],
        blocked_edges=stats["blocked_edges"],
        graph=graph,
    )


@router.post("/pune-sync", response_model=PuneTrafficStatusResponse)
def sync_live_pune_traffic(req: PuneSyncRequest) -> PuneTrafficStatusResponse:
    """Fetch real-time Pune Traffic Flow speeds via TomTom API when an API key is configured."""
    try:
        graph, stats = sync_tomtom_pune_traffic(traffic_state, explicit_api_key=req.api_key)
    except NoGraphLoadedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except TomTomConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except TomTomUpstreamError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    return PuneTrafficStatusResponse(
        success=True,
        source=stats["source"],
        label=stats["label"],
        corridors_queried=stats["corridors_queried"],
        avg_current_speed_kmh=stats["avg_current_speed_kmh"],
        avg_free_flow_speed_kmh=stats["avg_free_flow_speed_kmh"],
        congested_edges=stats["congested_edges"],
        blocked_edges=stats["blocked_edges"],
        synced_at=stats["synced_at"],
        graph=graph,
    )


@router.get("/tiles/{tile_kind}/{z}/{x}/{y}.png", include_in_schema=False)
def proxy_tomtom_tile(
    tile_kind: Literal["flow", "night", "carto_dark"],
    z: int,
    x: int,
    y: int,
    api_key: str | None = None,
) -> Response:
    """Proxy TomTom night/traffic or CARTO dark PNG tiles using server-side keys or api.txt."""
    if not (0 <= z <= 22):
        raise HTTPException(status_code=422, detail="Tile zoom level z must be between 0 and 22.")
    try:
        png_bytes = fetch_tomtom_tile(tile_kind, z, x, y, explicit_api_key=api_key)
    except TomTomConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except TomTomUpstreamError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=120"},
    )
