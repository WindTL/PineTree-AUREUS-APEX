@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto missing
if not exist "node_modules\yahoo-finance2\package.json" (
  call npm install --no-audit --no-fund
  if errorlevel 1 goto failed
)
echo Opening AUREUS APEX at http://127.0.0.1:8787/
start "" powershell -NoProfile -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:8787/'"
call npm start
pause
exit /b
:missing
echo Install Node.js 22 or later from https://nodejs.org/ and try again.
pause
exit /b 1
:failed
echo Dependency installation failed. Check your connection and npm output.
pause
exit /b 1
