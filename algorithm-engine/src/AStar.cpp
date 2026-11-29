// AStar.cpp — A* shortest path with admissible travel-time heuristic.
//
// Heuristic:
//   h(n) = euclideanDistKm(n, goal, world_size_km) / v_max_kmh * 60
//
// Admissibility proof (why h never overestimates true remaining cost):
//   Let P* be any path from n to goal with edges (e1, e2, ..., ek).
//   actual_cost(P*) = Σ (dist_i / speed_i) * 60
//   We know:
//     (a) Σ dist_i  ≥  euclideanDist(n, goal)   [road ≥ straight line]
//     (b) speed_i   ≤  v_max_kmh for all i       [v_max is a true upper bound]
//     ⟹  1/v_max ≤ 1/speed_i for all i
//     ⟹  Σ(dist_i / v_max) * 60  ≤  Σ(dist_i / speed_i) * 60  = actual_cost
//     ⟹  euclideanDist/v_max * 60 ≤ Σ(dist_i/v_max)*60 ≤ actual_cost = h ≤ actual.  ✓
//
// Consistency (monotone) proof:
//   For every edge (u, v) with cost c(u,v):
//   h(u) = euclidean(u,goal)/v_max*60
//          ≤ (euclidean(u,v) + euclidean(v,goal))/v_max*60   [triangle ineq.]
//          ≤ c(u,v) + h(v)                                   [admissibility on (u,v)]
//   Consistency ⟹ A* never re-expands a settled node.  ✓
//
// Time complexity:  O((V + E) log V) — same structure as Dijkstra; h reduces
//                  expanded_nodes in practice on city graphs.
// Space complexity: O(V + E)

#include "Algorithms.hpp"
#include <vector>
#include <queue>
#include <chrono>
#include <algorithm>
#include <cmath>
#include <string>

AlgorithmResult astar(const Graph& g, int src, int dst,
                      double v_max_kmh, double world_size_km) {
    AlgorithmResult res;
    res.algorithm = "astar";

    auto t0 = std::chrono::high_resolution_clock::now();

    const int n = g.nodeCount();

    // ── Input validation ───────────────────────────────────────────────────
    if (n == 0) {
        res.success = false;
        res.error   = "Graph is empty; source or destination node index is invalid.";
        auto t1 = std::chrono::high_resolution_clock::now();
        res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return res;
    }
    if (!g.isValidNode(src) || !g.isValidNode(dst)) {
        res.success = false;
        res.error   = "Source or destination node index is out of range [0, " +
                      std::to_string(n - 1) + "].";
        auto t1 = std::chrono::high_resolution_clock::now();
        res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return res;
    }
    if (!std::isfinite(v_max_kmh) || v_max_kmh <= 0.0) {
        res.success = false;
        res.error   = "v_max_kmh must be finite and > 0.";
        auto t1 = std::chrono::high_resolution_clock::now();
        res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return res;
    }
    if (!std::isfinite(world_size_km) || world_size_km <= 0.0) {
        res.success = false;
        res.error   = "world_size_km must be finite and > 0.";
        auto t1 = std::chrono::high_resolution_clock::now();
        res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return res;
    }

    // ── Trivial case: source == destination ────────────────────────────────
    if (src == dst) {
        res.success          = true;
        res.path             = {src};
        res.total_cost       = 0.0;
        res.path_distance_km = 0.0;
        res.visited_nodes    = 1;
        res.expanded_nodes   = 1;
        res.operation_count  = 0;
        res.memory_bytes     = static_cast<long long>(n) *
            static_cast<long long>(sizeof(double) + 2 * sizeof(int) + sizeof(bool));
        auto t1 = std::chrono::high_resolution_clock::now();
        res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return res;
    }

    // ── Heuristic lambda ───────────────────────────────────────────────────
    // h(node) = euclidean straight-line travel time lower bound in minutes.
    auto h = [&](int node) -> double {
        return g.euclideanDistKm(node, dst, world_size_km) / v_max_kmh * 60.0;
    };

    // ── Initialise data structures ─────────────────────────────────────────
    std::vector<double> g_cost(n, INF_WEIGHT);    // actual cost from src
    std::vector<int>    parent(n, -1);
    std::vector<int>    parent_edge(n, -1);
    std::vector<bool>   settled(n, false);

    // Min-heap entries: (f_cost = g + h, node_id)
    using Entry = std::pair<double, int>;
    std::priority_queue<Entry, std::vector<Entry>, std::greater<Entry>> pq;

    g_cost[src] = 0.0;
    pq.push({h(src), src});

    int    visited_nodes   = 0;
    int    expanded_nodes  = 0;
    int    operation_count = 1;   // initial push
    size_t max_pq_size     = 1;

    // ── Main loop ──────────────────────────────────────────────────────────
    while (!pq.empty()) {
        auto [f, u] = pq.top();
        pq.pop();
        expanded_nodes++;    // popped from priority queue
        operation_count++;   // pop

        if (settled[u]) continue;   // stale entry (lazy deletion)
        settled[u] = true;
        visited_nodes++;

        if (u == dst) break;

        for (const AdjEdge& ae : g.neighbors(u)) {
            double w = g.effectiveWeight(ae.edge_idx);
            if (w >= INF_WEIGHT) continue;

            double new_g = g_cost[u] + w;
            if (new_g < g_cost[ae.target]) {
                g_cost[ae.target]       = new_g;
                parent[ae.target]       = u;
                parent_edge[ae.target]  = ae.edge_idx;
                double new_f = new_g + h(ae.target);
                pq.push({new_f, ae.target});
                operation_count++;   // push
                if (pq.size() > max_pq_size) max_pq_size = pq.size();
            }
        }
    }

    auto t1 = std::chrono::high_resolution_clock::now();
    res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
    res.visited_nodes     = visited_nodes;
    res.expanded_nodes    = expanded_nodes;
    res.operation_count   = operation_count;
    res.memory_bytes      =
        static_cast<long long>(n) *
            static_cast<long long>(sizeof(double) + 2 * sizeof(int) + sizeof(bool)) +
        static_cast<long long>(max_pq_size) * static_cast<long long>(sizeof(Entry));

    // ── Reachability check ─────────────────────────────────────────────────
    if (g_cost[dst] >= INF_WEIGHT) {
        res.success = false;
        res.error   = "No path from node " + std::to_string(src) +
                      " to node " + std::to_string(dst) +
                      " (graph disconnected or all paths blocked).";
        return res;
    }

    // ── Path reconstruction ────────────────────────────────────────────────
    res.success    = true;
    res.total_cost = g_cost[dst];

    std::vector<int> path;
    for (int v = dst; v != -1; v = parent[v]) {
        path.push_back(v);
    }
    std::reverse(path.begin(), path.end());
    res.path = path;

    double km = 0.0;
    for (int i = 1; i < static_cast<int>(path.size()); i++) {
        int pidx = parent_edge[path[i]];
        if (pidx >= 0) km += g.getEdge(pidx).distance_km;
    }
    res.path_distance_km = km;

    return res;
}
