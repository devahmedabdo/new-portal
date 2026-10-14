@echo off
REM Deploy the portal and the lab app — apps and APIs — from a
REM plain cmd.exe prompt.
REM
REM   tools\deploy-lab.cmd
REM   tools\deploy-lab.cmd --frontend
REM   tools\deploy-lab.cmd --nginx
REM   tools\deploy-lab.cmd --certs
REM   tools\deploy-lab.cmd --verify
REM
REM The real work is deploy-lab.sh; deploy.mjs finds a bash to run it with.
node "%~dp0deploy.mjs" --script=deploy-lab.sh %*
exit /b %ERRORLEVEL%
