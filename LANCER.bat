@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js nest pas installe : https://nodejs.org & pause & exit /b)
if not exist node_modules (echo Installation des dependances... & call npm install || (pause & exit /b))
call npm start
