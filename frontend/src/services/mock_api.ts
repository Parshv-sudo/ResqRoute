/**
 * mock_api.ts — DEV-ONLY mock implementation of ResQRouteClient.
 * Used strictly for isolated offline UI layout prototyping during Phase 3.
 * NOT imported in src/services/index.ts or the production build path.
 */

import type {
  BenchmarkRunRequest,
  BenchmarkRunResponse,
  CityGraph,
  CountryBuildRequest,
  CountrySearchResponse,
  DispatchAssignRequest,
  DispatchAssignResponse,
  Edge,
  GraphGenerateRequest,
  HealthResponse,
  Node,
  PuneNearestHospitalsRequest,
  PuneNearestHospitalsResponse,
  PuneSearchResponse,
  PuneSnapRequest,
  PuneSnapResponse,
  PuneTrafficStatusResponse,
  ResQRouteClient,
  RouteComputeRequest,
  RouteComputeResponse,
  TrafficBlockRequest,
  TrafficUpdateRequest,
  TrafficUpdateResponse,
} from '../types/contracts';

let mockGraph: CityGraph | null = null;

function buildMockGrid(req: GraphGenerateRequest): CityGraph {
  const cols = req.grid_cols ?? Math.ceil(Math.sqrt(req.node_count));
  const rows = req.grid_rows ?? Math.ceil(req.node_count / cols);
  const nodes: Node[] = [];
  const edges: Edge[] = [];

  for (let i = 0; i < req.node_count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    nodes.push({
      id: i,
      x: cols > 1 ? 0.08 + (c / (cols - 1)) * 0.84 : 0.5,
      y: rows > 1 ? 0.08 + (r / (rows - 1)) * 0.84 : 0.5,
      label: `N-${String(i).padStart(3, '0')}`,
    });
  }

  const addBi = (u: number, v: number, speed: number) => {
    const dist = 0.8;
    const t = (dist / speed) * 60;
    edges.push({
      id: edges.length,
      source: u,
      target: v,
      distance_km: dist,
      speed_kmh: speed,
      travel_time_min: t,
      bidirectional: true,
      congestion_multiplier: 1.0,
      blocked: false,
    });
    edges.push({
      id: edges.length,
      source: v,
      target: u,
      distance_km: dist,
      speed_kmh: speed,
      travel_time_min: t,
      bidirectional: true,
      congestion_multiplier: 1.0,
      blocked: false,
    });
  };

  for (let i = 0; i < req.node_count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (c + 1 < cols && i + 1 < req.node_count) addBi(i, i + 1, 60);
    if (r + 1 < rows && i + cols < req.node_count) addBi(i, i + cols, 50);
  }

  return {
    node_count: nodes.length,
    edge_count: edges.length,
    seed: req.seed,
    generated_at: new Date().toISOString(),
    nodes,
    edges,
    meta: { grid_rows: rows, grid_cols: cols, world_size_km: 10, v_max_kmh: 60 },
  };
}

export const mockApi: ResQRouteClient = {
  health: async (): Promise<HealthResponse> => ({
    status: 'ok',
    engine_available: true,
    graph_loaded: mockGraph !== null,
    node_count: mockGraph?.node_count ?? null,
    edge_count: mockGraph?.edge_count ?? null,
  }),

  generateGraph: async (req: GraphGenerateRequest): Promise<CityGraph> => {
    mockGraph = buildMockGrid(req);
    return structuredClone(mockGraph);
  },

  loadPuneGraph: async (): Promise<CityGraph> => {
    mockGraph = buildMockGrid({ node_count: 35, seed: 2026 });
    return structuredClone(mockGraph);
  },

  getCurrentGraph: async (): Promise<CityGraph> => {
    if (!mockGraph) throw new Error('No mock graph generated.');
    return structuredClone(mockGraph);
  },

  searchPuneLocations: async (): Promise<PuneSearchResponse> => ({ results: [] }),

  snapPuneCoordinate: async (req: PuneSnapRequest): Promise<PuneSnapResponse> => ({
    lat: req.lat,
    lon: req.lon,
    label: req.label ?? 'Mock Point',
    nearest_node_id: 0,
    nearest_node_label: 'Mock Node',
    connector_geom: [[req.lon, req.lat]],
    connector_distance_km: 0,
    connector_duration_min: 0,
  }),

  findNearestPuneHospitals: async (
    req: PuneNearestHospitalsRequest
  ): Promise<PuneNearestHospitalsResponse> => ({
    source: {
      lat: req.lat ?? 18.5204,
      lon: req.lon ?? 73.8567,
      label: req.label ?? 'Mock Location',
      nearest_node_id: req.source_node_id ?? 0,
      nearest_node_label: 'Mock Node',
      connector_geom: [],
      connector_distance_km: 0,
      connector_duration_min: 0,
    },
    algorithm: req.algorithm ?? 'astar',
    quickest_hospital_id: null,
    hospitals: [],
  }),

  searchCountryCities: async (): Promise<CountrySearchResponse> => ({ results: [] }),

  buildCountryGraph: async (req: CountryBuildRequest): Promise<CityGraph> => {
    void req;
    throw new Error('Dev-only mock stub: connect to real backend for country network building.');
  },

  computeRoute: async (req: RouteComputeRequest): Promise<RouteComputeResponse> => {
    if (!mockGraph) throw new Error('No mock graph loaded.');
    return {
      algorithm: req.algorithm,
      success: false,
      is_baseline: req.algorithm === 'bfs',
      path: null,
      total_cost: null,
      path_distance_km: null,
      execution_time_ms: 0,
      visited_nodes: 0,
      expanded_nodes: 0,
      operation_count: 0,
      memory_bytes: null,
      error: 'Dev-only mock stub: connect to real C++ backend for path computation.',
    };
  },

  updateTraffic: async (req: TrafficUpdateRequest): Promise<TrafficUpdateResponse> => {
    if (!mockGraph) throw new Error('No mock graph loaded.');
    const edge = mockGraph.edges.find((e) => e.id === req.edge_id);
    if (!edge) throw new Error(`Edge ${req.edge_id} not found.`);
    edge.congestion_multiplier = req.congestion_multiplier;
    return {
      success: true,
      edge_id: edge.id,
      congestion_multiplier: edge.congestion_multiplier ?? 1.0,
      blocked: edge.blocked ?? false,
      error: null,
    };
  },

  blockRoad: async (req: TrafficBlockRequest): Promise<TrafficUpdateResponse> => {
    if (!mockGraph) throw new Error('No mock graph loaded.');
    const edge = mockGraph.edges.find((e) => e.id === req.edge_id);
    if (!edge) throw new Error(`Edge ${req.edge_id} not found.`);
    edge.blocked = req.blocked;
    return {
      success: true,
      edge_id: edge.id,
      congestion_multiplier: edge.congestion_multiplier ?? 1.0,
      blocked: edge.blocked ?? false,
      error: null,
    };
  },

  syncPuneLiveTraffic: async (): Promise<PuneTrafficStatusResponse> => ({
    success: false,
    source: 'free_flow',
    label: 'Mock sync disabled',
    updated_edges: 0,
    corridors_queried: 0,
    avg_current_speed_kmh: null,
    avg_free_flow_speed_kmh: null,
    congested_edges: 0,
    blocked_edges: 0,
    synced_at: null,
    graph: null,
  }),

  runBenchmark: async (req: BenchmarkRunRequest): Promise<BenchmarkRunResponse> => ({
    request_id: 'mock-dev-only',
    trials: [],
    summary: [],
    machine_info: { note: `Dev-only mock (${req.algorithms.join(', ')})` },
  }),

  assignDispatch: async (req: DispatchAssignRequest): Promise<DispatchAssignResponse> => ({
    success: false,
    algorithm: req.algorithm,
    strategy: req.strategy,
    assignments: [],
    unassigned_incidents: req.incident_nodes,
    total_response_time_min: null,
    max_response_time_min: null,
    execution_time_ms: 0,
    error: 'Dev-only mock stub: connect to real C++ backend for dispatch.',
  }),
};
