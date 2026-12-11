@echo off
title Tote Tracker - Back Up Now
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\ToteTrackerBackup\ToteTrackerBackup.ps1" -Force
echo.
pause
