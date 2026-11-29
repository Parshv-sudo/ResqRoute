// BFS.cpp — Breadth-first search, unweighted minimum-hop baseline.
//
// !! WARNING — UNWEIGHTED BASELINE !!
// BFS minimises the number of edges (hops), NOT the total travel time.
// On a weighted graph it CAN return a suboptimal (slower) path.
// This is intentional: BFS is included to show students the difference
// between hop-optimal and cost-optimal routing.
// The API sets is_baseline = true; the UI must display a disclaimer.
//
// total_cost returned = actual travel time of the HOP-OPTIMAL path
//   (not the weighted-optimal travel time — may be larger).
//
// Time complexity:  O(V + E) — each node and edge visited at most once.
// Space complexity: O(V)     — queue holds at most V entries; visited, parent O(V).

#include "Algorithms.hpp"
#include <vector>
#include <queue>
#include <chrono>
#include <algorithm>
#include <string>

AlgorithmResult bfs(const Graph& g, int src, int dst) {
    AlgorithmResult res;
    res.algorithm = "bfs";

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

    // ── Trivial case ───────────────────────────────────────────────────────
    if (src == dst) {
        res.success          = true;
        res.path             = {src};
        res.total_cost       = 0.0;
        res.path_distance_km = 0.0;
        res.visited_nodes    = 1;
        res.expanded_nodes   = 1;
        res.operation_count  = 0;
        res.memory_bytes     = static_cast<long long>(n) *
            static_cast<long long>(sizeof(bool) + 2 * sizeof(int));
        auto t1 = std::chrono::high_resolution_clock::now();
        res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return res;
    }

    // ── BFS data structures ────────────────────────────────────────────────
    std::vector<bool> visited(n, false);
    std::vector<int>  parent(n, -1);
    std::vector<int>  parent_edge(n, -1);   // internal edge idx used to reach node
    std::queue<int>   q;

    visited[src] = true;
    q.push(src);

    int    visited_nodes   = 1;    // src is immediately "visited"
    int    expanded_nodes  = 0;
    int    operation_count = 0;    // edges examined
    size_t max_queue_size  = 1;

    bool found = false;

    // ── Main loop ──────────────────────────────────────────────────────────
    while (!q.empty() && !found) {
        int u = q.front();
        q.pop();
        expanded_nodes++;

        for (const AdjEdge& ae : g.neighbors(u)) {
            operation_count++;   // edge examined

            // BFS treats blocked edges as impassable (consistent with other algos)
            if (g.effectiveWeight(ae.edge_idx) >= INF_WEIGHT) continue;

            if (!visited[ae.target]) {
                visited[ae.target]       = true;
                parent[ae.target]        = u;
                parent_edge[ae.target]   = ae.edge_idx;
                visited_nodes++;

                if (ae.target == dst) { found = true; break; }
                q.push(ae.target);
                if (q.size() > max_queue_size) max_queue_size = q.size();
            }
        }
    }

    auto t1 = std::chrono::high_resolution_clock::now();
    res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
    res.visited_nodes     = visited_nodes;
    res.expanded_nodes    = expanded_nodes;
    res.operation_count   = operation_count;
    res.memory_bytes      =
        static_cast<long long>(n) * static_cast<long long>(sizeof(bool) + 2 * sizeof(int)) +
        static_cast<long long>(max_queue_size) * static_cast<long long>(sizeof(int));

    // ── Reachability check ─────────────────────────────────────────────────
    if (!found) {
        res.success = false;
        res.error   = "No path from node " + std::to_string(src) +
                      " to node " + std::to_string(dst) +
                      " (graph disconnected or all paths blocked).";
        return res;
    }

    // ── Path reconstruction ────────────────────────────────────────────────
    res.success = true;

    std::vector<int> path;
    for (int v = dst; v != -1; v = parent[v]) {
        path.push_back(v);
    }
    std::reverse(path.begin(), path.end());
    res.path = path;

    // Report the actual travel time and distance of the HOP-OPTIMAL path.
    // This may exceed the cost-optimal path's time (hence is_baseline = true).
    double cost_min = 0.0, km = 0.0;
    for (int i = 1; i < static_cast<int>(path.size()); i++) {
        int pidx = parent_edge[path[i]];
        if (pidx >= 0) {
            const EdgeData& e = g.getEdge(pidx);
            cost_min += e.travel_time_min * e.congestion_multiplier;
            km       += e.distance_km;
        }
    }
    res.total_cost       = cost_min;
    res.path_distance_km = km;

    return res;
}
