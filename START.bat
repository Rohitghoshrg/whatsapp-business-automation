@echo off
title WhatsApp Business Automation
cd /d "%~dp0"
set PUPPETEER_EXECUTABLE_PATH=C:\Program Files\Google\Chrome\Application\chrome.exe
if not exist node_modules (
  echo First run: installing packages, please wait...
  call npm install
  call npm install-scripts approve puppeteer
)
echo Starting WhatsApp Business Automation...
echo Dashboard will open at http://localhost:3000
start /b cmd /c "timeout /t 6 >nul & start http://localhost:3000"
call npm start
pause
