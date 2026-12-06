<#
  Copies the Excel tables from the shared Google Drive into this repo.

  The Drive folder is the master copy. This script only ever copies Drive -> repo:
    - It checks the Drive folder every few seconds and copies any .xlsx file that is new
      or different (compared by content, not by date). The repo copy is overwritten.
    - It NEVER deletes anything. If the Drive is not reachable (not signed in, offline,
      drive not mounted, access lost), it reports an access problem and changes nothing.
    - It only looks at the tables folder, and only at .xlsx files.
    - It does not commit or push. After files are copied, review them and commit in Git.

  Usage (from the repo folder, in PowerShell):
      .\scripts\sync-tables.ps1            keep running and watch for changes (Ctrl+C to stop)
      .\scripts\sync-tables.ps1 -Once      check once, copy, and exit

  Options:
      -Source    the Drive tables folder (default below)
      -Dest      the repo tables folder (default: assets\tables next to this script's parent)
      -Interval  seconds between checks (default 15)
#>
param(
  [string]$Source = "H:\.shortcut-targets-by-id\1v_NxKXWyjCC73R9w03z58ZjeQ8MnEaVL\IS201\02-Final\tables",
  [string]$Dest = (Join-Path (Split-Path -Parent $PSScriptRoot) "assets\tables"),
  [int]$Interval = 15,
  [switch]$Once
)

$ErrorActionPreference = "Stop"

function Log($msg, $color = "Gray") {
  Write-Host ("[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $msg) -ForegroundColor $color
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
if ($Once) { Sync-Once; exit 0 }
Log ("Watching every {0} seconds. Press Ctrl+C to stop." -f $Interval)
while ($true) {
  try { Sync-Once } catch { Log ("Unexpected problem: {0}" -f $_.Exception.Message) "Red" }
  Start-Sleep -Seconds $Interval
}
