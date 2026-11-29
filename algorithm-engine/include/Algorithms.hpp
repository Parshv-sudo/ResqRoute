#pragma once
// Algorithms.hpp — Public API for all four shortest-path algorithms.
// Every function is PURE (no global state).  Results are returned in an
// AlgorithmResult struct (see Metrics.hpp) that maps 1-to-1 to the
// engine's JSON response schema (contracts/engine_io.schema.json).

#include "Graph.hpp"
#include "Metrics.hpp"
#include <queue>
#include <string>
#include <vector>

// ─── Dijkstra ─────────────────────────────────────────────────────────────────
// Binary min-heap single-source shortest path.
// Time:  O((V + E) log V)   Space: O(V + E)
// Handles: blocked edges, disconnected graphs, source == destination.
AlgorithmResult dijkstra(const Graph& g, int src, int dst);

// ─── A* ───────────────────────────────────────────────────────────────────────
// A* with admissible travel-time heuristic:
//   h(n) = euclideanDistKm(n, goal, world_size_km) / v_max_kmh * 60
// Admissible: straight-line distance ≤ road distance AND v_max ≥ all speeds
//   ⟹ h(n) ≤ actual remaining travel time (never overestimates).
// Consistent: by triangle inequality of Euclidean distance,
//   h(u) ≤ c(u,v) + h(v) for every edge (u,v), so no node is re-expanded.
// Time:  O((V + E) log V) worst case   Space: O(V + E)
//
// v_max_kmh    — true upper bound on ALL road speeds in this graph instance
//                (passed in from the backend; computed as max(edge.speed_kmh))
// world_size_km — km equivalent of a normalised coordinate span of 1.0
AlgorithmResult astar(const Graph& g, int src, int dst,
                      double v_max_kmh, double world_size_km);

// ─── BFS ──────────────────────────────────────────────────────────────────────
// Unweighted breadth-first search — MINIMUM HOP COUNT baseline only.
// WARNING: BFS does NOT find the minimum-cost path on a weighted graph.
//          The result carries is_baseline semantics; the backend sets
//          RouteComputeResponse.is_baseline = true.
// Time:  O(V + E)   Space: O(V)
AlgorithmResult bfs(const Graph& g, int src, int dst);

// ─── Floyd-Warshall ───────────────────────────────────────────────────────────
// All-pairs shortest paths via dynamic programming with path reconstruction.
// Enforces a configurable node limit (default 300) to keep O(V³) tractable.
// Time:  O(V³)   Space: O(V²)  — returns error immediately if V > node_limit.
AlgorithmResult floyd_warshall(const Graph& g, int src, int dst,
                               int node_limit = 300);

// ─── D* Lite (Incremental Replanning, Koenig & Likhachev 2002) ───────────────
// Searches backward from goal to start maintaining g(u) and one-step rhs(u).
// Supports incremental replanning when edges experience congestion/closures
// without rebuilding the shortest-path tree from scratch.
// Time:  O((V + E) log V) initial; incremental proportional to affected vertices.
// Space: O(V + E)

struct EdgeTrafficDelta {
    int    internal_edge_idx;
    double new_congestion_multiplier;
    bool   new_blocked;
};

class DStarLitePlanner {
public:
    DStarLitePlanner(const Graph& g, int src, int dst,
                     double v_max_kmh, double world_size_km);

    // Solve initial shortest path from src to dst.
    AlgorithmResult solveInitial();

    // Apply edge traffic changes to mutable graph `g` and incrementally replan.
    // Returns metrics reflecting ONLY the incremental replanning pass.
    AlgorithmResult replan(Graph& g, const std::vector<EdgeTrafficDelta>& deltas);

    bool isValid() const { return valid_init_; }

private:
    struct Key {
        double k1;
        double k2;
        bool operator<(const Key& o) const;
        bool operator>(const Key& o) const { return o < *this; }
    };

    struct HeapEntry {
        Key key;
        int node;
        int version;
        bool operator>(const HeapEntry& o) const { return key > o.key; }
    };

    const Graph* graph_;
    int start_;
    int last_start_;
    int goal_;
    double v_max_kmh_;
    double world_size_km_;
    double k_m_ = 0.0;
    bool valid_init_ = false;
    std::string init_error_;

    std::vector<double> g_val_;
    std::vector<double> rhs_;
    std::vector<int>    key_version_;
    std::vector<bool>   in_open_;
    std::priority_queue<HeapEntry, std::vector<HeapEntry>, std::greater<HeapEntry>> pq_;

    double heuristic(int u, int v) const;
    Key calculateKey(int u) const;
    void insertOrUpdateOpen(int u, const Key& k, int& op_count, size_t& max_pq);
    void removeFromOpen(int u);
    void pruneStaleTop();
    void updateVertex(int u, int& op_count, size_t& max_pq);
    void computeShortestPath(int& visited, int& expanded, int& op_count, size_t& max_pq);
    AlgorithmResult buildResult(double elapsed_ms, int visited, int expanded,
                                int op_count, size_t max_pq) const;
};

// Convenience single-shot D* Lite function (identical contract to other algos).
AlgorithmResult dstar_lite(const Graph& g, int src, int dst,
                           double v_max_kmh, double world_size_km);

// ─── Multi-Ambulance Dispatch Assignment ──────────────────────────────────────
// Assigns ambulances to incidents using C++ shortest-path costs and either:
//   - "optimal": Bitmask DP O(I * 2^A) maximizing served incidents then minimizing total time
//   - "greedy":  Nearest available ambulance-incident pair iteratively
DispatchResult assign_ambulances(const Graph& g,
                                 const std::vector<int>& ambulance_nodes,
                                 const std::vector<int>& incident_nodes,
                                 const std::string& algorithm,
                                 const std::string& strategy,
                                 double v_max_kmh,
                                 double world_size_km);
