param(
    [switch]$SkipDbPush
)

$ErrorActionPreference = "Stop"

Write-Host "[1/4] Starting Postgres and Redis in Docker..." -ForegroundColor Cyan
docker compose up -d postgres redis | Out-Host

Write-Host "[2/4] Waiting for Postgres to become ready..." -ForegroundColor Cyan
$postgresContainerId = (docker compose ps -q postgres).Trim()
if (-not $postgresContainerId) {
    throw "Postgres container not found. Run 'docker compose ps' and check service name."
}

$isReady = $false
for ($attempt = 1; $attempt -le 60; $attempt++) {
    docker exec $postgresContainerId pg_isready -U rivalhq -d rivalhq *> $null
    if ($LASTEXITCODE -eq 0) {
        $isReady = $true
        break
    }
    Start-Sleep -Seconds 1
}

if (-not $isReady) {
    throw "Postgres did not become ready within 60 seconds."
}

$env:DATABASE_URL = "postgresql://rivalhq:password@127.0.0.1:55432/rivalhq"

if (-not $SkipDbPush) {
    Write-Host "[3/4] Applying schema (drizzle push)..." -ForegroundColor Cyan
    npx drizzle-kit push --force | Out-Host
}
else {
    Write-Host "[3/4] Skipped schema push." -ForegroundColor Yellow
}

Write-Host "[4/4] Starting local server (Ctrl+C to stop)..." -ForegroundColor Cyan
npm run dev
