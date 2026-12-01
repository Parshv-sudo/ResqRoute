import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../services';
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
import { ResQContext } from './useResQ';

const DEFAULT_PUNE_SRC = 8;
const DEFAULT_PUNE_DST = 4;

function pickDefaultPuneEndpoints(graph: CityGraph): { src: number; dst: number } {
  const nodeCoords = graph.meta?.node_coords;
  const isHospital = (nid: number) => {
    const info = nodeCoords?.[String(nid)];
    const lbl = (graph.nodes[nid]?.label ?? '').toLowerCase();
    return (
      info?.kind === 'hospital' ||
      lbl.includes('hospital') ||
      lbl.includes('clinic')
    );
  };
  const shivajinagar = graph.nodes.find((n) => n.label.toLowerCase().includes('shivajinagar') && !isHospital(n.id))?.id;
  const firstJunction = graph.nodes.find((n) => !isHospital(n.id))?.id;
  const firstHospital = graph.nodes.find((n) => isHospital(n.id))?.id;

  const src = shivajinagar ?? firstJunction ?? (DEFAULT_PUNE_SRC < graph.node_count ? DEFAULT_PUNE_SRC : 0);
  const dst = firstHospital ?? (DEFAULT_PUNE_DST < graph.node_count ? DEFAULT_PUNE_DST : Math.max(0, graph.node_count - 1));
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
  const [customSource, setCustomSource] = useState<PuneSnapResponse | null>(null);
  const [customDestination, setCustomDestination] = useState<PuneSnapResponse | null>(null);
  const [nearestHospitals, setNearestHospitals] = useState<PuneHospitalEta[]>([]);
  const [quickestHospitalId, setQuickestHospitalId] = useState<number | null>(null);
  const [countryCities, setCountryCities] = useState<CountryCityInput[]>([]);
  const [countryHint, setCountryHint] = useState<string>('India');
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
  const [busyHospitals, setBusyHospitals] = useState(false);
  const [busyTraffic, setBusyTraffic] = useState(false);
  const [busyCompare, setBusyCompare] = useState(false);
  const [busyBenchmark, setBusyBenchmark] = useState(false);
  const [busyDispatch, setBusyDispatch] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const clearError = useCallback(() => setActionError(null), []);

  const graphRef = useRef(graph);
  graphRef.current = graph;
  const countryCitiesRef = useRef(countryCities);
  countryCitiesRef.current = countryCities;
  const countryHintRef = useRef(countryHint);
  countryHintRef.current = countryHint;

  const recoverBackendGraph = useCallback(async (forcePune = false): Promise<boolean> => {
    try {
      if (
        !forcePune &&
        graphRef.current?.meta?.map_mode === 'country' &&
        countryCitiesRef.current.length >= 2
      ) {
        const rebuilt = await api.buildCountryGraph({
          cities: countryCitiesRef.current,
          country_hint: countryHintRef.current.trim() || undefined,
        });
        setGraph(rebuilt);
        return true;
      }
      const pune = await api.loadPuneGraph();
      setGraph(pune);
      return true;
    } catch {
      return false;
    }
  }, []);

  const computeRouteInternal = useCallback(
    async (alg: Algorithm, src: number, dst: number): Promise<RouteComputeResponse | null> => {
      setBusyRoute(true);
      setActionError(null);
      try {
        const res = await api.computeRoute({ algorithm: alg, source: src, destination: dst });
        setLatestRoute(res);
        return res;
      } catch (err) {
        if (err instanceof ApiError && err.status === 400 && err.message.toLowerCase().includes('no city graph')) {
          const recovered = await recoverBackendGraph();
          if (recovered) {
            try {
              const retryRes = await api.computeRoute({ algorithm: alg, source: src, destination: dst });
              setLatestRoute(retryRes);
              return retryRes;
            } catch (retryErr) {
              setActionError(formatError(retryErr));
              return null;
            }
          }
        }
        setActionError(formatError(err));
        return null;
      } finally {
        setBusyRoute(false);
      }
    },
    [recoverBackendGraph]
  );

  const fetchHospitalsInternal = useCallback(
    async (opts: {
      lat?: number;
      lon?: number;
      label?: string;
      sourceNodeId?: number;
      alg?: Algorithm;
    }): Promise<PuneNearestHospitalsResponse | null> => {
      setBusyHospitals(true);
      try {
        const chosenAlg = opts.alg ?? algorithm;
        const effectiveAlg: Algorithm = chosenAlg === 'bfs' ? 'astar' : chosenAlg;
        const reqBody = {
          lat: opts.lat,
          lon: opts.lon,
          label: opts.label,
          source_node_id: opts.lat !== undefined ? undefined : opts.sourceNodeId,
          algorithm: effectiveAlg,
        };
        const res = await api.findNearestPuneHospitals(reqBody);
        setNearestHospitals(res.hospitals);
        setQuickestHospitalId(res.quickest_hospital_id);
        return res;
      } catch (err) {
        if (err instanceof ApiError && err.status === 400 && err.message.toLowerCase().includes('no city graph')) {
          const recovered = await recoverBackendGraph(true);
          if (recovered) {
            try {
              const chosenAlg = opts.alg ?? algorithm;
              const effectiveAlg: Algorithm = chosenAlg === 'bfs' ? 'astar' : chosenAlg;
              const retryRes = await api.findNearestPuneHospitals({
                lat: opts.lat,
                lon: opts.lon,
                label: opts.label,
                source_node_id: opts.lat !== undefined ? undefined : opts.sourceNodeId,
                algorithm: effectiveAlg,
              });
              setNearestHospitals(retryRes.hospitals);
              setQuickestHospitalId(retryRes.quickest_hospital_id);
              return retryRes;
            } catch (retryErr) {
              setActionError(formatError(retryErr));
              return null;
            }
          }
        }
        setActionError(formatError(err));
        return null;
      } finally {
        setBusyHospitals(false);
      }
    },
    [algorithm, recoverBackendGraph]
  );

  const loadPuneGraph = useCallback(async () => {
    setBusyGraph(true);
    setActionError(null);
    try {
      let pune = await api.loadPuneGraph();
      const { src, dst: fallbackDst } = pickDefaultPuneEndpoints(pune);
      setCustomSource(null);
      setCustomDestination(null);
      setSourceState(src);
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

      const scan = await fetchHospitalsInternal({ sourceNodeId: src, alg: algorithm });
      const initialDst = scan?.quickest_hospital_id ?? fallbackDst;
      setDestinationState(initialDst);

      await computeRouteInternal(algorithm, src, initialDst);
    } catch (err) {
      setActionError(formatError(err));
    } finally {
      setBusyGraph(false);
    }
  }, [algorithm, computeRouteInternal, fetchHospitalsInternal]);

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
        const activeSrc = source < current.node_count ? source : defaults.src;
        let activeDst = destination < current.node_count ? destination : defaults.dst;
        setSourceState(activeSrc);

        if (isPune) {
          const scan = await fetchHospitalsInternal({ sourceNodeId: activeSrc, alg: algorithm });
          if (scan?.quickest_hospital_id != null && !customDestination) {
            activeDst =
              destination < current.node_count ? destination : scan.quickest_hospital_id;
          }
        } else {
          setNearestHospitals([]);
          setQuickestHospitalId(null);
        }

        setDestinationState(activeDst);
        await computeRouteInternal(algorithm, activeSrc, activeDst);
      } else {
        await loadPuneGraph();
      }
    } catch (err) {
      setHealth(null);
      setHealthError(formatError(err));
    }
  }, [
    algorithm,
    computeRouteInternal,
    customDestination,
    destination,
    fetchHospitalsInternal,
    loadPuneGraph,
    source,
  ]);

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
        setCustomSource(null);
        setCustomDestination(null);
        setNearestHospitals([]);
        setQuickestHospitalId(null);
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

  const routeToTarget = useCallback(
    async (
      alg: Algorithm,
      dstNodeId: number,
      activeCustomSrc: PuneSnapResponse | null,
      fallbackSrcNodeId: number
    ): Promise<RouteComputeResponse | null> => {
      if (activeCustomSrc && graphRef.current?.meta?.map_mode === 'pune') {
        setBusyRoute(true);
        try {
          const reaimed = await api.snapPuneCoordinate({
            lat: activeCustomSrc.lat,
            lon: activeCustomSrc.lon,
            label: activeCustomSrc.label,
            role: 'source',
            destination_id: dstNodeId,
          });
          setCustomSource(reaimed);
          setSourceState(reaimed.nearest_node_id);
          return await computeRouteInternal(alg, reaimed.nearest_node_id, dstNodeId);
        } catch {
          return await computeRouteInternal(alg, fallbackSrcNodeId, dstNodeId);
        } finally {
          setBusyRoute(false);
        }
      }
      return computeRouteInternal(alg, fallbackSrcNodeId, dstNodeId);
    },
    [computeRouteInternal]
  );

  const setSource = useCallback(
    (nodeId: number) => {
      setCustomSource(null);
      setSourceState(nodeId);
      if (!graph) return;
      void computeRouteInternal(algorithm, nodeId, destination);
      if (graph.meta?.map_mode === 'pune') {
        void fetchHospitalsInternal({ sourceNodeId: nodeId, alg: algorithm });
      }
    },
    [algorithm, computeRouteInternal, destination, fetchHospitalsInternal, graph]
  );

  const setDestination = useCallback(
    (nodeId: number) => {
      setCustomDestination(null);
      setDestinationState(nodeId);
      if (graph) void routeToTarget(algorithm, nodeId, customSource, source);
    },
    [algorithm, customSource, graph, routeToTarget, source]
  );

  const selectHospitalDestination = useCallback(
    async (hospitalNodeId: number): Promise<RouteComputeResponse | null> => {
      setCustomDestination(null);
      setDestinationState(hospitalNodeId);
      if (!graph) return null;
      return routeToTarget(algorithm, hospitalNodeId, customSource, source);
    },
    [algorithm, customSource, graph, routeToTarget, source]
  );

  const selectCustomPuneLocation = useCallback(
    async (
      lat: number,
      lon: number,
      role: 'source' | 'destination',
      label?: string
    ): Promise<PuneSnapResponse | null> => {
      if (!graph) return null;
      setBusyRoute(true);
      setActionError(null);
      try {
        if (role === 'source') {
          const [snapped, _scan] = await Promise.all([
            api.snapPuneCoordinate({
              lat,
              lon,
              label,
              role: 'source',
              destination_id: destination,
            }),
            fetchHospitalsInternal({ lat, lon, label, alg: algorithm }),
          ]);
          void _scan;
          setCustomSource(snapped);
          setSourceState(snapped.nearest_node_id);
          await computeRouteInternal(algorithm, snapped.nearest_node_id, destination);
          return snapped;
        }
        const snapped = await api.snapPuneCoordinate({ lat, lon, label, role });
        setCustomDestination(snapped);
        setDestinationState(snapped.nearest_node_id);
        await routeToTarget(algorithm, snapped.nearest_node_id, customSource, source);
        return snapped;
      } catch (err) {
        setActionError(formatError(err));
        return null;
      } finally {
        setBusyRoute(false);
      }
    },
    [algorithm, computeRouteInternal, customSource, destination, fetchHospitalsInternal, graph, routeToTarget, source]
  );

  const clearCustomLocation = useCallback((role: 'source' | 'destination') => {
    if (role === 'source') {
      setCustomSource(null);
      if (graph?.meta?.map_mode === 'pune') {
        void fetchHospitalsInternal({ sourceNodeId: source, alg: algorithm });
      }
    } else {
      setCustomDestination(null);
    }
  }, [algorithm, fetchHospitalsInternal, graph?.meta?.map_mode, source]);

  const scanNearestHospitals = useCallback(
    async (opts?: {
      lat?: number;
      lon?: number;
      label?: string;
      sourceNodeId?: number;
    }): Promise<PuneNearestHospitalsResponse | null> => {
      if (!graph || graph.meta?.map_mode !== 'pune') return null;
      const scan = await fetchHospitalsInternal({
        lat: opts?.lat ?? (opts?.sourceNodeId === undefined ? customSource?.lat : undefined),
        lon: opts?.lon ?? (opts?.sourceNodeId === undefined ? customSource?.lon : undefined),
        label: opts?.label ?? (opts?.sourceNodeId === undefined ? customSource?.label : undefined),
        sourceNodeId:
          opts?.sourceNodeId ??
          (opts?.lat === undefined && !customSource ? source : undefined),
        alg: algorithm,
      });
      if (scan && opts?.lat !== undefined && opts?.lon !== undefined) {
        setCustomSource(scan.source);
        setSourceState(scan.source.nearest_node_id);
      } else if (scan && opts?.sourceNodeId !== undefined) {
        setCustomSource(null);
        setSourceState(opts.sourceNodeId);
      }
      return scan;
    },
    [algorithm, customSource, fetchHospitalsInternal, graph, source]
  );

  const routeEmergencyQuickestHospital = useCallback(
    async (opts?: {
      lat?: number;
      lon?: number;
      label?: string;
    }): Promise<PuneHospitalEta | null> => {
      if (!graph || graph.meta?.map_mode !== 'pune') return null;
      const weightedAlg: Algorithm = algorithm === 'bfs' ? 'astar' : algorithm;
      if (algorithm === 'bfs') {
        setAlgorithmState('astar');
      }

      const useNewCoords = opts?.lat !== undefined && opts?.lon !== undefined;
      const scan = await fetchHospitalsInternal({
        lat: useNewCoords ? opts?.lat : customSource?.lat,
        lon: useNewCoords ? opts?.lon : customSource?.lon,
        label: useNewCoords ? opts?.label : customSource?.label,
        sourceNodeId: useNewCoords || customSource ? undefined : source,
        alg: weightedAlg,
      });
      if (!scan) return null;

      const activeSrcSnap = useNewCoords ? scan.source : customSource;
      if (useNewCoords) {
        setCustomSource(scan.source);
      }
      setSourceState(scan.source.nearest_node_id);

      const targetId = scan.quickest_hospital_id;
      if (targetId === null) return null;

      setCustomDestination(null);
      setDestinationState(targetId);
      await routeToTarget(weightedAlg, targetId, activeSrcSnap, scan.source.nearest_node_id);
      return scan.hospitals.find((h) => h.node_id === targetId) ?? scan.hospitals[0] ?? null;
    },
    [algorithm, customSource, fetchHospitalsInternal, graph, routeToTarget, source]
  );

  const setAlgorithm = useCallback(
    (alg: Algorithm) => {
      setAlgorithmState(alg);
      if (graph) {
        void computeRouteInternal(alg, source, destination);
        if (graph.meta?.map_mode === 'pune' && alg !== 'bfs') {
          void fetchHospitalsInternal({
            lat: customSource?.lat,
            lon: customSource?.lon,
            label: customSource?.label,
            sourceNodeId: customSource ? undefined : source,
            alg,
          });
        }
      }
    },
    [computeRouteInternal, customSource, destination, fetchHospitalsInternal, graph, source]
  );

  const computeRoute = useCallback(
    (alg?: Algorithm, src?: number, dst?: number) => {
      return computeRouteInternal(alg ?? algorithm, src ?? source, dst ?? destination);
    },
    [algorithm, computeRouteInternal, destination, source]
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
        if (keyToSend.trim() || res.graph?.meta?.live_tomtom_configured) setShowTomTomLayer(true);
        await computeRouteInternal(algorithm, source, destination);
        if (graph.meta?.map_mode === 'pune') {
          await fetchHospitalsInternal({
            lat: customSource?.lat,
            lon: customSource?.lon,
            label: customSource?.label,
            sourceNodeId: customSource ? undefined : source,
            alg: algorithm,
          });
        }
        return res;
      } catch (err) {
        setActionError(formatError(err));
        return null;
      } finally {
        setBusyTraffic(false);
      }
    },
    [
      algorithm,
      computeRouteInternal,
      customSource,
      destination,
      fetchHospitalsInternal,
      graph,
      source,
      tomtomApiKey,
    ]
  );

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

  const runDispatch = useCallback(
    async (req: DispatchAssignRequest): Promise<DispatchAssignResponse | null> => {
      setBusyDispatch(true);
      setActionError(null);
      try {
        const res = await api.assignDispatch(req);
        setDispatchResult(res);
        return res;
      } catch (err) {
        if (err instanceof ApiError && err.status === 400 && err.message.toLowerCase().includes('no city graph')) {
          const recovered = await recoverBackendGraph(true);
          if (recovered) {
            try {
              const retryRes = await api.assignDispatch(req);
              setDispatchResult(retryRes);
              return retryRes;
            } catch (retryErr) {
              setActionError(formatError(retryErr));
              return null;
            }
          }
        }
        setActionError(formatError(err));
        return null;
      } finally {
        setBusyDispatch(false);
      }
    },
    [recoverBackendGraph]
  );

  const buildCountryNetwork = useCallback(
    async (
      cities: CountryCityInput[],
      hint?: string,
      srcIdx?: number,
      dstIdx?: number
    ): Promise<CityGraph | null> => {
      setBusyGraph(true);
      setActionError(null);
      try {
        const effHint = hint !== undefined ? hint : countryHint;
        if (hint !== undefined) setCountryHint(hint);
        setCountryCities(cities);
        const built = await api.buildCountryGraph({
          cities,
          country_hint: effHint.trim() || undefined,
        });
        setGraph(built);
        setCustomSource(null);
        setCustomDestination(null);
        setNearestHospitals([]);
        setQuickestHospitalId(null);
        setLastTrafficSync(null);
        setComparisonResults([]);
        setDispatchResult(null);

        const defaultSrc =
          srcIdx !== undefined && srcIdx >= 0 && srcIdx < built.node_count ? srcIdx : 0;
        const defaultDst =
          dstIdx !== undefined && dstIdx >= 0 && dstIdx < built.node_count
            ? dstIdx
            : Math.max(0, built.node_count - 1);
        setSourceState(defaultSrc);
        setDestinationState(defaultDst);

        const h = await api.health();
        setHealth(h);
        setHealthError(null);

        await computeRouteInternal(algorithm, defaultSrc, defaultDst);
        return built;
      } catch (err) {
        setActionError(formatError(err));
        return null;
      } finally {
        setBusyGraph(false);
      }
    },
    [algorithm, computeRouteInternal, countryHint]
  );

  return (
    <ResQContext.Provider
      value={{
        health,
        healthError,
        graph,
        source,
        destination,
        customSource,
        customDestination,
        nearestHospitals,
        quickestHospitalId,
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
        busyHospitals,
        busyTraffic,
        busyCompare,
        busyBenchmark,
        busyDispatch,
        actionError,
        clearError,
        refreshHealth,
        generateGraph,
        loadPuneGraph,
        countryCities,
        countryHint,
        setCountryHint,
        buildCountryNetwork,
        setSource,
        setDestination,
        selectHospitalDestination,
        selectCustomPuneLocation,
        clearCustomLocation,
        scanNearestHospitals,
        routeEmergencyQuickestHospital,
        setAlgorithm,
        computeRoute,
        syncPuneLiveTraffic,
        runComparison,
        runBenchmark,
        runDispatch,
      }}
    >
      {children}
    </ResQContext.Provider>
  );
};
