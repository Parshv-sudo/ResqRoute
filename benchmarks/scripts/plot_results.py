#!/usr/bin/env python3
"""
Generate publication-quality PNG charts directly from real ResQRoute benchmark JSON output.

Usage:
  python plot_results.py --input ../results/latest_benchmark.json
"""

from __future__ import annotations

import argparse
import json
import pathlib
from collections import defaultdict

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_INPUT = REPO_ROOT / "benchmarks" / "results" / "latest_benchmark.json"
DEFAULT_OUT_DIR = REPO_ROOT / "benchmarks" / "results"

ALGO_STYLE = {
    "dijkstra": {"label": "Dijkstra (min-heap)", "color": "#06b6d4", "marker": "o"},
    "astar": {"label": "A* (travel-time heuristic)", "color": "#10b981", "marker": "s"},
    "bfs": {"label": "BFS (unweighted baseline)", "color": "#f59e0b", "marker": "^"},
    "floyd_warshall": {"label": "Floyd-Warshall (≤300 nodes)", "color": "#f43f5e", "marker": "D"},
}


def configure_dark_theme() -> None:
    plt.rcParams.update(
        {
            "figure.facecolor": "#0b111c",
            "axes.facecolor": "#0f172a",
            "axes.edgecolor": "#334155",
            "axes.labelcolor": "#e2e8f0",
            "text.color": "#e2e8f0",
            "xtick.color": "#94a3b8",
            "ytick.color": "#94a3b8",
            "grid.color": "#1e293b",
            "legend.facecolor": "#0b111c",
            "legend.edgecolor": "#334155",
            "savefig.facecolor": "#0b111c",
            "savefig.dpi": 150,
        }
    )


def plot_metric(
    series: dict[str, list[dict]],
    metric_key: str,
    title: str,
    ylabel: str,
    out_path: pathlib.Path,
    *,
    logy: bool = False,
    logx: bool = False,
    scale_div: float = 1.0,
    error_key: str | None = None,
) -> None:
    fig, ax = plt.subplots(figsize=(8.5, 5.0))
    for alg, rows in series.items():
        style = ALGO_STYLE.get(alg, {"label": alg, "color": "#cbd5e1", "marker": "o"})
        xs = [r["node_count"] for r in rows]
        ys = [max(r[metric_key] / scale_div, 1e-5 if logy else 0.0) for r in rows if r[metric_key] is not None]
        xs = [r["node_count"] for r in rows if r[metric_key] is not None]
        if not xs:
            continue

        if error_key and not logy:
            yerr = [r[error_key] / scale_div for r in rows if r[metric_key] is not None]
            ax.errorbar(
                xs,
                ys,
                yerr=yerr,
                label=style["label"],
                color=style["color"],
                marker=style["marker"],
                linewidth=2.0,
                markersize=5.5,
                capsize=3,
            )
        else:
            ax.plot(
                xs,
                ys,
                label=style["label"],
                color=style["color"],
                marker=style["marker"],
                linewidth=2.0,
                markersize=5.5,
            )

    if logx:
        ax.set_xscale("log")
    if logy:
        ax.set_yscale("log")

    ax.set_title(title, fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("Graph Size (Nodes, V)", fontsize=10)
    ax.set_ylabel(ylabel, fontsize=10)
    ax.grid(True, which="both", linestyle="--", alpha=0.55)
    ax.legend(framealpha=0.92, fontsize=9)
    fig.tight_layout()
    fig.savefig(out_path)
    plt.close(fig)


def main() -> int:
    parser = argparse.ArgumentParser(description="Plot ResQRoute benchmark charts from JSON.")
    parser.add_argument(
        "--input",
        type=pathlib.Path,
        default=DEFAULT_INPUT,
        help="Path to benchmark JSON output file",
    )
    parser.add_argument(
        "--out-dir",
        type=pathlib.Path,
        default=DEFAULT_OUT_DIR,
        help="Directory to save generated PNG charts",
    )
    args = parser.parse_args()

    data = json.loads(args.input.read_text(encoding="utf-8"))
    summary = data["summary"]
    out_dir: pathlib.Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    series: dict[str, list[dict]] = defaultdict(list)
    for row in summary:
        series[row["algorithm"]].append(row)
    for alg in series:
        series[alg].sort(key=lambda r: r["node_count"])

    configure_dark_theme()

    # 1. Execution Time vs Size (Linear with std error bars)
    plot_metric(
        series,
        "mean_time_ms",
        "Execution Time vs Graph Size (Linear Scale, Mean ± SD)",
        "Mean Execution Time (ms)",
        out_dir / "chart_time_linear.png",
        error_key="std_time_ms",
    )

    # 2. Execution Time vs Size (Log-Log) — separates O(V^3) vs O((V+E)logV) vs O(V+E)
    plot_metric(
        series,
        "mean_time_ms",
        "Execution Time vs Graph Size (Log-Log Scaling)",
        "Mean Execution Time (ms, log scale)",
        out_dir / "chart_time_log.png",
        logx=True,
        logy=True,
    )

    # 3. Nodes Explored vs Graph Size (Dijkstra vs A* vs BFS)
    single_pair_series = {k: v for k, v in series.items() if k != "floyd_warshall"}
    plot_metric(
        single_pair_series,
        "mean_visited",
        "Nodes Visited vs Graph Size (Heuristic Pruning Effect)",
        "Mean Visited Nodes",
        out_dir / "chart_visited_nodes.png",
        logx=True,
    )

    # 4. Peak Estimated Memory vs Graph Size
    plot_metric(
        series,
        "mean_memory_bytes",
        "Estimated Peak Memory vs Graph Size (Log-Log)",
        "Estimated Memory (KB, log scale)",
        out_dir / "chart_memory_kb.png",
        logx=True,
        logy=True,
        scale_div=1024.0,
    )

    # 5. Algorithm Operations vs Graph Size
    plot_metric(
        series,
        "mean_ops",
        "Algorithm Operation Count vs Graph Size (Log-Log)",
        "Operations (heap ops / edge checks / DP updates)",
        out_dir / "chart_operations.png",
        logx=True,
        logy=True,
    )

    print(f"Generated 5 charts in {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
