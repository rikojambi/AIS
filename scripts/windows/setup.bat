@echo off
setlocal
cd /d "%~dp0..\.."

echo [AIS] Memeriksa Node.js...
node --version || goto :error
npm --version || goto :error

echo [AIS] Menginstall dependensi...
call npm install || goto :error

if not exist ".env" (
  echo [AIS] Membuat .env dari contoh...
  copy /Y ".env.example" ".env" >nul || goto :error
  echo [AIS] Ganti JWT_SECRET dan JWT_REFRESH_SECRET sebelum dipakai banyak pengguna.
)

echo [AIS] Menyiapkan migrasi dan data sistem...
call npm run db:setup || goto :error

echo [AIS] Instalasi selesai. Jalankan start-lan.bat.
exit /b 0

:error
echo [AIS] Instalasi gagal. Lihat pesan di atas.
exit /b 1
