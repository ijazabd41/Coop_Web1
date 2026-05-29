# Stop whatever is listening on port 3001 (Coop Discounts proxy)
$conns = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
if (-not $conns) {
  Write-Host "Nothing is listening on port 3001."
  exit 0
}
$pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique
foreach ($pid in $pids) {
  $p = Get-Process -Id $pid -ErrorAction SilentlyContinue
  Write-Host "Stopping PID $pid ($($p.ProcessName))..."
  Stop-Process -Id $pid -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 1
$still = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
if ($still) { Write-Host "WARNING: port 3001 still in use."; exit 1 }
Write-Host "Port 3001 is free."
