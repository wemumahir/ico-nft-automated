@echo off
rem Portunus Rewards Platform launcher: installs dependencies once, starts the server, opens the browser.
rem Requirements: Node.js, and Ganache running the PortunusCOIN-SentientNodes workspace (port 7545).
title Portunus Rewards Platform (close this window to stop the server)
cd /d "%~dp0..\platform"
if not exist node_modules (
  echo Installing platform dependencies...
  call npm install
)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:3000"
node server.js
pause
