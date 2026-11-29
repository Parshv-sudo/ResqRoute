#!/usr/bin/env python3
"""
Reproducible benchmark runner for ResQRoute (Phase 5).
Executes the compiled C++17 resqroute_engine binary via subprocess (no shell),
collects scaling benchmarks (with warm-up discarded) + cross-validation runs
on deterministic CityGraph snapshots, and saves JSON + CSV results with full
machine, CPU, OS, compiler, and build-flag metadata.

Usage:
  python run_benchmarks.py --seed 42 --trials 10
"""

from __future__ import annotations

import argparse
import csv
from datetime import datetime, timezone
import json
import os
import pathlib
import platform
import random
import subprocess
import sys

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.schemas.models import BenchmarkRunRequest  # noqa: E402
from app.services.engine_service import compute_route, run_benchmark  # noqa: E402
from app.services.graph_service import generate_city_graph  # noqa: E402

DATASETS_DIR = REPO_ROOT / "benchmarks" / "datasets"
RESULTS_DIR = REPO_ROOT / "benchmarks" / "results"

DEFAULT_SIZES = [50, 100, 200, 300, 500, 1000, 5000, 10000]
ALL_ALGORITHMS = ["dijkstra", "astar", "bfs", "floyd_warshall"]


def detect_cpu_brand() -> str:
    """Query human-readable CPU name when running on Windows/Linux."""
    try:
        if platform.system() == "Windows":
            proc = subprocess.run(
                [
                    "powershell",
                    "-NoProfile",
                    "-Command",
                    "(Get-CimInstance Win32_Processor).Name",
                ],
                text=True,
                capture_output=True,
                timeout=5,
                check=False,
            )
            name = proc.stdout.strip()
            if name:
                return name
    except Exception:
        pass
    return platform.processor() or "unknown"


def save_dataset_snapshots(seed: int) -> dict[int, pathlib.Path]:
    """Generate and persist deterministic CityGraph JSON datasets for inspection & cross-validation."""
    DATASETS_DIR.mkdir(parents=True, exist_ok=True)
    saved: dict[int, pathlib.Path] = {}
    for n in (100, 300):
        g = generate_city_graph(node_count=n, seed=seed, density=0.15)
        out = DATASETS_DIR / f"city_graph_{n}_seed{seed}.json"
        out.write_text(g.model_dump_json(indent=2), encoding="utf-8")
        saved[n] = out
    return saved


def run_cross_validation(seed: int, query_count: int = 15) -> list[dict]:
    """
    Run Dijkstra, A*, Floyd-Warshall, and BFS on identical random (src, dst) pairs
    on a generated 100-node CityGraph (seed) and record exact costs and optimality gaps.
    """
    g = generate_city_graph(node_count=100, seed=seed, density=0.15)
    rng = random.Random(seed + 1000)

    rows: list[dict] = []
    pairs: set[tuple[int, int]] = {(0, 99)}
    while len(pairs) < query_count:
        s = rng.randrange(g.node_count)
        d = rng.randrange(g.node_count)
        if s != d:
            pairs.add((s, d))

    for src, dst in sorted(pairs):
        res_d = compute_route(g, "dijkstra", src, dst)
        res_a = compute_route(g, "astar", src, dst)
        res_f = compute_route(g, "floyd_warshall", src, dst)
        res_b = compute_route(g, "bfs", src, dst)

        assert res_d.success and res_a.success and res_f.success and res_b.success
        assert abs((res_d.total_cost or 0.0) - (res_a.total_cost or 0.0)) < 1e-4
        assert abs((res_d.total_cost or 0.0) - (res_f.total_cost or 0.0)) < 1e-4

        opt = res_d.total_cost or 0.0
        bfs_cost = res_b.total_cost or 0.0
        rows.append(
            {
                "source": src,
                "destination": dst,
                "dijkstra_cost_min": round(opt, 5),
                "astar_cost_min": round(res_a.total_cost or 0.0, 5),
                "floyd_warshall_cost_min": round(res_f.total_cost or 0.0, 5),
                "bfs_cost_min": round(bfs_cost, 5),
                "bfs_penalty_min": round(bfs_cost - opt, 5),
                "dijkstra_visited": res_d.visited_nodes,
                "astar_visited": res_a.visited_nodes,
                "bfs_visited": res_b.visited_nodes,
                "costs_match": True,
            }
        )
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description="Run ResQRoute reproducible C++ benchmarks.")
    parser.add_argument("--seed", type=int, default=42, help="Fixed RNG seed (default: 42)")
    parser.add_argument("--trials", type=int, default=10, help="Measured trials per cell (default: 10)")
    parser.add_argument(
        "--sizes",
        type=int,
        nargs="+",
        default=DEFAULT_SIZES,
        help="Graph node counts to benchmark",
    )
    args = parser.parse_args()

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    print(f"Saving reproducible CityGraph datasets (seed={args.seed})...")
    dataset_paths = save_dataset_snapshots(args.seed)
    for n, p in dataset_paths.items():
        print(f"  -> {p.relative_to(REPO_ROOT)}")

    print(
        f"\nRunning C++ engine benchmark: sizes={args.sizes}, trials={args.trials} (+1 discarded warm-up), seed={args.seed}"
    )
    req = BenchmarkRunRequest(
        algorithms=["dijkstra", "astar", "bfs", "floyd_warshall"],
        graph_sizes=args.sizes,
        trials=args.trials,
        seed=args.seed,
    )
    resp = run_benchmark(req, timeout_s=300.0)

    # Enrich machine_info with explicit CPU model and compiler flags
    resp.machine_info["cpu_model"] = detect_cpu_brand()
    resp.machine_info["compiler_flags"] = "-std=c++17 -O2 -Wall -Wextra"
    resp.machine_info["seed"] = args.seed
    resp.machine_info["trials_measured"] = args.trials
    resp.machine_info["warmup_discarded"] = True
    resp.machine_info["recorded_at_utc"] = datetime.now(timezone.utc).isoformat()

    json_payload = resp.model_dump_json(indent=2)
    ts_json = RESULTS_DIR / f"benchmark_{ts}_seed{args.seed}.json"
    latest_json = RESULTS_DIR / "latest_benchmark.json"
    ts_json.write_text(json_payload, encoding="utf-8")
    latest_json.write_text(json_payload, encoding="utf-8")

    # Save summary CSV
    summary_fields = [
        "algorithm",
        "node_count",
        "mean_time_ms",
        "std_time_ms",
        "median_time_ms",
        "mean_visited",
        "mean_ops",
        "mean_memory_bytes",
    ]
    for csv_path in (
        RESULTS_DIR / f"benchmark_{ts}_seed{args.seed}.csv",
        RESULTS_DIR / "latest_summary.csv",
    ):
        with csv_path.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=summary_fields)
            writer.writeheader()
            for row in resp.summary:
                writer.writerow(row.model_dump())

    # Save raw trials CSV
    trial_fields = [
        "algorithm",
        "node_count",
        "trial",
        "execution_time_ms",
        "visited_nodes",
        "expanded_nodes",
        "operation_count",
        "memory_bytes",
    ]
    trials_csv = RESULTS_DIR / "latest_trials.csv"
    with trials_csv.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=trial_fields)
        writer.writeheader()
        for t in resp.trials:
            writer.writerow(t.model_dump())

    print(f"  -> {ts_json.relative_to(REPO_ROOT)}")
    print(f"  -> {latest_json.relative_to(REPO_ROOT)}")
    print(f"  -> {(RESULTS_DIR / 'latest_summary.csv').relative_to(REPO_ROOT)}")
    print(f"  -> {trials_csv.relative_to(REPO_ROOT)}")

    print("\nRunning 15-query cross-validation on 100-node CityGraph (seed=42)...")
    cv_rows = run_cross_validation(args.seed, query_count=15)
    cv_json = RESULTS_DIR / "cross_validation.json"
    cv_csv = RESULTS_DIR / "cross_validation.csv"
    cv_json.write_text(json.dumps(cv_rows, indent=2), encoding="utf-8")
    with cv_csv.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(cv_rows[0].keys()))
        writer.writeheader()
        writer.writerows(cv_rows)
    print(f"  -> {cv_json.relative_to(REPO_ROOT)} ({len(cv_rows)} pairs verified)")

    print("\nBenchmark run complete.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
