cmake_minimum_required(VERSION 3.16)
project(resqroute_engine CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# ── Compiler flags ─────────────────────────────────────────────────────────
if(MSVC)
    add_compile_options(/W4 /O2 /std:c++17)
else()
    add_compile_options(-Wall -Wextra -O2 -std=c++17)
endif()

# ── nlohmann/json ──────────────────────────────────────────────────────────
# Preferred: vendored single header at include/nlohmann/json.hpp
# Fallback:  FetchContent (requires internet on first build)
if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/include/nlohmann/json.hpp")
    message(STATUS "ResQRoute: using vendored nlohmann/json")
    set(JSON_INCLUDE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/include")
else()
    message(STATUS "ResQRoute: fetching nlohmann/json via FetchContent")
    include(FetchContent)
    FetchContent_Declare(
        nlohmann_json
        GIT_REPOSITORY https://github.com/nlohmann/json.git
        GIT_TAG        v3.11.3
        GIT_SHALLOW    TRUE
    )
    set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
    FetchContent_MakeAvailable(nlohmann_json)
    set(JSON_INCLUDE_DIR "${nlohmann_json_SOURCE_DIR}/include")
endif()

# ── Algorithm sources (shared by engine and test binaries) ─────────────────
set(ALGO_SOURCES
    src/Graph.cpp
    src/Dijkstra.cpp
    src/AStar.cpp
    src/BFS.cpp
    src/FloydWarshall.cpp
    src/DStarLite.cpp
    src/Dispatch.cpp
)

# ── Engine binary (needs nlohmann/json for stdin/stdout JSON parsing) ───────
add_executable(resqroute_engine ${ALGO_SOURCES} src/main.cpp)
target_include_directories(resqroute_engine PRIVATE include ${JSON_INCLUDE_DIR})
if(TARGET nlohmann_json::nlohmann_json)
    target_link_libraries(resqroute_engine PRIVATE nlohmann_json::nlohmann_json)
endif()

# ── Test binary (pure algorithm tests, no JSON I/O dependency) ──────────────
enable_testing()
add_executable(test_algorithms ${ALGO_SOURCES} tests/test_algorithms.cpp)
target_include_directories(test_algorithms PRIVATE include)

add_test(NAME AlgorithmTests COMMAND test_algorithms)
set_tests_properties(AlgorithmTests PROPERTIES PASS_REGULAR_EXPRESSION
    "tests passed")
