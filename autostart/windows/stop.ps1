param(
    [switch]$Uninstall
)

$TaskName = 'YTDiscordBridge'

$procs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -match 'bridge\.js' }

foreach ($p in $procs) {
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "Stopped bridge process (PID $($p.ProcessId))."
}

if (-not $procs) {
    Write-Host "No running bridge process found."
}

if ($Uninstall) {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "Scheduled Task '$TaskName' dihapus."
    }
}
