# AIS — Assessment Intelligence System

AIS adalah platform **CBT (Computer-Based Test)** dan **authentic assessment** untuk sekolah. Sistem ini mencakup bank soal, engine ujian dengan mode offline/sinkron, pengawasan realtime, analitik belajar, analisis psikometrik, ekspor laporan, serta backup/restore data.

Seluruh **Fase 1–8** telah selesai dan diverifikasi secara fungsional.

## Status pengembangan

| Fase | Fokus | Status |
| --- | --- | --- |
| 1 | Foundation, auth/RBAC, master data, kurikulum, audit, backup | Selesai |
| 2 | Bank soal, revisi butir, impor/ekspor DOCX & JSON | Selesai |
| 3 | Exam engine, blueprint, penilaian, offline/IndexedDB | Selesai |
| 4 | Pengawasan, integritas ujian, kiosk/SEB, WebSocket | Selesai |
| 5 | Analitik, progres belajar, pretest–posttest | Selesai |
| 6 | Psikometrik, reliabilitas, rubrik, remedial | Selesai |
| 7 | Ekspor PDF/XLSX/CSV/DOCX, backup otomatis, packaging Windows | Selesai |
| 8 | Uji beban 30/50/100/150 siswa, uji keamanan, finalisasi | Selesai |

Verifikasi terakhir: **5 file test / 56 test lulus**, `npm run typecheck` lulus, `npm run build` lulus, dan `GET /api/health` mengembalikan `status: ok`.

## Fitur utama

- **Autentikasi & keamanan**: JWT httpOnly cookie, refresh rotation, CSRF double-submit, bcryptjs, rate limit, audit trail, RBAC, dan scope sekolah.
- **Master data & kurikulum**: sekolah, tahun pelajaran, semester, jurusan, mapel, guru, kelas, siswa, CP/TP/materi/indikator, serta peta keterkaitan.
- **Bank soal**: pilihan ganda, pilihan ganda kompleks, mencocokkan, uraian singkat, revisi versi, favorit/arsip, duplikat, ekspor/impor JSON, dan impor DOCX dengan persetujuan guru.
- **Ujian**: paket soal dari blueprint, jadwal/publish, peserta, token sesi, autosave, antrean jawaban IndexedDB saat offline, sinkron manual, timer, flag, finish, dan publikasi hasil.
- **Pengawasan realtime**: event integritas, peringatan, heartbeat, terminasi sesi, mode kiosk/SEB, serta siaran WebSocket `/ws`.
- **Analitik & psikometrik**: ringkasan, per kelas, capaian TP, pretest–posttest, progres belajar, indeks kesukaran/daya pembeda, point-biserial, KR-20/Cronbach alpha, HOTS, rubrik, dan rekomendasi remedial.
- **Laporan**: ekspor server-side ke PDF, XLSX, CSV (UTF-8 BOM), dan DOCX dari data nyata yang sama dengan modul analitik/psikometrik.
- **Operasional**: backup manual, unduh/restore dengan validasi checksum, jadwal backup otomatis dengan retensi, dan skrip Windows siap pakai.

## Arsitektur singkat

```text
Browser / PWA (React + TypeScript)
   |  JSON + cookie httpOnly + header X-CSRF-Token
   v
Fastify API (Node + TypeScript)  <---- WebSocket /ws ---->  Monitoring
   |  Zod validation -> RBAC -> Service -> Audit
   v
Drizzle ORM
   |-- PGlite embedded (.data/pglite)        [default LAN]
   `-- PostgreSQL via DATABASE_URL           [MODE=online]
```

Stack utama:

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, React Query, Recharts, PWA service worker, IndexedDB.
- **Backend**: Fastify 5, TypeScript, `ws`, Zod, bcryptjs, jsonwebtoken, Drizzle ORM.
- **Database**: PGlite untuk LAN/satu komputer; PostgreSQL untuk mode online/VPS.
- **Laporan**: `pdfkit`, `exceljs`, `docx`, CSV native.
- **Testing**: Vitest dengan suite integrasi, beban, dan keamanan yang terisolasi.

Pada mode produksi LAN/online, Fastify juga menyajikan `apps/web/dist` sehingga API dan web berada dalam satu origin.

## Prasyarat

- Windows 10 (1903+) / Windows 11, atau server Linux untuk mode online.
- Node.js **20.19+** (telah diuji dengan v24.22.1).
- npm yang menyertai Node.js (telah diuji dengan v12.2.1).
- Tidak perlu PostgreSQL, Docker, atau WSL untuk mode LAN/PGlite.

## Mulai cepat

```cmd
git clone https://github.com/rikojambi/AIS.git
cd AIS
npm install
copy .env.example .env
npm run db:setup
npm run dev
```

Alamat saat development:

- Web: `http://localhost:5173`
- API health: `http://localhost:3000/api/health`

### Mode produksi LAN / satu port

```cmd
npm run build
npm run start
```

Buka `http://localhost:3000` atau `http://<IP-LAN>:3000`. Izinkan inbound TCP port 3000 pada firewall Windows untuk jaringan sekolah.

### Login pertama

- Username: `superadmin`
- Password: `SuperAdmin123!`

Aplikasi akan memaksa penggantian password sebelum dashboard dapat diakses. Gunakan minimal 10 karakter, lalu login ulang jika diminta.

> Instalasi lokal pengembangan mungkin sudah memiliki password yang diganti. Instalasi baru selalu memakai kredensial bawaan di atas.

## Mode operasional

| Mode | Perintah | Database | Akses |
| --- | --- | --- | --- |
| Development | `npm run dev` | PGlite | `http://localhost:5173` |
| LAN | `npm run build` lalu `npm run start` | PGlite | `http://<IP-LAN>:3000` |
| Online | `MODE=online` + `DATABASE_URL`, lalu build & start | PostgreSQL | Domain + HTTPS reverse proxy |

Contoh untuk mode online pada Command Prompt Windows:

```cmd
set MODE=online
set DATABASE_URL=postgres://user:password@host:5432/ais
set JWT_SECRET=ganti-dengan-string-acak-panjang
set JWT_REFRESH_SECRET=ganti-dengan-string-acak-panjang-lainnya
npm run build
npm run start
```

Gunakan HTTPS melalui Nginx/Caddy di reverse proxy; Fastify tidak perlu menangani TLS secara langsung.

## Konfigurasi

Salin `.env.example` menjadi `.env`, lalu sesuaikan:

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `MODE` | `local` | `local` untuk PGlite, `online` untuk PostgreSQL. |
| `PORT` | `3000` | Port API sekaligus web saat mode produksi. |
| `HOST` | `0.0.0.0` | Bind address API. |
| `DATABASE_URL` | contoh Postgres | Wajib diisi saat `MODE=online`. |
| `JWT_SECRET` | nilai bawaan | **Wajib diganti** sebelum produksi. |
| `JWT_REFRESH_SECRET` | nilai bawaan | **Wajib diganti** sebelum produksi. |
| `WEB_ORIGIN` | `http://localhost:5173` | Origin frontend saat development/CORS. |
| `DATA_DIR` | `./.data` | Folder PGlite, backup, dan jadwal backup. |

File `.env`, `.data/`, `cookies.txt`, `test-login.json`, dan artefak test tidak masuk repository.

## Verifikasi

```cmd
npm test
npm run typecheck
npm run build
```

Semua perintah harus lulus. Setelah `vite build`, restart API sebelum menguji halaman web karena Fastify memuat daftar aset statis saat startup.

Skrip tambahan:

- `npm run db:generate` — membuat migrasi Drizzle dari skema.
- `npm run db:seed` — mengisi data sistem tanpa menghapus data sekolah.
- `npm run db:setup` — `db:generate` + `db:seed`.

## Backup & restore

- Backup manual, unduh, dan restore tersedia di menu **System → Backup**.
- Restore memvalidasi checksum dan mengembalikan relasi/tanggal dengan aman.
- Jadwal otomatis diatur di halaman backup melalui `GET/PATCH /api/system/backup-schedule`; konfigurasinya disimpan di `DATA_DIR/backup-schedule.json`.
- Tombol **Jalankan sekarang** memicu backup tanpa menunggu jadwal.
- `scripts/windows/backup-data.bat` menyalin folder `.data` ke arsip zip di Desktop.

Hentikan API dengan **Ctrl+C** atau sinyal `SIGINT`/`SIGTERM`. Jangan gunakan `taskkill /F` atau *End task*, karena PGlite perlu menutup database dengan rapi.

## Ringkasan endpoint

| Grup | Endpoint utama |
| --- | --- |
| Auth | `/api/auth/login`, `/refresh`, `/logout`, `/me`, `/change-password` |
| Master & kurikulum | `/api/schools`, `/api/master/*`, `/api/curriculum/*` |
| Bank soal | `/api/question-banks`, `/api/questions` |
| Ujian | `/api/assessments`, `/api/exam/*` |
| Pengawasan | `/api/assessments/:id/monitor`, `/warnings`, `/events`, WebSocket `/ws` |
| Analitik | `/api/analytics/*` |
| Psikometrik | `/api/psychometrics/*` |
| Laporan | `/api/reports/export?format=pdf\|xlsx\|csv\|docx` |
| Sistem | `/api/dashboard`, `/api/audit-logs`, `/api/system/backup*`, `/api/health` |

## Struktur folder

```text
AIS/
├── apps/
│   ├── api/                 # Fastify API, modul, service, migrasi, test
│   └── web/                 # React + Vite + PWA
├── packages/
│   ├── schema/              # Skema Drizzle tunggal + tipe
│   └── shared/              # Helper murni: psikometrik, penilaian, validasi
├── docs/                    # Panduan instalasi, LAN/online, backup/restore
├── scripts/windows/         # setup.bat, start-lan.bat, backup-data.bat
├── drizzle.config.ts
├── PROJECT_PLAN.md
├── DATABASE_DESIGN.md
├── TECHNICAL_ARCHITECTURE.md
├── DEVELOPMENT_PROGRESS.md
└── README.md
```

## Dokumentasi lanjutan

- [PROJECT_PLAN.md](PROJECT_PLAN.md) — cakupan dan kriteria selesai setiap fase.
- [DATABASE_DESIGN.md](DATABASE_DESIGN.md) — desain tabel, relasi, dan audit.
- [TECHNICAL_ARCHITECTURE.md](TECHNICAL_ARCHITECTURE.md) — alur sistem, modul, endpoint, dan keamanan.
- [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md) — bukti verifikasi tiap fase.
- [INSTALASI_WINDOWS.md](docs/INSTALASI_WINDOWS.md) — langkah instalasi Windows 10/11.
- [LAN_DAN_ONLINE.md](docs/LAN_DAN_ONLINE.md) — jaringan sekolah, online/VPS, HTTPS.
- [BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) — prosedur backup, restore, dan jadwal otomatis.

## Catatan data & produksi

- Seed bawaan hanya berisi data sistem: role, permission, fase kurikulum, dan akun `superadmin`.
- Tidak ada mockup/dummy yang dijadikan hasil akhir; angka pada laporan berasal dari tabel aplikasi nyata.
- Ganti kedua rahasia JWT sebelum melayani banyak pengguna.
- Jangan commit `.env`, folder `.data`, cookie, atau berkas kredensial uji.
- Untuk penggunaan multi-user permanen di LAN, daftarkan `scripts/windows/start-lan.bat` sebagai layanan/task Windows atau jalankan dari terminal yang dikelola, bukan dari sesi agent sementara.
