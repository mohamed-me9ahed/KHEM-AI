@echo off
title KHEM Admin Dashboard Launcher
cd /d "%~dp0"
echo ===================================================
echo   Starting KHEM Admin Dashboard...
echo   - Your web browser will open automatically.
echo   - Closing the browser tab will shut down this app.
echo ===================================================
set AUTO_SHUTDOWN=true
call npx vite --open
exit /b 0
