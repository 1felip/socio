# Registers the daily task: starts 07:00 + random delay up to 3h (07:00-10:00).
# Run once: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\daily-agent\install-task.ps1
# Remove:   Unregister-ScheduledTask -TaskName SocioDailyAgent -Confirm:$false
$script = Join-Path $PSScriptRoot 'run.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"" `
  -WorkingDirectory (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$trigger = New-ScheduledTaskTrigger -Daily -At '07:00' -RandomDelay (New-TimeSpan -Hours 3)
$settings = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 4) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'SocioDailyAgent' -Action $action -Trigger $trigger `
  -Settings $settings -Principal $principal -Force | Out-Null
Get-ScheduledTask -TaskName 'SocioDailyAgent' | Get-ScheduledTaskInfo | Select-Object TaskName, NextRunTime
