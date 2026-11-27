@echo off
rem Space Lab analyser capture: opens the window. Nothing is installed.
powershell -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0analyser-capture.ps1"
if errorlevel 1 pause
