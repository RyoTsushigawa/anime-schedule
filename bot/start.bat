@echo off
title Discord Custom Commands Bot
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist .env (
  echo Missing .env file. Copy .env.example to .env and put your bot token in it.
  pause
  exit /b 1
)

rem Restart the bot whenever it stops. Close this window to stop it for good.
:loop
node bot.js
echo.
echo Bot stopped. Restarting in 5 seconds... (close this window to stop it)
timeout /t 5 /nobreak >nul
goto loop
