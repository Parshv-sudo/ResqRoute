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
    setSource,
    setDestination,
    comparisonResults,
    busyCompare,
    runComparison,
    generateGraph,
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
      <div className="rounded-lg border border-slate-800 bg-[#0d1420] p-8 text-center space-y-3">
        <h1 className="text-base font-semibold text-slate-100">No City Network Loaded</h1>
        <p className="text-xs text-slate-400">
          Generate a city graph first to compare Dijkstra, A*, BFS baseline, and Floyd-Warshall on
          identical source/destination queries.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={busyGraph}
            onClick={() => void generateGraph({ node_count: 100, seed: 42, density: 0.15 })}
            className="rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            {busyGraph ? 'Generating…' : 'Quick Generate (100 Nodes)'}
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

  return (
    <div className="space-y-5">
      {/* Query builder */}
      <div className="rounded-lg border border-slate-800/90 bg-[#0d1420] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-semibold text-slate-100">Algorithm Comparison</h1>
            <p className="text-xs text-slate-400">
              Executes every selected C++17 algorithm on the exact same graph snapshot and{' '}
              <span className="font-mono text-slate-300">
                ({source} → {destination})
              </span>{' '}
              query.
            </p>
          </div>

          <button
            type="button"
            disabled={busyCompare || selected.length === 0}
            onClick={() => void runComparison(selected, source, destination)}
            className="rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            {busyCompare ? 'Running C++ Engine…' : 'Run Selected Algorithms'}
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="text-[10px] font-medium uppercase tracking-wider text-emerald-400">
              Source
            </span>
            <input
              type="number"
              min={0}
              max={graph.node_count - 1}
              value={source}
              onChange={(e) =>
                setSource(Math.min(graph.node_count - 1, Math.max(0, Number(e.target.value) || 0)))
              }
              className="mt-1 block w-24 rounded border border-slate-700 bg-[#070b12] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-[10px] font-medium uppercase tracking-wider text-rose-400">
              Destination
            </span>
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
              className="mt-1 block w-24 rounded border border-slate-700 bg-[#070b12] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 pb-1">
            {ALL_ALGORITHMS.map((alg) => (
              <label
                key={alg}
                className={`inline-flex items-center gap-2 rounded border px-3 py-1.5 text-xs cursor-pointer transition ${
                  selected.includes(alg)
                    ? 'border-cyan-500/40 bg-cyan-500/10 text-slate-100'
                    : 'border-slate-700 bg-slate-900/60 text-slate-400'
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(alg)}
                  onChange={() => toggleAlgorithm(alg)}
                  className="accent-cyan-400"
                />
                <span>{ALGORITHM_META[alg].shortLabel}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Disclaimers */}
        <div className="flex flex-col gap-2">
          {selected.includes('bfs') && (
            <div className="rounded border border-amber-500/35 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
              <span className="font-semibold text-amber-300">Baseline Disclaimer:</span> BFS
              optimises hop count only, NOT weighted travel time. Higher travel cost on BFS is
              expected and highlights why weighted shortest-path algorithms are required.
            </div>
          )}
          {graph.node_count > 300 && selected.includes('floyd_warshall') && (
            <div className="rounded border border-slate-700 bg-slate-900/70 px-3 py-2 text-xs text-slate-300">
              <span className="font-semibold text-cyan-300">Floyd-Warshall Node Guard:</span>{' '}
              Current graph has {graph.node_count} nodes (&gt; 300 limit). The C++ engine will
              refuse Floyd-Warshall cleanly with a structured error.
            </div>
          )}
        </div>
      </div>

      {/* Results table */}
      {comparisonResults.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-800 bg-[#0d1420]/50 p-10 text-center text-xs text-slate-400">
          Click <span className="font-semibold text-cyan-300">Run Selected Algorithms</span> to
          execute the comparison on the C++ engine.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-slate-800/90 bg-[#0d1420]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#090e17] text-[11px] uppercase tracking-wider text-slate-400">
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
              <tbody className="divide-y divide-slate-800/70 font-mono">
                {comparisonResults.map((r) => {
                  const delta =
                    r.success && r.total_cost !== null && optimalWeightedCost !== null
                      ? r.total_cost - optimalWeightedCost
                      : null;

                  return (
                    <tr key={r.algorithm} className="hover:bg-slate-900/40">
                      <td className="px-4 py-3 font-sans">
                        <div className="flex items-center gap-2 font-medium text-slate-100">
                          <span>{ALGORITHM_META[r.algorithm].shortLabel}</span>
                          {r.is_baseline && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-mono text-amber-300">
                              BASELINE
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {ALGORITHM_META[r.algorithm].complexity}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {r.success ? (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                            SUCCESS
                          </span>
                        ) : (
                          <span
                            title={r.error ?? undefined}
                            className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-300"
                          >
                            FAILED
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-cyan-300">
                        {r.total_cost !== null ? r.total_cost.toFixed(3) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {delta === null ? (
                          '—'
                        ) : Math.abs(delta) < 1e-4 ? (
                          <span className="text-emerald-300">Optimal</span>
                        ) : (
                          <span className="text-amber-300">+{delta.toFixed(3)} min</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                        {r.path_distance_km !== null ? r.path_distance_km.toFixed(3) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-200">
                        {r.execution_time_ms.toFixed(4)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-200">
                        {r.visited_nodes.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                        {r.expanded_nodes.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                        {r.operation_count.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-300">
                        {r.memory_bytes !== null ? (r.memory_bytes / 1024).toFixed(2) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-300">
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
                    className="rounded border border-rose-500/35 bg-rose-950/20 px-3 py-2 text-xs text-rose-200"
                  >
                    <span className="font-semibold text-rose-300 mr-1.5">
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
              <div className="rounded-lg border border-slate-800/90 bg-[#0d1420] p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Nodes Explored (Visited vs Popped)
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                      <YAxis stroke="#94a3b8" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0b111c',
                          borderColor: '#334155',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="visited" name="Visited Nodes" fill="#22d3ee" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="expanded" name="Expanded (Popped)" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800/90 bg-[#0d1420] p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-300">
                  C++ Engine Execution Time (ms) &amp; Travel Cost (min)
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                      <YAxis yAxisId="left" stroke="#10b981" fontSize={11} />
                      <YAxis yAxisId="right" orientation="right" stroke="#f59e0b" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0b111c',
                          borderColor: '#334155',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar yAxisId="left" dataKey="time_ms" name="Engine Time (ms)" fill="#10b981" radius={[3, 3, 0, 0]} />
                      <Bar yAxisId="right" dataKey="cost_min" name="Travel Cost (min)" fill="#f59e0b" radius={[3, 3, 0, 0]} />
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
