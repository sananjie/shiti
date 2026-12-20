@echo off
cd /d "%~dp0"
if not exist "dist\index.html" (
  call npm.cmd run build
  if errorlevel 1 goto :problem
)
echo Open http://127.0.0.1:5186/ in the same browser.
echo Keep this window open while studying.
if exist "runtime\node.exe" (
  "runtime\node.exe" local.mjs --open
) else (
  node local.mjs --open
)
if not errorlevel 1 exit /b
:problem
pause
