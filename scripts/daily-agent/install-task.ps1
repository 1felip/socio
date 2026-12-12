# Registers the daily task: 19:00 + random delay up to 4h (19:00-23:00). If the PC is off then,
# it runs as soon as the PC is on again (StartWhenAvailable). It never wakes the PC.
# Run once: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\daily-agent\install-task.ps1
# Remove:   Unregister-ScheduledTask -TaskName SocioDailyAgent -Confirm:$false
$script = Join-Path $PSScriptRoot 'run.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"" `
  -WorkingDirectory (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$trigger = New-ScheduledTaskTrigger -Daily -At '19:00' -RandomDelay (New-TimeSpan -Hours 4)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 4) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'SocioDailyAgent' -Action $action -Trigger $trigger `
  -Settings $settings -Principal $principal -Force | Out-Null
Get-ScheduledTask -TaskName 'SocioDailyAgent' | Get-ScheduledTaskInfo | Select-Object TaskName, NextRunTime
