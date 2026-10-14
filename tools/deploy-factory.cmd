@echo off
REM Deploy the factory ERP from a plain cmd.exe prompt.
REM
REM   tools\deploy-factory.cmd
REM   tools\deploy-factory.cmd --frontend
REM   tools\deploy-factory.cmd --verify
REM
REM The real work is deploy-factory.sh; deploy.mjs finds a bash to run it with.
REM This file only exists so the deploy is reachable without npm.
node "%~dp0deploy.mjs" %*
exit /b %ERRORLEVEL%
