/**
 * Strict TypeScript contracts matching contracts/*.schema.json (Single Source of Truth).
 */

export interface Node {
  id: number;
  x: number;
  y: number;
  label: string;
}

export interface Edge {
  id: number;
  source: number;
  target: number;
  distance_km: number;
  speed_kmh: number;
  travel_time_min: number;
  bidirectional: boolean;
  congestion_multiplier?: number; // default 1.0
  blocked?: boolean; // default false
}

export interface PuneNodeCoordMeta {
  lat: number;
  lon: number;
  role: 'hospital' | 'station' | 'chowk' | 'junction' | string;
  kind?: string;
  area?: string;
  label: string;
}

export interface PuneEdgeGeoMeta {
  road_name: string;
  geom: [number, number][];
}

export interface GraphMeta {
  grid_rows?: number;
  grid_cols?: number;
  density?: number;
  world_size_km?: number;
  v_max_kmh?: number;
  map_mode?: 'pune' | 'country' | 'grid' | string;
  vehicle_type?: 'ambulance' | 'car' | string;
  city?: string;
  traffic_source?: 'free_flow' | 'osrm_highway' | 'tomtom_live' | string;
  preset_label?: string;
  traffic_synced_at?: string;
  live_tomtom_configured?: boolean;
  live_carto_configured?: boolean;
  bounds?: {
    lat_min: number;
    lat_max: number;
    lon_min: number;
    lon_max: number;
    center: [number, number];
  };
  node_coords?: Record<string, PuneNodeCoordMeta>;
  edge_meta?: Record<string, PuneEdgeGeoMeta>;
  [key: string]: unknown;
}

export interface CityGraph {
  node_count: number;
  edge_count: number;
  seed: number;
  generated_at: string;
  nodes: Node[];
  edges: Edge[];
  meta?: GraphMeta;
}

export type Algorithm = 'dijkstra' | 'astar' | 'bfs' | 'floyd_warshall' | 'dstar_lite';
export type DispatchAlgorithm = 'dijkstra' | 'astar' | 'dstar_lite';
export type DispatchStrategy = 'optimal' | 'greedy';

export const ALGORITHM_META: Record<
  Algorithm,
  { label: string; shortLabel: string; complexity: string; isBaseline?: boolean }
> = {
  dijkstra: {
    label: "Dijkstra's Algorithm",
    shortLabel: 'Dijkstra',
    complexity: 'O((V + E) log V)',
  },
  astar: {
    label: 'A* Search (Travel-Time Heuristic)',
    shortLabel: 'A*',
    complexity: 'O((V + E) log V)',
  },
  bfs: {
    label: 'BFS (Unweighted Baseline)',
    shortLabel: 'BFS [Baseline]',
    complexity: 'O(V + E)',
    isBaseline: true,
  },
  floyd_warshall: {
    label: 'Floyd-Warshall (All-Pairs DP)',
    shortLabel: 'Floyd-Warshall',
    complexity: 'O(V³)',
  },
  dstar_lite: {
    label: 'D* Lite (Incremental Replanning)',
    shortLabel: 'D* Lite',
    complexity: 'Incremental O((V + E) log V)',
  },
};

export interface GraphGenerateRequest {
  node_count: number;
  seed: number;
  grid_rows?: number;
  grid_cols?: number;
  density?: number;
}

export interface TrafficUpdateRequest {
  edge_id: number;
  congestion_multiplier: number;
}

export interface TrafficBlockRequest {
  edge_id: number;
  blocked: boolean;
}

export interface TrafficUpdateResponse {
  success: boolean;
  edge_id: number;
  congestion_multiplier: number | null;
  blocked: boolean | null;
  error: string | null;
}

export interface RouteComputeRequest {
  algorithm: Algorithm;
  source: number;
  destination: number;
}

export interface RouteComputeResponse {
  algorithm: Algorithm;
  success: boolean;
  is_baseline?: boolean;
  path: number[] | null;
  total_cost: number | null;
  path_distance_km: number | null;
  execution_time_ms: number;
  visited_nodes: number;
  expanded_nodes: number;
  operation_count: number;
  memory_bytes: number | null;
  error: string | null;
}

export interface BenchmarkRunRequest {
  algorithms: Algorithm[];
  graph_sizes: number[];
  trials: number;
  seed: number;
}

export interface BenchmarkTrialResult {
  algorithm: string;
  node_count: number;
  trial: number;
  execution_time_ms: number;
  visited_nodes: number;
  expanded_nodes: number;
  operation_count: number;
  memory_bytes: number | null;
}

export interface BenchmarkSummaryRow {
  algorithm: string;
  node_count: number;
  mean_time_ms: number;
  std_time_ms: number;
  median_time_ms: number;
  mean_visited: number;
  mean_ops: number;
  mean_memory_bytes: number | null;
}

export interface BenchmarkRunResponse {
  request_id: string;
  trials: BenchmarkTrialResult[];
  summary: BenchmarkSummaryRow[];
  machine_info?: Record<string, unknown>;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  engine_available: boolean;
  graph_loaded: boolean;
  node_count: number | null;
  edge_count: number | null;
}

export interface DispatchAssignRequest {
  ambulance_nodes: number[];
  incident_nodes: number[];
  algorithm: DispatchAlgorithm;
  strategy: DispatchStrategy;
}

export interface DispatchAssignment {
  ambulance_node: number;
  incident_node: number;
  reachable: boolean;
  path: number[] | null;
  total_cost: number | null;
  path_distance_km: number | null;
}

export interface DispatchAssignResponse {
  success: boolean;
  algorithm: DispatchAlgorithm;
  strategy: DispatchStrategy;
  assignments: DispatchAssignment[];
  unassigned_incidents: number[];
  total_response_time_min: number | null;
  max_response_time_min: number | null;
  execution_time_ms: number;
  error: string | null;
}

export interface PuneSearchCandidate {
  label: string;
  area: string;
  lat: number;
  lon: number;
  snapped_node_id: number;
  snapped_node_label: string;
  snap_distance_km: number;
}

export interface PuneSearchResponse {
  results: PuneSearchCandidate[];
}

export interface PuneSnapRequest {
  lat: number;
  lon: number;
  label?: string;
  role?: 'source' | 'destination';
  destination_id?: number;
}

export interface PuneSnapResponse {
  lat: number;
  lon: number;
  label: string;
  nearest_node_id: number;
  nearest_node_label: string;
  connector_geom: [number, number][];
  connector_distance_km: number;
  connector_duration_min: number;
}

export interface PuneTrafficStatusResponse {
  success: boolean;
  source: string;
  label: string;
  updated_edges: number;
  corridors_queried: number;
  avg_current_speed_kmh: number | null;
  avg_free_flow_speed_kmh: number | null;
  congested_edges: number;
  blocked_edges: number;
  synced_at: string | null;
  graph: CityGraph | null;
}

export interface PuneNearestHospitalsRequest {
  lat?: number;
  lon?: number;
  label?: string;
  source_node_id?: number;
  algorithm?: Algorithm;
}

export interface PuneHospitalEta {
  node_id: number;
  label: string;
  area: string;
  lat: number;
  lon: number;
  reachable: boolean;
  eta_min: number | null;
  core_route_min: number | null;
  distance_km: number | null;
  straight_line_km: number;
  path: number[] | null;
  is_quickest: boolean;
}

export interface PuneNearestHospitalsResponse {
  source: PuneSnapResponse;
  algorithm: Algorithm;
  quickest_hospital_id: number | null;
  hospitals: PuneHospitalEta[];
}

export interface CountryCityInput {
  name: string;
  lat?: number;
  lon?: number;
  area?: string;
}

export interface CountryCityCandidate {
  name: string;
  area: string;
  country: string;
  lat: number;
  lon: number;
}

export interface CountrySearchResponse {
  results: CountryCityCandidate[];
}

export interface CountryBuildRequest {
  cities: CountryCityInput[];
  country_hint?: string;
}

export interface ResQRouteClient {
  health: () => Promise<HealthResponse>;
  generateGraph: (req: GraphGenerateRequest) => Promise<CityGraph>;
  loadPuneGraph: () => Promise<CityGraph>;
  getCurrentGraph: () => Promise<CityGraph>;
  searchPuneLocations: (query: string) => Promise<PuneSearchResponse>;
  snapPuneCoordinate: (req: PuneSnapRequest) => Promise<PuneSnapResponse>;
  findNearestPuneHospitals: (
    req: PuneNearestHospitalsRequest
  ) => Promise<PuneNearestHospitalsResponse>;
  searchCountryCities: (query: string, countryHint?: string) => Promise<CountrySearchResponse>;
  buildCountryGraph: (req: CountryBuildRequest) => Promise<CityGraph>;
  computeRoute: (req: RouteComputeRequest) => Promise<RouteComputeResponse>;
  updateTraffic: (req: TrafficUpdateRequest) => Promise<TrafficUpdateResponse>;
  blockRoad: (req: TrafficBlockRequest) => Promise<TrafficUpdateResponse>;
  syncPuneLiveTraffic: (apiKey?: string) => Promise<PuneTrafficStatusResponse>;
  runBenchmark: (req: BenchmarkRunRequest) => Promise<BenchmarkRunResponse>;
  assignDispatch: (req: DispatchAssignRequest) => Promise<DispatchAssignResponse>;
}
