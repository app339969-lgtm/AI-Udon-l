# Local offline fallback server for Item #59 P04 Dashboard (Criterion 3.5.5)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$PublicDir = Join-Path $Root "public"

Write-Host "Starting AI-Udon-l P04 Dashboard locally at http://127.0.0.1:8080 ..." -ForegroundColor Green
Write-Host "Test Accounts (Optional Switcher): judge / skill59 | analyst / skill59" -ForegroundColor Cyan
Start-Process "http://127.0.0.1:8080"
python -m http.server 8080 --bind 127.0.0.1 --directory $PublicDir
