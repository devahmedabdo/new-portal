@echo off
REM Prepare the server for the lab side — once, before the first deploy.
REM
REM   tools\bootstrap-lab.cmd
REM   tools\bootstrap-lab.cmd --check
REM
REM The real work is bootstrap-lab-server.sh; deploy.mjs finds a bash to run it.
node "%~dp0deploy.mjs" --script=bootstrap-lab-server.sh %*
exit /b %ERRORLEVEL%
