import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { StatCard } from '../components/StatCard';
import { Tactical3DBeacon } from '../components/Tactical3DBeacon';
import { useResQ } from '../context/useResQ';
import { ALGORITHM_META } from '../types/contracts';

export const OverviewPage: React.FC = () => {
  const {
    health,
    healthError,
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
  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pageRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.kpi-stagger',
        { opacity: 0, y: 14, rotateX: 10 },
        {
          opacity: 1,
          y: 0,
          rotateX: 0,
          duration: 0.48,
          stagger: 0.05,
          ease: 'power3.out',
          clearProps: 'transform',
        }
      );
    }, pageRef);
    return () => ctx.revert();
  }, [graph?.node_count, graph?.seed]);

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

  const alertLevel: 'normal' | 'warning' | 'critical' =
    trafficStats.blockedCount > 0
      ? 'critical'
      : trafficStats.congestedCount > 0
        ? 'warning'
        : 'normal';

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
    <div ref={pageRef} className="space-y-6">
      {/* Top KPI row */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#dfe1f4]">
              Tactical Command Overview
            </h1>
            <p className="text-xs text-[#bac9cc]">
              Live snapshot of the active city network, C++17 solver selection, and corridor traffic state.
            </p>
          </div>
          {graph && (
            <span className="rounded-md border border-[#3b494c]/60 bg-[#171b28] px-3 py-1 font-mono text-[11px] text-[#bac9cc]">
              SEED: <span className="text-[#00e5ff] font-semibold">{graph.seed}</span> · GENERATED:{' '}
              <span className="text-[#dfe1f4]">
                {new Date(graph.generated_at).toLocaleTimeString()}
              </span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 perspective-900">
          <div className="kpi-stagger">
            <StatCard
              label="Intersections"
              value={graph ? graph.node_count.toLocaleString() : '—'}
              subvalue={
                graph?.meta?.grid_rows && graph?.meta?.grid_cols
                  ? `${graph.meta.grid_rows} × ${graph.meta.grid_cols} city grid`
                  : 'Generate network to begin'
              }
            />
          </div>
          <div className="kpi-stagger">
            <StatCard
              label="Directed Roads"
              value={graph ? graph.edge_count.toLocaleString() : '—'}
              subvalue={
                graph
                  ? `${trafficStats.bidirectionalCount} two-way · ${trafficStats.oneWayCount} one-way`
                  : 'Weighted by travel time'
              }
            />
          </div>
          <div className="kpi-stagger">
            <StatCard
              label="Selected Algorithm"
              value={ALGORITHM_META[algorithm].shortLabel}
              subvalue={ALGORITHM_META[algorithm].complexity}
              accent={algorithm === 'bfs' ? 'amber' : 'cyan'}
            />
          </div>
          <div className="kpi-stagger">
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
                      : 'emerald'
                    : 'rose'
                  : 'default'
              }
            />
          </div>
          <div className="kpi-stagger">
            <StatCard
              label="Nodes Explored"
              value={nodesExploredDisplay}
              subvalue={
                latestRoute
                  ? `Visited / Popped · ${latestRoute.execution_time_ms.toFixed(3)} ms C++`
                  : 'Visited / Expanded'
              }
            />
          </div>
          <div className="kpi-stagger">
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
        </div>
      </section>

      {/* Main Tactical Split: Generator + 3D Gyro Beacon + Telemetry */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* City Network Generator */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-5 rounded-xl tac-panel p-5 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#dfe1f4]">
                  City Network Generator
                </h2>
                <p className="mt-0.5 text-xs text-[#bac9cc]">
                  Creates a seeded planar-ish street grid with arterial, collector, and local speed tiers.
                </p>
              </div>
              <span className="rounded bg-[#262937] px-2 py-0.5 font-mono text-[10px] text-[#00e5ff]">
                GENERATOR
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[25, 100, 250, 500].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNodeCount(preset)}
                  className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-all ${
                    nodeCount === preset
                      ? 'border-[#00e5ff]/60 bg-[#00e5ff]/15 text-[#00e5ff] shadow-glow-cyan'
                      : 'border-[#3b494c]/55 bg-[#0a0e1a] text-[#bac9cc] hover:bg-[#262937]'
                  }`}
                >
                  {preset} nodes
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
                  Nodes (2–10000)
                </span>
                <input
                  type="number"
                  min={2}
                  max={10000}
                  value={nodeCount}
                  onChange={(e) => setNodeCount(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-sm text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
                  RNG Seed
                </span>
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-sm text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
                  Extra Density (0–1)
                </span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={density}
                  onChange={(e) => setDensity(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-sm text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
                />
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={busyGraph}
            className="w-full rounded-lg bg-[#00e5ff] px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider text-[#00363d] shadow-glow-cyan transition hover:bg-[#c3f5ff] disabled:opacity-50"
          >
            {busyGraph
              ? 'Generating City Network…'
              : graph
                ? 'Regenerate Network'
                : 'Generate Network'}
          </button>
        </form>

        {/* Right 7 Cols: 3D Gyro Beacon + Active Telemetry + Quick Jump */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {/* 3D Interactive GSAP Beacon */}
            <div className="md:col-span-5">
              <Tactical3DBeacon
                engineOnline={Boolean(health?.engine_available) && !healthError}
                algorithmLabel={ALGORITHM_META[algorithm].shortLabel}
                alertLevel={alertLevel}
                nodeCount={graph?.node_count}
                edgeCount={graph?.edge_count}
              />
            </div>

            {/* Active Network Telemetry */}
            <div className="md:col-span-7 rounded-xl tac-panel p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#dfe1f4]">
                    Active Network Telemetry
                  </h2>
                  <span className="h-2 w-2 rounded-full bg-[#05e777] animate-pulse" />
                </div>
                {!graph ? (
                  <p className="mt-3 text-xs text-[#bac9cc]">
                    No city graph is currently loaded in backend memory. Generate a network on the
                    left to unlock 3D isometric routing, dynamic traffic closures, and benchmarks.
                  </p>
                ) : (
                  <div className="mt-4 space-y-4">
                    <div className="space-y-1.5 text-xs">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#849396]">
                        Road Speed Tiers
                      </div>
                      <div className="flex justify-between font-mono text-[#dfe1f4]">
                        <span>Arterial (≥ 65 km/h)</span>
                        <span className="text-[#00e5ff]">{trafficStats.arterialCount} edges</span>
                      </div>
                      <div className="flex justify-between font-mono text-[#dfe1f4]">
                        <span>Collector (40–64 km/h)</span>
                        <span>{trafficStats.collectorCount} edges</span>
                      </div>
                      <div className="flex justify-between font-mono text-[#dfe1f4]">
                        <span>Local (&lt; 40 km/h)</span>
                        <span>{trafficStats.localCount} edges</span>
                      </div>
                    </div>

                    <div className="border-t border-[#3b494c]/40 pt-3 space-y-1.5 text-xs">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#849396]">
                        Active Route Snapshot ({source} → {destination})
                      </div>
                      {latestRoute ? (
                        latestRoute.success ? (
                          <>
                            <div className="flex justify-between font-mono text-[#dfe1f4]">
                              <span>Hop Count</span>
                              <span>{(latestRoute.path?.length ?? 1) - 1} hops</span>
                            </div>
                            <div className="flex justify-between font-mono text-[#dfe1f4]">
                              <span>Operations</span>
                              <span className="text-[#62ff96]">
                                {latestRoute.operation_count.toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between font-mono text-[#dfe1f4]">
                              <span>Est. Heap Memory</span>
                              <span>
                                {latestRoute.memory_bytes !== null
                                  ? `${(latestRoute.memory_bytes / 1024).toFixed(1)} KB`
                                  : '—'}
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="rounded-md border border-[#ff3d71]/40 bg-[#93000a]/20 p-2 font-mono text-[11px] text-[#ffb4ab]">
                            {latestRoute.error}
                          </div>
                        )
                      ) : (
                        <p className="text-[#849396]">No route computed yet.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Link
              to="/network"
              className="group rounded-xl tac-panel p-4 transition-all hover:border-[#00e5ff]/60 hover:shadow-glow-cyan"
            >
              <div className="font-display text-xs font-bold uppercase tracking-wider text-[#00e5ff] group-hover:translate-x-0.5 transition-transform">
                3D City Network Map →
              </div>
              <p className="mt-1 text-[11px] text-[#bac9cc]">
                Isometric 2.5D SVG graph, road congestion &amp; closure controls with GSAP route pulse.
              </p>
            </Link>
            <Link
              to="/compare"
              className="group rounded-xl tac-panel p-4 transition-all hover:border-[#05e777]/60 hover:shadow-glow-emerald"
            >
              <div className="font-display text-xs font-bold uppercase tracking-wider text-[#62ff96] group-hover:translate-x-0.5 transition-transform">
                Compare Algorithms →
              </div>
              <p className="mt-1 text-[11px] text-[#bac9cc]">
                Run Dijkstra, A*, D* Lite, BFS baseline, and Floyd-Warshall on the exact same query.
              </p>
            </Link>
            <Link
              to="/benchmarks"
              className="group rounded-xl tac-panel p-4 transition-all hover:border-[#ffb300]/60"
            >
              <div className="font-display text-xs font-bold uppercase tracking-wider text-[#ffb300] group-hover:translate-x-0.5 transition-transform">
                Benchmark Analytics →
              </div>
              <p className="mt-1 text-[11px] text-[#bac9cc]">
                Measure C++17 scaling across graph sizes with multi-trial telemetry charts.
              </p>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};
