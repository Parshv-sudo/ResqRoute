# ResQRoute — Complexity Analysis

> Complete theoretical derivations, correctness proofs, and empirical scaling verification for all four algorithms implemented in `algorithm-engine/src/`.

---

## 1. Graph Representation (`Graph.hpp` / `Graph.cpp`)

The road network is stored as an **adjacency list** (`std::vector<std::vector<AdjEdge>> adj_`) paired with flat `nodes_` and `edges_` vectors:

- **Vertices ($V$):** $0$-indexed intersections (`NodeData`).
- **Directed Edges ($E$):** weighted road segments (`EdgeData`), where bidirectional roads are represented as two opposite directed edges.
- **Effective Edge Weight:**
  $$w_{\text{eff}}(e) = \begin{cases} +\infty & \text{if } e.\text{blocked} = \text{true} \\ e.\text{travel\_time\_min} \times e.\text{congestion\_multiplier} & \text{otherwise} \end{cases}$$
  Since `distance_km >= 0`, `speed_kmh > 0`, and `congestion_multiplier >= 1.0`, every unblocked edge satisfies $w_{\text{eff}}(e) \ge 0$.
- **Graph Space:** $\mathcal{O}(V + E)$. In our planar-ish city grids, average out-degree is bounded ($\approx 4.0\text{–}4.4$ directed edges per node), so $E = \Theta(V)$.

---

## 2. Dijkstra's Algorithm (`Dijkstra.cpp`)

### Time Complexity: $\mathcal{O}((V + E)\log V)$

1. **Initialisation:** Allocating `dist`, `parent`, `parent_edge`, and `settled` arrays of size $V$ takes $\mathcal{O}(V)$.
2. **Priority Queue (Binary Min-Heap with Lazy Deletion):**
   - Each vertex $u$ is popped and marked `settled[u] = true` **at most once** before its neighbors are scanned.
   - Each edge $(u, v)$ is inspected at most once (when $u$ is settled), causing at most one `pq.push()` into the min-heap.
   - Therefore the heap contains at most $\mathcal{O}(E)$ entries across the run, and $\log(\text{heap size}) = \mathcal{O}(\log E) = \mathcal{O}(\log V^2) = \mathcal{O}(\log V)$.
   - Total pops: $\mathcal{O}(V + E)$; total pushes: $\mathcal{O}(E)$; cost per heap operation: $\mathcal{O}(\log V)$.
   - **Total time:** $\mathcal{O}(V + (V + E)\log V) = \mathcal{O}((V + E)\log V)$.
   - On our bounded-degree city grids ($E = \Theta(V)$), this simplifies to $\mathcal{O}(V \log V)$.

### Space Complexity: $\mathcal{O}(V + E)$

- `dist` ($8V$ B), `parent` ($4V$ B), `parent_edge` ($4V$ B), `settled` ($1V$ B): $17V$ bytes $= \mathcal{O}(V)$.
- Min-heap peak entries: $\mathcal{O}(E)$ in the worst case (typically $\mathcal{O}(\sqrt{V})$ frontier on 2D grids).
- Combined with the adjacency list: $\mathcal{O}(V + E)$.

### Correctness (Greedy Choice Invariant)

**Invariant:** Whenever a vertex $u$ is settled (`settled[u] = true`), `dist[u]` equals the true shortest travel time $\delta(s, u)$ from source $s$.

*Proof sketch by induction:* Base case $u = s$: `dist[s] = 0 = \delta(s, s)`. Suppose every previously settled vertex $x$ satisfies `dist[x] = \delta(s, x)`, and let $u$ be the next vertex popped with minimum `dist[u]`. If a strictly shorter path $P$ from $s$ to $u$ existed, follow $P$ from $s$ until the first unsettled vertex $y$ (preceded by settled $x$). Since all edge weights are **non-negative**, the prefix $s \leadsto y$ already has cost $\ge \text{dist}[y]$ (relaxed when $x$ settled), and the suffix $y \leadsto u$ has cost $\ge 0$, so $\text{cost}(P) \ge \text{dist}[y] \ge \text{dist}[u]$, a contradiction. $\blacksquare$

---

## 3. A\* Search Algorithm (`AStar.cpp`)

### Time Complexity: $\mathcal{O}((V + E)\log V)$ worst case

A\* uses the same binary min-heap structure as Dijkstra, ordering states by $f(n) = g(n) + h(n)$ instead of $g(n)$ alone. In the pathological worst case ($h(n) = 0$ or zero-cost plateaus), A\* degrades to Dijkstra's $\mathcal{O}((V + E)\log V)$ bound. On geographic city networks, an informative admissible heuristic prunes nodes pointing away from the goal, expanding significantly fewer nodes in practice.

### Heuristic Formula, `v_max` Derivation, Admissibility & Consistency

In ResQRoute, edge weight is **travel time in minutes**, so the heuristic must also be measured in **minutes**:

$$h(n) = \frac{d_{\text{Euclid}}(n, \text{goal})}{v_{\max}} \times 60$$

where:
- $d_{\text{Euclid}}(n, \text{goal})$ is the straight-line Euclidean distance in km computed over the $10\text{ km} \times 10\text{ km}$ city plane (`world_size_km = 10.0`).
- $v_{\max}$ (`v_max_kmh`) is a **strict upper bound** on the speed limit of every road in the active graph:
  $$v_{\max} = \max_{e \in E} e.\text{speed\_kmh}$$
  computed by the backend (`graph_service.py`) and verified again inside `main.cpp` (`handleRoute`).

#### Proof of Admissibility ($h(n) \le h^*(n)$)

Let $P^* = (e_1, e_2, \dots, e_k)$ be any valid path from $n$ to `goal`. Its actual travel time is:

$$\text{cost}(P^*) = \sum_{i=1}^{k} \frac{\text{distance}(e_i) \cdot \text{congestion}(e_i)}{\text{speed}(e_i)} \times 60$$

By construction in `graph_service.py` and `Graph.cpp`:
1. $\text{congestion}(e_i) \ge 1.0$ for every edge.
2. $\text{speed}(e_i) \le v_{\max} \implies \frac{1}{\text{speed}(e_i)} \ge \frac{1}{v_{\max}}$.
3. Each edge's road length satisfies $\text{distance}(e_i) \ge d_{\text{Euclid}}(u_i, v_i)$ (`curvature >= 1.0`), and by the triangle inequality in $\mathbb{R}^2$, $\sum_{i=1}^{k} d_{\text{Euclid}}(u_i, v_i) \ge d_{\text{Euclid}}(n, \text{goal})$.

Combining (1)–(3):

$$\text{cost}(P^*) \ge \sum_{i=1}^{k} \frac{\text{distance}(e_i)}{v_{\max}} \times 60 \ge \frac{d_{\text{Euclid}}(n, \text{goal})}{v_{\max}} \times 60 = h(n)$$

Thus $h(n)$ **never overestimates** the remaining travel time, guaranteeing A\* returns the exact optimal weighted cost. $\blacksquare$

#### Proof of Consistency (Monotonicity)

For any unblocked edge $(u, v)$ with cost $c(u, v) \ge \frac{d_{\text{Euclid}}(u, v)}{v_{\max}} \times 60$:

$$h(u) = \frac{d_{\text{Euclid}}(u, \text{goal})}{v_{\max}} \times 60 \le \frac{d_{\text{Euclid}}(u, v) + d_{\text{Euclid}}(v, \text{goal})}{v_{\max}} \times 60 \le c(u, v) + h(v)$$

Because $h$ is consistent, $f(n)$ is non-decreasing along any path, so the first time A\* pops a vertex $u$, its optimal cost $g(u) = \delta(s, u)$ is already finalised and **no closed vertex ever needs to be re-opened**.

### Space Complexity: $\mathcal{O}(V + E)$

Identical asymptotic space to Dijkstra (`g_cost`, `parent`, `parent_edge`, `settled`, plus binary heap).

---

## 4. Breadth-First Search — Unweighted Baseline (`BFS.cpp`)

### Time Complexity: $\mathcal{O}(V + E)$

Each vertex is marked `visited[v] = true` and enqueued at most once ($\mathcal{O}(V)$), and each outgoing adjacency list is scanned at most once ($\mathcal{O}(E)$), with $\mathcal{O}(1)$ FIFO `std::queue` operations.

### Space Complexity: $\mathcal{O}(V)$ (plus $\mathcal{O}(V + E)$ for graph storage)

Requires `visited` ($1V$ B), `parent` ($4V$ B), `parent_edge` ($4V$ B), and the FIFO queue ($\le V$ entries). No $\log V$ heap overhead.

### IMPORTANT Caveat (Minimum Hops $\neq$ Minimum Travel Time)

BFS assumes unit edge weights and therefore discovers the path with the **fewest road segments (hops)**, completely ignoring `travel_time_min` and `congestion_multiplier` (while still respecting `blocked` edges). On a weighted road network, a 1-hop congested or low-speed local road can take far longer than a 3-hop arterial highway.

- In ResQRoute, BFS is explicitly labelled as an **unweighted baseline**:
  - Backend sets `is_baseline: true` in `RouteComputeResponse`.
  - Frontend displays an amber **Unweighted Baseline Notice** and a `BASELINE` badge.
- Empirically on our 100-node city network (`seed=42`, `0 → 99`), BFS chose a path costing **`19.746 min`** whereas Dijkstra/A\*/Floyd-Warshall found **`14.299 min`** (**`+38.1%` travel-time penalty**).

---

## 5. Floyd-Warshall Algorithm (`FloydWarshall.cpp`)

### Time Complexity: $\Theta(V^3)$

Three nested loops over $k, i, j \in \{0, \dots, V-1\}$ evaluate the DP transition:

$$dp[i][j] = \min\bigl(dp[i][j],\; dp[i][k] + dp[k][j]\bigr)$$

Even with the reachability prune `if (dist[i][k] >= INF_WEIGHT) continue;`, connected city graphs satisfy `dist[i][k] < INF` for almost all pairs once $k$ spans a few iterations, yielding $\Theta(V^3)$ cell updates.

### Space Complexity: $\mathcal{O}(V^2)$

Stores two $V \times V$ matrices:
- `dist[V][V]` (`double`, $8 V^2$ bytes)
- `next[V][V]` (`int`, $4 V^2$ bytes)
- Total matrix memory $= 12 V^2$ bytes (e.g., at $V=300$: $12 \times 90{,}000 = 1{,}080{,}000$ bytes $\approx 1.03\text{ MB}$).

### Path Reconstruction (`next` Matrix)

- Initialised so `next[u][v] = v` for each direct unblocked edge $(u, v)$ (keeping the minimum-weight edge if parallel edges exist), and `next[i][i] = i`.
- Whenever a path through intermediate $k$ strictly improves $dp[i][j]$, `next[i][j]` is updated to `next[i][k]` (the first hop from $i$ toward $k$).
- Path recovery follows `cur = next[cur][dst]` until `cur == dst` in $\mathcal{O}(\text{path length})$ time.

### Node Limit Guard (`V <= 300`)

At $V = 300$, $V^3 = 2.7 \times 10^7$ iterations; at $V = 10{,}000$, $V^3 = 10^{12}$ iterations (~minutes/hours) and $12 V^2 = 1.2\text{ GB}$ RAM. Therefore `floyd_warshall()` enforces `node_limit = 300` by default and returns a structured error immediately for $V > 300$.

---

## 6. Empirical vs Theoretical Growth-Rate Comparison

All ratios below are computed directly from the measured benchmark outputs in [`benchmarks/results/latest_summary.csv`](../benchmarks/results/latest_summary.csv) (`seed=42`, `10` measured trials per cell after `1` discarded warm-up run, compiled with MSYS2 `g++ 16.2.0 -O2`).

### 6.1 Floyd-Warshall Scaling ($V = 50 \to 300$, Relative to $V = 50$)

| $V$ | Measured Mean Time (ms) | Time Ratio vs $V=50$ | Theoretical $(V/50)^3$ | Measured Operations | Memory Ratio vs $V=50$ | Theoretical $(V/50)^2$ |
|---:|---:|---:|---:|---:|---:|---:|
| 50  | 0.08235 | 1.00× | 1.00× | 82,300 | 1.00× | 1.00× |
| 100 | 0.58604 | 7.12× | 8.00× | 615,600 | 4.00× | 4.00× |
| 200 | 4.19756 | 50.97× | 64.00× | 4,810,000 | 16.00× | 16.00× |
| 300 | 13.89154 | 168.69× | 216.00× | 15,620,400 | 36.00× | 36.00× |

- **Memory matches $(V/50)^2$ identically** (`4.00×`, `16.00×`, `36.00×`).
- **Execution time tracks $(V/50)^3$ closely** (slightly below $216\times$ at $V=300$ due to `INF_WEIGHT` early skips in early $k$ iterations and fixed function overhead at $V=50$).

### 6.2 Single-Pair Algorithms Scaling ($V = 1{,}000 \to 10{,}000$, $10\times$ Size Increase)

Theoretical operation growth for $\mathcal{O}(V \log V)$ when $V$ scales $10\times$ ($1000 \to 10000$) is $\frac{10000 \log_2 10000}{1000 \log_2 1000} \approx 13.33\times$.

| Algorithm | Time @ 1,000 (ms) | Time @ 10,000 (ms) | Time Ratio | Ops Ratio (`10k/1k`) | Memory Ratio (`10k/1k`) | Notes |
|---|---:|---:|---:|---:|---:|---|
| **Dijkstra** | 0.04575 | 1.69094 | 36.96× | 10.21× | 9.72× | Ops & memory scale linearly; wall-clock time grows faster due to L1/L2 cache capacity misses at 10k nodes. |
| **A\*** | 0.04306 | 1.15408 | 26.80× | 6.51× | 9.25× | Heuristic prunes $56.5\%$ of nodes at $V=10{,}000$ (`4,351` vs `10,000`), keeping ops growth sub-linear (`6.51×`). |
| **BFS** | 0.00493 | 0.49814 | 101.04× | 29.93× | 10.26× | At $V=1{,}000$, `dst=999` is near row start so BFS stops after `441` nodes; at $V=10{,}000$, `dst=9999` is exact opposite corner (`9,431` nodes). |

---

## 7. Phase 6 Extensions: D\* Lite & Multi-Ambulance Dispatch

### 7.1 D\* Lite (`DStarLite.cpp`)

- **Initial Solve:** $\mathcal{O}((V + E)\log V)$ backward search from `goal` to `start` initializing `g[u]`, one-step lookahead `rhs[u]`, and admissible priority key `k(u) = [min(g(u), rhs(u)) + h(start, u) + k_m, min(g(u), rhs(u))]`.
- **Incremental Replan:** When $k$ edges change weight or blocked status, only source vertices of modified edges have `updateVertex()` called and changes propagate backward via `predecessors(u)`. Complexity is proportional to the affected vertex set $\Delta V_{\text{affected}}$, avoiding full graph re-exploration when changes are local.
- **Space:** $\mathcal{O}(V + E)$ (includes reverse adjacency list `rev_adj_` for $\mathcal{O}(\text{in-deg}(u))$ predecessor propagation).

### 7.2 Multi-Ambulance Dispatch (`Dispatch.cpp`)

- **Cost Matrix:** Computes $A \times I$ optimal shortest paths in C++17 in $\mathcal{O}(A \cdot I \cdot (V+E)\log V)$.
- **Optimal Bipartite Assignment (Bitmask DP):**
  - State `dp[i][mask]` tracks `(max_served, min_total_cost)` for matching incidents $0\dots i-1$ using ambulance subset `mask` ($2^A$ subsets, $A \le 10$).
  - Transition: $\mathcal{O}(I \cdot 2^A \cdot A)$ time and $\mathcal{O}(I \cdot 2^A)$ space ($2^{10} = 1{,}024$).
  - Strictly dominates greedy matching whenever a locally nearest assignment forces another ambulance into a long detour.

---

*Updated: Phase 6 — 2026-11-29*
