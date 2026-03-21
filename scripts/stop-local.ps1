$ErrorActionPreference = "Stop"

Write-Host "Stopping local Docker dependencies (Postgres, Redis)..." -ForegroundColor Cyan
docker compose stop postgres redis | Out-Host

Write-Host "Done. If local dev server is running, stop it with Ctrl+C." -ForegroundColor Green
