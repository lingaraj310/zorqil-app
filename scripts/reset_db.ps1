$repoRoot = Split-Path -Parent $PSScriptRoot
$dbPath = Join-Path $repoRoot "database\inventra.db"
if (Test-Path $dbPath) {
    Remove-Item -Force $dbPath, "$dbPath-shm", "$dbPath-wal" -ErrorAction SilentlyContinue
    Write-Host "Local SQLite database cleared. It will re-seed automatically on next backend start." -ForegroundColor Green
} else {
    Write-Host "No local SQLite database found at $dbPath." -ForegroundColor Yellow
}

