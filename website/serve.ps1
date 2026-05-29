# Serve the shop over HTTP (avoids file:// security errors).
# Keep the proxy running separately: ..\proxy\start-proxy.ps1
$port = 5500
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Serving $here at http://127.0.0.1:$port"
Write-Host "Open: http://127.0.0.1:$port/index.html"
Write-Host "API proxy should be: http://localhost:3001/proxy"
Set-Location $here
if (Get-Command python -ErrorAction SilentlyContinue) {
  python -m http.server $port
} elseif (Get-Command npx -ErrorAction SilentlyContinue) {
  npx --yes serve -l $port .
} else {
  Write-Host "Install Python or Node.js, or open via VS Code Live Server."
  exit 1
}
