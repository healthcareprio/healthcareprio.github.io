<#
  Copies the Excel tables from the shared Google Drive into this repo.

  The Drive folder is the master copy. This script only ever copies Drive -> repo:
    - It copies any .xlsx file that is new or different (compared by content, not by date).
      The repo copy is overwritten.
    - It NEVER deletes anything. If the Drive is not reachable (not signed in, offline,
      drive not mounted, access lost), it reports an access problem and changes nothing.
    - It only looks at the tables folder, and only at .xlsx files.
    - It does not commit or push. After files are copied, review them and commit in Git.

  Usage (from the repo folder, in PowerShell):
      .\scripts\sync-tables.ps1                       sync once and exit (what the scheduled task runs)
      .\scripts\sync-tables.ps1 -At 09:00,15:00       stay open and sync at 9am and 3pm Singapore time

  To run it by itself every day, without keeping a window open, run
  .\scripts\install-sync-task.ps1 once. See that file.

  Every run is also written to scripts\sync-tables.log.

  Options:
      -Source    the Drive tables folder (default below)
      -Dest      the repo tables folder (default: assets	ables in this repo)
      -At        times of day in Singapore time (HH:mm). Leave out to sync once and exit.
#>
param(
  [string]$Source = "H:\.shortcut-targets-by-id\1v_NxKXWyjCC73R9w03z58ZjeQ8MnEaVL\IS201\02-Final\tables",
  [string]$Dest = (Join-Path (Split-Path -Parent $PSScriptRoot) "assets\tables"),
  [string[]]$At
)

$ErrorActionPreference = "Stop"

$LogFile = Join-Path $PSScriptRoot "sync-tables.log"
function Log($msg, $color = "Gray") {
  $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
  Write-Host $line -ForegroundColor $color
  try {
    # Keep the log small: when it passes about 200 KB, start a new one.
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 200KB) { Remove-Item $LogFile -Force }
    Add-Content -Path $LogFile -Value $line
  } catch {}
}

function Get-Hash($path) {
  # Opens the file for reading only, so a file that Excel has open can still be read.
  $stream = [System.IO.File]::Open($path, "Open", "Read", "ReadWrite")
  try {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    return [BitConverter]::ToString($sha.ComputeHash($stream))
  } finally { $stream.Dispose() }
}

# Returns the list of source files, or $null if the Drive cannot be read.
function Get-SourceFiles {
  try {
    if (-not (Test-Path -LiteralPath $Source -PathType Container)) { return $null }
    $files = @(Get-ChildItem -LiteralPath $Source -Filter *.xlsx -File |
      Where-Object { $_.Name -notlike "~`$*" -and $_.Name -notlike ".~*" })
    return ,$files
  } catch { return $null }
}

$script:driveWasDown = $false

function Sync-Once {
  $files = Get-SourceFiles
  if ($null -eq $files) {
    if (-not $script:driveWasDown) {
      Log "Cannot reach the shared Drive folder (not signed in, offline, or the drive is not mounted). Nothing was changed or deleted." "Yellow"
    }
    $script:driveWasDown = $true
    return
  }
  # An empty listing while the repo already has tables looks like a lost connection, not an empty folder.
  $existing = @(Get-ChildItem -LiteralPath $Dest -Filter *.xlsx -File -ErrorAction SilentlyContinue)
  if ($files.Count -eq 0 -and $existing.Count -gt 0) {
    if (-not $script:driveWasDown) {
      Log "The Drive folder shows no Excel files. Treating this as an access problem, not a deletion. Nothing was changed." "Yellow"
    }
    $script:driveWasDown = $true
    return
  }
  if ($script:driveWasDown) { Log "The shared Drive folder is reachable again." "Green" }
  $script:driveWasDown = $false

  if (-not (Test-Path -LiteralPath $Dest)) { New-Item -ItemType Directory -Path $Dest | Out-Null }
  $copied = 0
  foreach ($f in $files) {
    $target = Join-Path $Dest $f.Name
    try {
      $same = (Test-Path -LiteralPath $target) -and ((Get-Hash $f.FullName) -eq (Get-Hash $target))
      if ($same) { continue }
      # Copy to a temporary name first, then swap it in, so the repo never holds a half-written file.
      $tmp = Join-Path $Dest (".sync-" + $f.Name + ".tmp")
      Copy-Item -LiteralPath $f.FullName -Destination $tmp -Force
      Move-Item -LiteralPath $tmp -Destination $target -Force
      Log ("Updated {0}" -f $f.Name) "Green"
      $copied++
    } catch {
      Log ("Skipped {0}: {1}" -f $f.Name, $_.Exception.Message) "Yellow"
      Remove-Item -LiteralPath (Join-Path $Dest (".sync-" + $f.Name + ".tmp")) -Force -ErrorAction SilentlyContinue
    }
  }
  if ($copied -gt 0) { Log ("{0} file(s) copied. Review them in Git, then commit." -f $copied) "Cyan" }
}

Log ("Source: {0}" -f $Source)
Log ("Dest:   {0}" -f $Dest)
if (-not $At) { Sync-Once; exit 0 }

# Waits for each time in $At (Singapore time, whatever this computer's own time zone is), then syncs.
$sgt = [System.TimeZoneInfo]::FindSystemTimeZoneById("Singapore Standard Time")
function Get-NextRun {
  $nowSgt = [System.TimeZoneInfo]::ConvertTime([DateTime]::UtcNow, $sgt)
  $next = $null
  foreach ($t in $At) {
    $time = [TimeSpan]::Parse($t)
    $cand = $nowSgt.Date + $time
    if ($cand -le $nowSgt) { $cand = $cand.AddDays(1) }
    if ($null -eq $next -or $cand -lt $next) { $next = $cand }
  }
  return $next
}
Log ("Will sync at {0} Singapore time. Press Ctrl+C to stop." -f ($At -join ", "))
while ($true) {
  $next = Get-NextRun
  Log ("Next sync: {0:yyyy-MM-dd HH:mm} Singapore time." -f $next)
  while ([System.TimeZoneInfo]::ConvertTime([DateTime]::UtcNow, $sgt) -lt $next) { Start-Sleep -Seconds 20 }
  try { Sync-Once } catch { Log ("Unexpected problem: {0}" -f $_.Exception.Message) "Red" }
}
