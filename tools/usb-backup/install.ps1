# Tote Tracker - installs the automatic USB backup on this PC (run via INSTALL.bat)
$ErrorActionPreference = 'Stop'
$TaskName   = 'Tote Tracker Backup'
$FolderName = 'ToteTrackerBackups'

Write-Host ''
Write-Host '  Tote Tracker - automatic USB backup setup' -ForegroundColor Yellow
Write-Host '  -----------------------------------------'
Write-Host ''

# 1. Copy the backup script to a permanent spot on this PC
$here   = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppDir = Join-Path $env:LOCALAPPDATA 'ToteTrackerBackup'
New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
$script = Join-Path $AppDir 'ToteTrackerBackup.ps1'
Copy-Item (Join-Path $here 'ToteTrackerBackup.ps1') $script -Force
Write-Host "  [OK] Backup tool installed in $AppDir"

# 2. Make sure the USB stick has a ToteTrackerBackups folder
$ready = @([IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady })
$marked = @($ready | Where-Object { Test-Path (Join-Path $_.RootDirectory.FullName $FolderName) })
if ($marked.Count -gt 0) {
  Write-Host "  [OK] Found your backup USB stick: $($marked[0].Name)"
} else {
  $usb = @($ready | Where-Object { $_.DriveType -eq 'Removable' })
  if ($usb.Count -eq 0) {
    Write-Host ''
    Write-Host '  No USB stick found. Plug it in and run INSTALL.bat again.' -ForegroundColor Red
    exit 1
  }
  if ($usb.Count -eq 1) {
    $drive = $usb[0]
  } else {
    Write-Host '  Several USB drives are plugged in:'
    foreach ($d in $usb) { Write-Host ("    {0}  {1}" -f $d.Name, $d.VolumeLabel) }
    $letter = (Read-Host '  Type the letter of the stick to back up to (for example E)').Trim().TrimEnd(':', '\').ToUpper()
    $drive = $usb | Where-Object { $_.Name.ToUpper().StartsWith($letter) } | Select-Object -First 1
    if (-not $drive) { Write-Host '  That drive was not found. Run INSTALL.bat again.' -ForegroundColor Red; exit 1 }
  }
  New-Item -ItemType Directory -Path (Join-Path $drive.RootDirectory.FullName $FolderName) | Out-Null
  $label = if ($drive.VolumeLabel) { " ($($drive.VolumeLabel))" } else { '' }
  Write-Host "  [OK] Created the $FolderName folder on $($drive.Name)$label"
}

# 3. Schedule it: every hour while you're logged in. The script itself only
#    saves one backup per day, whenever the stick is plugged in.
#    conhost --headless keeps the window hidden (no flash every hour).
$psArgs   = "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$action   = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe $psArgs"
$trigger  = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
              -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Backs up Tote Tracker to the USB stick (ToteTrackerBackups folder) once a day.' -Force | Out-Null
Write-Host "  [OK] Scheduled '$TaskName' to check every hour"

# 4. Make the first backup right now
Write-Host ''
Write-Host '  Making your first backup now...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script -Force
Write-Host ''
if ($LASTEXITCODE -eq 0) {
  Write-Host '  All set! Backups will now happen automatically whenever the stick is plugged in.' -ForegroundColor Green
} else {
  Write-Host "  Setup finished, but the first backup failed - see the message above." -ForegroundColor Red
  Write-Host "  Log file: $(Join-Path $AppDir 'backup.log')"
}
