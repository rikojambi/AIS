@echo off
setlocal
cd /d "%~dp0..\.."

echo [AIS] Membangun aplikasi...
call npm run build || goto :error

echo [AIS] Menjalankan server LAN di http://localhost:3000
echo [AIS] Tekan Ctrl+C untuk menghentikan server dengan aman.
call npm run start
exit /b %ERRORLEVEL%

:error
echo [AIS] Build gagal. Lihat pesan di atas.
pause
exit /b 1
