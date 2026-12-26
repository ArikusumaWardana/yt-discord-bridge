$TaskName = 'YTDiscordBridge'

$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($task) {
    Write-Host "Scheduled Task: $($task.State)"
} else {
    Write-Host "Scheduled Task: Not installed"
}

$procs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -match 'bridge\.js' }

if ($procs) {
    $procs | ForEach-Object { Write-Host "Process: Running (PID $($_.ProcessId))" }
} else {
    Write-Host "Process: Stopped"
}

try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:41235/health' -TimeoutSec 2
    Write-Host "HTTP Health: Online (discordConnected=$($health.discordConnected), clientIdConfigured=$($health.clientIdConfigured))"
} catch {
    Write-Host "HTTP Health: Offline"
}
