@echo off
cd /d "%~dp0"
call npm run init
call npm run dev:full
pause
