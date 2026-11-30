@echo off
setlocal
cd /d "%~dp0..\.."

for /f "tokens=1-3 delims=/- " %%a in ('date /t') do set STAMP=%%c%%b%%a
for /f "tokens=1-2 delims=: " %%a in ('time /t') do set CLOCK=%%a%%b
set DEST=%USERPROFILE%\Desktop\ais-backup-%STAMP%-%CLOCK%.zip

if not exist "apps\api\.data" (
  echo [AIS] Folder data tidak ditemukan. Jalankan setup.bat dan start-lan.bat lebih dulu.
  pause
  exit /b 1
)

echo [AIS] Hentikan API dengan Ctrl+C sebelum menyalin data.
powershell -NoProfile -Command "Compress-Archive -Path 'apps\api\.data\*' -DestinationPath '%DEST%' -Force" || goto :error

echo [AIS] Salinan data dibuat: %DEST%
exit /b 0

:error
echo [AIS] Gagal membuat salinan data.
pause
exit /b 1
