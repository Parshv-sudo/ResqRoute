import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useResQ } from '../context/useResQ';
import type { Algorithm } from '../types/contracts';

const ALL_ALGORITHMS: Algorithm[] = ['dijkstra', 'astar', 'dstar_lite', 'bfs', 'floyd_warshall'];

const ALGO_COLORS: Record<string, string> = {
  dijkstra: '#00e5ff',
  astar: '#05e777',
  dstar_lite: '#a78bfa',
  bfs: '#ffb300',
  floyd_warshall: '#ff3d71',
};

const ALGO_NAMES: Record<string, string> = {
  dijkstra: 'Dijkstra',
  astar: 'A*',
  dstar_lite: 'D* Lite',
  bfs: 'BFS (Baseline)',
  floyd_warshall: 'Floyd-Warshall',
};

export const BenchmarkAnalyticsPage: React.FC = () => {
  const { benchmarkResult, busyBenchmark, runBenchmark } = useResQ();

  const [selectedAlgs, setSelectedAlgs] = useState<Algorithm[]>([
    'dijkstra',
    'astar',
    'bfs',
    'floyd_warshall',
  ]);
  const [sizesInput, setSizesInput] = useState<string>('50, 100, 200, 300, 500, 1000');
  const [trials, setTrials] = useState<number>(5);
  const [seed, setSeed] = useState<number>(42);
  const [logScaleTime, setLogScaleTime] = useState<boolean>(false);
  const [inputError, setInputError] = useState<string | null>(null);

  const toggleAlg = (alg: Algorithm) => {
    setSelectedAlgs((prev) =>
      prev.includes(alg) ? prev.filter((item) => item !== alg) : [...prev, alg]
    );
  };

  const handleRun = (e: React.FormEvent) => {
    e.preventDefault();
    setInputError(null);
    const parsedSizes = sizesInput
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 2 && n <= 10000);

    if (parsedSizes.length === 0) {
      setInputError('Enter at least one valid integer graph size between 2 and 10000.');
      return;
    }
    if (selectedAlgs.length === 0) {
      setInputError('Select at least one algorithm.');
      return;
    }

    const uniqueSorted = Array.from(new Set(parsedSizes)).sort((a, b) => a - b);
    void runBenchmark({
      algorithms: selectedAlgs,
      graph_sizes: uniqueSorted,
      trials: Math.min(50, Math.max(2, Number(trials) || 5)),
      seed: Number(seed) || 42,
    });
  };

  // Pivot summary rows by node_count for multi-series Recharts LineCharts
  const pivotedData = useMemo(() => {
    if (!benchmarkResult) return [];
    const bySize = new Map<number, Record<string, number>>();
    for (const row of benchmarkResult.summary) {
      const entry = bySize.get(row.node_count) ?? { node_count: row.node_count };
      entry[`${row.algorithm}_time`] = Number(Math.max(row.mean_time_ms, 0.0001).toFixed(4));
      entry[`${row.algorithm}_visited`] = Number(row.mean_visited.toFixed(1));
      entry[`${row.algorithm}_ops`] = Number(row.mean_ops.toFixed(1));
      if (row.mean_memory_bytes !== null) {
        entry[`${row.algorithm}_mem_kb`] = Number((row.mean_memory_bytes / 1024).toFixed(2));
      }
      bySize.set(row.node_count, entry);
    }
    return Array.from(bySize.values()).sort((a, b) => a.node_count - b.node_count);
  }, [benchmarkResult]);

  const activeAlgosInResult = useMemo(() => {
    if (!benchmarkResult) return [];
    return Array.from(new Set(benchmarkResult.summary.map((r) => r.algorithm)));
  }, [benchmarkResult]);

  const downloadCsv = () => {
    if (!benchmarkResult) return;
    const headers = [
      'algorithm',
      'node_count',
      'mean_time_ms',
      'std_time_ms',
      'median_time_ms',
      'mean_visited',
      'mean_ops',
      'mean_memory_bytes',
    ];
    const lines = [
      headers.join(','),
      ...benchmarkResult.summary.map((row) =>
        [
          row.algorithm,
          row.node_count,
          row.mean_time_ms,
          row.std_time_ms,
          row.median_time_ms,
          row.mean_visited,
          row.mean_ops,
          row.mean_memory_bytes ?? '',
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `resqroute_benchmark_${benchmarkResult.request_id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Configuration panel */}
      <form
        onSubmit={handleRun}
        className="rounded-xl tac-panel p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-lg font-bold text-[#dfe1f4]">
              Benchmark Analytics
            </h1>
            <p className="text-xs text-[#bac9cc]">
              Runs real C++17 benchmarks with a discarded warm-up trial and saves CSV + JSON to{' '}
              <span className="font-mono text-[#00e5ff]">benchmarks/results/</span>.
            </p>
          </div>
          <button
            type="submit"
            disabled={busyBenchmark}
            className="rounded-lg bg-[#00e5ff] px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-[#00363d] shadow-glow-cyan hover:bg-[#c3f5ff] disabled:opacity-50"
          >
            {busyBenchmark ? 'Benchmarking C++ Engine…' : 'Run Real Benchmark'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSizesInput('50, 100, 200, 300')}
            className="rounded-md border border-[#3b494c]/60 bg-[#0a0e1a] px-2.5 py-1 font-mono text-[11px] text-[#bac9cc] hover:bg-[#262937] hover:text-[#dfe1f4]"
          >
            Small (FW Focus): 50–300
          </button>
          <button
            type="button"
            onClick={() => setSizesInput('50, 100, 200, 300, 500, 1000')}
            className="rounded-md border border-[#3b494c]/60 bg-[#0a0e1a] px-2.5 py-1 font-mono text-[11px] text-[#bac9cc] hover:bg-[#262937] hover:text-[#dfe1f4]"
          >
            Standard: 50–1000
          </button>
          <button
            type="button"
            onClick={() => setSizesInput('50, 100, 200, 500, 1000, 5000, 10000')}
            className="rounded-md border border-[#3b494c]/60 bg-[#0a0e1a] px-2.5 py-1 font-mono text-[11px] text-[#bac9cc] hover:bg-[#262937] hover:text-[#dfe1f4]"
          >
            Full Scale: 50–10000
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <label className="md:col-span-5 block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
              Graph Sizes (comma-separated)
            </span>
            <input
              type="text"
              value={sizesInput}
              onChange={(e) => setSizesInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
            />
          </label>

          <label className="md:col-span-2 block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
              Trials (2–50)
            </span>
            <input
              type="number"
              min={2}
              max={50}
              value={trials}
              onChange={(e) => setTrials(Number(e.target.value))}
              className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
            />
          </label>

          <label className="md:col-span-2 block">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#bac9cc]">
              Seed
            </span>
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value))}
              className="mt-1 w-full rounded-md border border-[#3b494c]/70 bg-[#0a0e1a] px-2.5 py-1.5 font-mono text-xs text-[#dfe1f4] focus:border-[#00e5ff] focus:outline-none"
            />
          </label>

          <div className="md:col-span-3 flex flex-wrap items-end gap-1.5">
            {ALL_ALGORITHMS.map((alg) => (
              <label
                key={alg}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1.5 font-mono text-[11px] cursor-pointer transition ${
                  selectedAlgs.includes(alg)
                    ? 'border-[#00e5ff]/50 bg-[#00e5ff]/15 text-[#c3f5ff]'
                    : 'border-[#3b494c]/60 bg-[#0a0e1a] text-[#849396] hover:text-[#dfe1f4]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedAlgs.includes(alg)}
                  onChange={() => toggleAlg(alg)}
                  className="accent-[#00e5ff]"
                />
                <span>{ALGO_NAMES[alg]}</span>
              </label>
            ))}
          </div>
        </div>

        <p className="text-[11px] text-[#849396]">
          Note: Floyd-Warshall is automatically skipped for graph sizes &gt; 300 nodes to keep O(V³)
          benchmark execution tractable.
        </p>

        {inputError && (
          <div className="rounded-lg border border-[#ff3d71]/45 bg-[#93000a]/20 px-3 py-2 text-xs text-[#ffb4ab]">
            {inputError}
          </div>
        )}
      </form>

      {/* Empty state or real charts */}
      {!benchmarkResult ? (
        <div className="rounded-xl border border-dashed border-[#3b494c] bg-[#0f131f]/60 p-10 text-center space-y-2">
          <div className="font-display text-sm font-semibold text-[#dfe1f4]">
            No Benchmark Measurements Yet
          </div>
          <p className="text-xs text-[#bac9cc]">
            All charts on this page strictly render live C++ engine outputs (zero fabricated numbers).
            Click <span className="font-mono font-semibold text-[#00e5ff]">Run Real Benchmark</span> above to
            collect measurements.
          </p>
        </div>
      ) : (
        <>
          {/* Machine info & export bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl tac-panel px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-mono text-[#bac9cc]">
              <span className="text-[#849396]">ENV:</span>
              <span className="text-[#dfe1f4]">{String(benchmarkResult.machine_info?.os ?? 'unknown')}</span>
              <span className="text-[#3b494c]">|</span>
              <span>{String(benchmarkResult.machine_info?.architecture ?? '')}</span>
              <span className="text-[#3b494c]">|</span>
              <span>g++ {String(benchmarkResult.machine_info?.compiler ?? 'unknown')}</span>
              <span className="text-[#3b494c]">|</span>
              <span className="text-[#62ff96] font-semibold">
                {String(benchmarkResult.machine_info?.optimization ?? '-O2')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLogScaleTime((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-mono transition ${
                  logScaleTime
                    ? 'border-[#00e5ff]/55 bg-[#00e5ff]/15 text-[#c3f5ff]'
                    : 'border-[#3b494c] bg-[#0a0e1a] text-[#bac9cc]'
                }`}
              >
                Time Y-Axis: {logScaleTime ? 'Log10' : 'Linear'}
              </button>
              <button
                type="button"
                onClick={downloadCsv}
                className="rounded-md border border-[#3b494c] bg-[#0a0e1a] px-3 py-1 font-mono text-[11px] text-[#dfe1f4] hover:bg-[#262937]"
              >
                Export CSV
              </button>
            </div>
          </div>

          {/* 4 Charts */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 1. Time vs Graph Size */}
            <div className="rounded-xl tac-panel p-4">
              <h3 className="mb-3 font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                Mean Execution Time (ms) vs Graph Size
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={pivotedData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#262937" />
                    <XAxis dataKey="node_count" stroke="#bac9cc" fontSize={11} />
                    <YAxis
                      stroke="#bac9cc"
                      fontSize={11}
                      scale={logScaleTime ? 'log' : 'auto'}
                      domain={logScaleTime ? ['auto', 'auto'] : [0, 'auto']}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0a0e1a',
                        borderColor: '#3b494c',
                        color: '#dfe1f4',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {activeAlgosInResult.map((alg) => (
                      <Line
                        key={alg}
                        type="monotone"
                        dataKey={`${alg}_time`}
                        name={ALGO_NAMES[alg] ?? alg}
                        stroke={ALGO_COLORS[alg] ?? '#dfe1f4'}
                        strokeWidth={2.2}
                        dot={{ r: 3 }}
                        connectNulls={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 2. Nodes Explored vs Graph Size */}
            <div className="rounded-xl tac-panel p-4">
              <h3 className="mb-3 font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                Mean Visited Nodes vs Graph Size
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={pivotedData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#262937" />
                    <XAxis dataKey="node_count" stroke="#bac9cc" fontSize={11} />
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
                    {activeAlgosInResult.map((alg) => (
                      <Line
                        key={alg}
                        type="monotone"
                        dataKey={`${alg}_visited`}
                        name={ALGO_NAMES[alg] ?? alg}
                        stroke={ALGO_COLORS[alg] ?? '#dfe1f4'}
                        strokeWidth={2.2}
                        dot={{ r: 3 }}
                        connectNulls={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 3. Peak Estimated Memory vs Graph Size */}
            <div className="rounded-xl tac-panel p-4">
              <h3 className="mb-3 font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                Estimated Peak Memory (KB) vs Graph Size
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={pivotedData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#262937" />
                    <XAxis dataKey="node_count" stroke="#bac9cc" fontSize={11} />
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
                    {activeAlgosInResult.map((alg) => (
                      <Line
                        key={alg}
                        type="monotone"
                        dataKey={`${alg}_mem_kb`}
                        name={ALGO_NAMES[alg] ?? alg}
                        stroke={ALGO_COLORS[alg] ?? '#dfe1f4'}
                        strokeWidth={2.2}
                        dot={{ r: 3 }}
                        connectNulls={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 4. Operations Count vs Graph Size */}
            <div className="rounded-xl tac-panel p-4">
              <h3 className="mb-3 font-display text-xs font-bold uppercase tracking-wider text-[#dfe1f4]">
                Mean Algorithm Operations vs Graph Size
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={pivotedData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#262937" />
                    <XAxis dataKey="node_count" stroke="#bac9cc" fontSize={11} />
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
                    {activeAlgosInResult.map((alg) => (
                      <Line
                        key={alg}
                        type="monotone"
                        dataKey={`${alg}_ops`}
                        name={ALGO_NAMES[alg] ?? alg}
                        stroke={ALGO_COLORS[alg] ?? '#dfe1f4'}
                        strokeWidth={2.2}
                        dot={{ r: 3 }}
                        connectNulls={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Summary Table */}
          <div className="overflow-x-auto rounded-xl tac-panel">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#3b494c]/55 bg-[#0a0e1a] font-mono text-[10px] uppercase tracking-wider text-[#bac9cc]">
                <tr>
                  <th className="px-4 py-3">Algorithm</th>
                  <th className="px-4 py-3 text-right">Nodes</th>
                  <th className="px-4 py-3 text-right">Mean Time (ms)</th>
                  <th className="px-4 py-3 text-right">Std Dev (ms)</th>
                  <th className="px-4 py-3 text-right">Median (ms)</th>
                  <th className="px-4 py-3 text-right">Mean Visited</th>
                  <th className="px-4 py-3 text-right">Mean Ops</th>
                  <th className="px-4 py-3 text-right">Mean Memory (KB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#3b494c]/35 font-mono">
                {benchmarkResult.summary.map((row) => (
                  <tr key={`${row.algorithm}-${row.node_count}`} className="hover:bg-[#262937]/40 transition-colors">
                    <td className="px-4 py-2.5 font-sans font-semibold text-[#dfe1f4]">
                      {ALGO_NAMES[row.algorithm] ?? row.algorithm}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#bac9cc]">
                      {row.node_count}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#00e5ff] font-semibold">
                      {row.mean_time_ms.toFixed(4)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#849396]">
                      {row.std_time_ms.toFixed(4)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#bac9cc]">
                      {row.median_time_ms.toFixed(4)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#bac9cc]">
                      {row.mean_visited.toFixed(1)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#bac9cc]">
                      {row.mean_ops.toFixed(0)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[#bac9cc]">
                      {row.mean_memory_bytes !== null
                        ? (row.mean_memory_bytes / 1024).toFixed(2)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
