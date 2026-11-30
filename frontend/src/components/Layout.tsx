import React, { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import gsap from 'gsap';
import { useResQ } from '../context/useResQ';
import { ALGORITHM_META } from '../types/contracts';

const NAV_ITEMS = [
  { to: '/', label: 'Overview' },
  { to: '/network', label: 'City (Ambulance)' },
  { to: '/country', label: 'Country (Car)' },
  { to: '/compare', label: 'Algorithm Comparison' },
  { to: '/benchmarks', label: 'Benchmark Analytics' },
  { to: '/dispatch', label: 'Fleet Dispatch' },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { health, healthError, graph, algorithm, actionError, clearError, refreshHealth } = useResQ();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!mainRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        mainRef.current,
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: 0.42, ease: 'power3.out', clearProps: 'transform' }
      );
    }, mainRef);
    return () => ctx.revert();
  }, [location.pathname]);

  const statusBadge = healthError
    ? {
        text: 'BACKEND OFFLINE',
        cls: 'border-[#ff3d71]/45 bg-[#ff3d71]/10 text-[#ffb4ab]',
        dot: 'bg-[#ff3d71]',
      }
    : health?.engine_available
      ? {
          text: 'ENGINE ONLINE',
          cls: 'border-[#05e777]/40 bg-[#05e777]/10 text-[#62ff96]',
          dot: 'bg-[#05e777]',
        }
      : {
          text: 'ENGINE DEGRADED',
          cls: 'border-[#ffb300]/40 bg-[#ffb300]/10 text-[#ffb300]',
          dot: 'bg-[#ffb300]',
        };

  return (
    <div className="min-h-screen flex flex-col bg-[#050814] bg-tactical-grid text-[#dfe1f4]">
      {/* Stitch Tactical Obsidian Command Header */}
      <header className="sticky top-0 z-30 border-b border-[#3b494c]/45 bg-[#0a0e1a]/90 backdrop-blur-xl shadow-[0_8px_32px_rgba(0,0,0,0.65)]">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            {/* Brand Mark */}
            <div className="flex items-center gap-3">
              <div className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#00e5ff]/50 bg-[#00e5ff]/10 shadow-glow-cyan">
                <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#00e5ff]" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" />
                  <polyline points="3,7 12,12 21,7" />
                  <line x1="12" y1="12" x2="12" y2="22" />
                </svg>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-base font-bold tracking-wider uppercase text-[#c3f5ff]">
                    ResQRoute
                  </span>
                  <span className="rounded border border-[#3b494c]/70 bg-[#171b28] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-[#00e5ff]">
                    DAA Core
                  </span>
                </div>
                <p className="font-mono text-[10px] tracking-wide text-[#849396] uppercase">
                  Dynamic Emergency Routing &amp; C++17 Benchmarking
                </p>
              </div>
            </div>

            {/* Stitch Navigation Pills */}
            <nav className="flex flex-wrap items-center gap-1 rounded-lg border border-[#3b494c]/35 bg-[#171b28]/90 p-1">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-all ${
                      isActive
                        ? 'bg-[#00e5ff] text-[#00363d] font-semibold shadow-glow-cyan'
                        : 'text-[#bac9cc] hover:bg-[#262937] hover:text-[#dfe1f4]'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>

            {/* Telemetry Status Strip */}
            <div className="flex items-center gap-2 text-[11px] font-mono">
              {graph && (
                <span className="hidden md:inline-flex items-center gap-1.5 rounded-md border border-[#3b494c]/45 bg-[#171b28] px-2.5 py-1.5 text-[#dfe1f4] tabular-nums">
                  <span className="text-[#849396]">
                    {graph.meta?.map_mode === 'pune'
                      ? 'CITY'
                      : graph.meta?.map_mode === 'country'
                        ? 'COUNTRY'
                        : 'NET'}
                  </span>
                  <span>
                    {graph.node_count}V / {graph.edge_count}E
                  </span>
                  <span className="text-[#3b494c]">|</span>
                  <span className="text-[#00e5ff] font-semibold">
                    {ALGORITHM_META[algorithm].shortLabel}
                  </span>
                </span>
              )}
              <button
                type="button"
                onClick={() => void refreshHealth()}
                title="Refresh backend health"
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 transition hover:brightness-110 ${statusBadge.cls}`}
              >
                <span className={`h-2 w-2 rounded-full animate-pulse ${statusBadge.dot}`} />
                <span>{statusBadge.text}</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Global alerts */}
      {(healthError || actionError) && (
        <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 pt-3">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#ff3d71]/45 bg-[#93000a]/25 px-4 py-2.5 text-xs text-[#ffb4ab]">
            <div>
              <span className="font-mono font-semibold text-[#ff3d71] mr-2">SYSTEM ALERT:</span>
              <span>{actionError ?? healthError}</span>
            </div>
            {actionError && (
              <button
                type="button"
                onClick={clearError}
                className="rounded border border-[#ff3d71]/40 px-2 py-0.5 text-[11px] text-[#ffb4ab] hover:bg-[#ff3d71]/20"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main content with GSAP route entrance */}
      <main ref={mainRef} className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 py-5">
        {children}
      </main>
    </div>
  );
};
