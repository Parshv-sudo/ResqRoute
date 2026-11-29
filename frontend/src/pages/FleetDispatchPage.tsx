import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CityGraphSVG,
  type ExtraRouteOverlay,
  type NodeBadgeMarker,
} from '../components/CityGraphSVG';
import { useResQ } from '../context/useResQ';
import type { DispatchAlgorithm, DispatchStrategy } from '../types/contracts';

const ROUTE_COLORS = ['#00e5ff', '#05e777', '#a78bfa', '#ffb300', '#38bdf8', '#ff3d71'];

function parseNodeList(raw: string, maxNode: number): number[] {
  const parts = raw
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= maxNode);
  return parts.slice(0, 10);
}

export const FleetDispatchPage: React.FC = () => {
  const { graph, dispatchResult, busyDispatch, runDispatch, generateGraph, busyGraph } = useResQ();

  const [ambulancesInput, setAmbulancesInput] = useState<string>('0, 9, 90');
  const [incidentsInput, setIncidentsInput] = useState<string>('44, 77, 99');
  const [alg, setAlg] = useState<DispatchAlgorithm>('astar');
  const [strategy, setStrategy] = useState<DispatchStrategy>('optimal');
  const [formError, setFormError] = useState<string | null>(null);

  const ambulanceNodes = useMemo(
    () => (graph ? parseNodeList(ambulancesInput, graph.node_count - 1) : []),
    [ambulancesInput, graph]
  );
  const incidentNodes = useMemo(
    () => (graph ? parseNodeList(incidentsInput, graph.node_count - 1) : []),
    [incidentsInput, graph]
  );

  const overlays: ExtraRouteOverlay[] = useMemo(() => {
    if (!dispatchResult?.success) return [];
    return dispatchResult.assignments
      .filter((a) => a.reachable && a.path && a.path.length >= 2)
      .map((a, idx) => ({
        path: a.path as number[],
        color: ROUTE_COLORS[idx % ROUTE_COLORS.length],
        label: `AMB ${a.ambulance_node} → INC ${a.incident_node}`,
      }));
  }, [dispatchResult]);

  const badges: NodeBadgeMarker[] = useMemo(() => {
    const list: NodeBadgeMarker[] = [];
    for (const a of ambulanceNodes) {
      list.push({ nodeId: a, label: 'AMB', color: '#05e777' });
    }
    for (const i of incidentNodes) {
      list.push({ nodeId: i, label: 'INC', color: '#ff3d71' });
    }
    return list;
  }, [ambulanceNodes, incidentNodes]);

  if (!graph) {
    return (
      <div className="rounded-xl tac-panel p-8 text-center space-y-3">
        <h1 className="font-display text-lg font-bold text-[#dfe1f4]">No City Network Loaded</h1>
        <p className="text-xs text-[#bac9cc]">
          Generate a city graph first to run C++17 Multi-Ambulance Fleet Dispatch.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={busyGraph}
            onClick={() => void generateGraph({ node_count: 100, seed: 42, density: 0.15 })}
            className="rounded-lg bg-[#00e5ff] px-4 py-2 font-mono text-xs font-bold text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff]"
          >
            {busyGraph ? 'Generating…' : 'Quick Generate (100 Nodes)'}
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

  const handleAssign = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (ambulanceNodes.length === 0 || incidentNodes.length === 0) {
      setFormError(`Enter valid node IDs in [0, ${graph.node_count - 1}] for ambulances and incidents.`);
      return;
    }
    void runDispatch({
      ambulance_nodes: ambulanceNodes,
      incident_nodes: incidentNodes,
      algorithm: alg,
      strategy,
    });
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleAssign} className="rounded-xl tac-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-lg font-bold text-[#dfe1f4]">
              Multi-Ambulance Fleet Dispatch
            </h1>
            <p className="text-xs text-[#bac9cc]">
              Computes optimal routes in C++17 and matches ambulances to incidents via{' '}
              <span className="font-mono text-[#00e5ff]">Bitmask DP O(I·2^A)</span> or Greedy nearest.
            </p>
          </div>
          <button
            type="submit"
            disabled={busyDispatch}
            className="rounded-lg bg-[#00e5ff] px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
          >
            {busyDispatch ? 'Assigning Fleet…' : 'Assign Ambulances'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <label className="md:col-span-4 block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#62ff96]">
              Ambulance Station Nodes (max 10)
            </span>
            <input
              type="text"
              value={ambulancesInput}
              onChange={(e) => setAmbulancesInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#05e777] focus:outline-none"
            />
          </label>

          <label className="md:col-span-4 block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#ff3d71]">
              Emergency Incident Nodes (max 10)
            </span>
            <input
              type="text"
              value={incidentsInput}
              onChange={(e) => setIncidentsInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#ff3d71] focus:outline-none"
            />
          </label>

          <label className="md:col-span-2 block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
              Path Algorithm
            </span>
            <select
              value={alg}
              onChange={(e) => setAlg(e.target.value as DispatchAlgorithm)}
              className="mt-1 block w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 text-xs text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
            >
              <option value="astar">A* Search</option>
              <option value="dijkstra">Dijkstra</option>
              <option value="dstar_lite">D* Lite</option>
            </select>
          </label>

          <label className="md:col-span-2 block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
              Matching Strategy
            </span>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as DispatchStrategy)}
              className="mt-1 block w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 text-xs text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
            >
              <option value="optimal">Optimal (Bitmask DP)</option>
              <option value="greedy">Greedy Nearest</option>
            </select>
          </label>
        </div>

        {formError && (
          <div className="rounded-lg border border-[#ff3d71]/45 bg-[#93000a]/20 px-3 py-2 text-xs text-[#ffb4ab]">
            {formError}
          </div>
        )}
      </form>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <CityGraphSVG
            graph={graph}
            source={0}
            destination={0}
            activePath={null}
            extraRoutes={overlays}
            badgeMarkers={badges}
            hideSingleEndpoints={true}
            pickMode="inspect"
            selectedEdgeId={null}
            onSelectSource={() => undefined}
            onSelectDestination={() => undefined}
            onSelectEdge={() => undefined}
          />
        </div>

        <div className="xl:col-span-4 space-y-4">
          <div className="rounded-xl tac-panel p-4 space-y-3">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
              Dispatch Summary
            </h2>

            {!dispatchResult ? (
              <p className="text-xs text-[#bac9cc]">
                Click <span className="font-mono font-semibold text-[#00e5ff]">Assign Ambulances</span> to
                compute optimal fleet routes on the current live traffic network.
              </p>
            ) : !dispatchResult.success ? (
              <div className="rounded-lg border border-[#ff3d71]/45 bg-[#93000a]/25 p-3 text-xs text-[#ffb4ab]">
                {dispatchResult.error ?? 'Dispatch failed.'}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">Total Fleet Time</div>
                    <div className="font-display text-base font-bold text-[#00e5ff] tabular-nums">
                      {dispatchResult.total_response_time_min?.toFixed(2)} min
                    </div>
                  </div>
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">Max Response Time</div>
                    <div className="font-display text-base font-bold text-[#dfe1f4] tabular-nums">
                      {dispatchResult.max_response_time_min?.toFixed(2)} min
                    </div>
                  </div>
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">Strategy</div>
                    <div className="text-xs font-bold uppercase text-[#62ff96]">
                      {dispatchResult.strategy}
                    </div>
                  </div>
                  <div className="rounded-lg tac-subpanel p-2.5">
                    <div className="text-[10px] text-[#849396] uppercase">C++ Solver Time</div>
                    <div className="text-xs font-semibold text-[#dfe1f4] tabular-nums">
                      {dispatchResult.execution_time_ms.toFixed(3)} ms
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#849396]">
                    Assignments ({dispatchResult.assignments.length})
                  </div>
                  {dispatchResult.assignments.map((a, idx) => (
                    <div
                      key={`${a.ambulance_node}-${a.incident_node}-${idx}`}
                      className="rounded-lg tac-subpanel p-2.5 font-mono text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2 font-semibold text-[#dfe1f4]">
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: ROUTE_COLORS[idx % ROUTE_COLORS.length] }}
                          />
                          AMB {a.ambulance_node} → INC {a.incident_node}
                        </span>
                        <span className="text-[#00e5ff] font-semibold">
                          {a.total_cost?.toFixed(2)} min
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-[#849396]">
                        {a.path_distance_km?.toFixed(2)} km · {(a.path?.length ?? 1) - 1} hops
                      </div>
                    </div>
                  ))}
                </div>

                {dispatchResult.unassigned_incidents.length > 0 && (
                  <div className="rounded-lg border border-[#ffb300]/45 bg-[#ffb300]/10 p-2.5 text-xs text-[#ffe082]">
                    Unassigned Incidents:{' '}
                    <span className="font-mono">
                      {dispatchResult.unassigned_incidents.join(', ')}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
