"""
Pydantic v2 models mirroring contracts/*.schema.json (the single source of truth).
All request and response models forbid unexpected extra fields (extra="forbid")
to match `"additionalProperties": false` in the frozen JSON Schemas.
"""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

AlgorithmType = Literal["dijkstra", "astar", "bfs", "floyd_warshall", "dstar_lite"]
DispatchAlgorithmType = Literal["dijkstra", "astar", "dstar_lite"]
DispatchStrategyType = Literal["optimal", "greedy"]


# ─────────────────────── Graph models (graph.schema.json) ────────────────────


class Node(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: int = Field(ge=0, description="0-based node index.")
    x: float = Field(allow_inf_nan=False, description="Normalised x coordinate [0.0, 1.0].")
    y: float = Field(allow_inf_nan=False, description="Normalised y coordinate [0.0, 1.0].")
    label: str = Field(min_length=1, description="Human-readable intersection label.")


class Edge(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: int = Field(ge=0, description="Unique directed edge index.")
    source: int = Field(ge=0, description="Source node id.")
    target: int = Field(ge=0, description="Target node id.")
    distance_km: float = Field(gt=0.0, allow_inf_nan=False, description="Road length in km.")
    speed_kmh: float = Field(gt=0.0, allow_inf_nan=False, description="Base speed limit in km/h.")
    travel_time_min: float = Field(
        gt=0.0,
        allow_inf_nan=False,
        description="Base travel time in minutes = (distance_km / speed_kmh) * 60.",
    )
    bidirectional: bool = Field(description="Whether reverse edge also exists in the graph.")
    congestion_multiplier: float = Field(
        default=1.0,
        ge=1.0,
        allow_inf_nan=False,
        description="Effective weight multiplier (>= 1.0).",
    )
    blocked: bool = Field(default=False, description="True if road segment is closed.")


class CityGraph(BaseModel):
    model_config = ConfigDict(extra="forbid")

    node_count: int = Field(ge=2)
    edge_count: int = Field(ge=1)
    seed: int
    generated_at: str
    nodes: list[Node]
    edges: list[Edge]
    meta: dict[str, Any] = Field(default_factory=dict)


# ─────────────────────── API Request / Response models ───────────────────────


class GraphGenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    node_count: int = Field(ge=2, le=10000)
    seed: int
    grid_rows: int | None = Field(default=None, ge=2)
    grid_cols: int | None = Field(default=None, ge=2)
    density: float = Field(default=0.15, ge=0.0, le=1.0, allow_inf_nan=False)


class TrafficUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edge_id: int = Field(ge=0)
    congestion_multiplier: float = Field(ge=1.0, allow_inf_nan=False)


class TrafficBlockRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    edge_id: int = Field(ge=0)
    blocked: bool


class TrafficUpdateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    success: bool
    edge_id: int
    congestion_multiplier: float | None = None
    blocked: bool | None = None
    error: str | None = None


class RouteComputeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    algorithm: AlgorithmType
    source: int = Field(ge=0)
    destination: int = Field(ge=0)


class RouteComputeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    algorithm: AlgorithmType
    success: bool
    is_baseline: bool = False
    path: list[int] | None = None
    total_cost: float | None = None
    path_distance_km: float | None = None
    execution_time_ms: float
    visited_nodes: int
    expanded_nodes: int
    operation_count: int
    memory_bytes: int | None = None
    error: str | None = None


class BenchmarkRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    algorithms: list[AlgorithmType] = Field(min_length=1)
    graph_sizes: list[int] = Field(min_length=1)
    trials: int = Field(ge=2, le=50)
    seed: int

    @field_validator("graph_sizes")
    @classmethod
    def validate_graph_sizes(cls, sizes: list[int]) -> list[int]:
        for s in sizes:
            if s < 2 or s > 10000:
                raise ValueError(f"Each graph size must be between 2 and 10000 (got {s}).")
        return sizes


class BenchmarkTrialResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    algorithm: str
    node_count: int
    trial: int
    execution_time_ms: float
    visited_nodes: int
    expanded_nodes: int
    operation_count: int
    memory_bytes: int | None = None


class BenchmarkSummaryRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    algorithm: str
    node_count: int
    mean_time_ms: float
    std_time_ms: float
    median_time_ms: float
    mean_visited: float
    mean_ops: float
    mean_memory_bytes: float | None = None


class BenchmarkRunResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: str
    trials: list[BenchmarkTrialResult]
    summary: list[BenchmarkSummaryRow]
    machine_info: dict[str, Any] = Field(default_factory=dict)


class HealthResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["ok", "degraded"]
    engine_available: bool
    graph_loaded: bool
    node_count: int | None = None
    edge_count: int | None = None


class DispatchAssignRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ambulance_nodes: list[int] = Field(min_length=1, max_length=10)
    incident_nodes: list[int] = Field(min_length=1, max_length=10)
    algorithm: DispatchAlgorithmType = "astar"
    strategy: DispatchStrategyType = "optimal"

    @field_validator("ambulance_nodes", "incident_nodes")
    @classmethod
    def validate_non_negative_nodes(cls, nodes: list[int]) -> list[int]:
        for nid in nodes:
            if nid < 0:
                raise ValueError(f"Node id must be >= 0 (got {nid}).")
        return nodes


class DispatchAssignment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ambulance_node: int = Field(ge=0)
    incident_node: int = Field(ge=0)
    reachable: bool
    path: list[int] | None = None
    total_cost: float | None = None
    path_distance_km: float | None = None


class DispatchAssignResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    success: bool
    algorithm: DispatchAlgorithmType
    strategy: DispatchStrategyType
    assignments: list[DispatchAssignment]
    unassigned_incidents: list[int]
    total_response_time_min: float | None = None
    max_response_time_min: float | None = None
    execution_time_ms: float
    error: str | None = None


class PuneSyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    api_key: str | None = None


class PuneSearchCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    area: str
    lat: float
    lon: float
    snapped_node_id: int = Field(ge=0)
    snapped_node_label: str
    snap_distance_km: float = Field(ge=0.0)


class PuneSearchResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    results: list[PuneSearchCandidate]


class PuneSnapRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lat: float = Field(ge=18.30, le=18.75, allow_inf_nan=False)
    lon: float = Field(ge=73.65, le=74.10, allow_inf_nan=False)
    label: str | None = None
    role: Literal["source", "destination"] = "destination"
    destination_id: int | None = Field(default=None, ge=0)


class PuneSnapResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lat: float
    lon: float
    label: str
    nearest_node_id: int = Field(ge=0)
    nearest_node_label: str
    connector_geom: list[list[float]]
    connector_distance_km: float = Field(ge=0.0)
    connector_duration_min: float = Field(ge=0.0)


class PuneNearestHospitalsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lat: float | None = Field(default=None, ge=18.30, le=18.75, allow_inf_nan=False)
    lon: float | None = Field(default=None, ge=73.65, le=74.10, allow_inf_nan=False)
    label: str | None = None
    source_node_id: int | None = Field(default=None, ge=0)
    algorithm: AlgorithmType = "astar"

    @model_validator(mode="after")
    def validate_location_input(self) -> "PuneNearestHospitalsRequest":
        has_coords = self.lat is not None and self.lon is not None
        if (self.lat is None) != (self.lon is None):
            raise ValueError("Both 'lat' and 'lon' must be provided together.")
        if not has_coords and self.source_node_id is None:
            raise ValueError("Provide either ('lat', 'lon') or 'source_node_id'.")
        return self


class PuneHospitalEta(BaseModel):
    model_config = ConfigDict(extra="forbid")

    node_id: int = Field(ge=0)
    label: str
    area: str
    lat: float
    lon: float
    reachable: bool
    eta_min: float | None = None
    core_route_min: float | None = None
    distance_km: float | None = None
    straight_line_km: float
    path: list[int] | None = None
    is_quickest: bool = False


class PuneNearestHospitalsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: PuneSnapResponse
    algorithm: AlgorithmType
    quickest_hospital_id: int | None = None
    hospitals: list[PuneHospitalEta]


class PuneTrafficStatusResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    success: bool
    source: str
    label: str
    updated_edges: int = 0
    corridors_queried: int = 0
    avg_current_speed_kmh: float | None = None
    avg_free_flow_speed_kmh: float | None = None
    congested_edges: int = 0
    blocked_edges: int = 0
    synced_at: str | None = None
    graph: CityGraph | None = None


class CountryCityInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=120)
    lat: float | None = Field(default=None, ge=-85.0, le=85.0, allow_inf_nan=False)
    lon: float | None = Field(default=None, ge=-180.0, le=180.0, allow_inf_nan=False)
    area: str | None = None


class CountryCityCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    area: str
    country: str
    lat: float
    lon: float


class CountrySearchResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    results: list[CountryCityCandidate]


class CountryBuildRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cities: list[CountryCityInput] = Field(min_length=2, max_length=20)
    country_hint: str | None = Field(default=None, max_length=80)
