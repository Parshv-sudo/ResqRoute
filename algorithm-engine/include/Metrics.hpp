#pragma once
// Metrics.hpp — Frozen in Phase 0, implemented in Phase 1.
// AlgorithmResult mirrors contracts/engine_io.schema.json#/definitions/EngineResponse.
// All nullable fields use std::optional<T>.  Never fabricate values.

#include <vector>
#include <string>
#include <optional>
#include <limits>

// A sentinel for "unreachable" or "blocked" edge weights.
static constexpr double INF_WEIGHT = std::numeric_limits<double>::infinity();

struct AlgorithmResult {
    std::string  algorithm;          // "dijkstra" | "astar" | "bfs" | "floyd_warshall" | "dstar_lite"
    bool         success = false;

    // Path as ordered node IDs from source to destination.
    // Empty when success = false.
    std::vector<int> path;

    // Weighted cost in the edge-weight unit (minutes for the city graph).
    // null for a failed BFS route or on failure.
    std::optional<double> total_cost;

    // Physical sum of distance_km along the found path.
    // null on failure. For BFS, the backend sets is_baseline=true in the API layer.
    std::optional<double> path_distance_km;

    // Wall-clock time measured INSIDE the C++ algorithm, in milliseconds.
    double execution_time_ms = 0.0;

    // Nodes whose shortest distance was finalised (Dijkstra/A*: settled nodes;
    // BFS: discovered nodes; Floyd-Warshall: V; D* Lite: vertices made consistent).
    int visited_nodes  = 0;
    // Nodes popped from the priority queue / BFS queue (Floyd-Warshall: V).
    int expanded_nodes = 0;
    // Algorithm-specific counter:
    //   Dijkstra / A* / D* Lite → heap operations (pushes + pops)
    //   BFS                     → edges examined
    //   Floyd-Warshall          → DP cell updates (V^3 iterations)
    int operation_count = 0;

    // Estimated peak heap allocation in bytes.  null if not measured.
    std::optional<long long> memory_bytes;

    // Human-readable error on failure; null on success.
    std::optional<std::string> error;
};

struct DispatchAssignmentItem {
    int  ambulance_node = -1;
    int  incident_node  = -1;
    bool reachable      = false;
    std::vector<int> path;
    std::optional<double> total_cost;
    std::optional<double> path_distance_km;
};

struct DispatchResult {
    bool        success = false;
    std::string algorithm;
    std::string strategy;
    std::vector<DispatchAssignmentItem> assignments;
    std::vector<int> unassigned_incidents;
    std::optional<double> total_response_time_min;
    std::optional<double> max_response_time_min;
    double execution_time_ms = 0.0;
    std::optional<std::string> error;
};
