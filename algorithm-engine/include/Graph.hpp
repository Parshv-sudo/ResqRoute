#pragma once
// Graph.hpp — Adjacency-list city graph, directed, weighted (doubles).
// All edge weights are travel_time_min * congestion_multiplier (minutes).
// Blocked edges return INF_WEIGHT from effectiveWeight(); algorithms treat
// them as impassable.

#include "Metrics.hpp"   // for INF_WEIGHT
#include <vector>
#include <string>
#include <cmath>
#include <stdexcept>

// ─────────────────────────── Data types ──────────────────────────────────────

// A city intersection node.
struct NodeData {
    int         id;      // 0-based index; must equal the graph's node vector index
    double      x, y;   // normalised coordinates [0.0, 1.0]; scaled to km at runtime
    std::string label;  // e.g. "N-042"
};

// A directed road segment (edge).
struct EdgeData {
    int    id;                      // JSON edge id (informational only; internal storage uses vector index)
    int    source, target;          // node indices
    double distance_km;             // physical length
    double speed_kmh;               // base speed limit
    double travel_time_min;         // = (distance_km / speed_kmh) * 60; the base edge WEIGHT
    double congestion_multiplier;   // >= 1.0; default 1.0 (free-flow)
    bool   blocked;                 // true → impassable; effectiveWeight() returns INF_WEIGHT
};

// A lightweight adjacency-list entry stored per outgoing edge.
struct AdjEdge {
    int target;    // destination node
    int edge_idx;  // internal index into Graph::edges_ (use with Graph::getEdge / effectiveWeight)
};

// ─────────────────────────── Graph class ─────────────────────────────────────

class Graph {
public:
    // ── Mutation ──────────────────────────────────────────────────────────────
    // Add a node.  Nodes must be added in order: node.id must equal the
    // current nodeCount() (checked at runtime).
    void addNode(const NodeData& n);

    // Add a directed edge.  Returns the internal edge index used by AdjEdge.
    int addEdge(const EdgeData& e);

    // Mutate traffic state (called by backend-side traffic simulation tests).
    void setEdgeBlocked(int internal_idx, bool blocked);
    void setEdgeCongestion(int internal_idx, double multiplier);

    // ── Queries ──────────────────────────────────────────────────────────────
    int nodeCount() const { return static_cast<int>(nodes_.size()); }
    int edgeCount() const { return static_cast<int>(edges_.size()); }

    const NodeData& getNode(int id) const;
    const EdgeData& getEdge(int internal_idx) const;
    const std::vector<EdgeData>& edges() const { return edges_; }

    // Returns all outgoing edges from a node.
    const std::vector<AdjEdge>& neighbors(int node) const;

    // Returns all incoming edges (u -> node) stored with AdjEdge.target = u.
    // Used by backward search algorithms such as D* Lite.
    const std::vector<AdjEdge>& predecessors(int node) const;

    // Lookup internal edge index by JSON edge id (-1 if not found).
    int findEdgeById(int json_edge_id) const;

    // Effective travel-time weight of an edge:
    //   travel_time_min * congestion_multiplier, or INF_WEIGHT if blocked.
    double effectiveWeight(int internal_idx) const;

    // Euclidean straight-line distance in km between two nodes.
    // world_size_km is the km equivalent of a normalised-coordinate span of 1.0.
    // Used by A* to compute h(n) = euclideanDistKm(n, goal) / v_max_kmh * 60.
    double euclideanDistKm(int u, int v, double world_size_km) const;

    bool isValidNode(int id) const { return id >= 0 && id < nodeCount(); }

private:
    std::vector<NodeData>              nodes_;
    std::vector<EdgeData>              edges_;     // indexed by internal edge idx
    std::vector<std::vector<AdjEdge>>  adj_;       // adj_[node] = outgoing edges
    std::vector<std::vector<AdjEdge>>  rev_adj_;   // rev_adj_[node] = incoming edges (source, edge_idx)
};

// ─────────────────────── Benchmark graph factory ─────────────────────────────
// Generates a connected random city graph for self-contained benchmarking.
// Topology: square grid + ~10 % random extra edges, all bidirectional pairs.
// Called only by the C++ engine's benchmark mode; NOT by the route-compute path.
Graph generateBenchmarkGraph(int n, int seed);
