import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../services';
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
import { ResQContext } from './useResQ';

const DEFAULT_PUNE_SRC = 26;
const DEFAULT_PUNE_DST = 2;

function pickDefaultPuneEndpoints(graph: CityGraph): { src: number; dst: number } {
  const sassoon = graph.nodes.find((n) => n.label.toLowerCase().includes('sassoon'))?.id;
  const deenanath = graph.nodes.find((n) => n.label.toLowerCase().includes('deenanath'))?.id;
  const src = sassoon ?? (DEFAULT_PUNE_SRC < graph.node_count ? DEFAULT_PUNE_SRC : 0);
  const dst =
    deenanath ?? (DEFAULT_PUNE_DST < graph.node_count ? DEFAULT_PUNE_DST : Math.max(0, graph.node_count - 1));
  return { src, dst };
}

function formatError(err: unknown): string {
  if (err instanceof ApiError) return `API Error (${err.status}): ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}

export const ResQProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [graph, setGraph] = useState<CityGraph | null>(null);
  const [source, setSourceState] = useState<number>(DEFAULT_PUNE_SRC);
  const [destination, setDestinationState] = useState<number>(DEFAULT_PUNE_DST);
  const [algorithm, setAlgorithmState] = useState<Algorithm>('astar');
  const [latestRoute, setLatestRoute] = useState<RouteComputeResponse | null>(null);
  const [comparisonResults, setComparisonResults] = useState<RouteComputeResponse[]>([]);
  const [benchmarkResult, setBenchmarkResult] = useState<BenchmarkRunResponse | null>(null);
  const [dispatchResult, setDispatchResult] = useState<DispatchAssignResponse | null>(null);
  const [lastTrafficSync, setLastTrafficSync] = useState<PuneTrafficStatusResponse | null>(null);
  const [tomtomApiKey, setTomtomApiKey] = useState<string>('');
  const [showTomTomLayer, setShowTomTomLayer] = useState<boolean>(false);

  const [busyGraph, setBusyGraph] = useState(false);
  const [busyRoute, setBusyRoute] = useState(false);
  const [busyTraffic, setBusyTraffic] = useState(false);
  const [busyCompare, setBusyCompare] = useState(false);
  const [busyBenchmark, setBusyBenchmark] = useState(false);
  const [busyDispatch, setBusyDispatch] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const clearError = useCallback(() => setActionError(null), []);

  const computeRouteInternal = useCallback(
    async (alg: Algorithm, src: number, dst: number): Promise<RouteComputeResponse | null> => {
      setBusyRoute(true);
      setActionError(null);
      try {
        const res = await api.computeRoute({ algorithm: alg, source: src, destination: dst });
        setLatestRoute(res);
        return res;
      } catch (err) {
        setActionError(formatError(err));
        return null;
      } finally {
        setBusyRoute(false);
      }
    },
    []
  );

  const loadPuneGraph = useCallback(async () => {
    setBusyGraph(true);
    setActionError(null);
    try {
      let pune = await api.loadPuneGraph();
      const { src, dst } = pickDefaultPuneEndpoints(pune);
      setSourceState(src);
      setDestinationState(dst);
      setComparisonResults([]);
      setDispatchResult(null);
      setLastTrafficSync(null);

      if (pune.meta?.live_tomtom_configured) {
        setShowTomTomLayer(true);
        try {
          const synced = await api.syncPuneLiveTraffic();
          if (synced.graph) pune = synced.graph;
          setLastTrafficSync(synced);
        } catch {
          // Graceful fallback to Free-Flow if TomTom rate-limit/network temporarily unavailable
        }
      }

      setGraph(pune);
      const h = await api.health();
      setHealth(h);
      setHealthError(null);

      await computeRouteInternal(algorithm, src, dst);
    } catch (err) {
      setActionError(formatError(err));
    } finally {
      setBusyGraph(false);
    }
  }, [algorithm, computeRouteInternal]);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setHealth(h);
      setHealthError(null);
      if (h.graph_loaded) {
        const current = await api.getCurrentGraph();
        setGraph(current);
        if (current.meta?.live_tomtom_configured) {
          setShowTomTomLayer(true);
        }
        const isPune = current.meta?.map_mode === 'pune';
        const defaults = isPune
          ? pickDefaultPuneEndpoints(current)
          : { src: 0, dst: Math.max(0, current.node_count - 1) };
        setSourceState((prev) => (prev < current.node_count ? prev : defaults.src));
        setDestinationState((prev) => (prev < current.node_count ? prev : defaults.dst));
        await computeRouteInternal(
          algorithm,
          source < current.node_count ? source : defaults.src,
          destination < current.node_count ? destination : defaults.dst
        );
      } else {
        await loadPuneGraph();
      }
    } catch (err) {
      setHealth(null);
      setHealthError(formatError(err));
    }
  }, [algorithm, computeRouteInternal, destination, loadPuneGraph, source]);

  useEffect(() => {
    void refreshHealth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const generateGraph = useCallback(
    async (req: GraphGenerateRequest) => {
      setBusyGraph(true);
      setActionError(null);
      try {
        const generated = await api.generateGraph(req);
        setGraph(generated);
        const defaultSrc = 0;
        const defaultDst = Math.max(0, generated.node_count - 1);
        setSourceState(defaultSrc);
        setDestinationState(defaultDst);
        setComparisonResults([]);
        setDispatchResult(null);

        const h = await api.health();
        setHealth(h);
        setHealthError(null);

        await computeRouteInternal(algorithm, defaultSrc, defaultDst);
      } catch (err) {
        setActionError(formatError(err));
      } finally {
        setBusyGraph(false);
      }
    },
    [algorithm, computeRouteInternal]
  );

  const setSource = useCallback(
    (nodeId: number) => {
      setSourceState(nodeId);
      if (graph) void computeRouteInternal(algorithm, nodeId, destination);
    },
    [algorithm, computeRouteInternal, destination, graph]
  );

  const setDestination = useCallback(
    (nodeId: number) => {
      setDestinationState(nodeId);
      if (graph) void computeRouteInternal(algorithm, source, nodeId);
    },
    [algorithm, computeRouteInternal, graph, source]
  );

  const setAlgorithm = useCallback(
    (alg: Algorithm) => {
      setAlgorithmState(alg);
      if (graph) void computeRouteInternal(alg, source, destination);
    },
    [computeRouteInternal, destination, graph, source]
  );

  const computeRoute = useCallback(
    (alg?: Algorithm, src?: number, dst?: number) => {
      return computeRouteInternal(alg ?? algorithm, src ?? source, dst ?? destination);
    },
    [algorithm, computeRouteInternal, destination, source]
  );

  const applyRoadCongestion = useCallback(
    async (edgeIds: number[], multiplier: number) => {
      if (!graph || edgeIds.length === 0) return;
      setBusyTraffic(true);
      setActionError(null);
      try {
        await Promise.all(
          edgeIds.map((edge_id) =>
            api.updateTraffic({ edge_id, congestion_multiplier: multiplier })
          )
        );
        const updated = await api.getCurrentGraph();
        setGraph(updated);
        await computeRouteInternal(algorithm, source, destination);
      } catch (err) {
        setActionError(formatError(err));
      } finally {
        setBusyTraffic(false);
      }
    },
    [algorithm, computeRouteInternal, destination, graph, source]
  );

  const applyRoadBlock = useCallback(
    async (edgeIds: number[], blocked: boolean) => {
      if (!graph || edgeIds.length === 0) return;
      setBusyTraffic(true);
      setActionError(null);
      try {
        await Promise.all(edgeIds.map((edge_id) => api.blockRoad({ edge_id, blocked })));
        const updated = await api.getCurrentGraph();
        setGraph(updated);
        await computeRouteInternal(algorithm, source, destination);
      } catch (err) {
        setActionError(formatError(err));
      } finally {
        setBusyTraffic(false);
      }
    },
    [algorithm, computeRouteInternal, destination, graph, source]
  );

  const applyTrafficPreset = useCallback(
    async (preset: PunePreset) => {
      if (!graph) return;
      setBusyTraffic(true);
      setActionError(null);
      try {
        const res = await api.applyTrafficPreset(preset);
        if (res.graph) setGraph(res.graph);
        else setGraph(await api.getCurrentGraph());
        setLastTrafficSync(res);
        await computeRouteInternal(algorithm, source, destination);
      } catch (err) {
        setActionError(formatError(err));
      } finally {
        setBusyTraffic(false);
      }
    },
    [algorithm, computeRouteInternal, destination, graph, source]
  );

  const syncPuneLiveTraffic = useCallback(
    async (apiKeyOverride?: string): Promise<PuneTrafficStatusResponse | null> => {
      if (!graph) return null;
      setBusyTraffic(true);
      setActionError(null);
      try {
        const keyToSend = apiKeyOverride ?? tomtomApiKey;
        const res = await api.syncPuneLiveTraffic(keyToSend);
        if (res.graph) setGraph(res.graph);
        else setGraph(await api.getCurrentGraph());
        setLastTrafficSync(res);
        if (keyToSend.trim()) setShowTomTomLayer(true);
        await computeRouteInternal(algorithm, source, destination);
        return res;
      } catch (err) {
        setActionError(formatError(err));
        return null;
      } finally {
        setBusyTraffic(false);
      }
    },
    [algorithm, computeRouteInternal, destination, graph, source, tomtomApiKey]
  );

  const resetAllTraffic = useCallback(async () => {
    if (!graph) return;
    const congested = graph.edges.filter((e) => (e.congestion_multiplier ?? 1) > 1.0);
    const blocked = graph.edges.filter((e) => Boolean(e.blocked));
    if (congested.length === 0 && blocked.length === 0) return;

    setBusyTraffic(true);
    setActionError(null);
    try {
      await Promise.all([
        ...congested.map((e) => api.updateTraffic({ edge_id: e.id, congestion_multiplier: 1.0 })),
        ...blocked.map((e) => api.blockRoad({ edge_id: e.id, blocked: false })),
      ]);
      const updated = await api.getCurrentGraph();
      setGraph(updated);
      setLastTrafficSync(null);
      await computeRouteInternal(algorithm, source, destination);
    } catch (err) {
      setActionError(formatError(err));
    } finally {
      setBusyTraffic(false);
    }
  }, [algorithm, computeRouteInternal, destination, graph, source]);

  const runComparison = useCallback(
    async (algorithms: Algorithm[], src?: number, dst?: number) => {
      if (!graph || algorithms.length === 0) return;
      const qSrc = src ?? source;
      const qDst = dst ?? destination;
      setBusyCompare(true);
      setActionError(null);
      try {
        const resList = await Promise.all(
          algorithms.map((alg) => api.computeRoute({ algorithm: alg, source: qSrc, destination: qDst }))
        );
        setComparisonResults(resList);
      } catch (err) {
        setActionError(formatError(err));
      } finally {
        setBusyCompare(false);
      }
    },
    [destination, graph, source]
  );

  const runBenchmark = useCallback(async (req: BenchmarkRunRequest) => {
    setBusyBenchmark(true);
    setActionError(null);
    try {
      const res = await api.runBenchmark(req);
      setBenchmarkResult(res);
    } catch (err) {
      setActionError(formatError(err));
    } finally {
      setBusyBenchmark(false);
    }
  }, []);

  const runDispatch = useCallback(async (req: DispatchAssignRequest): Promise<DispatchAssignResponse | null> => {
    setBusyDispatch(true);
    setActionError(null);
    try {
      const res = await api.assignDispatch(req);
      setDispatchResult(res);
      return res;
    } catch (err) {
      setActionError(formatError(err));
      return null;
    } finally {
      setBusyDispatch(false);
    }
  }, []);

  return (
    <ResQContext.Provider
      value={{
        health,
        healthError,
        graph,
        source,
        destination,
        algorithm,
        latestRoute,
        comparisonResults,
        benchmarkResult,
        dispatchResult,
        lastTrafficSync,
        tomtomApiKey,
        showTomTomLayer,
        setTomtomApiKey,
        setShowTomTomLayer,
        busyGraph,
        busyRoute,
        busyTraffic,
        busyCompare,
        busyBenchmark,
        busyDispatch,
        actionError,
        clearError,
        refreshHealth,
        generateGraph,
        loadPuneGraph,
        setSource,
        setDestination,
        setAlgorithm,
        computeRoute,
        applyRoadCongestion,
        applyRoadBlock,
        applyTrafficPreset,
        syncPuneLiveTraffic,
        resetAllTraffic,
        runComparison,
        runBenchmark,
        runDispatch,
      }}
    >
      {children}
    </ResQContext.Provider>
  );
};
