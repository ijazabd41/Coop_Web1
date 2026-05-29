# Start Coop Discounts CORS proxy on port 3001
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$inUse = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
if ($inUse) {
  Write-Host "Port 3001 already in use (PID $($inUse.OwningProcess)). Run stop-proxy.ps1 first or use the existing instance."
  Write-Host "Health: http://localhost:3001/health"
  exit 1
}
Set-Location $here
Write-Host "Starting proxy in $here ..."
Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $here -WindowStyle Normal
Start-Sleep -Seconds 2
try {
  $h = Invoke-RestMethod "http://localhost:3001/health" -TimeoutSec 5
  Write-Host "Proxy OK. Odoo: $($h.odoo) | Odoo reachable: $($h.odoo_reachable)"
  if ($h.status -eq 'degraded') { Write-Host "WARNING: Odoo ERP is down — shop API calls will fail until cooperp is online." }
} catch {
  Write-Host "Proxy did not respond yet. Check the node window for errors."
}
