@echo off
title POD Panel - Mockup Motoru otomatik baslatmayi kaldir
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\POD Panel Mockup Motoru.vbs" >nul 2>nul
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*PODPanelMotor*server.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>nul
echo.
echo  Otomatik baslatma kaldirildi ve arka plandaki motor durduruldu.
echo  Panel sunucudaki motorla calismaya devam eder. Istersen Motoru-Baslat.bat ile elle acabilirsin.
echo.
pause
