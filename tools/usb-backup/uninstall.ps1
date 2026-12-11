# Tote Tracker - removes the automatic USB backup from this PC (run via UNINSTALL.bat).
# Backups already on your USB stick are NOT deleted.
$TaskName = 'Tote Tracker Backup'
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Remove-Item (Join-Path $env:LOCALAPPDATA 'ToteTrackerBackup') -Recurse -Force -ErrorAction SilentlyContinue
Write-Host ''
Write-Host '  Automatic Tote Tracker backup removed. Your existing backups on the USB stick were kept.' -ForegroundColor Green
