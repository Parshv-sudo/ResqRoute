"""
Benchmark execution endpoint.
Runs reproducible C++ benchmarks and writes JSON + CSV output files.
"""

from __future__ import annotations

import csv
from datetime import datetime, timezone
import os
import pathlib

from fastapi import APIRouter, HTTPException

from app.schemas.models import BenchmarkRunRequest, BenchmarkRunResponse
from app.services.engine_service import (
    DEFAULT_RESULTS_DIR,
    EngineExecutionError,
    EngineTimeoutError,
    EngineUnavailableError,
    run_benchmark,
)

router = APIRouter(prefix="/api/benchmark", tags=["benchmark"])


def _results_dir() -> pathlib.Path:
    override = os.environ.get("RESQROUTE_RESULTS_DIR")
    return pathlib.Path(override) if override else DEFAULT_RESULTS_DIR


def save_benchmark_artifacts(resp: BenchmarkRunResponse, seed: int) -> tuple[pathlib.Path, pathlib.Path]:
    """Persist benchmark results as both JSON and summary CSV."""
    out_dir = _results_dir()
    out_dir.mkdir(parents=True, exist_ok=True)

    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    stem = f"benchmark_{ts}_seed{seed}_{resp.request_id}"

    json_path = out_dir / f"{stem}.json"
    json_path.write_text(resp.model_dump_json(indent=2), encoding="utf-8")

    csv_path = out_dir / f"{stem}.csv"
    fieldnames = [
        "algorithm",
        "node_count",
        "mean_time_ms",
        "std_time_ms",
        "median_time_ms",
        "mean_visited",
        "mean_ops",
        "mean_memory_bytes",
    ]
    with csv_path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for row in resp.summary:
            writer.writerow(row.model_dump())

    return json_path, csv_path


@router.post("/run", response_model=BenchmarkRunResponse)
def run_benchmark_endpoint(req: BenchmarkRunRequest) -> BenchmarkRunResponse:
    """Execute a C++ benchmark suite and save CSV + JSON results."""
    try:
        resp = run_benchmark(req)
    except EngineTimeoutError as exc:
        raise HTTPException(status_code=504, detail=str(exc)) from exc
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except EngineExecutionError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    save_benchmark_artifacts(resp, req.seed)
    return resp
