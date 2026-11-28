@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [ShotForge] Node.js 가 설치되어 있지 않습니다.
  echo  https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행하세요.
  echo.
  start https://nodejs.org
  pause
  exit /b 1
)
echo.
echo  ShotForge 를 시작합니다. 이 창을 닫으면 프로그램이 종료됩니다.
echo.
start "" http://127.0.0.1:3000
node server.js
pause
