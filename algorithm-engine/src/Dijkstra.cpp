// Dijkstra.cpp — Single-source shortest path with binary min-heap.
//
// Time complexity:  O((V + E) log V)
//   - Each of the V nodes is settled exactly once: O(V) settle operations.
//   - Each of the E edges is relaxed at most once; a relaxation pushes to
//     the heap: O(E) pushes, each costing O(log(heap size)) = O(log V).
//   - Total: O((V + E) log V).
//
// Space complexity: O(V + E)
//   - dist[], parent[], parent_edge[], settled[]: O(V) each.
//   - Priority queue: at most O(E) entries (lazy-deletion approach).
//   - Adjacency list: inherited O(V + E).
//
// Correctness: Dijkstra's greedy choice is valid because all edge weights
// are non-negative (travel_time_min * congestion_multiplier >= 0).
// Blocked edges return INF_WEIGHT and are never relaxed.

#include "Algorithms.hpp"
#include <vector>
#include <queue>
#include <chrono>
#include <algorithm>
#include <string>

AlgorithmResult dijkstra(const Graph& g, int src, int dst) {
    AlgorithmResult res;
    res.algorithm = "dijkstra";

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

    // ── Initialise data structures ─────────────────────────────────────────
    std::vector<double> dist(n, INF_WEIGHT);
    std::vector<int>    parent(n, -1);
    std::vector<int>    parent_edge(n, -1);  // internal edge idx used to reach each node
    std::vector<bool>   settled(n, false);

    // Min-heap entries: (tentative_cost, node_id)
    using Entry = std::pair<double, int>;
    std::priority_queue<Entry, std::vector<Entry>, std::greater<Entry>> pq;

    dist[src] = 0.0;
    pq.push({0.0, src});

    int    visited_nodes   = 0;
    int    expanded_nodes  = 0;
    int    operation_count = 1;   // count the initial push
    size_t max_pq_size     = 1;

    // ── Main loop ──────────────────────────────────────────────────────────
    while (!pq.empty()) {
        auto [d, u] = pq.top();
        pq.pop();
        expanded_nodes++;    // popped from priority queue
        operation_count++;   // pop

        if (settled[u]) continue;   // lazy deletion: stale entry
        settled[u] = true;
        visited_nodes++;

        if (u == dst) break;   // optimal path to dst found; stop early

        for (const AdjEdge& ae : g.neighbors(u)) {
            double w = g.effectiveWeight(ae.edge_idx);
            if (w >= INF_WEIGHT) continue;   // blocked or infinite weight

            double nd = dist[u] + w;
            if (nd < dist[ae.target]) {
                dist[ae.target]         = nd;
                parent[ae.target]       = u;
                parent_edge[ae.target]  = ae.edge_idx;
                pq.push({nd, ae.target});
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
    if (dist[dst] >= INF_WEIGHT) {
        res.success = false;
        res.error   = "No path from node " + std::to_string(src) +
                      " to node " + std::to_string(dst) +
                      " (graph disconnected or all paths blocked).";
        return res;
    }

    // ── Path reconstruction ────────────────────────────────────────────────
    res.success    = true;
    res.total_cost = dist[dst];

    std::vector<int> path;
    for (int v = dst; v != -1; v = parent[v]) {
        path.push_back(v);
    }
    std::reverse(path.begin(), path.end());
    res.path = path;

    // Sum physical distance along the reconstructed path
    double km = 0.0;
    for (int i = 1; i < static_cast<int>(path.size()); i++) {
        int pidx = parent_edge[path[i]];
        if (pidx >= 0) km += g.getEdge(pidx).distance_km;
    }
    res.path_distance_km = km;

    return res;
}
