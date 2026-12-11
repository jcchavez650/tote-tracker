<#
  Tote Tracker - automatic backup to a USB stick (Windows)

  Runs every hour (scheduled by install.ps1). Each run:
    1. Looks for a drive that has a "ToteTrackerBackups" folder (your USB stick).
       Not plugged in? Does nothing and tries again next hour.
    2. If today's backup isn't there yet, downloads all Tote Tracker data and scan
       photos and saves them as  ToteTrackerBackups\tote-tracker-backup-YYYY-MM-DD.zip
    3. Keeps the newest 30 backups and deletes older ones.

  Log file: %LOCALAPPDATA%\ToteTrackerBackup\backup.log
  Run by hand any time:  powershell -ExecutionPolicy Bypass -File ToteTrackerBackup.ps1 -Force
#>
param([switch]$Force)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # makes downloads much faster in Windows PowerShell
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$FunctionUrl = 'https://lqjgvpnkzhsrpusqnwkc.supabase.co/functions/v1/backup'
$PublicKey   = 'sb_publishable_S62KPFBBkPl1sASTMC55qg_uBRW_v92'   # public app key (safe to share)
$BackupToken = '__BACKUP_TOKEN__'                                  # private: keep this file to yourself
$FolderName  = 'ToteTrackerBackups'
$KeepLast    = 30

$AppDir  = Join-Path $env:LOCALAPPDATA 'ToteTrackerBackup'
$LogFile = Join-Path $AppDir 'backup.log'
New-Item -ItemType Directory -Force -Path $AppDir | Out-Null

function Write-Log([string]$Message) {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
  Write-Host $line
}

# Keep the log from growing forever
if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 512KB) {
  Get-Content $LogFile -Tail 500 | Set-Content $LogFile -Encoding UTF8
}

# 1. Find the USB stick (any ready drive with a ToteTrackerBackups folder)
$target = $null
foreach ($drive in [IO.DriveInfo]::GetDrives()) {
  if (-not $drive.IsReady) { continue }
  $candidate = Join-Path $drive.RootDirectory.FullName $FolderName
  if (Test-Path $candidate) { $target = $candidate; break }
}
if (-not $target) {
  if ($Force) { Write-Log "USB stick not found - plug it in (it needs a '$FolderName' folder)." }
  exit 0
}

# 2. One backup per day (skip quietly if today's is already there)
$today   = Get-Date -Format 'yyyy-MM-dd'
$zipName = "tote-tracker-backup-$today.zip"
$zipPath = Join-Path $target $zipName
if ((Test-Path $zipPath) -and -not $Force) { exit 0 }

$work = Join-Path $env:TEMP ('tote-backup-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
  # 3. Download everything from Tote Tracker
  $headers = @{ 'x-backup-token' = $BackupToken; 'apikey' = $PublicKey; 'Authorization' = "Bearer $PublicKey" }
  $resp = Invoke-WebRequest -Uri $FunctionUrl -Method Post -Headers $headers -ContentType 'application/json' `
            -Body '{}' -UseBasicParsing -TimeoutSec 120
  $jsonText = [Text.Encoding]::UTF8.GetString($resp.RawContentStream.ToArray())
  $data = $jsonText | ConvertFrom-Json

  $utf8 = New-Object Text.UTF8Encoding $false
  [IO.File]::WriteAllText((Join-Path $work 'tote-tracker-data.json'), $jsonText, $utf8)

  # Spreadsheet version (opens in Excel / Google Sheets)
  $toteById = @{}
  foreach ($t in @($data.totes)) { $toteById[$t.id] = $t }
  $rows = @()
  $totesWithItems = @{}
  foreach ($i in @($data.items)) {
    $t = $toteById[$i.tote_id]
    $totesWithItems[$i.tote_id] = $true
    $rows += [pscustomobject]@{
      Tote = $t.label; Location = $t.location; Tags = (@($t.tags) -join '; ')
      Item = $i.name; Quantity = $i.quantity; Notes = $i.notes
    }
  }
  foreach ($t in @($data.totes)) {
    if (-not $totesWithItems.ContainsKey($t.id)) {
      $rows += [pscustomobject]@{
        Tote = $t.label; Location = $t.location; Tags = (@($t.tags) -join '; ')
        Item = ''; Quantity = ''; Notes = ''
      }
    }
  }
  if ($rows.Count -gt 0) {
    $rows | Export-Csv -Path (Join-Path $work 'tote-inventory.csv') -NoTypeInformation -Encoding UTF8
  }

  # Scan photos
  $photoOk = 0; $photoFail = 0
  $photos = @($data.photos)
  if ($photos.Count -gt 0) {
    $photoDir = Join-Path $work 'photos'
    New-Item -ItemType Directory -Path $photoDir | Out-Null
    foreach ($p in $photos) {
      if (-not $p.download_url) { $photoFail++; continue }
      $fileName = ($p.path -replace '[\\/:*?"<>|]', '_')
      try {
        Invoke-WebRequest -Uri $p.download_url -OutFile (Join-Path $photoDir $fileName) -UseBasicParsing -TimeoutSec 120
        $photoOk++
      } catch { $photoFail++ }
    }
  }

  Set-Content -Path (Join-Path $work 'README.txt') -Encoding UTF8 -Value @"
Tote Tracker backup - $today
tote-inventory.csv       Inventory spreadsheet (Excel / Google Sheets)
tote-tracker-data.json   Complete data (totes, items, users, settings) - used to restore
photos\                  Scan photos
Not included: passwords and API keys (never backed up, for safety).
Ask Claude to restore from tote-tracker-data.json if you ever need to.
"@

  # 4. Zip it, then copy to the stick under a temp name and rename,
  #    so pulling the stick out mid-copy never leaves a half-written backup.
  $localZip = Join-Path $env:TEMP $zipName
  if (Test-Path $localZip) { Remove-Item $localZip -Force }
  Compress-Archive -Path (Join-Path $work '*') -DestinationPath $localZip
  $partial = "$zipPath.partial"
  Copy-Item $localZip $partial -Force
  Move-Item $partial $zipPath -Force
  Remove-Item $localZip -Force

  # 5. Keep only the newest backups
  Get-ChildItem -Path $target -Filter 'tote-tracker-backup-*.zip' |
    Sort-Object Name -Descending | Select-Object -Skip $KeepLast | Remove-Item -Force

  $c = $data.counts
  $msg = "Backup saved to $zipPath  ($($c.totes) totes, $($c.items) items, $photoOk photos)"
  if ($photoFail -gt 0) { $msg += "  - $photoFail photo(s) could not be downloaded" }
  Write-Log $msg
}
catch {
  $detail = $_.Exception.Message
  if ($_.Exception.Response) {
    try { $detail += ' (HTTP ' + [int]$_.Exception.Response.StatusCode + ')' } catch {}
  }
  Write-Log "Backup FAILED: $detail"
  exit 1
}
finally {
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
