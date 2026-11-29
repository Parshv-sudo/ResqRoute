// Graph.cpp — Adjacency-list graph implementation.
// See Graph.hpp for interface documentation.

#include "Graph.hpp"
#include <stdexcept>
#include <cmath>
#include <random>
#include <algorithm>
#include <string>

// ─────────────────────────── Graph methods ───────────────────────────────────

void Graph::addNode(const NodeData& n) {
    if (n.id != static_cast<int>(nodes_.size())) {
        throw std::invalid_argument(
            "Node id " + std::to_string(n.id) +
            " must equal current node count " + std::to_string(nodes_.size()) +
            ". Nodes must be added in order.");
    }
    if (!std::isfinite(n.x) || !std::isfinite(n.y)) {
        throw std::invalid_argument("Node coordinates must be finite numbers.");
    }
    nodes_.push_back(n);
    adj_.emplace_back();       // empty outgoing adjacency list
    rev_adj_.emplace_back();   // empty incoming predecessor list
}

int Graph::addEdge(const EdgeData& e) {
    if (e.source < 0 || e.source >= nodeCount())
        throw std::out_of_range("Edge source " + std::to_string(e.source) + " is out of range.");
    if (e.target < 0 || e.target >= nodeCount())
        throw std::out_of_range("Edge target " + std::to_string(e.target) + " is out of range.");
    if (!std::isfinite(e.distance_km) || e.distance_km < 0.0)
        throw std::invalid_argument("Edge distance_km must be finite and >= 0.");
    if (!std::isfinite(e.speed_kmh) || e.speed_kmh <= 0.0)
        throw std::invalid_argument("Edge speed_kmh must be finite and > 0.");
    if (!std::isfinite(e.travel_time_min) || e.travel_time_min < 0.0)
        throw std::invalid_argument("Edge travel_time_min must be finite and >= 0.");
    if (!std::isfinite(e.congestion_multiplier) || e.congestion_multiplier < 1.0)
        throw std::invalid_argument("Edge congestion_multiplier must be finite and >= 1.0.");

    int internal_idx = static_cast<int>(edges_.size());
    edges_.push_back(e);
    adj_[e.source].push_back({e.target, internal_idx});
    rev_adj_[e.target].push_back({e.source, internal_idx});
    return internal_idx;
}

void Graph::setEdgeBlocked(int internal_idx, bool blocked) {
    if (internal_idx < 0 || internal_idx >= edgeCount())
        throw std::out_of_range("Edge internal_idx " + std::to_string(internal_idx) + " out of range.");
    edges_[internal_idx].blocked = blocked;
}

void Graph::setEdgeCongestion(int internal_idx, double multiplier) {
    if (internal_idx < 0 || internal_idx >= edgeCount())
        throw std::out_of_range("Edge internal_idx " + std::to_string(internal_idx) + " out of range.");
    if (!std::isfinite(multiplier) || multiplier < 1.0)
        throw std::invalid_argument("Congestion multiplier must be finite and >= 1.0.");
    edges_[internal_idx].congestion_multiplier = multiplier;
}

const NodeData& Graph::getNode(int id) const {
    if (id < 0 || id >= nodeCount())
        throw std::out_of_range("Node id " + std::to_string(id) + " out of range.");
    return nodes_[id];
}

const EdgeData& Graph::getEdge(int internal_idx) const {
    if (internal_idx < 0 || internal_idx >= edgeCount())
        throw std::out_of_range("Edge internal_idx " + std::to_string(internal_idx) + " out of range.");
    return edges_[internal_idx];
}

const std::vector<AdjEdge>& Graph::neighbors(int node) const {
    if (node < 0 || node >= nodeCount())
        throw std::out_of_range("Node " + std::to_string(node) + " out of range.");
    return adj_[node];
}

const std::vector<AdjEdge>& Graph::predecessors(int node) const {
    if (node < 0 || node >= nodeCount())
        throw std::out_of_range("Node " + std::to_string(node) + " out of range.");
    return rev_adj_[node];
}

int Graph::findEdgeById(int json_edge_id) const {
    for (int i = 0; i < static_cast<int>(edges_.size()); i++) {
        if (edges_[i].id == json_edge_id) return i;
    }
    return -1;
}

double Graph::effectiveWeight(int internal_idx) const {
    const EdgeData& e = edges_[internal_idx];
    if (e.blocked) return INF_WEIGHT;
    return e.travel_time_min * e.congestion_multiplier;
}

double Graph::euclideanDistKm(int u, int v, double world_size_km) const {
    const NodeData& nu = nodes_[u];
    const NodeData& nv = nodes_[v];
    double dx = (nv.x - nu.x) * world_size_km;
    double dy = (nv.y - nu.y) * world_size_km;
    return std::sqrt(dx * dx + dy * dy);
}

// ─────────────── Benchmark graph factory ─────────────────────────────────────
// Generates a connected city-like graph of n nodes for self-contained
// benchmarking.  Topology: rectangular grid + ~10 % random extra edges,
// all as directed pairs (bidirectional roads).
//
// world_size_km = 10.0: nodes live in a 10 km × 10 km area.
// Speed range: [30, 110] km/h, so v_max_kmh = 110.0 for all benchmark graphs.
Graph generateBenchmarkGraph(int n, int seed) {
    if (n < 2) throw std::invalid_argument("n must be >= 2 for benchmark graph.");

    std::mt19937 rng(static_cast<uint32_t>(seed));
    std::uniform_real_distribution<double> speed_dist(30.0, 110.0);

    // Grid dimensions: rows ≈ cols ≈ sqrt(n)
    int cols = static_cast<int>(std::ceil(std::sqrt(static_cast<double>(n))));
    int rows = (n + cols - 1) / cols;

    Graph g;
    const double WORLD_KM = 10.0;

    // Add nodes laid out in a rectangular grid
    for (int i = 0; i < n; i++) {
        NodeData nd;
        nd.id = i;
        int r = i / cols, c = i % cols;
        nd.x = (cols > 1) ? static_cast<double>(c) / (cols - 1) : 0.5;
        nd.y = (rows > 1) ? static_cast<double>(r) / (rows - 1) : 0.5;
        nd.label = "N-" + std::to_string(i);
        g.addNode(nd);
    }

    int json_id = 0;    // monotonic ID used for EdgeData.id (informational)

    // Helper: add a bidirectional edge pair (two directed edges)
    auto addBiEdge = [&](int u, int v) {
        double dx = (g.getNode(v).x - g.getNode(u).x) * WORLD_KM;
        double dy = (g.getNode(v).y - g.getNode(u).y) * WORLD_KM;
        double dist = std::sqrt(dx * dx + dy * dy);
        if (dist < 1e-6) dist = 1e-6;   // guard against zero-distance
        double speed = speed_dist(rng);
        double time  = (dist / speed) * 60.0;

        g.addEdge({json_id++, u, v, dist, speed, time, 1.0, false});
        g.addEdge({json_id++, v, u, dist, speed, time, 1.0, false});
    };

    // Grid edges (right and down neighbours)
    for (int i = 0; i < n; i++) {
        int r = i / cols, c = i % cols;
        if (c + 1 < cols && i + 1 < n) addBiEdge(i, i + 1);
        if (r + 1 < rows && i + cols < n) addBiEdge(i, i + cols);
    }

    // Random extra edges (~10 % of n, minimum 0)
    std::uniform_int_distribution<int> nd(0, n - 1);
    int extra = std::max(0, n / 10);
    for (int k = 0; k < extra; k++) {
        int u = nd(rng), v = nd(rng);
        if (u != v) addBiEdge(u, v);
    }

    return g;
}
