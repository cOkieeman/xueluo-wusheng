@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-android-release.ps1" -BuildType debug -OpenFolder
echo.
pause
