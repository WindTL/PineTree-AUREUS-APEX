@echo off
setlocal
cd /d "%~dp0"

rem Reuse an already healthy loopback service instead of starting a duplicate.
powershell -NoProfile -Command "try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:8787/api/health'; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; exit 1" >nul 2>&1
if not errorlevel 1 (
  echo AUREUS APEX is already running. Opening the dashboard.
  start "" "http://127.0.0.1:8787/"
  exit /b 0
)

rem Refuse to collide with an older AUREUS process or any other service on 8787.
powershell -NoProfile -Command "try { $null=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:8787/'; exit 0 } catch { if ($_.Exception.Response) { exit 0 }; exit 1 }" >nul 2>&1
if not errorlevel 1 goto portbusy

where git >nul 2>&1
if errorlevel 1 (
  echo Git is unavailable. Starting the local checkout.
  goto startlocal
)
git diff --quiet -- && git diff --cached --quiet --
if errorlevel 1 (
  echo GitHub update skipped because the local checkout has tracked changes or could not be checked.
  goto startlocal
)
echo Updating repository with fast-forward only...
git pull --ff-only
if errorlevel 1 echo GitHub update could not be applied. Starting the local checkout.

:startlocal
where node >nul 2>&1
if errorlevel 1 goto missingnode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto missingnode

if not exist "node_modules\yahoo-finance2\package.json" (
  echo Installing local dependencies...
  call npm.cmd install --no-audit --no-fund
  if errorlevel 1 goto failed
)

echo Starting AUREUS APEX at http://127.0.0.1:8787/
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$ok=$false; 1..20 | ForEach-Object { if (-not $ok) { Start-Sleep -Milliseconds 500; try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:8787/api/health'; if ($r.StatusCode -eq 200) { $ok=$true; Start-Process 'http://127.0.0.1:8787/' } } catch {} } }"
call npm.cmd start
set "APEX_EXIT=%errorlevel%"
echo.
echo AUREUS APEX stopped. Review any error above.
pause
exit /b %APEX_EXIT%

:missingnode
echo Install Node.js 22 or later from https://nodejs.org/ and try again.
pause
exit /b 1

:failed
echo Dependency installation failed. Check npm and the errors above.
pause
exit /b 1

:portbusy
echo Port 8787 is already in use by another or older service.
echo Stop the existing server with Ctrl+C, then run this file again.
pause
exit /b 1
