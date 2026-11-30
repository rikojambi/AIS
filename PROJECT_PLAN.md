# PROJECT PLAN — Assessment Intelligence System (AIS)

Versi: 1.0  
Tanggal: 2026-11-28  
Status: Seluruh fase 1–8 selesai dan terverifikasi (Foundation, Question Bank, Exam Engine, Server & Monitoring, Analytics, Psychometrics & Advanced Assessment, Reporting & Deployment, Finalisasi).

## 1. Komitmen teknis

Aplikasi ini dibangun sebagai sistem nyata, bukan mockup. Setiap tombol yang tersedia harus
terhubung ke API dan perubahan harus tersimpan di database. Tidak ada data dummy sebagai hasil
akhir; data awal yang dibuat hanya data sistem (role, permission, fase kurikulum, akun
superadmin) dan harus dikonfigurasi oleh sekolah melalui antarmuka.

### Stack utama (satu backend, satu dialek database)

| Lapisan | Teknologi | Catatan |
| --- | --- | --- |
| Frontend | React 19 + TypeScript + Vite | SPA, PWA, service worker manual, IndexedDB untuk antrean jawaban offline |
| Styling | Tailwind CSS v4 + komponen shadcn-style | Dark/light mode, tabel kartu, sidebar responsif |
| Backend | Node.js + TypeScript + Fastify | REST API + WebSocket dalam satu proses |
| ORM | Drizzle ORM | Satu skema untuk PGlite (LAN) dan `pg` (online) |
| Database | PostgreSQL dialect | LAN: PGlite embedded (tanpa instalasi). Online: PostgreSQL/VPS |
| Auth | JWT httpOnly cookie + refresh token + CSRF double-submit | Password di-hash bcryptjs |
| Realtime | `ws` | Monitoring ujian, presence, notifikasi |
| Testing | Vitest + supertest-style injection | Unit & integrasi API, build frontend |

### Keputusan lingkungan

Lingkungan pengembangan ini **tidak memiliki PostgreSQL server maupun Docker**. Agar aplikasi
tetap bisa dijalankan di Windows 10/11 tanpa instalasi tambahan, mode LAN memakai **PGlite**
(PostgreSQL embedded yang persisten di folder `apps/api/.data/pglite`). Mode online memakai
PostgreSQL sungguhan lewat `DATABASE_URL`. Keduanya memakai skema dan migrasi SQL yang sama,
sehingga tidak ada perbedaan struktur data.

## 2. Tahap pengembangan

### Fase 1 — Foundation (selesai)
- [x] Inspeksi lingkungan
- [x] Dokumen arsitektur & database
- [x] Monorepo, konfigurasi TypeScript, Tailwind, Vite
- [x] Migrasi + seed sistem (role, permission, fase, superadmin)
- [x] Autentikasi: login, refresh, logout, /me, CSRF, rate limit, audit login
- [x] RBAC middleware + scope multi-sekolah
- [x] CRUD master data: sekolah, tahunajaran, semester, jurusan, kelas, mapel, siswa, guru
- [x] CRUD kurikulum: CP, TP, materi, indikator, relasi TP–materi
- [x] Dashboard per role + log audit + backup/restore dasar
- [x] Testing otomatis Fase 1 (19 test: unit psikometrik + integrasi API)
- [x] Dokumentasi instalasi Windows/LAN/online/backup

### Fase 2 — Question Bank (selesai)
- [x] CRUD bank soal (scope sekolah, validasi mata pelajaran).
- [x] CRUD 4 jenis soal: pilihan ganda, pilihan ganda kompleks, uraian singkat, mencocokkan.
- [x] TP wajib; indikator harus sesuai TP; kunci/rubrik divalidasi sesuai jenis soal.
- [x] Multimedia (gambar/audio/video/dokumen), preview butir soal.
- [x] Riwayat revisi otomatis setiap perubahan + pemulihan revisi sebagai versi baru.
- [x] Duplikat, favorit, arsip, hapus lunak, filter/pencarian/paginasi.
- [x] Impor DOCX: parsing draft → koreksi & persetujuan guru → simpan.
- [x] Ekspor/impor JSON lintas sekolah/server (`ais-question-export-v1`).
- [x] Testing otomatis (21 test) + verifikasi browser end-to-end.

### Fase 3 — Exam Engine (selesai)
- [x] CRUD asesmen: mapel, mode, jadwal, durasi, KKTP, bobot, kebijakan hasil, pengacakan, publish.
- [x] Kisi-kisi/blueprint per TP, level kognitif, kesukaran, dan jumlah target.
- [x] Penyusunan soal: generate otomatis dari kisi-kisi atau tambah manual dari bank soal.
- [x] Peserta per kelas atau per siswa; status invited/ready/in_progress/finished/absent/excused.
- [x] Sesi ujian dengan token (`x-exam-token`), start/resume, heartbeat, deadline, dan finish.
- [x] Randomisasi urutan soal/opsi berdasarkan seed klien dan paket soal.
- [x] Antarmuka siswa: daftar ujian, timer, navigasi, flag, autosave, IndexedDB offline, sinkron manual.
- [x] Penilaian otomatis untuk pilihan ganda/kompleks/mencocokkan/uraian singkat + koreksi manual.
- [x] Publikasi hasil, hasil siswa, dan monitoring event ujian untuk pengawas.
- [x] Testing otomatis (27 test) + verifikasi browser end-to-end guru dan siswa.

### Fase 4 — Server & Monitoring (selesai)
- [x] WebSocket `/ws` dengan autentikasi cookie, `ping`/`pong`, reconnect otomatis, dan audit
      `realtime:connect`/`realtime:disconnect`.
- [x] Siaran realtime terarah: `exam:event`, `exam:answer`, `exam:heartbeat`, `exam:warning`,
      dan `exam:terminated` hanya untuk pengawas berizin atau siswa yang bersangkutan.
- [x] Dashboard pengawas: pilih asesmen terbit, lihat sesi/status/progres/perangkat, peringatan,
      dan 40 event terbaru; siaran langsung memicu penyegaran.
- [x] Aturan integritas bersama untuk blur/visibility, fullscreen exit, salin/tempel, menu konteks,
      devtools, dan kunci kiosk/SEB.
- [x] Peringatan pengawas dapat ditandai ditangani; sesi aktif dapat dihentikan dengan alasan,
      jawaban tetap dinilai, dan siswa menerima notifikasi realtime.
- [x] Pengaturan asesmen: peringatan perpindahan tab, blokir salin/tempel, mode kiosk/SEB, dan
      kunci kiosk; kunci salah ditolak serta diaudit sebagai `exam:kiosk_reject`.
- [x] Riwayat audit diperluas dengan detail `before`/`after`, IP, dan user agent; ekspor CSV
      menyertakan kolom tersebut.
- [x] Testing otomatis (32 test) + verifikasi browser alur kiosk, peringatan, dan penghentian.

### Fase 5 — Analytics (selesai)
- [x] Modul `/api/analytics` dengan filter sekolah, tahun pelajaran, semester, mapel, kelas, dan
      siswa; akses siswa dipaksa hanya pada data dirinya.
- [x] Ringkasan jumlah asesmen, peserta, penyelesaian, rata-rata nilai, tingkat kelulusan, dan
      skor terakhir dari `assessment_results` nyata.
- [x] Grafik tren nilai dan distribusi nilai, statistik per kelas, dan tabel ketercapaian TP dengan
      status mahir/mengembang/perlu-bimbingan.
- [x] Drill-down siswa: riwayat nilai, tren individu, penguasaan TP, dan rekomendasi
      remedial/pengayaan.
- [x] Perbandingan pretest/posttest berdasarkan pasangan siswa yang sama pada kelas dan mapel
      yang sama, lengkap dengan gain.
- [x] Hitung ulang `student_progress` dengan audit `analytics:progress_recompute`.
- [x] Testing otomatis (36 test) + verifikasi browser filter, grafik, drill-down, dan hitung ulang.

### Fase 6 — Psychometrics & Advanced Assessment (selesai)
- [x] Modul `/api/psychometrics` dengan akses guru/admin sekolah, `analytics:read`, dan scope sekolah.
- [x] Analisis butir: indeks kesukaran, daya pembeda, point-biserial, korelasi butir-total
      terkoreksi, signifikansi, interpretasi, rekomendasi, dan analisis pengecoh.
- [x] Reliabilitas KR-20/Cronbach alpha dengan riwayat `reliability_analyses`; skor manual
      `manual_scores` ikut dihitung sebagai butir benar pada penilaian esai/autentik.
- [x] HOTS quality checker: distribusi C1–C6, rasio HOTS, pemeriksaan level kognitif/indikator.
- [x] Rubrik asesmen autentik: buat, ubah, hapus, dan tampilkan kriteria/level JSON per butir
      atau per asesmen; akses rubric mutations memakai `question:update`.
- [x] Rekomendasi remedial/pengayaan dari `student_progress` nyata hasil hitung ulang analitik.
- [x] Mutasi diaudit: `psychometrics:analyze`, `rubric:create`, `rubric:update`, `rubric:delete`.
- [x] Testing otomatis (40 test) + verifikasi browser penuh, termasuk reload dan nol error konsol.

### Fase 7 — Reporting & Deployment (selesai)
- [x] Endpoint `GET /api/reports/export` di server dengan format PDF, XLSX, CSV, dan DOCX.
- [x] Data laporan dihitung dari tabel nyata: ringkasan, distribusi/tren, hasil ujian, kelas,
      capaian TP, pretest/posttest, analisis butir, reliabilitas, dan rekomendasi tindak lanjut.
- [x] Akses dibatasi `report:export` dan `resolveSchoolId`; ekspor dicatat sebagai `report:export`.
- [x] Halaman `/reports` dengan filter sekolah/asesmen/kelas/mapel/tahun/semester, pratinjau
      cakupan, dan empat tombol unduh yang menghasilkan berkas nyata.
- [x] Backup otomatis: jadwal persisten di `backup-schedule.json`, interval 1–168 jam, retensi
      0–365 hari, jalankan sekarang, audit `system.backup_auto`, dan timer dihentikan saat API close.
- [x] Halaman `/system/backups` mengelola jadwal backup otomatis dan menjalankannya sekarang.
- [x] Skrip Windows (`scripts/windows`) dan panduan instalasi/LAN/backup diperbarui.
- [x] Testing otomatis (43 test) + verifikasi browser unduh empat format dan jadwal backup.

### Fase 8 — Finalisasi (selesai)
- [x] Suite `fase8-load.test.ts` dengan DATA_DIR, JWT secret, dan IP khusus; kohort 30/50/100/150
      siswa memakai baris users/students/participants/sessions/answers/results nyata di database uji.
- [x] Beban paralel 10 permintaan per kohort pada `/api/analytics/overview`, `/api/analytics/classes`,
      dan `/api/reports/export`; status 200, jumlah peserta sesuai kohort, dan latensi <20 detik.
- [x] Akumulasi 330 siswa terbaca benar; keempat format laporan dihasilkan pada kohort terbesar.
- [x] Suite `fase8-security.test.ts`: anonymous 401, CSRF 401, token rusak 401, refresh rotation,
      brute-force 429 per IP, RBAC siswa/guru, scope dua sekolah, dan validasi input injection.
- [x] Perbaikan nyata: ZodError di error handler global kini 400 (bukan 500) dan filter `assessmentId`
      juga dipakai pada agregasi statistik kelas.
- [x] Testing otomatis akhir 56 test dari 5 file, seluruh workspace lolos typecheck dan build.
- [x] API di-start ulang setelah build; smoke test browser `/reports` dan `/system/backups` tanpa error konsol.
- [x] Dokumentasi akhir diperbarui di empat dokumen utama dan panduan Windows.

## 3. Definisi selesai Fase 1

Fase 1 dinyatakan selesai apabila:
1. `npm install`, `npm run db:setup`, `npm run dev` berhasil di Windows.
2. Login superadmin berhasil; RBAC menolak akses yang tidak diizinkan (teruji otomatis).
3. Admin sekolah dapat membuat tahun ajaran, semester, jurusan, kelas, mapel, siswa, guru,
   CP, TP, materi, dan indikator melalui UI yang tersimpan di database.
4. Dashboard menampilkan angka dari database nyata, bukan hardcode.
5. Audit log mencatat setiap mutasi.
6. Backup dan restore database dasar berfungsi.
7. `npm test` dan `npm run build` lulus.

## 4. Definisi selesai Fase 2

Fase 2 dinyatakan selesai apabila:
1. Guru dapat membuat bank soal dan soal keempat jenis melalui UI, tersimpan di database.
2. Validasi menolak soal tanpa TP, kunci ganda pada pilihan ganda, dan rubrik uraian kosong.
3. Perubahan soal menaikkan versi dan menghasilkan revisi yang dapat dipulihkan.
4. Duplikasi, favorit, arsip, pratinjau, dan hapus lunak berfungsi dari UI.
5. DOCX diparsing menjadi draft, guru dapat mengoreksi kunci, lalu menyetujui penyimpanan.
6. Ekspor JSON menghasilkan berkas yang dapat diimpor kembali ke sekolah/server lain.
7. `npm test`, `npm run typecheck`, dan `npm run build` lulus.

## 5. Definisi selesai Fase 3

Fase 3 dinyatakan selesai apabila:
1. Guru/super admin dapat membuat asesmen, kisi-kisi, soal, dan peserta melalui UI; semua
   tersimpan di database dan tampil setelah dimuat ulang.
2. Asesmen dapat diterbitkan/ditarik, dan hanya peserta yang terdaftar yang melihat ujiannya.
3. Siswa dapat memulai/melanjutkan ujian, menjawab, menandai soal, dan mengumpulkan jawaban;
   jawaban tersinkron ke server dan tersimpan sebagai `student_answers`.
4. Autosave offline masuk ke antrean IndexedDB dan berhasil disinkronkan saat koneksi kembali.
5. Penilaian otomatis dan koreksi manual menghitung ulang nilai, status kelulusan, dan
   publikasi hasil sesuai kebijakan asesmen.
6. Guru dapat melihat/menyembunyikan hasil serta event ujian (start/finish/jawaban) dari UI.
7. Siswa dapat melihat hasil akhir setelah ujian selesai sesuai `resultPolicy`.
8. `npm test`, `npm run typecheck`, dan `npm run build` lulus; tidak ada error konsol pada
   alur browser guru maupun siswa.

## 6. Definisi selesai Fase 4

Fase 4 dinyatakan selesai apabila:
1. Pengawas melihat sesi, progres jawaban, status koneksi, peringatan, dan event secara langsung
   lewat halaman `/monitor` tanpa me-refresh manual.
2. Event browser siswa (blur/visibility, fullscreen, salin/tempel, menu konteks, devtools)
   menjadi `exam_warnings` dan terkirim ke pengawas serta siswa melalui WebSocket.
3. Pengawas dapat menandai peringatan ditangani dan menghentikan sesi aktif; siswa menerima
   penghentian secara realtime dan jawaban yang tersimpan tetap dinilai.
4. Asesmen dengan mode kiosk/SEB hanya dapat dimulai dengan kunci yang benar; percobaan gagal
   tercatat di audit log.
5. Detail dan ekspor audit log menampilkan aktor, aksi, IP, user agent, serta data sebelum/sesudah.
6. `npm test`, `npm run typecheck`, dan `npm run build` lulus; API di-start ulang setelah build;
   tidak ada error konsol aplikasi pada alur pengawas maupun siswa.

## 7. Definisi selesai Fase 5

Fase 5 dinyatakan selesai apabila:
1. `/api/analytics/overview`, `/classes`, `/objectives`, `/students/:studentId`, dan
   `/pretest-posttest` mengembalikan angka yang dihitung dari jawaban dan hasil ujian nyata.
2. Filter tahun pelajaran, semester, mapel, kelas, dan siswa mengubah semua tampilan analitik;
   siswa tidak dapat melihat data siswa lain meskipun mengirim `studentId` lain.
3. Halaman `/analytics` menampilkan KPI, grafik tren dan distribusi, statistik kelas, tabel TP,
   serta drill-down per siswa tanpa data hardcode.
4. Tombol "Hitung ulang progres" menyimpan `student_progress` dan tercatat di audit log.
5. Pasangan pretest/posttest menampilkan rata-rata sebelum/sesudah dan gain untuk siswa yang
   mengikuti keduanya.
6. `npm test`, `npm run typecheck`, dan `npm run build` lulus; API di-start ulang setelah build;
   tidak ada error konsol aplikasi pada alur analitik.

## 8. Definisi selesai Fase 6

Fase 6 dinyatakan selesai apabila:
1. `POST /api/psychometrics/analyze` menghitung butir dan reliabilitas dari hasil ujian nyata,
   termasuk skor manual, lalu menyimpan `item_analyses` dan `reliability_analyses`.
2. `GET /api/psychometrics/items`, `/reliability`, `/hots`, `/authentic`, `/remedial`, dan
   `/history` menampilkan data tersimpan yang dibatasi oleh sekolah dan asesmen yang berizin.
3. Rubrik dapat dibuat, diubah, dan dihapus lewat API/UI serta tercatat di audit log.
4. Halaman `/psychometrics` merender KPI, tabel butir, grafik HOTS, checker kualitas, riwayat,
   rubrik, dan rekomendasi remedial/pengayaan tanpa data hardcode.
5. Tombol "Jalankan analisis" dan "Muat ulang" berfungsi, perubahan rubrik bertahan setelah
   memuat ulang halaman, dan tidak ada error konsol aplikasi.
6. `npm test`, `npm run typecheck`, dan `npm run build` lulus; API di-start ulang setelah build.

## 9. Definisi selesai Fase 7

Fase 7 dinyatakan selesai apabila:
1. `GET /api/reports/export` menghasilkan PDF, XLSX, CSV, dan DOCX dari data yang sudah tersimpan,
   dengan filter sekolah/asesmen/kelas/mapel/tahun/semester yang sama untuk semua format.
2. Permintaan tanpa izin `report:export` ditolak; setiap ekspor tercatat di audit log.
3. Halaman `/reports` mampu mengunduh keempat format dan menampilkan pratinjau cakupan data.
4. Jadwal backup otomatis tersimpan di JSON, dapat diubah, dijalankan sekarang, dan dibersihkan
   saat API ditutup; retensi menghapus berkas lama tanpa menghapus backup yang baru dibuat.
5. Portabel Windows memakai skrip di `scripts/windows` dan panduan di `docs/`.
6. `npm test`, `npm run typecheck`, dan `npm run build` lulus; API di-start ulang setelah build;
   tidak ada error konsol aplikasi pada alur laporan maupun pengaturan backup.

## 10. Definisi selesai Fase 8

Fase 8 dinyatakan selesai apabila:
1. Pengujian beban memakai database terpisah dan data nyata untuk 30, 50, 100, dan 150 siswa,
   bukan data hardcode pada layer API.
2. Permintaan paralel ke analitik dan ekspor laporan mengembalikan 200 dengan agregasi yang
   sesuai jumlah siswa pada masing-masing kohort serta latensi terukur di bawah batas yang ditetapkan.
3. Pengujian keamanan membuktikan autentikasi, CSRF, refresh rotation, pembatasan login per IP,
   RBAC, scope multi-sekolah, dan validasi input bekerja.
4. Setiap kegagalan uji yang menemukan bug nyata diperbaiki dan diuji ulang sampai lolos.
5. `npm test`, `npm run typecheck`, dan `npm run build` lulus dengan seluruh test dari semua fase,
   API di-start ulang setelah build, dan tidak ada error konsol aplikasi.
6. Dokumentasi akhir mencerminkan keadaan kode yang sebenarnya, termasuk skrip Windows yang ada.
