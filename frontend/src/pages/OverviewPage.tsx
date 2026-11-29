import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { StatCard } from '../components/StatCard';
import { useResQ } from '../context/useResQ';
import { ALGORITHM_META } from '../types/contracts';

export const OverviewPage: React.FC = () => {
  const {
    graph,
    algorithm,
    latestRoute,
    source,
    destination,
    busyGraph,
    generateGraph,
  } = useResQ();

  const [nodeCount, setNodeCount] = useState<number>(graph?.node_count ?? 100);
  const [seed, setSeed] = useState<number>(graph?.seed ?? 42);
  const [density, setDensity] = useState<number>(0.15);

  const trafficStats = useMemo(() => {
    if (!graph) {
      return {
        congestedCount: 0,
        blockedCount: 0,
        bidirectionalCount: 0,
        oneWayCount: 0,
        arterialCount: 0,
        collectorCount: 0,
        localCount: 0,
      };
    }
    let congestedCount = 0;
    let blockedCount = 0;
    let bidirectionalCount = 0;
    let oneWayCount = 0;
    let arterialCount = 0;
    let collectorCount = 0;
    let localCount = 0;

    for (const e of graph.edges) {
      if (e.blocked) blockedCount++;
      else if ((e.congestion_multiplier ?? 1) > 1.0) congestedCount++;
      if (e.bidirectional) bidirectionalCount++;
      else oneWayCount++;

      if (e.speed_kmh >= 65) arterialCount++;
      else if (e.speed_kmh >= 40) collectorCount++;
      else localCount++;
    }
    return {
      congestedCount,
      blockedCount,
      bidirectionalCount,
      oneWayCount,
      arterialCount,
      collectorCount,
      localCount,
    };
  }, [graph]);

  const trafficConditionText = !graph
    ? 'No Network'
    : trafficStats.blockedCount === 0 && trafficStats.congestedCount === 0
      ? 'Free-Flow'
      : `${trafficStats.congestedCount} Congested · ${trafficStats.blockedCount} Blocked`;

  const trafficAccent: 'default' | 'emerald' | 'amber' | 'rose' = !graph
    ? 'default'
    : trafficStats.blockedCount > 0
      ? 'rose'
      : trafficStats.congestedCount > 0
        ? 'amber'
        : 'emerald';

  const travelTimeDisplay = !latestRoute
    ? '—'
    : latestRoute.success && latestRoute.total_cost !== null
      ? `${latestRoute.total_cost.toFixed(2)} min`
      : 'Unreachable';

  const nodesExploredDisplay = !latestRoute
    ? '—'
    : `${latestRoute.visited_nodes} / ${latestRoute.expanded_nodes}`;

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    const clampedNodes = Math.min(10000, Math.max(2, Number(nodeCount) || 100));
    const clampedDensity = Math.min(1, Math.max(0, Number(density) || 0));
    void generateGraph({
      node_count: clampedNodes,
      seed: Number(seed) || 42,
      density: clampedDensity,
    });
  };

  return (
    <div className="space-y-6">
      {/* Top KPI row */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-100">
              Command Overview
            </h1>
            <p className="text-xs text-slate-400">
              Live snapshot of the active city network, selected routing algorithm, and traffic state.
            </p>
          </div>
          {graph && (
            <span className="rounded border border-slate-800 bg-[#0d1420] px-2.5 py-1 font-mono text-[11px] text-slate-400">
              Seed: <span className="text-slate-200">{graph.seed}</span> · Generated:{' '}
              <span className="text-slate-300">
                {new Date(graph.generated_at).toLocaleTimeString()}
              </span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <StatCard
            label="Intersections"
            value={graph ? graph.node_count.toLocaleString() : '—'}
            subvalue={
              graph?.meta?.grid_rows && graph?.meta?.grid_cols
                ? `${graph.meta.grid_rows} × ${graph.meta.grid_cols} city grid`
                : 'Generate network to begin'
            }
          />
          <StatCard
            label="Directed Roads"
            value={graph ? graph.edge_count.toLocaleString() : '—'}
            subvalue={
              graph
                ? `${trafficStats.bidirectionalCount} two-way · ${trafficStats.oneWayCount} one-way`
                : 'Weighted by travel time'
            }
          />
          <StatCard
            label="Selected Algorithm"
            value={ALGORITHM_META[algorithm].shortLabel}
            subvalue={ALGORITHM_META[algorithm].complexity}
            accent={algorithm === 'bfs' ? 'amber' : 'cyan'}
          />
          <StatCard
            label="Route Travel Time"
            value={travelTimeDisplay}
            subvalue={
              latestRoute?.success && latestRoute.path_distance_km !== null
                ? `Q(${source}→${destination}) · ${latestRoute.path_distance_km.toFixed(2)} km`
                : latestRoute?.error ?? `Query (${source} → ${destination})`
            }
            accent={
              latestRoute
                ? latestRoute.success
                  ? latestRoute.is_baseline
                    ? 'amber'
                    : 'cyan'
                  : 'rose'
                : 'default'
            }
          />
          <StatCard
            label="Nodes Explored"
            value={nodesExploredDisplay}
            subvalue={
              latestRoute
                ? `Visited / Popped · ${latestRoute.execution_time_ms.toFixed(3)} ms C++`
                : 'Visited / Expanded'
            }
          />
          <StatCard
            label="Traffic Condition"
            value={trafficConditionText}
            subvalue={
              graph?.meta?.v_max_kmh
                ? `Max speed bound: ${Number(graph.meta.v_max_kmh).toFixed(0)} km/h`
                : 'Dynamic congestion & closures'
            }
            accent={trafficAccent}
          />
        </div>
      </section>

      {/* Main 2-column grid */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* City Network Generator */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-5 rounded-lg border border-slate-800/90 bg-[#0d1420] p-5 space-y-4"
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-100">City Network Generator</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Creates a seeded, planar-ish street grid with arterial, collector, and local speed tiers.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[25, 100, 250, 500].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setNodeCount(preset)}
                className={`rounded border px-2.5 py-1 font-mono text-xs transition ${
                  nodeCount === preset
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                    : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {preset} nodes
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Nodes (2–10000)
              </span>
              <input
                type="number"
                min={2}
                max={10000}
                value={nodeCount}
                onChange={(e) => setNodeCount(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-700 bg-[#070b12] px-2.5 py-1.5 font-mono text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                RNG Seed
              </span>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-700 bg-[#070b12] px-2.5 py-1.5 font-mono text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Extra Density (0–1)
              </span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={density}
                onChange={(e) => setDensity(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-700 bg-[#070b12] px-2.5 py-1.5 font-mono text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={busyGraph}
            className="w-full rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
          >
            {busyGraph ? 'Generating City Network…' : graph ? 'Regenerate Network' : 'Generate Network'}
          </button>
        </form>

        {/* Active Network & Route Summary + Quick Navigation */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-lg border border-slate-800/90 bg-[#0d1420] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Active Network Telemetry</h2>
            {!graph ? (
              <p className="mt-2 text-xs text-slate-400">
                No city graph is currently loaded in backend memory. Generate a network on the left
                to unlock routing, live traffic simulation, and algorithm comparisons.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2 text-xs">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    Road Speed Tiers
                  </div>
                  <div className="flex justify-between font-mono text-slate-300">
                    <span>Arterial (≥ 65 km/h)</span>
                    <span>{trafficStats.arterialCount} edges</span>
                  </div>
                  <div className="flex justify-between font-mono text-slate-300">
                    <span>Collector (40–64 km/h)</span>
                    <span>{trafficStats.collectorCount} edges</span>
                  </div>
                  <div className="flex justify-between font-mono text-slate-300">
                    <span>Local (&lt; 40 km/h)</span>
                    <span>{trafficStats.localCount} edges</span>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    Active Route Snapshot ({source} → {destination})
                  </div>
                  {latestRoute ? (
                    latestRoute.success ? (
                      <>
                        <div className="flex justify-between font-mono text-slate-300">
                          <span>Hop Count</span>
                          <span>{(latestRoute.path?.length ?? 1) - 1} hops</span>
                        </div>
                        <div className="flex justify-between font-mono text-slate-300">
                          <span>Operations</span>
                          <span>{latestRoute.operation_count.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between font-mono text-slate-300">
                          <span>Est. Heap Memory</span>
                          <span>
                            {latestRoute.memory_bytes !== null
                              ? `${(latestRoute.memory_bytes / 1024).toFixed(1)} KB`
                              : '—'}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="rounded border border-rose-500/30 bg-rose-950/20 p-2 text-rose-300">
                        {latestRoute.error}
                      </div>
                    )
                  ) : (
                    <p className="text-slate-400">No route computed yet.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Link
              to="/network"
              className="rounded-lg border border-slate-800 bg-[#0d1420] p-4 transition hover:border-cyan-500/40"
            >
              <div className="text-xs font-semibold text-cyan-300">City Network Map →</div>
              <p className="mt-1 text-[11px] text-slate-400">
                Interactive SVG graph, road congestion &amp; closure controls with auto-recompute.
              </p>
            </Link>
            <Link
              to="/compare"
              className="rounded-lg border border-slate-800 bg-[#0d1420] p-4 transition hover:border-cyan-500/40"
            >
              <div className="text-xs font-semibold text-cyan-300">Compare Algorithms →</div>
              <p className="mt-1 text-[11px] text-slate-400">
                Run Dijkstra, A*, BFS baseline, and Floyd-Warshall on the exact same query.
              </p>
            </Link>
            <Link
              to="/benchmarks"
              className="rounded-lg border border-slate-800 bg-[#0d1420] p-4 transition hover:border-cyan-500/40"
            >
              <div className="text-xs font-semibold text-cyan-300">Benchmark Analytics →</div>
              <p className="mt-1 text-[11px] text-slate-400">
                Measure C++17 scaling across graph sizes with real trial statistics and charts.
              </p>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};
