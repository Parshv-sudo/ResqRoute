// FloydWarshall.cpp — All-pairs shortest paths via dynamic programming.
//
// Algorithm:
//   Let dp[i][j] = minimum cost from i to j using any intermediate vertices.
//   Recurrence: dp[i][j] = min(dp[i][j], dp[i][k] + dp[k][j])
//   Applied for k = 0, 1, ..., V-1 (each k is "allowed as intermediate").
//   Space-optimised: single 2D matrix updated in place (classic formulation).
//
// Path reconstruction:
//   next[i][j] = first hop from i toward j on the shortest path.
//   Initialised: next[i][j] = j for each direct edge (i,j).
//   Updated:     if going via k is better, next[i][j] = next[i][k].
//   Recovery:    path = [i, next[i][j], next[next[i][j]][j], ..., j].
//
// Time complexity:  O(V³)   — three nested loops over V vertices.
// Space complexity: O(V²)   — dist matrix + next matrix (both V×V).
//
// Node limit: requests with V > node_limit are rejected immediately with
//             a structured error.  Default node_limit = 300 (enforced here
//             AND in the backend Pydantic validation layer).

#include "Algorithms.hpp"
#include <vector>
#include <chrono>
#include <string>
#include <algorithm>

AlgorithmResult floyd_warshall(const Graph& g, int src, int dst, int node_limit) {
    AlgorithmResult res;
    res.algorithm = "floyd_warshall";

    auto t0 = std::chrono::high_resolution_clock::now();

    const int n = g.nodeCount();

    // ── Node-limit guard ───────────────────────────────────────────────────
    if (node_limit < 1) {
        res.success = false;
        res.error   = "Floyd-Warshall node_limit must be >= 1.";
        auto t1 = std::chrono::high_resolution_clock::now();
        res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return res;
    }
    if (n > node_limit) {
        res.success = false;
        res.error   = "Floyd-Warshall refused: graph has " + std::to_string(n) +
                      " nodes, which exceeds the node limit of " +
                      std::to_string(node_limit) +
                      ". Use Dijkstra or A* for larger graphs.";
        auto t1 = std::chrono::high_resolution_clock::now();
        res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return res;
    }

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

    // ── Initialise O(V²) matrices ──────────────────────────────────────────
    // dist[i][j] = current best known cost from i to j.
    // next[i][j] = next hop from i on the shortest path to j (-1 if unknown).
    std::vector<std::vector<double>> dist(n, std::vector<double>(n, INF_WEIGHT));
    std::vector<std::vector<int>>    next(n, std::vector<int>(n, -1));

    // Self-loops: cost 0
    for (int i = 0; i < n; i++) {
        dist[i][i] = 0.0;
        next[i][i] = i;
    }

    // Populate direct edges
    for (int u = 0; u < n; u++) {
        for (const AdjEdge& ae : g.neighbors(u)) {
            double w = g.effectiveWeight(ae.edge_idx);
            if (w < INF_WEIGHT && w < dist[u][ae.target]) {
                dist[u][ae.target] = w;
                next[u][ae.target] = ae.target;
            }
        }
    }

    int operation_count = 0;   // DP cell updates

    // ── Floyd-Warshall DP ──────────────────────────────────────────────────
    // For each intermediate vertex k, relax all pairs (i, j).
    for (int k = 0; k < n; k++) {
        for (int i = 0; i < n; i++) {
            if (dist[i][k] >= INF_WEIGHT) continue;   // prune: i cannot reach k
            for (int j = 0; j < n; j++) {
                operation_count++;
                if (dist[k][j] >= INF_WEIGHT) continue;
                double via_k = dist[i][k] + dist[k][j];
                if (via_k < dist[i][j]) {
                    dist[i][j] = via_k;
                    next[i][j] = next[i][k];
                }
            }
        }
    }

    auto t1 = std::chrono::high_resolution_clock::now();
    res.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

    // Floyd-Warshall processes all pairs; report all-node stats
    res.visited_nodes   = n;
    res.expanded_nodes  = n;
    res.operation_count = operation_count;
    // Memory: two V×V matrices of doubles + next-matrix of ints
    res.memory_bytes    = static_cast<long long>(n) * static_cast<long long>(n) *
                          static_cast<long long>(sizeof(double) + sizeof(int));

    // ── Reachability check ─────────────────────────────────────────────────
    if (dist[src][dst] >= INF_WEIGHT) {
        res.success = false;
        res.error   = "No path from node " + std::to_string(src) +
                      " to node " + std::to_string(dst) +
                      " (graph disconnected or all paths blocked).";
        return res;
    }

    // ── Path reconstruction via next matrix ────────────────────────────────
    res.success    = true;
    res.total_cost = dist[src][dst];

    std::vector<int> path;
    int cur = src;
    while (cur != dst) {
        if (cur == -1 || path.size() > static_cast<size_t>(n + 1)) {
            // Safety: cycle or reconstruction error
            res.success = false;
            res.error   = "Path reconstruction failure (possible negative cycle).";
            return res;
        }
        path.push_back(cur);
        cur = next[cur][dst];
    }
    path.push_back(dst);
    res.path = path;

    // Compute physical distance along the reconstructed path.
    // When parallel edges exist from u to v, select the minimum-weight unblocked edge.
    double km = 0.0;
    for (int i = 0; i + 1 < static_cast<int>(path.size()); i++) {
        int u = path[i], v = path[i + 1];
        double best_w   = INF_WEIGHT;
        double best_km  = 0.0;
        for (const AdjEdge& ae : g.neighbors(u)) {
            if (ae.target != v) continue;
            double w = g.effectiveWeight(ae.edge_idx);
            if (w < best_w) {
                best_w  = w;
                best_km = g.getEdge(ae.edge_idx).distance_km;
            }
        }
        km += best_km;
    }
    res.path_distance_km = km;

    return res;
}
