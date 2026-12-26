$ErrorActionPreference = 'Stop'

$TaskName = 'YTDiscordBridge'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$VbsPath = Join-Path $ScriptDir 'run-bridge.vbs'

if (-not (Test-Path $VbsPath)) {
    throw "File not found: $VbsPath"
}

$Action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$VbsPath`""
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Days 0) `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Description 'YouTube to Discord Rich Presence local bridge' `
    -Force | Out-Null

Start-ScheduledTask -TaskName $TaskName
Write-Host "Task '$TaskName' terpasang dan dijalankan di latar belakang."
