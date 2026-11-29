import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useResQ } from '../context/useResQ';
import { ALGORITHM_META, type Algorithm } from '../types/contracts';

const ALL_ALGORITHMS: Algorithm[] = ['dijkstra', 'astar', 'dstar_lite', 'bfs', 'floyd_warshall'];

export const AlgorithmComparisonPage: React.FC = () => {
  const {
    graph,
    source,
    destination,
    customSource,
    customDestination,
    setSource,
    setDestination,
    comparisonResults,
    busyCompare,
    runComparison,
    loadPuneGraph,
    busyGraph,
  } = useResQ();

  const [selected, setSelected] = useState<Algorithm[]>([
    'dijkstra',
    'astar',
    'dstar_lite',
    'bfs',
    'floyd_warshall',
  ]);

  const toggleAlgorithm = (alg: Algorithm) => {
    setSelected((prev) =>
      prev.includes(alg) ? prev.filter((item) => item !== alg) : [...prev, alg]
    );
  };

  const optimalWeightedCost = useMemo(() => {
    const weighted = comparisonResults.filter(
      (r) => r.success && r.total_cost !== null && r.algorithm !== 'bfs'
    );
    if (weighted.length === 0) return null;
    return Math.min(...weighted.map((r) => r.total_cost as number));
  }, [comparisonResults]);

  const chartData = useMemo(() => {
    return comparisonResults
      .filter((r) => r.success)
      .map((r) => ({
        name: ALGORITHM_META[r.algorithm].shortLabel,
        visited: r.visited_nodes,
        expanded: r.expanded_nodes,
        time_ms: Number(r.execution_time_ms.toFixed(4)),
        cost_min: r.total_cost !== null ? Number(r.total_cost.toFixed(3)) : 0,
      }));
  }, [comparisonResults]);

  if (!graph) {
    return (
      <div className="rounded-xl tac-panel p-8 text-center space-y-3">
        <h1 className="font-display text-lg font-bold text-[#dfe1f4]">No Pune Road Network Loaded</h1>
        <p className="text-xs text-[#bac9cc]">
          Load the Pune city network first to compare Dijkstra, A*, D* Lite, BFS baseline, and
          Floyd-Warshall on identical Pune hospital &amp; corridor queries.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={busyGraph}
            onClick={() => void loadPuneGraph()}
            className="rounded-lg bg-[#00e5ff] px-4 py-2 font-mono text-xs font-bold text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff]"
          >
            {busyGraph ? 'Loading Pune Map…' : 'Load Real Pune 3D Map'}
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

  const isPune = graph.meta?.map_mode === 'pune';
  const nodeSrcLabel = graph.nodes[source]?.label ?? `Node ${source}`;
  const nodeDstLabel = graph.nodes[destination]?.label ?? `Node ${destination}`;
  const srcLabel = customSource?.label ?? nodeSrcLabel;
  const dstLabel = customDestination?.label ?? nodeDstLabel;

  return (
    <div className="space-y-5">
      {/* Query builder */}
      <div className="rounded-xl tac-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-lg font-bold text-[#dfe1f4]">
              Algorithm Comparison Matrix
            </h1>
            <p className="text-xs text-[#bac9cc]">
              Executes every selected C++17 algorithm on the exact same graph snapshot and{' '}
              <span className="font-mono text-[#00e5ff]">
                ({srcLabel} → {dstLabel})
              </span>{' '}
              query.
              {(customSource || customDestination) && (
                <span className="ml-1.5 text-[#849396]">
                  [C++ snapped query: {nodeSrcLabel} → {nodeDstLabel}]
                </span>
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={busyCompare || selected.length === 0}
            onClick={() => void runComparison(selected, source, destination)}
            className="rounded-lg bg-[#00e5ff] px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
          >
            {busyCompare ? 'Running C++ Engine…' : 'Run Selected Algorithms'}
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#62ff96]">
              Source {isPune ? 'Landmark' : ''}
            </span>
            {isPune ? (
              <select
                value={source}
                onChange={(e) => setSource(Number(e.target.value))}
                className="mt-1 block max-w-[220px] rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#05e777] focus:outline-none"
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
                onChange={(e) =>
                  setSource(Math.min(graph.node_count - 1, Math.max(0, Number(e.target.value) || 0)))
                }
                className="mt-1 block w-24 rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#05e777] focus:outline-none"
              />
            )}
          </label>

          <label className="block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#ff3d71]">
              Destination {isPune ? 'Landmark' : ''}
            </span>
            {isPune ? (
              <select
                value={destination}
                onChange={(e) => setDestination(Number(e.target.value))}
                className="mt-1 block max-w-[220px] rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#ff3d71] focus:outline-none"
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
                value={destination}
                onChange={(e) =>
                  setDestination(
                    Math.min(graph.node_count - 1, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="mt-1 block w-24 rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#ff3d71] focus:outline-none"
              />
            )}
          </label>

          <div className="flex flex-wrap items-center gap-2 pb-1">
            {ALL_ALGORITHMS.map((alg) => (
              <label
                key={alg}
                className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 font-mono text-xs cursor-pointer transition ${
                  selected.includes(alg)
                    ? 'border-[#00e5ff]/50 bg-[#00e5ff]/15 text-[#c3f5ff]'
                    : 'border-[#3b494c]/60 bg-[#0a0e1a] text-[#849396] hover:text-[#dfe1f4]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(alg)}
                  onChange={() => toggleAlgorithm(alg)}
                  className="accent-[#00e5ff]"
                />
                <span>{ALGORITHM_META[alg].shortLabel}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Disclaimers */}
        <div className="flex flex-col gap-2">
          {selected.includes('bfs') && (
            <div className="rounded-lg border border-[#ffb300]/45 bg-[#ffb300]/10 px-3.5 py-2 text-xs text-[#ffe082]">
              <span className="font-mono font-bold text-[#ffb300]">BASELINE DISCLAIMER:</span> BFS
              optimises hop count only, NOT weighted travel time. Higher travel cost on BFS is
              expected and highlights why weighted shortest-path algorithms are required.
            </div>
          )}
          {graph.node_count > 300 && selected.includes('floyd_warshall') && (
            <div className="rounded-lg border border-[#3b494c]/70 bg-[#0a0e1a] px-3.5 py-2 text-xs text-[#bac9cc]">
              <span className="font-mono font-semibold text-[#00e5ff]">
                Floyd-Warshall Node Guard:
              </span>{' '}
              Current graph has {graph.node_count} nodes (&gt; 300 limit). The C++ engine will
              refuse Floyd-Warshall cleanly with a structured error.
            </div>
          )}
        </div>
      </div>

      {/* Results table */}
      {comparisonResults.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#3b494c] bg-[#0f131f]/60 p-10 text-center text-xs text-[#bac9cc]">
          Click <span className="font-mono font-semibold text-[#00e5ff]">Run Selected Algorithms</span> to
          execute the comparison on the C++ engine.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl tac-panel">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#3b494c]/55 bg-[#0a0e1a] font-mono text-[10px] uppercase tracking-wider text-[#bac9cc]">
                <tr>
                  <th className="px-4 py-3">Algorithm</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Travel Cost (min)</th>
                  <th className="px-4 py-3 text-right">vs Optimal</th>
                  <th className="px-4 py-3 text-right">Distance (km)</th>
                  <th className="px-4 py-3 text-right">C++ Time (ms)</th>
                  <th className="px-4 py-3 text-right">Visited</th>
                  <th className="px-4 py-3 text-right">Expanded</th>
                  <th className="px-4 py-3 text-right">Operations</th>
                  <th className="px-4 py-3 text-right">Memory (KB)</th>
                  <th className="px-4 py-3 text-right">Hops</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#3b494c]/35 font-mono">
                {comparisonResults.map((r) => {
                  const delta =
                    r.success && r.total_cost !== null && optimalWeightedCost !== null
                      ? r.total_cost - optimalWeightedCost
                      : null;

                  return (
                    <tr key={r.algorithm} className="hover:bg-[#262937]/40 transition-colors">
                      <td className="px-4 py-3 font-sans">
                        <div className="flex items-center gap-2 font-semibold text-[#dfe1f4]">
                          <span>{ALGORITHM_META[r.algorithm].shortLabel}</span>
                          {r.is_baseline && (
                            <span className="rounded bg-[#ffb300]/20 px-1.5 py-0.5 text-[10px] font-mono text-[#ffb300]">
                              BASELINE
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-[#849396]">
                          {ALGORITHM_META[r.algorithm].complexity}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {r.success ? (
                          <span className="rounded bg-[#05e777]/15 px-2 py-0.5 text-[10px] font-semibold text-[#62ff96]">
                            SUCCESS
                          </span>
                        ) : (
                          <span
                            title={r.error ?? undefined}
                            className="rounded bg-[#ff3d71]/15 px-2 py-0.5 text-[10px] font-semibold text-[#ffb4ab]"
                          >
                            FAILED
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#00e5ff] font-semibold">
                        {r.total_cost !== null ? r.total_cost.toFixed(3) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {delta === null ? (
                          '—'
                        ) : Math.abs(delta) < 1e-4 ? (
                          <span className="text-[#62ff96] font-semibold">Optimal</span>
                        ) : (
                          <span className="text-[#ffb300]">+{delta.toFixed(3)} min</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#dfe1f4]">
                        {r.path_distance_km !== null ? r.path_distance_km.toFixed(3) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#dfe1f4]">
                        {r.execution_time_ms.toFixed(4)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#dfe1f4]">
                        {r.visited_nodes.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#bac9cc]">
                        {r.expanded_nodes.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#bac9cc]">
                        {r.operation_count.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#bac9cc]">
                        {r.memory_bytes !== null ? (r.memory_bytes / 1024).toFixed(2) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#bac9cc]">
                        {r.path ? Math.max(0, r.path.length - 1) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Error details if any algorithm failed */}
          {comparisonResults.some((r) => !r.success && r.error) && (
            <div className="space-y-1.5">
              {comparisonResults
                .filter((r) => !r.success && r.error)
                .map((r) => (
                  <div
                    key={`err-${r.algorithm}`}
                    className="rounded-lg border border-[#ff3d71]/40 bg-[#93000a]/20 px-3 py-2 text-xs text-[#ffb4ab]"
                  >
                    <span className="font-mono font-bold text-[#ff3d71] mr-1.5">
                      {ALGORITHM_META[r.algorithm].shortLabel}:
                    </span>
                    {r.error}
                  </div>
                ))}
            </div>
          )}

          {/* Visual charts */}
          {chartData.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl tac-panel p-4">
                <h3 className="mb-3 font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                  Nodes Explored (Visited vs Popped)
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#262937" />
                      <XAxis dataKey="name" stroke="#bac9cc" fontSize={11} />
                      <YAxis stroke="#bac9cc" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0a0e1a',
                          borderColor: '#3b494c',
                          color: '#dfe1f4',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="visited" name="Visited Nodes" fill="#00e5ff" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expanded" name="Expanded (Popped)" fill="#a78bfa" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl tac-panel p-4">
                <h3 className="mb-3 font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                  C++ Engine Execution Time (ms) &amp; Travel Cost (min)
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#262937" />
                      <XAxis dataKey="name" stroke="#bac9cc" fontSize={11} />
                      <YAxis yAxisId="left" stroke="#05e777" fontSize={11} />
                      <YAxis yAxisId="right" orientation="right" stroke="#ffb300" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0a0e1a',
                          borderColor: '#3b494c',
                          color: '#dfe1f4',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar yAxisId="left" dataKey="time_ms" name="Engine Time (ms)" fill="#05e777" radius={[4, 4, 0, 0]} />
                      <Bar yAxisId="right" dataKey="cost_min" name="Travel Cost (min)" fill="#ffb300" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
