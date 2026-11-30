import React, { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import gsap from 'gsap';
import { StatCard } from '../components/StatCard';
import { Tactical3DBeacon } from '../components/Tactical3DBeacon';
import { useResQ } from '../context/useResQ';
import { ALGORITHM_META } from '../types/contracts';

export const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    health,
    healthError,
    graph,
    algorithm,
    latestRoute,
    source,
    destination,
    customSource,
    customDestination,
    nearestHospitals,
    lastTrafficSync,
    tomtomApiKey,
    showTomTomLayer,
    setTomtomApiKey,
    setShowTomTomLayer,
    busyGraph,
    busyRoute,
    busyHospitals,
    busyTraffic,
    loadPuneGraph,
    routeEmergencyQuickestHospital,
    syncPuneLiveTraffic,
  } = useResQ();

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
        hospitalsCount: 0,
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

      if (e.speed_kmh >= 55) arterialCount++;
      else if (e.speed_kmh >= 40) collectorCount++;
      else localCount++;
    }

    const nodeCoords = graph.meta?.node_coords ?? {};
    const hospitalsCount = Object.values(nodeCoords).filter(
      (nc) => nc.role === 'hospital' || nc.kind === 'hospital'
    ).length;

    return {
      congestedCount,
      blockedCount,
      bidirectionalCount,
      oneWayCount,
      arterialCount,
      collectorCount,
      localCount,
      hospitalsCount,
    };
  }, [graph]);

  const trafficConditionText = !graph
    ? 'No Network'
    : trafficStats.blockedCount === 0 && trafficStats.congestedCount === 0
      ? 'Free-Flow'
      : `${trafficStats.congestedCount} Slow · ${trafficStats.blockedCount} Closed`;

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

  const srcName = customSource?.label ?? graph?.nodes[source]?.label ?? `Node ${source}`;
  const dstName = customDestination?.label ?? graph?.nodes[destination]?.label ?? `Node ${destination}`;

  const isCountry = graph?.meta?.map_mode === 'country';

  return (
    <div ref={pageRef} className="space-y-6">
      {/* Top KPI row */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#dfe1f4]">
              {isCountry
                ? 'Country Highway Car Routing Overview'
                : 'Pune Emergency Routing Command Overview'}
            </h1>
            <p className="text-xs text-[#bac9cc]">
              {isCountry
                ? 'User-defined inter-city highway graph for normal car routing via our C++17 shortest-path engine.'
                : 'Real OpenStreetMap / OSRM Pune street network routed via our C++17 shortest-path engine.'}
            </p>
          </div>
          {graph && (
            <span className="rounded-md border border-[#3b494c]/60 bg-[#171b28] px-3 py-1 font-mono text-[11px] text-[#bac9cc]">
              {isCountry ? 'COUNTRY:' : 'CITY:'}{' '}
              <span className="text-[#00e5ff] font-semibold">
                {graph.meta?.city ?? 'Pune, India'}
              </span>{' '}
              · SYNCED:{' '}
              <span className="text-[#dfe1f4]">
                {new Date(graph.generated_at).toLocaleTimeString()}
              </span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 perspective-900">
          <div className="kpi-stagger">
            <StatCard
              label={isCountry ? 'Entered Cities' : 'Pune Landmarks'}
              value={graph ? graph.node_count.toLocaleString() : '—'}
              subvalue={
                isCountry
                  ? `${graph?.node_count ?? 0} cities · Car Highway mode`
                  : trafficStats.hospitalsCount > 0
                    ? `${trafficStats.hospitalsCount} major hospitals · ${graph?.node_count ?? 0} nodes`
                    : 'Loading Pune street mesh'
              }
            />
          </div>
          <div className="kpi-stagger">
            <StatCard
              label="Directed Corridors"
              value={graph ? graph.edge_count.toLocaleString() : '—'}
              subvalue={
                graph
                  ? `${trafficStats.bidirectionalCount} street links · OSRM verified`
                  : 'Weighted by real road speed'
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
                  ? `${srcName} → ${dstName} (${latestRoute.path_distance_km.toFixed(2)} km)`
                  : latestRoute?.error ?? `${srcName} → ${dstName}`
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
              subvalue={graph?.meta?.preset_label ?? 'Free-Flow Baseline'}
              accent={trafficAccent}
            />
          </div>
        </div>
      </section>

      {/* Main Tactical Split: Pune Traffic Control + 3D Gyro Beacon + Telemetry */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left 5 Cols: Pune Network & Traffic Feed Control */}
        <div className="lg:col-span-5 rounded-xl tac-panel p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#dfe1f4]">
                  Live Pune Traffic &amp; Custom Location Routing
                </h2>
                <p className="mt-0.5 text-xs text-[#bac9cc]">
                  Search or click any destination in Pune on the 3D map, and sync real-time corridor
                  speeds via the TomTom Traffic Flow API.
                </p>
              </div>
              <button
                type="button"
                disabled={busyGraph}
                onClick={() => void loadPuneGraph()}
                className="shrink-0 rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#00e5ff] hover:bg-[#262937] disabled:opacity-50"
              >
                {busyGraph ? 'Loading…' : 'Reload Pune'}
              </button>
            </div>

            {/* Dual Routing Section Cards (City Emergency vs Country Car) */}
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/network"
                className="rounded-lg border border-[#05e777]/45 bg-[#05e777]/10 px-3 py-2 text-left transition hover:bg-[#05e777]/20"
              >
                <div className="font-mono text-[11px] font-bold text-[#62ff96] uppercase">
                  City · Ambulance
                </div>
                <div className="text-[10px] text-[#bac9cc] truncate">
                  Pune hospitals, ETA &amp; emergency
                </div>
              </Link>
              <Link
                to="/country"
                className="rounded-lg border border-[#38bdf8]/45 bg-[#38bdf8]/10 px-3 py-2 text-left transition hover:bg-[#38bdf8]/20"
              >
                <div className="font-mono text-[11px] font-bold text-[#7dd3fc] uppercase">
                  Country · Car
                </div>
                <div className="text-[10px] text-[#bac9cc] truncate">
                  Enter cities &amp; highway route
                </div>
              </Link>
            </div>

            {/* Any-Location -> Nearest Hospital & Emergency Dispatch */}
            <div className="rounded-lg tac-subpanel px-3 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#849396]">
                  My Location &rarr; Hospital Route
                </span>
                <Link
                  to="/network"
                  className="font-mono text-[10px] font-semibold text-[#00e5ff] hover:underline"
                >
                  Pick Location &amp; Hospitals &rarr;
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <div className="truncate text-[#62ff96]">
                  LOC: {srcName}
                  {customSource ? ` (+${customSource.connector_distance_km.toFixed(2)} km)` : ''}
                </div>
                <div className="truncate text-[#ff8a95]">
                  HOSP: {dstName}
                  {customDestination ? ` (+${customDestination.connector_distance_km.toFixed(2)} km)` : ''}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#3b494c]/35">
                <span className="font-mono text-[10px] text-[#bac9cc] truncate">
                  {nearestHospitals[0]?.reachable
                    ? `Quickest: ${nearestHospitals[0].label} (${nearestHospitals[0].eta_min?.toFixed(1)} min)`
                    : 'Scan location for live hospital ETAs'}
                </span>
                <button
                  type="button"
                  disabled={!graph || busyHospitals || busyRoute}
                  onClick={() => {
                    void routeEmergencyQuickestHospital().then(() => navigate('/network'));
                  }}
                  className="shrink-0 rounded-md bg-gradient-to-r from-[#ff3d71] to-[#ff6b4a] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-white shadow-[0_0_14px_rgba(255,61,113,0.45)] hover:brightness-110 disabled:opacity-50"
                >
                  {busyHospitals || busyRoute ? 'Dispatching…' : 'Emergency: Quickest Hospital'}
                </button>
              </div>
            </div>

            {/* Optional TomTom Live Traffic Sync */}
            <div className="border-t border-[#3b494c]/40 pt-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#00e5ff]">
                  Live TomTom Pune Traffic Flow (Optional API Key)
                </span>
                {graph?.meta?.live_tomtom_configured && (
                  <span className="rounded bg-[#05e777]/15 px-1.5 py-0.5 font-mono text-[9px] text-[#62ff96]">
                    ENV KEY DETECTED
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  placeholder={
                    graph?.meta?.live_tomtom_configured
                      ? 'Backend TOMTOM_API_KEY configured (or override here)'
                      : 'Paste TomTom API key (free 2,500 req/day)...'
                  }
                  value={tomtomApiKey}
                  onChange={(e) => setTomtomApiKey(e.target.value)}
                  className="flex-1 rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] placeholder:text-[#849396] focus:border-[#00e5ff] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busyTraffic || !graph}
                  onClick={() => void syncPuneLiveTraffic()}
                  className="rounded-lg bg-[#00e5ff] px-3 py-1.5 font-mono text-xs font-bold text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
                >
                  {busyTraffic ? 'Syncing…' : 'Sync Live'}
                </button>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-[#bac9cc] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showTomTomLayer}
                  onChange={(e) => setShowTomTomLayer(e.target.checked)}
                  className="accent-[#00e5ff]"
                />
                <span>Overlay TomTom Live Traffic Flow Tiles on 3D Pune Map (requires key)</span>
              </label>

              {lastTrafficSync && (
                <div className="rounded-md tac-subpanel px-3 py-2 font-mono text-[11px] text-[#bac9cc]">
                  <span className="text-[#00e5ff] font-semibold">{lastTrafficSync.label}</span> ·{' '}
                  {lastTrafficSync.congested_edges} congested, {lastTrafficSync.blocked_edges}{' '}
                  blocked
                  {lastTrafficSync.avg_current_speed_kmh !== null && (
                    <span className="text-[#62ff96]">
                      {' '}
                      · Avg speed {lastTrafficSync.avg_current_speed_kmh} km/h
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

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
                    Active Pune Corridor Telemetry
                  </h2>
                  <span className="h-2 w-2 rounded-full bg-[#05e777] animate-pulse" />
                </div>
                {!graph ? (
                  <p className="mt-3 text-xs text-[#bac9cc]">
                    Loading OpenStreetMap Pune road network into C++ engine memory…
                  </p>
                ) : (
                  <div className="mt-4 space-y-4">
                    <div className="space-y-1.5 text-xs">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#849396]">
                        Corridor Speed Tiers
                      </div>
                      <div className="flex justify-between font-mono text-[#dfe1f4]">
                        <span>Bypass &amp; Arterial (≥ 55 km/h)</span>
                        <span className="text-[#00e5ff]">{trafficStats.arterialCount} edges</span>
                      </div>
                      <div className="flex justify-between font-mono text-[#dfe1f4]">
                        <span>City Connector (40–54 km/h)</span>
                        <span>{trafficStats.collectorCount} edges</span>
                      </div>
                      <div className="flex justify-between font-mono text-[#dfe1f4]">
                        <span>Peth / Core (&lt; 40 km/h)</span>
                        <span>{trafficStats.localCount} edges</span>
                      </div>
                    </div>

                    <div className="border-t border-[#3b494c]/40 pt-3 space-y-1.5 text-xs">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#849396] truncate">
                        Route: {srcName} → {dstName}
                      </div>
                      {latestRoute ? (
                        latestRoute.success ? (
                          <>
                            <div className="flex justify-between font-mono text-[#dfe1f4]">
                              <span>Corridor Segments</span>
                              <span>{(latestRoute.path?.length ?? 1) - 1} segments</span>
                            </div>
                            <div className="flex justify-between font-mono text-[#dfe1f4]">
                              <span>Engine Operations</span>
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
                        <p className="text-[#849396]">Computing route…</p>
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
                3D Pune Emergency Map →
              </div>
              <p className="mt-1 text-[11px] text-[#bac9cc]">
                Interactive MapLibre 3D Pune buildings, street routes, and live congestion controls.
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
                Run Dijkstra, A*, D* Lite, BFS baseline, and Floyd-Warshall on Pune routes.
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
                Measure C++17 scaling across synthetic graph sizes (50–10,000 nodes).
              </p>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};
