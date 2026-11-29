# ResQRoute — Architecture

> **Status:** Complete (Phases 0–6 verified).

## 1. Project Goal

ResQRoute is a **DAA course project** that benchmarks and visualises four shortest-path algorithms (Dijkstra, A\*, BFS, Floyd-Warshall) on a synthetically generated city road network, with real-time traffic simulation (congestion and road closures). It is **not** a production emergency-management system.

---

## 2. System Architecture Diagram

```mermaid
flowchart TB
    subgraph UI["Frontend (React + TypeScript + Vite + Tailwind CSS)"]
        OV["OverviewPage"]
        CN["CityNetworkPage (SVG Pan/Zoom)"]
        AC["AlgorithmComparisonPage (Recharts)"]
        BA["BenchmarkAnalyticsPage (Recharts)"]
        CTX["ResQContext (Auto-Recompute State)"]
        API["src/services/api.ts (Swappable HTTP Client)"]
        OV & CN & AC & BA --> CTX --> API
    end

    subgraph BE["Backend (Python 3.12 + FastAPI + Pydantic v2)"]
        MAIN["app/main.py (CORS + /api/health)"]
        RG["routes/graph.py (/api/graph/*)"]
        RT["routes/traffic.py (/api/traffic/*)"]
        RR["routes/route.py (/api/route/compute)"]
        RB["routes/benchmark.py (/api/benchmark/run)"]
        GS["services/graph_service.py (Seeded Planar-ish Generator)"]
        TS["simulation/traffic_state.py (Thread-Safe In-Memory Graph)"]
        ES["services/engine_service.py (Subprocess + Timeout)"]
        MAIN --> RG & RT & RR & RB
        RG --> GS --> TS
        RT --> TS
        RR --> TS
        RR & RB --> ES
    end

    subgraph CPP["C++17 Algorithm Engine (resqroute_engine.exe)"]
        ENTRY["src/main.cpp (stdin/stdout JSON Dispatcher)"]
        GR["src/Graph.cpp (Adjacency List + Effective Weights)"]
        DIJ["src/Dijkstra.cpp (Binary Min-Heap)"]
        AST["src/AStar.cpp (Admissible Travel-Time Heuristic)"]
        BFS["src/BFS.cpp (Unweighted Baseline)"]
        FW["src/FloydWarshall.cpp (All-Pairs DP, Limit <= 300)"]
        ENTRY --> GR
        ENTRY --> DIJ & AST & BFS & FW
        DIJ & AST & BFS & FW --> GR
    end

    subgraph DATA["Contracts & Artifacts"]
        CON["contracts/*.schema.json (Draft-07 Single Source of Truth)"]
        RES["benchmarks/results/ (CSV + JSON + PNG Charts)"]
    end

    API -- "HTTP REST / JSON" --> MAIN
    ES -- "stdin/stdout JSON (no shell)" --> ENTRY
    RB -- "Persists CSV & JSON" --> RES
    CON -. "Validated across C++, Python, TS" .- BE
```

---

## 3. Data Flow

### 3.1 Route Request

```
User clicks "Compute Route" (or triggers auto-recompute)
  → POST /api/route/compute  {algorithm, source, destination}
  → engine_service.py builds EngineRequest JSON (contracts/engine_io.schema.json),
    passing v_max_kmh = max(speed_kmh) and world_size_km from graph metadata
  → subprocess pipes JSON to compiled resqroute_engine stdin (no shell)
  → binary writes EngineResponse JSON to stdout (diagnostics to stderr)
  → engine_service.py parses response, sets is_baseline=true if algorithm=="bfs"
  → RouteComputeResponse returned to frontend (contracts/api.schema.json)
  → SVG path highlighted, metrics panel updated
```

### 3.2 Traffic Update → Auto Recompute

```
User adjusts congestion slider or clicks "Block Road" / "Restore"
  → POST /api/traffic/update  or  POST /api/traffic/block
  → traffic_state.py mutates the in-memory graph edge under RLock
  → Frontend refreshes GET /api/graph/current and re-posts POST /api/route/compute
  → Rerouted path shown (or unreachable error banner if all paths blocked)
```

### 3.3 Benchmark Run

```
User clicks "Run Real Benchmark" (or runs benchmarks/scripts/run_benchmarks.py)
  → POST /api/benchmark/run  {algorithms, graph_sizes, trials, seed}
  → engine_service.py spawns resqroute_engine in benchmark mode
  → Binary generates deterministic graphs per size, discards trial 0 (warm-up),
    runs measured trials 1..N, skips Floyd-Warshall above 300 nodes
  → Backend enriches machine_info (OS, CPU, g++ version, flags) and saves CSV + JSON
    to benchmarks/results/
  → Frontend renders Recharts line charts from real summary rows
```

---

## 4. Module Responsibilities

| Module | Language | Responsibility |
|---|---|---|
| `algorithm-engine/src/main.cpp` | C++17 | Entry point: parse stdin JSON, validate `v_max_kmh`, dispatch route/benchmark, write stdout JSON |
| `algorithm-engine/src/Graph.cpp` | C++17 | Adjacency-list graph, finite/non-negative checks, blocked-edge `INF_WEIGHT`, `generateBenchmarkGraph` |
| `algorithm-engine/src/Dijkstra.cpp` | C++17 | Binary min-heap Dijkstra with lazy deletion and memory/heap-op counters |
| `algorithm-engine/src/AStar.cpp` | C++17 | A\* with admissible & consistent Euclidean travel-time heuristic |
| `algorithm-engine/src/BFS.cpp` | C++17 | Unweighted minimum-hop BFS baseline (reports hop path's actual travel time) |
| `algorithm-engine/src/FloydWarshall.cpp` | C++17 | All-pairs DP, `next[i][j]` path reconstruction, configurable `node_limit=300` guard |
| `algorithm-engine/src/DStarLite.cpp` | C++17 | Incremental Koenig–Likhachev D\* Lite replanning (`g`, `rhs`, `k_m`, predecessor propagation) |
| `algorithm-engine/src/Dispatch.cpp` | C++17 | Multi-ambulance shortest-path matrix + Bitmask DP (`O(I·2^A)`) / greedy assignment |
| `backend/app/services/engine_service.py` | Python | Subprocess management (`subprocess.run` with arg array), timeout (`504`) & error (`502`/`503`) mapping |
| `backend/app/services/graph_service.py` | Python | Seeded planar-ish city grid generator (`distance_km >= euclid_km`, varied speed tiers) |
| `backend/app/simulation/traffic_state.py` | Python | Thread-safe in-memory graph, `edge_id` lookup, and `dstar_replan_deltas` tracker |
| `backend/app/routes/` | Python | FastAPI routers (`graph.py`, `traffic.py`, `route.py`, `benchmark.py`, `dispatch.py`) |
| `backend/app/schemas/models.py` | Python | Strict Pydantic v2 models (`extra="forbid"`) mirroring `contracts/` |
| `frontend/src/services/api.ts` | TypeScript | Real HTTP REST calls; `mock_api.ts` isolated from production bundle |
| `frontend/src/components/CityGraphSVG.tsx` | TypeScript | Interactive pan/zoom SVG city map with directional lane offsets & route highlights |
| `contracts/` | JSON Schema | Single source of truth for all data shapes (`CHANGELOG.md` tracks updates) |

---

## 5. Key Design Decisions

| Decision | Rationale |
|---|---|
| C++ stateless engine (no in-process state) | Simplifies correctness: each call is a pure function. Easy to unit-test with static JSON fixtures. |
| JSON over stdin/stdout, no shell | No shell injection risk. `subprocess.run` with fixed argument arrays and timeouts. |
| In-memory graph state in Python | No DB needed; reproducible via fixed `seed`. |
| `travel_time_min` as edge weight | Gives emergency routing a physically meaningful cost (fastest route, not just shortest distance or fewest hops). |
| A\* heuristic: `h(n) = euclidean_dist(n,goal) / v_max * 60` | Admissible (never overestimates travel time because `distance_km >= euclidean_dist` and `speed <= v_max`) and consistent (triangle inequality). |
| Floyd-Warshall node limit 300 | $\mathcal{O}(V^3)$ scales rapidly ($13.89\text{ ms}$ at $V=300$); limit prevents runaway latencies. |
| BFS labelled "baseline" | BFS minimises hop count, not weighted travel time. API (`is_baseline: true`) and UI surface explicit disclaimers. |
| Fixed seed everywhere | Ensures exact reproducibility across machines, tests, and demo runs. |

---

## 6. Algorithm Complexity Summary

> Full derivations and empirical scaling verification in [`docs/complexity-analysis.md`](complexity-analysis.md).

| Algorithm | Time (worst) | Space | Edge weight | Notes |
|---|---|---|---|---|
| Dijkstra | $\mathcal{O}((V+E)\log V)$ | $\mathcal{O}(V+E)$ | ✅ weighted | Binary min-heap with lazy deletion |
| A\* | $\mathcal{O}((V+E)\log V)$ | $\mathcal{O}(V+E)$ | ✅ weighted | Admissible & consistent travel-time heuristic; visits 56% fewer nodes at $V=10{,}000$ |
| BFS | $\mathcal{O}(V+E)$ | $\mathcal{O}(V)$ (+ graph) | ❌ unweighted baseline | Minimum hops only (`is_baseline: true`) |
| Floyd-Warshall | $\Theta(V^3)$ | $\mathcal{O}(V^2)$ | ✅ weighted | All-pairs DP; `node_limit=300` enforced |
| D\* Lite | $\mathcal{O}((V+E)\log V)$ initial | $\mathcal{O}(V+E)$ | ✅ weighted | Incremental replanning (`g`, `rhs`, `k_m`) |
| Multi-Ambulance Dispatch | $\mathcal{O}(A\cdot I\cdot (V+E)\log V + I\cdot 2^A \cdot A)$ | $\mathcal{O}(I \cdot 2^A + V + E)$ | ✅ weighted | Exact Bitmask DP fleet assignment (`A <= 10`) |

---

## 7. Security and Safety Notes

- The C++ engine binary is invoked with a fixed argument array (`[str(binary)]`); no shell is ever spawned and no user input enters command arguments.
- Configurable timeouts (`RESQROUTE_ROUTE_TIMEOUT=30s`, `RESQROUTE_BENCHMARK_TIMEOUT=120s`) guard against runaway subprocesses (`504 Gateway Timeout`).
- Floyd-Warshall enforces `node_limit <= 300` in the C++ engine and returns a structured JSON error above it.
- All HTTP inputs are validated strictly with Pydantic v2 (`extra="forbid"`, `allow_inf_nan=False`).

---

## 8. What This Project Deliberately Excludes

- Authentication / authorisation
- Persistent database (all state is in-memory, regenerated from seed)
- Real GPS / live third-party traffic APIs

---

*Updated: Phase 6 — 2026-11-29*
