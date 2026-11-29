// main.cpp — C++ engine entry point.
// Reads one JSON object from stdin, runs the requested operation, writes
// one JSON object to stdout.  All diagnostic messages go to stderr.
//
// Two operation modes (determined by the "mode" field):
//   "benchmark" → BenchmarkRequest  (see contracts/engine_io.schema.json)
//   absent/other → EngineRequest   (single route computation)
//
// The binary is STATELESS: each invocation is a pure function of its stdin.
// No global mutable state; no files read/written (stdout only).
//
// Error handling: any C++ exception is caught, and a JSON error response
// is written to stdout so the Python backend always gets valid JSON.

#include <iostream>
#include <string>
#include <chrono>
#include <cmath>
#include <random>
#include <stdexcept>
#include <algorithm>
#include <numeric>

#include "nlohmann/json.hpp"
#include "Graph.hpp"
#include "Algorithms.hpp"
#include "Metrics.hpp"

using json = nlohmann::json;

// ─────────────────────── Helpers ─────────────────────────────────────────────

static json makeErrorJson(const std::string& request_id,
                          const std::string& algorithm,
                          const std::string& msg) {
    json j;
    j["request_id"]        = request_id;
    j["algorithm"]         = algorithm;
    j["success"]           = false;
    j["path"]              = nullptr;
    j["total_cost"]        = nullptr;
    j["path_distance_km"]  = nullptr;
    j["execution_time_ms"] = 0.0;
    j["visited_nodes"]     = 0;
    j["expanded_nodes"]    = 0;
    j["operation_count"]   = 0;
    j["memory_bytes"]      = nullptr;
    j["error"]             = msg;
    return j;
}

// Build a Graph from the JSON "graph" object (matches graph.schema.json).
static Graph buildGraph(const json& jg) {
    Graph g;

    for (const auto& jn : jg.at("nodes")) {
        NodeData nd;
        nd.id    = jn.at("id").get<int>();
        nd.x     = jn.at("x").get<double>();
        nd.y     = jn.at("y").get<double>();
        nd.label = jn.at("label").get<std::string>();
        g.addNode(nd);
    }

    for (const auto& je : jg.at("edges")) {
        EdgeData ed;
        ed.id                   = je.at("id").get<int>();
        ed.source               = je.at("source").get<int>();
        ed.target               = je.at("target").get<int>();
        ed.distance_km          = je.at("distance_km").get<double>();
        ed.speed_kmh            = je.at("speed_kmh").get<double>();
        ed.travel_time_min      = je.at("travel_time_min").get<double>();
        ed.congestion_multiplier = je.value("congestion_multiplier", 1.0);
        ed.blocked              = je.value("blocked", false);
        g.addEdge(ed);
    }

    return g;
}

// Serialise an AlgorithmResult to a JSON object.
// request_id is echoed back for correlation by the Python backend.
static json resultToJson(const AlgorithmResult& r, const std::string& request_id) {
    json j;
    j["request_id"]        = request_id;
    j["algorithm"]         = r.algorithm;
    j["success"]           = r.success;
    j["execution_time_ms"] = r.execution_time_ms;
    j["visited_nodes"]     = r.visited_nodes;
    j["expanded_nodes"]    = r.expanded_nodes;
    j["operation_count"]   = r.operation_count;

    // Nullable fields: use json null when std::optional is empty
    j["path"]              = r.path.empty()           ? json(nullptr) : json(r.path);
    j["total_cost"]        = r.total_cost             ? json(*r.total_cost)       : json(nullptr);
    j["path_distance_km"]  = r.path_distance_km       ? json(*r.path_distance_km) : json(nullptr);
    j["memory_bytes"]      = r.memory_bytes           ? json(*r.memory_bytes)     : json(nullptr);
    j["error"]             = r.error                  ? json(*r.error)            : json(nullptr);

    return j;
}

// ─────────────────────── Route mode ──────────────────────────────────────────

static double resolveVMax(const json& req, const Graph& g) {
    double actual_max_speed = 0.0;
    for (const EdgeData& ed : g.edges()) {
        if (ed.speed_kmh > actual_max_speed) actual_max_speed = ed.speed_kmh;
    }

    double v_max_kmh = (actual_max_speed > 0.0) ? actual_max_speed : 110.0;
    if (req.contains("v_max_kmh") && !req.at("v_max_kmh").is_null()) {
        double supplied = req.at("v_max_kmh").get<double>();
        if (supplied > 0.0 && supplied < actual_max_speed) {
            std::cerr << "[engine] Warning: supplied v_max_kmh (" << supplied
                      << ") < graph max speed (" << actual_max_speed
                      << "); raising to preserve heuristic admissibility.\n";
            v_max_kmh = actual_max_speed;
        } else {
            v_max_kmh = supplied;
        }
    }
    return v_max_kmh;
}

static json handleRoute(const json& req) {
    std::string request_id = req.value("request_id", "unknown");
    std::string algorithm  = req.at("algorithm").get<std::string>();
    int src = req.at("source").get<int>();
    int dst = req.at("destination").get<int>();

    double world_size_km = 10.0;
    if (req.contains("world_size_km") && !req.at("world_size_km").is_null()) {
        world_size_km = req.at("world_size_km").get<double>();
    }
    int fw_node_limit = 300;
    if (req.contains("floyd_warshall_node_limit") && !req.at("floyd_warshall_node_limit").is_null()) {
        fw_node_limit = req.at("floyd_warshall_node_limit").get<int>();
    }

    Graph g = buildGraph(req.at("graph"));
    double v_max_kmh = resolveVMax(req, g);

    AlgorithmResult result;
    if      (algorithm == "dijkstra")       result = dijkstra(g, src, dst);
    else if (algorithm == "astar")          result = astar(g, src, dst, v_max_kmh, world_size_km);
    else if (algorithm == "bfs")            result = bfs(g, src, dst);
    else if (algorithm == "floyd_warshall") result = floyd_warshall(g, src, dst, fw_node_limit);
    else if (algorithm == "dstar_lite") {
        if (req.contains("dstar_replan_deltas") &&
            req.at("dstar_replan_deltas").is_array() &&
            !req.at("dstar_replan_deltas").empty()) {
            // Reconstruct pre-change graph state on ONLY changed edges, solve initial,
            // then measure incremental D* Lite replanning to current state.
            std::vector<EdgeTrafficDelta> target_deltas;
            for (const auto& jd : req.at("dstar_replan_deltas")) {
                int eid = jd.at("edge_id").get<int>();
                int internal_idx = g.findEdgeById(eid);
                if (internal_idx < 0) continue;

                const EdgeData& cur = g.getEdge(internal_idx);
                target_deltas.push_back({internal_idx, cur.congestion_multiplier, cur.blocked});

                double prev_mult = jd.at("prev_congestion_multiplier").get<double>();
                bool prev_blk = jd.at("prev_blocked").get<bool>();
                g.setEdgeCongestion(internal_idx, prev_mult);
                g.setEdgeBlocked(internal_idx, prev_blk);
            }

            DStarLitePlanner planner(g, src, dst, v_max_kmh, world_size_km);
            planner.solveInitial();
            result = planner.replan(g, target_deltas);
        } else {
            result = dstar_lite(g, src, dst, v_max_kmh, world_size_km);
        }
    } else {
        AlgorithmResult err;
        err.algorithm = algorithm;
        err.success   = false;
        err.error     = "Unknown algorithm: '" + algorithm +
                        "'. Valid values: dijkstra, astar, bfs, floyd_warshall, dstar_lite.";
        return resultToJson(err, request_id);
    }

    return resultToJson(result, request_id);
}

// ─────────────────────── Benchmark mode ──────────────────────────────────────

// Statistics helpers
static double mean(const std::vector<double>& v) {
    if (v.empty()) return 0.0;
    return std::accumulate(v.begin(), v.end(), 0.0) / static_cast<double>(v.size());
}
static double stddev(const std::vector<double>& v, double m) {
    if (v.size() < 2) return 0.0;
    double sq = 0.0;
    for (double x : v) sq += (x - m) * (x - m);
    return std::sqrt(sq / static_cast<double>(v.size() - 1));
}
static double median(std::vector<double> v) {
    if (v.empty()) return 0.0;
    std::sort(v.begin(), v.end());
    int n = static_cast<int>(v.size());
    return (n % 2 == 0) ? (v[n/2-1] + v[n/2]) / 2.0 : v[n/2];
}

static json handleBenchmark(const json& req) {
    std::string request_id      = req.value("request_id", "bench-unknown");
    int   trials                = req.at("trials").get<int>();
    int   seed                  = req.at("seed").get<int>();
    int   fw_node_limit         = req.value("floyd_warshall_node_limit", 300);
    const double V_MAX_BENCH    = 110.0;   // matches generateBenchmarkGraph speed range
    const double WORLD_SIZE_KM  = 10.0;

    if (trials < 1) {
        throw std::invalid_argument("Benchmark trials must be >= 1.");
    }
    if (fw_node_limit < 1) {
        throw std::invalid_argument("floyd_warshall_node_limit must be >= 1.");
    }

    std::vector<std::string> algorithms;
    for (const auto& a : req.at("algorithms")) {
        algorithms.push_back(a.get<std::string>());
    }
    if (algorithms.empty()) {
        throw std::invalid_argument("Benchmark algorithms list must not be empty.");
    }

    std::vector<int> graph_sizes;
    for (const auto& s : req.at("graph_sizes")) {
        int sz = s.get<int>();
        if (sz < 2) throw std::invalid_argument("Graph sizes must be >= 2.");
        graph_sizes.push_back(sz);
    }
    if (graph_sizes.empty()) {
        throw std::invalid_argument("Benchmark graph_sizes list must not be empty.");
    }

    json trials_arr  = json::array();
    json summary_arr = json::array();

    for (int sz : graph_sizes) {
        // Generate a reproducible graph once per size
        Graph g = generateBenchmarkGraph(sz, seed);

        // Source = 0 (top-left corner); destination = farthest diagonal corner max(x + y)
        int src = 0, dst = sz - 1;
        double best_diag = -1.0;
        for (int i = 0; i < sz; i++) {
            const NodeData& nd = g.getNode(i);
            double diag = nd.x + nd.y;
            if (diag > best_diag) {
                best_diag = diag;
                dst = i;
            }
        }

        for (const std::string& alg : algorithms) {
            // Skip Floyd-Warshall for graphs above node limit
            if (alg == "floyd_warshall" && sz > fw_node_limit) {
                std::cerr << "[bench] Skipping floyd_warshall for size " << sz
                          << " (> node limit " << fw_node_limit << ")\n";
                continue;
            }
            if (alg != "dijkstra" && alg != "astar" && alg != "bfs" &&
                alg != "floyd_warshall" && alg != "dstar_lite") {
                throw std::invalid_argument("Unknown benchmark algorithm: '" + alg + "'.");
            }

            std::vector<double> times, visited_v, ops_v, mem_v;
            bool have_mem = false;

            for (int t = 0; t <= trials; t++) {   // t=0 is warm-up, excluded from stats
                AlgorithmResult r;
                if      (alg == "dijkstra")       r = dijkstra(g, src, dst);
                else if (alg == "astar")          r = astar(g, src, dst, V_MAX_BENCH, WORLD_SIZE_KM);
                else if (alg == "bfs")            r = bfs(g, src, dst);
                else if (alg == "floyd_warshall") r = floyd_warshall(g, src, dst, fw_node_limit);
                else if (alg == "dstar_lite")     r = dstar_lite(g, src, dst, V_MAX_BENCH, WORLD_SIZE_KM);
                else continue;

                if (!r.success) {
                    throw std::runtime_error("Benchmark algorithm '" + alg +
                        "' failed on size " + std::to_string(sz) + ": " +
                        r.error.value_or("unknown error"));
                }

                if (t == 0) continue;   // discard warm-up

                times.push_back(r.execution_time_ms);
                visited_v.push_back(static_cast<double>(r.visited_nodes));
                ops_v.push_back(static_cast<double>(r.operation_count));
                if (r.memory_bytes) {
                    mem_v.push_back(static_cast<double>(*r.memory_bytes));
                    have_mem = true;
                }

                // Record individual trial
                json trial_j;
                trial_j["algorithm"]         = alg;
                trial_j["node_count"]        = sz;
                trial_j["trial"]             = t;
                trial_j["execution_time_ms"] = r.execution_time_ms;
                trial_j["visited_nodes"]     = r.visited_nodes;
                trial_j["expanded_nodes"]    = r.expanded_nodes;
                trial_j["operation_count"]   = r.operation_count;
                trial_j["memory_bytes"]      = r.memory_bytes ? json(*r.memory_bytes) : json(nullptr);
                trials_arr.push_back(trial_j);
            }

            if (times.empty()) continue;

            double m = mean(times);
            json row;
            row["algorithm"]          = alg;
            row["node_count"]         = sz;
            row["mean_time_ms"]       = m;
            row["std_time_ms"]        = stddev(times, m);
            row["median_time_ms"]     = median(times);
            row["mean_visited"]       = mean(visited_v);
            row["mean_ops"]           = mean(ops_v);
            row["mean_memory_bytes"]  = have_mem ? json(mean(mem_v)) : json(nullptr);
            summary_arr.push_back(row);
        }
    }

    json resp;
    resp["request_id"] = request_id;
    resp["trials"]     = trials_arr;
    resp["summary"]    = summary_arr;
    resp["machine_info"] = {
#ifdef __VERSION__
        {"compiler", __VERSION__},
#else
        {"compiler", "unknown"},
#endif
        {"cxx_standard", static_cast<long long>(__cplusplus)},
#ifdef __OPTIMIZE__
        {"optimization", "-O2"}
#else
        {"optimization", "-O0"}
#endif
    };
    return resp;
}

// ─────────────────────── Dispatch mode ───────────────────────────────────────

static json handleDispatch(const json& req) {
    std::string request_id = req.value("request_id", "dispatch-unknown");
    std::string algorithm  = req.at("algorithm").get<std::string>();
    std::string strategy   = req.value("strategy", "optimal");

    double world_size_km = 10.0;
    if (req.contains("world_size_km") && !req.at("world_size_km").is_null()) {
        world_size_km = req.at("world_size_km").get<double>();
    }

    std::vector<int> ambulances, incidents;
    for (const auto& a : req.at("ambulance_nodes")) ambulances.push_back(a.get<int>());
    for (const auto& i : req.at("incident_nodes"))  incidents.push_back(i.get<int>());

    Graph g = buildGraph(req.at("graph"));
    double v_max_kmh = resolveVMax(req, g);

    DispatchResult dr = assign_ambulances(
        g, ambulances, incidents, algorithm, strategy, v_max_kmh, world_size_km);

    json arr = json::array();
    for (const auto& item : dr.assignments) {
        json aj;
        aj["ambulance_node"]   = item.ambulance_node;
        aj["incident_node"]    = item.incident_node;
        aj["reachable"]        = item.reachable;
        aj["path"]             = item.path.empty() ? json(nullptr) : json(item.path);
        aj["total_cost"]       = item.total_cost ? json(*item.total_cost) : json(nullptr);
        aj["path_distance_km"] = item.path_distance_km ? json(*item.path_distance_km) : json(nullptr);
        arr.push_back(aj);
    }

    json resp;
    resp["request_id"]              = request_id;
    resp["success"]                 = dr.success;
    resp["algorithm"]               = dr.algorithm;
    resp["strategy"]                = dr.strategy;
    resp["assignments"]             = arr;
    resp["unassigned_incidents"]    = dr.unassigned_incidents;
    resp["total_response_time_min"] = dr.total_response_time_min ? json(*dr.total_response_time_min) : json(nullptr);
    resp["max_response_time_min"]   = dr.max_response_time_min ? json(*dr.max_response_time_min) : json(nullptr);
    resp["execution_time_ms"]       = dr.execution_time_ms;
    resp["error"]                   = dr.error ? json(*dr.error) : json(nullptr);
    return resp;
}

// ─────────────────────── Entry point ─────────────────────────────────────────

int main() {
    std::string req_id = "unknown";
    std::string alg    = "unknown";
    try {
        // Read all stdin into a single string (supports multi-line JSON)
        std::string input, line;
        while (std::getline(std::cin, line)) input += line + "\n";

        if (input.empty() || input.find_first_not_of(" \t\r\n") == std::string::npos) {
            std::cout << makeErrorJson(req_id, alg, "Engine received empty input on stdin.").dump() << "\n";
            return 1;
        }

        json req = json::parse(input);
        req_id = req.value("request_id", "unknown");
        alg    = req.value("algorithm",  "unknown");

        json response;
        std::string mode = req.value("mode", "");
        if (mode == "benchmark") {
            response = handleBenchmark(req);
        } else if (mode == "dispatch") {
            response = handleDispatch(req);
        } else {
            response = handleRoute(req);
        }

        std::cout << response.dump() << "\n";

    } catch (const json::parse_error& e) {
        std::cout << makeErrorJson(req_id, alg, std::string("JSON parse error: ") + e.what()).dump() << "\n";
        std::cerr << "[engine] JSON parse error: " << e.what() << "\n";
        return 1;
    } catch (const std::exception& e) {
        std::cout << makeErrorJson(req_id, alg, std::string("Engine exception: ") + e.what()).dump() << "\n";
        std::cerr << "[engine] Exception: " << e.what() << "\n";
        return 1;
    }

    return 0;
}
