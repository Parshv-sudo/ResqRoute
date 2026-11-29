import React from 'react';
import { NavLink } from 'react-router-dom';
import { useResQ } from '../context/useResQ';
import { ALGORITHM_META } from '../types/contracts';

const NAV_ITEMS = [
  { to: '/', label: 'Overview' },
  { to: '/network', label: 'City Network' },
  { to: '/compare', label: 'Algorithm Comparison' },
  { to: '/benchmarks', label: 'Benchmark Analytics' },
  { to: '/dispatch', label: 'Fleet Dispatch' },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { health, healthError, graph, algorithm, actionError, clearError, refreshHealth } = useResQ();

  const statusBadge = healthError
    ? { text: 'BACKEND OFFLINE', cls: 'border-rose-500/40 bg-rose-500/10 text-rose-300', dot: 'bg-rose-400' }
    : health?.engine_available
      ? { text: 'ENGINE ONLINE', cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', dot: 'bg-emerald-400' }
      : { text: 'ENGINE DEGRADED', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300', dot: 'bg-amber-400' };

  return (
    <div className="min-h-screen flex flex-col bg-[#070b12] text-slate-100">
      {/* Top command bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0b111c]/95 backdrop-blur">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            {/* Brand */}
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-md border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 font-mono text-sm font-bold">
                RQ
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold tracking-wide text-slate-100">
                    ResQRoute
                  </span>
                  <span className="rounded border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    DAA Command
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Dynamic Emergency Vehicle Routing &amp; C++17 Benchmarking
                </p>
              </div>
            </div>

            {/* Navigation links */}
            <nav className="flex flex-wrap items-center gap-1">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 border border-transparent'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>

            {/* Telemetry status strip */}
            <div className="flex items-center gap-2 text-[11px] font-mono">
              {graph && (
                <span className="hidden md:inline-flex items-center gap-1.5 rounded border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-slate-300 tabular-nums">
                  <span className="text-slate-500">NET</span>
                  <span>{graph.node_count}V / {graph.edge_count}E</span>
                  <span className="text-slate-600">•</span>
                  <span className="text-cyan-300">{ALGORITHM_META[algorithm].shortLabel}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => void refreshHealth()}
                title="Refresh backend health"
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 transition hover:brightness-110 ${statusBadge.cls}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dot}`} />
                <span>{statusBadge.text}</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Global alerts */}
      {(healthError || actionError) && (
        <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 pt-3">
          <div className="flex items-center justify-between gap-3 rounded-md border border-rose-500/40 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-200">
            <div>
              <span className="font-semibold text-rose-300 mr-2">System Alert:</span>
              <span>{actionError ?? healthError}</span>
            </div>
            {actionError && (
              <button
                type="button"
                onClick={clearError}
                className="rounded border border-rose-500/30 px-2 py-0.5 text-[11px] text-rose-200 hover:bg-rose-500/20"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 py-5">
        {children}
      </main>
    </div>
  );
};
