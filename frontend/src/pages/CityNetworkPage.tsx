import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { MapPickMode } from '../components/CityGraphSVG';
import { PuneMap3D } from '../components/PuneMap3D';
import { useResQ } from '../context/useResQ';
import { api } from '../services';
import { ALGORITHM_META, type Algorithm, type Edge, type PuneSearchCandidate } from '../types/contracts';

const ALGORITHMS: Algorithm[] = ['dijkstra', 'astar', 'dstar_lite', 'bfs', 'floyd_warshall'];

export const CityNetworkPage: React.FC = () => {
  const {
    graph,
    source,
    destination,
    customSource,
    customDestination,
    nearestHospitals,
    quickestHospitalId,
    algorithm,
    latestRoute,
    lastTrafficSync,
    tomtomApiKey,
    showTomTomLayer,
    setTomtomApiKey,
    setShowTomTomLayer,
    busyRoute,
    busyHospitals,
    busyTraffic,
    setSource,
    setDestination,
    selectHospitalDestination,
    selectCustomPuneLocation,
    clearCustomLocation,
    routeEmergencyQuickestHospital,
    setAlgorithm,
    computeRoute,
    syncPuneLiveTraffic,
    loadPuneGraph,
    busyGraph,
  } = useResQ();

  const [pickMode, setPickMode] = useState<MapPickMode>('source');
  const [selectedEdgeId, setSelectedEdgeId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<PuneSearchCandidate[]>([]);
  const [searchingPlace, setSearchingPlace] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState<boolean>(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const selectedEdge: Edge | null = useMemo(() => {
    if (!graph || selectedEdgeId === null) return null;
    return graph.edges.find((e) => e.id === selectedEdgeId) ?? null;
  }, [graph, selectedEdgeId]);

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

  const handlePuneSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchError('Enter at least 2 characters (e.g. FC Road, Baner, Kothrud).');
      return;
    }
    setSearchingPlace(true);
    setSearchError(null);
    try {
      const res = await api.searchPuneLocations(q);
      setSearchResults(res.results);
      if (res.results.length === 0) {
        setSearchError(`No Pune locations found for "${q}". Click anywhere on the map instead.`);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Location search failed.');
    } finally {
      setSearchingPlace(false);
    }
  };

  const handlePickCandidate = async (
    cand: PuneSearchCandidate,
    role: 'source' | 'destination'
  ) => {
    await selectCustomPuneLocation(cand.lat, cand.lon, role, cand.label);
    setSearchResults([]);
    setSearchQuery('');
    setSearchError(null);
    setGpsStatus(null);
  };

  const handleUseMyGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable in this browser. Search or click the Pune map.');
      return;
    }
    setLocatingGps(true);
    setGpsStatus(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        setLocatingGps(false);
        if (latitude < 18.30 || latitude > 18.75 || longitude < 73.65 || longitude > 74.10) {
          setGpsStatus(
            `GPS (${latitude.toFixed(4)}, ${longitude.toFixed(4)}) is outside Pune bounds — search or click any Pune street instead.`
          );
          return;
        }
        await selectCustomPuneLocation(latitude, longitude, 'source', 'My GPS Location');
        setGpsStatus(`GPS locked in Pune (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`);
      },
      (err) => {
        setLocatingGps(false);
        setGpsStatus(err.message || 'Location permission denied. Search or click the Pune map.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  if (!graph || graph.meta?.map_mode === 'country') {
    return (
      <div className="rounded-xl tac-panel p-8 text-center space-y-3">
        <h1 className="font-display text-lg font-bold text-[#dfe1f4]">
          {graph?.meta?.map_mode === 'country'
            ? 'Country Highway (Car) Network Active'
            : 'No Pune Road Network Loaded'}
        </h1>
        <p className="text-xs text-[#bac9cc]">
          Load the verified OpenStreetMap / OSRM Pune City Emergency network (hospitals, nearest ETA
          lookup, and 3D/2D ambulance dispatch) or return to your Country Car route.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={busyGraph}
            onClick={() => void loadPuneGraph()}
            className="rounded-lg bg-[#00e5ff] px-4 py-2 font-mono text-xs font-bold text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
          >
            {busyGraph ? 'Loading Pune Map…' : 'Load Pune City Emergency (Ambulance)'}
          </button>
          {graph?.meta?.map_mode === 'country' ? (
            <Link
              to="/country"
              className="rounded-lg border border-[#38bdf8]/55 bg-[#38bdf8]/15 px-4 py-2 font-mono text-xs font-semibold text-[#7dd3fc] hover:bg-[#38bdf8]/25"
            >
              Back to Country (Car)
            </Link>
          ) : (
            <Link
              to="/"
              className="rounded-lg border border-[#3b494c] bg-[#171b28] px-4 py-2 text-xs text-[#dfe1f4] hover:bg-[#262937]"
            >
              Go to Overview
            </Link>
          )}
        </div>
      </div>
    );
  }

  const isPune = graph.meta?.map_mode === 'pune';
  const roadNameOf = (eid: number) =>
    graph.meta?.edge_meta?.[String(eid)]?.road_name ?? `Edge #${eid}`;

  return (
    <div className="space-y-4">
      {/* Control toolbar */}
      <div className="rounded-xl tac-panel p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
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
                {isPune ? 'My Location (Nearest Node)' : 'Source Node'}
              </span>
              {isPune ? (
                <select
                  value={source}
                  onChange={(e) => setSource(Number(e.target.value))}
                  className="mt-1 block max-w-[210px] rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#05e777] focus:outline-none"
                >
                  {graph.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label} (#{n.id})
                    </option>
                  ))}
                </select>
              ) : (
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
              )}
            </label>

            <label className="block">
              <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#ff3d71]">
                {isPune ? 'Destination Hospital' : 'Destination Node'}
              </span>
              {isPune ? (
                <select
                  value={destination}
                  onChange={(e) => setDestination(Number(e.target.value))}
                  className="mt-1 block max-w-[230px] rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#ff3d71] focus:outline-none"
                >
                  {nearestHospitals.length > 0 && (
                    <optgroup label="Pune Hospitals (Ranked by Live ETA)">
                      {nearestHospitals.map((h) => (
                        <option key={`h-${h.node_id}`} value={h.node_id}>
                          {h.is_quickest ? '★ ' : ''}
                          {h.label}
                          {h.eta_min !== null ? ` · ${h.eta_min.toFixed(1)} min` : ' · Unreachable'}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="All Pune Nodes & Landmarks">
                    {graph.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.label} (#{n.id})
                      </option>
                    ))}
                  </optgroup>
                </select>
              ) : (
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
              )}
            </label>

            <button
              type="button"
              onClick={() => void computeRoute()}
              disabled={busyRoute}
              className="rounded-lg bg-[#00e5ff] px-3.5 py-1.5 font-mono text-xs font-bold text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
            >
              {busyRoute ? 'Computing…' : 'Recompute'}
            </button>

            {isPune && (
              <button
                type="button"
                disabled={busyHospitals || busyRoute}
                onClick={() => void routeEmergencyQuickestHospital()}
                className="rounded-lg bg-gradient-to-r from-[#ff3d71] to-[#ff6b4a] px-3.5 py-1.5 font-mono text-xs font-bold uppercase tracking-wider text-white shadow-[0_0_16px_rgba(255,61,113,0.45)] hover:brightness-110 disabled:opacity-50"
                title="Emergency Dispatch: Find and route to the nearest quickest hospital in Pune"
              >
                {busyHospitals || busyRoute ? 'Dispatching…' : 'Emergency: Quickest Hospital'}
              </button>
            )}
          </div>

          {/* Map click mode */}
          <div className="flex items-center gap-1.5 font-mono">
            <span className="mr-1 text-[11px] text-[#849396]">Map Click Sets:</span>
            {([
              { id: 'source', label: 'My Location' },
              { id: 'destination', label: 'Hospital / Dest' },
              { id: 'inspect', label: 'Inspect' },
            ] as const).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPickMode(m.id)}
                className={`rounded-md border px-2.5 py-1 text-xs transition ${
                  pickMode === m.id
                    ? m.id === 'source'
                      ? 'border-[#05e777]/60 bg-[#05e777]/15 text-[#62ff96]'
                      : m.id === 'destination'
                        ? 'border-[#ff3d71]/60 bg-[#ff3d71]/15 text-[#ffb4ab]'
                        : 'border-[#00e5ff]/60 bg-[#00e5ff]/15 text-[#c3f5ff]'
                    : 'border-[#3b494c]/60 bg-[#0a0e1a] text-[#bac9cc] hover:bg-[#262937]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Give My Current Location + Search Pune + Live TomTom Traffic */}
        {isPune && (
          <div className="space-y-2.5 border-t border-[#3b494c]/35 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* GPS + Any-location Pune search bar */}
              <div className="relative flex-1 min-w-[300px] max-w-2xl">
                <form onSubmit={(e) => void handlePuneSearch(e)} className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={locatingGps || busyHospitals}
                    onClick={handleUseMyGps}
                    className="shrink-0 rounded-md border border-[#05e777]/55 bg-[#05e777]/15 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#62ff96] hover:bg-[#05e777]/25 disabled:opacity-50"
                    title="Use browser GPS location in Pune"
                  >
                    {locatingGps ? 'Locating…' : 'Use My GPS'}
                  </button>
                  <input
                    type="text"
                    placeholder="Enter my current location in Pune (e.g. Baner, Kothrud, FC Road, Hadapsar)…"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      if (searchError) setSearchError(null);
                    }}
                    className="flex-1 min-w-[200px] rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-3 py-1.5 font-mono text-[11px] text-[#dfe1f4] placeholder:text-[#849396] focus:border-[#00e5ff] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={searchingPlace}
                    className="rounded-md border border-[#00e5ff]/50 bg-[#00e5ff]/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-[#c3f5ff] hover:bg-[#00e5ff]/25 disabled:opacity-50"
                  >
                    {searchingPlace ? 'Searching…' : 'Search Pune'}
                  </button>
                </form>

                {gpsStatus && (
                  <div className="mt-1 font-mono text-[10px] text-[#ffe082]">{gpsStatus}</div>
                )}
                {searchError && (
                  <div className="mt-1 font-mono text-[10px] text-[#ffb4ab]">{searchError}</div>
                )}

                {searchResults.length > 0 && (
                  <div className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-[#00e5ff]/40 bg-[#0a0e1a]/95 p-1.5 shadow-xl space-y-1">
                    <div className="flex items-center justify-between px-2 py-0.5 font-mono text-[10px] text-[#849396]">
                      <span>Set as your Current Location to rank nearest Pune hospitals &amp; ETA</span>
                      <button
                        type="button"
                        onClick={() => setSearchResults([])}
                        className="text-[#00e5ff] hover:underline"
                      >
                        Close
                      </button>
                    </div>
                    {searchResults.map((cand, idx) => (
                      <div
                        key={`${cand.lat}-${cand.lon}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-md border border-[#3b494c]/40 bg-[#171b28]/90 px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-mono text-[11px] font-semibold text-[#dfe1f4]">
                            {cand.label}
                          </div>
                          <div className="truncate font-mono text-[10px] text-[#849396]">
                            {cand.area} · Snaps to {cand.snapped_node_label} ({cand.snap_distance_km.toFixed(2)} km)
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px]">
                          <button
                            type="button"
                            onClick={() => void handlePickCandidate(cand, 'source')}
                            className="rounded border border-[#05e777]/60 bg-[#05e777]/20 px-2 py-1 font-semibold text-[#62ff96] hover:bg-[#05e777]/30"
                          >
                            Set My Location
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePickCandidate(cand, 'destination')}
                            className="rounded border border-[#ff3d71]/50 bg-[#ff3d71]/15 px-2 py-1 font-semibold text-[#ffb4ab] hover:bg-[#ff3d71]/25"
                          >
                            Set Dest
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Live TomTom Sync */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  placeholder={
                    graph.meta?.live_tomtom_configured
                      ? 'Env TomTom Key active (override)'
                      : 'TomTom API Key (live Pune flow)'
                  }
                  value={tomtomApiKey}
                  onChange={(e) => setTomtomApiKey(e.target.value)}
                  className="w-52 rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-[11px] text-[#dfe1f4] placeholder:text-[#849396] focus:border-[#00e5ff] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busyTraffic}
                  onClick={() => void syncPuneLiveTraffic()}
                  className="rounded-md border border-[#05e777]/50 bg-[#05e777]/15 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#62ff96] hover:bg-[#05e777]/25 disabled:opacity-50"
                >
                  {busyTraffic ? 'Syncing…' : 'Sync Live TomTom'}
                </button>
                <label className="flex items-center gap-1.5 font-mono text-[11px] text-[#bac9cc] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showTomTomLayer}
                    onChange={(e) => setShowTomTomLayer(e.target.checked)}
                    className="accent-[#00e5ff]"
                  />
                  <span>Flow Layer</span>
                </label>
              </div>
            </div>

            {(customSource || customDestination) && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                {customSource && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#05e777]/45 bg-[#05e777]/10 px-2.5 py-0.5 text-[#62ff96]">
                    Custom Source: {customSource.label} &rarr; {customSource.nearest_node_label} (+
                    {customSource.connector_distance_km.toFixed(2)} km)
                    <button
                      type="button"
                      onClick={() => void clearCustomLocation('source')}
                      className="ml-1 text-[#dfe1f4] hover:text-[#ff8a95]"
                      title="Clear custom source pin"
                    >
                      &times;
                    </button>
                  </span>
                )}
                {customDestination && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3d71]/45 bg-[#ff3d71]/10 px-2.5 py-0.5 text-[#ffb4ab]">
                    Custom Dest: {customDestination.label} &rarr; {customDestination.nearest_node_label} (+
                    {customDestination.connector_distance_km.toFixed(2)} km)
                    <button
                      type="button"
                      onClick={() => void clearCustomLocation('destination')}
                      className="ml-1 text-[#dfe1f4] hover:text-[#ff8a95]"
                      title="Clear custom destination pin"
                    >
                      &times;
                    </button>
                  </span>
                )}
              </div>
            )}
          </div>
        )}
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

      {/* Main Real 3D Pune Map + Live Corridor Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <PuneMap3D
            graph={graph}
            source={source}
            destination={destination}
            vehicleType="ambulance"
            customSource={customSource}
            customDestination={customDestination}
            activePath={latestRoute?.success ? latestRoute.path : null}
            isBaseline={Boolean(latestRoute?.is_baseline)}
            pickMode={pickMode}
            selectedEdgeId={selectedEdgeId}
            tomtomApiKey={tomtomApiKey}
            showTomTomLayer={showTomTomLayer}
            onSelectSource={setSource}
            onSelectDestination={setDestination}
            onSelectCustomPoint={(lat, lon, role, label) =>
              void selectCustomPuneLocation(lat, lon, role, label)
            }
            onSelectEdge={(eid) => setSelectedEdgeId(eid)}
          />
        </div>

        {/* Right nearest hospitals ETA selector + telemetry panel */}
        <div className="xl:col-span-4 space-y-4">
          {/* Nearest Hospitals & ETA Picker */}
          {isPune && (
            <div className="rounded-xl tac-panel p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                    Nearest Pune Hospitals &amp; ETA
                  </h2>
                  <p className="font-mono text-[10px] text-[#849396] truncate">
                    From: {customSource?.label ?? graph.nodes[source]?.label ?? `Node ${source}`}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyHospitals || busyRoute}
                  onClick={() => void routeEmergencyQuickestHospital()}
                  className="shrink-0 rounded-md bg-gradient-to-r from-[#ff3d71] to-[#ff6b4a] px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-white shadow-[0_0_12px_rgba(255,61,113,0.4)] hover:brightness-110 disabled:opacity-50"
                >
                  {busyHospitals ? 'Scanning…' : 'Emergency #1'}
                </button>
              </div>

              {nearestHospitals.length === 0 ? (
                <p className="font-mono text-[11px] text-[#849396]">
                  {busyHospitals ? 'Calculating hospital ETAs…' : 'Pick or search your Pune location to rank hospitals.'}
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                  {nearestHospitals.map((h, idx) => {
                    const isSelected = !customDestination && destination === h.node_id;
                    const isQuickest = h.node_id === quickestHospitalId || h.is_quickest;
                    return (
                      <button
                        key={h.node_id}
                        type="button"
                        disabled={!h.reachable || busyRoute}
                        onClick={() => void selectHospitalDestination(h.node_id)}
                        className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                          isSelected
                            ? 'border-[#00e5ff] bg-[#00e5ff]/12 shadow-[0_0_12px_rgba(0,229,255,0.18)]'
                            : 'border-[#3b494c]/55 tac-subpanel hover:border-[#00e5ff]/55'
                        } disabled:opacity-45`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold text-[#849396]">
                              #{idx + 1}
                            </span>
                            <span className="truncate font-mono text-[11px] font-semibold text-[#dfe1f4]">
                              {h.label}
                            </span>
                          </div>
                          <span
                            className={`shrink-0 font-mono text-xs font-bold tabular-nums ${
                              isQuickest ? 'text-[#62ff96]' : 'text-[#00e5ff]'
                            }`}
                          >
                            {h.eta_min !== null ? `${h.eta_min.toFixed(1)} min` : 'Unreachable'}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px]">
                          <span className="truncate text-[#849396]">
                            {h.area}
                            {h.distance_km !== null ? ` · ${h.distance_km.toFixed(1)} km` : ''}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            {isQuickest && (
                              <span className="rounded bg-[#ff3d71]/25 px-1.5 py-0.5 text-[9px] font-bold text-[#ffb4ab]">
                                QUICKEST
                              </span>
                            )}
                            {isSelected && (
                              <span className="rounded bg-[#00e5ff]/25 px-1.5 py-0.5 text-[9px] font-bold text-[#c3f5ff]">
                                SELECTED
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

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
                    <div className="text-[10px] text-[#849396] uppercase">
                      {customSource || customDestination ? 'Total Est. Time' : 'Travel Time'}
                    </div>
                    <div className="font-display text-base font-bold text-[#00e5ff] tabular-nums">
                      {(
                        (latestRoute.total_cost ?? 0) +
                        (customSource?.connector_duration_min ?? 0) +
                        (customDestination?.connector_duration_min ?? 0)
                      ).toFixed(2)}{' '}
                      min
                    </div>
                  </div>
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">
                      {customSource || customDestination ? 'Total Distance' : 'Distance'}
                    </div>
                    <div className="font-display text-base font-bold text-[#dfe1f4] tabular-nums">
                      {(
                        (latestRoute.path_distance_km ?? 0) +
                        (customSource?.connector_distance_km ?? 0) +
                        (customDestination?.connector_distance_km ?? 0)
                      ).toFixed(2)}{' '}
                      km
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
                      Pune Corridors Along Route (Click to Inspect)
                    </div>
                    <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                      {routeEdges.map((re) => (
                        <button
                          key={re.id}
                          type="button"
                          onClick={() => setSelectedEdgeId(re.id)}
                          title={`${roadNameOf(re.id)} (${re.source}→${re.target})`}
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                            selectedEdgeId === re.id
                              ? 'border-[#00e5ff] bg-[#00e5ff]/20 text-[#c3f5ff]'
                              : 'border-[#3b494c]/60 bg-[#0a0e1a] text-[#bac9cc] hover:border-[#00e5ff]/50'
                          }`}
                        >
                          {roadNameOf(re.id)}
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

          {/* Live TomTom Corridor Inspector */}
          <div className="rounded-xl tac-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                Live Corridor Telemetry
              </h2>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  lastTrafficSync?.source === 'tomtom_live'
                    ? 'bg-[#05e777]/20 text-[#62ff96]'
                    : 'bg-[#00e5ff]/15 text-[#c3f5ff]'
                }`}
              >
                {lastTrafficSync?.source === 'tomtom_live' ? 'TOMTOM LIVE' : 'OSM BASELINE'}
              </span>
            </div>

            {selectedEdge ? (
              <div className="rounded-lg tac-subpanel p-3 font-mono text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#dfe1f4] font-semibold truncate">
                    {roadNameOf(selectedEdge.id)}
                  </span>
                  <span className="shrink-0 rounded bg-[#00e5ff]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#c3f5ff]">
                    {(selectedEdge.speed_kmh / Math.max(1, selectedEdge.congestion_multiplier ?? 1)).toFixed(0)}{' '}
                    km/h
                  </span>
                </div>
                <div className="text-[11px] text-[#bac9cc]">
                  #{selectedEdge.id} ({graph.nodes[selectedEdge.source]?.label ?? selectedEdge.source}{' '}
                  &rarr; {graph.nodes[selectedEdge.target]?.label ?? selectedEdge.target}) &middot;{' '}
                  {selectedEdge.distance_km.toFixed(2)} km
                </div>
                <div className="text-[11px] text-[#849396]">
                  Free-flow {selectedEdge.speed_kmh.toFixed(0)} km/h &middot; Current segment time{' '}
                  <span className="text-[#00e5ff]">
                    {(selectedEdge.travel_time_min * (selectedEdge.congestion_multiplier ?? 1)).toFixed(2)}{' '}
                    min
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#bac9cc]">
                Switch Map Click to &ldquo;inspect&rdquo; and click any corridor along the route.
              </p>
            )}

            <div className="border-t border-[#3b494c]/40 pt-3 flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className="text-[#849396] truncate">
                {lastTrafficSync?.source === 'tomtom_live'
                  ? `Synced ${lastTrafficSync.updated_edges} directional segments`
                  : 'Sync TomTom to pull real-time Pune corridor speeds'}
              </span>
              <button
                type="button"
                disabled={busyTraffic}
                onClick={() => void syncPuneLiveTraffic()}
                className="shrink-0 rounded-md border border-[#05e777]/50 bg-[#05e777]/15 px-2.5 py-1 text-[10px] font-semibold text-[#62ff96] hover:bg-[#05e777]/25 disabled:opacity-50"
              >
                {busyTraffic ? 'Syncing…' : 'Sync Live'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
