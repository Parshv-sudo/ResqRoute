# ResQRoute — Contracts Changelog

This file records every change to a frozen schema. No schema may be modified
without an entry here, a version bump in the schema file, and updates to all
affected modules.

| Date       | Schema file           | Change description                        | Author  |
|------------|-----------------------|-------------------------------------------|---------|
| 2026-11-29 | graph.schema.json     | Initial freeze (Phase 0)                  | Phase 0 |
| 2026-11-29 | engine_io.schema.json | Initial freeze (Phase 0)                  | Phase 0 |
| 2026-11-29 | api.schema.json       | Initial freeze (Phase 0)                  | Phase 0 |
| 2026-11-29 | engine_io.schema.json | Added optional `v_max_kmh` and `world_size_km` to `EngineRequest`; clarified `path_distance_km` description in `EngineResponse` | Phase 1 |
| 2026-11-29 | engine_io.schema.json, api.schema.json | Added `"dstar_lite"` to algorithm enums, optional `dstar_replan_deltas` to `EngineRequest`, and `DispatchRequest`/`DispatchResponse`/`DispatchAssignRequest`/`DispatchAssignResponse` for multi-ambulance assignment | Phase 6 |

## Frozen Fields (DO NOT CHANGE without a changelog entry)

### graph.schema.json
- Node: `id`, `x`, `y`, `label`
- Edge: `id`, `source`, `target`, `distance_km`, `speed_kmh`, `travel_time_min`, `bidirectional`, `congestion_multiplier`, `blocked`
- Root: `node_count`, `edge_count`, `seed`, `generated_at`, `nodes`, `edges`

### engine_io.schema.json — EngineRequest
- `request_id`, `algorithm`, `graph`, `source`, `destination`, `floyd_warshall_node_limit` (optional), `v_max_kmh` (optional), `world_size_km` (optional)

### engine_io.schema.json — EngineResponse
- `request_id`, `algorithm`, `success`, `path`, `total_cost`, `path_distance_km`,
  `execution_time_ms`, `visited_nodes`, `expanded_nodes`, `operation_count`, `memory_bytes`, `error`

### api.schema.json — RouteComputeResponse
- All fields identical to EngineResponse plus `is_baseline`
- `success=false` → `error` is non-null, `path` is null, `total_cost` is null
- `success=true`  → `error` is null, `path` is non-null for reachable destinations
