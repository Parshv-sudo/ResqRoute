import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import type { CityGraph, Edge, Node } from '../types/contracts';

export type MapPickMode = 'source' | 'destination' | 'inspect';

export interface ExtraRouteOverlay {
  path: number[];
  color: string;
  label?: string;
}

export interface NodeBadgeMarker {
  nodeId: number;
  label: string;
  color: string;
}

interface CityGraphSVGProps {
  graph: CityGraph;
  source: number;
  destination: number;
  activePath: number[] | null;
  isBaseline?: boolean;
  vehicleType?: 'ambulance' | 'car';
  extraRoutes?: ExtraRouteOverlay[];
  badgeMarkers?: NodeBadgeMarker[];
  hideSingleEndpoints?: boolean;
  pickMode: MapPickMode;
  selectedEdgeId: number | null;
  onSelectSource: (nodeId: number) => void;
  onSelectDestination: (nodeId: number) => void;
  onSelectEdge: (edgeId: number) => void;
}

const SVG_W = 1000;
const SVG_H = 680;
const PAD = 38;

function toSvgCoords(node: Node): { cx: number; cy: number } {
  return {
    cx: PAD + node.x * (SVG_W - 2 * PAD),
    cy: PAD + node.y * (SVG_H - 2 * PAD),
  };
}

export const CityGraphSVG: React.FC<CityGraphSVGProps> = ({
  graph,
  source,
  destination,
  activePath,
  isBaseline = false,
  vehicleType,
  extraRoutes = [],
  badgeMarkers = [],
  hideSingleEndpoints = false,
  pickMode,
  selectedEdgeId,
  onSelectSource,
  onSelectDestination,
  onSelectEdge,
}) => {
  const resolvedVehicleType =
    vehicleType ?? (graph.meta?.vehicle_type === 'car' ? 'car' : 'ambulance');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isometric, setIsometric] = useState(true);
  const [hoveredNode, setHoveredNode] = useState<number | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<Edge | null>(null);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const stage3dRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const vehicleRef = useRef<SVGGElement>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const nodeCoords = useMemo(() => {
    const map = new Map<number, { cx: number; cy: number; node: Node }>();
    for (const n of graph.nodes) {
      const { cx, cy } = toSvgCoords(n);
      map.set(n.id, { cx, cy, node: n });
    }
    return map;
  }, [graph.nodes]);

  const badgeByNode = useMemo(() => {
    const map = new Map<number, NodeBadgeMarker>();
    for (const b of badgeMarkers) map.set(b.nodeId, b);
    return map;
  }, [badgeMarkers]);

  const routeNodeSet = useMemo(() => new Set(activePath ?? []), [activePath]);

  const routeSegmentSet = useMemo(() => {
    const set = new Set<string>();
    if (!activePath || activePath.length < 2) return set;
    for (let i = 0; i + 1 < activePath.length; i++) {
      set.add(`${activePath[i]}->${activePath[i + 1]}`);
    }
    return set;
  }, [activePath]);

  const visualEdges = useMemo(() => {
    const pairMap = new Map<string, Edge[]>();
    for (const e of graph.edges) {
      const a = Math.min(e.source, e.target);
      const b = Math.max(e.source, e.target);
      const key = `${a}-${b}`;
      const list = pairMap.get(key) ?? [];
      list.push(e);
      pairMap.set(key, list);
    }

    const items: Array<{ edge: Edge; offset: number }> = [];
    for (const group of pairMap.values()) {
      if (group.length === 1) {
        items.push({ edge: group[0], offset: 0 });
      } else {
        items.push({ edge: group[0], offset: 2.2 });
        items.push({ edge: group[1], offset: -2.2 });
      }
    }
    return items;
  }, [graph.edges]);

  // Animate 3D isometric tilt via GSAP
  useEffect(() => {
    if (!stage3dRef.current) return;
    const ctx = gsap.context(() => {
      if (isometric) {
        gsap.to(stage3dRef.current, {
          rotateX: 38,
          rotateZ: -6,
          scale: 0.94,
          y: -8,
          duration: 0.65,
          ease: 'power3.out',
        });
      } else {
        gsap.to(stage3dRef.current, {
          rotateX: 0,
          rotateZ: 0,
          scale: 1,
          y: 0,
          duration: 0.5,
          ease: 'power3.out',
        });
      }
    }, stageWrapRef);
    return () => ctx.revert();
  }, [isometric]);

  // Animate streaming dashed flow & emergency vehicle beacon along active route
  useEffect(() => {
    if (!svgRef.current) return;
    const ctx = gsap.context(() => {
      const dashes = svgRef.current?.querySelectorAll('.route-flow-dash');
      if (dashes && dashes.length > 0) {
        gsap.to(dashes, {
          strokeDashoffset: -34,
          duration: 1.0,
          repeat: -1,
          ease: 'none',
        });
      }

      if (vehicleRef.current && activePath && activePath.length >= 2) {
        const pts = activePath
          .map((id) => nodeCoords.get(id))
          .filter((p): p is { cx: number; cy: number; node: Node } => Boolean(p));

        if (pts.length >= 2) {
          const firstAngle =
            (Math.atan2(pts[1].cy - pts[0].cy, pts[1].cx - pts[0].cx) * 180) / Math.PI;
          gsap.set(vehicleRef.current, {
            x: pts[0].cx,
            y: pts[0].cy,
            rotation: firstAngle,
            opacity: 1,
          });
          const tl = gsap.timeline({ repeat: 0 });
          for (let i = 0; i + 1 < pts.length; i++) {
            const p1 = pts[i];
            const p2 = pts[i + 1];
            const dist = Math.hypot(p2.cx - p1.cx, p2.cy - p1.cy);
            const segDur = Math.max(0.18, Math.min(0.9, dist / 240));
            const angle = (Math.atan2(p2.cy - p1.cy, p2.cx - p1.cx) * 180) / Math.PI;
            tl.to(vehicleRef.current, {
              x: p2.cx,
              y: p2.cy,
              rotation: angle,
              duration: segDur,
              ease: 'none',
            });
          }
        }
      }
    }, svgRef);

    return () => ctx.revert();
  }, [activePath, extraRoutes, nodeCoords]);

  const showAllLabels = graph.node_count <= 48;
  const baseRadius = graph.node_count <= 40 ? 6.5 : graph.node_count <= 150 ? 4.5 : 3.2;

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setZoom((z) => Math.min(8, Math.max(0.6, Number((z * factor).toFixed(2)))));
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).dataset.interactive === 'true') return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    setPan({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    });
  };

  const stopDrag = () => {
    dragRef.current.active = false;
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const routeColor = isBaseline ? '#ffb300' : '#00e5ff';

  const activePointsAttr = useMemo(() => {
    if (!activePath || activePath.length < 2) return '';
    return activePath
      .map((id) => nodeCoords.get(id))
      .filter((p): p is { cx: number; cy: number; node: Node } => Boolean(p))
      .map((p) => `${p.cx},${p.cy}`)
      .join(' ');
  }, [activePath, nodeCoords]);

  return (
    <div className="relative rounded-xl tac-panel overflow-hidden">
      {/* Stitch Top Map Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3b494c]/45 bg-[#0a0e1a]/90 px-3.5 py-2.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-[#bac9cc] font-mono">
          {!hideSingleEndpoints && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#05e777] shadow-[0_0_8px_#05e777]" />
                Source ({source})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#ff3d71] shadow-[0_0_8px_#ff3d71]" />
                Dest ({destination})
              </span>
            </>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-1 w-4 rounded-full"
              style={{ backgroundColor: routeColor, boxShadow: `0 0 8px ${routeColor}` }}
            />
            {isBaseline ? 'BFS Hop Path (Baseline)' : 'Optimal Route'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-[#ffb300]" /> Congested
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#ff3d71]" /> Blocked
          </span>
        </div>

        <div className="flex items-center gap-1.5 font-mono">
          <button
            type="button"
            onClick={() => setIsometric((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-all ${
              isometric
                ? 'border-[#00e5ff]/60 bg-[#00e5ff] text-[#00363d] shadow-glow-cyan'
                : 'border-[#3b494c] bg-[#171b28] text-[#bac9cc] hover:bg-[#262937]'
            }`}
            title="Toggle 3D Isometric City View"
          >
            <span>{isometric ? '3D Isometric' : '2D Flat'}</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2))))}
            className="rounded-md border border-[#3b494c]/60 bg-[#171b28] px-2 py-1 text-[#dfe1f4] hover:bg-[#262937]"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z * 0.8).toFixed(2))))}
            className="rounded-md border border-[#3b494c]/60 bg-[#171b28] px-2 py-1 text-[#dfe1f4] hover:bg-[#262937]"
          >
            −
          </button>
          <button
            type="button"
            onClick={resetView}
            className="rounded-md border border-[#3b494c]/60 bg-[#171b28] px-2.5 py-1 text-[#bac9cc] hover:bg-[#262937]"
          >
            Reset ({Math.round(zoom * 100)}%)
          </button>
        </div>
      </div>

      {/* 3D Perspective Stage */}
      <div
        ref={stageWrapRef}
        className="relative h-[530px] w-full overflow-hidden bg-[#050814] perspective-1200 flex items-center justify-center"
      >
        {/* Subtle coordinate grid backdrop */}
        <div
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(59,73,76,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(59,73,76,0.22) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />

        <div
          ref={stage3dRef}
          className="relative h-full w-full preserve-3d will-change-transform"
        >
          {/* 3D Extruded Base Slab visible under isometric tilt */}
          <div
            className="pointer-events-none absolute inset-4 rounded-2xl border border-[#00e5ff]/25 bg-[#0a0e1a]/80 shadow-[0_28px_60px_rgba(0,229,255,0.12)] transition-opacity duration-500"
            style={{
              transform: 'translateZ(-18px)',
              opacity: isometric ? 1 : 0,
            }}
          />

          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="relative z-10 h-full w-full cursor-grab active:cursor-grabbing select-none"
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={stopDrag}
            onMouseLeave={stopDrag}
          >
            <defs>
              <filter id="route-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <linearGradient id="route-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={isBaseline ? '#ffb300' : '#00daf3'} />
                <stop offset="50%" stopColor={routeColor} />
                <stop offset="100%" stopColor={isBaseline ? '#ff8f00' : '#62ff96'} />
              </linearGradient>
              <marker
                id="route-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="4.2"
                markerHeight="4.2"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill={routeColor} />
              </marker>
            </defs>

            <g
              transform={`translate(${pan.x}, ${pan.y}) translate(${SVG_W / 2}, ${SVG_H / 2}) scale(${zoom}) translate(${-SVG_W / 2}, ${-SVG_H / 2})`}
            >
              {/* 1. Base & traffic edges */}
              {visualEdges.map(({ edge, offset }) => {
                const p1 = nodeCoords.get(edge.source);
                const p2 = nodeCoords.get(edge.target);
                if (!p1 || !p2) return null;

                const dx = p2.cx - p1.cx;
                const dy = p2.cy - p1.cy;
                const len = Math.hypot(dx, dy) || 1;
                const nx = (-dy / len) * offset;
                const ny = (dx / len) * offset;

                const x1 = p1.cx + nx;
                const y1 = p1.cy + ny;
                const x2 = p2.cx + nx;
                const y2 = p2.cy + ny;

                const isBlocked = Boolean(edge.blocked);
                const mult = edge.congestion_multiplier ?? 1.0;
                const isCongested = !isBlocked && mult > 1.0;
                const isSelected = edge.id === selectedEdgeId;
                const isRouteEdge = routeSegmentSet.has(`${edge.source}->${edge.target}`);
                const isArterial = edge.speed_kmh >= 65;

                let stroke = isArterial ? '#3b494c' : '#1b1f2c';
                let strokeWidth = isArterial ? 2.2 : 1.4;
                let dashArray: string | undefined;

                if (isCongested) {
                  stroke = mult >= 3.0 ? '#ff6d00' : '#ffb300';
                  strokeWidth = Math.min(4.4, 2.2 + mult * 0.25);
                }
                if (isBlocked) {
                  stroke = '#ff3d71';
                  strokeWidth = 2.6;
                  dashArray = '6 4';
                }
                if (isRouteEdge) {
                  stroke = routeColor;
                  strokeWidth = 4.4;
                  dashArray = undefined;
                }
                if (isSelected) {
                  stroke = '#c3f5ff';
                  strokeWidth = Math.max(strokeWidth, 3.8);
                }

                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;

                return (
                  <g
                    key={edge.id}
                    data-interactive="true"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredEdge(edge)}
                    onMouseLeave={() => setHoveredEdge(null)}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectEdge(edge.id);
                    }}
                  >
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="transparent"
                      strokeWidth={Math.max(10, strokeWidth + 6)}
                      data-interactive="true"
                    />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      strokeDasharray={dashArray}
                      strokeLinecap="round"
                      opacity={isBlocked ? 0.9 : isRouteEdge ? 0.98 : 0.85}
                      markerEnd={isRouteEdge ? 'url(#route-arrow)' : undefined}
                      data-interactive="true"
                    />
                    {isBlocked && (
                      <text
                        x={mx}
                        y={my + 3}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="bold"
                        fill="#ffb4ab"
                        pointerEvents="none"
                      >
                        ×
                      </text>
                    )}
                  </g>
                );
              })}

              {/* 2. Glowing active optimal route + GSAP streaming flow polyline */}
              {activePointsAttr && (
                <g pointerEvents="none">
                  <polyline
                    points={activePointsAttr}
                    fill="none"
                    stroke="url(#route-grad)"
                    strokeWidth={5.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#route-glow)"
                    opacity={0.95}
                  />
                  <polyline
                    className="route-flow-dash"
                    points={activePointsAttr}
                    fill="none"
                    stroke="#c3f5ff"
                    strokeWidth={2}
                    strokeDasharray="10 7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.9}
                  />
                </g>
              )}

              {/* 2b. Multi-route overlays (Fleet Dispatch — neon glow on finalized paths) */}
              {extraRoutes.map((route, rIdx) => {
                if (route.path.length < 2) return null;
                const pts = route.path
                  .map((id) => nodeCoords.get(id))
                  .filter((p): p is { cx: number; cy: number; node: Node } => Boolean(p))
                  .map((p) => `${p.cx},${p.cy}`)
                  .join(' ');
                if (!pts) return null;
                return (
                  <g key={`extra-route-${rIdx}`} pointerEvents="none">
                    <polyline
                      points={pts}
                      fill="none"
                      stroke={route.color}
                      strokeWidth={16}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.24}
                    />
                    <polyline
                      points={pts}
                      fill="none"
                      stroke={route.color}
                      strokeWidth={10}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.48}
                    />
                    <polyline
                      points={pts}
                      fill="none"
                      stroke={route.color}
                      strokeWidth={4.6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.96}
                    />
                    <polyline
                      className="route-flow-dash"
                      points={pts}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={1.8}
                      strokeDasharray="8 9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.85}
                    />
                  </g>
                );
              })}

              {/* 3. Intersection nodes + 3D holographic pillars on key markers */}
              {graph.nodes.map((node) => {
                const pos = nodeCoords.get(node.id);
                if (!pos) return null;

                const isSrc = !hideSingleEndpoints && node.id === source;
                const isDst = !hideSingleEndpoints && node.id === destination;
                const customBadge = badgeByNode.get(node.id);
                const onRoute = routeNodeSet.has(node.id);
                const isHovered = hoveredNode === node.id;

                let fill = '#64748b';
                let r = baseRadius;
                let ringColor: string | null = null;

                if (onRoute) {
                  fill = routeColor;
                  r = baseRadius + 1.2;
                }
                if (isSrc) {
                  fill = '#05e777';
                  r = baseRadius + 3;
                  ringColor = 'rgba(5, 231, 119, 0.35)';
                } else if (isDst) {
                  fill = '#ff3d71';
                  r = baseRadius + 3;
                  ringColor = 'rgba(255, 61, 113, 0.35)';
                } else if (customBadge) {
                  fill = customBadge.color;
                  r = baseRadius + 3;
                  ringColor = `${customBadge.color}40`;
                }

                const isLandmark = isSrc || isDst || Boolean(customBadge);
                const pillarHeight = isometric && isLandmark ? 24 : 0;
                const showLabel = showAllLabels || isLandmark || isHovered;

                return (
                  <g
                    key={node.id}
                    data-interactive="true"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredNode(node.id)}
                    onMouseLeave={() => setHoveredNode(null)}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      if (pickMode === 'source') {
                        onSelectSource(node.id);
                      } else if (pickMode === 'destination') {
                        onSelectDestination(node.id);
                      } else {
                        onSelectDestination(node.id);
                      }
                    }}
                  >
                    {ringColor && (
                      <circle cx={pos.cx} cy={pos.cy} r={r + 6} fill={ringColor} pointerEvents="none" />
                    )}
                    <circle
                      cx={pos.cx}
                      cy={pos.cy}
                      r={isHovered ? r + 1.8 : r}
                      fill={fill}
                      stroke="#050814"
                      strokeWidth={1.6}
                      data-interactive="true"
                    />

                    {/* 3D Vertical Pillar Stem in Isometric Mode */}
                    {pillarHeight > 0 && (
                      <g pointerEvents="none">
                        <line
                          x1={pos.cx}
                          y1={pos.cy}
                          x2={pos.cx}
                          y2={pos.cy - pillarHeight}
                          stroke={fill}
                          strokeWidth={2}
                          opacity={0.85}
                        />
                        <circle cx={pos.cx} cy={pos.cy - pillarHeight} r={3.5} fill={fill} />
                      </g>
                    )}

                    {showLabel && (
                      <g
                        transform={`translate(${pos.cx}, ${pos.cy - r - pillarHeight - 6})`}
                        pointerEvents="none"
                      >
                        {isLandmark && (
                          <rect
                            x={-28}
                            y={-13}
                            width={56}
                            height={15}
                            rx={3}
                            fill="#0a0e1a"
                            stroke={fill}
                            strokeWidth={1}
                            opacity={0.94}
                          />
                        )}
                        <text
                          x={0}
                          y={isLandmark ? -2 : 0}
                          textAnchor="middle"
                          fontSize={isLandmark ? '9.5' : '9'}
                          fontFamily="JetBrains Mono, ui-monospace, monospace"
                          fontWeight={isLandmark ? '700' : '500'}
                          fill={
                            isSrc
                              ? '#62ff96'
                              : isDst
                                ? '#ffb4ab'
                                : customBadge
                                  ? customBadge.color
                                  : '#bac9cc'
                          }
                        >
                          {isSrc
                            ? `SRC ${node.id}`
                            : isDst
                              ? `DST ${node.id}`
                              : customBadge
                                ? `${customBadge.label} ${node.id}`
                                : node.id}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* 4. GSAP Animated Vehicle Icon (Ambulance or Car) moving once along activePath */}
              {activePath && activePath.length >= 2 && (
                <g ref={vehicleRef} pointerEvents="none" opacity={0}>
                  <circle r={15} fill={`${routeColor}22`} stroke={routeColor} strokeWidth={1} />
                  {resolvedVehicleType === 'car' ? (
                    <>
                      <rect
                        x={-11}
                        y={-5.8}
                        width={22}
                        height={11.6}
                        rx={3.8}
                        fill="#38bdf8"
                        stroke="#050814"
                        strokeWidth={1.3}
                      />
                      <rect x={-5.5} y={-4.2} width={10} height={8.4} rx={2} fill="#0a0e1a" />
                      <rect x={-3.5} y={-3.5} width={5.2} height={7} rx={1.2} fill="#7dd3fc" />
                      <rect x={8.2} y={-4.4} width={2.2} height={2.5} rx={0.6} fill="#fef08a" />
                      <rect x={8.2} y={1.9} width={2.2} height={2.5} rx={0.6} fill="#fef08a" />
                      <rect x={-10.8} y={-4.2} width={1.6} height={8.4} rx={0.6} fill="#ff3d71" />
                    </>
                  ) : (
                    <>
                      <rect
                        x={-11}
                        y={-6.5}
                        width={22}
                        height={13}
                        rx={3}
                        fill="#f8fafc"
                        stroke="#050814"
                        strokeWidth={1.3}
                      />
                      <rect x={-11} y={-6.5} width={3} height={13} rx={1} fill="#ff3d71" />
                      <rect x={4} y={-4.5} width={4.8} height={9} rx={1.2} fill="#0a0e1a" />
                      <rect x={0.8} y={-3.8} width={2.2} height={3.5} rx={0.6} fill="#ff3d71" />
                      <rect x={0.8} y={0.3} width={2.2} height={3.5} rx={0.6} fill="#00e5ff" />
                      <rect x={-4.2} y={-3.8} width={2.2} height={7.6} fill="#ef4444" />
                      <rect x={-6.9} y={-1.1} width={7.6} height={2.2} fill="#ef4444" />
                    </>
                  )}
                </g>
              )}
            </g>
          </svg>
        </div>
      </div>

      {/* Stitch Bottom Hover Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#3b494c]/45 bg-[#0a0e1a] px-3.5 py-2 text-[11px] font-mono text-[#bac9cc]">
        {hoveredEdge ? (
          <span>
            <span className="text-[#00e5ff]">EDGE #{hoveredEdge.id}:</span> {hoveredEdge.source} →{' '}
            {hoveredEdge.target} | {hoveredEdge.distance_km.toFixed(2)} km @{' '}
            {hoveredEdge.speed_kmh.toFixed(0)} km/h |{' '}
            {(hoveredEdge.travel_time_min * (hoveredEdge.congestion_multiplier ?? 1)).toFixed(2)} min |{' '}
            {hoveredEdge.blocked ? (
              <span className="text-[#ff3d71] font-semibold">BLOCKED</span>
            ) : (
              <span>Congestion {(hoveredEdge.congestion_multiplier ?? 1).toFixed(1)}x</span>
            )}
          </span>
        ) : hoveredNode !== null ? (
          <span>
            <span className="text-[#00e5ff]">
              NODE {graph.nodes[hoveredNode]?.label ?? hoveredNode}
            </span>{' '}
            (id={hoveredNode}) — click to set {pickMode === 'source' ? 'Source' : 'Destination'}
          </span>
        ) : (
          <span>
            Click any intersection to set {pickMode === 'source' ? 'Source' : 'Destination'}, click any
            road to inspect/modify traffic, drag to pan, scroll to zoom.
          </span>
        )}
      </div>
    </div>
  );
};
