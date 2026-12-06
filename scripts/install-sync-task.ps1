<#
  Sets up a Windows scheduled task that runs sync-tables.ps1 every day at 9:00 AM and
  3:00 PM Singapore time, so nobody has to keep a window open.

  Run it ONCE on the computer that has the shared Google Drive mounted (H:):
      .\scripts\install-sync-task.ps1

  Other commands:
      .\scripts\install-sync-task.ps1 -Remove        delete the scheduled task
      .\scripts\install-sync-task.ps1 -RunNow        run the task right now to test it
      .\scripts\install-sync-task.ps1 -Times 08:00,12:00,17:00     use different times

  Notes:
    - The task runs under your own Windows account and only while you are signed in, which is
      when the Drive is mounted. No administrator rights are needed.
    - If the computer is off at a scheduled time, the task runs as soon as it is back on.
    - Task Scheduler uses this computer's clock. This script converts the Singapore times to
      the computer's own time zone when it sets the task up. If the computer's time zone or
      daylight saving time changes later, run this script again.
    - Results are written to scripts\sync-tables.log.
#>
param(
  [string[]]$Times = @("09:00", "15:00"),
  [switch]$Remove,
  [switch]$RunNow
)

$ErrorActionPreference = "Stop"
$TaskName = "Healthcare Prio - sync Excel tables"
$Script = Join-Path $PSScriptRoot "sync-tables.ps1"

if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed the scheduled task (if it existed)."
  exit 0
}

if ($RunNow) {
  Start-ScheduledTask -TaskName $TaskName
  Write-Host "Started. Check scripts\sync-tables.log in a few seconds."
  exit 0
}

# Convert each Singapore time to this computer's local time for today.
$sgt = [System.TimeZoneInfo]::FindSystemTimeZoneById("Singapore Standard Time")
$triggers = @()
foreach ($t in $Times) {
  $time = [TimeSpan]::Parse($t)
  $sgtMoment = [DateTime]::SpecifyKind([DateTime]::Today + $time, "Unspecified")
  $utc = [System.TimeZoneInfo]::ConvertTimeToUtc($sgtMoment, $sgt)
  $local = $utc.ToLocalTime()
  $triggers += New-ScheduledTaskTrigger -Daily -At $local
  Write-Host ("{0} Singapore time = {1} on this computer" -f $t, $local.ToString("HH:mm"))
}

$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $Script) `
  -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -Principal $principal `
  -Description "Copies the Excel tables from the shared Google Drive into the healthcare prioritization repo." -Force | Out-Null

Write-Host ""
Write-Host "Done. The task '$TaskName' will run at $($Times -join ', ') Singapore time every day."
Write-Host "Test it now with:  .\scripts\install-sync-task.ps1 -RunNow"
