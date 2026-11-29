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
      <div className="rounded-xl tac-panel p-8 text-center space-y-3">
        <h1 className="font-display text-lg font-bold text-[#dfe1f4]">No City Network Loaded</h1>
        <p className="text-xs text-[#bac9cc]">
          Generate a 100-node network right here or configure custom dimensions on the Overview page.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={busyGraph}
            onClick={() => void generateGraph({ node_count: 100, seed: 42, density: 0.15 })}
            className="rounded-lg bg-[#00e5ff] px-4 py-2 font-mono text-xs font-bold text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
          >
            {busyGraph ? 'Generating…' : 'Quick Generate (100 Nodes, Seed 42)'}
          </button>
          <Link
            to="/"
            className="rounded-lg border border-[#3b494c] bg-[#171b28] px-4 py-2 text-xs text-[#dfe1f4] hover:bg-[#262937]"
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
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl tac-panel p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
              Algorithm
            </span>
            <select
              value={algorithm}
              onChange={(e) => setAlgorithm(e.target.value as Algorithm)}
              className="mt-1 block rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 text-xs text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
            >
              {ALGORITHMS.map((alg) => (
                <option key={alg} value={alg}>
                  {ALGORITHM_META[alg].label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#62ff96]">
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
              className="mt-1 block w-24 rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#05e777] focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#ff3d71]">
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
              className="mt-1 block w-24 rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#ff3d71] focus:outline-none"
            />
          </label>

          <button
            type="button"
            onClick={() => void computeRoute()}
            disabled={busyRoute}
            className="rounded-lg bg-[#00e5ff] px-3.5 py-1.5 font-mono text-xs font-bold text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
          >
            {busyRoute ? 'Computing…' : 'Recompute'}
          </button>
        </div>

        {/* Map click mode */}
        <div className="flex items-center gap-1.5 font-mono">
          <span className="mr-1 text-[11px] text-[#849396]">Click Node Sets:</span>
          {(['source', 'destination'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setPickMode(m)}
              className={`rounded-md border px-2.5 py-1 text-xs capitalize transition ${
                pickMode === m
                  ? m === 'source'
                    ? 'border-[#05e777]/60 bg-[#05e777]/15 text-[#62ff96]'
                    : 'border-[#ff3d71]/60 bg-[#ff3d71]/15 text-[#ffb4ab]'
                  : 'border-[#3b494c]/60 bg-[#0a0e1a] text-[#bac9cc] hover:bg-[#262937]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Algorithm disclaimers & route failure alerts */}
      {(algorithm === 'bfs' || latestRoute?.is_baseline) && (
        <div className="rounded-lg border border-[#ffb300]/45 bg-[#ffb300]/10 px-4 py-2.5 text-xs text-[#ffe082]">
          <span className="font-mono font-bold text-[#ffb300] mr-1.5">
            UNWEIGHTED BASELINE NOTICE:
          </span>
          BFS minimizes edge hop count only and ignores road speeds and congestion. It is NOT a
          fastest-route algorithm on weighted networks.
        </div>
      )}

      {latestRoute && !latestRoute.success && (
        <div className="rounded-lg border border-[#ff3d71]/45 bg-[#93000a]/25 px-4 py-2.5 text-xs text-[#ffb4ab]">
          <span className="font-mono font-bold text-[#ff3d71] mr-1.5">ROUTE UNAVAILABLE:</span>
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
          <div className="rounded-xl tac-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                Active Route Telemetry
              </h2>
              {busyRoute && (
                <span className="font-mono text-[10px] text-[#00e5ff] animate-pulse">
                  RECOMPUTING…
                </span>
              )}
            </div>

            {latestRoute && latestRoute.success ? (
              <>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">Travel Time</div>
                    <div className="font-display text-base font-bold text-[#00e5ff] tabular-nums">
                      {latestRoute.total_cost?.toFixed(2)} min
                    </div>
                  </div>
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">Distance</div>
                    <div className="font-display text-base font-bold text-[#dfe1f4] tabular-nums">
                      {latestRoute.path_distance_km?.toFixed(2)} km
                    </div>
                  </div>
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">C++ Engine Time</div>
                    <div className="text-sm font-semibold text-[#62ff96] tabular-nums">
                      {latestRoute.execution_time_ms.toFixed(3)} ms
                    </div>
                  </div>
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">Visited / Popped</div>
                    <div className="text-sm font-semibold text-[#dfe1f4] tabular-nums">
                      {latestRoute.visited_nodes} / {latestRoute.expanded_nodes}
                    </div>
                  </div>
                </div>

                {routeEdges.length > 0 && (
                  <div>
                    <div className="mb-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#849396]">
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
                              ? 'border-[#00e5ff] bg-[#00e5ff]/20 text-[#c3f5ff]'
                              : 'border-[#3b494c]/60 bg-[#0a0e1a] text-[#bac9cc] hover:border-[#00e5ff]/50'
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
              <p className="text-xs text-[#bac9cc]">
                {latestRoute?.error ?? 'Select source and destination to compute route.'}
              </p>
            )}
          </div>

          {/* Road Traffic & Closure Controls */}
          <div className="rounded-xl tac-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                Road Traffic Control
              </h2>
              {busyTraffic && (
                <span className="font-mono text-[10px] text-[#ffb300] animate-pulse">
                  UPDATING…
                </span>
              )}
            </div>

            {selectedEdge ? (
              <div className="space-y-3">
                <div className="rounded-lg tac-subpanel p-3 font-mono text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[#dfe1f4] font-semibold">
                      Edge #{selectedEdge.id}: {selectedEdge.source} → {selectedEdge.target}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        selectedEdge.blocked
                          ? 'bg-[#ff3d71]/20 text-[#ffb4ab]'
                          : (selectedEdge.congestion_multiplier ?? 1) > 1
                            ? 'bg-[#ffb300]/20 text-[#ffb300]'
                            : 'bg-[#05e777]/20 text-[#62ff96]'
                      }`}
                    >
                      {selectedEdge.blocked
                        ? 'BLOCKED'
                        : `${(selectedEdge.congestion_multiplier ?? 1).toFixed(1)}× FLOW`}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#bac9cc]">
                    {selectedEdge.distance_km.toFixed(2)} km · {selectedEdge.speed_kmh.toFixed(0)} km/h · Base{' '}
                    {selectedEdge.travel_time_min.toFixed(2)} min → Effective{' '}
                    {(
                      selectedEdge.travel_time_min * (selectedEdge.congestion_multiplier ?? 1)
                    ).toFixed(2)}{' '}
                    min
                  </div>
                </div>

                {reverseEdge && (
                  <label className="flex items-center gap-2 text-xs text-[#dfe1f4] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyBothDirections}
                      onChange={(e) => setApplyBothDirections(e.target.checked)}
                      className="rounded border-[#3b494c] bg-[#0a0e1a] accent-[#00e5ff]"
                    />
                    <span>
                      Apply to both directions (#{selectedEdge.id} &amp; #{reverseEdge.id})
                    </span>
                  </label>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#bac9cc]">Congestion Multiplier</span>
                    <span className="font-mono text-[#ffb300] font-semibold">
                      {sliderMult.toFixed(1)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={10.0}
                    step={0.5}
                    value={sliderMult}
                    onChange={(e) => setSliderMult(Number(e.target.value))}
                    className="w-full accent-[#00e5ff]"
                  />
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyTraffic}
                      onClick={() => void applyRoadCongestion(targetEdgeIds(), sliderMult)}
                      className="flex-1 rounded-md border border-[#ffb300]/50 bg-[#ffb300]/15 px-3 py-1.5 text-xs font-semibold text-[#ffe082] hover:bg-[#ffb300]/25 disabled:opacity-50"
                    >
                      Apply Congestion &amp; Recompute
                    </button>
                    <button
                      type="button"
                      disabled={busyTraffic}
                      onClick={() =>
                        void applyRoadBlock(targetEdgeIds(), !selectedEdge.blocked)
                      }
                      className={`rounded-md border px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                        selectedEdge.blocked
                          ? 'border-[#05e777]/50 bg-[#05e777]/15 text-[#62ff96] hover:bg-[#05e777]/25'
                          : 'border-[#ff3d71]/50 bg-[#ff3d71]/15 text-[#ffb4ab] hover:bg-[#ff3d71]/25'
                      }`}
                    >
                      {selectedEdge.blocked ? 'Restore Road' : 'Block Road'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#bac9cc]">Click any road segment on the SVG map.</p>
            )}

            {/* Active traffic incidents list */}
            <div className="border-t border-[#3b494c]/40 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
                  Active Incidents ({modifiedEdges.length})
                </span>
                {modifiedEdges.length > 0 && (
                  <button
                    type="button"
                    disabled={busyTraffic}
                    onClick={() => void resetAllTraffic()}
                    className="font-mono text-[11px] text-[#00e5ff] hover:underline disabled:opacity-50"
                  >
                    Reset All Traffic
                  </button>
                )}
              </div>

              {modifiedEdges.length === 0 ? (
                <p className="text-[11px] text-[#849396]">All roads are operating at free-flow.</p>
              ) : (
                <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                  {modifiedEdges.map((edge) => (
                    <div
                      key={edge.id}
                      className="flex items-center justify-between rounded-md tac-subpanel px-2.5 py-1.5 text-[11px] font-mono"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedEdgeId(edge.id)}
                        className="text-left text-[#dfe1f4] hover:text-[#00e5ff]"
                      >
                        #{edge.id} {edge.source}→{edge.target}{' '}
                        <span className={edge.blocked ? 'text-[#ff3d71]' : 'text-[#ffb300]'}>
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
                        className="text-[#62ff96] hover:underline"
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
