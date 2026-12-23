@echo off
title POD Panel - Mockup Motoru
cd /d "%~dp0"
set VENV=%LOCALAPPDATA%\PODPanelMotor\venv
set PY=
where py >nul 2>nul && set PY=py -3
if not defined PY where python >nul 2>nul && set PY=python
if not defined PY (
  echo Python bulunamadi. python.org adresinden Python kurun, kurarken "Add python.exe to PATH" kutusunu isaretleyin, sonra bu dosyayi tekrar calistirin.
  pause
  exit /b 1
)
if not exist "%VENV%\Scripts\python.exe" (
  echo Ilk kurulum yapiliyor, birkac dakika surebilir...
  %PY% -m venv "%VENV%"
  "%VENV%\Scripts\python.exe" -m pip install --upgrade pip
  "%VENV%\Scripts\python.exe" -m pip install -r requirements.txt
)
"%VENV%\Scripts\python.exe" server.py
pause
