"""
Country-level highway road network builder for normal passenger vehicles (car mode).

Geocodes user-entered cities in any country (via TomTom Search or OpenStreetMap Nominatim),
constructs a connected highway topology (MST + nearest corridors), queries real OSRM
driving distances/geometries, and preserves strict C++ A* admissibility invariants.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import math
import os
from typing import Any
import urllib.parse

import httpx

from app.schemas.models import CityGraph, CountryCityInput, Edge, Node
from app.services.pune_service import (
    _haversine_km,
    _resolve_carto_api_key,
    _resolve_tomtom_api_key,
)


class CountryGeocodeError(ValueError):
    """Raised when a user-entered city cannot be geocoded or too few distinct cities exist."""


_CITY_GEOCODE_CACHE: dict[tuple[str, str], dict[str, Any]] = {}


def _downsample_coords(coords: list[list[float]], max_pts: int = 96) -> list[list[float]]:
    if len(coords) <= max_pts:
        return [[round(float(c[0]), 5), round(float(c[1]), 5)] for c in coords]
    step = (len(coords) - 1) / float(max_pts - 1)
    sampled = [coords[int(round(i * step))] for i in range(max_pts - 1)] + [coords[-1]]
    return [[round(float(c[0]), 5), round(float(c[1]), 5)] for c in sampled]


def search_country_cities(
    query: str,
    country_hint: str | None = None,
) -> list[dict[str, Any]]:
    """Search matching cities in the chosen country (or worldwide if omitted)."""
    q_clean = query.strip()
    if len(q_clean) < 2:
        return []

    hint_clean = (country_hint or "").strip()
    scoped_query = f"{q_clean}, {hint_clean}" if hint_clean else q_clean

    hits: list[dict[str, Any]] = []
    seen_buckets: set[tuple[int, int]] = set()

    def _add_hit(name: str, area: str, country: str, lat: float, lon: float) -> None:
        bucket = (round(lat * 20), round(lon * 20))
        if bucket in seen_buckets:
            return
        seen_buckets.add(bucket)
        hits.append(
            {
                "name": name,
                "area": area,
                "country": country,
                "lat": round(lat, 6),
                "lon": round(lon, 6),
            }
        )

    tt_key = _resolve_tomtom_api_key()
    if tt_key and not os.environ.get("PYTEST_CURRENT_TEST"):
        country_param = ""
        if len(hint_clean) == 2 and hint_clean.isalpha():
            country_param = f"&countrySet={hint_clean.upper()}"
        url = (
            f"https://api.tomtom.com/search/2/geocode/{urllib.parse.quote(scoped_query)}.json"
            f"?entityTypeSet=Municipality&limit=8{country_param}&key={tt_key}"
        )
        try:
            with httpx.Client(timeout=6.0) as client:
                resp = client.get(url)
            if resp.status_code == 200:
                for item in resp.json().get("results", []):
                    pos = item.get("position") or {}
                    addr = item.get("address") or {}
                    lat = float(pos.get("lat", 0))
                    lon = float(pos.get("lon", 0))
                    name = str(
                        addr.get("municipality")
                        or addr.get("municipalitySubdivision")
                        or q_clean
                    )
                    area = str(
                        addr.get("countrySubdivisionName")
                        or addr.get("countrySubdivision")
                        or addr.get("freeformAddress")
                        or "Highway Hub"
                    )
                    country = str(addr.get("country") or hint_clean or "")
                    if lat or lon:
                        _add_hit(name, area, country, lat, lon)
        except httpx.HTTPError:
            pass

    if not hits and not os.environ.get("PYTEST_CURRENT_TEST"):
        nom_url = (
            "https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=8&q="
            + urllib.parse.quote(scoped_query)
        )
        try:
            with httpx.Client(timeout=6.0, headers={"User-Agent": "ResQRoute-DAA/1.0"}) as client:
                resp = client.get(nom_url)
            if resp.status_code == 200:
                for item in resp.json():
                    lat = float(item.get("lat", 0))
                    lon = float(item.get("lon", 0))
                    addr = item.get("address") or {}
                    disp = str(item.get("display_name") or q_clean)
                    short_name = str(
                        addr.get("city")
                        or addr.get("town")
                        or addr.get("state_district")
                        or disp.split(",")[0].strip()
                    )
                    area = str(addr.get("state") or addr.get("county") or disp)
                    country = str(addr.get("country") or hint_clean or "")
                    _add_hit(short_name, area, country, lat, lon)
        except httpx.HTTPError:
            pass

    return hits[:8]


def _resolve_city_input(
    city: CountryCityInput,
    country_hint: str | None = None,
) -> dict[str, Any]:
    name = city.name.strip()
    if city.lat is not None and city.lon is not None:
        return {
            "name": name,
            "area": (city.area or country_hint or "Highway Hub").strip(),
            "country": (country_hint or "").strip(),
            "lat": round(float(city.lat), 6),
            "lon": round(float(city.lon), 6),
        }

    hint_key = (country_hint or "").strip().lower()
    cache_key = (name.lower(), hint_key)
    if cache_key in _CITY_GEOCODE_CACHE:
        return dict(_CITY_GEOCODE_CACHE[cache_key])

    candidates = search_country_cities(name, country_hint=country_hint)
    if not candidates:
        scope = f" in {country_hint}" if country_hint else ""
        raise CountryGeocodeError(
            f"Could not locate city '{name}'{scope}. Check spelling or add region/state."
        )

    best = candidates[0]
    for cand in candidates:
        if cand["name"].lower() == name.lower():
            best = cand
            break

    resolved = {
        "name": best["name"],
        "area": best["area"],
        "country": best["country"],
        "lat": best["lat"],
        "lon": best["lon"],
    }
    _CITY_GEOCODE_CACHE[cache_key] = resolved
    return dict(resolved)


def _fetch_osrm_highway(
    u_lat: float,
    u_lon: float,
    v_lat: float,
    v_lon: float,
) -> tuple[list[list[float]], float, float]:
    """Fetch real driving distance, duration, and road polyline between two cities."""
    hav_km = max(1.0, _haversine_km(u_lat, u_lon, v_lat, v_lon))
    fallback_dist = round(hav_km * 1.18, 3)
    fallback_speed = 76.0 if hav_km >= 80.0 else 58.0
    fallback_min = round((fallback_dist / fallback_speed) * 60.0, 2)
    fallback_geom = [
        [round(u_lon, 5), round(u_lat, 5)],
        [round(v_lon, 5), round(v_lat, 5)],
    ]

    if os.environ.get("PYTEST_CURRENT_TEST"):
        return fallback_geom, fallback_dist, fallback_min

    url = (
        f"https://router.project-osrm.org/route/v1/driving/"
        f"{u_lon:.5f},{u_lat:.5f};{v_lon:.5f},{v_lat:.5f}"
        "?overview=simplified&geometries=geojson"
    )
    try:
        with httpx.Client(timeout=6.0, headers={"User-Agent": "ResQRoute-DAA/1.0"}) as client:
            resp = client.get(url)
        if resp.status_code == 200:
            payload = resp.json()
            if payload.get("code") == "Ok" and payload.get("routes"):
                rt = payload["routes"][0]
                raw_coords = rt.get("geometry", {}).get("coordinates", [])
                dist_km = max(hav_km, round(float(rt.get("distance", 0.0)) / 1000.0, 3))
                dur_min = max(1.0, round(float(rt.get("duration", 0.0)) / 60.0, 2))
                geom = (
                    _downsample_coords(raw_coords)
                    if len(raw_coords) >= 2
                    else fallback_geom
                )
                return geom, dist_km, dur_min
    except httpx.HTTPError:
        pass

    return fallback_geom, fallback_dist, fallback_min


def build_country_car_graph(
    cities: list[CountryCityInput],
    country_hint: str | None = None,
) -> CityGraph:
    """
    Build a schema-compliant inter-city highway graph for car routing from user-entered cities.
    """
    with ThreadPoolExecutor(max_workers=6) as pool:
        resolved_all = list(pool.map(lambda c: _resolve_city_input(c, country_hint), cities))

    unique_cities: list[dict[str, Any]] = []
    seen_coords: set[tuple[int, int]] = set()
    for city in resolved_all:
        key = (round(city["lat"] * 100), round(city["lon"] * 100))
        if key not in seen_coords:
            seen_coords.add(key)
            unique_cities.append(city)

    if len(unique_cities) < 2:
        raise CountryGeocodeError("Enter at least 2 distinct cities to compute a country route.")

    lats = [c["lat"] for c in unique_cities]
    lons = [c["lon"] for c in unique_cities]
    min_lat, max_lat = min(lats), max(lats)
    min_lon, max_lon = min(lons), max(lons)
    mid_lat = 0.5 * (min_lat + max_lat)
    mid_lon = 0.5 * (min_lon + max_lon)

    km_per_deg_lat = 110.574
    km_per_deg_lon = max(10.0, 111.320 * math.cos(math.radians(mid_lat)))
    dx_span = max((max_lon - min_lon) * km_per_deg_lon, 25.0)
    dy_span = max((max_lat - min_lat) * km_per_deg_lat, 25.0)
    max_span = max(dx_span, dy_span)
    world_size_km = round(max_span / 0.84, 3)

    nodes: list[Node] = []
    node_coords: dict[str, dict[str, Any]] = {}
    for idx, city in enumerate(unique_cities):
        cx_km = (city["lon"] - min_lon) * km_per_deg_lon
        cy_km = (max_lat - city["lat"]) * km_per_deg_lat
        nx = round(0.08 + (cx_km + 0.5 * (max_span - dx_span)) / world_size_km, 6)
        ny = round(0.08 + (cy_km + 0.5 * (max_span - dy_span)) / world_size_km, 6)
        nodes.append(Node(id=idx, x=nx, y=ny, label=city["name"]))
        node_coords[str(idx)] = {
            "lat": city["lat"],
            "lon": city["lon"],
            "label": city["name"],
            "area": city["area"],
            "country": city["country"],
            "kind": "city",
            "role": "city",
        }

    # Build connected planar-ish highway pairs: Prim's MST + k=3 nearest neighbors per city
    n = len(unique_cities)
    corridor_pairs: set[tuple[int, int]] = set()

    in_mst = [False] * n
    in_mst[0] = True
    for _ in range(n - 1):
        best_pair: tuple[int, int] | None = None
        best_d = float("inf")
        for u in range(n):
            if not in_mst[u]:
                continue
            for v in range(n):
                if in_mst[v]:
                    continue
                d = _haversine_km(
                    unique_cities[u]["lat"],
                    unique_cities[u]["lon"],
                    unique_cities[v]["lat"],
                    unique_cities[v]["lon"],
                )
                if d < best_d:
                    best_d = d
                    best_pair = (u, v)
        if best_pair is not None:
            u, v = best_pair
            in_mst[v] = True
            corridor_pairs.add((min(u, v), max(u, v)))

    k_neighbors = min(3, n - 1)
    for u in range(n):
        dists = sorted(
            (
                _haversine_km(
                    unique_cities[u]["lat"],
                    unique_cities[u]["lon"],
                    unique_cities[v]["lat"],
                    unique_cities[v]["lon"],
                ),
                v,
            )
            for v in range(n)
            if v != u
        )
        for _d, v in dists[:k_neighbors]:
            corridor_pairs.add((min(u, v), max(u, v)))

    sorted_pairs = sorted(corridor_pairs)

    def _query_pair(pair: tuple[int, int]) -> tuple[int, int, list[list[float]], float, float]:
        u, v = pair
        cu, cv = unique_cities[u], unique_cities[v]
        geom, dist_km, dur_min = _fetch_osrm_highway(cu["lat"], cu["lon"], cv["lat"], cv["lon"])
        return u, v, geom, dist_km, dur_min

    with ThreadPoolExecutor(max_workers=6) as pool:
        corridor_data = list(pool.map(_query_pair, sorted_pairs))

    edges: list[Edge] = []
    edge_meta: dict[str, dict[str, Any]] = {}
    eid = 0
    max_speed = 80.0

    for u, v, geom, osrm_dist_km, osrm_min in corridor_data:
        nu, nv = nodes[u], nodes[v]
        hav_km = _haversine_km(
            unique_cities[u]["lat"],
            unique_cities[u]["lon"],
            unique_cities[v]["lat"],
            unique_cities[v]["lon"],
        )
        euclid_km = math.hypot((nv.x - nu.x) * world_size_km, (nv.y - nu.y) * world_size_km)
        dist_km = round(max(osrm_dist_km, hav_km, euclid_km * 1.005, 0.5), 3)
        raw_speed = dist_km / max(0.01, osrm_min / 60.0)
        speed_kmh = round(min(125.0, max(35.0, raw_speed)), 2)
        travel_time_min = round((dist_km / speed_kmh) * 60.0, 4)
        max_speed = max(max_speed, speed_kmh)

        road_name = f"{nu.label} – {nv.label} Highway"
        rev_geom = list(reversed(geom))

        edges.append(
            Edge(
                id=eid,
                source=u,
                target=v,
                distance_km=dist_km,
                speed_kmh=speed_kmh,
                travel_time_min=travel_time_min,
                bidirectional=True,
                congestion_multiplier=1.0,
                blocked=False,
            )
        )
        edge_meta[str(eid)] = {"road_name": road_name, "geom": geom}
        eid += 1

        edges.append(
            Edge(
                id=eid,
                source=v,
                target=u,
                distance_km=dist_km,
                speed_kmh=speed_kmh,
                travel_time_min=travel_time_min,
                bidirectional=True,
                congestion_multiplier=1.0,
                blocked=False,
            )
        )
        edge_meta[str(eid)] = {"road_name": road_name, "geom": rev_geom}
        eid += 1

    v_max_kmh = round(max_speed + 1.0, 2)
    pad_lat = max(0.35, (max_lat - min_lat) * 0.14)
    pad_lon = max(0.35, (max_lon - min_lon) * 0.14)

    meta: dict[str, Any] = {
        "map_mode": "country",
        "vehicle_type": "car",
        "city": country_hint or "Country Highway",
        "world_size_km": world_size_km,
        "v_max_kmh": v_max_kmh,
        "bounds": {
            "lat_min": round(min_lat - pad_lat, 5),
            "lat_max": round(max_lat + pad_lat, 5),
            "lon_min": round(min_lon - pad_lon, 5),
            "lon_max": round(max_lon + pad_lon, 5),
            "center": [round(mid_lon, 5), round(mid_lat, 5)],
        },
        "node_coords": node_coords,
        "edge_meta": edge_meta,
        "traffic_source": "osrm_highway",
        "preset_label": f"Country Car Highway ({len(nodes)} cities)",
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
