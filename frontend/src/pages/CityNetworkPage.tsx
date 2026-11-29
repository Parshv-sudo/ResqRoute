import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CityGraphSVG, type MapPickMode } from '../components/CityGraphSVG';
import { useResQ } from '../context/useResQ';
import { ALGORITHM_META, type Algorithm, type Edge } from '../types/contracts';

const ALGORITHMS: Algorithm[] = ['dijkstra', 'astar', 'dstar_lite', 'bfs', 'floyd_warshall'];

export const CityNetworkPage: React.FC = () => {
  const {
    graph,
    source,
    destination,
    algorithm,
    latestRoute,
    busyRoute,
    busyTraffic,
    setSource,
    setDestination,
    setAlgorithm,
    computeRoute,
    applyRoadCongestion,
    applyRoadBlock,
    resetAllTraffic,
    generateGraph,
    busyGraph,
  } = useResQ();

  const [pickMode, setPickMode] = useState<MapPickMode>('destination');
  const [selectedEdgeId, setSelectedEdgeId] = useState<number | null>(null);
  const [applyBothDirections, setApplyBothDirections] = useState<boolean>(true);
  const [sliderMult, setSliderMult] = useState<number>(1.0);

  const selectedEdge: Edge | null = useMemo(() => {
    if (!graph || selectedEdgeId === null) return null;
    return graph.edges.find((e) => e.id === selectedEdgeId) ?? null;
  }, [graph, selectedEdgeId]);

  const reverseEdge: Edge | null = useMemo(() => {
    if (!graph || !selectedEdge) return null;
    return (
      graph.edges.find(
        (e) => e.source === selectedEdge.target && e.target === selectedEdge.source
      ) ?? null
    );
  }, [graph, selectedEdge]);

  useEffect(() => {
    if (selectedEdge) {
      setSliderMult(selectedEdge.congestion_multiplier ?? 1.0);
    }
  }, [selectedEdge]);

  // Reset selected edge whenever a new graph is generated
  useEffect(() => {
    setSelectedEdgeId(null);
  }, [graph?.generated_at]);

  // Auto-select first edge along active route if nothing is selected
  useEffect(() => {
    if (!graph) {
      setSelectedEdgeId(null);
      return;
    }
    if (selectedEdgeId === null && latestRoute?.path && latestRoute.path.length >= 2) {
      const u = latestRoute.path[0];
      const v = latestRoute.path[1];
      const e = graph.edges.find((item) => item.source === u && item.target === v);
      if (e) setSelectedEdgeId(e.id);
    } else if (selectedEdgeId === null && graph.edges.length > 0) {
      setSelectedEdgeId(graph.edges[0].id);
    }
  }, [graph, latestRoute, selectedEdgeId]);

  const routeEdges = useMemo(() => {
    if (!graph || !latestRoute?.path || latestRoute.path.length < 2) return [];
    const list: Edge[] = [];
    for (let i = 0; i + 1 < latestRoute.path.length; i++) {
      const u = latestRoute.path[i];
      const v = latestRoute.path[i + 1];
      const match = graph.edges.find((e) => e.source === u && e.target === v && !e.blocked);
      if (match) list.push(match);
    }
    return list;
  }, [graph, latestRoute]);

  const modifiedEdges = useMemo(() => {
    if (!graph) return [];
    return graph.edges.filter((e) => e.blocked || (e.congestion_multiplier ?? 1) > 1.0);
  }, [graph]);

  if (!graph) {
    return (
      <div className="rounded-lg border border-slate-800 bg-[#0d1420] p-8 text-center space-y-3">
        <h1 className="text-base font-semibold text-slate-100">No City Network Loaded</h1>
        <p className="text-xs text-slate-400">
          Generate a 100-node network right here or configure custom dimensions on the Overview page.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={busyGraph}
            onClick={() => void generateGraph({ node_count: 100, seed: 42, density: 0.15 })}
            className="rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            {busyGraph ? 'Generating…' : 'Quick Generate (100 Nodes, Seed 42)'}
          </button>
          <Link
            to="/"
            className="rounded-md border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
          >
            Go to Overview
          </Link>
        </div>
      </div>
    );
  }

  const targetEdgeIds = (): number[] => {
    if (!selectedEdge) return [];
    if (applyBothDirections && reverseEdge) {
      return [selectedEdge.id, reverseEdge.id];
    }
    return [selectedEdge.id];
  };

  return (
    <div className="space-y-4">
      {/* Control toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-800/90 bg-[#0d1420] p-3.5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
              Algorithm
            </span>
            <select
              value={algorithm}
              onChange={(e) => setAlgorithm(e.target.value as Algorithm)}
              className="mt-1 block rounded border border-slate-700 bg-[#070b12] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              {ALGORITHMS.map((alg) => (
                <option key={alg} value={alg}>
                  {ALGORITHM_META[alg].label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-[10px] font-medium uppercase tracking-wider text-emerald-400">
              Source Node
            </span>
            <input
              type="number"
              min={0}
              max={graph.node_count - 1}
              value={source}
              onChange={(e) => {
                const v = Math.min(graph.node_count - 1, Math.max(0, Number(e.target.value) || 0));
                setSource(v);
              }}
              className="mt-1 block w-24 rounded border border-slate-700 bg-[#070b12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-[10px] font-medium uppercase tracking-wider text-rose-400">
              Destination Node
            </span>
            <input
              type="number"
              min={0}
              max={graph.node_count - 1}
              value={destination}
              onChange={(e) => {
                const v = Math.min(graph.node_count - 1, Math.max(0, Number(e.target.value) || 0));
                setDestination(v);
              }}
              className="mt-1 block w-24 rounded border border-slate-700 bg-[#070b12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-rose-500 focus:outline-none"
            />
          </label>

          <button
            type="button"
            onClick={() => void computeRoute()}
            disabled={busyRoute}
            className="rounded border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50"
          >
            {busyRoute ? 'Computing…' : 'Recompute'}
          </button>
        </div>

        {/* Map click mode */}
        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-[11px] text-slate-400">Click Node Sets:</span>
          {(['source', 'destination'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setPickMode(m)}
              className={`rounded border px-2.5 py-1 text-xs capitalize transition ${
                pickMode === m
                  ? m === 'source'
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Algorithm disclaimers & route failure alerts */}
      {(algorithm === 'bfs' || latestRoute?.is_baseline) && (
        <div className="rounded-md border border-amber-500/40 bg-amber-950/25 px-4 py-2.5 text-xs text-amber-200">
          <span className="font-semibold text-amber-300 mr-1.5">Unweighted Baseline Notice:</span>
          BFS minimizes edge hop count only and ignores road speeds and congestion. It is NOT a
          fastest-route algorithm on weighted networks.
        </div>
      )}

      {latestRoute && !latestRoute.success && (
        <div className="rounded-md border border-rose-500/40 bg-rose-950/25 px-4 py-2.5 text-xs text-rose-200">
          <span className="font-semibold text-rose-300 mr-1.5">Route Unavailable:</span>
          {latestRoute.error ?? 'Destination unreachable.'}
        </div>
      )}

      {/* Main SVG map + Road Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <CityGraphSVG
            graph={graph}
            source={source}
            destination={destination}
            activePath={latestRoute?.success ? latestRoute.path : null}
            isBaseline={Boolean(latestRoute?.is_baseline)}
            pickMode={pickMode}
            selectedEdgeId={selectedEdgeId}
            onSelectSource={setSource}
            onSelectDestination={setDestination}
            onSelectEdge={(eid) => setSelectedEdgeId(eid)}
          />
        </div>

        {/* Right telemetry & traffic simulation panel */}
        <div className="xl:col-span-4 space-y-4">
          {/* Active route metrics */}
          <div className="rounded-lg border border-slate-800/90 bg-[#0d1420] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Active Route Telemetry
              </h2>
              {busyRoute && (
                <span className="font-mono text-[10px] text-cyan-300">RECOMPUTING…</span>
              )}
            </div>

            {latestRoute && latestRoute.success ? (
              <>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                  <div className="rounded bg-[#070b12] p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Travel Time</div>
                    <div className="text-base font-semibold text-cyan-300 tabular-nums">
                      {latestRoute.total_cost?.toFixed(2)} min
                    </div>
                  </div>
                  <div className="rounded bg-[#070b12] p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Distance</div>
                    <div className="text-base font-semibold text-slate-100 tabular-nums">
                      {latestRoute.path_distance_km?.toFixed(2)} km
                    </div>
                  </div>
                  <div className="rounded bg-[#070b12] p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">C++ Engine Time</div>
                    <div className="text-sm font-semibold text-slate-200 tabular-nums">
                      {latestRoute.execution_time_ms.toFixed(3)} ms
                    </div>
                  </div>
                  <div className="rounded bg-[#070b12] p-2.5 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Visited / Popped</div>
                    <div className="text-sm font-semibold text-slate-200 tabular-nums">
                      {latestRoute.visited_nodes} / {latestRoute.expanded_nodes}
                    </div>
                  </div>
                </div>

                {routeEdges.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      Segments Along Route (Click to Target)
                    </div>
                    <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                      {routeEdges.map((re) => (
                        <button
                          key={re.id}
                          type="button"
                          onClick={() => setSelectedEdgeId(re.id)}
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                            selectedEdgeId === re.id
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          #{re.id} ({re.source}→{re.target})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-400">
                {latestRoute?.error ?? 'Select source and destination to compute route.'}
              </p>
            )}
          </div>

          {/* Road Traffic & Closure Controls */}
          <div className="rounded-lg border border-slate-800/90 bg-[#0d1420] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Road Traffic Control
              </h2>
              {busyTraffic && (
                <span className="font-mono text-[10px] text-amber-300">UPDATING…</span>
              )}
            </div>

            {selectedEdge ? (
              <div className="space-y-3">
                <div className="rounded border border-slate-800 bg-[#070b12] p-3 font-mono text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-100 font-semibold">
                      Edge #{selectedEdge.id}: {selectedEdge.source} → {selectedEdge.target}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        selectedEdge.blocked
                          ? 'bg-rose-500/20 text-rose-300'
                          : (selectedEdge.congestion_multiplier ?? 1) > 1
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {selectedEdge.blocked
                        ? 'BLOCKED'
                        : `${(selectedEdge.congestion_multiplier ?? 1).toFixed(1)}× FLOW`}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {selectedEdge.distance_km.toFixed(2)} km · {selectedEdge.speed_kmh.toFixed(0)} km/h · Base{' '}
                    {selectedEdge.travel_time_min.toFixed(2)} min → Effective{' '}
                    {(
                      selectedEdge.travel_time_min * (selectedEdge.congestion_multiplier ?? 1)
                    ).toFixed(2)}{' '}
                    min
                  </div>
                </div>

                {reverseEdge && (
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyBothDirections}
                      onChange={(e) => setApplyBothDirections(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 text-cyan-500"
                    />
                    <span>
                      Apply to both directions (#{selectedEdge.id} &amp; #{reverseEdge.id})
                    </span>
                  </label>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Congestion Multiplier</span>
                    <span className="font-mono text-amber-300">{sliderMult.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={10.0}
                    step={0.5}
                    value={sliderMult}
                    onChange={(e) => setSliderMult(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyTraffic}
                      onClick={() => void applyRoadCongestion(targetEdgeIds(), sliderMult)}
                      className="flex-1 rounded border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      Apply Congestion &amp; Recompute
                    </button>
                    <button
                      type="button"
                      disabled={busyTraffic}
                      onClick={() =>
                        void applyRoadBlock(targetEdgeIds(), !selectedEdge.blocked)
                      }
                      className={`rounded border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                        selectedEdge.blocked
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                          : 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                      }`}
                    >
                      {selectedEdge.blocked ? 'Restore Road' : 'Block Road'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">Click any road segment on the SVG map.</p>
            )}

            {/* Active traffic incidents list */}
            <div className="border-t border-slate-800 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  Active Incidents ({modifiedEdges.length})
                </span>
                {modifiedEdges.length > 0 && (
                  <button
                    type="button"
                    disabled={busyTraffic}
                    onClick={() => void resetAllTraffic()}
                    className="text-[11px] text-cyan-300 hover:underline disabled:opacity-50"
                  >
                    Reset All Traffic
                  </button>
                )}
              </div>

              {modifiedEdges.length === 0 ? (
                <p className="text-[11px] text-slate-500">All roads are operating at free-flow.</p>
              ) : (
                <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                  {modifiedEdges.map((edge) => (
                    <div
                      key={edge.id}
                      className="flex items-center justify-between rounded border border-slate-800 bg-[#070b12] px-2.5 py-1.5 text-[11px] font-mono"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedEdgeId(edge.id)}
                        className="text-left text-slate-300 hover:text-cyan-300"
                      >
                        #{edge.id} {edge.source}→{edge.target}{' '}
                        <span className={edge.blocked ? 'text-rose-400' : 'text-amber-400'}>
                          {edge.blocked
                            ? '[BLOCKED]'
                            : `[${(edge.congestion_multiplier ?? 1).toFixed(1)}×]`}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={busyTraffic}
                        onClick={() =>
                          edge.blocked
                            ? void applyRoadBlock([edge.id], false)
                            : void applyRoadCongestion([edge.id], 1.0)
                        }
                        className="text-emerald-300 hover:underline"
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
