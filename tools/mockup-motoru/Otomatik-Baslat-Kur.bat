@echo off
title POD Panel - Mockup Motoru otomatik baslatma
cd /d "%~dp0"
set BASE=%LOCALAPPDATA%\PODPanelMotor
set APP=%BASE%\app
set VENV=%BASE%\venv
if not exist "%VENV%\Scripts\pythonw.exe" (
  echo Once Motoru-Baslat.bat ile ilk kurulumu yapin, sonra bunu tekrar calistirin.
  pause
  exit /b 1
)
rem calisan motor varsa durdur (yeni surum yuklensin)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*PODPanelMotor*server.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>nul
if not exist "%APP%" mkdir "%APP%"
copy /y server.py "%APP%\" >nul
copy /y mockup.py "%APP%\" >nul
copy /y _mockup_engine.py "%APP%\" >nul
set VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\POD Panel Mockup Motoru.vbs
> "%VBS%" echo Set sh = CreateObject("WScript.Shell")
>> "%VBS%" echo sh.CurrentDirectory = "%APP%"
>> "%VBS%" echo sh.Run """%VENV%\Scripts\pythonw.exe"" ""%APP%\server.py""", 0, False
wscript "%VBS%"
echo.
echo  Tamam. Mockup motoru artik Windows acilinca kendiliginden, pencere olmadan calisacak.
echo  Simdi de arka planda baslatildi. Siyah motor penceresi aciksa kapatabilirsin.
echo  Kaldirmak icin: Otomatik-Baslat-Kaldir.bat
echo.
pause
