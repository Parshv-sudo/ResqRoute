import React, { useMemo, useState } from 'react';
import type { MapPickMode } from '../components/CityGraphSVG';
import { PuneMap3D } from '../components/PuneMap3D';
import { useResQ } from '../context/useResQ';
import { api } from '../services';
import {
  ALGORITHM_META,
  type Algorithm,
  type CountryCityCandidate,
  type CountryCityInput,
  type Edge,
} from '../types/contracts';

const ALGORITHMS: Algorithm[] = ['dijkstra', 'astar', 'dstar_lite', 'bfs', 'floyd_warshall'];

function formatDriveDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  const totalMin = Math.round(minutes);
  const hrs = Math.floor(totalMin / 60);
  const rem = totalMin % 60;
  if (hrs <= 0) return `${minutes.toFixed(1)} min`;
  return `${hrs} hr ${rem} min (${totalMin} min)`;
}

export const CountryRoutePage: React.FC = () => {
  const {
    graph,
    source,
    destination,
    algorithm,
    latestRoute,
    countryCities,
    countryHint,
    setCountryHint,
    buildCountryNetwork,
    setSource,
    setDestination,
    setAlgorithm,
    computeRoute,
    busyGraph,
    busyRoute,
  } = useResQ();

  const [draftCities, setDraftCities] = useState<CountryCityInput[]>(() => countryCities);
  const [cityInput, setCityInput] = useState<string>('');
  const [suggestions, setSuggestions] = useState<CountryCityCandidate[]>([]);
  const [searchingCity, setSearchingCity] = useState<boolean>(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState<MapPickMode>('destination');
  const [selectedEdgeId, setSelectedEdgeId] = useState<number | null>(null);

  const isCountryActive = graph?.meta?.map_mode === 'country';

  const routeEdges = useMemo(() => {
    if (!graph || !isCountryActive || !latestRoute?.path || latestRoute.path.length < 2) {
      return [];
    }
    const list: Edge[] = [];
    for (let i = 0; i + 1 < latestRoute.path.length; i++) {
      const u = latestRoute.path[i];
      const v = latestRoute.path[i + 1];
      const match = graph.edges.find((e) => e.source === u && e.target === v && !e.blocked);
      if (match) list.push(match);
    }
    return list;
  }, [graph, isCountryActive, latestRoute]);

  const selectedEdge: Edge | null = useMemo(() => {
    if (!graph || !isCountryActive || selectedEdgeId === null) return null;
    return graph.edges.find((e) => e.id === selectedEdgeId) ?? null;
  }, [graph, isCountryActive, selectedEdgeId]);

  const handleAddCitiesFromText = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const parts = cityInput
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (parts.length === 0) {
      setFormMsg('Enter a city name (at least 2 characters), or multiple comma-separated cities.');
      return;
    }

    const next = [...draftCities];
    for (const p of parts) {
      if (!next.some((c) => c.name.toLowerCase() === p.toLowerCase())) {
        next.push({ name: p });
      }
    }
    setDraftCities(next);
    setCityInput('');
    setSuggestions([]);
    setFormMsg(null);
  };

  const handleLookupSuggestions = async () => {
    const q = cityInput.trim();
    if (q.length < 2) {
      setFormMsg('Type at least 2 letters of a city name to search.');
      return;
    }
    setSearchingCity(true);
    setFormMsg(null);
    try {
      const res = await api.searchCountryCities(q, countryHint);
      setSuggestions(res.results);
      if (res.results.length === 0) {
        setFormMsg(`No city suggestions found for "${q}". You can still click "+ Add City".`);
      }
    } catch (err) {
      setFormMsg(err instanceof Error ? err.message : 'City lookup failed.');
    } finally {
      setSearchingCity(false);
    }
  };

  const handleAddCandidate = (cand: CountryCityCandidate) => {
    if (
      !draftCities.some(
        (c) =>
          c.name.toLowerCase() === cand.name.toLowerCase() ||
          (c.lat !== undefined &&
            c.lon !== undefined &&
            Math.hypot(c.lat - cand.lat, c.lon - cand.lon) < 0.02)
      )
    ) {
      setDraftCities((prev) => [
        ...prev,
        { name: cand.name, lat: cand.lat, lon: cand.lon, area: cand.area },
      ]);
    }
    setCityInput('');
    setSuggestions([]);
    setFormMsg(null);
  };

  const handleRemoveDraftCity = (idx: number) => {
    setDraftCities((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleBuildAndRoute = async () => {
    const pending = cityInput
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const merged = [...draftCities];
    for (const p of pending) {
      if (!merged.some((c) => c.name.toLowerCase() === p.toLowerCase())) {
        merged.push({ name: p });
      }
    }
    if (pending.length > 0) {
      setDraftCities(merged);
      setCityInput('');
      setSuggestions([]);
    }

    if (merged.length < 2) {
      setFormMsg('Please enter at least 2 cities to build your Country Car Highway route.');
      return;
    }
    setFormMsg(null);
    await buildCountryNetwork(merged, countryHint);
  };

  const avgHighwaySpeed = useMemo(() => {
    if (!latestRoute?.success || !latestRoute.total_cost || !latestRoute.path_distance_km) {
      return null;
    }
    if (latestRoute.total_cost <= 0) return null;
    return (latestRoute.path_distance_km / (latestRoute.total_cost / 60.0)).toFixed(1);
  }, [latestRoute]);

  const roadNameOf = (eid: number) =>
    graph?.meta?.edge_meta?.[String(eid)]?.road_name ?? `Highway #${eid}`;

  return (
    <div className="space-y-4">
      {/* Country Car Builder Toolbar */}
      <div className="rounded-xl tac-panel p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-lg font-bold text-[#dfe1f4]">
                Country Highway Car Planner
              </h1>
              <span className="rounded border border-[#38bdf8]/45 bg-[#38bdf8]/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#7dd3fc]">
                Normal Vehicle · Car Mode
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#bac9cc]">
              Enter your own cities across a country (start, intermediate hubs, destination) to
              build an inter-city highway graph and compute shortest car drive routes in C++17.
            </p>
          </div>

          <button
            type="button"
            disabled={busyGraph || draftCities.length + (cityInput.trim().length >= 2 ? 1 : 0) < 2}
            onClick={() => void handleBuildAndRoute()}
            className="shrink-0 rounded-lg bg-[#38bdf8] px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-[#082f49] shadow-[0_0_18px_rgba(56,189,248,0.4)] hover:bg-[#7dd3fc] disabled:opacity-45"
          >
            {busyGraph ? 'Building Highway Graph…' : 'Build & Route Car'}
          </button>
        </div>

        {/* City Entry Controls */}
        <div className="grid grid-cols-1 gap-3 border-t border-[#3b494c]/35 pt-3 lg:grid-cols-12">
          <label className="lg:col-span-3 block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#849396]">
              Country / Region (Optional)
            </span>
            <input
              type="text"
              placeholder="e.g. India, USA, Germany (or blank)"
              value={countryHint}
              onChange={(e) => setCountryHint(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-3 py-1.5 font-mono text-xs text-[#dfe1f4] placeholder:text-[#849396] focus:border-[#38bdf8] focus:outline-none"
            />
          </label>

          <div className="lg:col-span-9">
            <form onSubmit={handleAddCitiesFromText} className="space-y-1">
              <span className="block font-mono text-[10px] font-medium uppercase tracking-wider text-[#7dd3fc]">
                Enter Cities Yourself (one by one or comma-separated)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Type cities e.g. Mumbai, Pune, Nashik, Aurangabad, Nagpur..."
                  value={cityInput}
                  onChange={(e) => {
                    setCityInput(e.target.value);
                    if (formMsg) setFormMsg(null);
                  }}
                  className="flex-1 min-w-[240px] rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-3 py-1.5 font-mono text-xs text-[#dfe1f4] placeholder:text-[#849396] focus:border-[#38bdf8] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-md border border-[#38bdf8]/55 bg-[#38bdf8]/15 px-3 py-1.5 font-mono text-xs font-semibold text-[#7dd3fc] hover:bg-[#38bdf8]/25"
                >
                  + Add City
                </button>
                <button
                  type="button"
                  disabled={searchingCity}
                  onClick={() => void handleLookupSuggestions()}
                  className="rounded-md border border-[#3b494c]/70 bg-[#171b28] px-3 py-1.5 font-mono text-xs text-[#bac9cc] hover:bg-[#262937] disabled:opacity-50"
                >
                  {searchingCity ? 'Finding…' : 'Lookup Match'}
                </button>
                {draftCities.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftCities([]);
                      setSuggestions([]);
                    }}
                    className="rounded-md border border-[#ff3d71]/40 bg-[#ff3d71]/10 px-2.5 py-1.5 font-mono text-xs text-[#ffb4ab] hover:bg-[#ff3d71]/20"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </form>

            {formMsg && (
              <div className="mt-1.5 font-mono text-[11px] text-[#ffe082]">{formMsg}</div>
            )}

            {suggestions.length > 0 && (
              <div className="mt-2 max-h-44 overflow-y-auto rounded-lg border border-[#38bdf8]/40 bg-[#0a0e1a]/95 p-1.5 space-y-1">
                {suggestions.map((cand, i) => (
                  <button
                    key={`${cand.lat}-${cand.lon}-${i}`}
                    type="button"
                    onClick={() => handleAddCandidate(cand)}
                    className="w-full flex items-center justify-between gap-2 rounded-md border border-[#3b494c]/40 bg-[#171b28] px-2.5 py-1.5 text-left font-mono text-xs hover:border-[#38bdf8]"
                  >
                    <span className="truncate text-[#dfe1f4] font-semibold">
                      {cand.name}{' '}
                      <span className="font-normal text-[#849396]">
                        · {cand.area}
                        {cand.country ? `, ${cand.country}` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 text-[#7dd3fc] text-[10px]">+ Add</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Entered City Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#849396]">
            Entered Cities ({draftCities.length}):
          </span>
          {draftCities.length === 0 ? (
            <span className="font-mono text-[11px] text-[#849396]">
              No cities added yet — enter at least 2 cities above to route your car.
            </span>
          ) : (
            draftCities.map((c, idx) => (
              <span
                key={`${c.name}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#38bdf8]/45 bg-[#38bdf8]/10 px-2.5 py-0.5 font-mono text-[11px] text-[#bae6fd]"
              >
                <span className="text-[10px] text-[#38bdf8] font-bold">#{idx + 1}</span>
                <span>{c.name}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveDraftCity(idx)}
                  className="ml-0.5 text-[#849396] hover:text-[#ff8a95]"
                  title="Remove city"
                >
                  &times;
                </button>
              </span>
            ))
          )}
        </div>

        {/* Active Country Route Controls */}
        {isCountryActive && graph && (
          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[#3b494c]/35 pt-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
                  Algorithm
                </span>
                <select
                  value={algorithm}
                  onChange={(e) => setAlgorithm(e.target.value as Algorithm)}
                  className="mt-1 block rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 text-xs text-[#dfe1f4] focus:border-[#38bdf8] focus:outline-none"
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
                  Origin City
                </span>
                <select
                  value={source}
                  onChange={(e) => setSource(Number(e.target.value))}
                  className="mt-1 block max-w-[200px] rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#05e777] focus:outline-none"
                >
                  {graph.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => {
                  const prevSrc = source;
                  setSource(destination);
                  setDestination(prevSrc);
                }}
                className="rounded-md border border-[#3b494c]/70 bg-[#171b28] px-2.5 py-1.5 font-mono text-xs text-[#bac9cc] hover:bg-[#262937]"
                title="Swap Origin and Destination cities"
              >
                &harr; Swap
              </button>

              <label className="block">
                <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#ff3d71]">
                  Destination City
                </span>
                <select
                  value={destination}
                  onChange={(e) => setDestination(Number(e.target.value))}
                  className="mt-1 block max-w-[200px] rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#ff3d71] focus:outline-none"
                >
                  {graph.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                disabled={busyRoute}
                onClick={() => void computeRoute()}
                className="rounded-lg bg-[#00e5ff] px-3.5 py-1.5 font-mono text-xs font-bold text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
              >
                {busyRoute ? 'Routing…' : 'Compute Car Route'}
              </button>
            </div>

            <div className="flex items-center gap-1.5 font-mono">
              <span className="mr-1 text-[11px] text-[#849396]">City Click Sets:</span>
              {([
                { id: 'source', label: 'Origin' },
                { id: 'destination', label: 'Destination' },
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
                          : 'border-[#38bdf8]/60 bg-[#38bdf8]/15 text-[#7dd3fc]'
                      : 'border-[#3b494c]/60 bg-[#0a0e1a] text-[#bac9cc] hover:bg-[#262937]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Country Highway Map + Car Telemetry */}
      {!isCountryActive || !graph ? (
        <div className="rounded-xl tac-panel p-10 text-center space-y-2.5">
          <h2 className="font-display text-base font-bold text-[#dfe1f4]">
            Ready for Your Inter-City Car Network
          </h2>
          <p className="mx-auto max-w-xl text-xs text-[#bac9cc]">
            Type cities you want to connect above (for example: <span className="font-mono text-[#7dd3fc]">Mumbai, Pune, Nashik, Aurangabad, Nagpur</span> or <span className="font-mono text-[#7dd3fc]">Delhi, Jaipur, Agra, Lucknow</span>), then click{' '}
            <span className="font-mono font-semibold text-[#38bdf8]">Build &amp; Route Car</span> to visualize your country highway network on the 2D/3D map with a passenger car.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <PuneMap3D
              graph={graph}
              source={source}
              destination={destination}
              vehicleType="car"
              activePath={latestRoute?.success ? latestRoute.path : null}
              isBaseline={Boolean(latestRoute?.is_baseline)}
              pickMode={pickMode}
              selectedEdgeId={selectedEdgeId}
              onSelectSource={setSource}
              onSelectDestination={setDestination}
              onSelectEdge={(eid) => setSelectedEdgeId(eid)}
            />
          </div>

          <div className="xl:col-span-4 space-y-4">
            {/* Car Route Summary */}
            <div className="rounded-xl tac-panel p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                  Car Highway Telemetry
                </h2>
                {busyRoute && (
                  <span className="font-mono text-[10px] text-[#38bdf8] animate-pulse">
                    COMPUTING…
                  </span>
                )}
              </div>

              {latestRoute && latestRoute.success ? (
                <>
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                    <div className="rounded-lg tac-subpanel p-2.5 col-span-2">
                      <div className="text-[10px] text-[#849396] uppercase">Est. Car Drive Time</div>
                      <div className="font-display text-base font-bold text-[#38bdf8] tabular-nums">
                        {formatDriveDuration(latestRoute.total_cost)}
                      </div>
                    </div>
                    <div className="rounded-lg tac-subpanel p-2.5">
                      <div className="text-[10px] text-[#849396] uppercase">Highway Distance</div>
                      <div className="font-display text-base font-bold text-[#dfe1f4] tabular-nums">
                        {latestRoute.path_distance_km?.toFixed(1)} km
                      </div>
                    </div>
                    <div className="rounded-lg tac-subpanel p-2.5">
                      <div className="text-[10px] text-[#849396] uppercase">Avg Speed</div>
                      <div className="font-display text-base font-bold text-[#62ff96] tabular-nums">
                        {avgHighwaySpeed ? `${avgHighwaySpeed} km/h` : '—'}
                      </div>
                    </div>
                    <div className="rounded-lg tac-subpanel p-2.5">
                      <div className="text-[10px] text-[#849396] uppercase">C++ Solver Time</div>
                      <div className="text-sm font-semibold text-[#dfe1f4] tabular-nums">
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
                    <div className="space-y-1.5 pt-1 border-t border-[#3b494c]/35">
                      <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#849396]">
                        Highway Legs Along Car Route
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                        {routeEdges.map((edge, idx) => (
                          <button
                            key={edge.id}
                            type="button"
                            onClick={() => setSelectedEdgeId(edge.id)}
                            className={`w-full rounded-md border px-2.5 py-1.5 text-left font-mono text-[11px] transition ${
                              selectedEdgeId === edge.id
                                ? 'border-[#38bdf8] bg-[#38bdf8]/12'
                                : 'border-[#3b494c]/50 tac-subpanel hover:border-[#38bdf8]/55'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[#dfe1f4] font-semibold">
                              <span className="truncate">
                                #{idx + 1} {graph.nodes[edge.source]?.label} &rarr;{' '}
                                {graph.nodes[edge.target]?.label}
                              </span>
                              <span className="shrink-0 text-[#7dd3fc]">
                                {formatDriveDuration(edge.travel_time_min)}
                              </span>
                            </div>
                            <div className="text-[10px] text-[#849396]">
                              {edge.distance_km.toFixed(1)} km &middot; {edge.speed_kmh.toFixed(0)} km/h
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-[#ff8a95]">
                  {latestRoute?.error ?? 'Select Origin and Destination cities to compute route.'}
                </p>
              )}
            </div>

            {selectedEdge && (
              <div className="rounded-xl tac-panel p-4 space-y-2 font-mono text-xs">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#849396]">
                  Selected Highway Corridor
                </div>
                <div className="text-[#dfe1f4] font-semibold">{roadNameOf(selectedEdge.id)}</div>
                <div className="text-[11px] text-[#bac9cc]">
                  {selectedEdge.distance_km.toFixed(1)} km @ {selectedEdge.speed_kmh.toFixed(0)} km/h
                  &middot; {formatDriveDuration(selectedEdge.travel_time_min)}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
