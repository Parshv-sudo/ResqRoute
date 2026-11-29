import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

if (typeof window !== 'undefined') {
  maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.origin).href);
}
import type { CityGraph, Edge } from '../types/contracts';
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
  activePath: number[] | null;
  isBaseline?: boolean;
  extraRoutes?: ExtraRouteOverlay[];
  badgeMarkers?: NodeBadgeMarker[];
  hideSingleEndpoints?: boolean;
  pickMode: MapPickMode;
  selectedEdgeId: number | null;
  tomtomApiKey?: string;
  showTomTomLayer?: boolean;
  onSelectSource: (nodeId: number) => void;
  onSelectDestination: (nodeId: number) => void;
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

function hasPuneGeography(graph: CityGraph): boolean {
  return Boolean(
    graph.meta?.map_mode === 'pune' &&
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

function interpolateAlongRoute(coords: LngLat[], tNormalized: number): LngLat | null {
  if (coords.length === 0) return null;
  if (coords.length === 1) return coords[0];
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i + 1 < coords.length; i++) {
    const dx = coords[i + 1][0] - coords[i][0];
    const dy = coords[i + 1][1] - coords[i][1];
    const len = Math.hypot(dx, dy);
    segLens.push(len);
    total += len;
  }
  if (total <= 0) return coords[0];

  const target = (tNormalized % 1) * total;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const seg = segLens[i];
    if (acc + seg >= target || i === segLens.length - 1) {
      const ratio = seg > 0 ? Math.min(1, Math.max(0, (target - acc) / seg)) : 0;
      const p1 = coords[i];
      const p2 = coords[i + 1];
      return [p1[0] + (p2[0] - p1[0]) * ratio, p1[1] + (p2[1] - p1[1]) * ratio];
    }
    acc += seg;
  }
  return coords[coords.length - 1];
}

export const PuneMap3D: React.FC<PuneMap3DProps> = (props) => {
  if (!hasPuneGeography(props.graph)) {
    return <CityGraphSVG {...props} />;
  }
  return <PuneMap3DCanvas {...props} />;
};

const PuneMap3DCanvas: React.FC<PuneMap3DProps> = ({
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
  tomtomApiKey = '',
  showTomTomLayer = false,
  onSelectSource,
  onSelectDestination,
  onSelectEdge,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReadyRef = useRef<boolean>(false);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const ambulanceMarkerRef = useRef<maplibregl.Marker | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const [is3D, setIs3D] = useState(true);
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
  const onSelectEdgeRef = useRef(onSelectEdge);
  onSelectEdgeRef.current = onSelectEdge;
  const graphRef = useRef(graph);
  graphRef.current = graph;

  const routeColor = isBaseline ? '#ffb300' : '#00e5ff';

  const stitchedRouteCoords = useMemo(() => {
    if (!activePath || activePath.length < 2) return [];
    return stitchPathCoordinates(activePath, graph);
  }, [activePath, graph]);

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

        // Multi-dispatch routes
        map.addLayer({
          id: 'pune-extra-routes-halo',
          type: 'line',
          source: 'pune-extra-routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 9,
            'line-blur': 4,
            'line-opacity': 0.35,
          },
        });
        map.addLayer({
          id: 'pune-extra-routes-core',
          type: 'line',
          source: 'pune-extra-routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 4,
            'line-opacity': 0.95,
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

        // Road edge interaction
        map.on('click', 'pune-edges-hit', (ev: maplibregl.MapLayerMouseEvent) => {
          const nodeHits = map.queryRenderedFeatures(ev.point, { layers: ['pune-nodes-circle'] });
          if (nodeHits.length > 0) return;
          const eid = ev.features?.[0]?.properties?.edge_id;
          if (typeof eid === 'number') {
            onSelectEdgeRef.current(eid);
          }
        });
        map.on('mousemove', 'pune-edges-hit', (ev: maplibregl.MapLayerMouseEvent) => {
          const nodeHits = map.queryRenderedFeatures(ev.point, { layers: ['pune-nodes-circle'] });
          if (nodeHits.length > 0) return;
          map.getCanvas().style.cursor = 'pointer';
          const eid = ev.features?.[0]?.properties?.edge_id;
          if (typeof eid === 'number') {
            const found = graphRef.current.edges.find((e) => e.id === eid) ?? null;
            setHoveredEdge(found);
            setHoveredNodeId(null);
          }
        });
        map.on('mouseleave', 'pune-edges-hit', () => {
          map.getCanvas().style.cursor = '';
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

  // Manage pulsing HTML pin markers on Source, Destination, and Dispatch Badges
  useEffect(() => {
    const map = mapRef.current;
    const nodeCoords = graph.meta?.node_coords;
    if (!map || !nodeCoords) return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    const pinSpecs: Array<{ nodeId: number; badgeText: string; color: string; glow: string }> = [];
    if (!hideSingleEndpoints) {
      pinSpecs.push({ nodeId: source, badgeText: 'EMS SRC', color: '#05e777', glow: 'rgba(5,231,119,0.45)' });
      pinSpecs.push({ nodeId: destination, badgeText: 'TRAUMA DST', color: '#ff3d71', glow: 'rgba(255,61,113,0.45)' });
    }
    for (const b of badgeMarkers) {
      pinSpecs.push({ nodeId: b.nodeId, badgeText: `${b.label} ${b.nodeId}`, color: b.color, glow: `${b.color}66` });
    }

    for (const spec of pinSpecs) {
      const nc = nodeCoords[String(spec.nodeId)];
      if (!nc) continue;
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
        .setLngLat([nc.lon, nc.lat])
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [badgeMarkers, destination, graph, hideSingleEndpoints, source]);

  // Animate emergency vehicle marker gliding smoothly along the real Pune street route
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

    if (!ambulanceMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'pointer-events-none relative flex items-center justify-center';
      el.innerHTML = `
        <div style="width:22px;height:22px;border-radius:9999px;background:rgba(0,229,255,0.25);border:1.5px solid #00e5ff;display:flex;align-items:center;justify-content:center;box-shadow:0 0 14px #00e5ff;">
          <div style="width:9px;height:9px;border-radius:9999px;background:#c3f5ff;"></div>
        </div>
      `;
      ambulanceMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat(stitchedRouteCoords[0])
        .addTo(map);
    }

    const startTime = performance.now();
    const durationMs = 6800;

    const tick = (now: number) => {
      const t = ((now - startTime) % durationMs) / durationMs;
      const pt = interpolateAlongRoute(stitchedRouteCoords, t);
      if (pt && ambulanceMarkerRef.current) {
        ambulanceMarkerRef.current.setLngLat(pt);
      }
      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, [stitchedRouteCoords]);

  const toggle3DPitch = () => {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({
      pitch: next ? 48 : 0,
      bearing: next ? -14 : 0,
      duration: 700,
    });
  };

  const resetCamera = () => {
    const center = graph.meta?.bounds?.center ?? [73.8567, 18.5204];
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
            PUNE REAL 3D MAP
          </span>
          {!hideSingleEndpoints && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#05e777] shadow-[0_0_8px_#05e777]" />
                {graph.nodes[source]?.label ?? `Node ${source}`}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#ff3d71] shadow-[0_0_8px_#ff3d71]" />
                {graph.nodes[destination]?.label ?? `Node ${destination}`}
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
            onClick={toggle3DPitch}
            className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-all ${
              is3D
                ? 'border-[#00e5ff]/60 bg-[#00e5ff] text-[#00363d] shadow-glow-cyan'
                : 'border-[#3b494c] bg-[#171b28] text-[#bac9cc] hover:bg-[#262937]'
            }`}
          >
            {is3D ? '3D Buildings (48°)' : '2D Top-Down'}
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
            Center Pune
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
                graph.meta.traffic_source === 'tomtom_live'
                  ? 'bg-[#05e777] animate-pulse'
                  : graph.meta.traffic_source === 'simulation_preset'
                    ? 'bg-[#ffb300]'
                    : 'bg-[#00e5ff]'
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
              <span>Congestion {(hoveredEdge.congestion_multiplier ?? 1).toFixed(1)}x</span>
            )}
          </span>
        ) : hoveredNodeId !== null ? (
          <span>
            <span className="text-[#00e5ff]">
              {graph.nodes[hoveredNodeId]?.label ?? hoveredNodeId}
            </span>{' '}
            (Node #{hoveredNodeId}) — click to set {pickMode === 'source' ? 'Source' : 'Destination'}
          </span>
        ) : (
          <span>
            Drag to pan, right-drag/Ctrl+drag to orbit 3D Pune, scroll to zoom. Click any hospital/chowk
            to route or click any road corridor to edit traffic.
          </span>
        )}
      </div>
    </div>
  );
};
