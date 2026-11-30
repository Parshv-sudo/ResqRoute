import type {
  BenchmarkRunRequest,
  BenchmarkRunResponse,
  CityGraph,
  CountryBuildRequest,
  CountrySearchResponse,
  DispatchAssignRequest,
  DispatchAssignResponse,
  GraphGenerateRequest,
  HealthResponse,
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

const BASE_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  let payload: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    payload = await response.json();
  } else {
    const text = await response.text();
    payload = text ? { detail: text } : null;
  }

  if (!response.ok) {
    const detail =
      payload && typeof payload === 'object' && 'detail' in payload
        ? String((payload as { detail: unknown }).detail)
        : `Request failed with HTTP ${response.status}`;
    throw new ApiError(response.status, detail);
  }

  return payload as T;
}

export const api: ResQRouteClient = {
  health: () => requestJson<HealthResponse>('/api/health'),

  generateGraph: (req: GraphGenerateRequest) =>
    requestJson<CityGraph>('/api/graph/generate', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  loadPuneGraph: () =>
    requestJson<CityGraph>('/api/graph/pune', {
      method: 'POST',
    }),

  getCurrentGraph: () => requestJson<CityGraph>('/api/graph/current'),

  searchPuneLocations: (query: string) =>
    requestJson<PuneSearchResponse>(`/api/graph/pune/search?q=${encodeURIComponent(query)}`),

  snapPuneCoordinate: (req: PuneSnapRequest) =>
    requestJson<PuneSnapResponse>('/api/graph/pune/snap', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  findNearestPuneHospitals: (req: PuneNearestHospitalsRequest) =>
    requestJson<PuneNearestHospitalsResponse>('/api/graph/pune/nearest-hospitals', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  searchCountryCities: (query: string, countryHint?: string) => {
    const params = new URLSearchParams({ q: query });
    if (countryHint?.trim()) params.set('country_hint', countryHint.trim());
    return requestJson<CountrySearchResponse>(`/api/graph/country/search?${params.toString()}`);
  },

  buildCountryGraph: (req: CountryBuildRequest) =>
    requestJson<CityGraph>('/api/graph/country/build', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  computeRoute: (req: RouteComputeRequest) =>
    requestJson<RouteComputeResponse>('/api/route/compute', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  updateTraffic: (req: TrafficUpdateRequest) =>
    requestJson<TrafficUpdateResponse>('/api/traffic/update', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  blockRoad: (req: TrafficBlockRequest) =>
    requestJson<TrafficUpdateResponse>('/api/traffic/block', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  syncPuneLiveTraffic: (apiKey?: string) =>
    requestJson<PuneTrafficStatusResponse>('/api/traffic/pune-sync', {
      method: 'POST',
      body: JSON.stringify({ api_key: apiKey?.trim() || null }),
    }),

  runBenchmark: (req: BenchmarkRunRequest) =>
    requestJson<BenchmarkRunResponse>('/api/benchmark/run', {
      method: 'POST',
      body: JSON.stringify(req),
    }),

  assignDispatch: (req: DispatchAssignRequest) =>
    requestJson<DispatchAssignResponse>('/api/dispatch/assign', {
      method: 'POST',
      body: JSON.stringify(req),
    }),
};
