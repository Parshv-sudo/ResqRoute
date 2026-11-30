import { createContext, useContext } from 'react';
import type {
  Algorithm,
  BenchmarkRunRequest,
  BenchmarkRunResponse,
  CityGraph,
  CountryCityInput,
  DispatchAssignRequest,
  DispatchAssignResponse,
  GraphGenerateRequest,
  HealthResponse,
  PuneHospitalEta,
  PuneNearestHospitalsResponse,
  PuneSnapResponse,
  PuneTrafficStatusResponse,
  RouteComputeResponse,
} from '../types/contracts';

export interface ResQContextValue {
  health: HealthResponse | null;
  healthError: string | null;
  graph: CityGraph | null;
  source: number;
  destination: number;
  customSource: PuneSnapResponse | null;
  customDestination: PuneSnapResponse | null;
  nearestHospitals: PuneHospitalEta[];
  quickestHospitalId: number | null;
  algorithm: Algorithm;
  latestRoute: RouteComputeResponse | null;
  comparisonResults: RouteComputeResponse[];
  benchmarkResult: BenchmarkRunResponse | null;
  dispatchResult: DispatchAssignResponse | null;
  lastTrafficSync: PuneTrafficStatusResponse | null;
  tomtomApiKey: string;
  showTomTomLayer: boolean;
  setTomtomApiKey: (key: string) => void;
  setShowTomTomLayer: (show: boolean) => void;
  busyGraph: boolean;
  busyRoute: boolean;
  busyHospitals: boolean;
  busyTraffic: boolean;
  busyCompare: boolean;
  busyBenchmark: boolean;
  busyDispatch: boolean;
  actionError: string | null;
  clearError: () => void;
  refreshHealth: () => Promise<void>;
  generateGraph: (req: GraphGenerateRequest) => Promise<void>;
  loadPuneGraph: () => Promise<void>;
  countryCities: CountryCityInput[];
  countryHint: string;
  setCountryHint: (hint: string) => void;
  buildCountryNetwork: (
    cities: CountryCityInput[],
    hint?: string,
    srcIdx?: number,
    dstIdx?: number
  ) => Promise<CityGraph | null>;
  setSource: (nodeId: number) => void;
  setDestination: (nodeId: number) => void;
  selectHospitalDestination: (hospitalNodeId: number) => Promise<RouteComputeResponse | null>;
  selectCustomPuneLocation: (
    lat: number,
    lon: number,
    role: 'source' | 'destination',
    label?: string
  ) => Promise<PuneSnapResponse | null>;
  clearCustomLocation: (role: 'source' | 'destination') => void;
  scanNearestHospitals: (opts?: {
    lat?: number;
    lon?: number;
    label?: string;
    sourceNodeId?: number;
  }) => Promise<PuneNearestHospitalsResponse | null>;
  routeEmergencyQuickestHospital: (opts?: {
    lat?: number;
    lon?: number;
    label?: string;
  }) => Promise<PuneHospitalEta | null>;
  setAlgorithm: (alg: Algorithm) => void;
  computeRoute: (alg?: Algorithm, src?: number, dst?: number) => Promise<RouteComputeResponse | null>;
  syncPuneLiveTraffic: (apiKeyOverride?: string) => Promise<PuneTrafficStatusResponse | null>;
  runComparison: (algorithms: Algorithm[], src?: number, dst?: number) => Promise<void>;
  runBenchmark: (req: BenchmarkRunRequest) => Promise<void>;
  runDispatch: (req: DispatchAssignRequest) => Promise<DispatchAssignResponse | null>;
}

export const ResQContext = createContext<ResQContextValue | null>(null);

export function useResQ(): ResQContextValue {
  const ctx = useContext(ResQContext);
  if (!ctx) throw new Error('useResQ must be used inside ResQProvider');
  return ctx;
}
