# build.ps1 — Build the ResQRoute C++ engine using g++ directly.
# Use this when CMake is not installed.
# Run from the algorithm-engine/ directory:
#   cd algorithm-engine
#   .\build.ps1               # builds both engine and tests
#   .\build.ps1 -TestOnly     # builds and runs tests only
#   .\build.ps1 -Clean        # removes the build/ directory first

param(
    [switch]$TestOnly,
    [switch]$Clean
)

$ErrorActionPreference = "Stop"
$BASE = $PSScriptRoot
$BUILD = Join-Path $BASE "build"

if ($Clean -and (Test-Path $BUILD)) {
    Remove-Item -Recurse -Force $BUILD
    Write-Host "Cleaned build/."
}

New-Item -ItemType Directory -Force -Path $BUILD | Out-Null

$FLAGS  = @("-std=c++17", "-O2", "-Wall", "-Wextra")
$INC    = @("-I$BASE\include")
$SRCS   = @(
    "$BASE\src\Graph.cpp",
    "$BASE\src\Dijkstra.cpp",
    "$BASE\src\AStar.cpp",
    "$BASE\src\BFS.cpp",
    "$BASE\src\FloydWarshall.cpp",
    "$BASE\src\DStarLite.cpp",
    "$BASE\src\Dispatch.cpp"
)

# ── Build test binary ──────────────────────────────────────────────────────
Write-Host "`n[1/2] Compiling test_algorithms..."
$testArgs = $FLAGS + $INC + $SRCS + @("$BASE\tests\test_algorithms.cpp") + @("-o", "$BUILD\test_algorithms.exe")
& g++ @testArgs
if ($LASTEXITCODE -ne 0) { Write-Error "Test build FAILED."; exit 1 }
Write-Host "      -> $BUILD\test_algorithms.exe"

# ── Build engine binary ────────────────────────────────────────────────────
if (-not $TestOnly) {
    Write-Host "`n[2/2] Compiling resqroute_engine (with nlohmann/json)..."
    $engArgs = $FLAGS + $INC + $SRCS + @("$BASE\src\main.cpp") + @("-o", "$BUILD\resqroute_engine.exe")
    & g++ @engArgs
    if ($LASTEXITCODE -ne 0) { Write-Error "Engine build FAILED."; exit 1 }
    Write-Host "      -> $BUILD\resqroute_engine.exe"
}

# ── Run tests ─────────────────────────────────────────────────────────────
Write-Host "`n[RUN] Running test_algorithms..."
& "$BUILD\test_algorithms.exe"
$exitCode = $LASTEXITCODE
Write-Host ""
if ($exitCode -eq 0) {
    Write-Host "All tests PASSED." -ForegroundColor Green
} else {
    Write-Host "Some tests FAILED (exit code $exitCode)." -ForegroundColor Red
    exit $exitCode
}
