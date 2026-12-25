@echo off
title POD Panel - Pod Trend Radar okuyucu
cd /d "%~dp0"
where python >nul 2>nul || (echo Python kurulu degil. python.org adresinden Python 3 kurup tekrar calistirin. & pause & exit /b)
python -m pip install --quiet --disable-pip-version-check telethon requests
python okuyucu.py
pause
