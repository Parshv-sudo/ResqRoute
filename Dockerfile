# Stage 1: Build React + TypeScript frontend (same-origin /api/* calls)
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ARG VITE_API_URL="/"
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

# Stage 2: Compile C++17 algorithm engine natively for Linux
FROM gcc:13-bookworm AS cpp-builder
WORKDIR /app/algorithm-engine
COPY algorithm-engine/ ./
RUN mkdir -p build && g++ -std=c++17 -O2 -Wall -Wextra \
    -Iinclude \
    src/Graph.cpp src/Dijkstra.cpp src/AStar.cpp src/BFS.cpp \
    src/FloydWarshall.cpp src/DStarLite.cpp src/Dispatch.cpp src/main.cpp \
    -o build/resqroute_engine

# Stage 3: Runtime FastAPI backend + compiled Linux C++ binary + built React SPA
FROM python:3.12-slim AS runtime
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    RESQROUTE_SERVE_FRONTEND=1 \
    RESQROUTE_ENGINE_PATH=/app/algorithm-engine/build/resqroute_engine \
    RESQROUTE_FRONTEND_DIST=/app/frontend/dist \
    RESQROUTE_RESULTS_DIR=/tmp/resqroute_results

COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

COPY backend/ /app/backend/
COPY contracts/ /app/contracts/
COPY --from=cpp-builder /app/algorithm-engine/build/resqroute_engine /app/algorithm-engine/build/resqroute_engine
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

WORKDIR /app/backend
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
