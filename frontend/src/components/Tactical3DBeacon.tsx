import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';

interface Tactical3DBeaconProps {
  engineOnline: boolean;
  algorithmLabel: string;
  alertLevel?: 'normal' | 'warning' | 'critical';
  nodeCount?: number;
  edgeCount?: number;
}

/**
 * Interactive CSS-3D wireframe gyroscope & core prism animated with GSAP.
 * Speed and accent hue react dynamically to engine status and live traffic alerts.
 */
export const Tactical3DBeacon: React.FC<Tactical3DBeaconProps> = ({
  engineOnline,
  algorithmLabel,
  alertLevel = 'normal',
  nodeCount,
  edgeCount,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const outerCubeRef = useRef<HTMLDivElement>(null);
  const innerCoreRef = useRef<HTMLDivElement>(null);
  const ringARef = useRef<HTMLDivElement>(null);
  const ringBRef = useRef<HTMLDivElement>(null);
  const tlRef = useRef<gsap.core.Timeline | null>(null);

  const accentHex =
    alertLevel === 'critical'
      ? '#ff3d71'
      : alertLevel === 'warning'
        ? '#ffb300'
        : engineOnline
          ? '#00e5ff'
          : '#ff3d71';

  const secondaryHex = engineOnline ? '#05e777' : '#ff3d71';

  useEffect(() => {
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1 });
      tlRef.current = tl;

      if (outerCubeRef.current) {
        gsap.set(outerCubeRef.current, { rotateX: 24, rotateY: 32 });
        tl.to(
          outerCubeRef.current,
          {
            rotateY: '+=360',
            rotateX: '+=360',
            duration: 18,
            ease: 'none',
          },
          0
        );
      }

      if (innerCoreRef.current) {
        gsap.set(innerCoreRef.current, { rotateX: -35, rotateY: 15, rotateZ: 45 });
        tl.to(
          innerCoreRef.current,
          {
            rotateY: '-=360',
            rotateZ: '+=360',
            duration: 9,
            ease: 'none',
          },
          0
        );
      }

      if (ringARef.current) {
        gsap.set(ringARef.current, { rotateX: 72, rotateY: 16 });
        tl.to(
          ringARef.current,
          {
            rotateZ: 360,
            duration: 11,
            ease: 'none',
          },
          0
        );
      }

      if (ringBRef.current) {
        gsap.set(ringBRef.current, { rotateX: -64, rotateY: 38 });
        tl.to(
          ringBRef.current,
          {
            rotateZ: -360,
            duration: 14,
            ease: 'none',
          },
          0
        );
      }
    }, containerRef);

    return () => {
      tlRef.current = null;
      ctx.revert();
    };
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;

    gsap.to(containerRef.current, {
      rotateY: nx * 16,
      rotateX: -ny * 16,
      duration: 0.4,
      ease: 'power2.out',
      overwrite: 'auto',
    });

    if (tlRef.current) {
      gsap.to(tlRef.current, { timeScale: 2.2, duration: 0.4 });
    }
  };

  const handleMouseLeave = () => {
    if (containerRef.current) {
      gsap.to(containerRef.current, {
        rotateY: 0,
        rotateX: 0,
        duration: 0.6,
        ease: 'elastic.out(1, 0.5)',
        overwrite: 'auto',
      });
    }
    if (tlRef.current) {
      gsap.to(tlRef.current, { timeScale: 1, duration: 0.6 });
    }
  };

  const faceStyle = (transform: string, isInner = false): React.CSSProperties => ({
    position: 'absolute',
    inset: 0,
    transform,
    border: `1.5px solid ${isInner ? secondaryHex : accentHex}`,
    background: isInner
      ? `linear-gradient(135deg, ${secondaryHex}24, ${accentHex}10)`
      : `linear-gradient(135deg, ${accentHex}14, rgba(10, 14, 26, 0.35))`,
    boxShadow: isInner
      ? `inset 0 0 14px ${secondaryHex}35, 0 0 14px ${secondaryHex}25`
      : `inset 0 0 16px ${accentHex}22`,
    backdropFilter: 'blur(2px)',
    borderRadius: isInner ? '4px' : '6px',
  });

  return (
    <div
      className="relative flex flex-col items-center justify-center rounded-xl tac-panel p-4 overflow-hidden select-none perspective-900"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* Ambient radial glow */}
      <div
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          background: `radial-gradient(circle at 50% 44%, ${accentHex}33 0%, transparent 64%)`,
        }}
      />

      {/* 3D Interactive Stage */}
      <div
        ref={containerRef}
        className="relative flex h-44 w-44 items-center justify-center preserve-3d cursor-pointer"
      >
        {/* Orbital Ring A */}
        <div
          ref={ringARef}
          className="pointer-events-none absolute h-40 w-40 rounded-full preserve-3d"
          style={{
            border: `1px dashed ${accentHex}70`,
            boxShadow: `0 0 18px -4px ${accentHex}50`,
          }}
        >
          <span
            className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full"
            style={{ backgroundColor: accentHex, boxShadow: `0 0 8px ${accentHex}` }}
          />
        </div>

        {/* Orbital Ring B */}
        <div
          ref={ringBRef}
          className="pointer-events-none absolute h-32 w-32 rounded-full preserve-3d"
          style={{
            border: `1px solid ${secondaryHex}55`,
          }}
        >
          <span
            className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full"
            style={{ backgroundColor: secondaryHex, boxShadow: `0 0 8px ${secondaryHex}` }}
          />
        </div>

        {/* Outer Wireframe Tactical Cube (84px) */}
        <div ref={outerCubeRef} className="relative h-[84px] w-[84px] preserve-3d">
          <div style={faceStyle('translateZ(42px)')} />
          <div style={faceStyle('rotateY(180deg) translateZ(42px)')} />
          <div style={faceStyle('rotateY(90deg) translateZ(42px)')} />
          <div style={faceStyle('rotateY(-90deg) translateZ(42px)')} />
          <div style={faceStyle('rotateX(90deg) translateZ(42px)')} />
          <div style={faceStyle('rotateX(-90deg) translateZ(42px)')} />
        </div>

        {/* Inner Routing Core Cube (38px) */}
        <div ref={innerCoreRef} className="absolute h-[38px] w-[38px] preserve-3d">
          <div style={faceStyle('translateZ(19px)', true)} />
          <div style={faceStyle('rotateY(180deg) translateZ(19px)', true)} />
          <div style={faceStyle('rotateY(90deg) translateZ(19px)', true)} />
          <div style={faceStyle('rotateY(-90deg) translateZ(19px)', true)} />
          <div style={faceStyle('rotateX(90deg) translateZ(19px)', true)} />
          <div style={faceStyle('rotateX(-90deg) translateZ(19px)', true)} />
        </div>
      </div>

      {/* Telemetry Footer */}
      <div className="relative z-10 mt-1 w-full space-y-1 text-center">
        <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-widest text-[#bac9cc]">
          <span
            className="h-1.5 w-1.5 rounded-full animate-pulse"
            style={{ backgroundColor: secondaryHex }}
          />
          <span>C++17 Gyro Solver · {algorithmLabel}</span>
        </div>
        {nodeCount !== undefined && edgeCount !== undefined && (
          <div className="font-mono text-[11px] text-[#00e5ff]">
            {nodeCount.toLocaleString()}V · {edgeCount.toLocaleString()}E Mesh Active
          </div>
        )}
      </div>
    </div>
  );
};
