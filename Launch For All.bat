@echo off
setlocal
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
cd /d "%~dp0"
if not exist "out\electron\electron\main\index.js" (
  call npm.cmd run build
)
start "" "node_modules\electron\dist\electron.exe" .
