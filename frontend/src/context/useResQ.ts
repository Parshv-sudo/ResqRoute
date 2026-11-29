import { createContext, useContext } from 'react';
import type {
  Algorithm,
  BenchmarkRunRequest,
  BenchmarkRunResponse,
  CityGraph,
  DispatchAssignRequest,
  DispatchAssignResponse,
  GraphGenerateRequest,
  HealthResponse,
  PunePreset,
  PuneTrafficStatusResponse,
  RouteComputeResponse,
} from '../types/contracts';

export interface ResQContextValue {
  health: HealthResponse | null;
  healthError: string | null;
  graph: CityGraph | null;
  source: number;
  destination: number;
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
  busyTraffic: boolean;
  busyCompare: boolean;
  busyBenchmark: boolean;
  busyDispatch: boolean;
  actionError: string | null;
  clearError: () => void;
  refreshHealth: () => Promise<void>;
  generateGraph: (req: GraphGenerateRequest) => Promise<void>;
  loadPuneGraph: () => Promise<void>;
  setSource: (nodeId: number) => void;
  setDestination: (nodeId: number) => void;
  setAlgorithm: (alg: Algorithm) => void;
  computeRoute: (alg?: Algorithm, src?: number, dst?: number) => Promise<RouteComputeResponse | null>;
  applyRoadCongestion: (edgeIds: number[], multiplier: number) => Promise<void>;
  applyRoadBlock: (edgeIds: number[], blocked: boolean) => Promise<void>;
  applyTrafficPreset: (preset: PunePreset) => Promise<void>;
  syncPuneLiveTraffic: (apiKeyOverride?: string) => Promise<PuneTrafficStatusResponse | null>;
  resetAllTraffic: () => Promise<void>;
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
