# ResQRoute — Experimental Results

> All numbers, tables, and charts in this document come strictly from real C++17 benchmark and cross-validation runs stored in [`benchmarks/results/`](../benchmarks/results/). Zero measurements are fabricated.

---

## 1. Experimental Setup

Recorded directly in [`benchmarks/results/latest_benchmark.json`](../benchmarks/results/latest_benchmark.json):

```text
CPU:            AMD Ryzen 7 7435HS (16 logical CPUs, AMD64)
OS:             Windows 11 (10.0.26300)
Compiler:       MSYS2 g++ 16.2.0 (C++17, __cplusplus = 201703)
Build Flags:    -std=c++17 -O2 -Wall -Wextra
Benchmark Run:  10 measured trials per (algorithm, size) cell;
                1st warm-up trial (trial 0) discarded before stats
Seed:           42 (deterministic graph topology & road speeds)
Sizes (Dijkstra / A* / BFS):   50, 100, 200, 300, 500, 1000, 5000, 10000
Sizes (Floyd-Warshall):        50, 100, 200, 300  (skipped above 300)
```

Reproduce from a clean checkout:

```bash
cd resqroute/benchmarks/scripts
python run_benchmarks.py --seed 42 --trials 10
python plot_results.py --input ../results/latest_benchmark.json
```

---

## 2. Benchmark Results Tables

Source: [`benchmarks/results/latest_summary.csv`](../benchmarks/results/latest_summary.csv).

### 2.1 Execution Time — Mean ± Std Dev and Median (ms)

| Nodes ($V$) | Dijkstra | A\* | BFS (Baseline) | Floyd-Warshall |
|---:|---|---|---|---|
| **50** | 0.0027 ± 0.0027 (med 0.0017) | 0.0021 ± 0.0005 (med 0.0019) | 0.0009 ± 0.0003 (med 0.0008) | 0.0824 ± 0.0054 (med 0.0809) |
| **100** | 0.0036 ± 0.0004 (med 0.0035) | 0.0032 ± 0.0003 (med 0.0031) | 0.0007 ± 0.0001 (med 0.0007) | 0.5860 ± 0.0119 (med 0.5887) |
| **200** | 0.0067 ± 0.0007 (med 0.0064) | 0.0019 ± 0.0001 (med 0.0019) | 0.0007 ± 0.0001 (med 0.0007) | 4.1976 ± 0.1759 (med 4.1281) |
| **300** | 0.0177 ± 0.0164 (med 0.0113) | 0.0165 ± 0.0042 (med 0.0152) | 0.0054 ± 0.0010 (med 0.0051) | 13.8915 ± 0.6381 (med 13.7078) |
| **500** | 0.0211 ± 0.0081 (med 0.0177) | 0.0127 ± 0.0039 (med 0.0114) | 0.0029 ± 0.0006 (med 0.0027) | *Skipped (> 300)* |
| **1,000** | 0.0458 ± 0.0136 (med 0.0387) | 0.0431 ± 0.0109 (med 0.0378) | 0.0049 ± 0.0004 (med 0.0048) | *Skipped (> 300)* |
| **5,000** | 0.6927 ± 0.1269 (med 0.6769) | 0.3303 ± 0.0430 (med 0.3164) | 0.0449 ± 0.0033 (med 0.0437) | *Skipped (> 300)* |
| **10,000** | 1.6909 ± 0.2813 (med 1.7542) | 1.1541 ± 0.4156 (med 1.0945) | 0.4981 ± 0.2049 (med 0.4554) | *Skipped (> 300)* |

### 2.2 Mean Visited Nodes & Algorithm Operations

| Nodes ($V$) | Dijkstra Visited (Ops) | A\* Visited (Ops) | BFS Visited (Ops) | Floyd-Warshall Visited (DP Ops) |
|---:|---|---|---|---|
| **50** | 49 (109) | 41 (101) | 49 (168) | 50 (82,300) |
| **100** | 99 (248) | 56 (162) | 53 (132) | 100 (615,600) |
| **200** | 182 (455) | 28 (90) | 61 (130) | 200 (4,810,000) |
| **300** | 300 (782) | 274 (757) | 300 (1,185) | 300 (15,620,400) |
| **500** | 498 (1,255) | 202 (589) | 247 (618) | *—* |
| **1,000** | 1,000 (2,529) | 674 (1,930) | 441 (1,147) | *—* |
| **5,000** | 4,999 (12,886) | 2,032 (5,951) | 2,401 (6,411) | *—* |
| **10,000** | 10,000 (25,814) | 4,351 (12,562) | 9,431 (34,327) | *—* |

### 2.3 Estimated Peak Memory (Bytes)

| Nodes ($V$) | Dijkstra | A\* | BFS | Floyd-Warshall |
|---:|---:|---:|---:|---:|
| **50** | 1,042 B | 1,106 B | 498 B | 30,000 B (29.3 KB) |
| **100** | 2,100 B | 2,244 B | 972 B | 120,000 B (117.2 KB) |
| **200** | 4,056 B | 3,832 B | 1,908 B | 480,000 B (468.8 KB) |
| **300** | 6,076 B | 6,236 B | 2,948 B | 1,080,000 B (1.03 MB) |
| **500** | 10,052 B | 10,468 B | 4,876 B | *—* |
| **1,000** | 19,112 B | 20,472 B | 9,648 B | *—* |
| **5,000** | 93,304 B | 94,984 B | 48,528 B | *—* |
| **10,000** | 185,712 B | 189,376 B | 98,968 B | *—* |

---

## 3. Generated Charts

Generated programmatically by [`benchmarks/scripts/plot_results.py`](../benchmarks/scripts/plot_results.py):

- [`chart_time_linear.png`](../benchmarks/results/chart_time_linear.png) — Execution Time vs Graph Size (Linear, Mean ± SD)
- [`chart_time_log.png`](../benchmarks/results/chart_time_log.png) — Execution Time vs Graph Size (Log-Log Scaling)
- [`chart_visited_nodes.png`](../benchmarks/results/chart_visited_nodes.png) — Visited Nodes vs Graph Size (Heuristic Pruning)
- [`chart_memory_kb.png`](../benchmarks/results/chart_memory_kb.png) — Peak Estimated Memory vs Graph Size (Log-Log)
- [`chart_operations.png`](../benchmarks/results/chart_operations.png) — Algorithm Operations vs Graph Size (Log-Log)

---

## 4. Key Observations

1. **A\* Heuristic Pruning Delivers Major Savings on Large City Grids:**
   - At $V = 5{,}000$, A\* visited **`2,032`** nodes vs Dijkstra's **`4,999`** (**`59.4%` reduction**) and ran **`2.10×` faster** (`0.3303 ms` vs `0.6927 ms`).
   - At $V = 10{,}000$, A\* visited **`4,351`** nodes vs Dijkstra's **`10,000`** (**`56.5%` reduction**) with **`51.3%` fewer heap operations** (`12,562` vs `25,814`).
2. **Floyd-Warshall $\mathcal{O}(V^3)$ Explosion Justifies the `300`-Node Guard:**
   - At $V = 300$, Floyd-Warshall already takes **`13.89 ms`** and **`15.62 million`** DP iterations — **`8.2×` slower than Dijkstra on a `10,000`-node graph (`1.69 ms`)** while requiring `1.03 MB` vs `18.6 KB` at $V=1{,}000$.
3. **BFS Is Fast Per Run But Fails Weighted Optimality:**
   - BFS avoids priority-queue overhead (`0.0049 ms` at $V=1{,}000$; `0.498 ms` at $V=10{,}000$), yet ignores edge speeds/weights and returns substantially slower emergency travel times (see Section 6).

---

## 5. Honest Anomalies & Caveats

1. **Sub-10-Microsecond Jitter & OS Scheduling Outliers ($V \le 300$):**
   - At $V = 50\text{–}200$, single-pair searches complete in $0.6\text{–}6.7\ \mu\text{s}$. At this scale, Windows OS timer resolution and single scheduling hiccups inflate standard deviation — for instance, Dijkstra at $V=300$ has `mean = 0.01769 ms` and `std = 0.01643 ms` while `median = 0.01125 ms`. Reporting median alongside mean±SD exposes this honestly.
2. **Non-Monotonic Timing Between $V=200$ and $V=300$ (and $V=500$ vs $V=300$ for A\*/BFS):**
   - At $V=200$, `generateBenchmarkGraph(200, 42)` places `dst` at a non-square grid corner (`max(x+y)`) connected by a lucky random shortcut (`~10%` extra chords), so A\* reaches the goal after visiting only **`28`** nodes (`0.00187 ms`), whereas at $V=300$ (no shortcut near the corner), A\* visits **`274`** nodes (`0.01654 ms`).
3. **Why A\* Uses Slightly More Peak Memory Than Dijkstra (`189.4 KB` vs `185.7 KB` at $V=10{,}000$):**
   - Both algorithms allocate identical $17V$ per-node arrays (`170,000 B` at $V=10{,}000$). The difference comes from `max_pq_size * 16 B`: A\* pushes slightly more frontier entries simultaneously along high-speed corridors (`1,211` peak entries vs Dijkstra's `982`) even though A\* settles `56.5%` fewer total nodes.
4. **Why Wall-Clock Time Scales Faster Than Operations From $V=1{,}000$ to $10{,}000$:**
   - Dijkstra's `operation_count` scaled `10.21×` (`2,529 → 25,814`) while wall-clock time scaled `36.96×` (`0.0458 → 1.6909 ms`). Once the graph adjacency list and node vectors grow beyond L1/L2 CPU cache capacity, random-access pointer chasing incurs cache-miss penalties.

---

## 6. Cross-Validation & BFS Baseline Divergence

15 deterministic queries on the saved 100-node CityGraph snapshot ([`city_graph_100_seed42.json`](../benchmarks/datasets/city_graph_100_seed42.json)), stored in [`cross_validation.csv`](../benchmarks/results/cross_validation.csv):

| Source → Dest | Dijkstra (min) | A\* (min) | Floyd-Warshall (min) | Match? | BFS (min) | BFS Penalty |
|---:|---:|---:|---:|:---:|---:|---:|
| **0 → 99** | 14.29947 | 14.29947 | 14.29947 | ✅ | **19.74617** | **+5.44670 min (+38.1%)** |
| **8 → 45** | 6.14254 | 6.14254 | 6.14254 | ✅ | 6.14254 | +0.00000 min |
| **21 → 61** | 5.84363 | 5.84363 | 5.84363 | ✅ | 5.84363 | +0.00000 min |
| **21 → 94** | 10.32987 | 10.32987 | 10.32987 | ✅ | **11.33049** | **+1.00062 min** |
| **31 → 18** | 11.73999 | 11.73999 | 11.73999 | ✅ | **14.11476** | **+2.37477 min** |
| **32 → 97** | 9.30088 | 9.30088 | 9.30088 | ✅ | **13.28513** | **+3.98425 min (+42.8%)** |
| **35 → 2** | 5.09425 | 5.09425 | 5.09425 | ✅ | 5.09425 | +0.00000 min |
| **37 → 97** | 8.89551 | 8.89551 | 8.89551 | ✅ | **9.18644** | **+0.29093 min** |
| **40 → 80** | 3.22852 | 3.22852 | 3.22852 | ✅ | 3.22852 | +0.00000 min |
| **42 → 38** | 9.57616 | 9.57616 | 9.57616 | ✅ | **10.50557** | **+0.92941 min** |
| **45 → 7** | 5.32850 | 5.32850 | 5.32850 | ✅ | 5.32850 | +0.00000 min |
| **54 → 91** | 5.92594 | 5.92594 | 5.92594 | ✅ | **8.14996** | **+2.22402 min (+37.5%)** |
| **60 → 21** | 4.79934 | 4.79934 | 4.79934 | ✅ | **4.97913** | **+0.17979 min** |
| **62 → 50** | 2.91379 | 2.91379 | 2.91379 | ✅ | 2.91379 | +0.00000 min |
| **64 → 62** | 3.58106 | 3.58106 | 3.58106 | ✅ | 3.58106 | +0.00000 min |

- **15 / 15 queries** produced identical optimal travel times across **Dijkstra, A\*, and Floyd-Warshall**.
- **8 / 15 queries** exposed **BFS sub-optimality**, reaching up to **+42.8% slower** (`32 → 97`: `13.285 min` vs `9.301 min`) and **+5.45 min slower** (`0 → 99`: `19.746 min` vs `14.299 min`) — confirming why BFS is presented strictly as an unweighted baseline.

---

*Updated: Phase 5 — 2026-11-29*
