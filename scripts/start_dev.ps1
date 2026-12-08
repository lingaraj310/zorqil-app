$repoRoot = Split-Path -Parent $PSScriptRoot
Write-Host "Starting INVENTRA Backend & Frontend..." -ForegroundColor Cyan
$backendJob = Start-Job -ScriptBlock {
    param($repo)
    Set-Location (Join-Path $repo "backend")
    & ".\.venv\Scripts\python.exe" -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
} -ArgumentList $repoRoot
$frontendJob = Start-Job -ScriptBlock {
    param($repo)
    Set-Location (Join-Path $repo "frontend")
    npm run dev
} -ArgumentList $repoRoot
Write-Host "Backend Local: http://localhost:8000 (Docs: /docs)" -ForegroundColor Green
Write-Host "Backend LAN (ESP32): http://10.230.129.58:8000 (Bound to 0.0.0.0:8000)" -ForegroundColor Green
Write-Host "Frontend: http://localhost:5173" -ForegroundColor Green
Write-Host "Press Ctrl+C to stop both services." -ForegroundColor Yellow
try {
    while ($true) {
        Receive-Job $backendJob
        Receive-Job $frontendJob
        Start-Sleep -Milliseconds 500
    }
} finally {
    Stop-Job $backendJob, $frontendJob -ErrorAction SilentlyContinue
    Remove-Job $backendJob, $frontendJob -ErrorAction SilentlyContinue
}

