@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
call npm run make
echo.
echo Termine : regarde dans out\make\zip
pause
