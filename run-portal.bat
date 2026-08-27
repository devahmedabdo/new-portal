@echo off
setlocal

REM ---------------------------------------------------------------------------
REM  Runs the portal and opens it in the browser.
REM
REM  Double-click this file. It starts Angular's own dev server and opens
REM  http://localhost:4301 — there is no build output to copy anywhere and no
REM  web server to configure. Closing this window stops the site.
REM
REM    run-portal.bat              development (fast rebuilds, source maps)
REM    run-portal.bat production   the production build, served locally
REM
REM  Every path is quoted because the workspace folder has a space in its name
REM  ("Retm  Apps").
REM ---------------------------------------------------------------------------

cd /d "%~dp0"

set "CONFIG=%~1"
if "%CONFIG%"=="" set "CONFIG=development"

echo.
echo   Starting the portal [%CONFIG%]
echo   It will open at http://localhost:4301 once it has compiled.
echo   Leave this window open. Press Ctrl+C to stop.
echo.

REM `--open` launches the browser when the first compile succeeds, so the tab
REM never opens onto a page that is not being served yet.
call npx ng serve portal --configuration %CONFIG% --open
set "RESULT=%ERRORLEVEL%"

REM Ctrl+C is how this is meant to end, so only an actual failure is worth
REM holding the window open for — otherwise stopping the server would leave a
REM prompt behind every time.
if not "%RESULT%"=="0" (
    echo.
    echo The portal stopped with an error ^(configuration: %CONFIG%^).
    echo.
    pause
)

exit /b %RESULT%
