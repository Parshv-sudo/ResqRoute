"""
Subprocess integration with the compiled C++17 resqroute_engine binary.
Security & isolation guarantees:
  - Uses subprocess.run with an explicit argument array (never shell=True).
  - Never interpolates user input into command arguments.
  - Communicates strictly via JSON over stdin/stdout with enforced timeouts.
  - Python NEVER reimplements graph algorithms; all pathfinding runs in C++.
"""

from __future__ import annotations

import json
import os
import pathlib
import platform
import subprocess
import uuid
from typing import Any

from app.schemas.models import (
    AlgorithmType,
    BenchmarkRunRequest,
    BenchmarkRunResponse,
    CityGraph,
    DispatchAssignRequest,
    DispatchAssignResponse,
    RouteComputeResponse,
)

REPO_ROOT = pathlib.Path(__file__).resolve().parents[3]
DEFAULT_ENGINE_CANDIDATES = [
    REPO_ROOT / "algorithm-engine" / "build" / "resqroute_engine.exe",
    REPO_ROOT / "algorithm-engine" / "build" / "Release" / "resqroute_engine.exe",
    REPO_ROOT / "algorithm-engine" / "build" / "resqroute_engine",
]
DEFAULT_RESULTS_DIR = REPO_ROOT / "benchmarks" / "results"
DEFAULT_FLOYD_WARSHALL_LIMIT = 300


class EngineUnavailableError(RuntimeError):
    """Raised when the compiled C++ algorithm engine binary is not found."""


class EngineTimeoutError(TimeoutError):
    """Raised when the C++ engine exceeds its configured execution timeout."""


class EngineExecutionError(RuntimeError):
    """Raised when the C++ engine returns invalid JSON or crashes unexpectedly."""


def resolve_engine_path() -> pathlib.Path | None:
    """Locate the compiled C++ binary from env override or standard build paths."""
    override = os.environ.get("RESQROUTE_ENGINE_PATH")
    if override:
        p = pathlib.Path(override)
        return p if p.is_file() else None

    for candidate in DEFAULT_ENGINE_CANDIDATES:
        if candidate.is_file():
            return candidate
    return None


def is_engine_available() -> bool:
    return resolve_engine_path() is not None


def _get_timeout(env_var: str, default_sec: float) -> float:
    raw = os.environ.get(env_var)
    if not raw:
        return default_sec
    try:
        val = float(raw)
        return val if val > 0.0 else default_sec
    except ValueError:
        return default_sec


def _invoke_engine(payload: dict[str, Any], timeout_s: float) -> dict[str, Any]:
    binary = resolve_engine_path()
    if binary is None:
        raise EngineUnavailableError(
            "Compiled C++ engine binary (resqroute_engine) not found. "
            "Build algorithm-engine first."
        )

    stdin_str = json.dumps(payload)

    try:
        proc = subprocess.run(
            [str(binary)],
            input=stdin_str,
            text=True,
            capture_output=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise EngineTimeoutError(
            f"Algorithm engine timed out after {timeout_s:.1f}s."
        ) from exc
    except OSError as exc:
        raise EngineUnavailableError(
            f"Failed to execute algorithm engine binary: {exc}"
        ) from exc

    stdout = proc.stdout.strip()
    if not stdout:
        stderr_hint = proc.stderr.strip() or "no stderr output"
        raise EngineExecutionError(
            f"Algorithm engine produced empty stdout (exit={proc.returncode}): {stderr_hint}"
        )

    try:
        data = json.loads(stdout)
    except json.JSONDecodeError as exc:
        raise EngineExecutionError(
            f"Algorithm engine returned invalid JSON: {exc}"
        ) from exc

    if not isinstance(data, dict):
        raise EngineExecutionError("Algorithm engine output was not a JSON object.")

    return data


def compute_route(
    graph: CityGraph,
    algorithm: AlgorithmType,
    source: int,
    destination: int,
    floyd_warshall_node_limit: int = DEFAULT_FLOYD_WARSHALL_LIMIT,
    dstar_replan_deltas: list[dict[str, Any]] | None = None,
    timeout_s: float | None = None,
) -> RouteComputeResponse:
    """Delegate single-route pathfinding to the compiled C++ engine."""
    req_id = f"route-{uuid.uuid4().hex[:12]}"
    v_max_kmh = float(graph.meta.get("v_max_kmh") or max(e.speed_kmh for e in graph.edges))
    world_size_km = float(graph.meta.get("world_size_km") or 10.0)

    engine_req: dict[str, Any] = {
        "request_id": req_id,
        "algorithm": algorithm,
        "graph": graph.model_dump(mode="json"),
        "source": source,
        "destination": destination,
        "floyd_warshall_node_limit": floyd_warshall_node_limit,
        "v_max_kmh": v_max_kmh,
        "world_size_km": world_size_km,
    }
    if algorithm == "dstar_lite" and dstar_replan_deltas:
        engine_req["dstar_replan_deltas"] = dstar_replan_deltas

    effective_timeout = timeout_s if timeout_s is not None else _get_timeout(
        "RESQROUTE_ROUTE_TIMEOUT", 30.0
    )
    raw = _invoke_engine(engine_req, effective_timeout)

    # If the C++ engine caught an exception and returned unknown algorithm, surface as 502
    if raw.get("algorithm") not in ("dijkstra", "astar", "bfs", "floyd_warshall", "dstar_lite"):
        raise EngineExecutionError(raw.get("error") or "Engine returned unknown algorithm error.")

    return RouteComputeResponse(
        algorithm=raw["algorithm"],
        success=bool(raw["success"]),
        is_baseline=(raw["algorithm"] == "bfs"),
        path=raw.get("path"),
        total_cost=raw.get("total_cost"),
        path_distance_km=raw.get("path_distance_km"),
        execution_time_ms=float(raw["execution_time_ms"]),
        visited_nodes=int(raw["visited_nodes"]),
        expanded_nodes=int(raw["expanded_nodes"]),
        operation_count=int(raw["operation_count"]),
        memory_bytes=raw.get("memory_bytes"),
        error=raw.get("error"),
    )


def run_benchmark(
    req: BenchmarkRunRequest,
    floyd_warshall_node_limit: int = DEFAULT_FLOYD_WARSHALL_LIMIT,
    timeout_s: float | None = None,
) -> BenchmarkRunResponse:
    """Delegate benchmarking to the compiled C++ engine and record machine info."""
    req_id = f"bench-{uuid.uuid4().hex[:12]}"
    engine_req = {
        "request_id": req_id,
        "mode": "benchmark",
        "algorithms": list(req.algorithms),
        "graph_sizes": list(req.graph_sizes),
        "trials": req.trials,
        "seed": req.seed,
        "floyd_warshall_node_limit": floyd_warshall_node_limit,
    }

    effective_timeout = timeout_s if timeout_s is not None else _get_timeout(
        "RESQROUTE_BENCHMARK_TIMEOUT", 120.0
    )
    raw = _invoke_engine(engine_req, effective_timeout)

    if "summary" not in raw or "trials" not in raw:
        raise EngineExecutionError(
            raw.get("error") or "Engine benchmark response missing 'summary' or 'trials'."
        )

    engine_machine = raw.get("machine_info") or {}
    machine_info: dict[str, Any] = {
        "os": f"{platform.system()} {platform.release()}",
        "architecture": platform.machine(),
        "processor": platform.processor() or "unknown",
        "cpu_count": os.cpu_count(),
        "python_version": platform.python_version(),
        "compiler": engine_machine.get("compiler", "unknown"),
        "cxx_standard": engine_machine.get("cxx_standard"),
        "optimization": engine_machine.get("optimization", "unknown"),
    }

    return BenchmarkRunResponse(
        request_id=raw.get("request_id", req_id),
        trials=raw["trials"],
        summary=raw["summary"],
        machine_info=machine_info,
    )


def assign_ambulances(
    graph: CityGraph,
    req: DispatchAssignRequest,
    timeout_s: float | None = None,
) -> DispatchAssignResponse:
    """Delegate multi-ambulance fleet assignment to the compiled C++ engine."""
    req_id = f"dispatch-{uuid.uuid4().hex[:12]}"
    v_max_kmh = float(graph.meta.get("v_max_kmh") or max(e.speed_kmh for e in graph.edges))
    world_size_km = float(graph.meta.get("world_size_km") or 10.0)

    engine_req = {
        "request_id": req_id,
        "mode": "dispatch",
        "algorithm": req.algorithm,
        "strategy": req.strategy,
        "graph": graph.model_dump(mode="json"),
        "ambulance_nodes": req.ambulance_nodes,
        "incident_nodes": req.incident_nodes,
        "v_max_kmh": v_max_kmh,
        "world_size_km": world_size_km,
    }

    effective_timeout = timeout_s if timeout_s is not None else _get_timeout(
        "RESQROUTE_ROUTE_TIMEOUT", 30.0
    )
    raw = _invoke_engine(engine_req, effective_timeout)

    if "assignments" not in raw or "unassigned_incidents" not in raw:
        raise EngineExecutionError(
            raw.get("error") or "Engine dispatch response missing required assignment fields."
        )

    return DispatchAssignResponse(
        success=bool(raw["success"]),
        algorithm=raw["algorithm"],
        strategy=raw["strategy"],
        assignments=raw["assignments"],
        unassigned_incidents=raw["unassigned_incidents"],
        total_response_time_min=raw.get("total_response_time_min"),
        max_response_time_min=raw.get("max_response_time_min"),
        execution_time_ms=float(raw["execution_time_ms"]),
        error=raw.get("error"),
    )
