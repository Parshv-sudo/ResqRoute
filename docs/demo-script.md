# ResQRoute — 4-Minute Live Viva Demo Script

> **Target duration:** 4 minutes (`0:00 – 4:00`)  
> **Setup before starting:**
> - Terminal 1 running FastAPI: `cd resqroute/backend && uvicorn app.main:app --port 8000`
> - Terminal 2 running Vite UI: `cd resqroute/frontend && npm run dev`
> - Browser open to `http://localhost:5173` (Overview page), showing `ENGINE ONLINE`.

---

## 0:00 – 0:40 | Step 1 — Generate a 100-Node City Network (Overview Page)

1. Point out the top telemetry bar (`ENGINE ONLINE`) and explain the strict separation: React UI → FastAPI validation & graph state → stateless compiled **C++17 binary** (`resqroute_engine.exe`) over `stdin`/`stdout` JSON.
2. On **Overview**, select preset **`100 nodes`**, keep **RNG Seed = `42`**, **Extra Density = `0.15`**, and click **Generate Network**.
3. Call out the 6 live KPI cards:
   - **Intersections:** `100` (`10 × 10` city grid)
   - **Directed Roads:** `381` (varied arterial `65–95 km/h`, collector `30–60 km/h`, and one-way diagonal connectors)
   - **Route Travel Time (A\* `0 → 99`):** `14.30 min` (`18.91 km`)
   - **Traffic Condition:** `Free-Flow` (`Max speed bound` displayed for A\* admissibility).

---

## 0:40 – 1:25 | Step 2 — Compare Dijkstra, A\*, BFS & Floyd-Warshall (Algorithm Comparison Page)

1. Navigate to **Algorithm Comparison**, keep **Source = `0`**, **Destination = `99`**, ensure all 4 algorithms are checked, and click **Run Selected Algorithms**.
2. Point out three key results directly in the table & Recharts bar charts:
   - **Optimality verification:** Dijkstra, A\*, and Floyd-Warshall all agree to the millisecond on **`14.299 min`** (`18.907 km`).
   - **Heuristic pruning:** A\* explores fewer nodes (`98` vs Dijkstra's `100` on `100` nodes — and **56.5% fewer** at `10,000` nodes).
   - **BFS Baseline Caveat:** Point to the amber **Baseline Disclaimer** and `BASELINE` badge — BFS takes **`19.746 min`** (**`+5.45 min` / `+38.1%` slower**) because it minimizes hop count rather than weighted travel time.

---

## 1:25 – 2:10 | Step 3 — Dynamic Congestion & Auto-Recompute (City Network Page)

1. Navigate to **City Network** and make sure **Algorithm = A\*** (`0 → 99`, `14.30 min`).
2. Click the first segment under **Segments Along Route** (e.g., `#0 (0→1)` or whichever initial segment starts from node `0`).
3. Drag **Congestion Multiplier** to **`8.0×`** and click **Apply Congestion & Recompute**.
4. Point out:
   - The road turns orange on the SVG map and appears under **Active Incidents**.
   - The route **automatically recomputes** around the congested segment (travel time rises from `14.30 min` to `14.47 min`, switching onto an alternate arterial corridor).

---

## 2:10 – 2:55 | Step 4 — Road Closure, Unreachable Handling & Recovery (City Network Page)

1. With the segment still selected, click **Block Road** — show the crimson dashed `×` road closure on the SVG map and the live reroute.
2. Demonstrate **safety on unreachable destinations**: click the remaining open outgoing segment(s) from node `0` (click `0`'s other neighbor segment along the newly rerouted path) and click **Block Road** until all exits from node `0` are closed.
3. Point out the red **Route Unavailable** banner (`No path from node 0 to node 99`) — zero crash, zero fake path, clean `success=false` API contract.
4. Click **Reset All Traffic** to restore free-flow and show the route snaps back to `14.30 min`.

---

## 2:55 – 3:30 | Step 5 — Real C++ Benchmarks (Benchmark Analytics Page)

1. Navigate to **Benchmark Analytics**, select preset **`Standard: 50–1000`** (or **`Small (FW Focus): 50–300`** for an instant 1-second live run), set **Trials = `5`**, **Seed = `42`**, and click **Run Real Benchmark**.
2. Point out the **`ENV:` bar** (`Windows 11 | AMD64 | g++ 16.2.0 | -O2`), toggle **Time Y-Axis: Linear → Log10**, and highlight:
   - Floyd-Warshall's steep $\mathcal{O}(V^3)$ curve (`13.89 ms` at `V=300`) and automatic guard skipping sizes `> 300`.
   - A\* vs Dijkstra visited-node divergence as $V$ grows.

---

## 3:30 – 4:00 | Step 6 — Theory & Viva Closing Talking Points

Be ready to defend these three core DAA points if asked:

1. **Why A\* is optimal here:** Our heuristic $h(n) = \frac{d_{\text{Euclid}}(n, \text{goal})}{v_{\max}} \times 60$ is both **admissible** (road length $\ge$ Euclidean straight-line distance and every road speed $\le v_{\max}$, with congestion $\ge 1$) and **consistent** (Euclidean triangle inequality).
2. **Complexity summary:** Dijkstra & A\* $\mathcal{O}((V+E)\log V)$ via binary min-heap; BFS $\mathcal{O}(V+E)$ unweighted baseline only; Floyd-Warshall $\Theta(V^3)$ time / $\mathcal{O}(V^2)$ space capped at $300$ nodes.
3. **Why C++ + Python separation matters:** Algorithms run natively in compiled C++17 (`-O2`, zero external graph libs), isolated via `stdin`/`stdout` JSON with timeouts and Pydantic validation.
