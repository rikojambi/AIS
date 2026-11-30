# Instalasi AIS di Windows 10/11

## 1. Prasyarat

- Windows 10 (1903 atau lebih baru) atau Windows 11.
- Node.js **20.19+** (disarankan LTS terbaru; sudah diuji dengan v24.22.1).
- npm yang menyertai Node (sudah diuji dengan 12.2.1).
- Tidak perlu PostgreSQL, Docker, atau WSL untuk mode LAN/PGlite.

Periksa:

```cmd
node --version
npm --version
```

## 2. Instalasi

Buka Command Prompt di folder proyek, lalu jalankan:

```cmd
cd "E:\VIBE CODING\open33"
npm install
copy .env.example .env
npm run db:setup
```

`db:setup` membuat migrasi Drizzle dan mengisi data sistem (role, permission, fase kurikulum,
akun superadmin). Data disimpan di `apps/api/.data/pglite`.

## 3. Menjalankan aplikasi

### Mode pengembangan (Vite + API terpisah)

```cmd
npm run dev
```

- Web: http://localhost:5173
- API: http://localhost:3000/api/health

### Mode produksi LAN / satu port

```cmd
npm run build
npm run start
```

Buka http://localhost:3000. Fastify menyajikan frontend hasil build dari `apps/web/dist`.

## 4. Login pertama

- Username: `superadmin`
- Password: `SuperAdmin123!`

Aplikasi akan memaksa penggantian password melalui halaman **Ganti password** sebelum
mengakses dashboard. Gunakan minimal 10 karakter. Setelah password diganti, lakukan login ulang
jika diminta.

## 5. Pengaturan awal sekolah

1. Masuk ke menu **Sekolah**, tambahkan data sekolah.
2. Super admin memilih sekolah aktif lewat combo box di header. Pilihan disimpan di browser
   (`localStorage['ais.schoolContext']`) dan dikirim sebagai `schoolId` ke API.
3. Isi **Tahun Pelajaran**, **Semester**, **Jurusan**, **Mata Pelajaran**, **Guru**, **Kelas**,
   lalu **Siswa**.
4. Isi **CP, TP & Indikator** agar bank soal (Fase 2) memiliki TP yang valid.

## 6. Verifikasi instalasi

```cmd
npm test
npm run typecheck
npm run build
```

Semua perintah harus lolos. Jika port 3000 dipakai aplikasi lain, ubah `PORT` di `.env`.

## 7. Skrip Windows siap pakai

Folder `scripts/windows` berisi:

- `setup.bat` — install dependensi, buat `.env` jika belum ada, dan jalankan `db:setup`.
- `start-lan.bat` — build lalu menjalankan server LAN. Tekan **Ctrl+C** untuk berhenti dengan aman.
- `backup-data.bat` — menyalin seluruh folder `.data` ke zip di Desktop. Hentikan API lebih dulu.

Jangan memaksa proses API berhenti dengan *Task Manager → End task* atau `taskkill /F`, karena
PGlite perlu menutup database dengan rapi.

## 8. Catatan keamanan

Sebelum dipakai bersama banyak pengguna, ubah `JWT_SECRET` dan `JWT_REFRESH_SECRET` di `.env`
dengan nilai acak panjang yang berbeda. Lihat `docs/LAN_DAN_ONLINE.md`.
