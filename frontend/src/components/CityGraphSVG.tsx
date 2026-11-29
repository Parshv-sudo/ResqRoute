import React, { useMemo, useRef, useState } from 'react';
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
  extraRoutes = [],
  badgeMarkers = [],
  hideSingleEndpoints = false,
  pickMode,
  selectedEdgeId,
  onSelectSource,
  onSelectDestination,
  onSelectEdge,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredNode, setHoveredNode] = useState<number | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<Edge | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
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

  // Directed pairs present along the active route
  const routeSegmentSet = useMemo(() => {
    const set = new Set<string>();
    if (!activePath || activePath.length < 2) return set;
    for (let i = 0; i + 1 < activePath.length; i++) {
      set.add(`${activePath[i]}->${activePath[i + 1]}`);
    }
    return set;
  }, [activePath]);

  // Deduplicate visual base lines for bidirectional pairs unless one direction has distinct traffic state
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
        // Offset opposing directions slightly so directional congestion/blocks stay visible
        items.push({ edge: group[0], offset: 2.2 });
        items.push({ edge: group[1], offset: -2.2 });
      }
    }
    return items;
  }, [graph.edges]);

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

  const routeColor = isBaseline ? '#f59e0b' : '#22d3ee';

  return (
    <div className="relative rounded-lg border border-slate-800/90 bg-[#060a11] overflow-hidden">
      {/* Top overlay controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0a101b] px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Source ({source})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Dest ({destination})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-4"
              style={{ backgroundColor: routeColor }}
            />
            {isBaseline ? 'BFS Hop Path (Baseline)' : 'Optimal Route'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-amber-400" /> Congested
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-rose-500" /> Blocked
          </span>
        </div>

        <div className="flex items-center gap-1 font-mono">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2))))}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-200 hover:bg-slate-800"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z * 0.8).toFixed(2))))}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-200 hover:bg-slate-800"
          >
            −
          </button>
          <button
            type="button"
            onClick={resetView}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:bg-slate-800"
          >
            Reset ({Math.round(zoom * 100)}%)
          </button>
        </div>
      </div>

      {/* SVG canvas */}
      <svg
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        className="h-[520px] w-full cursor-grab active:cursor-grabbing select-none"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopDrag}
        onMouseLeave={stopDrag}
      >
        <defs>
          <marker
            id="route-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill={routeColor} />
          </marker>
        </defs>

        <g transform={`translate(${pan.x}, ${pan.y}) translate(${SVG_W / 2}, ${SVG_H / 2}) scale(${zoom}) translate(${-SVG_W / 2}, ${-SVG_H / 2})`}>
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

            let stroke = isArterial ? '#334155' : '#1e293b';
            let strokeWidth = isArterial ? 2.0 : 1.3;
            let dashArray: string | undefined;

            if (isCongested) {
              stroke = mult >= 3.0 ? '#fb923c' : '#f59e0b';
              strokeWidth = Math.min(4.2, 2.0 + mult * 0.25);
            }
            if (isBlocked) {
              stroke = '#ef4444';
              strokeWidth = 2.4;
              dashArray = '6 4';
            }
            if (isRouteEdge) {
              stroke = routeColor;
              strokeWidth = 4.2;
              dashArray = undefined;
            }
            if (isSelected) {
              stroke = '#f8fafc';
              strokeWidth = Math.max(strokeWidth, 3.6);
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
                {/* Invisible wider hit target */}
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
                  opacity={isBlocked ? 0.85 : isRouteEdge ? 0.98 : 0.88}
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
                    fill="#fca5a5"
                    pointerEvents="none"
                  >
                    ×
                  </text>
                )}
              </g>
            );
          })}

          {/* 2. Active route overlay highlight (ensures route stays crisp above intersecting edges) */}
          {activePath &&
            activePath.length >= 2 &&
            activePath.slice(0, -1).map((u, idx) => {
              const v = activePath[idx + 1];
              const p1 = nodeCoords.get(u);
              const p2 = nodeCoords.get(v);
              if (!p1 || !p2) return null;
              return (
                <line
                  key={`route-seg-${u}-${v}-${idx}`}
                  x1={p1.cx}
                  y1={p1.cy}
                  x2={p2.cx}
                  y2={p2.cy}
                  stroke={routeColor}
                  strokeWidth={3.6}
                  strokeLinecap="round"
                  markerEnd="url(#route-arrow)"
                  pointerEvents="none"
                />
              );
            })}

          {/* 2b. Multi-route overlays (used by Multi-Ambulance Dispatch) */}
          {extraRoutes.map((route, rIdx) =>
            route.path.length >= 2
              ? route.path.slice(0, -1).map((u, idx) => {
                  const v = route.path[idx + 1];
                  const p1 = nodeCoords.get(u);
                  const p2 = nodeCoords.get(v);
                  if (!p1 || !p2) return null;
                  return (
                    <line
                      key={`extra-route-${rIdx}-${u}-${v}-${idx}`}
                      x1={p1.cx}
                      y1={p1.cy}
                      x2={p2.cx}
                      y2={p2.cy}
                      stroke={route.color}
                      strokeWidth={3.6}
                      strokeLinecap="round"
                      pointerEvents="none"
                    />
                  );
                })
              : null
          )}

          {/* 3. Intersection nodes */}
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
              fill = '#10b981';
              r = baseRadius + 3;
              ringColor = 'rgba(16, 185, 129, 0.35)';
            } else if (isDst) {
              fill = '#f43f5e';
              r = baseRadius + 3;
              ringColor = 'rgba(244, 63, 94, 0.35)';
            } else if (customBadge) {
              fill = customBadge.color;
              r = baseRadius + 3;
              ringColor = `${customBadge.color}40`;
            }

            const showLabel = showAllLabels || isSrc || isDst || Boolean(customBadge) || isHovered;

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
                    // Inspect mode still allows quick source/destination pick if user clicks node
                    onSelectDestination(node.id);
                  }
                }}
              >
                {ringColor && (
                  <circle cx={pos.cx} cy={pos.cy} r={r + 5} fill={ringColor} pointerEvents="none" />
                )}
                <circle
                  cx={pos.cx}
                  cy={pos.cy}
                  r={isHovered ? r + 1.5 : r}
                  fill={fill}
                  stroke="#070b12"
                  strokeWidth={1.5}
                  data-interactive="true"
                />
                {showLabel && (
                  <text
                    x={pos.cx}
                    y={pos.cy - r - 4}
                    textAnchor="middle"
                    fontSize={isSrc || isDst || customBadge ? '11' : '9.5'}
                    fontFamily="ui-monospace, monospace"
                    fontWeight={isSrc || isDst || customBadge ? '700' : '500'}
                    fill={
                      isSrc
                        ? '#6ee7b7'
                        : isDst
                          ? '#fda4af'
                          : customBadge
                            ? customBadge.color
                            : '#cbd5e1'
                    }
                    pointerEvents="none"
                  >
                    {isSrc
                      ? `SRC ${node.id}`
                      : isDst
                        ? `DST ${node.id}`
                        : customBadge
                          ? `${customBadge.label} ${node.id}`
                          : node.id}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {/* Bottom hover inspection bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[#0a101b] px-3 py-1.5 text-[11px] font-mono text-slate-400">
        {hoveredEdge ? (
          <span>
            Edge #{hoveredEdge.id}: {hoveredEdge.source} → {hoveredEdge.target} |{' '}
            {hoveredEdge.distance_km.toFixed(2)} km @ {hoveredEdge.speed_kmh.toFixed(0)} km/h |{' '}
            {(hoveredEdge.travel_time_min * (hoveredEdge.congestion_multiplier ?? 1)).toFixed(2)} min |{' '}
            {hoveredEdge.blocked
              ? 'BLOCKED'
              : `Congestion ${(hoveredEdge.congestion_multiplier ?? 1).toFixed(1)}x`}
          </span>
        ) : hoveredNode !== null ? (
          <span>
            Intersection {graph.nodes[hoveredNode]?.label ?? hoveredNode} (id={hoveredNode}) — click
            to set {pickMode === 'source' ? 'Source' : 'Destination'}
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
