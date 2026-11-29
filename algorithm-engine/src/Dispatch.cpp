// Dispatch.cpp — Multi-Ambulance Fleet Assignment (Phase 6).
//
// Given A ambulance nodes and I incident nodes:
//   1. Computes the A x I optimal travel-time cost matrix and paths using the
//      selected C++ weighted shortest-path algorithm (Dijkstra, A*, or D* Lite).
//   2. Assigns distinct ambulances 1-to-1 to incidents using either:
//        - "optimal": Bitmask DP over assigned ambulance subset (O(I * 2^A)),
//                     lexicographically maximizing served incidents and then
//                     minimizing total response travel time (minutes).
//        - "greedy":  Iteratively selects the shortest available (ambulance, incident) pair.
//
// Time complexity:
//   - Path matrix: O(A * I * (V + E) log V)
//   - Bitmask DP assignment: O(I * 2^A * A) (A <= 10 -> <= 102,400 transitions)

#include "Algorithms.hpp"
#include <algorithm>
#include <chrono>
#include <limits>
#include <string>
#include <vector>

DispatchResult assign_ambulances(const Graph& g,
                                 const std::vector<int>& ambulance_nodes,
                                 const std::vector<int>& incident_nodes,
                                 const std::string& algorithm,
                                 const std::string& strategy,
                                 double v_max_kmh,
                                 double world_size_km) {
    DispatchResult out;
    out.algorithm = algorithm;
    out.strategy = strategy;

    auto t0 = std::chrono::high_resolution_clock::now();

    if (ambulance_nodes.empty() || incident_nodes.empty()) {
        out.success = false;
        out.error = "Both ambulance_nodes and incident_nodes must be non-empty.";
        auto t1 = std::chrono::high_resolution_clock::now();
        out.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return out;
    }

    const int A = static_cast<int>(ambulance_nodes.size());
    const int I = static_cast<int>(incident_nodes.size());
    if (A > 10 || I > 10) {
        out.success = false;
        out.error = "Multi-ambulance dispatch supports at most 10 ambulances and 10 incidents.";
        auto t1 = std::chrono::high_resolution_clock::now();
        out.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return out;
    }

    for (int a : ambulance_nodes) {
        if (!g.isValidNode(a)) {
            out.success = false;
            out.error = "Ambulance node " + std::to_string(a) + " is out of graph range.";
            auto t1 = std::chrono::high_resolution_clock::now();
            out.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
            return out;
        }
    }
    for (int inc : incident_nodes) {
        if (!g.isValidNode(inc)) {
            out.success = false;
            out.error = "Incident node " + std::to_string(inc) + " is out of graph range.";
            auto t1 = std::chrono::high_resolution_clock::now();
            out.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
            return out;
        }
    }

    if (algorithm != "dijkstra" && algorithm != "astar" && algorithm != "dstar_lite") {
        out.success = false;
        out.error = "Dispatch algorithm must be dijkstra, astar, or dstar_lite.";
        auto t1 = std::chrono::high_resolution_clock::now();
        out.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return out;
    }
    if (strategy != "optimal" && strategy != "greedy") {
        out.success = false;
        out.error = "Dispatch strategy must be 'optimal' or 'greedy'.";
        auto t1 = std::chrono::high_resolution_clock::now();
        out.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
        return out;
    }

    // 1. Compute all A x I shortest paths via C++ engine algorithms
    std::vector<std::vector<AlgorithmResult>> matrix(A, std::vector<AlgorithmResult>(I));
    for (int a = 0; a < A; a++) {
        for (int i = 0; i < I; i++) {
            if (algorithm == "dijkstra") {
                matrix[a][i] = dijkstra(g, ambulance_nodes[a], incident_nodes[i]);
            } else if (algorithm == "astar") {
                matrix[a][i] = astar(g, ambulance_nodes[a], incident_nodes[i], v_max_kmh, world_size_km);
            } else {
                matrix[a][i] = dstar_lite(g, ambulance_nodes[a], incident_nodes[i], v_max_kmh, world_size_km);
            }
        }
    }

    // matched_amb[i] = ambulance index a assigned to incident i, or -1 if unassigned
    std::vector<int> matched_amb(I, -1);

    if (strategy == "greedy") {
        std::vector<bool> amb_used(A, false);
        std::vector<bool> inc_done(I, false);
        while (true) {
            int best_a = -1, best_i = -1;
            double best_cost = INF_WEIGHT;
            for (int a = 0; a < A; a++) {
                if (amb_used[a]) continue;
                for (int i = 0; i < I; i++) {
                    if (inc_done[i]) continue;
                    const AlgorithmResult& r = matrix[a][i];
                    if (r.success && r.total_cost && *r.total_cost < best_cost) {
                        best_cost = *r.total_cost;
                        best_a = a;
                        best_i = i;
                    }
                }
            }
            if (best_a == -1) break;
            amb_used[best_a] = true;
            inc_done[best_i] = true;
            matched_amb[best_i] = best_a;
        }
    } else {
        // Bitmask DP over incident index i and used-ambulance bitmask
        const int MASKS = 1 << A;
        struct DPState {
            int served = -1;
            double cost = INF_WEIGHT;
        };
        std::vector<std::vector<DPState>> dp(I + 1, std::vector<DPState>(MASKS));
        std::vector<std::vector<int>> choice(I + 1, std::vector<int>(MASKS, -1));
        std::vector<std::vector<int>> prev_mask(I + 1, std::vector<int>(MASKS, 0));

        dp[0][0] = {0, 0.0};

        auto isBetter = [](const DPState& cand, const DPState& cur) {
            if (cand.served != cur.served) return cand.served > cur.served;
            return cand.cost < cur.cost - 1e-9;
        };

        for (int i = 0; i < I; i++) {
            for (int mask = 0; mask < MASKS; mask++) {
                if (dp[i][mask].served < 0) continue;

                // Option 1: incident i unassigned
                if (isBetter(dp[i][mask], dp[i + 1][mask])) {
                    dp[i + 1][mask] = dp[i][mask];
                    choice[i + 1][mask] = -1;
                    prev_mask[i + 1][mask] = mask;
                }

                // Option 2: assign reachable unused ambulance a -> incident i
                for (int a = 0; a < A; a++) {
                    if (mask & (1 << a)) continue;
                    const AlgorithmResult& r = matrix[a][i];
                    if (!r.success || !r.total_cost) continue;

                    int nmask = mask | (1 << a);
                    DPState cand{dp[i][mask].served + 1, dp[i][mask].cost + *r.total_cost};
                    if (isBetter(cand, dp[i + 1][nmask])) {
                        dp[i + 1][nmask] = cand;
                        choice[i + 1][nmask] = a;
                        prev_mask[i + 1][nmask] = mask;
                    }
                }
            }
        }

        int best_mask = 0;
        for (int mask = 1; mask < MASKS; mask++) {
            if (isBetter(dp[I][mask], dp[I][best_mask])) {
                best_mask = mask;
            }
        }

        int cur_mask = best_mask;
        for (int i = I; i >= 1; i--) {
            matched_amb[i - 1] = choice[i][cur_mask];
            cur_mask = prev_mask[i][cur_mask];
        }
    }

    double total_resp = 0.0;
    double max_resp = 0.0;
    int served_count = 0;

    for (int i = 0; i < I; i++) {
        int a = matched_amb[i];
        if (a == -1) {
            out.unassigned_incidents.push_back(incident_nodes[i]);
            continue;
        }
        const AlgorithmResult& r = matrix[a][i];
        DispatchAssignmentItem item;
        item.ambulance_node = ambulance_nodes[a];
        item.incident_node = incident_nodes[i];
        item.reachable = true;
        item.path = r.path;
        item.total_cost = r.total_cost;
        item.path_distance_km = r.path_distance_km;
        out.assignments.push_back(std::move(item));

        double c = r.total_cost.value_or(0.0);
        total_resp += c;
        max_resp = std::max(max_resp, c);
        served_count++;
    }

    auto t1 = std::chrono::high_resolution_clock::now();
    out.execution_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

    if (served_count == 0) {
        out.success = false;
        out.error = "No incidents are reachable from any available ambulance.";
        return out;
    }

    out.success = true;
    out.total_response_time_min = total_resp;
    out.max_response_time_min = max_resp;
    return out;
}
