#!/usr/bin/env python3
"""
CLI smoke & contract-validation test script for resqroute_engine.
Pipes JSON payloads into the compiled C++ binary over stdin and validates
stdout JSON responses against contracts/engine_io.schema.json.
"""

import json
import math
import pathlib
import subprocess
import sys
from typing import Any, Dict

import jsonschema
from referencing import Registry, Resource

ROOT = pathlib.Path(__file__).resolve().parents[2]
ENGINE_BIN = ROOT / "algorithm-engine" / "build" / "resqroute_engine.exe"
if not ENGINE_BIN.exists():
    ENGINE_BIN = ROOT / "algorithm-engine" / "build" / "resqroute_engine"

CONTRACTS_DIR = ROOT / "contracts"


def load_validators():
    graph_schema = json.loads((CONTRACTS_DIR / "graph.schema.json").read_text(encoding="utf-8"))
    engine_schema = json.loads((CONTRACTS_DIR / "engine_io.schema.json").read_text(encoding="utf-8"))

    registry = Registry().with_resources([
        ("resqroute/contracts/graph.schema.json", Resource.from_contents(graph_schema)),
        ("graph.schema.json", Resource.from_contents(graph_schema)),
        ("resqroute/contracts/engine_io.schema.json", Resource.from_contents(engine_schema)),
        ("engine_io.schema.json", Resource.from_contents(engine_schema)),
    ])
    return engine_schema, registry


def validate_definition(schema: Dict[str, Any], registry: Registry, def_name: str, payload: Dict[str, Any]):
    subschema = {
        "$schema": schema["$schema"],
        "$ref": f"engine_io.schema.json#/definitions/{def_name}",
    }
    validator = jsonschema.Draft7Validator(subschema, registry=registry)
    validator.validate(payload)


def sample_graph() -> Dict[str, Any]:
    return {
        "node_count": 6,
        "edge_count": 8,
        "seed": 42,
        "generated_at": "2026-11-29T00:00:00Z",
        "nodes": [
            {"id": 0, "x": 0.0, "y": 0.0, "label": "N-0"},
            {"id": 1, "x": 0.5, "y": 0.0, "label": "N-1"},
            {"id": 2, "x": 1.0, "y": 0.0, "label": "N-2"},
            {"id": 3, "x": 0.0, "y": 1.0, "label": "N-3"},
            {"id": 4, "x": 0.5, "y": 1.0, "label": "N-4"},
            {"id": 5, "x": 1.0, "y": 1.0, "label": "N-5"},
        ],
        "edges": [
            {"id": 0, "source": 0, "target": 1, "distance_km": 5.0,  "speed_kmh": 50.0,  "travel_time_min": 6.0,  "bidirectional": False, "congestion_multiplier": 1.0, "blocked": False},
            {"id": 1, "source": 0, "target": 3, "distance_km": 10.0, "speed_kmh": 100.0, "travel_time_min": 6.0,  "bidirectional": False, "congestion_multiplier": 1.0, "blocked": False},
            {"id": 2, "source": 1, "target": 2, "distance_km": 5.0,  "speed_kmh": 50.0,  "travel_time_min": 6.0,  "bidirectional": False, "congestion_multiplier": 1.0, "blocked": False},
            {"id": 3, "source": 1, "target": 4, "distance_km": 10.0, "speed_kmh": 50.0,  "travel_time_min": 12.0, "bidirectional": False, "congestion_multiplier": 1.0, "blocked": False},
            {"id": 4, "source": 2, "target": 5, "distance_km": 10.0, "speed_kmh": 50.0,  "travel_time_min": 12.0, "bidirectional": False, "congestion_multiplier": 1.0, "blocked": False},
            {"id": 5, "source": 3, "target": 4, "distance_km": 5.0,  "speed_kmh": 100.0, "travel_time_min": 3.0,  "bidirectional": False, "congestion_multiplier": 1.0, "blocked": False},
            {"id": 6, "source": 4, "target": 5, "distance_km": 5.0,  "speed_kmh": 100.0, "travel_time_min": 3.0,  "bidirectional": False, "congestion_multiplier": 1.0, "blocked": False},
            # Slow 1-hop shortcut so BFS diverges from weighted shortest-path algorithms:
            {"id": 7, "source": 0, "target": 5, "distance_km": 14.14, "speed_kmh": 20.0, "travel_time_min": 42.42, "bidirectional": False, "congestion_multiplier": 1.0, "blocked": False},
        ],
    }


def run_engine(payload_str: str) -> subprocess.CompletedProcess:
    if not ENGINE_BIN.exists():
        raise FileNotFoundError(f"Engine binary not found at {ENGINE_BIN}")
    return subprocess.run(
        [str(ENGINE_BIN)],
        input=payload_str,
        text=True,
        capture_output=True,
        timeout=15,
    )


def main() -> int:
    engine_schema, registry = load_validators()
    g = sample_graph()

    print(f"Testing engine binary: {ENGINE_BIN}")

    # 1. All 5 algorithms on valid route request
    costs = {}
    for alg in ["dijkstra", "astar", "bfs", "floyd_warshall", "dstar_lite"]:
        req = {
            "request_id": f"cli-{alg}",
            "algorithm": alg,
            "graph": g,
            "source": 0,
            "destination": 5,
            "v_max_kmh": 100.0,
            "world_size_km": 10.0,
        }
        validate_definition(engine_schema, registry, "EngineRequest", req)
        proc = run_engine(json.dumps(req))
        assert proc.returncode == 0, f"{alg} exited with {proc.returncode}: {proc.stderr}"
        resp = json.loads(proc.stdout)
        validate_definition(engine_schema, registry, "EngineResponse", resp)
        assert resp["success"] is True, f"{alg} failed: {resp.get('error')}"
        assert resp["request_id"] == req["request_id"]
        costs[alg] = resp["total_cost"]
        print(f"[PASS] CLI route {alg:14s}: path={resp['path']} cost={resp['total_cost']:.2f} min")

    assert math.isclose(costs["dijkstra"], 12.0, rel_tol=1e-6)
    assert math.isclose(costs["astar"], 12.0, rel_tol=1e-6)
    assert math.isclose(costs["floyd_warshall"], 12.0, rel_tol=1e-6)
    assert math.isclose(costs["dstar_lite"], 12.0, rel_tol=1e-6)
    assert math.isclose(costs["bfs"], 42.42, rel_tol=1e-6)
    print("[PASS] CLI cross-validation: Dijkstra == A* == FW == D* Lite (12.0), BFS baseline (42.42)")

    # 1b. D* Lite incremental replanning via dstar_replan_deltas
    g_blocked = json.loads(json.dumps(g))
    g_blocked["edges"][1]["blocked"] = True  # block 0->3
    req_dstar_inc = {
        "request_id": "cli-dstar-inc",
        "algorithm": "dstar_lite",
        "graph": g_blocked,
        "source": 0,
        "destination": 5,
        "v_max_kmh": 100.0,
        "world_size_km": 10.0,
        "dstar_replan_deltas": [
            {"edge_id": 1, "prev_congestion_multiplier": 1.0, "prev_blocked": False}
        ],
    }
    validate_definition(engine_schema, registry, "EngineRequest", req_dstar_inc)
    resp_inc = json.loads(run_engine(json.dumps(req_dstar_inc)).stdout)
    validate_definition(engine_schema, registry, "EngineResponse", resp_inc)
    assert resp_inc["success"] is True and math.isclose(resp_inc["total_cost"], 21.0, rel_tol=1e-6)
    print("[PASS] CLI D* Lite incremental replanning returns rerouted cost=21.0 min")

    # 2. Unreachable destination
    req_unreach = {
        "request_id": "cli-unreach",
        "algorithm": "dijkstra",
        "graph": g,
        "source": 5,
        "destination": 0,
    }
    proc = run_engine(json.dumps(req_unreach))
    assert proc.returncode == 0
    resp_unreach = json.loads(proc.stdout)
    validate_definition(engine_schema, registry, "EngineResponse", resp_unreach)
    assert resp_unreach["success"] is False and resp_unreach["path"] is None and resp_unreach["error"]
    print("[PASS] CLI unreachable destination returns clean EngineResponse failure")

    # 3. Floyd-Warshall node limit guard
    req_fw_limit = {
        "request_id": "cli-fw-limit",
        "algorithm": "floyd_warshall",
        "graph": g,
        "source": 0,
        "destination": 5,
        "floyd_warshall_node_limit": 5,
    }
    proc = run_engine(json.dumps(req_fw_limit))
    assert proc.returncode == 0
    resp_fw_limit = json.loads(proc.stdout)
    validate_definition(engine_schema, registry, "EngineResponse", resp_fw_limit)
    assert resp_fw_limit["success"] is False and "node limit" in resp_fw_limit["error"]
    print("[PASS] CLI Floyd-Warshall node limit guard triggers cleanly")

    # 4. Malformed JSON stdin
    proc_bad = run_engine("{not valid json")
    assert proc_bad.returncode != 0
    resp_bad = json.loads(proc_bad.stdout)
    assert resp_bad["success"] is False and "JSON parse error" in resp_bad["error"]
    print("[PASS] CLI malformed JSON returns structured error and non-zero exit")

    # 5. Benchmark mode end-to-end
    bench_req = {
        "request_id": "cli-bench-1",
        "mode": "benchmark",
        "algorithms": ["dijkstra", "astar", "bfs", "floyd_warshall"],
        "graph_sizes": [20, 50],
        "trials": 3,
        "seed": 42,
        "floyd_warshall_node_limit": 300,
    }
    validate_definition(engine_schema, registry, "BenchmarkRequest", bench_req)
    proc_bench = run_engine(json.dumps(bench_req))
    assert proc_bench.returncode == 0, f"bench failed: {proc_bench.stderr}"
    resp_bench = json.loads(proc_bench.stdout)
    validate_definition(engine_schema, registry, "BenchmarkResponse", resp_bench)
    assert len(resp_bench["summary"]) == 8  # 4 algos * 2 sizes
    assert len(resp_bench["trials"]) == 24  # 8 * 3 measured trials (warm-up discarded)
    print("[PASS] CLI benchmark mode produces schema-valid BenchmarkResponse (8 summary rows, 24 trials)")

    # 6. Multi-ambulance dispatch mode end-to-end
    dispatch_req = {
        "request_id": "cli-dispatch-1",
        "mode": "dispatch",
        "algorithm": "astar",
        "strategy": "optimal",
        "graph": g,
        "ambulance_nodes": [0, 1],
        "incident_nodes": [4, 5],
        "v_max_kmh": 100.0,
        "world_size_km": 10.0,
    }
    validate_definition(engine_schema, registry, "DispatchRequest", dispatch_req)
    proc_disp = run_engine(json.dumps(dispatch_req))
    assert proc_disp.returncode == 0, f"dispatch failed: {proc_disp.stderr}"
    resp_disp = json.loads(proc_disp.stdout)
    validate_definition(engine_schema, registry, "DispatchResponse", resp_disp)
    assert resp_disp["success"] is True and len(resp_disp["assignments"]) == 2
    print(
        f"[PASS] CLI dispatch mode optimal assignment: total={resp_disp['total_response_time_min']:.2f} min"
    )

    print("\nAll CLI tests PASSED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
