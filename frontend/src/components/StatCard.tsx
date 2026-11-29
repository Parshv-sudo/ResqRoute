import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';

interface StatCardProps {
  label: string;
  value: string | number;
  subvalue?: string;
  accent?: 'default' | 'cyan' | 'emerald' | 'amber' | 'rose';
}

const ACCENT_MAP: Record<
  NonNullable<StatCardProps['accent']>,
  { text: string; orb: string; border: string }
> = {
  default: {
    text: 'text-[#dfe1f4]',
    orb: 'bg-[#00e5ff]/10',
    border: 'hover:border-[#3b494c]',
  },
  cyan: {
    text: 'text-[#00e5ff]',
    orb: 'bg-[#00e5ff]/15',
    border: 'hover:border-[#00e5ff]/45',
  },
  emerald: {
    text: 'text-[#62ff96]',
    orb: 'bg-[#05e777]/15',
    border: 'hover:border-[#05e777]/45',
  },
  amber: {
    text: 'text-[#ffb300]',
    orb: 'bg-[#ffb300]/15',
    border: 'hover:border-[#ffb300]/45',
  },
  rose: {
    text: 'text-[#ff3d71]',
    orb: 'bg-[#ff3d71]/15',
    border: 'hover:border-[#ff3d71]/45',
  },
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subvalue,
  accent = 'default',
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef<HTMLDivElement>(null);
  const style = ACCENT_MAP[accent];

  useEffect(() => {
    if (!valueRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        valueRef.current,
        { opacity: 0.45, y: 4 },
        { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }
      );
    }, cardRef);
    return () => ctx.revert();
  }, [value]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    gsap.to(el, {
      transformPerspective: 900,
      rotateY: nx * 10,
      rotateX: -ny * 10,
      y: -2,
      duration: 0.3,
      ease: 'power2.out',
      overwrite: 'auto',
    });
  };

  const handleMouseLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    gsap.to(el, {
      transformPerspective: 900,
      rotateY: 0,
      rotateX: 0,
      y: 0,
      duration: 0.45,
      ease: 'power3.out',
      overwrite: 'auto',
    });
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`tac-panel relative overflow-hidden rounded-xl px-4 py-3.5 transition-colors will-change-transform ${style.border}`}
    >
      <div
        className={`pointer-events-none absolute -right-6 -bottom-6 h-20 w-20 rounded-full blur-2xl ${style.orb}`}
      />
      <div className="relative z-10 font-mono text-[10px] font-medium uppercase tracking-widest text-[#bac9cc]">
        {label}
      </div>
      <div
        ref={valueRef}
        className={`relative z-10 mt-1.5 font-display text-xl font-bold tracking-tight tabular-nums ${style.text}`}
      >
        {value}
      </div>
      {subvalue && (
        <div
          className="relative z-10 mt-1.5 truncate font-mono text-[11px] text-[#849396]"
          title={subvalue}
        >
          {subvalue}
        </div>
      )}
    </div>
  );
};
