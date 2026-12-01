"""
Graph generation and retrieval endpoints.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.schemas.models import (
    CityGraph,
    CountryBuildRequest,
    CountrySearchResponse,
    GraphGenerateRequest,
    PuneNearestHospitalsRequest,
    PuneNearestHospitalsResponse,
    PuneSearchResponse,
    PuneSnapRequest,
    PuneSnapResponse,
)
from app.services.country_service import (
    CountryGeocodeError,
    build_country_car_graph,
    search_country_cities,
)
from app.services.engine_service import (
    EngineExecutionError,
    EngineTimeoutError,
    EngineUnavailableError,
)
from app.services.graph_service import InvalidGridConfigurationError, generate_city_graph
from app.services.pune_service import (
    find_nearest_pune_hospitals,
    load_pune_graph,
    search_pune_locations,
    snap_pune_coordinate,
)
from app.simulation.traffic_state import NoGraphLoadedError, traffic_state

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


@router.get("/pune/search", response_model=PuneSearchResponse)
def search_pune_places(q: str = Query(min_length=2, max_length=120)) -> PuneSearchResponse:
    """Search any address, hospital, or landmark inside Pune and snap to nearest road node."""
    try:
        candidates = search_pune_locations(traffic_state, q)
    except NoGraphLoadedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return PuneSearchResponse(results=candidates)


@router.post("/pune/snap", response_model=PuneSnapResponse)
def snap_pune_point(req: PuneSnapRequest) -> PuneSnapResponse:
    """Snap any clicked or geocoded Pune GPS coordinate onto the C++ routing graph."""
    try:
        result = snap_pune_coordinate(
            traffic_state,
            lat=req.lat,
            lon=req.lon,
            label=req.label,
            role=req.role,
            destination_id=req.destination_id,
        )
    except NoGraphLoadedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return PuneSnapResponse(**result)


@router.post("/pune/nearest-hospitals", response_model=PuneNearestHospitalsResponse)
def nearest_pune_hospitals(req: PuneNearestHospitalsRequest) -> PuneNearestHospitalsResponse:
    """Snap user's Pune location and rank Pune hospitals by live C++17 route ETA."""
    try:
        result = find_nearest_pune_hospitals(
            traffic_state,
            lat=req.lat,
            lon=req.lon,
            label=req.label,
            source_node_id=req.source_node_id,
            algorithm=req.algorithm,
        )
    except (NoGraphLoadedError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except EngineTimeoutError as exc:
        raise HTTPException(status_code=504, detail=str(exc)) from exc
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except EngineExecutionError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return PuneNearestHospitalsResponse(**result)


@router.get("/country/search", response_model=CountrySearchResponse)
def search_cities_in_country(
    q: str = Query(min_length=2, max_length=120),
    country_hint: str | None = Query(default=None, max_length=80),
) -> CountrySearchResponse:
    """Search cities inside a chosen country (or worldwide) for normal car highway routing."""
    results = search_country_cities(q, country_hint=country_hint)
    return CountrySearchResponse(results=results)


@router.post("/country/build", response_model=CityGraph)
def build_country_graph(req: CountryBuildRequest) -> CityGraph:
    """Build a C++-routable inter-city car highway network from user-entered cities."""
    try:
        graph = build_country_car_graph(cities=req.cities, country_hint=req.country_hint)
    except CountryGeocodeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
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
