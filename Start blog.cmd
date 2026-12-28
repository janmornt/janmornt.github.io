@echo off
setlocal
cd /d "%~dp0"
where.exe node >nul 2>&1 || goto :missing
where.exe git >nul 2>&1 || goto :missing
where.exe npm.cmd >nul 2>&1 || goto :missing
if not exist "node_modules\.package-lock.json" (
  call npm.cmd ci --ignore-scripts || goto :failed
)
echo Open http://127.0.0.1:4321/admin/ after the server starts.
call npm.cmd start
if errorlevel 1 goto :failed
exit /b 0
:missing
echo Install Git and Node.js 22 or newer, then try again.
:failed
pause
exit /b 1
