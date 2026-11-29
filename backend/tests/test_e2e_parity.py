"""
Phase 4 End-to-End Integration & Parity Tests.
Verifies that FastAPI endpoints match direct C++ engine execution on the exact
same exported CityGraph JSON across normal, congested, road-closure, restored,
and unreachable scenarios, and that all payloads satisfy contracts/*.schema.json.
"""

from __future__ import annotations

import json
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


def _load_validators():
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
    return api_schema, engine_schema, registry


API_SCHEMA, ENGINE_SCHEMA, REGISTRY = _load_validators()


def validate_def(schema: dict[str, Any], schema_name: str, def_name: str, payload: dict[str, Any]):
    subschema = {"$schema": schema["$schema"], "$ref": f"{schema_name}#/definitions/{def_name}"}
    jsonschema.Draft7Validator(subschema, registry=REGISTRY).validate(payload)


def call_cpp_directly(graph_json: dict[str, Any], alg: str, src: int, dst: int) -> dict[str, Any]:
    binary = engine_service.resolve_engine_path()
    assert binary is not None, "Compiled C++ engine binary must exist for Phase 4 tests."
    req = {
        "request_id": f"e2e-{alg}-{src}-{dst}",
        "algorithm": alg,
        "graph": graph_json,
        "source": src,
        "destination": dst,
        "v_max_kmh": graph_json["meta"]["v_max_kmh"],
        "world_size_km": graph_json["meta"]["world_size_km"],
        "floyd_warshall_node_limit": 300,
    }
    validate_def(ENGINE_SCHEMA, "engine_io.schema.json", "EngineRequest", req)
    proc = subprocess.run(
        [str(binary)],
        input=json.dumps(req),
        text=True,
        capture_output=True,
        timeout=30,
        check=True,
    )
    resp = json.loads(proc.stdout)
    validate_def(ENGINE_SCHEMA, "engine_io.schema.json", "EngineResponse", resp)
    return resp


@pytest.fixture(autouse=True)
def _clean_state(monkeypatch: pytest.MonkeyPatch, tmp_path: pathlib.Path):
    traffic_state.clear()
    monkeypatch.setenv("RESQROUTE_RESULTS_DIR", str(tmp_path))
    yield
    traffic_state.clear()


client = TestClient(app)


@pytest.mark.parametrize("node_count,seed", [(16, 42), (49, 101), (100, 777)])
def test_e2e_api_matches_direct_cpp_engine_across_states(node_count: int, seed: int):
    gen = client.post(
        "/api/graph/generate",
        json={"node_count": node_count, "seed": seed, "density": 0.15},
    )
    assert gen.status_code == 200
    src, dst = 0, node_count - 1

    def assert_parity(stage: str):
        snap = client.get("/api/graph/current").json()
        validate_def(API_SCHEMA, "api.schema.json", "GraphGenerateResponse", snap)
        for alg in ("dijkstra", "astar", "bfs", "floyd_warshall", "dstar_lite"):
            api_resp = client.post(
                "/api/route/compute",
                json={"algorithm": alg, "source": src, "destination": dst},
            ).json()
            validate_def(API_SCHEMA, "api.schema.json", "RouteComputeResponse", api_resp)
            cpp_resp = call_cpp_directly(snap, alg, src, dst)

            assert api_resp["success"] == cpp_resp["success"], f"{stage} {alg} success mismatch"
            assert api_resp["path"] == cpp_resp["path"], f"{stage} {alg} path mismatch"
            if alg != "dstar_lite":
                assert api_resp["visited_nodes"] == cpp_resp["visited_nodes"]
                assert api_resp["expanded_nodes"] == cpp_resp["expanded_nodes"]
                assert api_resp["operation_count"] == cpp_resp["operation_count"]
            if api_resp["total_cost"] is not None:
                assert api_resp["total_cost"] == pytest.approx(cpp_resp["total_cost"], rel=1e-9)
            if api_resp["path_distance_km"] is not None:
                assert api_resp["path_distance_km"] == pytest.approx(
                    cpp_resp["path_distance_km"], rel=1e-9
                )

    # 1. Free-flow parity
    assert_parity("free-flow")

    # 2. Congest first hop on optimal path heavily (8.0x) and re-verify parity
    snap = client.get("/api/graph/current").json()
    dijk = client.post(
        "/api/route/compute",
        json={"algorithm": "dijkstra", "source": src, "destination": dst},
    ).json()
    e1 = next(
        e for e in snap["edges"] if e["source"] == dijk["path"][0] and e["target"] == dijk["path"][1]
    )
    client.post("/api/traffic/update", json={"edge_id": e1["id"], "congestion_multiplier": 8.0})
    assert_parity("congested")

    # 3. Block that congested segment -> reroute parity
    client.post("/api/traffic/block", json={"edge_id": e1["id"], "blocked": True})
    assert_parity("single-road-blocked")

    # 4. Block ALL incoming edges into destination -> unreachable parity across all 4 algorithms
    incoming_dst = [e["id"] for e in snap["edges"] if e["target"] == dst]
    for eid in incoming_dst:
        client.post("/api/traffic/block", json={"edge_id": eid, "blocked": True})
    assert_parity("unreachable-destination")

    # 5. Restore all modified edges -> parity restored
    for eid in [e1["id"], *incoming_dst]:
        client.post("/api/traffic/block", json={"edge_id": eid, "blocked": False})
    client.post("/api/traffic/update", json={"edge_id": e1["id"], "congestion_multiplier": 1.0})
    assert_parity("restored")
