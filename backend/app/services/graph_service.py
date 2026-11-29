"""
Seeded city road-network generator.
Produces a planar-ish, grid-like synthetic city graph with varied speed limits
(arterials, collector streets, local streets) and optional diagonal/connector
roads controlled by `density`.

Mathematical invariant for A* admissibility:
  For every generated edge (u, v):
    distance_km >= euclidean_distance_km(u, v)   (curvature factor >= 1.0)
    speed_kmh   <= v_max_kmh                     (meta["v_max_kmh"] = max speed)
  Therefore h(n) = (euclidean(n, goal) / v_max_kmh) * 60 never overestimates
  actual travel time along any path.
"""

from __future__ import annotations

from datetime import datetime, timezone
import math
import random

from app.schemas.models import CityGraph, Edge, Node


WORLD_SIZE_KM = 10.0  # Normalised [0, 1] space spans a 10 km x 10 km city


class InvalidGridConfigurationError(ValueError):
    """Raised when explicit grid_rows / grid_cols cannot fit node_count."""


def _resolve_grid_dimensions(
    node_count: int,
    grid_rows: int | None,
    grid_cols: int | None,
) -> tuple[int, int]:
    if grid_rows is not None and grid_cols is not None:
        if grid_rows * grid_cols < node_count:
            raise InvalidGridConfigurationError(
                f"grid_rows * grid_cols ({grid_rows} * {grid_cols} = {grid_rows * grid_cols}) "
                f"must be >= node_count ({node_count})."
            )
        return grid_rows, grid_cols

    if grid_rows is not None:
        cols = max(1, math.ceil(node_count / grid_rows))
        return grid_rows, cols

    if grid_cols is not None:
        rows = max(1, math.ceil(node_count / grid_cols))
        return rows, grid_cols

    cols = math.ceil(math.sqrt(node_count))
    rows = math.ceil(node_count / cols)
    return rows, cols


def generate_city_graph(
    node_count: int,
    seed: int,
    grid_rows: int | None = None,
    grid_cols: int | None = None,
    density: float = 0.15,
) -> CityGraph:
    """Generate a reproducible planar-ish city road network."""
    rows, cols = _resolve_grid_dimensions(node_count, grid_rows, grid_cols)
    rng = random.Random(seed)

    # Place nodes inside [0.06, 0.94] with small deterministic jitter so the
    # city grid looks realistic while preserving planar cell ordering.
    margin = 0.06
    span = 1.0 - 2.0 * margin
    dx_cell = span / max(1, cols - 1)
    dy_cell = span / max(1, rows - 1)

    nodes: list[Node] = []
    coord_grid: dict[tuple[int, int], int] = {}
    pad_width = 4 if node_count >= 1000 else 3

    for idx in range(node_count):
        r = idx // cols
        c = idx % cols
        base_x = 0.5 if cols == 1 else margin + c * dx_cell
        base_y = 0.5 if rows == 1 else margin + r * dy_cell

        jitter_x = 0.0 if cols == 1 else rng.uniform(-0.18 * dx_cell, 0.18 * dx_cell)
        jitter_y = 0.0 if rows == 1 else rng.uniform(-0.18 * dy_cell, 0.18 * dy_cell)

        x = round(min(0.98, max(0.02, base_x + jitter_x)), 6)
        y = round(min(0.98, max(0.02, base_y + jitter_y)), 6)

        nodes.append(Node(id=idx, x=x, y=y, label=f"N-{idx:0{pad_width}d}"))
        coord_grid[(r, c)] = idx

    # Select arterial rows/cols (major fast roads) to create varied speed tiers
    arterial_row = rows // 2
    arterial_col = cols // 2

    edges: list[Edge] = []
    existing_pairs: set[tuple[int, int]] = set()
    v_max_kmh = 0.0

    def add_road(u: int, v: int, speed_kmh: float, bidirectional: bool) -> None:
        nonlocal v_max_kmh
        if u == v:
            return
        if (u, v) in existing_pairs:
            return
        if bidirectional and (v, u) in existing_pairs:
            # Fallback to one-way u -> v if reverse already added independently
            bidirectional = False

        nu, nv = nodes[u], nodes[v]
        euclid_km = math.hypot((nv.x - nu.x) * WORLD_SIZE_KM, (nv.y - nu.y) * WORLD_SIZE_KM)
        # Road segment is >= straight-line distance (curvature >= 1.0)
        curvature = rng.uniform(1.0, 1.15)
        distance_km = round(max(euclid_km * curvature, 0.02), 5)
        speed_rounded = round(speed_kmh, 2)
        travel_time_min = round((distance_km / speed_rounded) * 60.0, 5)

        v_max_kmh = max(v_max_kmh, speed_rounded)

        eid = len(edges)
        edges.append(
            Edge(
                id=eid,
                source=u,
                target=v,
                distance_km=distance_km,
                speed_kmh=speed_rounded,
                travel_time_min=travel_time_min,
                bidirectional=bidirectional,
                congestion_multiplier=1.0,
                blocked=False,
            )
        )
        existing_pairs.add((u, v))

        if bidirectional:
            eid_rev = len(edges)
            edges.append(
                Edge(
                    id=eid_rev,
                    source=v,
                    target=u,
                    distance_km=distance_km,
                    speed_kmh=speed_rounded,
                    travel_time_min=travel_time_min,
                    bidirectional=True,
                    congestion_multiplier=1.0,
                    blocked=False,
                )
            )
            existing_pairs.add((v, u))

    # 1. Primary grid backbone (guaranteed connected)
    for r in range(rows):
        for c in range(cols):
            u = coord_grid.get((r, c))
            if u is None:
                continue

            # Horizontal street (r, c) <-> (r, c + 1)
            right = coord_grid.get((r, c + 1))
            if right is not None:
                if r == arterial_row or r in (0, rows - 1):
                    speed = rng.uniform(65.0, 95.0)  # Arterial / ring road
                else:
                    speed = rng.uniform(30.0, 60.0)  # Collector / local street
                add_road(u, right, speed, bidirectional=True)

            # Vertical street (r, c) <-> (r + 1, c)
            down = coord_grid.get((r + 1, c))
            if down is not None:
                if c == arterial_col or c in (0, cols - 1):
                    speed = rng.uniform(65.0, 95.0)
                else:
                    speed = rng.uniform(30.0, 60.0)
                add_road(u, down, speed, bidirectional=True)

    # 2. Planar diagonal connectors within grid cells (at most ONE diagonal per cell
    #    so diagonal chords never cross each other; controlled by `density`).
    if density > 0.0 and rows >= 2 and cols >= 2:
        diag_prob = min(1.0, density * 1.5)
        for r in range(rows - 1):
            for c in range(cols - 1):
                if rng.random() > diag_prob:
                    continue
                tl = coord_grid.get((r, c))
                tr = coord_grid.get((r, c + 1))
                bl = coord_grid.get((r + 1, c))
                br = coord_grid.get((r + 1, c + 1))

                candidates: list[tuple[int, int]] = []
                if tl is not None and br is not None:
                    candidates.append((tl, br))
                if tr is not None and bl is not None:
                    candidates.append((tr, bl))
                if not candidates:
                    continue

                u, v = rng.choice(candidates)
                # ~35% of diagonal ramps are one-way express connectors
                is_bi = rng.random() > 0.35
                speed = rng.uniform(45.0, 105.0)
                if not is_bi and rng.random() < 0.5:
                    u, v = v, u
                add_road(u, v, speed, bidirectional=is_bi)

    # 3. Extra medium-range arterial shortcuts when density is elevated (> 0.35)
    if density > 0.35 and node_count >= 9:
        extra_count = int((density - 0.35) * node_count * 0.4)
        for _ in range(extra_count):
            u = rng.randrange(node_count)
            r_u, c_u = u // cols, u % cols
            dr = rng.choice([-2, -1, 0, 1, 2])
            dc = rng.choice([-2, -1, 0, 1, 2])
            v = coord_grid.get((r_u + dr, c_u + dc))
            if v is not None and v != u:
                add_road(u, v, rng.uniform(75.0, 110.0), bidirectional=(rng.random() > 0.3))

    return CityGraph(
        node_count=len(nodes),
        edge_count=len(edges),
        seed=seed,
        generated_at=datetime.now(timezone.utc).isoformat(),
        nodes=nodes,
        edges=edges,
        meta={
            "grid_rows": rows,
            "grid_cols": cols,
            "density": density,
            "world_size_km": WORLD_SIZE_KM,
            "v_max_kmh": v_max_kmh,
        },
    )
