// DStarLite.cpp — Incremental D* Lite (Koenig & Likhachev, 2002).
//
// Searches BACKWARD from goal (dst) to start (src) so that edge weight
// changes (congestion or road closures) ahead of the vehicle only invalidate
// affected upstream vertices rather than recomputing the entire search tree.
//
// State per vertex u:
//   g[u]   : current best-known travel time from u to goal
//   rhs[u] : one-step lookahead min_{v in Succ(u)} (w_eff(u, v) + g[v])
//   key(u) : [min(g[u], rhs[u]) + h(start, u) + k_m,  min(g[u], rhs[u])]
//
// Time complexity:
//   - Initial solve: O((V + E) log V)
//   - Incremental replan: proportional to the number of vertices whose
//     g/rhs values change due to modified edges.
// Space complexity: O(V + E)

#include "Algorithms.hpp"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <limits>
#include <string>
#include <unordered_set>
#include <vector>

namespace {
constexpr double DSTAR_EPS = 1e-9;

bool approxEqual(double a, double b) {
    if (std::isinf(a) && std::isinf(b)) return true;
    if (std::isinf(a) || std::isinf(b)) return false;
    return std::abs(a - b) <= DSTAR_EPS * std::max(1.0, std::max(std::abs(a), std::abs(b)));
}
} // namespace

bool DStarLitePlanner::Key::operator<(const Key& o) const {
    if (!approxEqual(k1, o.k1)) return k1 < o.k1;
    if (!approxEqual(k2, o.k2)) return k2 < o.k2;
    return false;
}

DStarLitePlanner::DStarLitePlanner(const Graph& g, int src, int dst,
                                   double v_max_kmh, double world_size_km)
    : graph_(&g),
      start_(src),
      last_start_(src),
      goal_(dst),
      v_max_kmh_(v_max_kmh),
      world_size_km_(world_size_km) {
    const int n = g.nodeCount();
    if (n == 0) {
        init_error_ = "Graph is empty; source or destination node index is invalid.";
        return;
    }
    if (!g.isValidNode(src) || !g.isValidNode(dst)) {
        init_error_ = "Source or destination node index is out of range [0, " +
                      std::to_string(n - 1) + "].";
        return;
    }
    if (!std::isfinite(v_max_kmh) || v_max_kmh <= 0.0) {
        init_error_ = "v_max_kmh must be finite and > 0.";
        return;
    }
    if (!std::isfinite(world_size_km) || world_size_km <= 0.0) {
        init_error_ = "world_size_km must be finite and > 0.";
        return;
    }

    g_val_.assign(n, INF_WEIGHT);
    rhs_.assign(n, INF_WEIGHT);
    key_version_.assign(n, 0);
    in_open_.assign(n, false);
    valid_init_ = true;
}

double DStarLitePlanner::heuristic(int u, int v) const {
    return graph_->euclideanDistKm(u, v, world_size_km_) / v_max_kmh_ * 60.0;
}

DStarLitePlanner::Key DStarLitePlanner::calculateKey(int u) const {
    double m = std::min(g_val_[u], rhs_[u]);
    if (m >= INF_WEIGHT) return {INF_WEIGHT, INF_WEIGHT};
    return {m + heuristic(start_, u) + k_m_, m};
}

void DStarLitePlanner::insertOrUpdateOpen(int u, const Key& k, int& op_count, size_t& max_pq) {
    in_open_[u] = true;
    key_version_[u]++;
    pq_.push({k, u, key_version_[u]});
    op_count++;
    if (pq_.size() > max_pq) max_pq = pq_.size();
}

void DStarLitePlanner::removeFromOpen(int u) {
    if (in_open_[u]) {
        in_open_[u] = false;
        key_version_[u]++;
    }
}

void DStarLitePlanner::pruneStaleTop() {
    while (!pq_.empty()) {
        const HeapEntry& top = pq_.top();
        if (in_open_[top.node] && top.version == key_version_[top.node]) break;
        pq_.pop();
    }
}

void DStarLitePlanner::updateVertex(int u, int& op_count, size_t& max_pq) {
    if (u != goal_) {
        double best = INF_WEIGHT;
        for (const AdjEdge& ae : graph_->neighbors(u)) {
            double w = graph_->effectiveWeight(ae.edge_idx);
            if (w >= INF_WEIGHT || g_val_[ae.target] >= INF_WEIGHT) continue;
            best = std::min(best, w + g_val_[ae.target]);
        }
        rhs_[u] = best;
    }

    removeFromOpen(u);
    if (!approxEqual(g_val_[u], rhs_[u])) {
        insertOrUpdateOpen(u, calculateKey(u), op_count, max_pq);
    }
}

void DStarLitePlanner::computeShortestPath(int& visited, int& expanded,
                                           int& op_count, size_t& max_pq) {
    while (true) {
        pruneStaleTop();
        if (pq_.empty()) break;

        Key k_start = calculateKey(start_);
        HeapEntry top = pq_.top();
        bool start_inconsistent = !approxEqual(rhs_[start_], g_val_[start_]);
        if (!(top.key < k_start) && !start_inconsistent) break;

        pq_.pop();
        op_count++;
        expanded++;

        int u = top.node;
        in_open_[u] = false;
        Key k_old = top.key;
        Key k_new = calculateKey(u);

        if (k_old < k_new) {
            insertOrUpdateOpen(u, k_new, op_count, max_pq);
        } else if (g_val_[u] > rhs_[u] && !approxEqual(g_val_[u], rhs_[u])) {
            g_val_[u] = rhs_[u];
            visited++;
            for (const AdjEdge& pe : graph_->predecessors(u)) {
                updateVertex(pe.target, op_count, max_pq);
            }
        } else {
            g_val_[u] = INF_WEIGHT;
            visited++;
            updateVertex(u, op_count, max_pq);
            for (const AdjEdge& pe : graph_->predecessors(u)) {
                updateVertex(pe.target, op_count, max_pq);
            }
        }
    }
}

AlgorithmResult DStarLitePlanner::buildResult(double elapsed_ms, int visited, int expanded,
                                              int op_count, size_t max_pq) const {
    AlgorithmResult res;
    res.algorithm = "dstar_lite";
    res.execution_time_ms = elapsed_ms;
    res.visited_nodes = visited;
    res.expanded_nodes = expanded;
    res.operation_count = op_count;

    const int n = graph_->nodeCount();
    res.memory_bytes =
        static_cast<long long>(n) *
            static_cast<long long>(2 * sizeof(double) + sizeof(int) + sizeof(bool)) +
        static_cast<long long>(max_pq) * static_cast<long long>(sizeof(HeapEntry));

    if (start_ == goal_) {
        res.success = true;
        res.path = {start_};
        res.total_cost = 0.0;
        res.path_distance_km = 0.0;
        return res;
    }

    if (g_val_[start_] >= INF_WEIGHT) {
        res.success = false;
        res.error = "No path from node " + std::to_string(start_) +
                    " to node " + std::to_string(goal_) +
                    " (graph disconnected or all paths blocked).";
        return res;
    }

    // Reconstruct path greedily from start_ to goal_ avoiding zero-weight cycles.
    std::vector<int> path = {start_};
    std::vector<bool> on_path(n, false);
    on_path[start_] = true;

    double total_cost = 0.0;
    double total_km = 0.0;
    int cur = start_;

    while (cur != goal_) {
        int best_next = -1;
        int best_edge = -1;
        double best_score = INF_WEIGHT;
        double best_next_g = INF_WEIGHT;
        double best_edge_w = INF_WEIGHT;

        for (const AdjEdge& ae : graph_->neighbors(cur)) {
            if (on_path[ae.target]) continue;
            double w = graph_->effectiveWeight(ae.edge_idx);
            if (w >= INF_WEIGHT || g_val_[ae.target] >= INF_WEIGHT) continue;
            double score = w + g_val_[ae.target];
            if (score + DSTAR_EPS < best_score ||
                (approxEqual(score, best_score) && g_val_[ae.target] < best_next_g)) {
                best_score = score;
                best_next_g = g_val_[ae.target];
                best_next = ae.target;
                best_edge = ae.edge_idx;
                best_edge_w = w;
            }
        }

        if (best_next == -1 || path.size() > static_cast<size_t>(n)) {
            res.success = false;
            res.error = "D* Lite path extraction failed (unreachable or disconnected).";
            return res;
        }

        total_cost += best_edge_w;
        total_km += graph_->getEdge(best_edge).distance_km;
        on_path[best_next] = true;
        path.push_back(best_next);
        cur = best_next;
    }

    res.success = true;
    res.path = std::move(path);
    res.total_cost = total_cost;
    res.path_distance_km = total_km;
    return res;
}

AlgorithmResult DStarLitePlanner::solveInitial() {
    auto t0 = std::chrono::high_resolution_clock::now();
    if (!valid_init_) {
        AlgorithmResult err;
        err.algorithm = "dstar_lite";
        err.success = false;
        err.error = init_error_;
        auto t1 = std::chrono::high_resolution_clock::now();
        err.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return err;
    }

    if (start_ == goal_) {
        auto t1 = std::chrono::high_resolution_clock::now();
        double ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return buildResult(ms, 1, 1, 0, 0);
    }

    int visited = 0;
    int expanded = 0;
    int op_count = 0;
    size_t max_pq = 0;

    rhs_[goal_] = 0.0;
    insertOrUpdateOpen(goal_, calculateKey(goal_), op_count, max_pq);
    computeShortestPath(visited, expanded, op_count, max_pq);

    auto t1 = std::chrono::high_resolution_clock::now();
    double ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
    return buildResult(ms, visited, expanded, op_count, max_pq);
}

AlgorithmResult DStarLitePlanner::replan(Graph& g, const std::vector<EdgeTrafficDelta>& deltas) {
    auto t0 = std::chrono::high_resolution_clock::now();
    if (!valid_init_) {
        AlgorithmResult err;
        err.algorithm = "dstar_lite";
        err.success = false;
        err.error = init_error_;
        auto t1 = std::chrono::high_resolution_clock::now();
        err.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return err;
    }

    graph_ = &g;
    int visited = 0;
    int expanded = 0;
    int op_count = 0;
    size_t max_pq = pq_.size();

    k_m_ += heuristic(last_start_, start_);
    last_start_ = start_;

    std::unordered_set<int> affected_sources;
    for (const EdgeTrafficDelta& d : deltas) {
        if (d.internal_edge_idx < 0 || d.internal_edge_idx >= g.edgeCount()) continue;
        g.setEdgeCongestion(d.internal_edge_idx, d.new_congestion_multiplier);
        g.setEdgeBlocked(d.internal_edge_idx, d.new_blocked);
        affected_sources.insert(g.getEdge(d.internal_edge_idx).source);
    }

    for (int u : affected_sources) {
        updateVertex(u, op_count, max_pq);
    }

    computeShortestPath(visited, expanded, op_count, max_pq);

    auto t1 = std::chrono::high_resolution_clock::now();
    double ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
    return buildResult(ms, visited, expanded, op_count, max_pq);
}

AlgorithmResult dstar_lite(const Graph& g, int src, int dst,
                           double v_max_kmh, double world_size_km) {
    DStarLitePlanner planner(g, src, dst, v_max_kmh, world_size_km);
    return planner.solveInitial();
}
