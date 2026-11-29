"""
Real Pune OpenStreetMap/OSRM road-network loader, Pune corridor scenario presets,
and optional real-time TomTom Traffic Flow API synchronization.
"""

from __future__ import annotations

from datetime import datetime, timezone
from functools import lru_cache
import json
import os
import pathlib
from typing import Any, Literal

import httpx

from app.schemas.models import CityGraph, Edge, Node
from app.simulation.traffic_state import NoGraphLoadedError, TrafficState

PunePresetType = Literal["free_flow", "morning_rush", "evening_gridlock", "monsoon_closure"]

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


PRESET_LABELS: dict[PunePresetType, str] = {
    "free_flow": "Free-Flow Baseline (02:00 IST)",
    "morning_rush": "Morning IT & Office Rush (Simulation Preset)",
    "evening_gridlock": "Evening Peth & Swargate Gridlock (Simulation Preset)",
    "monsoon_closure": "Monsoon Underpass Closures (Simulation Preset)",
}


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
        "preset_label": PRESET_LABELS["free_flow"],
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


def apply_pune_preset(state: TrafficState, preset: PunePresetType) -> tuple[CityGraph, dict[str, Any]]:
    """Apply a realistic Pune traffic scenario cleanly via TrafficState edge mutations."""
    snapshot = state.get_graph()
    if snapshot is None:
        raise NoGraphLoadedError("No city graph loaded. Call POST /api/graph/pune first.")

    edge_meta = snapshot.meta.get("edge_meta", {}) if isinstance(snapshot.meta, dict) else {}
    node_coords = snapshot.meta.get("node_coords", {}) if isinstance(snapshot.meta, dict) else {}

    def node_label(nid: int) -> str:
        info = node_coords.get(str(nid))
        if isinstance(info, dict) and info.get("label"):
            return str(info["label"])
        return snapshot.nodes[nid].label if nid < len(snapshot.nodes) else str(nid)

    def road_name(eid: int) -> str:
        info = edge_meta.get(str(eid))
        return str(info.get("road_name", "")) if isinstance(info, dict) else ""

    congested = 0
    blocked = 0

    for edge in snapshot.edges:
        rname = road_name(edge.id).lower()
        u_lbl = node_label(edge.source).lower()
        v_lbl = node_label(edge.target).lower()
        mult = 1.0
        is_blocked = False

        if preset == "morning_rush":
            if any(
                k in rname
                for k in (
                    "ganeshkhind",
                    "university",
                    "nagar road",
                    "ahmednagar",
                    "baner",
                    "hinjewadi",
                    "mundhwa",
                    "magarpatta",
                )
            ) or any(
                k in u_lbl or k in v_lbl
                for k in ("hinjewadi", "university", "baner", "viman", "kalyani")
            ):
                mult = 3.2
            elif any(k in rname for k in ("paud", "karve", "bund garden", "bypass", "wakdewadi")):
                mult = 2.4
            elif any(k in u_lbl or k in v_lbl for k in ("shivajinagar", "hadapsar", "sangamwadi")):
                mult = 1.9
        elif preset == "evening_gridlock":
            if any(
                k in rname
                for k in (
                    "jangli",
                    "jungli",
                    "fergusson",
                    "tilak",
                    "shivaji",
                    "bajirao",
                    "satara",
                    "solapur",
                )
            ):
                mult = 3.6
            elif any(
                k in rname
                for k in ("east street", "sassoon", "bund garden", "karve", "sinhagad", "lal bahadur")
            ):
                mult = 2.6
            elif any(
                k in u_lbl or k in v_lbl
                for k in ("swargate", "balgandharva", "goodluck", "alka", "nal stop", "golibar")
            ):
                mult = 2.1
        elif preset == "monsoon_closure":
            # Low-lying river bridges & flood-prone crossings impassable; wet arterial slowdown elsewhere
            pair_labels = f"{u_lbl} {v_lbl}"
            if (
                "underpass" in rname
                or "sangamwadi" in pair_labels
                and "shivajinagar" in pair_labels
                or "dandekar bridge" in pair_labels
                and ("mhatre" in pair_labels or "sarasbaug" in pair_labels)
                or "rajaram bridge" in pair_labels
                and "deenanath" in pair_labels
            ):
                is_blocked = True
            elif any(k in rname for k in ("sinhagad", "karve", "bund garden", "nagar", "solapur")):
                mult = 2.2
            else:
                mult = 1.4

        state.update_congestion(edge.id, mult)
        state.set_blocked(edge.id, is_blocked)
        if is_blocked:
            blocked += 1
        elif mult > 1.0:
            congested += 1

    graph_live = state.get_graph()
    assert graph_live is not None
    graph_live.meta["traffic_source"] = "free_flow" if preset == "free_flow" else "simulation_preset"
    graph_live.meta["preset_label"] = PRESET_LABELS[preset]

    return state.get_graph_snapshot(), {
        "source": graph_live.meta["traffic_source"],
        "label": PRESET_LABELS[preset],
        "updated_edges": len(snapshot.edges),
        "congested_edges": congested,
        "blocked_edges": blocked,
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
