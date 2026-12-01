"""
Comprehensive pytest suite for the ResQRoute FastAPI backend (Phase 2).
Tests graph generation, traffic simulation, C++ subprocess integration,
contract schema compliance, malformed inputs, timeouts, and CORS.
"""

from __future__ import annotations

import csv
import json
import math
import pathlib
import subprocess
from typing import Any

from fastapi.testclient import TestClient
import jsonschema
import pytest
from referencing import Registry, Resource

from app.main import app
from app.services import engine_service
from app.simulation.traffic_state import traffic_state

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
CONTRACTS_DIR = REPO_ROOT / "contracts"


def _build_schema_registry() -> tuple[dict[str, Any], Registry]:
    graph_schema = json.loads((CONTRACTS_DIR / "graph.schema.json").read_text(encoding="utf-8"))
    engine_schema = json.loads((CONTRACTS_DIR / "engine_io.schema.json").read_text(encoding="utf-8"))
    api_schema = json.loads((CONTRACTS_DIR / "api.schema.json").read_text(encoding="utf-8"))

    registry = Registry().with_resources([
        ("resqroute/contracts/graph.schema.json", Resource.from_contents(graph_schema)),
        ("graph.schema.json", Resource.from_contents(graph_schema)),
        ("resqroute/contracts/engine_io.schema.json", Resource.from_contents(engine_schema)),
        ("engine_io.schema.json", Resource.from_contents(engine_schema)),
        ("resqroute/contracts/api.schema.json", Resource.from_contents(api_schema)),
        ("api.schema.json", Resource.from_contents(api_schema)),
    ])
    return api_schema, registry


API_SCHEMA, SCHEMA_REGISTRY = _build_schema_registry()


def validate_contract(def_name: str, payload: dict[str, Any]) -> None:
    subschema = {
        "$schema": API_SCHEMA["$schema"],
        "$ref": f"api.schema.json#/definitions/{def_name}",
    }
    jsonschema.Draft7Validator(subschema, registry=SCHEMA_REGISTRY).validate(payload)


@pytest.fixture(autouse=True)
def reset_state(monkeypatch: pytest.MonkeyPatch, tmp_path: pathlib.Path):
    """Ensure clean in-memory graph state and isolated benchmark output dir per test."""
    traffic_state.clear()
    monkeypatch.setenv("RESQROUTE_RESULTS_DIR", str(tmp_path))
    yield
    traffic_state.clear()


client = TestClient(app)


# ─────────────────────── Health & CORS ───────────────────────────────────────


def test_health_initial_and_after_graph():
    r1 = client.get("/api/health")
    assert r1.status_code == 200
    d1 = r1.json()
    validate_contract("HealthResponse", d1)
    assert d1["status"] == "ok"
    assert d1["engine_available"] is True
    assert d1["graph_loaded"] is False
    assert d1["node_count"] is None

    gen = client.post("/api/graph/generate", json={"node_count": 25, "seed": 42})
    assert gen.status_code == 200

    r2 = client.get("/api/health")
    assert r2.status_code == 200
    d2 = r2.json()
    validate_contract("HealthResponse", d2)
    assert d2["graph_loaded"] is True
    assert d2["node_count"] == 25
    assert d2["edge_count"] == gen.json()["edge_count"]


def test_health_degraded_when_engine_missing(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("RESQROUTE_ENGINE_PATH", "C:/nonexistent/resqroute_engine.exe")
    r = client.get("/api/health")
    assert r.status_code == 200
    d = r.json()
    validate_contract("HealthResponse", d)
    assert d["status"] == "degraded"
    assert d["engine_available"] is False


def test_cors_preflight_allows_vite_origin():
    r = client.options(
        "/api/health",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"


# ─────────────────────── Graph Generation & Current ──────────────────────────


def test_get_current_graph_404_when_empty():
    r = client.get("/api/graph/current")
    assert r.status_code == 404


def test_graph_generate_reproducible_and_schema_valid():
    r1 = client.post("/api/graph/generate", json={"node_count": 36, "seed": 101, "density": 0.2})
    r2 = client.post("/api/graph/generate", json={"node_count": 36, "seed": 101, "density": 0.2})
    assert r1.status_code == 200
    assert r2.status_code == 200

    g1 = r1.json()
    g2 = r2.json()
    validate_contract("GraphGenerateResponse", g1)

    assert g1["node_count"] == 36
    assert g1["nodes"] == g2["nodes"]
    assert g1["edges"] == g2["edges"]

    # Varied speeds must exist across road classes
    speeds = {e["speed_kmh"] for e in g1["edges"]}
    assert len(speeds) > 5

    # Admissibility invariant: road distance_km >= straight-line euclidean_km, speed <= v_max_kmh
    v_max = g1["meta"]["v_max_kmh"]
    world_km = g1["meta"]["world_size_km"]
    nodes_by_id = {n["id"]: n for n in g1["nodes"]}
    for e in g1["edges"]:
        u, v = nodes_by_id[e["source"]], nodes_by_id[e["target"]]
        euclid_km = math.hypot((v["x"] - u["x"]) * world_km, (v["y"] - u["y"]) * world_km)
        assert e["distance_km"] + 1e-6 >= euclid_km
        assert e["speed_kmh"] <= v_max + 1e-9

    cur = client.get("/api/graph/current")
    assert cur.status_code == 200
    assert cur.json()["edges"] == g1["edges"]


def test_graph_generate_grid_options():
    r = client.post(
        "/api/graph/generate",
        json={"node_count": 20, "seed": 7, "grid_rows": 4, "grid_cols": 5, "density": 0.0},
    )
    assert r.status_code == 200
    g = r.json()
    assert g["meta"]["grid_rows"] == 4
    assert g["meta"]["grid_cols"] == 5

    # Pure grid with 4x5 has 2*(4*4 + 3*5) = 62 directed edges
    assert g["edge_count"] == 62

    # Grid too small for node_count -> 422
    bad = client.post(
        "/api/graph/generate",
        json={"node_count": 20, "seed": 7, "grid_rows": 3, "grid_cols": 4},
    )
    assert bad.status_code == 422


# ─────────────────────── Traffic & Routing Integration ───────────────────────


def test_traffic_and_route_errors_before_graph():
    assert client.post("/api/traffic/update", json={"edge_id": 0, "congestion_multiplier": 2.0}).status_code == 400
    assert client.post("/api/traffic/block", json={"edge_id": 0, "blocked": True}).status_code == 400
    assert client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 1},
    ).status_code == 400


def test_route_all_algorithms_agree_and_bfs_marked_baseline():
    client.post("/api/graph/generate", json={"node_count": 49, "seed": 42, "density": 0.15})

    results = {}
    for alg in ("dijkstra", "astar", "bfs", "floyd_warshall"):
        r = client.post(
            "/api/route/compute",
            json={"algorithm": alg, "source": 0, "destination": 48},
        )
        assert r.status_code == 200
        data = r.json()
        validate_contract("RouteComputeResponse", data)
        assert data["success"] is True
        assert data["is_baseline"] is (alg == "bfs")
        assert data["error"] is None
        assert data["path"][0] == 0 and data["path"][-1] == 48
        results[alg] = data

    # Weighted algorithms must match optimal travel time exactly
    assert results["dijkstra"]["total_cost"] == pytest.approx(results["astar"]["total_cost"], rel=1e-5)
    assert results["dijkstra"]["total_cost"] == pytest.approx(results["floyd_warshall"]["total_cost"], rel=1e-5)
    assert results["bfs"]["total_cost"] >= results["dijkstra"]["total_cost"] - 1e-6


def test_traffic_congestion_and_blocking_reroute_and_unreachable():
    gen = client.post("/api/graph/generate", json={"node_count": 25, "seed": 42, "density": 0.1}).json()

    base = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 24},
    ).json()
    assert base["success"] is True
    base_cost = base["total_cost"]

    # Unknown edge_id -> 404
    assert client.post("/api/traffic/update", json={"edge_id": 99999, "congestion_multiplier": 2.0}).status_code == 404
    assert client.post("/api/traffic/block", json={"edge_id": 99999, "blocked": True}).status_code == 404

    # Congest every edge leaving node 0 along the current first hop heavily
    first_u, first_v = base["path"][0], base["path"][1]
    first_edge = next(e for e in gen["edges"] if e["source"] == first_u and e["target"] == first_v)

    upd = client.post(
        "/api/traffic/update",
        json={"edge_id": first_edge["id"], "congestion_multiplier": 8.0},
    )
    assert upd.status_code == 200
    validate_contract("TrafficUpdateResponse", upd.json())
    assert upd.json()["congestion_multiplier"] == 8.0

    congested = client.post(
        "/api/route/compute",
        json={"algorithm": "astar", "source": 0, "destination": 24},
    ).json()
    assert congested["success"] is True
    assert congested["total_cost"] > base_cost

    # Restore congestion -> cost returns to base_cost
    client.post("/api/traffic/update", json={"edge_id": first_edge["id"], "congestion_multiplier": 1.0})
    restored = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 24},
    ).json()
    assert restored["total_cost"] == pytest.approx(base_cost, rel=1e-6)

    # Block ALL outgoing edges from node 0 -> unreachable destination returns success=False cleanly
    outgoing_from_0 = [e["id"] for e in gen["edges"] if e["source"] == 0]
    for eid in outgoing_from_0:
        b = client.post("/api/traffic/block", json={"edge_id": eid, "blocked": True})
        assert b.status_code == 200
        validate_contract("TrafficUpdateResponse", b.json())
        assert b.json()["blocked"] is True

    unreach = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 24},
    ).json()
    validate_contract("RouteComputeResponse", unreach)
    assert unreach["success"] is False
    assert unreach["path"] is None
    assert unreach["total_cost"] is None
    assert unreach["error"] is not None

    # Restore edges -> reachable again
    for eid in outgoing_from_0:
        client.post("/api/traffic/block", json={"edge_id": eid, "blocked": False})

    back = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 24},
    ).json()
    assert back["success"] is True
    assert back["total_cost"] == pytest.approx(base_cost, rel=1e-6)


def test_route_invalid_node_and_floyd_warshall_limit():
    client.post("/api/graph/generate", json={"node_count": 305, "seed": 11, "density": 0.0})

    # Out-of-range node returns structured RouteComputeResponse failure
    bad_node = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 9999},
    )
    assert bad_node.status_code == 200
    d_bad = bad_node.json()
    validate_contract("RouteComputeResponse", d_bad)
    assert d_bad["success"] is False
    assert "out of range" in d_bad["error"].lower()

    # Floyd-Warshall > 300 nodes returns clear error
    fw_over = client.post(
        "/api/route/compute",
        json={"algorithm": "floyd_warshall", "source": 0, "destination": 304},
    )
    assert fw_over.status_code == 200
    d_fw = fw_over.json()
    validate_contract("RouteComputeResponse", d_fw)
    assert d_fw["success"] is False
    assert "node limit" in d_fw["error"].lower()


# ─────────────────────── Malformed Input (422) Tests ─────────────────────────


@pytest.mark.parametrize(
    "endpoint,payload",
    [
        ("/api/graph/generate", {"node_count": 1, "seed": 42}),
        ("/api/graph/generate", {"node_count": 10001, "seed": 42}),
        ("/api/graph/generate", {"node_count": 20, "seed": 42, "density": 1.5}),
        ("/api/graph/generate", {"node_count": 20, "seed": 42, "extra": 123}),
        ("/api/traffic/update", {"edge_id": -1, "congestion_multiplier": 2.0}),
        ("/api/traffic/update", {"edge_id": 0, "congestion_multiplier": 0.5}),
        ("/api/traffic/update", {"edge_id": 0, "congestion_multiplier": 2.0, "extra": True}),
        ("/api/traffic/block", {"edge_id": 0, "blocked": "not-a-bool-if-strict"}),
        ("/api/traffic/block", {"edge_id": -2, "blocked": True}),
        ("/api/route/compute", {"algorithm": "bellman_ford", "source": 0, "destination": 1}),
        ("/api/route/compute", {"algorithm": "dijkstra", "source": -1, "destination": 1}),
        ("/api/route/compute", {"algorithm": "dijkstra", "source": 0, "destination": 1, "foo": "bar"}),
        ("/api/benchmark/run", {"algorithms": [], "graph_sizes": [50], "trials": 3, "seed": 42}),
        ("/api/benchmark/run", {"algorithms": ["dijkstra"], "graph_sizes": [1], "trials": 3, "seed": 42}),
        ("/api/benchmark/run", {"algorithms": ["dijkstra"], "graph_sizes": [50], "trials": 1, "seed": 42}),
        ("/api/benchmark/run", {"algorithms": ["dijkstra"], "graph_sizes": [50], "trials": 99, "seed": 42}),
    ],
)
def test_malformed_inputs_return_422(endpoint: str, payload: dict[str, Any]):
    # Note: Pydantic coerces strings like "true", while "not-a-bool-if-strict" fails bool parsing
    r = client.post(endpoint, json=payload)
    assert r.status_code == 422


def test_malformed_raw_json_body_returns_422():
    r = client.post(
        "/api/route/compute",
        content="{broken json",
        headers={"Content-Type": "application/json"},
    )
    assert r.status_code == 422


# ─────────────────────── Timeout & Subprocess Failure Tests ──────────────────


def test_route_engine_timeout_returns_504(monkeypatch: pytest.MonkeyPatch):
    client.post("/api/graph/generate", json={"node_count": 20, "seed": 42})

    def fake_timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd=["resqroute_engine"], timeout=0.05)

    monkeypatch.setattr(engine_service.subprocess, "run", fake_timeout)

    r = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 19},
    )
    assert r.status_code == 504
    assert "timed out" in r.json()["detail"].lower()


def test_benchmark_engine_timeout_returns_504(monkeypatch: pytest.MonkeyPatch):
    def fake_timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd=["resqroute_engine"], timeout=0.05)

    monkeypatch.setattr(engine_service.subprocess, "run", fake_timeout)

    r = client.post(
        "/api/benchmark/run",
        json={"algorithms": ["dijkstra"], "graph_sizes": [50], "trials": 2, "seed": 42},
    )
    assert r.status_code == 504
    assert "timed out" in r.json()["detail"].lower()


def test_benchmark_real_subprocess_timeout_returns_504(monkeypatch: pytest.MonkeyPatch):
    """Trigger an actual OS subprocess.TimeoutExpired via tiny timeout on an O(V^3) benchmark."""
    monkeypatch.setenv("RESQROUTE_BENCHMARK_TIMEOUT", "0.001")

    r = client.post(
        "/api/benchmark/run",
        json={"algorithms": ["floyd_warshall"], "graph_sizes": [300], "trials": 20, "seed": 42},
    )
    assert r.status_code == 504
    assert "timed out" in r.json()["detail"].lower()


def test_engine_missing_returns_503(monkeypatch: pytest.MonkeyPatch):
    client.post("/api/graph/generate", json={"node_count": 10, "seed": 42})
    monkeypatch.setenv("RESQROUTE_ENGINE_PATH", "C:/nonexistent/resqroute_engine.exe")

    r = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 9},
    )
    assert r.status_code == 503


def test_engine_invalid_stdout_returns_502(monkeypatch: pytest.MonkeyPatch):
    client.post("/api/graph/generate", json={"node_count": 10, "seed": 42})

    def fake_bad_stdout(*args, **kwargs):
        return subprocess.CompletedProcess(
            args=["resqroute_engine"], returncode=0, stdout="not-json", stderr=""
        )

    monkeypatch.setattr(engine_service.subprocess, "run", fake_bad_stdout)

    r = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 9},
    )
    assert r.status_code == 502


# ─────────────────────── Benchmark Endpoint & Persistence ────────────────────


def test_benchmark_run_executes_cpp_and_saves_csv_and_json(tmp_path: pathlib.Path):
    r = client.post(
        "/api/benchmark/run",
        json={
            "algorithms": ["dijkstra", "astar", "bfs", "floyd_warshall"],
            "graph_sizes": [20, 50],
            "trials": 2,
            "seed": 42,
        },
    )
    assert r.status_code == 200
    data = r.json()
    validate_contract("BenchmarkRunResponse", data)

    assert len(data["summary"]) == 8
    assert len(data["trials"]) == 16
    assert "compiler" in data["machine_info"]
    assert "os" in data["machine_info"]

    json_files = list(tmp_path.glob("*.json"))
    csv_files = list(tmp_path.glob("*.csv"))
    assert len(json_files) == 1
    assert len(csv_files) == 1

    with csv_files[0].open("r", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    assert len(rows) == 8


# ─────────────────────── Phase 6: D* Lite & Multi-Ambulance Dispatch ─────────


def test_dstar_lite_route_and_incremental_replan():
    gen = client.post("/api/graph/generate", json={"node_count": 64, "seed": 42, "density": 0.15}).json()

    dijk0 = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 63},
    ).json()
    ds0 = client.post(
        "/api/route/compute",
        json={"algorithm": "dstar_lite", "source": 0, "destination": 63},
    ).json()
    validate_contract("RouteComputeResponse", ds0)
    assert ds0["success"] is True
    assert ds0["is_baseline"] is False
    assert ds0["total_cost"] == pytest.approx(dijk0["total_cost"], rel=1e-6)

    # Block first edge on active route -> incremental D* Lite replan matches fresh Dijkstra
    e1 = next(
        e for e in gen["edges"] if e["source"] == ds0["path"][0] and e["target"] == ds0["path"][1]
    )
    client.post("/api/traffic/block", json={"edge_id": e1["id"], "blocked": True})

    dijk1 = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": 0, "destination": 63},
    ).json()
    ds1 = client.post(
        "/api/route/compute",
        json={"algorithm": "dstar_lite", "source": 0, "destination": 63},
    ).json()
    validate_contract("RouteComputeResponse", ds1)
    assert ds1["success"] is True
    assert ds1["total_cost"] == pytest.approx(dijk1["total_cost"], rel=1e-6)


def test_multi_ambulance_dispatch_endpoint():
    # Missing graph -> 400
    no_graph = client.post(
        "/api/dispatch/assign",
        json={"ambulance_nodes": [0], "incident_nodes": [1]},
    )
    assert no_graph.status_code == 400

    client.post("/api/graph/generate", json={"node_count": 49, "seed": 42, "density": 0.15})

    for strat in ("optimal", "greedy"):
        r = client.post(
            "/api/dispatch/assign",
            json={
                "ambulance_nodes": [0, 6, 42],
                "incident_nodes": [24, 38, 48],
                "algorithm": "astar",
                "strategy": strat,
            },
        )
        assert r.status_code == 200
        d = r.json()
        validate_contract("DispatchAssignResponse", d)
        assert d["success"] is True
        assert len(d["assignments"]) == 3
        assert d["unassigned_incidents"] == []
        assert d["total_response_time_min"] > 0

    # Malformed dispatch input -> 422
    bad = client.post(
        "/api/dispatch/assign",
        json={"ambulance_nodes": [], "incident_nodes": [1], "algorithm": "astar"},
    )
    assert bad.status_code == 422

    # Unreachable isolated destination in dispatch
    snap = client.get("/api/graph/current").json()
    for e in snap["edges"]:
        if e["target"] == 48:
            client.post("/api/traffic/block", json={"edge_id": e["id"], "blocked": True})
    unreach = client.post(
        "/api/dispatch/assign",
        json={"ambulance_nodes": [0, 6], "incident_nodes": [24, 48], "strategy": "optimal"},
    ).json()
    validate_contract("DispatchAssignResponse", unreach)
    assert unreach["success"] is True
    assert unreach["unassigned_incidents"] == [48]


def test_single_container_spa_serving(monkeypatch: pytest.MonkeyPatch, tmp_path: pathlib.Path):
    # Disabled by default in local dev
    assert client.get("/network").status_code == 404

    dist_dir = tmp_path / "dist"
    (dist_dir / "assets").mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><title>ResQRoute SPA</title></html>", encoding="utf-8")
    (dist_dir / "assets" / "app.js").write_text("console.log('ok');", encoding="utf-8")

    monkeypatch.setenv("RESQROUTE_SERVE_FRONTEND", "1")
    monkeypatch.setenv("RESQROUTE_FRONTEND_DIST", str(dist_dir))

    r_root = client.get("/")
    assert r_root.status_code == 200 and "ResQRoute SPA" in r_root.text
    assert "no-store" in r_root.headers.get("cache-control", "").lower()

    r_route = client.get("/dispatch")
    assert r_route.status_code == 200 and "ResQRoute SPA" in r_route.text

    r_asset = client.get("/assets/app.js")
    assert r_asset.status_code == 200 and "console.log" in r_asset.text
    assert "immutable" in r_asset.headers.get("cache-control", "").lower()

    # Unknown /api/* routes must still return 404 (not index.html)
    assert client.get("/api/does-not-exist").status_code == 404
    assert client.get("/api").status_code == 404


def test_pune_graph_schema_and_cpp_algorithm_parity():
    r = client.post("/api/graph/pune")
    assert r.status_code == 200
    g = r.json()
    jsonschema.Draft7Validator(
        {"$schema": API_SCHEMA["$schema"], "$ref": "graph.schema.json"},
        registry=SCHEMA_REGISTRY,
    ).validate(g)
    assert g["meta"]["map_mode"] == "pune"
    assert g["node_count"] == 42
    assert g["edge_count"] > 120
    assert "bounds" in g["meta"] and "node_coords" in g["meta"] and "edge_meta" in g["meta"]

    sassoon = next(n["id"] for n in g["nodes"] if "Sassoon" in n["label"])
    deenanath = next(n["id"] for n in g["nodes"] if "Deenanath" in n["label"])

    costs = {}
    for alg in ("dijkstra", "astar", "dstar_lite", "floyd_warshall"):
        res = client.post(
            "/api/route/compute",
            json={"algorithm": alg, "source": sassoon, "destination": deenanath},
        )
        assert res.status_code == 200
        d = res.json()
        validate_contract("RouteComputeResponse", d)
        assert d["success"] is True
        costs[alg] = d["total_cost"]

    assert costs["astar"] == pytest.approx(costs["dijkstra"], abs=1e-4)
    assert costs["dstar_lite"] == pytest.approx(costs["dijkstra"], abs=1e-4)
    assert costs["floyd_warshall"] == pytest.approx(costs["dijkstra"], abs=1e-4)


def test_pune_snap_search_and_tomtom_missing_key(monkeypatch: pytest.MonkeyPatch):
    g = client.post("/api/graph/pune").json()
    sassoon = next(n["id"] for n in g["nodes"] if "Sassoon" in n["label"])

    # Local landmark search
    search_resp = client.get("/api/graph/pune/search", params={"q": "Sassoon"})
    assert search_resp.status_code == 200
    hits = search_resp.json()["results"]
    assert len(hits) >= 1 and any(h["snapped_node_id"] == sassoon for h in hits)

    # Arbitrary coordinate snap anywhere in Pune (e.g. Shaniwar Wada)
    snap_resp = client.post(
        "/api/graph/pune/snap",
        json={"lat": 18.5201, "lon": 73.8553, "label": "Shaniwar Wada", "role": "destination"},
    )
    assert snap_resp.status_code == 200
    snap = snap_resp.json()
    assert snap["label"] == "Shaniwar Wada"
    assert 0 <= snap["nearest_node_id"] < g["node_count"]
    assert len(snap["connector_geom"]) >= 2

    route = client.post(
        "/api/route/compute",
        json={"algorithm": "astar", "source": sassoon, "destination": snap["nearest_node_id"]},
    )
    assert route.status_code == 200 and route.json()["success"] is True

    # GPS source snap near Bharati Hospital heading to Ruby Hall must NOT stop at Bharati first
    ruby_id = next(n["id"] for n in g["nodes"] if "Ruby Hall" in n["label"])
    bharati_id = next(n["id"] for n in g["nodes"] if "Bharati" in n["label"])
    gps_snap = client.post(
        "/api/graph/pune/snap",
        json={
            "lat": 18.4585,
            "lon": 73.8548,
            "label": "My GPS Location",
            "role": "source",
            "destination_id": ruby_id,
        },
    )
    assert gps_snap.status_code == 200
    gs = gps_snap.json()
    assert gs["nearest_node_id"] != bharati_id
    assert g["meta"]["node_coords"][str(gs["nearest_node_id"])]["kind"] != "hospital"

    monkeypatch.delenv("TOMTOM_API_KEY", raising=False)
    missing_key = client.post("/api/traffic/pune-sync", json={})
    assert missing_key.status_code == 400
    assert "tomtom" in missing_key.json()["detail"].lower()


def test_pune_nearest_hospitals_ranking_and_emergency_quickest():
    g = client.post("/api/graph/pune").json()
    # Query from Baner coordinates near Jupiter Hospital Baner
    baner_resp = client.post(
        "/api/graph/pune/nearest-hospitals",
        json={
            "lat": 18.5620,
            "lon": 73.7880,
            "label": "Balewadi High Street",
            "algorithm": "astar",
        },
    )
    assert baner_resp.status_code == 200
    baner_data = baner_resp.json()
    hospitals = baner_data["hospitals"]
    assert len(hospitals) == 11
    etas = [h["eta_min"] for h in hospitals if h["reachable"]]
    assert etas == sorted(etas)
    assert baner_data["quickest_hospital_id"] == hospitals[0]["node_id"]
    assert hospitals[0]["is_quickest"] is True
    assert "Jupiter Hospital" in hospitals[0]["label"]

    # Query directly by node id (e.g. Katraj Chowk -> Bharati Hospital should lead)
    katraj_id = next(n["id"] for n in g["nodes"] if "Katraj" in n["label"])
    katraj_resp = client.post(
        "/api/graph/pune/nearest-hospitals",
        json={"source_node_id": katraj_id, "algorithm": "dijkstra"},
    )
    assert katraj_resp.status_code == 200
    katraj_data = katraj_resp.json()
    assert katraj_data["source"]["nearest_node_id"] == katraj_id
    assert "Bharati" in katraj_data["hospitals"][0]["label"]


def test_country_car_graph_build_schema_and_cpp_parity(monkeypatch: pytest.MonkeyPatch):
    cities = [
        {"name": "Mumbai", "lat": 19.0760, "lon": 72.8777, "area": "Maharashtra"},
        {"name": "Pune", "lat": 18.5204, "lon": 73.8567, "area": "Maharashtra"},
        {"name": "Nashik", "lat": 19.9975, "lon": 73.7898, "area": "Maharashtra"},
        {"name": "Aurangabad", "lat": 19.8762, "lon": 75.3433, "area": "Maharashtra"},
        {"name": "Nagpur", "lat": 21.1458, "lon": 79.0882, "area": "Maharashtra"},
    ]
    r = client.post(
        "/api/graph/country/build",
        json={"cities": cities, "country_hint": "India"},
    )
    assert r.status_code == 200, r.text
    g = r.json()
    jsonschema.Draft7Validator(
        {"$schema": API_SCHEMA["$schema"], "$ref": "graph.schema.json"},
        registry=SCHEMA_REGISTRY,
    ).validate(g)
    assert g["meta"]["map_mode"] == "country"
    assert g["meta"]["vehicle_type"] == "car"
    assert g["node_count"] == 5

    mumbai = 0
    nagpur = 4
    costs = {}
    for alg in ("dijkstra", "astar", "dstar_lite", "floyd_warshall"):
        res = client.post(
            "/api/route/compute",
            json={"algorithm": alg, "source": mumbai, "destination": nagpur},
        )
        assert res.status_code == 200
        d = res.json()
        validate_contract("RouteComputeResponse", d)
        assert d["success"] is True
        assert d["path_distance_km"] > 500.0
        costs[alg] = d["total_cost"]

    assert costs["astar"] == pytest.approx(costs["dijkstra"], abs=1e-3)
    assert costs["dstar_lite"] == pytest.approx(costs["dijkstra"], abs=1e-3)
    assert costs["floyd_warshall"] == pytest.approx(costs["dijkstra"], abs=1e-3)

    # Unknown city fails cleanly with HTTP 400
    monkeypatch.setattr(
        "app.services.country_service.search_country_cities",
        lambda q, country_hint=None: [],
    )
    bad = client.post(
        "/api/graph/country/build",
        json={"cities": [{"name": "NowherevilleXYZ"}, {"name": "Fakeopolis123"}]},
    )
    assert bad.status_code == 400





