"""
FastAPI application entry point for ResQRoute.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
import mimetypes
import os
import pathlib
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

mimetypes.add_type("application/javascript", ".mjs")

from app.routes import benchmark, dispatch, graph, route, traffic
from app.schemas.models import HealthResponse
from app.services.engine_service import REPO_ROOT, is_engine_available
from app.services.pune_service import load_pune_graph
from app.simulation.traffic_state import traffic_state

DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]


def _cors_origins() -> list[str]:
    raw = os.environ.get("RESQROUTE_CORS_ORIGINS", "")
    if not raw.strip():
        return DEFAULT_CORS_ORIGINS
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Pre-load Pune road graph in production single-container deployments so state is ready after restarts."""
    if (
        os.environ.get("RESQROUTE_SERVE_FRONTEND") == "1"
        and not os.environ.get("PYTEST_CURRENT_TEST")
        and traffic_state.get_graph() is None
    ):
        try:
            traffic_state.set_graph(load_pune_graph())
        except Exception:
            pass
    yield


app = FastAPI(
    title="ResQRoute API",
    description="Dynamic Emergency Vehicle Routing and Algorithm Benchmarking System",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(graph.router)
app.include_router(traffic.router)
app.include_router(route.router)
app.include_router(benchmark.router)
app.include_router(dispatch.router)


@app.get("/api/health", response_model=HealthResponse, tags=["health"])
def health() -> HealthResponse:
    """Report C++ engine binary availability and active graph state."""
    engine_ok = is_engine_available()
    active_graph = traffic_state.get_graph()
    return HealthResponse(
        status="ok" if engine_ok else "degraded",
        engine_available=engine_ok,
        graph_loaded=active_graph is not None,
        node_count=active_graph.node_count if active_graph is not None else None,
        edge_count=active_graph.edge_count if active_graph is not None else None,
    )


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str):
    """Serve built React SPA static files when RESQROUTE_SERVE_FRONTEND=1 (single-container deploy)."""
    if os.environ.get("RESQROUTE_SERVE_FRONTEND") != "1":
        raise HTTPException(status_code=404, detail="Not Found")
    if full_path == "api" or full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not Found")

    dist_dir = pathlib.Path(
        os.environ.get("RESQROUTE_FRONTEND_DIST", str(REPO_ROOT / "frontend" / "dist"))
    ).resolve()
    if not dist_dir.is_dir():
        raise HTTPException(status_code=404, detail="Frontend build directory not found.")

    if full_path:
        candidate = (dist_dir / full_path).resolve()
        if candidate.is_file() and candidate.is_relative_to(dist_dir):
            headers = (
                {"Cache-Control": "public, max-age=31536000, immutable"}
                if full_path.startswith("assets/")
                else {"Cache-Control": "no-store, no-cache, must-revalidate"}
            )
            return FileResponse(candidate, headers=headers)
        if (
            full_path.startswith("assets/")
            or pathlib.Path(full_path).suffix.lower()
            in {".js", ".mjs", ".css", ".map", ".png", ".jpg", ".svg", ".ico", ".woff2", ".json"}
        ):
            raise HTTPException(status_code=404, detail="Static asset not found.")

    index_file = dist_dir / "index.html"
    if index_file.is_file():
        return FileResponse(
            index_file,
            headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
        )
    raise HTTPException(status_code=404, detail="Frontend index.html not found.")
