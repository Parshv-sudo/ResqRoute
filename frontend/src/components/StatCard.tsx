import React from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  subvalue?: string;
  accent?: 'default' | 'cyan' | 'emerald' | 'amber' | 'rose';
}

const ACCENT_MAP: Record<NonNullable<StatCardProps['accent']>, string> = {
  default: 'text-slate-100',
  cyan: 'text-cyan-300',
  emerald: 'text-emerald-300',
  amber: 'text-amber-300',
  rose: 'text-rose-300',
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subvalue,
  accent = 'default',
}) => {
  return (
    <div className="rounded-lg border border-slate-800/90 bg-[#0d1420] px-4 py-3">
      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
        {label}
      </div>
      <div className={`mt-1 font-mono text-xl font-semibold tabular-nums ${ACCENT_MAP[accent]}`}>
        {value}
      </div>
      {subvalue && (
        <div className="mt-1 text-[11px] text-slate-400 truncate" title={subvalue}>
          {subvalue}
        </div>
      )}
    </div>
  );
};
