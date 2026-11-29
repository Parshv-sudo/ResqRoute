# ResQRoute

> **Dynamic Emergency Vehicle Routing and Algorithm Benchmarking System**
> DAA Course Project — Phase 0 (Foundation)

A polished, experimentally credible system that benchmarks four shortest-path algorithms (Dijkstra, A\*, BFS, Floyd-Warshall) on a synthetically generated city road network, with real-time traffic simulation and an interactive dashboard. Every line of code is student-explainable and viva-ready.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Quick Start (All Components)](#quick-start)
3. [Algorithm Engine (C++)](#algorithm-engine)
4. [Backend (Python / FastAPI)](#backend)
5. [Frontend (React / Vite)](#frontend)
6. [Running Benchmarks](#running-benchmarks)
7. [Project Structure](#project-structure)
8. [API Reference](#api-reference)
9. [Phase Completion Status](#phase-completion-status)

---

## Prerequisites

| Tool | Version | Purpose |
|---|---|---|
| g++ | ≥ 11 (C++17) | Compile the algorithm engine |
| CMake | ≥ 3.16 | Build system for C++ |
| Python | ≥ 3.11 | Backend |
| Node.js | ≥ 18 | Frontend build |
| npm | ≥ 9 | Frontend package management |

> **Windows users:** Use MSYS2/MinGW-w64 or WSL2 for g++ and CMake.
> **macOS users:** `brew install cmake` and Xcode CLT for g++.

---

## Quick Start

```bash
# 1. Clone / navigate to project
cd resqroute

# 2. Build the C++ engine
cd algorithm-engine
# Option A (CMake):
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
# Option B (Windows PowerShell with g++ when CMake is not installed):
# .\build.ps1
cd ..

# 3. Start the backend
cd backend
python -m venv .venv
# Windows:  .venv\Scripts\activate
# Linux/Mac: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
# (keep this terminal open)

# 4. Start the frontend (new terminal)
cd frontend
npm install
npm run dev
# Open http://localhost:5173
```

---

## Algorithm Engine

The C++ engine is a **stateless** command-line binary. The backend communicates with it over `stdin`/`stdout` using the JSON protocol defined in `contracts/engine_io.schema.json`.

```bash
cd algorithm-engine

# Configure and build (Release mode)
# With CMake:
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release

# Or on Windows with g++ directly (when CMake is not installed):
powershell -ExecutionPolicy Bypass -File .\build.ps1

# The binary is at:
#   Windows: build\resqroute_engine.exe (or build\Release\resqroute_engine.exe with MSVC)
#   Linux/Mac: build/resqroute_engine

# Run C++ unit + cross-validation tests:
#   CMake: cd build && ctest --output-on-failure
#   Direct: .\build\test_algorithms.exe

# Run CLI JSON contract tests (stdin/stdout validation against contracts/engine_io.schema.json):
python tests/test_cli.py
```

> **Build flags:** `-O2 -std=c++17 -Wall -Wextra`
> Diagnostics (progress, warnings) go to `stderr`; only the JSON response goes to `stdout`.

---

## Backend

```bash
cd backend

# Activate virtualenv (see Quick Start above)
pip install -r requirements.txt

# Development server with auto-reload
uvicorn app.main:app --reload --port 8000

# Check health
curl http://localhost:8000/api/health

# Run backend tests (Phase 2)
pytest tests/ -v
```

The backend holds the city graph **in memory**. If the server restarts, re-generate the graph via `POST /api/graph/generate`.

---

## Frontend

```bash
cd frontend
npm install

# Development (connects to backend at localhost:8000)
npm run dev

# Production build
npm run build
npm run preview
```

During Phase 3 development, API calls go through `src/services/mock_api.ts`.
In the final build, `src/services/api.ts` is the only service used (mocks are not imported).

---

## Deploy Everything on Render (Single Docker Service)

All three layers (React SPA + Python FastAPI + compiled Linux C++17 `resqroute_engine`) can be deployed together as **one Web Service** on Render using [`Dockerfile`](Dockerfile) and [`render.yaml`](render.yaml):

1. Push the `resqroute/` directory to GitHub.
2. In Render, click **New → Blueprint** (or **New → Web Service → Docker**):
   - If your Git repository root is `resqroute/`, Render picks up `render.yaml` automatically.
   - If your Git repository root is the parent folder, set **Root Directory** to `resqroute`.
3. Render builds the multi-stage container:
   - Compiles the React SPA with `VITE_API_URL="/"` (trims to `""` for same-origin `/api/*` requests — no CORS setup needed).
   - Compiles the C++17 engine natively on Linux (`g++ -std=c++17 -O2 -Wall -Wextra`).
   - Runs `uvicorn app.main:app` with `RESQROUTE_SERVE_FRONTEND=1` and health check `/api/health`.

> **Note:** On Render's Free tier, the container sleeps after 15 minutes of inactivity and resets in-memory graph state on restart (click **Generate Network** to spin up a fresh city graph).

---

## Running Benchmarks

```bash
# After building the C++ engine:
cd benchmarks/scripts

# Run the full benchmark suite + 15-query cross-validation
python run_benchmarks.py --seed 42 --trials 10

# Results saved to:
#   benchmarks/datasets/city_graph_{100,300}_seed42.json
#   benchmarks/results/latest_benchmark.json
#   benchmarks/results/latest_summary.csv
#   benchmarks/results/latest_trials.csv
#   benchmarks/results/cross_validation.csv / .json

# Generate charts (PNGs in benchmarks/results/)
python plot_results.py --input ../results/latest_benchmark.json
```

---

## Project Structure

```
resqroute/
├── algorithm-engine/          # C++17 — algorithms, graph, build
│   ├── include/               # Headers: Graph.hpp, Algorithms.hpp, Metrics.hpp
│   ├── src/                   # Implementations + main.cpp
│   ├── tests/                 # Unit + cross-validation tests
│   └── CMakeLists.txt
├── backend/                   # Python 3.11 — FastAPI REST server
│   ├── app/
│   │   ├── main.py
│   │   ├── routes/            # graph.py, traffic.py, route.py, benchmark.py
│   │   ├── services/          # engine_service.py, graph_service.py
│   │   ├── simulation/        # traffic_state.py
│   │   └── schemas/           # Pydantic models (mirror contracts/)
│   └── requirements.txt
├── frontend/                  # React + TypeScript + Vite + Tailwind CSS
│   └── src/
│       ├── components/
│       ├── pages/             # Overview, CityNetwork, AlgorithmComparison, BenchmarkAnalytics
│       ├── services/          # api.ts (real), mock_api.ts (dev-only)
│       └── types/             # contracts.ts (TypeScript interfaces)
├── benchmarks/
│   ├── datasets/              # Saved graph snapshots
│   ├── results/               # CSV + JSON benchmark outputs
│   └── scripts/               # run_benchmarks.py, plot_results.py
├── docs/
│   ├── architecture.md        # System design + Mermaid diagram
│   ├── complexity-analysis.md # Time/space proofs + empirical comparison
│   ├── experimental-results.md # Real benchmark observations + cross-validation
│   └── demo-script.md         # 4-minute live viva demo script
└── contracts/                 # JSON Schemas — SINGLE SOURCE OF TRUTH
    ├── graph.schema.json       # CityGraph, Node, Edge
    ├── engine_io.schema.json   # C++ engine stdin/stdout protocol
    ├── api.schema.json         # HTTP API request/response shapes
    └── CHANGELOG.md            # Required log of every schema change
```

---

## API Reference

Base URL: `http://localhost:8000`

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | System health, engine availability, graph state |
| `POST` | `/api/graph/generate` | Generate a seeded city graph |
| `GET` | `/api/graph/current` | Retrieve the current graph (with live traffic state) |
| `POST` | `/api/traffic/update` | Set congestion multiplier on an edge |
| `POST` | `/api/traffic/block` | Block or restore a road edge |
| `POST` | `/api/route/compute` | Compute a route (`dijkstra`, `astar`, `dstar_lite`, `bfs`, `floyd_warshall`) |
| `POST` | `/api/benchmark/run` | Run the full benchmark suite |
| `POST` | `/api/dispatch/assign` | Assign multi-ambulance fleet to incidents (Bitmask DP / greedy) |

Full request/response schemas: see `contracts/api.schema.json`.

### Example: Compute a Route

```bash
curl -X POST http://localhost:8000/api/route/compute \
  -H "Content-Type: application/json" \
  -d '{"algorithm":"dijkstra","source":0,"destination":15}'
```

```json
{
  "algorithm": "dijkstra",
  "success": true,
  "is_baseline": false,
  "path": [0, 3, 7, 12, 15],
  "total_cost": 8.42,
  "path_distance_km": 5.1,
  "execution_time_ms": 0.31,
  "visited_nodes": 16,
  "expanded_nodes": 16,
  "operation_count": 48,
  "memory_bytes": 2048,
  "error": null
}
```

---

## Phase Completion Status

| Phase | Description | Status |
|---|---|---|
| **Phase 0** | Foundation: repo structure, contracts, architecture docs, README | ✅ Done |
| **Phase 1** | C++ algorithm engine + unit tests + CLI contract tests | ✅ Done |
| **Phase 2** | Python backend + graph generator + traffic simulation | ✅ Done |
| **Phase 3** | React + TypeScript frontend (4 pages, SVG graph, Recharts, real API) | ✅ Done |
| **Phase 4** | End-to-end integration + contract parity validation | ✅ Done |
| **Phase 5** | Benchmarks, charts, complexity + experimental docs + 4-min demo script | ✅ Done |
| **Phase 6** | (Optional) D\* Lite incremental replanning + multi-ambulance dispatch | ✅ Done |

---

## Non-Goals

This project deliberately **excludes**: authentication, databases, GPS, real traffic APIs, D\* Lite (unless Phase 6), multi-ambulance assignment (unless Phase 6).

---

## Academic Integrity Note

All benchmark data is measured on real hardware with real code. No results are fabricated. Charts in `docs/experimental-results.md` are generated programmatically from `benchmarks/results/` output files.

---

*ResQRoute — DAA Course Project*
