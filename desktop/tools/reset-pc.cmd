@echo off
rem Removes Space Lab from this PC as if it had never been installed (see reset-pc.ps1).
rem   reset-pc.cmd -DryRun      only list what would be removed
rem   reset-pc.cmd              remove it (asks for administrator rights, then to type YES)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0reset-pc.ps1" %*
