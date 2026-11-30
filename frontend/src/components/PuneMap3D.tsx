import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

if (typeof window !== 'undefined') {
  maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.origin).href);
}
import type { CityGraph, Edge, PuneSnapResponse } from '../types/contracts';
import {
  CityGraphSVG,
  type ExtraRouteOverlay,
  type MapPickMode,
  type NodeBadgeMarker,
} from './CityGraphSVG';

interface PuneMap3DProps {
  graph: CityGraph;
  source: number;
  destination: number;
  customSource?: PuneSnapResponse | null;
  customDestination?: PuneSnapResponse | null;
  activePath: number[] | null;
  isBaseline?: boolean;
  vehicleType?: 'ambulance' | 'car';
  extraRoutes?: ExtraRouteOverlay[];
  badgeMarkers?: NodeBadgeMarker[];
  hideSingleEndpoints?: boolean;
  pickMode: MapPickMode;
  selectedEdgeId: number | null;
  tomtomApiKey?: string;
  showTomTomLayer?: boolean;
  onSelectSource: (nodeId: number) => void;
  onSelectDestination: (nodeId: number) => void;
  onSelectCustomPoint?: (lat: number, lon: number, role: 'source' | 'destination', label?: string) => void;
  onSelectEdge: (edgeId: number) => void;
}

type LngLat = [number, number];

const RAW_API_BASE = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '');
const API_BASE =
  RAW_API_BASE.startsWith('http')
    ? RAW_API_BASE
    : typeof window !== 'undefined'
      ? `${window.location.origin}${RAW_API_BASE}`
      : RAW_API_BASE;

function hasGeoMap(graph: CityGraph): boolean {
  return Boolean(
    (graph.meta?.map_mode === 'pune' || graph.meta?.map_mode === 'country') &&
      graph.meta?.node_coords &&
      Object.keys(graph.meta.node_coords).length > 0 &&
      graph.meta?.edge_meta
  );
}

function stitchPathCoordinates(
  path: number[],
  graph: CityGraph
): LngLat[] {
  const nodeCoords = graph.meta?.node_coords;
  const edgeMeta = graph.meta?.edge_meta;
  if (!nodeCoords || path.length < 2) return [];

  const coords: LngLat[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const u = path[i];
    const v = path[i + 1];
    const match =
      graph.edges.find((e) => e.source === u && e.target === v && !e.blocked) ??
      graph.edges.find((e) => e.source === u && e.target === v);
    const segGeom = match ? edgeMeta?.[String(match.id)]?.geom : undefined;

    if (segGeom && segGeom.length >= 2) {
      for (let j = 0; j < segGeom.length; j++) {
        if (i > 0 && j === 0) continue;
        coords.push([segGeom[j][0], segGeom[j][1]]);
      }
    } else {
      const nu = nodeCoords[String(u)];
      const nv = nodeCoords[String(v)];
      if (nu && nv) {
        if (i === 0) coords.push([nu.lon, nu.lat]);
        coords.push([nv.lon, nv.lat]);
      }
    }
  }
  return coords;
}

function computeHeadingDeg(p1: LngLat, p2: LngLat): number {
  const dx = (p2[0] - p1[0]) * Math.cos((((p1[1] + p2[1]) * 0.5) * Math.PI) / 180);
  const dy = -(p2[1] - p1[1]);
  if (Math.hypot(dx, dy) < 1e-8) return 0;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

function interpolateAlongRoute(
  coords: LngLat[],
  tNormalized: number
): { coord: LngLat; angleDeg: number } | null {
  if (coords.length === 0) return null;
  if (coords.length === 1) return { coord: coords[0], angleDeg: 0 };
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i + 1 < coords.length; i++) {
    const dx = coords[i + 1][0] - coords[i][0];
    const dy = coords[i + 1][1] - coords[i][1];
    const len = Math.hypot(dx, dy);
    segLens.push(len);
    total += len;
  }
  if (total <= 0) return { coord: coords[0], angleDeg: 0 };

  const clamped = Math.min(1, Math.max(0, tNormalized));
  const target = clamped * total;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const seg = segLens[i];
    if (acc + seg >= target || i === segLens.length - 1) {
      const ratio = seg > 0 ? Math.min(1, Math.max(0, (target - acc) / seg)) : 0;
      const p1 = coords[i];
      const p2 = coords[i + 1];
      return {
        coord: [p1[0] + (p2[0] - p1[0]) * ratio, p1[1] + (p2[1] - p1[1]) * ratio],
        angleDeg: computeHeadingDeg(p1, p2),
      };
    }
    acc += seg;
  }
  const n = coords.length;
  return {
    coord: coords[n - 1],
    angleDeg: computeHeadingDeg(coords[n - 2], coords[n - 1]),
  };
}

export const PuneMap3D: React.FC<PuneMap3DProps> = (props) => {
  if (!hasGeoMap(props.graph)) {
    return <CityGraphSVG {...props} />;
  }
  return <PuneMap3DCanvas {...props} />;
};

const PuneMap3DCanvas: React.FC<PuneMap3DProps> = ({
  graph,
  source,
  destination,
  customSource = null,
  customDestination = null,
  activePath,
  isBaseline = false,
  vehicleType,
  extraRoutes = [],
  badgeMarkers = [],
  hideSingleEndpoints = false,
  pickMode,
  selectedEdgeId,
  tomtomApiKey = '',
  showTomTomLayer = false,
  onSelectSource,
  onSelectDestination,
  onSelectCustomPoint,
  onSelectEdge,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReadyRef = useRef<boolean>(false);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const ambulanceMarkerRef = useRef<maplibregl.Marker | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const isCountryMap = graph.meta?.map_mode === 'country';
  const resolvedVehicleType: 'ambulance' | 'car' =
    vehicleType ?? (graph.meta?.vehicle_type === 'car' ? 'car' : 'ambulance');

  const [is3D, setIs3D] = useState(true);
  const is3DRef = useRef(is3D);
  is3DRef.current = is3D;
  const [replayNonce, setReplayNonce] = useState(0);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<number | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<Edge | null>(null);

  // Refs for stable click handlers inside MapLibre callbacks
  const pickModeRef = useRef(pickMode);
  pickModeRef.current = pickMode;
  const onSelectSourceRef = useRef(onSelectSource);
  onSelectSourceRef.current = onSelectSource;
  const onSelectDestinationRef = useRef(onSelectDestination);
  onSelectDestinationRef.current = onSelectDestination;
  const onSelectCustomPointRef = useRef(onSelectCustomPoint);
  onSelectCustomPointRef.current = onSelectCustomPoint;
  const onSelectEdgeRef = useRef(onSelectEdge);
  onSelectEdgeRef.current = onSelectEdge;
  const graphRef = useRef(graph);
  graphRef.current = graph;

  const routeColor = isBaseline ? '#ffb300' : '#00e5ff';

  const stitchedRouteCoords = useMemo(() => {
    const combined: LngLat[] = [];
    const appendPoint = (pt: LngLat) => {
      const last = combined[combined.length - 1];
      if (!last || Math.hypot(last[0] - pt[0], last[1] - pt[1]) > 1e-6) {
        combined.push(pt);
      }
    };

    if (customSource?.connector_geom) {
      for (const pt of customSource.connector_geom) appendPoint([pt[0], pt[1]]);
    }

    if (activePath && activePath.length >= 2) {
      for (const pt of stitchPathCoordinates(activePath, graph)) appendPoint(pt);
    } else if (activePath && activePath.length === 1) {
      const nc = graph.meta?.node_coords?.[String(activePath[0])];
      if (nc) appendPoint([nc.lon, nc.lat]);
    }

    if (customDestination?.connector_geom) {
      for (const pt of customDestination.connector_geom) appendPoint([pt[0], pt[1]]);
    }

    return combined;
  }, [activePath, customDestination, customSource, graph]);

  const edgesGeoJSON = useMemo(() => {
    const nodeCoords = graph.meta?.node_coords;
    const edgeMeta = graph.meta?.edge_meta;
    if (!nodeCoords) return { type: 'FeatureCollection' as const, features: [] };

    const sortedEdges = [...graph.edges].sort((a, b) => {
      const score = (e: Edge) =>
        e.id === selectedEdgeId
          ? 4
          : e.blocked
            ? 3
            : (e.congestion_multiplier ?? 1) > 1.0
              ? 2
              : 1;
      return score(a) - score(b);
    });

    const seenFreePairs = new Set<string>();
    const features = sortedEdges
      .filter((edge) => {
        const isModified =
          Boolean(edge.blocked) ||
          (edge.congestion_multiplier ?? 1) > 1.0 ||
          edge.id === selectedEdgeId;
        if (isModified) return true;
        const pairKey = `${Math.min(edge.source, edge.target)}-${Math.max(edge.source, edge.target)}`;
        if (seenFreePairs.has(pairKey)) return false;
        seenFreePairs.add(pairKey);
        return true;
      })
      .map((edge) => {
        const geom = edgeMeta?.[String(edge.id)]?.geom;
        const nu = nodeCoords[String(edge.source)];
        const nv = nodeCoords[String(edge.target)];
        const coordinates: LngLat[] =
          geom && geom.length >= 2
            ? geom.map((pt) => [pt[0], pt[1]])
            : nu && nv
              ? [
                  [nu.lon, nu.lat],
                  [nv.lon, nv.lat],
                ]
              : [];

        const mult = edge.congestion_multiplier ?? 1.0;
        const isBlocked = Boolean(edge.blocked);
        const isSelected = edge.id === selectedEdgeId;
        let state = 'free';
        if (isSelected) state = 'selected';
        else if (isBlocked) state = 'blocked';
        else if (mult >= 3.0) state = 'severe';
        else if (mult > 1.0) state = 'congested';

        return {
          type: 'Feature' as const,
          properties: {
            edge_id: edge.id,
            state,
            mult,
            blocked: isBlocked,
            speed_kmh: edge.speed_kmh,
            road_name: edgeMeta?.[String(edge.id)]?.road_name ?? `${edge.source}→${edge.target}`,
          },
          geometry: {
            type: 'LineString' as const,
            coordinates,
          },
        };
      });

    return { type: 'FeatureCollection' as const, features };
  }, [graph, selectedEdgeId]);

  const routeGeoJSON = useMemo(() => {
    if (stitchedRouteCoords.length < 2) {
      return { type: 'FeatureCollection' as const, features: [] };
    }
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: { color: routeColor },
          geometry: {
            type: 'LineString' as const,
            coordinates: stitchedRouteCoords,
          },
        },
      ],
    };
  }, [routeColor, stitchedRouteCoords]);

  const extraRoutesGeoJSON = useMemo(() => {
    const features = extraRoutes
      .map((rt, idx) => {
        const coords = stitchPathCoordinates(rt.path, graph);
        if (coords.length < 2) return null;
        return {
          type: 'Feature' as const,
          properties: { color: rt.color, label: rt.label ?? `Route ${idx + 1}` },
          geometry: {
            type: 'LineString' as const,
            coordinates: coords,
          },
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);

    return { type: 'FeatureCollection' as const, features };
  }, [extraRoutes, graph]);

  const nodesGeoJSON = useMemo(() => {
    const nodeCoords = graph.meta?.node_coords;
    if (!nodeCoords) return { type: 'FeatureCollection' as const, features: [] };
    const routeSet = new Set(activePath ?? []);
    const badgeMap = new Map<number, NodeBadgeMarker>();
    for (const b of badgeMarkers) badgeMap.set(b.nodeId, b);

    const features = graph.nodes
      .map((node) => {
        const nc = nodeCoords[String(node.id)];
        if (!nc) return null;
        const isSrc = !hideSingleEndpoints && node.id === source;
        const isDst = !hideSingleEndpoints && node.id === destination;
        const badge = badgeMap.get(node.id);
        const onRoute = routeSet.has(node.id);
        const isHospital = nc.role === 'hospital' || nc.kind === 'hospital';

        let color = isHospital ? '#38bdf8' : '#849396';
        let radius = isHospital ? 6.5 : 4.5;
        if (onRoute) {
          color = routeColor;
          radius = 5.5;
        }
        if (isSrc) {
          color = '#05e777';
          radius = 8.5;
        } else if (isDst) {
          color = '#ff3d71';
          radius = 8.5;
        } else if (badge) {
          color = badge.color;
          radius = 8.5;
        }

        return {
          type: 'Feature' as const,
          properties: {
            node_id: node.id,
            label: node.label,
            role: nc.role ?? nc.kind ?? 'junction',
            color,
            radius,
          },
          geometry: {
            type: 'Point' as const,
            coordinates: [nc.lon, nc.lat] as LngLat,
          },
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);

    return { type: 'FeatureCollection' as const, features };
  }, [activePath, badgeMarkers, destination, graph, hideSingleEndpoints, routeColor, source]);

  // Initialize MapLibre GL once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const center = graph.meta?.bounds?.center ?? [73.8567, 18.5204];

    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        center,
        zoom: 12.15,
        pitch: 48,
        bearing: -14,
        style: {
          version: 8,
          glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
          sources: {
            openmaptiles: {
              type: 'vector',
              url: 'https://tiles.openfreemap.org/backup_planet',
            },
          },
          layers: [
            {
              id: 'obsidian-bg',
              type: 'background',
              paint: { 'background-color': '#050814' },
            },
            {
              id: 'pune-landuse',
              type: 'fill',
              source: 'openmaptiles',
              'source-layer': 'landuse',
              paint: { 'fill-color': '#0b101d', 'fill-opacity': 0.85 },
            },
            {
              id: 'pune-park',
              type: 'fill',
              source: 'openmaptiles',
              'source-layer': 'park',
              paint: { 'fill-color': '#0a1c17', 'fill-opacity': 0.85 },
            },
            {
              id: 'pune-water',
              type: 'fill',
              source: 'openmaptiles',
              'source-layer': 'water',
              paint: { 'fill-color': '#091a33' },
            },
            {
              id: 'pune-waterway',
              type: 'line',
              source: 'openmaptiles',
              'source-layer': 'waterway',
              paint: { 'line-color': '#0d2647', 'line-width': 2.0 },
            },
            {
              id: 'pune-roads-minor',
              type: 'line',
              source: 'openmaptiles',
              'source-layer': 'transportation',
              filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'track', 'path']]],
              minzoom: 12,
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: { 'line-color': '#182235', 'line-width': 1.1 },
            },
            {
              id: 'pune-roads-major',
              type: 'line',
              source: 'openmaptiles',
              'source-layer': 'transportation',
              filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk']]],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: { 'line-color': '#253852', 'line-width': 2.2 },
            },
            {
              id: 'pune-roads-motorway',
              type: 'line',
              source: 'openmaptiles',
              'source-layer': 'transportation',
              filter: ['==', ['get', 'class'], 'motorway'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: { 'line-color': '#325175', 'line-width': 3.0 },
            },
            {
              id: 'pune-3d-buildings',
              type: 'fill-extrusion',
              source: 'openmaptiles',
              'source-layer': 'building',
              minzoom: 12.5,
              paint: {
                'fill-extrusion-color': '#171f31',
                'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12],
                'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
                'fill-extrusion-opacity': 0.8,
              },
            },
            {
              id: 'pune-road-labels',
              type: 'symbol',
              source: 'openmaptiles',
              'source-layer': 'transportation_name',
              minzoom: 13,
              filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'trunk', 'motorway']]],
              layout: {
                'symbol-placement': 'line',
                'text-field': ['get', 'name'],
                'text-font': ['Noto Sans Regular'],
                'text-size': 10,
              },
              paint: {
                'text-color': '#6e879c',
                'text-halo-color': '#050814',
                'text-halo-width': 1.2,
              },
            },
            {
              id: 'pune-place-labels',
              type: 'symbol',
              source: 'openmaptiles',
              'source-layer': 'place',
              filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'suburb', 'neighbourhood']]],
              layout: {
                'text-field': ['get', 'name'],
                'text-font': ['Noto Sans Regular'],
                'text-size': 11.5,
              },
              paint: {
                'text-color': '#9fb3c4',
                'text-halo-color': '#050814',
                'text-halo-width': 1.6,
              },
            },
          ],
        },
      });

      mapRef.current = map;

      map.on('load', () => {
        mapReadyRef.current = true;

        map.addSource('pune-edges', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addSource('pune-route', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addSource('pune-extra-routes', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addSource('pune-nodes', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });

        // Base road segments colored by traffic state
        map.addLayer({
          id: 'pune-edges-line',
          type: 'line',
          source: 'pune-edges',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': [
              'match',
              ['get', 'state'],
              'selected',
              '#c3f5ff',
              'blocked',
              '#ff3d71',
              'severe',
              '#ff6d00',
              'congested',
              '#ffb300',
              '#3b494c',
            ],
            'line-width': [
              'match',
              ['get', 'state'],
              'selected',
              4.6,
              'blocked',
              3.4,
              'severe',
              4.0,
              'congested',
              3.4,
              2.2,
            ],
            'line-opacity': [
              'match',
              ['get', 'state'],
              'free',
              0.72,
              0.94,
            ],
          },
        });

        // Blocked dashed highlight
        map.addLayer({
          id: 'pune-edges-blocked-dash',
          type: 'line',
          source: 'pune-edges',
          filter: ['==', ['get', 'blocked'], true],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#ffb4ab',
            'line-width': 2.0,
            'line-dasharray': [2, 2],
          },
        });

        // Invisible wide hit target for easy clicking
        map.addLayer({
          id: 'pune-edges-hit',
          type: 'line',
          source: 'pune-edges',
          paint: {
            'line-color': '#000000',
            'line-width': 14,
            'line-opacity': 0,
          },
        });

        // Multi-dispatch routes (Fleet Dispatch — glowing beams when paths finalize)
        map.addLayer({
          id: 'pune-extra-routes-bloom',
          type: 'line',
          source: 'pune-extra-routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 22,
            'line-blur': 12,
            'line-opacity': 0.42,
          },
        });
        map.addLayer({
          id: 'pune-extra-routes-halo',
          type: 'line',
          source: 'pune-extra-routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 13,
            'line-blur': 5,
            'line-opacity': 0.65,
          },
        });
        map.addLayer({
          id: 'pune-extra-routes-core',
          type: 'line',
          source: 'pune-extra-routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 4.6,
            'line-opacity': 0.98,
          },
        });
        map.addLayer({
          id: 'pune-extra-routes-filament',
          type: 'line',
          source: 'pune-extra-routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#ffffff',
            'line-width': 1.4,
            'line-opacity': 0.72,
          },
        });

        // Optimal route halo + glowing electric cyan core
        map.addLayer({
          id: 'pune-route-halo',
          type: 'line',
          source: 'pune-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 12,
            'line-blur': 6,
            'line-opacity': 0.45,
          },
        });
        map.addLayer({
          id: 'pune-route-core',
          type: 'line',
          source: 'pune-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#c3f5ff',
            'line-width': 4.2,
            'line-opacity': 0.96,
          },
        });

        // Pune intersections & hospital points
        map.addLayer({
          id: 'pune-nodes-circle',
          type: 'circle',
          source: 'pune-nodes',
          paint: {
            'circle-radius': ['get', 'radius'],
            'circle-color': ['get', 'color'],
            'circle-stroke-color': '#050814',
            'circle-stroke-width': 2,
          },
        });

        map.addLayer({
          id: 'pune-nodes-label',
          type: 'symbol',
          source: 'pune-nodes',
          minzoom: 11.4,
          layout: {
            'text-field': ['get', 'label'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 10.5,
            'text-offset': [0, 1.35],
            'text-anchor': 'top',
            'text-allow-overlap': false,
          },
          paint: {
            'text-color': '#dfe1f4',
            'text-halo-color': '#050814',
            'text-halo-width': 1.5,
          },
        });

        // Node interaction
        map.on('click', 'pune-nodes-circle', (ev: maplibregl.MapLayerMouseEvent) => {
          const feat = ev.features?.[0];
          const nid = feat?.properties?.node_id;
          if (typeof nid === 'number') {
            if (pickModeRef.current === 'source') onSelectSourceRef.current(nid);
            else onSelectDestinationRef.current(nid);
          }
        });
        map.on('mousemove', 'pune-nodes-circle', (ev: maplibregl.MapLayerMouseEvent) => {
          map.getCanvas().style.cursor = 'pointer';
          const nid = ev.features?.[0]?.properties?.node_id;
          if (typeof nid === 'number') {
            setHoveredNodeId(nid);
            setHoveredEdge(null);
          }
        });
        map.on('mouseleave', 'pune-nodes-circle', () => {
          map.getCanvas().style.cursor = '';
          setHoveredNodeId(null);
        });

        // General map click: pick ANY custom location in Pune when picking Source/Destination
        map.on('click', (ev: maplibregl.MapMouseEvent) => {
          const nodeHits = map.queryRenderedFeatures(ev.point, { layers: ['pune-nodes-circle'] });
          if (nodeHits.length > 0) return;

          if (pickModeRef.current === 'inspect') {
            const edgeHits = map.queryRenderedFeatures(ev.point, { layers: ['pune-edges-hit'] });
            const eid = edgeHits[0]?.properties?.edge_id;
            if (typeof eid === 'number') onSelectEdgeRef.current(eid);
            return;
          }

          if (onSelectCustomPointRef.current) {
            onSelectCustomPointRef.current(
              ev.lngLat.lat,
              ev.lngLat.lng,
              pickModeRef.current
            );
          } else {
            const edgeHits = map.queryRenderedFeatures(ev.point, { layers: ['pune-edges-hit'] });
            const eid = edgeHits[0]?.properties?.edge_id;
            if (typeof eid === 'number') onSelectEdgeRef.current(eid);
          }
        });

        // Road edge hover inspection
        map.on('mousemove', 'pune-edges-hit', (ev: maplibregl.MapLayerMouseEvent) => {
          const nodeHits = map.queryRenderedFeatures(ev.point, { layers: ['pune-nodes-circle'] });
          if (nodeHits.length > 0) return;
          if (pickModeRef.current === 'inspect') {
            map.getCanvas().style.cursor = 'pointer';
          }
          const eid = ev.features?.[0]?.properties?.edge_id;
          if (typeof eid === 'number') {
            const found = graphRef.current.edges.find((e) => e.id === eid) ?? null;
            setHoveredEdge(found);
            setHoveredNodeId(null);
          }
        });
        map.on('mouseleave', 'pune-edges-hit', () => {
          if (pickModeRef.current === 'inspect') {
            map.getCanvas().style.cursor = '';
          }
          setHoveredEdge(null);
        });
      });

      map.on('error', () => {
        // Ignore transient external tile glitches without crashing interactive route overlays
      });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL initialization unavailable.');
    }

    return () => {
      mapReadyRef.current = false;
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      ambulanceMarkerRef.current?.remove();
      ambulanceMarkerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // Initialize MapLibre once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push GeoJSON updates into MapLibre whenever graph/route/selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applySources = () => {
      const edgeSrc = map.getSource('pune-edges') as maplibregl.GeoJSONSource | undefined;
      edgeSrc?.setData(edgesGeoJSON);

      const routeSrc = map.getSource('pune-route') as maplibregl.GeoJSONSource | undefined;
      routeSrc?.setData(routeGeoJSON);

      const extraSrc = map.getSource('pune-extra-routes') as maplibregl.GeoJSONSource | undefined;
      extraSrc?.setData(extraRoutesGeoJSON);

      const nodeSrc = map.getSource('pune-nodes') as maplibregl.GeoJSONSource | undefined;
      nodeSrc?.setData(nodesGeoJSON);
    };

    if (mapReadyRef.current) {
      applySources();
    } else {
      map.once('load', applySources);
    }
  }, [edgesGeoJSON, extraRoutesGeoJSON, nodesGeoJSON, routeGeoJSON]);

  // Reframe map camera and city label visibility whenever switching between Pune city & Country highway graphs
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const fitActiveBounds = () => {
      if (map.getLayer('pune-nodes-label')) {
        map.setLayerZoomRange('pune-nodes-label', isCountryMap ? 1 : 11.4, 24);
      }
      const b = graph.meta?.bounds;
      if (isCountryMap && b) {
        map.fitBounds(
          [
            [b.lon_min, b.lat_min],
            [b.lon_max, b.lat_max],
          ],
          {
            padding: 68,
            pitch: is3DRef.current ? 42 : 0,
            bearing: is3DRef.current ? -10 : 0,
            maxZoom: 11.5,
            duration: 750,
          }
        );
      } else {
        const center = b?.center ?? [73.8567, 18.5204];
        map.flyTo({
          center,
          zoom: 12.15,
          pitch: is3DRef.current ? 48 : 0,
          bearing: is3DRef.current ? -14 : 0,
          duration: 750,
        });
      }
    };

    if (mapReadyRef.current) {
      fitActiveBounds();
    } else {
      map.once('load', fitActiveBounds);
    }
  }, [graph.generated_at, graph.meta?.bounds, isCountryMap]);

  // Toggle CARTO Dark Matter / TomTom Night basemaps + Live Traffic Flow raster overlays via backend tile proxy
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const serverHasTomTom = Boolean(graph.meta?.live_tomtom_configured);
    const serverHasCarto = Boolean(graph.meta?.live_carto_configured);
    const trimmed = tomtomApiKey.trim();
    const hasTomTomKey = serverHasTomTom || trimmed.length > 0;
    const keySuffix = trimmed.length > 0 ? `?api_key=${encodeURIComponent(trimmed)}` : '';

    const syncTiles = () => {
      if (map.getLayer('tomtom-traffic-layer')) map.removeLayer('tomtom-traffic-layer');
      if (map.getSource('tomtom-traffic-source')) map.removeSource('tomtom-traffic-source');
      if (map.getLayer('tomtom-night-layer')) map.removeLayer('tomtom-night-layer');
      if (map.getSource('tomtom-night-source')) map.removeSource('tomtom-night-source');
      if (map.getLayer('carto-dark-layer')) map.removeLayer('carto-dark-layer');
      if (map.getSource('carto-dark-source')) map.removeSource('carto-dark-source');

      if (serverHasCarto) {
        map.addSource('carto-dark-source', {
          type: 'raster',
          tiles: [`${API_BASE}/api/traffic/tiles/carto_dark/{z}/{x}/{y}.png`],
          tileSize: 256,
        });
        map.addLayer(
          {
            id: 'carto-dark-layer',
            type: 'raster',
            source: 'carto-dark-source',
            paint: { 'raster-opacity': 0.85 },
          },
          'pune-3d-buildings'
        );
      } else if (hasTomTomKey) {
        map.addSource('tomtom-night-source', {
          type: 'raster',
          tiles: [`${API_BASE}/api/traffic/tiles/night/{z}/{x}/{y}.png${keySuffix}`],
          tileSize: 256,
        });
        map.addLayer(
          {
            id: 'tomtom-night-layer',
            type: 'raster',
            source: 'tomtom-night-source',
            paint: { 'raster-opacity': 0.72 },
          },
          'pune-3d-buildings'
        );
      }

      if (showTomTomLayer && hasTomTomKey) {
        map.addSource('tomtom-traffic-source', {
          type: 'raster',
          tiles: [`${API_BASE}/api/traffic/tiles/flow/{z}/{x}/{y}.png${keySuffix}`],
          tileSize: 256,
        });
        map.addLayer(
          {
            id: 'tomtom-traffic-layer',
            type: 'raster',
            source: 'tomtom-traffic-source',
            paint: { 'raster-opacity': 0.78 },
          },
          'pune-edges-line'
        );
      }
    };

    if (mapReadyRef.current) syncTiles();
    else map.once('load', syncTiles);
  }, [
    graph.meta?.live_carto_configured,
    graph.meta?.live_tomtom_configured,
    showTomTomLayer,
    tomtomApiKey,
  ]);

  // Manage pulsing HTML pin markers on Source, Destination (including arbitrary Pune pins), and Dispatch Badges
  useEffect(() => {
    const map = mapRef.current;
    const nodeCoords = graph.meta?.node_coords;
    if (!map || !nodeCoords) return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    const pinSpecs: Array<{
      lon: number;
      lat: number;
      badgeText: string;
      color: string;
      glow: string;
    }> = [];

    if (!hideSingleEndpoints) {
      if (customSource) {
        pinSpecs.push({
          lon: customSource.lon,
          lat: customSource.lat,
          badgeText: `YOU · ${customSource.label.slice(0, 22)}`,
          color: '#05e777',
          glow: 'rgba(5,231,119,0.45)',
        });
      } else {
        const sc = nodeCoords[String(source)];
        if (sc) {
          pinSpecs.push({
            lon: sc.lon,
            lat: sc.lat,
            badgeText: isCountryMap ? `ORIGIN · ${sc.label.slice(0, 18)}` : 'MY LOCATION',
            color: '#05e777',
            glow: 'rgba(5,231,119,0.45)',
          });
        }
      }

      if (customDestination) {
        pinSpecs.push({
          lon: customDestination.lon,
          lat: customDestination.lat,
          badgeText: `DST · ${customDestination.label.slice(0, 22)}`,
          color: '#ff3d71',
          glow: 'rgba(255,61,113,0.45)',
        });
      } else {
        const dc = nodeCoords[String(destination)];
        if (dc) {
          const isHosp = dc.kind === 'hospital' || (dc.label ?? '').toLowerCase().includes('hospital');
          pinSpecs.push({
            lon: dc.lon,
            lat: dc.lat,
            badgeText: isCountryMap
              ? `DEST · ${dc.label.slice(0, 18)}`
              : isHosp
                ? `HOSPITAL · ${dc.label.slice(0, 20)}`
                : 'TARGET DST',
            color: '#ff3d71',
            glow: 'rgba(255,61,113,0.45)',
          });
        }
      }
    }

    for (const b of badgeMarkers) {
      const bc = nodeCoords[String(b.nodeId)];
      if (bc) {
        pinSpecs.push({
          lon: bc.lon,
          lat: bc.lat,
          badgeText: `${b.label} ${b.nodeId}`,
          color: b.color,
          glow: `${b.color}66`,
        });
      }
    }

    for (const spec of pinSpecs) {
      const el = document.createElement('div');
      el.className = 'pointer-events-none flex flex-col items-center';
      el.innerHTML = `
        <div style="background:#0a0e1a;border:1px solid ${spec.color};color:${spec.color};box-shadow:0 0 12px ${spec.glow};font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;padding:2px 6px;border-radius:4px;white-space:nowrap;margin-bottom:4px;">
          ${spec.badgeText}
        </div>
        <div style="width:2px;height:14px;background:${spec.color};opacity:0.85;"></div>
        <div style="width:10px;height:10px;border-radius:9999px;background:${spec.color};border:2px solid #050814;box-shadow:0 0 10px ${spec.color};"></div>
      `;
      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([spec.lon, spec.lat])
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [
    badgeMarkers,
    customDestination,
    customSource,
    destination,
    graph,
    hideSingleEndpoints,
    isCountryMap,
    source,
  ]);

  // Animate emergency vehicle marker ONCE along the computed route, then keep path highlighted cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    if (stitchedRouteCoords.length < 2) {
      ambulanceMarkerRef.current?.remove();
      ambulanceMarkerRef.current = null;
      return;
    }

    const initialHeading = computeHeadingDeg(stitchedRouteCoords[0], stitchedRouteCoords[1]);
    const vehicleSvgMarkup =
      resolvedVehicleType === 'car'
        ? `
            <svg width="34" height="20" viewBox="-17 -10 34 20" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="-15" y="-7.8" width="30" height="15.6" rx="5.2" fill="#38bdf8" stroke="#050814" stroke-width="1.6"/>
              <rect x="-7.5" y="-5.6" width="14" height="11.2" rx="2.6" fill="#0a0e1a"/>
              <rect x="-4.5" y="-4.6" width="7" height="9.2" rx="1.6" fill="#7dd3fc"/>
              <rect x="11.2" y="-5.8" width="3" height="3.2" rx="0.9" fill="#fef08a"/>
              <rect x="11.2" y="2.6" width="3" height="3.2" rx="0.9" fill="#fef08a"/>
              <rect x="-14.4" y="-5.5" width="2.2" height="11" rx="0.8" fill="#ff3d71"/>
            </svg>
          `
        : `
            <svg width="34" height="22" viewBox="-17 -11 34 22" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="-15" y="-8.5" width="30" height="17" rx="4" fill="#f8fafc" stroke="#050814" stroke-width="1.6"/>
              <rect x="-15" y="-8.5" width="4" height="17" rx="1.5" fill="#ff3d71"/>
              <rect x="6" y="-6" width="6" height="12" rx="1.8" fill="#0a0e1a"/>
              <rect x="1.5" y="-4.8" width="2.8" height="4.4" rx="0.8" fill="#ff3d71"/>
              <rect x="1.5" y="0.4" width="2.8" height="4.4" rx="0.8" fill="#00e5ff"/>
              <rect x="-5.5" y="-4.8" width="2.6" height="9.6" rx="0.5" fill="#ef4444"/>
              <rect x="-9" y="-1.3" width="9.6" height="2.6" rx="0.5" fill="#ef4444"/>
            </svg>
          `;

    if (!ambulanceMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'pointer-events-none relative flex items-center justify-center';
      el.innerHTML = `
        <div style="width:42px;height:42px;border-radius:9999px;background:radial-gradient(circle,rgba(0,229,255,0.34) 0%,rgba(255,61,113,0.16) 62%,transparent 100%);display:flex;align-items:center;justify-content:center;">
          <div data-ambulance-rot style="transform:rotate(${initialHeading.toFixed(1)}deg);filter:drop-shadow(0 2px 6px rgba(0,229,255,0.65));transition:none;">
            ${vehicleSvgMarkup}
          </div>
        </div>
      `;
      ambulanceMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(stitchedRouteCoords[0])
        .addTo(map);
    } else {
      ambulanceMarkerRef.current.setLngLat(stitchedRouteCoords[0]);
      const rotEl = ambulanceMarkerRef.current
        .getElement()
        .querySelector('[data-ambulance-rot]') as HTMLElement | null;
      if (rotEl) {
        rotEl.innerHTML = vehicleSvgMarkup;
        rotEl.style.transform = `rotate(${initialHeading.toFixed(1)}deg)`;
      }
    }

    const startTime = performance.now();
    const durationMs = 3600;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const sample = interpolateAlongRoute(stitchedRouteCoords, progress);
      if (sample && ambulanceMarkerRef.current) {
        ambulanceMarkerRef.current.setLngLat(sample.coord);
        const rotEl = ambulanceMarkerRef.current
          .getElement()
          .querySelector('[data-ambulance-rot]') as HTMLElement | null;
        if (rotEl) {
          rotEl.style.transform = `rotate(${sample.angleDeg.toFixed(1)}deg)`;
        }
      }
      if (progress < 1) {
        animFrameRef.current = requestAnimationFrame(tick);
      } else {
        animFrameRef.current = null;
      }
    };

    animFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, [replayNonce, resolvedVehicleType, stitchedRouteCoords]);

  // Pulse intense outer bloom briefly when Fleet Dispatch finalizes multi-route paths
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || extraRoutes.length === 0) return;
    let rafId: number | null = null;
    const tStart = performance.now();
    const duration = 1800;

    const pulseFrame = (now: number) => {
      const p = Math.min(1, (now - tStart) / duration);
      const wave = Math.sin(p * Math.PI * 2) * (1 - p);
      if (map.getLayer('pune-extra-routes-bloom')) {
        map.setPaintProperty('pune-extra-routes-bloom', 'line-opacity', 0.42 + 0.34 * Math.max(0, wave));
        map.setPaintProperty('pune-extra-routes-bloom', 'line-width', 22 + 10 * Math.max(0, wave));
      }
      if (map.getLayer('pune-extra-routes-halo')) {
        map.setPaintProperty('pune-extra-routes-halo', 'line-opacity', 0.65 + 0.25 * Math.max(0, wave));
      }
      if (p < 1) {
        rafId = requestAnimationFrame(pulseFrame);
      }
    };
    rafId = requestAnimationFrame(pulseFrame);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [extraRoutes]);

  const toggle3DPitch = () => {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({
      pitch: next ? (isCountryMap ? 42 : 48) : 0,
      bearing: next ? (isCountryMap ? -10 : -14) : 0,
      duration: 700,
    });
  };

  const resetCamera = () => {
    const b = graph.meta?.bounds;
    if (isCountryMap && b) {
      mapRef.current?.fitBounds(
        [
          [b.lon_min, b.lat_min],
          [b.lon_max, b.lat_max],
        ],
        {
          padding: 68,
          pitch: is3D ? 42 : 0,
          bearing: is3D ? -10 : 0,
          maxZoom: 11.5,
          duration: 850,
        }
      );
      return;
    }
    const center = b?.center ?? [73.8567, 18.5204];
    mapRef.current?.flyTo({
      center,
      zoom: 12.15,
      pitch: is3D ? 48 : 0,
      bearing: is3D ? -14 : 0,
      duration: 850,
    });
  };

  const hoveredRoadName = hoveredEdge
    ? graph.meta?.edge_meta?.[String(hoveredEdge.id)]?.road_name ??
      `${hoveredEdge.source} → ${hoveredEdge.target}`
    : null;

  if (webglError) {
    return (
      <div className="space-y-2">
        <div className="rounded-lg border border-[#ffb300]/40 bg-[#ffb300]/10 px-3 py-2 text-xs text-[#ffe082]">
          WebGL 3D Map unavailable ({webglError}); showing SVG graph fallback.
        </div>
        <CityGraphSVG
          graph={graph}
          source={source}
          destination={destination}
          activePath={activePath}
          isBaseline={isBaseline}
          vehicleType={resolvedVehicleType}
          extraRoutes={extraRoutes}
          badgeMarkers={badgeMarkers}
          hideSingleEndpoints={hideSingleEndpoints}
          pickMode={pickMode}
          selectedEdgeId={selectedEdgeId}
          onSelectSource={onSelectSource}
          onSelectDestination={onSelectDestination}
          onSelectEdge={onSelectEdge}
        />
      </div>
    );
  }

  return (
    <div className="relative rounded-xl tac-panel overflow-hidden">
      {/* Top Map Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3b494c]/45 bg-[#0a0e1a]/95 px-3.5 py-2.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-[#bac9cc] font-mono">
          <span className="rounded border border-[#00e5ff]/40 bg-[#00e5ff]/10 px-2 py-0.5 text-[10px] font-bold text-[#00e5ff] uppercase">
            {isCountryMap ? 'COUNTRY HIGHWAY 3D MAP' : 'PUNE REAL 3D MAP'}
          </span>
          {!hideSingleEndpoints && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#05e777] shadow-[0_0_8px_#05e777]" />
                {customSource ? customSource.label : graph.nodes[source]?.label ?? `Node ${source}`}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#ff3d71] shadow-[0_0_8px_#ff3d71]" />
                {customDestination
                  ? customDestination.label
                  : graph.nodes[destination]?.label ?? `Node ${destination}`}
              </span>
            </>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-1 w-4 rounded-full"
              style={{ backgroundColor: routeColor, boxShadow: `0 0 8px ${routeColor}` }}
            />
            {isBaseline ? 'BFS Hop Path' : 'Optimal Route'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 font-mono">
          {stitchedRouteCoords.length >= 2 && (
            <button
              type="button"
              onClick={() => setReplayNonce((n) => n + 1)}
              className="rounded-md border border-[#3b494c]/70 bg-[#171b28] px-2.5 py-1 text-[11px] text-[#00e5ff] hover:bg-[#262937]"
              title="Replay route traversal once"
            >
              Replay
            </button>
          )}
          <button
            type="button"
            onClick={toggle3DPitch}
            className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-all ${
              is3D
                ? 'border-[#00e5ff]/60 bg-[#00e5ff] text-[#00363d] shadow-glow-cyan'
                : 'border-[#3b494c] bg-[#171b28] text-[#bac9cc] hover:bg-[#262937]'
            }`}
          >
            {is3D ? (isCountryMap ? '3D Perspective' : '3D Buildings (48°)') : '2D Top-Down'}
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
            className="rounded-md border border-[#3b494c]/60 bg-[#171b28] px-2 py-1 text-[#dfe1f4] hover:bg-[#262937]"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
            className="rounded-md border border-[#3b494c]/60 bg-[#171b28] px-2 py-1 text-[#dfe1f4] hover:bg-[#262937]"
          >
            −
          </button>
          <button
            type="button"
            onClick={resetCamera}
            className="rounded-md border border-[#3b494c]/60 bg-[#171b28] px-2.5 py-1 text-[#bac9cc] hover:bg-[#262937]"
          >
            {isCountryMap ? 'Fit Country' : 'Center Pune'}
          </button>
        </div>
      </div>

      {/* Live Traffic Mode Pill Floating Over Top-Left */}
      <div className="relative h-[540px] w-full bg-[#050814]">
        <div ref={containerRef} className="h-full w-full" />

        {graph.meta?.preset_label && (
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-md border border-[#3b494c]/70 bg-[#0a0e1a]/90 px-2.5 py-1 font-mono text-[10px] text-[#dfe1f4] backdrop-blur-md">
            <span
              className={`h-2 w-2 rounded-full ${
                graph.meta.traffic_source === 'tomtom_live' ? 'bg-[#05e777] animate-pulse' : 'bg-[#00e5ff]'
              }`}
            />
            <span>{graph.meta.preset_label}</span>
          </div>
        )}
      </div>

      {/* Bottom Hover Inspection Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#3b494c]/45 bg-[#0a0e1a] px-3.5 py-2 text-[11px] font-mono text-[#bac9cc]">
        {hoveredEdge ? (
          <span>
            <span className="text-[#00e5ff]">{hoveredRoadName}</span> (#{hoveredEdge.id}:{' '}
            {hoveredEdge.source} → {hoveredEdge.target}) | {hoveredEdge.distance_km.toFixed(2)} km @{' '}
            {hoveredEdge.speed_kmh.toFixed(0)} km/h |{' '}
            {(hoveredEdge.travel_time_min * (hoveredEdge.congestion_multiplier ?? 1)).toFixed(2)} min |{' '}
            {hoveredEdge.blocked ? (
              <span className="text-[#ff3d71] font-semibold">BLOCKED</span>
            ) : (
              <span>Live Flow {(hoveredEdge.congestion_multiplier ?? 1).toFixed(2)}x</span>
            )}
          </span>
        ) : hoveredNodeId !== null ? (
          <span>
            <span className="text-[#00e5ff]">
              {graph.nodes[hoveredNodeId]?.label ?? hoveredNodeId}
            </span>{' '}
            (Node #{hoveredNodeId}) — click to set{' '}
            {isCountryMap
              ? pickMode === 'source'
                ? 'Origin City'
                : 'Destination City'
              : pickMode === 'source'
                ? 'My Location'
                : 'Destination Hospital'}
          </span>
        ) : (
          <span>
            {pickMode === 'inspect'
              ? 'Click any corridor to inspect live speed & distance, drag to pan, scroll to zoom.'
              : isCountryMap
                ? `Click any city marker to set ${
                    pickMode === 'source' ? 'Origin City' : 'Destination City'
                  }. Car drives once and leaves highway highlighted.`
                : `Click ANYWHERE in Pune to set ${
                    pickMode === 'source' ? 'your Current Location' : 'Destination Hospital'
                  }. Ambulance drives once and leaves route highlighted.`}
          </span>
        )}
      </div>
    </div>
  );
};
