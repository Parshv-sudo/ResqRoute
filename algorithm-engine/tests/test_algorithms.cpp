// test_algorithms.cpp — Unit tests + cross-validation for all four algorithms.
// No external test framework: a minimal inline harness is used.
//
// Covers every required edge case:
//   1. Direct path (1-hop)
//   2. Multiple alternative paths (diamond + parallel edges with differing weights)
//   3. Disconnected graph (2-component undirected + directed unreachable)
//   4. Blocked edges (rerouting, total block, restore)
//   5. source == destination
//   6. Zero-weight edges (colocated nodes, travel_time_min == 0.0)
//   7. Invalid source / destination (negative, out of bounds, empty graph)
//   8. Differing weights (BFS fewer-hop slower path vs weighted optimal path)
//   9. Floyd-Warshall node limit enforcement
//  10. Cross-validation on random graphs (Dijkstra == A* == Floyd-Warshall)

#include "Graph.hpp"
#include "Algorithms.hpp"
#include "Metrics.hpp"

#include <iostream>
#include <cmath>
#include <random>
#include <string>
#include <vector>

// ─────────────────── Minimal test harness ────────────────────────────────────

static int g_tests_run    = 0;
static int g_tests_passed = 0;

#define CHECK(cond, name) do { \
    ++g_tests_run; \
    if (cond) { ++g_tests_passed; std::cout << "[PASS] " << (name) << "\n"; } \
    else       { std::cout << "[FAIL] " << (name) << "\n"; } \
} while(0)

#define CHECK_EQ(a, b, eps, name) \
    CHECK(std::abs(static_cast<double>(a) - static_cast<double>(b)) < (eps), name)

// ─────────────────── Test-graph factory ──────────────────────────────────────

// Standard 6-node test graph:
//   world_size_km = 10.0,  v_max_kmh = 100.0
//   Nodes:
//     0:(0.0,0.0)  1:(0.5,0.0)  2:(1.0,0.0)
//     3:(0.0,1.0)  4:(0.5,1.0)  5:(1.0,1.0)
//   Edges (internal indices):
//     idx 0: 0→1  5.0km  50kmh   6.0 min
//     idx 1: 0→3 10.0km 100kmh   6.0 min
//     idx 2: 1→2  5.0km  50kmh   6.0 min
//     idx 3: 1→4 10.0km  50kmh  12.0 min
//     idx 4: 2→5 10.0km  50kmh  12.0 min
//     idx 5: 3→4  5.0km 100kmh   3.0 min
//     idx 6: 4→5  5.0km 100kmh   3.0 min
//   Optimal path 0→5: 0→3→4→5 = 12.0 min (3 hops, 20.0 km).
static Graph buildTestGraph() {
    Graph g;
    g.addNode({0, 0.0, 0.0, "N-0"});
    g.addNode({1, 0.5, 0.0, "N-1"});
    g.addNode({2, 1.0, 0.0, "N-2"});
    g.addNode({3, 0.0, 1.0, "N-3"});
    g.addNode({4, 0.5, 1.0, "N-4"});
    g.addNode({5, 1.0, 1.0, "N-5"});

    g.addEdge({0, 0, 1,  5.0,  50.0,  6.0, 1.0, false}); // idx 0
    g.addEdge({1, 0, 3, 10.0, 100.0,  6.0, 1.0, false}); // idx 1
    g.addEdge({2, 1, 2,  5.0,  50.0,  6.0, 1.0, false}); // idx 2
    g.addEdge({3, 1, 4, 10.0,  50.0, 12.0, 1.0, false}); // idx 3
    g.addEdge({4, 2, 5, 10.0,  50.0, 12.0, 1.0, false}); // idx 4
    g.addEdge({5, 3, 4,  5.0, 100.0,  3.0, 1.0, false}); // idx 5
    g.addEdge({6, 4, 5,  5.0, 100.0,  3.0, 1.0, false}); // idx 6
    return g;
}

// Validate that a path is a contiguous sequence of unblocked edges from src to dst.
static bool isValidPath(const Graph& g, const std::vector<int>& path, int src, int dst) {
    if (path.empty() || path.front() != src || path.back() != dst) return false;
    for (int i = 0; i + 1 < static_cast<int>(path.size()); i++) {
        bool found = false;
        for (const AdjEdge& ae : g.neighbors(path[i])) {
            if (ae.target == path[i+1] &&
                g.effectiveWeight(ae.edge_idx) < INF_WEIGHT) {
                found = true; break;
            }
        }
        if (!found) return false;
    }
    return true;
}

// Compute the minimum possible travel-time cost of a node path in graph g.
static double computePathCost(const Graph& g, const std::vector<int>& path) {
    double total = 0.0;
    for (int i = 0; i + 1 < static_cast<int>(path.size()); i++) {
        double best = INF_WEIGHT;
        for (const AdjEdge& ae : g.neighbors(path[i])) {
            if (ae.target == path[i+1]) {
                best = std::min(best, g.effectiveWeight(ae.edge_idx));
            }
        }
        total += best;
    }
    return total;
}

// ─────────────────── Tests ───────────────────────────────────────────────────

static void testBasicAlgorithms() {
    Graph g = buildTestGraph();

    auto rd = dijkstra(g, 0, 5);
    CHECK(rd.success,                         "dijkstra: success on reachable pair");
    CHECK_EQ(rd.total_cost.value_or(-1), 12.0, 1e-6, "dijkstra: optimal cost = 12.0 min");
    CHECK_EQ(rd.path_distance_km.value_or(-1), 20.0, 1e-6, "dijkstra: distance = 20.0 km");
    CHECK(isValidPath(g, rd.path, 0, 5),      "dijkstra: path is edge-contiguous");
    CHECK(rd.visited_nodes > 0 && rd.expanded_nodes > 0 && rd.operation_count > 0,
                                              "dijkstra: counters > 0");
    CHECK(!rd.error.has_value(),              "dijkstra: no error on success");

    auto ra = astar(g, 0, 5, 100.0, 10.0);
    CHECK(ra.success,                         "astar: success on reachable pair");
    CHECK_EQ(ra.total_cost.value_or(-1), 12.0, 1e-6, "astar: optimal cost = 12.0 min");
    CHECK_EQ(ra.path_distance_km.value_or(-1), 20.0, 1e-6, "astar: distance = 20.0 km");
    CHECK(isValidPath(g, ra.path, 0, 5),      "astar: path is edge-contiguous");
    CHECK(!ra.error.has_value(),              "astar: no error on success");

    auto rf = floyd_warshall(g, 0, 5);
    CHECK(rf.success,                         "fw: success on reachable pair");
    CHECK_EQ(rf.total_cost.value_or(-1), 12.0, 1e-6, "fw: optimal cost = 12.0 min");
    CHECK_EQ(rf.path_distance_km.value_or(-1), 20.0, 1e-6, "fw: distance = 20.0 km");
    CHECK(isValidPath(g, rf.path, 0, 5),      "fw: path is edge-contiguous");
    CHECK(!rf.error.has_value(),              "fw: no error on success");

    auto rb = bfs(g, 0, 5);
    CHECK(rb.success,                         "bfs: success on reachable pair");
    CHECK(isValidPath(g, rb.path, 0, 5),      "bfs: path is edge-contiguous");
    CHECK(rb.path.size() == 4,                "bfs: path has 4 nodes (3 hops = minimum)");
    CHECK(rb.total_cost.has_value(),          "bfs: total_cost reported");
    CHECK(!rb.error.has_value(),              "bfs: no error on success");
}

static void testDirectPath() {
    Graph g;
    g.addNode({0, 0.0, 0.0, "A"});
    g.addNode({1, 0.4, 0.0, "B"});
    g.addNode({2, 0.2, 0.3, "C"});

    // Direct fast road 0→1 (4 km @ 80 km/h = 3.0 min) vs detour 0→2→1 (5+5 min = 10 min)
    g.addEdge({0, 0, 1, 4.0, 80.0, 3.0, 1.0, false});
    g.addEdge({1, 0, 2, 3.6, 43.2, 5.0, 1.0, false});
    g.addEdge({2, 2, 1, 3.6, 43.2, 5.0, 1.0, false});

    auto rd = dijkstra(g, 0, 1);
    auto ra = astar(g, 0, 1, 80.0, 10.0);
    auto rf = floyd_warshall(g, 0, 1);
    auto rb = bfs(g, 0, 1);

    std::vector<int> expected = {0, 1};
    CHECK(rd.success && rd.path == expected, "direct path: dijkstra chooses [0,1]");
    CHECK(ra.success && ra.path == expected, "direct path: astar chooses [0,1]");
    CHECK(rf.success && rf.path == expected, "direct path: fw chooses [0,1]");
    CHECK(rb.success && rb.path == expected, "direct path: bfs chooses [0,1]");
    CHECK_EQ(rd.total_cost.value_or(-1), 3.0, 1e-6, "direct path: cost = 3.0 min");
}

static void testMultipleAlternativeAndParallelPaths() {
    // Tests:
    //  1. Multiple alternative routes where a slower direct edge loses to a fast 2-hop edge
    //  2. Parallel edges between same (u,v) with differing weights and distances
    Graph g;
    g.addNode({0, 0.0, 0.0, "N-0"});
    g.addNode({1, 0.5, 0.0, "N-1"});
    g.addNode({2, 1.0, 0.0, "N-2"});

    // Parallel edges 0→1: slow/long (10 km, 20 km/h, 30 min) and fast/short (5 km, 100 km/h, 3 min)
    g.addEdge({0, 0, 1, 10.0,  20.0, 30.0, 1.0, false});
    g.addEdge({1, 0, 1,  5.0, 100.0,  3.0, 1.0, false});
    g.addEdge({2, 1, 2,  5.0, 100.0,  3.0, 1.0, false});
    // Direct slow highway/congested link 0→2 (1 hop, 10 km, 24 km/h, 25 min)
    g.addEdge({3, 0, 2, 10.0,  24.0, 25.0, 1.0, false});

    auto rd = dijkstra(g, 0, 2);
    auto ra = astar(g, 0, 2, 100.0, 10.0);
    auto rf = floyd_warshall(g, 0, 2);
    auto rb = bfs(g, 0, 2);

    // Weighted optimal: 0→1→2 = 3 + 3 = 6.0 min, 10.0 km
    CHECK(rd.success && rd.path == std::vector<int>({0, 1, 2}), "alt paths: dijkstra takes 2-hop fast path");
    CHECK_EQ(rd.total_cost.value_or(-1), 6.0, 1e-6,  "alt paths: dijkstra cost = 6.0");
    CHECK_EQ(rd.path_distance_km.value_or(-1), 10.0, 1e-6, "parallel edge: dijkstra distance = 10.0 km");

    CHECK(ra.success && ra.path == std::vector<int>({0, 1, 2}), "alt paths: astar takes 2-hop fast path");
    CHECK_EQ(ra.total_cost.value_or(-1), 6.0, 1e-6,  "alt paths: astar cost = 6.0");

    CHECK(rf.success && rf.path == std::vector<int>({0, 1, 2}), "alt paths: fw takes 2-hop fast path");
    CHECK_EQ(rf.total_cost.value_or(-1), 6.0, 1e-6,  "alt paths: fw cost = 6.0");
    CHECK_EQ(rf.path_distance_km.value_or(-1), 10.0, 1e-6, "parallel edge: fw picks min-weight edge distance = 10.0 km");

    // Differing weights / BFS baseline caveat:
    // BFS chooses the 1-hop path [0, 2] whose travel time is 25.0 min (> 6.0 min optimal!)
    CHECK(rb.success && rb.path == std::vector<int>({0, 2}), "differing weights: bfs picks min-hop [0,2]");
    CHECK_EQ(rb.total_cost.value_or(-1), 25.0, 1e-6, "differing weights: bfs suboptimal cost = 25.0 > 6.0");
}

static void testZeroWeightEdges() {
    // Two colocated nodes (distance=0, travel_time=0) bridged between normal roads.
    // Colocated nodes ensure h(n) remains admissible and consistent.
    Graph g;
    g.addNode({0, 0.0, 0.0, "N-0"});
    g.addNode({1, 0.5, 0.0, "N-1a"});
    g.addNode({2, 0.5, 0.0, "N-1b"}); // colocated with N-1a
    g.addNode({3, 1.0, 0.0, "N-2"});

    g.addEdge({0, 0, 1, 5.0,  60.0, 5.0, 1.0, false});
    g.addEdge({1, 1, 2, 0.0, 100.0, 0.0, 1.0, false}); // zero-weight edge
    g.addEdge({2, 2, 3, 5.0, 100.0, 3.0, 1.0, false});

    auto rd = dijkstra(g, 0, 3);
    auto ra = astar(g, 0, 3, 100.0, 10.0);
    auto rf = floyd_warshall(g, 0, 3);
    auto rb = bfs(g, 0, 3);

    std::vector<int> expected = {0, 1, 2, 3};
    CHECK(rd.success && rd.path == expected, "zero-weight dijkstra: path [0,1,2,3]");
    CHECK_EQ(rd.total_cost.value_or(-1), 8.0, 1e-6, "zero-weight dijkstra: cost = 8.0");
    CHECK(ra.success && ra.path == expected, "zero-weight astar: path [0,1,2,3]");
    CHECK_EQ(ra.total_cost.value_or(-1), 8.0, 1e-6, "zero-weight astar: cost = 8.0");
    CHECK(rf.success && rf.path == expected, "zero-weight fw: path [0,1,2,3]");
    CHECK_EQ(rf.total_cost.value_or(-1), 8.0, 1e-6, "zero-weight fw: cost = 8.0");
    CHECK(rb.success && rb.path == expected, "zero-weight bfs: path [0,1,2,3]");
}

static void testDisconnectedGraph() {
    // True 2-component undirected/bidirectional disconnected graph: {0,1} and {2,3}
    Graph g;
    g.addNode({0, 0.0, 0.0, "A0"});
    g.addNode({1, 0.2, 0.0, "A1"});
    g.addNode({2, 0.8, 1.0, "B0"});
    g.addNode({3, 1.0, 1.0, "B1"});

    g.addEdge({0, 0, 1, 2.0, 60.0, 2.0, 1.0, false});
    g.addEdge({1, 1, 0, 2.0, 60.0, 2.0, 1.0, false});
    g.addEdge({2, 2, 3, 2.0, 60.0, 2.0, 1.0, false});
    g.addEdge({3, 3, 2, 2.0, 60.0, 2.0, 1.0, false});

    auto rd = dijkstra(g, 0, 3);
    auto ra = astar(g, 0, 3, 60.0, 10.0);
    auto rf = floyd_warshall(g, 0, 3);
    auto rb = bfs(g, 0, 3);

    CHECK(!rd.success && rd.error.has_value() && rd.path.empty(), "disconnected dijkstra: success=false");
    CHECK(!ra.success && ra.error.has_value() && ra.path.empty(), "disconnected astar: success=false");
    CHECK(!rf.success && rf.error.has_value() && rf.path.empty(), "disconnected fw: success=false");
    CHECK(!rb.success && rb.error.has_value() && rb.path.empty(), "disconnected bfs: success=false");

    // Directed unreachable check on standard test graph (5 -> 0 has no reverse edge)
    Graph dg = buildTestGraph();
    CHECK(!dijkstra(dg, 5, 0).success, "directed unreachable dijkstra: success=false");
}

static void testSourceEqualsDestination() {
    Graph g = buildTestGraph();

    auto rd = dijkstra(g, 3, 3);
    CHECK(rd.success,                       "src==dst dijkstra: success");
    CHECK_EQ(rd.total_cost.value_or(-1), 0.0, 1e-9, "src==dst dijkstra: cost=0");
    CHECK(rd.path == std::vector<int>({3}), "src==dst dijkstra: path is [src]");

    auto ra = astar(g, 3, 3, 100.0, 10.0);
    CHECK(ra.success,                       "src==dst astar: success");
    CHECK_EQ(ra.total_cost.value_or(-1), 0.0, 1e-9, "src==dst astar: cost=0");

    auto rf = floyd_warshall(g, 3, 3);
    CHECK(rf.success,                       "src==dst fw: success");
    CHECK_EQ(rf.total_cost.value_or(-1), 0.0, 1e-9, "src==dst fw: cost=0");

    auto rb = bfs(g, 3, 3);
    CHECK(rb.success,                       "src==dst bfs: success");
    CHECK_EQ(rb.total_cost.value_or(-1), 0.0, 1e-9, "src==dst bfs: cost=0");
}

static void testBlockedEdges() {
    Graph g = buildTestGraph();

    // Block 0→3 (idx 1). Optimal remaining path is 0→1→4→5 = 6+12+3 = 21.0 min.
    g.setEdgeBlocked(1, true);

    auto rd = dijkstra(g, 0, 5);
    auto ra = astar(g, 0, 5, 100.0, 10.0);
    auto rf = floyd_warshall(g, 0, 5);
    auto rb = bfs(g, 0, 5);

    CHECK(rd.success, "blocked edge dijkstra: reroutes");
    CHECK_EQ(rd.total_cost.value_or(-1), 21.0, 1e-6, "blocked edge dijkstra: cost = 21.0");
    CHECK(isValidPath(g, rd.path, 0, 5), "blocked edge dijkstra: path valid");
    CHECK(ra.success, "blocked edge astar: reroutes");
    CHECK_EQ(ra.total_cost.value_or(-1), 21.0, 1e-6, "blocked edge astar: cost = 21.0");
    CHECK(rf.success, "blocked edge fw: reroutes");
    CHECK_EQ(rf.total_cost.value_or(-1), 21.0, 1e-6, "blocked edge fw: cost = 21.0");
    CHECK(rb.success && isValidPath(g, rb.path, 0, 5), "blocked edge bfs: skips blocked edge");

    // Block all outgoing edges from node 0 → unreachable
    g.setEdgeBlocked(0, true);
    CHECK(!dijkstra(g, 0, 5).success,       "all-blocked dijkstra: success=false");
    CHECK(!astar(g, 0, 5, 100.0, 10.0).success, "all-blocked astar: success=false");
    CHECK(!floyd_warshall(g, 0, 5).success, "all-blocked fw: success=false");
    CHECK(!bfs(g, 0, 5).success,            "all-blocked bfs: success=false");

    // Restore both edges
    g.setEdgeBlocked(0, false);
    g.setEdgeBlocked(1, false);
    auto rd3 = dijkstra(g, 0, 5);
    CHECK(rd3.success, "restore blocked edge: path found again");
    CHECK_EQ(rd3.total_cost.value_or(-1), 12.0, 1e-6, "restore blocked edge: cost back to 12.0");
}

static void testCongestion() {
    Graph g = buildTestGraph();

    // Heavy congestion on 0→3 (idx 1): 10x -> 60 min. Optimal shifts to 0→1→4→5 (21 min).
    g.setEdgeCongestion(1, 10.0);

    auto rd = dijkstra(g, 0, 5);
    auto ra = astar(g, 0, 5, 100.0, 10.0);
    auto rf = floyd_warshall(g, 0, 5);

    CHECK(rd.success && ra.success && rf.success, "congestion: all weighted algos succeed");
    CHECK_EQ(rd.total_cost.value_or(-1), 21.0, 1e-6, "congestion dijkstra: cost = 21.0");
    CHECK_EQ(ra.total_cost.value_or(-1), 21.0, 1e-6, "congestion astar: cost = 21.0");
    CHECK_EQ(rf.total_cost.value_or(-1), 21.0, 1e-6, "congestion fw: cost = 21.0");

    g.setEdgeCongestion(1, 1.0);
}

static void testInvalidNodes() {
    Graph g = buildTestGraph();
    CHECK(!dijkstra(g, -1, 5).success,          "invalid src dijkstra: success=false");
    CHECK(!dijkstra(g, 0, 100).success,         "invalid dst dijkstra: success=false");
    CHECK(!astar(g, 0, 999, 100.0, 10.0).success, "invalid dst astar: success=false");
    CHECK(!astar(g, 0, 5, -10.0, 10.0).success, "invalid v_max astar: success=false");
    CHECK(!floyd_warshall(g, 0, 999).success,   "invalid dst fw: success=false");
    CHECK(!bfs(g, -5, 5).success,               "invalid src bfs: success=false");

    Graph empty;
    CHECK(!dijkstra(empty, 0, 0).success,       "empty graph dijkstra: success=false");
    CHECK(!astar(empty, 0, 0, 100.0, 10.0).success, "empty graph astar: success=false");
    CHECK(!bfs(empty, 0, 0).success,            "empty graph bfs: success=false");
    CHECK(!floyd_warshall(empty, 0, 0).success, "empty graph fw: success=false");
}

static void testFloydWarshallNodeLimit() {
    Graph big = generateBenchmarkGraph(301, 1);
    auto r = floyd_warshall(big, 0, 300, 300);
    CHECK(!r.success,          "fw node-limit: success=false for 301-node graph");
    CHECK(r.error.has_value(), "fw node-limit: error message set");
    CHECK(r.error.value_or("").find("node limit") != std::string::npos,
          "fw node-limit: error mentions 'node limit'");

    Graph exact = generateBenchmarkGraph(300, 1);
    auto re = floyd_warshall(exact, 0, 299, 300);
    CHECK(re.success, "fw node-limit: 300-node graph within limit succeeds");
}

static void testCrossValidationRandomGraphs() {
    bool all_agree = true;
    int  checked_pairs = 0;

    // Cross-check Dijkstra, A*, and Floyd-Warshall across multiple sizes, seeds,
    // random congestion multipliers, and random blocked edges.
    for (int sz : {20, 50, 100}) {
        for (int seed : {42, 123, 999}) {
            Graph bg = generateBenchmarkGraph(sz, seed);
            std::mt19937 rng(static_cast<uint32_t>(seed + sz));

            // Apply random congestion on ~10% of edges and block ~5% of edges
            for (int e = 0; e < bg.edgeCount(); e++) {
                if (rng() % 20 == 0) bg.setEdgeBlocked(e, true);
                else if (rng() % 10 == 0) bg.setEdgeCongestion(e, 1.5 + (rng() % 30) * 0.1);
            }

            std::uniform_int_distribution<int> nd(0, sz - 1);
            for (int k = 0; k < 5; k++) {
                int s = nd(rng), dt = nd(rng);
                auto rd = dijkstra(bg, s, dt);
                auto ra = astar(bg, s, dt, 110.0, 10.0);
                auto rf = floyd_warshall(bg, s, dt);
                auto rb = bfs(bg, s, dt);
                checked_pairs++;

                if (rd.success != ra.success || rd.success != rf.success || rd.success != rb.success) {
                    all_agree = false;
                    std::cout << "  [DETAIL] Reachability mismatch sz=" << sz
                              << " seed=" << seed << " (" << s << "," << dt << ")\n";
                    break;
                }
                if (rd.success) {
                    double cd = rd.total_cost.value();
                    double ca = ra.total_cost.value();
                    double cf = rf.total_cost.value();
                    if (std::abs(cd - ca) > 1e-4 || std::abs(cd - cf) > 1e-4 ||
                        std::abs(computePathCost(bg, rd.path) - cd) > 1e-4 ||
                        std::abs(computePathCost(bg, ra.path) - ca) > 1e-4 ||
                        std::abs(computePathCost(bg, rf.path) - cf) > 1e-4 ||
                        !isValidPath(bg, rd.path, s, dt) ||
                        !isValidPath(bg, ra.path, s, dt) ||
                        !isValidPath(bg, rf.path, s, dt)) {
                        all_agree = false;
                        std::cout << "  [DETAIL] Cost/path mismatch sz=" << sz
                                  << " seed=" << seed << " (" << s << "," << dt << "): "
                                  << "D=" << cd << " A=" << ca << " FW=" << cf << "\n";
                        break;
                    }
                    // BFS cost must be >= optimal weighted cost
                    if (rb.total_cost.value() + 1e-4 < cd) {
                        all_agree = false;
                        std::cout << "  [DETAIL] BFS beat optimal cost! BFS="
                                  << rb.total_cost.value() << " D=" << cd << "\n";
                        break;
                    }
                }
            }
        }
    }
    CHECK(all_agree && checked_pairs == 45,
          "cross-validation: 45 random queries across 9 random graphs (congestion + blocks) agree");
}

static void testBenchmarkGraphConnectivity() {
    for (int sz : {10, 50, 100, 500}) {
        Graph g = generateBenchmarkGraph(sz, 42);
        auto r = dijkstra(g, 0, sz - 1);
        CHECK(r.success, "benchmark graph connectivity (n=" + std::to_string(sz) + ")");
    }
}

static void testDStarLite() {
    // 1. Single-shot consistency on standard 6-node test graph
    Graph g = buildTestGraph();
    auto r = dstar_lite(g, 0, 5, 100.0, 10.0);
    CHECK(r.success, "dstar_lite: success on reachable pair");
    CHECK_EQ(r.total_cost.value_or(-1), 12.0, 1e-6, "dstar_lite: cost = 12.0 min");
    CHECK(isValidPath(g, r.path, 0, 5), "dstar_lite: path valid");

    // 2. Source == destination, unreachable, invalid nodes
    auto rs = dstar_lite(g, 3, 3, 100.0, 10.0);
    CHECK(rs.success && rs.path == std::vector<int>({3}) && std::abs(rs.total_cost.value_or(-1)) < 1e-9,
          "dstar_lite: src==dst cost=0");
    CHECK(!dstar_lite(g, 5, 0, 100.0, 10.0).success, "dstar_lite: unreachable returns false");
    CHECK(!dstar_lite(g, -1, 5, 100.0, 10.0).success, "dstar_lite: invalid src returns false");

    // 3. Incremental replanning across congestion, block, and restore on 100-node graph
    Graph bg = generateBenchmarkGraph(100, 42);
    DStarLitePlanner planner(bg, 0, 99, 110.0, 10.0);
    auto init_r = planner.solveInitial();
    auto dijk0  = dijkstra(bg, 0, 99);
    CHECK(init_r.success && dijk0.success, "dstar_lite 100-node: initial solve succeeds");
    CHECK_EQ(init_r.total_cost.value_or(-1), dijk0.total_cost.value_or(-2), 1e-5,
             "dstar_lite 100-node: initial cost matches Dijkstra");

    // Find first edge along the initial path and block it incrementally
    int first_eidx = -1;
    for (const AdjEdge& ae : bg.neighbors(init_r.path[0])) {
        if (ae.target == init_r.path[1]) { first_eidx = ae.edge_idx; break; }
    }
    CHECK(first_eidx >= 0, "dstar_lite: located first edge on path");

    auto rep1 = planner.replan(bg, {{first_eidx, 1.0, true}});
    auto dijk1 = dijkstra(bg, 0, 99);
    CHECK(rep1.success && dijk1.success, "dstar_lite replan after block: succeeds");
    CHECK_EQ(rep1.total_cost.value_or(-1), dijk1.total_cost.value_or(-2), 1e-5,
             "dstar_lite replan after block: matches fresh Dijkstra");
    CHECK(rep1.expanded_nodes <= init_r.expanded_nodes,
          "dstar_lite incremental replan expands <= initial nodes");

    // Restore edge incrementally -> cost recovers to dijk0
    auto rep2 = planner.replan(bg, {{first_eidx, 1.0, false}});
    CHECK(rep2.success, "dstar_lite replan after restore: succeeds");
    CHECK_EQ(rep2.total_cost.value_or(-1), dijk0.total_cost.value_or(-2), 1e-5,
             "dstar_lite replan after restore: matches original optimal cost");

    // Cross-validate D* Lite vs Dijkstra across 15 random queries with congestion & blocks
    Graph bg2 = generateBenchmarkGraph(50, 99);
    std::mt19937 rng(77);
    for (int e = 0; e < bg2.edgeCount(); e++) {
        if (rng() % 20 == 0) bg2.setEdgeBlocked(e, true);
        else if (rng() % 8 == 0) bg2.setEdgeCongestion(e, 2.5);
    }
    bool all_match = true;
    std::uniform_int_distribution<int> nd(0, 49);
    for (int k = 0; k < 15; k++) {
        int s = nd(rng), dt = nd(rng);
        auto rd = dijkstra(bg2, s, dt);
        auto rds = dstar_lite(bg2, s, dt, 110.0, 10.0);
        if (rd.success != rds.success) { all_match = false; break; }
        if (rd.success && std::abs(rd.total_cost.value() - rds.total_cost.value()) > 1e-4) {
            all_match = false; break;
        }
    }
    CHECK(all_match, "dstar_lite cross-validation: 15 random queries match Dijkstra");
}

static void testMultiAmbulanceDispatch() {
    // Classic greedy vs optimal bipartite matching counter-example:
    //   Ambulances at [0, 1], Incidents at [2, 3].
    //   0 -> 2 = 2 min,  0 -> 3 = 3 min
    //   1 -> 2 = 4 min,  1 -> 3 = 100 min
    //   Greedy picks (0->2 = 2) leaving (1->3 = 100) => total = 102 min!
    //   Optimal DP picks (0->3 = 3) + (1->2 = 4) => total = 7 min!
    Graph g;
    g.addNode({0, 0.0, 0.0, "Amb0"});
    g.addNode({1, 0.5, 0.0, "Amb1"});
    g.addNode({2, 0.2, 0.5, "Inc2"});
    g.addNode({3, 0.8, 0.5, "Inc3"});

    g.addEdge({0, 0, 2, 2.0,  60.0,   2.0, 1.0, false});
    g.addEdge({1, 0, 3, 3.0,  60.0,   3.0, 1.0, false});
    g.addEdge({2, 1, 2, 4.0,  60.0,   4.0, 1.0, false});
    g.addEdge({3, 1, 3, 10.0,  6.0, 100.0, 1.0, false});

    auto greedy_res = assign_ambulances(g, {0, 1}, {2, 3}, "dijkstra", "greedy", 60.0, 10.0);
    auto opt_res    = assign_ambulances(g, {0, 1}, {2, 3}, "dijkstra", "optimal", 60.0, 10.0);

    CHECK(greedy_res.success && opt_res.success, "dispatch: both greedy and optimal succeed");
    CHECK_EQ(greedy_res.total_response_time_min.value_or(-1), 102.0, 1e-6,
             "dispatch greedy: total = 102.0 min");
    CHECK_EQ(opt_res.total_response_time_min.value_or(-1), 7.0, 1e-6,
             "dispatch optimal Bitmask DP: beats greedy with total = 7.0 min");
    CHECK(opt_res.unassigned_incidents.empty(), "dispatch optimal: all incidents served");

    // Fewer ambulances than incidents (1 ambulance, 2 incidents) + unreachable check
    auto partial_res = assign_ambulances(g, {1}, {2, 3}, "astar", "optimal", 60.0, 10.0);
    CHECK(partial_res.success && partial_res.assignments.size() == 1 &&
          partial_res.unassigned_incidents.size() == 1,
          "dispatch partial fleet: assigns 1 and marks 1 unassigned");

    // Unreachable dispatch (incident at isolated node 4)
    g.addNode({4, 1.0, 1.0, "Isolated4"});
    auto unreach_res = assign_ambulances(g, {0}, {4}, "dstar_lite", "optimal", 60.0, 10.0);
    CHECK(!unreach_res.success && unreach_res.error.has_value(),
          "dispatch unreachable incident: returns success=false cleanly");
}

// ─────────────────────── main ────────────────────────────────────────────────

int main() {
    std::cout << "=== ResQRoute Algorithm Engine Tests ===\n\n";

    testBasicAlgorithms();
    std::cout << "\n";
    testDirectPath();
    std::cout << "\n";
    testMultipleAlternativeAndParallelPaths();
    std::cout << "\n";
    testZeroWeightEdges();
    std::cout << "\n";
    testDisconnectedGraph();
    std::cout << "\n";
    testSourceEqualsDestination();
    std::cout << "\n";
    testBlockedEdges();
    std::cout << "\n";
    testCongestion();
    std::cout << "\n";
    testInvalidNodes();
    std::cout << "\n";
    testFloydWarshallNodeLimit();
    std::cout << "\n";
    testCrossValidationRandomGraphs();
    std::cout << "\n";
    testBenchmarkGraphConnectivity();
    std::cout << "\n";
    testDStarLite();
    std::cout << "\n";
    testMultiAmbulanceDispatch();

    std::cout << "\n=== Results: " << g_tests_passed << " / " << g_tests_run
              << " tests passed ===\n";

    return (g_tests_passed == g_tests_run) ? 0 : 1;
}
