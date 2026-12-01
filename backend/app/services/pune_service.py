"""
Real Pune OpenStreetMap/OSRM road-network loader, location geocoding/snapping,
and real-time TomTom Traffic Flow API synchronization.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import lru_cache
import json
import math
import os
import pathlib
from typing import Any, Literal
import urllib.parse

import httpx

from app.schemas.models import AlgorithmType, CityGraph, Edge, Node
from app.services.engine_service import compute_route
from app.simulation.traffic_state import NoGraphLoadedError, TrafficState

DATA_PATH = pathlib.Path(__file__).resolve().parent.parent / "data" / "pune_network.json"
REPO_ROOT = pathlib.Path(__file__).resolve().parents[3]


def _resolve_tomtom_api_key(explicit_api_key: str | None = None) -> str:
    """Resolve TomTom API key from explicit override, env var, or untracked local api.txt."""
    if explicit_api_key and explicit_api_key.strip():
        return explicit_api_key.strip()
    env_key = os.environ.get("TOMTOM_API_KEY", "").strip()
    if env_key:
        return env_key

    # Keep pytest explicit missing-key tests isolated from developer's local api.txt
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return ""

    for candidate in (REPO_ROOT / "api.txt", REPO_ROOT.parent / "api.txt"):
        if candidate.is_file():
            raw = candidate.read_text(encoding="utf-8").strip()
            in_carto = False
            for line in raw.splitlines():
                s = line.strip()
                if not s:
                    continue
                if s.lower().startswith("##carto") or s.lower().startswith("#carto"):
                    in_carto = True
                    continue
                if s.startswith("#"):
                    continue
                if "=" in s and not in_carto:
                    k, v = s.split("=", 1)
                    if "tomtom" in k.lower() and v.strip():
                        return v.strip()
                elif not in_carto and len(s) >= 16 and not s.startswith("http"):
                    return s
    return ""


def _resolve_carto_api_key(explicit_api_key: str | None = None) -> str:
    """Resolve CARTO API key from explicit override, env var, or untracked local api.txt."""
    if explicit_api_key and explicit_api_key.strip():
        return explicit_api_key.strip()
    env_key = os.environ.get("CARTO_API_KEY", "").strip()
    if env_key:
        return env_key

    if os.environ.get("PYTEST_CURRENT_TEST"):
        return ""

    for candidate in (REPO_ROOT / "api.txt", REPO_ROOT.parent / "api.txt"):
        if candidate.is_file():
            raw = candidate.read_text(encoding="utf-8").splitlines()
            in_carto = False
            for idx, line in enumerate(raw):
                s = line.strip()
                if not s:
                    continue
                if s.lower().startswith("##carto") or s.lower().startswith("#carto"):
                    in_carto = True
                    continue
                if s.lower().startswith("carto") and "=" in s:
                    val = s.split("=", 1)[1].strip()
                    if val:
                        return val
                if in_carto and s.lower() == "your api key" and idx + 1 < len(raw):
                    nxt = raw[idx + 1].strip()
                    if nxt:
                        return nxt
                if "basemaps.cartocdn.com" in s and "key=" in s:
                    return s.split("key=", 1)[1].strip()
    return ""


class TomTomConfigError(ValueError):
    """Raised when live TomTom traffic sync is requested without an API key."""


class TomTomUpstreamError(RuntimeError):
    """Raised when TomTom Traffic Flow API rejects or fails the request."""


@lru_cache(maxsize=1)
def _read_raw_pune_dataset() -> dict[str, Any]:
    if not DATA_PATH.is_file():
        raise FileNotFoundError(f"Pune road network dataset not found at {DATA_PATH}")
    return json.loads(DATA_PATH.read_text(encoding="utf-8"))


def load_pune_graph() -> CityGraph:
    """Instantiate a schema-compliant CityGraph for Pune from verified OSM/OSRM geometry."""
    raw = _read_raw_pune_dataset()
    nodes = [Node(**n) for n in raw["nodes"]]
    edges = [Edge(**e) for e in raw["edges"]]
    meta: dict[str, Any] = {
        "map_mode": "pune",
        "city": raw.get("city", "Pune"),
        "world_size_km": float(raw["world_size_km"]),
        "v_max_kmh": float(raw["v_max_kmh"]),
        "bounds": raw["bounds"],
        "node_coords": raw["node_coords"],
        "edge_meta": raw["edge_meta"],
        "traffic_source": "free_flow",
        "preset_label": "Pune OSM Road Network",
        "live_tomtom_configured": bool(_resolve_tomtom_api_key()),
        "live_carto_configured": bool(_resolve_carto_api_key()),
    }
    return CityGraph(
        node_count=len(nodes),
        edge_count=len(edges),
        seed=2026,
        generated_at=datetime.now(timezone.utc).isoformat(),
        nodes=nodes,
        edges=edges,
        meta=meta,
    )


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius_km = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * radius_km * math.asin(math.sqrt(a))


def _nearest_pune_nodes(
    graph: CityGraph,
    lat: float,
    lon: float,
    *,
    k: int = 1,
    exclude_hospitals: bool = False,
) -> list[tuple[int, str, float, float, float]]:
    node_coords = graph.meta.get("node_coords", {}) if isinstance(graph.meta, dict) else {}
    rows: list[tuple[float, int, str, float, float]] = []

    for nid_str, info in node_coords.items():
        if not isinstance(info, dict):
            continue
        is_hosp = info.get("kind") == "hospital" or info.get("role") == "hospital"
        if exclude_hospitals and is_hosp:
            continue
        nlat = float(info["lat"])
        nlon = float(info["lon"])
        dist = _haversine_km(lat, lon, nlat, nlon)
        nid = int(nid_str)
        nlabel = str(info.get("label") or graph.nodes[nid].label)
        rows.append((dist, nid, nlabel, nlat, nlon))

    if not rows and exclude_hospitals:
        return _nearest_pune_nodes(graph, lat, lon, k=k, exclude_hospitals=False)

    rows.sort(key=lambda item: item[0])
    return [(nid, lbl, round(dist, 3), nlat, nlon) for dist, nid, lbl, nlat, nlon in rows[:k]]


def _nearest_pune_node(
    graph: CityGraph,
    lat: float,
    lon: float,
    *,
    exclude_hospitals: bool = False,
) -> tuple[int, str, float, float, float]:
    top = _nearest_pune_nodes(graph, lat, lon, k=1, exclude_hospitals=exclude_hospitals)
    if not top:
        return 0, graph.nodes[0].label if graph.nodes else "0", 0.0, lat, lon
    return top[0]


def search_pune_locations(state: TrafficState, query: str) -> list[dict[str, Any]]:
    """Search any address, POI, or area inside Pune and match it to the nearest graph node."""
    snapshot = state.get_graph()
    if snapshot is None:
        raise NoGraphLoadedError("No city graph loaded. Call POST /api/graph/pune first.")

    q_clean = query.strip()
    if len(q_clean) < 2:
        return []

    node_coords = snapshot.meta.get("node_coords", {}) if isinstance(snapshot.meta, dict) else {}
    hits: list[dict[str, Any]] = []
    seen_coords: set[tuple[int, int]] = set()

    # 1. Include direct matches from loaded Pune intersections/hospitals immediately
    q_low = q_clean.lower()
    for node in snapshot.nodes:
        info = node_coords.get(str(node.id), {})
        area = str(info.get("area") or "Pune")
        if q_low in node.label.lower() or q_low in area.lower():
            lat = float(info.get("lat", 18.5204))
            lon = float(info.get("lon", 73.8567))
            seen_coords.add((round(lat * 1000), round(lon * 1000)))
            hits.append(
                {
                    "label": node.label,
                    "area": area,
                    "lat": lat,
                    "lon": lon,
                    "snapped_node_id": node.id,
                    "snapped_node_label": node.label,
                    "snap_distance_km": 0.0,
                }
            )
            if len(hits) >= 4:
                break

    # 2. Query TomTom Search (when key exists) or OpenStreetMap Nominatim for arbitrary Pune places
    tt_key = _resolve_tomtom_api_key()
    if tt_key:
        url = (
            f"https://api.tomtom.com/search/2/search/{urllib.parse.quote(q_clean)}.json"
            f"?countrySet=IN&lat=18.5204&lon=73.8567&radius=28000&limit=6&key={tt_key}"
        )
        try:
            with httpx.Client(timeout=6.0) as client:
                resp = client.get(url)
            if resp.status_code == 200:
                for item in resp.json().get("results", []):
                    pos = item.get("position", {})
                    lat = float(pos.get("lat", 0))
                    lon = float(pos.get("lon", 0))
                    if not (18.35 <= lat <= 18.70 and 73.68 <= lon <= 74.05):
                        continue
                    bucket = (round(lat * 1000), round(lon * 1000))
                    if bucket in seen_coords:
                        continue
                    seen_coords.add(bucket)
                    poi_name = (item.get("poi") or {}).get("name")
                    addr_obj = item.get("address") or {}
                    free_addr = addr_obj.get("freeformAddress") or addr_obj.get("municipalitySubdivision") or "Pune"
                    label = str(poi_name or addr_obj.get("streetName") or free_addr)
                    nid, nlbl, ndist, _, _ = _nearest_pune_node(snapshot, lat, lon)
                    hits.append(
                        {
                            "label": label,
                            "area": str(free_addr),
                            "lat": round(lat, 6),
                            "lon": round(lon, 6),
                            "snapped_node_id": nid,
                            "snapped_node_label": nlbl,
                            "snap_distance_km": ndist,
                        }
                    )
        except httpx.HTTPError:
            pass
    elif not os.environ.get("PYTEST_CURRENT_TEST"):
        nom_url = (
            "https://nominatim.openstreetmap.org/search?format=json&limit=5"
            "&bounded=1&viewbox=73.68,18.35,74.05,18.70&q="
            + urllib.parse.quote(f"{q_clean}, Pune")
        )
        try:
            with httpx.Client(timeout=6.0, headers={"User-Agent": "ResQRoute-DAA/1.0"}) as client:
                resp = client.get(nom_url)
            if resp.status_code == 200:
                for item in resp.json():
                    lat = float(item.get("lat", 0))
                    lon = float(item.get("lon", 0))
                    if not (18.35 <= lat <= 18.70 and 73.68 <= lon <= 74.05):
                        continue
                    disp = str(item.get("display_name", "Pune"))
                    short_lbl = disp.split(",")[0].strip()
                    nid, nlbl, ndist, _, _ = _nearest_pune_node(snapshot, lat, lon)
                    hits.append(
                        {
                            "label": short_lbl,
                            "area": disp,
                            "lat": round(lat, 6),
                            "lon": round(lon, 6),
                            "snapped_node_id": nid,
                            "snapped_node_label": nlbl,
                            "snap_distance_km": ndist,
                        }
                    )
        except httpx.HTTPError:
            pass

    return hits[:8]


def snap_pune_coordinate(
    state: TrafficState,
    lat: float,
    lon: float,
    label: str | None = None,
    role: Literal["source", "destination"] = "destination",
    destination_id: int | None = None,
) -> dict[str, Any]:
    """
    Snap any clicked or GPS Pune coordinate onto a street junction & OSRM connector.
    When role=='source', excludes hospitals as generic entry waypoints and chooses the
    non-backtracking junction toward `destination_id` when known.
    """
    snapshot = state.get_graph()
    if snapshot is None:
        raise NoGraphLoadedError("No city graph loaded. Call POST /api/graph/pune first.")

    is_source = role == "source"
    candidates = _nearest_pune_nodes(snapshot, lat, lon, k=4 if is_source else 1, exclude_hospitals=is_source)
    nid, nlbl, euclid_km, nlat, nlon = candidates[0]

    node_coords = snapshot.meta.get("node_coords", {}) if isinstance(snapshot.meta, dict) else {}
    if is_source and destination_id is not None and 0 <= destination_id < snapshot.node_count:
        dst_info = node_coords.get(str(destination_id), {}) if isinstance(node_coords, dict) else {}
        if isinstance(dst_info, dict) and "lat" in dst_info and "lon" in dst_info:
            dlat = float(dst_info["lat"])
            dlon = float(dst_info["lon"])
            dlbl = str(dst_info.get("label") or snapshot.nodes[destination_id].label)
            direct_km = round(_haversine_km(lat, lon, dlat, dlon), 3)
            # If user is already closer to the chosen destination than to any road junction, go straight there
            if direct_km <= max(0.35, euclid_km * 1.1):
                nid, nlbl, euclid_km, nlat, nlon = destination_id, dlbl, direct_km, dlat, dlon
            elif len(candidates) > 1:
                def _score_entry(cand: tuple[int, str, float, float, float]) -> tuple[float, tuple[int, str, float, float, float]]:
                    cid, _clbl, cdist, _clat, _clon = cand
                    route = compute_route(
                        graph=snapshot,
                        algorithm="astar",
                        source=cid,
                        destination=destination_id,
                    )
                    if not route.success or route.total_cost is None:
                        return float("inf"), cand
                    entry_min = (cdist / 32.0) * 60.0
                    return entry_min + float(route.total_cost), cand

                with ThreadPoolExecutor(max_workers=4) as pool:
                    scored = list(pool.map(_score_entry, candidates))
                scored.sort(key=lambda pair: pair[0])
                if scored[0][0] < float("inf"):
                    nid, nlbl, euclid_km, nlat, nlon = scored[0][1]

    resolved_label = label.strip() if label and label.strip() else ""

    if not resolved_label:
        tt_key = _resolve_tomtom_api_key()
        if tt_key:
            rev_url = f"https://api.tomtom.com/search/2/reverseGeocode/{lat:.6f},{lon:.6f}.json?key={tt_key}"
            try:
                with httpx.Client(timeout=4.0) as client:
                    resp = client.get(rev_url)
                if resp.status_code == 200:
                    addrs = resp.json().get("addresses", [])
                    if addrs:
                        addr = addrs[0].get("address", {})
                        parts = [
                            p
                            for p in (addr.get("streetName"), addr.get("municipalitySubdivision") or addr.get("localName"))
                            if p
                        ]
                        resolved_label = ", ".join(parts) if parts else str(addr.get("freeformAddress", ""))
            except httpx.HTTPError:
                pass
    if not resolved_label:
        resolved_label = f"Pune Pin ({lat:.4f}, {lon:.4f})"

    start_lon, start_lat = (lon, lat) if role == "source" else (nlon, nlat)
    end_lon, end_lat = (nlon, nlat) if role == "source" else (lon, lat)
    connector_geom: list[list[float]] = [[round(start_lon, 6), round(start_lat, 6)], [round(end_lon, 6), round(end_lat, 6)]]
    dist_km = euclid_km
    dur_min = round((euclid_km / 35.0) * 60.0, 2) if euclid_km > 0.02 else 0.0

    if euclid_km > 0.03 and not os.environ.get("PYTEST_CURRENT_TEST"):
        osrm_url = (
            f"https://router.project-osrm.org/route/v1/driving/"
            f"{start_lon:.6f},{start_lat:.6f};{end_lon:.6f},{end_lat:.6f}"
            f"?overview=full&geometries=geojson"
        )
        try:
            with httpx.Client(timeout=5.0, headers={"User-Agent": "ResQRoute-DAA/1.0"}) as client:
                resp = client.get(osrm_url)
            if resp.status_code == 200:
                payload = resp.json()
                if payload.get("code") == "Ok" and payload.get("routes"):
                    rt = payload["routes"][0]
                    raw_coords = rt["geometry"]["coordinates"]
                    if len(raw_coords) >= 2:
                        connector_geom = [[round(float(c[0]), 6), round(float(c[1]), 6)] for c in raw_coords]
                    dist_km = round(float(rt.get("distance", euclid_km * 1000.0)) / 1000.0, 3)
                    dur_min = round(float(rt.get("duration", 0.0)) / 60.0, 2)
        except httpx.HTTPError:
            pass

    return {
        "lat": round(lat, 6),
        "lon": round(lon, 6),
        "label": resolved_label,
        "nearest_node_id": nid,
        "nearest_node_label": nlbl,
        "connector_geom": connector_geom,
        "connector_distance_km": dist_km,
        "connector_duration_min": dur_min,
    }


def sync_tomtom_pune_traffic(
    state: TrafficState,
    explicit_api_key: str | None = None,
) -> tuple[CityGraph, dict[str, Any]]:
    """
    Query TomTom Traffic Flow Segment API across representative Pune road midpoints
    and apply measured (freeFlowSpeed / currentSpeed) multipliers into TrafficState.
    """
    snapshot = state.get_graph()
    if snapshot is None:
        raise NoGraphLoadedError("No city graph loaded. Call POST /api/graph/pune first.")

    api_key = _resolve_tomtom_api_key(explicit_api_key)
    if not api_key:
        raise TomTomConfigError(
            "No TomTom API key configured. Set TOMTOM_API_KEY on the backend or enter a free TomTom developer key in the UI."
        )

    edge_meta = snapshot.meta.get("edge_meta", {}) if isinstance(snapshot.meta, dict) else {}
    node_coords = snapshot.meta.get("node_coords", {}) if isinstance(snapshot.meta, dict) else {}
    if not edge_meta or not node_coords:
        raise TomTomConfigError("Active graph lacks geographic coordinates; load Pune City Map first.")

    # Group directed edges into unique undirected corridors to minimize API quota usage (~30 calls)
    corridors: dict[tuple[int, int], list[Edge]] = {}
    for edge in snapshot.edges:
        key = (min(edge.source, edge.target), max(edge.source, edge.target))
        corridors.setdefault(key, []).append(edge)

    sampled_items = list(corridors.items())[:25]
    ratios: list[float] = []
    cur_speeds: list[float] = []
    free_speeds: list[float] = []
    queried = 0
    congested = 0
    blocked = 0

    with httpx.Client(timeout=8.0) as client:
        for (u, v), dir_edges in sampled_items:
            first_eid = str(dir_edges[0].id)
            geom = (edge_meta.get(first_eid) or {}).get("geom") or []
            if len(geom) >= 2:
                mid_lon, mid_lat = geom[len(geom) // 2]
            else:
                nu = node_coords.get(str(u), {})
                nv = node_coords.get(str(v), {})
                if not nu or not nv:
                    continue
                mid_lat = 0.5 * (float(nu["lat"]) + float(nv["lat"]))
                mid_lon = 0.5 * (float(nu["lon"]) + float(nv["lon"]))

            url = (
                "https://api.tomtom.com/traffic/services/4/flowSegmentData/relative0/10/json"
                f"?point={mid_lat:.6f},{mid_lon:.6f}&unit=KMPH&key={api_key}"
            )
            try:
                resp = client.get(url)
            except httpx.HTTPError as exc:
                raise TomTomUpstreamError(f"TomTom network error: {exc}") from exc

            if resp.status_code in (401, 403):
                raise TomTomConfigError("TomTom API rejected the key (HTTP 401/403). Check your key.")
            if resp.status_code != 200:
                continue

            flow = resp.json().get("flowSegmentData", {})
            cur = float(flow.get("currentSpeed") or 0)
            free = float(flow.get("freeFlowSpeed") or 0)
            closed = bool(flow.get("roadClosure", False))
            if cur <= 0 or free <= 0:
                continue

            queried += 1
            mult = round(min(10.0, max(1.0, free / cur)), 2)
            ratios.append(mult)
            cur_speeds.append(cur)
            free_speeds.append(free)

            for e in dir_edges:
                state.update_congestion(e.id, mult)
                state.set_blocked(e.id, closed)
                if closed:
                    blocked += 1
                elif mult > 1.05:
                    congested += 1

    if queried == 0:
        raise TomTomUpstreamError("TomTom returned zero usable Pune flow segments.")

    # Fill any unsampled secondary corridors with the city-wide mean ratio
    city_ratio = round(min(10.0, max(1.0, sum(ratios) / len(ratios))), 2)
    for (_u, _v), dir_edges in list(corridors.items())[25:]:
        for e in dir_edges:
            state.update_congestion(e.id, city_ratio)
            state.set_blocked(e.id, False)
            if city_ratio > 1.05:
                congested += 1

    graph_live = state.get_graph()
    assert graph_live is not None
    synced_at = datetime.now(timezone.utc).isoformat()
    graph_live.meta["traffic_source"] = "tomtom_live"
    graph_live.meta["preset_label"] = f"Live TomTom Traffic Flow ({queried} corridors)"
    graph_live.meta["traffic_synced_at"] = synced_at

    return state.get_graph_snapshot(), {
        "source": "tomtom_live",
        "label": graph_live.meta["preset_label"],
        "corridors_queried": queried,
        "avg_current_speed_kmh": round(sum(cur_speeds) / len(cur_speeds), 1),
        "avg_free_flow_speed_kmh": round(sum(free_speeds) / len(free_speeds), 1),
        "congested_edges": congested,
        "blocked_edges": blocked,
        "synced_at": synced_at,
    }


def fetch_tomtom_tile(
    tile_kind: Literal["flow", "night", "carto_dark"],
    z: int,
    x: int,
    y: int,
    explicit_api_key: str | None = None,
) -> bytes:
    """Proxy a PNG map or live traffic flow tile cleanly without exposing server keys to browsers."""
    if tile_kind == "carto_dark":
        carto_key = _resolve_carto_api_key(explicit_api_key)
        if not carto_key:
            raise TomTomConfigError("No CARTO API key configured for CARTO basemap proxy.")
        url = f"https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key={carto_key}"
    else:
        api_key = _resolve_tomtom_api_key(explicit_api_key)
        if not api_key:
            raise TomTomConfigError("No TomTom API key configured for tile proxy.")
        if tile_kind == "night":
            url = f"https://api.tomtom.com/map/1/tile/basic/night/{z}/{x}/{y}.png?key={api_key}"
        else:
            url = (
                f"https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png"
                f"?key={api_key}"
            )

    with httpx.Client(timeout=8.0) as client:
        try:
            resp = client.get(url)
        except httpx.HTTPError as exc:
            raise TomTomUpstreamError(f"Map tile fetch failed: {exc}") from exc

    if resp.status_code in (401, 403):
        raise TomTomConfigError("Map tile API rejected the key (HTTP 401/403).")
    if resp.status_code != 200:
        raise TomTomUpstreamError(f"Map tile endpoint returned HTTP {resp.status_code}.")
    return resp.content


def find_nearest_pune_hospitals(
    state: TrafficState,
    *,
    lat: float | None = None,
    lon: float | None = None,
    label: str | None = None,
    source_node_id: int | None = None,
    algorithm: AlgorithmType = "astar",
) -> dict[str, Any]:
    """Snap user's current Pune location and rank all Pune hospitals by live C++17 ETA."""
    snapshot = state.get_graph_snapshot()
    if snapshot is None:
        raise NoGraphLoadedError("No city graph loaded. Call POST /api/graph/pune first.")

    node_coords = snapshot.meta.get("node_coords", {}) if isinstance(snapshot.meta, dict) else {}
    if not node_coords:
        raise ValueError("Active graph lacks Pune geographic metadata; load Pune City Map first.")

    if lat is not None and lon is not None:
        source_snap = snap_pune_coordinate(state, lat=lat, lon=lon, label=label, role="source")
    else:
        if source_node_id is None or source_node_id < 0 or source_node_id >= snapshot.node_count:
            raise ValueError(f"source_node_id must be in [0, {snapshot.node_count - 1}].")
        nc = node_coords.get(str(source_node_id), {})
        nlat = float(nc.get("lat", 18.5204))
        nlon = float(nc.get("lon", 73.8567))
        nlbl = str(nc.get("label") or snapshot.nodes[source_node_id].label)
        source_snap = {
            "lat": round(nlat, 6),
            "lon": round(nlon, 6),
            "label": (label.strip() if label and label.strip() else nlbl),
            "nearest_node_id": source_node_id,
            "nearest_node_label": nlbl,
            "connector_geom": [],
            "connector_distance_km": 0.0,
            "connector_duration_min": 0.0,
        }

    hospitals_meta: list[tuple[int, str, str, float, float]] = []
    for node in snapshot.nodes:
        info = node_coords.get(str(node.id), {})
        if not isinstance(info, dict):
            continue
        is_hosp = (
            info.get("kind") == "hospital"
            or info.get("role") == "hospital"
            or "hospital" in node.label.lower()
            or "clinic" in node.label.lower()
        )
        if not is_hosp:
            continue
        hospitals_meta.append(
            (
                node.id,
                str(info.get("label") or node.label),
                str(info.get("area") or "Pune"),
                float(info.get("lat", 18.5204)),
                float(info.get("lon", 73.8567)),
            )
        )

    src_id = int(source_snap["nearest_node_id"])
    src_lat = float(source_snap["lat"])
    src_lon = float(source_snap["lon"])
    conn_min = float(source_snap["connector_duration_min"])
    conn_km = float(source_snap["connector_distance_km"])

    def _evaluate(item: tuple[int, str, str, float, float]) -> dict[str, Any]:
        hid, hlabel, harea, hlat, hlon = item
        route_res = compute_route(
            graph=snapshot,
            algorithm=algorithm,
            source=src_id,
            destination=hid,
        )
        straight_km = round(_haversine_km(src_lat, src_lon, hlat, hlon), 2)
        if route_res.success and route_res.total_cost is not None:
            core_min = round(float(route_res.total_cost), 2)
            core_km = round(float(route_res.path_distance_km or 0.0), 2)
            eta_min = round(conn_min + core_min, 2)
            total_dist_km = round(conn_km + core_km, 2)
            path = route_res.path

            # If user's GPS is closer directly to this hospital than routing via entry chowk
            if lat is not None and lon is not None and straight_km <= max(0.65, conn_km * 1.15):
                direct_dist = round(max(0.05, straight_km * 1.15), 2)
                direct_eta = round((direct_dist / 30.0) * 60.0, 2)
                if direct_eta < eta_min:
                    eta_min = direct_eta
                    core_min = direct_eta
                    total_dist_km = direct_dist
                    path = [hid]

            return {
                "node_id": hid,
                "label": hlabel,
                "area": harea,
                "lat": round(hlat, 6),
                "lon": round(hlon, 6),
                "reachable": True,
                "eta_min": eta_min,
                "core_route_min": core_min,
                "distance_km": total_dist_km,
                "straight_line_km": straight_km,
                "path": path,
                "is_quickest": False,
            }
        return {
            "node_id": hid,
            "label": hlabel,
            "area": harea,
            "lat": round(hlat, 6),
            "lon": round(hlon, 6),
            "reachable": False,
            "eta_min": None,
            "core_route_min": None,
            "distance_km": None,
            "straight_line_km": straight_km,
            "path": None,
            "is_quickest": False,
        }

    if hospitals_meta:
        with ThreadPoolExecutor(max_workers=4) as pool:
            evaluated = list(pool.map(_evaluate, hospitals_meta))
    else:
        evaluated = []

    evaluated.sort(
        key=lambda row: (
            0 if row["reachable"] else 1,
            row["eta_min"] if row["eta_min"] is not None else float("inf"),
            row["distance_km"] if row["distance_km"] is not None else float("inf"),
            row["straight_line_km"],
        )
    )

    quickest_id: int | None = None
    for row in evaluated:
        if row["reachable"]:
            row["is_quickest"] = True
            quickest_id = int(row["node_id"])
            break

    return {
        "source": source_snap,
        "algorithm": algorithm,
        "quickest_hospital_id": quickest_id,
        "hospitals": evaluated,
    }
