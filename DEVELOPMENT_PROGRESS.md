# DEVELOPMENT PROGRESS — AIS

## 2026-11-28

### Fase 1 — Foundation: SELESAI

Fase 1 sudah berfungsi end-to-end di Windows 10/11, baik melalui API maupun antarmuka web.
Tidak ada fitur yang dihapus; seluruh pekerjaan berikut tetap dipertahankan saat masuk Fase 2.

#### Yang sudah dibangun

- Monorepo npm workspaces: `@ais/shared`, `@ais/schema`, `@ais/api`, `@ais/web`.
- Skema Drizzle tunggal (48 tabel PostgreSQL) + migrasi SQL + seed sistem:
  5 role, 33 permission, 6 fase Kurikulum Merdeka, akun `superadmin`.
- API Fastify: health check, auth (login/refresh/logout/me/change-password), JWT httpOnly,
  refresh rotation, CSRF double-submit, bcryptjs, rate limit, audit login, RBAC, scope sekolah.
- CRUD master data: sekolah, tahun pelajaran, semester, jurusan, mata pelajaran, kelas,
  siswa, guru (akun + profil dibuat dalam satu transaksi).
- Kurikulum: CP, TP, materi, indikator, peta keterkaitan CP → TP → indikator.
- Dashboard ringkasan dari database nyata; audit log dengan filter/pagination/CSV.
- Backup penuh, unduh berkas, restore dengan validasi checksum, WebSockets `/ws`.
- Frontend React 19 + TypeScript + Vite + Tailwind v4: login, ganti password, shell responsif,
  pemilih sekolah aktif untuk super admin, CRUD pages, kurikulum, audit, backup, PWA.
- Dokumentasi: `PROJECT_PLAN.md`, `DATABASE_DESIGN.md`, `TECHNICAL_ARCHITECTURE.md`,
  `docs/INSTALASI_WINDOWS.md`, `docs/LAN_DAN_ONLINE.md`, `docs/BACKUP_RESTORE.md`.

#### Perbaikan yang ditemukan saat pengujian

- Error handler dipasang sebelum rute didaftarkan agar envelope error `{ error: {...} }`
  konsisten untuk AppError maupun error validasi Fastify.
- Deteksi error unik/foreign key Drizzle diperbaiki dengan memeriksa `error.cause`.
- Scope CRUD untuk tabel `schools` memakai kolom `id` karena tabel itu tidak punya `school_id`.
- Audit log/admin dan dashboard kini menyertakan entri global (`school_id = NULL`) untuk
  super admin yang sedang memilih satu sekolah.
- Restore backup diperbaiki: string tanggal dari JSON dikembalikan menjadi `Date` sebelum
  ditulis ke kolom `timestamp`/`date` Drizzle. Sebelumnya restore gagal dengan
  `value.toISOString is not a function`; regression test ditambahkan.
- Riwayat backup ikut dicadangkan dan dikembalikan setelah `TRUNCATE ... CASCADE`. Sebelumnya
  baris backup ikut terhapus karena foreign key ke `users`; kini backup yang sedang dipulihkan
  juga didaftarkan ulang. Regression test ditambahkan.

#### Verifikasi otomatis

| Perintah | Hasil |
| --- | --- |
| `node --version` | v24.22.1 |
| `npm --version` | 12.2.1 |
| `npm install` | Sukses (324 paket; peringatan install script tidak menghalangi build/test) |
| `npm run db:generate` | Migrasi `0000_tricky_ultragirl.sql` dihasilkan |
| `npm run db:seed` | Seed PGlite lokal sukses |
| `npm test` | 2 file test, 19 test lulus (unit psikometrik + integrasi API) |
| `npm run typecheck` | Semua workspace lulus |
| `npm run build` | Semua workspace lulus; Vite menghasilkan `apps/web/dist` |

#### Verifikasi manual via browser (http://localhost:3000)

- Login `superadmin` → halaman wajib ganti password → password berhasil diubah dan audit tercatat.
- Membuat sekolah melalui UI; super admin otomatis memilih sekolah tersebut (tersimpan di
  `localStorage['ais.schoolContext']`).
- Dashboard menampilkan angka nyata (`Sekolah 1`) dan aktivitas terbaru dari `audit_logs`.
- Membuat melalui UI: tahun pelajaran 2026/2027, semester Ganjil, jurusan TKJ, mapel MTK,
  guru, kelas X TKJ 1, siswa; mengubah siswa untuk menautkan kelas.
- Membuat CP/TP/materi/indikator melalui UI; tab Peta Keterkaitan menampilkan
  `CP.MTK.1 → TP.MTK.1 → 1 indikator`.
- Audit log menampilkan seluruh mutasi tersebut. Backup dibuat dengan catatan, berkas
  dapat diunduh (HTTP 200, JSON ~29 KB), dan alur restore diuji dua kali: restore pertama
  menemukan bug tanggal/riwayat backup, perbaikan diuji ulang hingga sukses; setelah restore
  riwayat dua berkas tetap tampil dan dashboard kembali menampilkan 1 sekolah, 1 siswa,
  1 guru, 1 kelas, 1 mapel, dan 1 TP.
- Tidak ada error konsol aplikasi pada alur di atas (403 yang pernah muncul berasal dari
  permintaan uji manual tanpa `schoolId`, bukan dari aplikasi).

#### Status saat ini

- Fase 1 dinyatakan **selesai** sesuai definisi selesai di `PROJECT_PLAN.md`.
- Kredensial bawaan `superadmin / SuperAdmin123!` sudah diganti di instalasi lokal menjadi
  `SuperAdminBaru123!`; instalasi baru tetap memakai kredensial bawaan dan wajib menggantinya.
- `JWT_SECRET`/`JWT_REFRESH_SECRET` masih memakai nilai bawaan pada instalasi lokal; wajib
  diganti sebelum produksi (lihat `docs/LAN_DAN_ONLINE.md`).
- Berikutnya: **Fase 2 — Question Bank** (dikerjakan tanpa mengubah arsitektur dan tanpa
  menghapus fitur Fase 1).

### Fase 2 — Question Bank: SELESAI

Fase 2 berfungsi end-to-end melalui API dan antarmuka web. Fase 1 tetap utuh.

#### Yang sudah dibangun

- API `/api/question-banks` (CRUD, scope sekolah, validasi mapel) memakai pabrik CRUD yang sama
  dengan modul master, ditambah validasi `subjectId` sebelum simpan.
- API `/api/questions`: daftar dengan filter bank/mapel/TP/jenis/arsip/favorit/pencarian +
  pagination, detail, buat, ubah, hapus lunak, duplikat, arsip, favorit, riwayat revisi,
  pemulihan revisi, ekspor JSON, impor JSON, pratinjau DOCX, dan komit DOCX.
- Validasi bersama `validateQuestionDraft`: TP wajib, pilihan ganda tepat satu kunci,
  pilihan ganda kompleks minimal dua kunci, mencocokkan minimal dua pasangan, uraian singkat
  wajib memiliki `rubric.acceptedAnswers`. Indikator harus berada di bawah TP yang dipilih,
  dan mapel soal harus sama dengan mapel bank soal.
- Setiap pembuatan/perubahan/pemulihan menyimpan snapshot lengkap (soal + opsi + pasangan +
  media) ke `question_revisions` dengan nomor versi.
- Impor DOCX tanpa dependensi baru: pembaca ZIP minimal mengambil `word/document.xml`,
  heuristik parser menghasilkan draft (nomor soal, opsi A–D, `Jawaban:`, `Pembahasan:`).
  Draft **tidak langsung disimpan**; guru memilih bank, TP, mengoreksi kunci, lalu menyetujui.
- Halaman web `Bank Soal` dengan empat tab: Bank Soal, Butir Soal, Impor DOCX, Ekspor/Impor.
  Editor dinamis untuk opsi, pasangan, accepted answers, media, bobot, level kognitif,
  dan catatan perubahan. Navigasi/route Fase 2 diaktifkan.

#### Perbaikan yang ditemukan saat pengujian

- `serializeQuestion` mengembalikan objek `question` bersarang sehingga klien tidak menerima
  `id`, `version`, dan kolom soal lainnya. Sekarang kolom soal diratakan sebelum dikirim.
- Endpoint aksi (`duplicate`, `archive`, `restore`, `delete`) gagal pada uji integrasi karena
  permintaan POST dengan header `Content-Type: application/json` tetapi body kosong. Uji
  memakai header tanpa content-type untuk permintaan tanpa body (sesuai perilaku `apiClient`).
- Filter arsip sebelumnya hanya diterapkan ketika parameter `isArchived` diisi, sehingga
  nilai `"false"` tidak menyaring soal aktif. Sekarang filter selalu diterapkan.
- Pemetaan bank → mapel di editor sebelumnya hanya cocok berdasarkan label, sehingga mapel
  tidak terisi otomatis. Sekarang dibaca dari `subjectId` bank melalui API.
- Aset frontend baru tidak langsung tersedia bila server API sudah berjalan saat `vite build`
  (@fastify/static memuat daftar berkas saat start). Server di-start ulang setelah build.

#### Verifikasi otomatis

| Perintah | Hasil |
| --- | --- |
| `npm test` | 2 file test, 21 test lulus (tambahan: bank soal, 4 jenis soal, validasi kunci, revisi, ekspor/impor JSON, impor DOCX) |
| `npm run typecheck` | Semua workspace lulus |
| `npm run build` | Semua workspace lulus; `apps/web/dist` berisi bundle terbaru |

#### Verifikasi manual via browser (http://localhost:3000/questions)

- Membuat bank soal `Bank MTK SMA 1` (mapel Matematika) melalui UI; tampil di tabel dengan status Aktif.
- Membuat soal pilihan ganda dengan 4 opsi dan kunci B; pratinjau menampilkan kunci pada opsi B.
- Mengubah soal: versi naik ke v2 dan revisi bertambah. Memulihkan revisi v1 menghasilkan v4
  dan teks soal kembali ke `Berapakah hasil dari 2 + 3?` tanpa menghapus riwayat.
- Favorit, duplikasi, dan arsip berfungsi; daftar aktif menyembunyikan soal terarsip, filter
  Arsip menampilkannya kembali.
- Ekspor JSON menghasilkan berkas (~5,7 KB); impor satu butir dari JSON berhasil.
- Mengunggah DOCX minimal menghasilkan 1 draft dengan 4 opsi; setelah bank dan TP dipilih,
  persetujuan guru menyimpan soal. Pratinjau soal hasil DOCX menunjukkan kunci B dan pembahasan.
- Tidak ada error konsol aplikasi pada alur Fase 2.

#### Status saat ini

- Fase 2 dinyatakan **selesai** sesuai definisi selesai di `PROJECT_PLAN.md`.
- Berikutnya: **Fase 3 — Exam Engine** (paket & blueprint, jadwal, peserta, antarmuka siswa,
  auto-save/IndexedDB, penilaian), tanpa mengubah arsitektur dan tanpa menghapus fitur sebelumnya.

### Fase 3 — Exam Engine: SELESAI

Fase 3 berfungsi end-to-end melalui API dan antarmuka web. Fase 1 dan Fase 2 tetap utuh.

#### Yang sudah dibangun

- API `/api/assessments`: CRUD, detail dengan kisi-kisi, generate soal dari blueprint,
  tambah/hapus soal, peserta per kelas/per orang, ubah status peserta, publish/unpublish,
  daftar hasil, publikasi hasil, koreksi manual, dan event ujian.
- API `/api/exam`: daftar ujian siswa, start/resume dengan token sesi (`x-exam-token`),
  heartbeat, sync jawaban, event integritas, finish, dan hasil siswa.
- `scoreAnswer(...)` di `@ais/shared` menilai pilihan ganda, pilihan ganda kompleks,
  uraian singkat (`acceptedAnswers`), dan mencocokkan; koreksi manual menggantikan nilai
  otomatis lalu menghitung ulang `assessment_results`.
- RBAC diperbarui: siswa hanya memiliki `exam:take` dan `analytics:read`; permission dan
  grant role disinkronkan ulang oleh `seedDatabase()` pada database yang sudah ada.
- Halaman `Asesmen & Ujian` dengan tab Kisi-kisi, Soal, Peserta, Hasil, dan Event.
- Halaman `Ujian Saya` untuk siswa: daftar ujian, timer/deadline, navigasi soal, flag,
  autosave debounced, antrean IndexedDB, sinkron manual, kumpulkan jawaban, dan hasil akhir.
- Unique constraint `assessment_question_unique(assessment_id, question_id)` dipertahankan;
  penempatan soal memakai satu `packageLabel` per butir dalam asesmen.

#### Perbaikan yang ditemukan saat pengujian

- `audit()` dipanggil di luar `db.transaction(...)` agar tidak menimpa transaksi mutasi.
- Generate soal dari kisi-kisi sebelumnya berisiko menabrak unique constraint jika tombol
  ditekan dua kali; kini generate memakai penggantian terkontrol (`replace`) dan endpoint
  hapus soal ditambahkan untuk koreksi susunan paket.
- Seed permission/role disinkronkan ulang agar perubahan permission siswa langsung berlaku
  pada database lokal yang sudah ada (tanpa perlu reset data sekolah).
- Skrip simulasi offline pada browser semula tidak cocok karena `URL` bukan `string`;
  setelah skrip uji diperbaiki, antrean IndexedDB dan tombol Sinkron terverifikasi. Ini bukan
  bug aplikasi.

#### Verifikasi otomatis

| Perintah | Hasil |
| --- | --- |
| `npm test` | 2 file test, 27 test lulus (unit penilaian + integrasi API Fase 1–3) |
| `npm run typecheck` | Semua workspace lulus |
| `npm run build` | Semua workspace lulus; `apps/web/dist` berisi bundle terbaru |

#### Verifikasi manual via browser (http://localhost:3000)

- Super admin membuat asesmen `Ujian Fase 3 Verifikasi` (Matematika, formatif, 60 menit),
  menambah kisi-kisi TP.MTK.1/C2 target 1 soal, generate dari kisi-kisi, dan soal muncul
  di tab Soal dengan 1 poin.
- Peserta ditambahkan dari kelas `X TKJ 1`; status diubah ke `ready`; tombol Terbitkan
  mengubah asesmen menjadi `Terbit` dan keduanya tampil setelah dimuat ulang.
- Akun siswa `siswa.contoh` diberi password uji, login, wajib ganti password terpenuhi,
  lalu membuka `Ujian Saya`: ujian tampil dengan status dapat dimulai.
- Siswa memulai ujian, memilih opsi B, menandai soal, mengubah jawaban menjadi D/C;
  jawaban tersinkron (`student_answers` berisi `answer: ["C"]`, `flagged: true`).
- Simulasi koneksi putus: perubahan jawaban masuk ke IndexedDB (`ais-exam-offline`) dengan
  status "Tersimpan lokal"; setelah koneksi kembali, tombol Sinkron mengirim antrean dan
  antrean menjadi kosong.
- Siswa mengumpulkan jawaban; status ujian menjadi `Selesai`, tombol "Lihat hasil" menampilkan
  nilai 0/1 (0%, Belum lulus) sesuai jawaban yang salah.
- Super admin membuka tab Hasil: nilai 0/1 tampil dan sudah `Terbit`; koreksi manual dengan
  nilai 1 menghitung ulang menjadi 1/1 (100%, Lulus). Tombol Sembunyikan hasil dan
  Publikasikan hasil keduanya mengubah `publishedAt` di database.
- Tab Event menampilkan `session:start` dan `session:finish` beserta session id dan waktu.
- Tombol Tarik publish dan Terbitkan pada detail asesmen keduanya berfungsi; kondisi akhir
  dikembalikan ke asesmen terbit dengan hasil terbit.
- Tidak ada error konsol aplikasi pada alur guru maupun siswa; API di-start ulang setelah
  build agar aset Vite terbaru tersajikan.

#### Status saat ini

- Fase 3 dinyatakan **selesai** sesuai definisi selesai di `PROJECT_PLAN.md`.
- Data uji lokal (`Ujian Fase 3 Verifikasi`, peserta `Siswa Contoh`, nilai koreksi manual)
  sengaja dipertahankan sebagai bukti alur end-to-end, bukan data dummy bawaan.
- Berikutnya saat itu: **Fase 4 — Server & Monitoring** (WebSocket realtime, dashboard pengawas,
  peringatan, batasan teknis browser, opsi SEB/kiosk, audit trail lengkap) — kini selesai,
  lihat bagian berikutnya.

### Fase 4 — Server & Monitoring: SELESAI

Fase 4 berfungsi end-to-end melalui API, WebSocket, dan antarmuka web. Fase 1–3 tetap utuh.

#### Yang sudah dibangun

- WebSocket `/ws` dengan identitas dari cookie `ais_access` (tanpa token di URL), `ping`/`pong`,
  reconnect otomatis di klien, serta audit `realtime:connect`/`realtime:disconnect`.
- Helper siaran berizin: `broadcastToMonitors` untuk klien dengan `exam:monitor` di sekolah yang
  sama (`exam:event`, `exam:answer`, `exam:heartbeat`, `exam:warning`) dan `broadcastToUsers`
  untuk peringatan siswa serta `exam:terminated`.
- Halaman `/monitor`: pilih asesmen terbit, tabel sesi (status, progres jawaban, IP/perangkat,
  `last_seen_at`), tabel peringatan integritas, dan 40 event terbaru; data awal lewat HTTP dan
  penyegaran langsung lewat WebSocket.
- Aturan integritas bersama di `@ais/shared` (`EXAM_INTEGRITY_RULES`) mencakup perpindahan
  tab/jendela, keluar fullscreen, salin/tempel, menu konteks, devtools, dan kunci kiosk/SEB.
  Event lama `tab_blur` dinormalkan menjadi `window_blur` di server.
- `ExamPage` memasang pengaman browser hanya selama sesi aktif, mengirim heartbeat, menampilkan
  peringatan pengawas secara realtime, dan menghentikan ujian saat sesi di-terminate.
- Pengaturan asesmen `assessment.settings.monitoring`: `warnOnTabSwitch`, `blockCopyPaste`,
  `kioskMode`, dan `sebKey`. Kunci SEB tidak dikirim ke daftar ujian siswa.
- Endpoint pengawas: `GET /api/assessments/:id/monitor`, `GET /api/assessments/:id/warnings`,
  `POST /api/exam-warnings/:warningId/acknowledge`, dan
  `POST /api/assessments/:id/sessions/:sessionId/terminate`.
- `exam:kiosk_reject` diaudit saat kunci kiosk salah; detail audit menampilkan `before`/`after`,
  IP, dan user agent; ekspor CSV menyertakan kolom tersebut.

#### Perbaikan yang ditemukan saat pengujian

- `forbidden(...)` di `errors.ts` belum meneruskan `details`, sehingga penanda
  `ruleCode: 'seb_key_mismatch'` hilang sebelum sampai ke route. Setelah helper diperbaiki,
  route dapat mengaudit penolakan kiosk dan test integrasi menemukan entri
  `exam:kiosk_reject` dari `GET /api/audit-logs`.
- Filter `?action=...` pada `/api/audit-logs` dipakai test agar penolakan kiosk tidak tertutup
  oleh entri audit lain pada halaman pertama.

#### Verifikasi otomatis

| Perintah | Hasil |
| --- | --- |
| `npm test` | 3 file test, 32 test lulus (tambahan: aturan integritas dan alur Fase 4) |
| `npm run typecheck` | Semua workspace lulus |
| `npm run build` | Semua workspace lulus; `apps/web/dist` berisi bundle terbaru |
| Restart API | `npm run start --workspace @ais/api`; `/api/health` mengembalikan `status: ok` |

#### Verifikasi manual via browser (http://localhost:3000)

- Super admin membuat `Ujian Fase 4 Verifikasi` dari halaman asesmen dengan mode kiosk aktif
  dan kunci `kunci-fase4-browser`, lalu menambah soal/peserta dan menerbitkannya.
- Siswa `siswa.contoh` membuka `/exam`: tombol "Mulai ujian" tetap nonaktif sampai kunci kiosk
  diisi; kunci salah ditolak (HTTP 403 + pesan kunci kiosk) dan kunci benar memulai sesi.
- Saat ujian berjalan, memicu `copy` dan `F12` menghasilkan dua peringatan
  (`copy_attempt`, `devtools_attempt`) yang tampil di panel siswa, ARIA live region, dan
  terkirim ke pengawas lewat WebSocket.
- Pengawas menghentikan sesi dengan alasan lewat endpoint terminate; status sesi berubah
  menjadi `terminated`, hasil dihitung ulang (0/1), dan klien siswa menerima notifikasi
  realtime lalu kembali ke daftar ujian.
- Di `/monitor`, asesmen Fase 4 menampilkan sesi `terminated`, peringatan
  `copy_attempt`/`devtools_attempt`, dan event; tombol "Tangani" mengubah status menjadi
  "Ditangani" tanpa error konsol.
- Di `/audit`, tombol "Detail" menampilkan aksi, aktor, IP, user agent, serta data
  sebelum/sesudah. "Ekspor halaman ini (CSV)" menghasilkan
  `audit-log-*.csv` dengan header `waktu,aktor,aksi,entitas,id_entitas,ip,user_agent,sebelum,sesudah`.
- Tidak ada error konsol aplikasi pada alur Fase 4 setelah restart API pasca-build.

#### Status saat ini

- Fase 4 dinyatakan **selesai** sesuai definisi selesai di `PROJECT_PLAN.md`.
- Data uji lokal (`Ujian Fase 4 Verifikasi`, sesi terminated, peringatan) sengaja dipertahankan
  sebagai bukti alur end-to-end, bukan data dummy bawaan.
- Berikutnya saat itu: **Fase 5 — Analytics** (nilai, ketercapaian TP, statistik kelas, grafik,
  drill-down, pretest/posttest), tanpa mengubah arsitektur dan tanpa menghapus fitur sebelumnya.

### Fase 5 — Analytics: SELESAI

Fase 5 berfungsi end-to-end melalui REST API dan halaman `/analytics`. Fase 1–4 tetap utuh.

#### Yang diimplementasikan

- Modul baru `apps/api/src/modules/analytics` (`schemas.ts`, `service.ts`, `routes.ts`) didaftarkan
  di `apps/api/src/app.ts` setelah modul dashboard.
- Endpoint `GET /api/analytics/options`, `/overview`, `/classes`, `/objectives`, `/students`,
  `/students/:studentId`, `/pretest-posttest`, dan `POST /api/analytics/progress/recompute`.
- Semua query memakai `resolveSchoolId(ctx, schoolId)` dan join eksplisits; siswa dipaksa melihat
  profilnya sendiri, dan `studentAnalytics` menolak `studentId` lain dengan 404.
- Ringkasan, tren, distribusi, statistik kelas, dan ketercapaian TP dihitung dari
  `assessment_results`, `assessment_participants`, `student_answers`, `questions`, dan
  `learningObjectives`. Status TP: `mahir` ≥ 80%, `mengembang` ≥ 60%, sisanya `perlu-bimbingan`.
- Pasangan pretest/posttest dicocokkan per mapel, kelas, dan siswa yang sama; `gain` dihitung dari
  selisih rata-rata posttest dan pretest.
- `POST /api/analytics/progress/recompute` menulis ulang `student_progress` untuk cakupan filter
  (dalam transaksi) lalu mengaudit `analytics:progress_recompute` di luar transaksi.
- Halaman baru `apps/web/src/pages/AnalyticsPage.tsx` memakai `recharts` (sudah terpasang) untuk
  grafik tren/distribusi, filter tahun/semester/mapel/kelas/siswa, tabel kelas dan TP, modal
  daftar siswa, modal drill-down siswa, dan tombol hitung ulang progres.
- Navigasi dan rute `/analytics` ditambahkan di `apps/web/src/App.tsx`; tautan cepat ditambahkan di
  `DashboardPage.tsx`.

#### Verifikasi otomatis

| Perintah | Hasil |
| --- | --- |
| `npm test` | 3 file test, 36 test lulus (4 test Fase 5 baru) |
| `npm run typecheck` | Semua workspace lulus |
| `npm run build` | Semua workspace lulus; `apps/web/dist` berisi bundle terbaru |
| Restart API | `npm run start --workspace @ais/api`; `/api/health` mengembalikan `status: ok` |
| Probe API nyata | Login superadmin, 6 endpoint GET analytics mengembalikan 200; recompute mengembalikan `{"rows":1,"students":1}` |

Test integrasi Fase 5 mencakup ringkasan/distribusi/tren, statistik kelas, ketercapaian TP,
drill-down siswa, pembatasan akses siswa, audit recompute, dan pasangan pretest/posttest dengan
gain 40 poin (40% → 80%).

#### Verifikasi manual via browser (http://localhost:3000)

- Super admin membuka `/analytics`: KPI menunjukkan 2 asesmen, 2 peserta, rata-rata 50%, dan
  tingkat kelulusan 50% sesuai data ujian nyata.
- Grafik "Tren nilai" dan "Distribusi nilai" merender data dari API (bukan placeholder).
- Tabel "Statistik kelas" menampilkan `X TKJ 1` dengan 2 peserta, 2 asesmen, 100% selesai,
  rata-rata 50%, dan kelulusan 50%.
- Tabel "Ketercapaian Tujuan Pembelajaran" menampilkan `TP.MTK.1` dengan status
  `perlu-bimbingan`; tombol "Lihat siswa" membuka modal daftar siswa kelas tersebut.
- Tombol "Detail" pada modal siswa membuka drill-down: `Analitik Siswa Contoh`, rata-rata 50%,
  tertinggi 100%, terendah 0%, grafik tren, rekomendasi `remedial TP.MTK.1`, dan riwayat dua nilai.
- Tombol "Hitung ulang progres" menghasilkan notifikasi `Progres diperbarui: 1 capaian TP dari
  1 siswa` dan memuat ulang tabel tanpa error konsol.
- Tidak ada error konsol aplikasi setelah reload halaman `/analytics` pasca-restart API.

#### Status saat ini

- Fase 5 dinyatakan **selesai** sesuai definisi selesai di `PROJECT_PLAN.md`.
- Data uji lokal (hasil ujian Fase 3/Fase 4 dan recompute progres) dipertahankan sebagai bukti alur
  end-to-end, bukan data dummy bawaan.
- Berikutnya: **Fase 6 — Psychometrics & Advanced Assessment** (indeks kesukaran/daya pembeda,
  KR-20/Cronbach, pengecoh, riwayat analisis, HOTS, rubrik, remedial/pengayaan).

### Fase 6 — Psychometrics & Advanced Assessment: SELESAI

Fase 6 berfungsi end-to-end melalui REST API dan halaman `/psychometrics`. Fase 1–5 tetap utuh.

#### Yang diimplementasikan

- Modul baru `apps/api/src/modules/psychometrics` (`schemas.ts`, `service.ts`, `routes.ts`)
  didaftarkan di `apps/api/src/app.ts`.
- Endpoint `GET /api/psychometrics/assessments`, `POST /analyze`, `GET /items`,
  `GET /items/:questionId/history`, `GET /reliability`, `GET /hots`, `GET /authentic`,
  `GET/POST/PATCH/DELETE /rubrics`, `GET /remedial`, dan `GET /history`.
- Semua endpoint memakai `requireAuth` + `requirePermission('analytics:read')` +
  `requireRole('teacher','school_admin')`; mutasi rubrik memakai `question:update`.
  `resolveSchoolId(ctx, schoolId)` membatasi data ke sekolah aktif.
- Analisis memakai helper murni di `@ais/shared` dan menulis `item_analyses` serta
  `reliability_analyses` untuk perbandingan riwayat. Perhitungan mencakup indeks kesukaran,
  daya pembeda, point-biserial, korelasi butir-total terkoreksi, signifikansi, interpretasi,
  rekomendasi, dan analisis pengecoh. Nilai `manual_scores` ikut dihitung sebagai butir benar.
- HOTS checker merangkum distribusi C1–C6, rasio HOTS, serta butir yang belum memiliki level
  kognitif/indikator. Modul autentik menggabungkan rubrik dan penilaian manual.
- Rekomendasi remedial/pengayaan dibaca dari `student_progress` nyata yang diisi oleh
  `POST /api/analytics/progress/recompute`.
- Halaman baru `apps/web/src/pages/PsychometricsPage.tsx` menampilkan KPI, tabel butir,
  grafik `recharts`, checker HOTS, riwayat reliabilitas/butir, editor rubrik berbasis modal,
  dan tabel remedial. Rute/navigasi ditambahkan di `App.tsx`; tautan cepat di `DashboardPage.tsx`.
- Audit dicatat untuk `psychometrics:analyze`, `rubric:create`, `rubric:update`, dan
  `rubric:delete`.

#### Perbaikan yang ditemukan saat pengujian

- `apiClient` mengirim `schoolId` sebagai query, tetapi skema mutasi psikometrik membacanya dari
  body sehingga `POST /analyze` mengembalikan 403 "Pilih sekolah terlebih dahulu". Helper
  `inputOf(request)` sekarang menggabungkan query dan body untuk endpoint mutasi; tes integrasi
  yang memakai body tetap lolos.
- Analisis awal mengabaikan `manual_scores`, sehingga butir esai/autentik selalu tampil sukar.
  Service sekarang menggabungkan skor manual dengan `student_answers`; satu test integrasi
  diperkuat untuk memastikan indeks kesukaran butir koreksi manual lebih dari nol.
- Pemulihan backup lokal gagal diaudit karena actor session sudah diganti oleh restore, sehingga
  foreign key `audit_logs_actor_id_users_id_fk` dilanggar. `restoreBackup` kini menyimpan
  `actor_id = NULL` bila actor tidak lagi ada; alur restore diuji ulang hingga 200.
- Data PGlite lokal sempat rusak akibat penghentian paksa (`taskkill /F`). Data dipulihkan dari
  `ais-backup-1795863509214.json`, dan seluruh shutdown berikutnya memakai sinyal/API graceful.
  Ini adalah insiden lingkungan, bukan bug aplikasi; status akhir API kembali `status: ok`.

#### Verifikasi otomatis

| Perintah | Hasil |
| --- | --- |
| `npm test` | 3 file test, 40 test lulus (4 test Fase 6 baru) |
| `npm run typecheck` | Semua workspace lulus |
| `npm run build` | Semua workspace lulus; hanya peringatan ukuran chunk Vite >500 kB |
| Restart API | `npm run start --workspace @ais/api`; `/api/health` mengembalikan `status: ok` |
| Probe API nyata | Login superadmin, `POST /analyze` menghasilkan `sampleSize: 3`, `itemCount: 2`, `coefficient: 0.6667`; seluruh endpoint GET psikometrik 200 |

#### Verifikasi manual via browser (http://localhost:3000)

- Super admin login, memilih sekolah `SMA Negeri 1 Contoh`, membuka `/psychometrics`, lalu
  memilih asesmen `Ujian Verifikasi Psikometrik — Matematika`.
- Tombol "Jalankan analisis" menampilkan notifikasi sukses; KPI berubah menjadi Responden 3,
  Butir 2, Reliabilitas 0.6667, HOTS 50%, dan teks "Hasil terakhir" muncul.
- Tabel butir menampilkan dua butir nyata dengan nilai kesukaran/daya pembeda/point-biserial,
  interpretasi, dan rekomendasi `pertahankan` serta `revisi-sukar`. Grafik C1–C6 dan checker
  HOTS ("Komposisi HOTS sudah memadai") tampil dari API.
- Riwayat reliabilitas dan riwayat analisis butir menampilkan entri dengan waktu berbeda setelah
  analisis dijalankan, termasuk perbaikan perhitungan skor manual.
- Tombol "Tambah rubrik" membuka modal; rubrik `Rubrik Verifikasi Fase 6` dibuat dengan
  kriteria/level JSON dan butir terkait. Tombol "Ubah" mengganti nama menjadi
  `Rubrik Verifikasi Fase 6 (diubah)`. Tombol "Hapus" memunculkan konfirmasi, menghapus rubrik,
  dan mengembalikan tabel ke kondisi kosong.
- Tombol "Muat ulang" memuat data tanpa error. Setelah ujian siswa nyata dijalankan dan progres
  dihitung ulang, tabel remedial menampilkan `Siswa Contoh · TP.MTK.1 · 0% · remedial`.
- Halaman dimuat ulang penuh: semua tabel/grafik tetap tampil, rubrik yang dihapus tidak
  kembali, baris remedial tetap ada, dan konsol browser tidak memiliki error aplikasi.

#### Status saat ini

- Fase 6 dinyatakan **selesai** sesuai definisi selesai di `PROJECT_PLAN.md`.
- Data uji lokal (asesmen verifikasi psikometrik, sesi siswa, skor manual, progres remedial)
  dipertahankan sebagai bukti alur end-to-end, bukan data dummy bawaan.
- Berikutnya: **Fase 7 — Reporting & Deployment** (PDF/XLSX/CSV/DOCX, backup otomatis,
  packaging Windows/portable, dan panduan pengguna).

### Fase 7 — Reporting & Deployment: SELESAI

Fase 7 berfungsi end-to-end melalui REST API dan dua halaman web. Fase 1–6 tetap utuh.

#### Yang diimplementasikan

- Modul baru `apps/api/src/modules/reports` (`schemas.ts`, `service.ts`, `routes.ts`) didaftarkan
  di `apps/api/src/app.ts`. Endpoint `GET /api/reports/export` menerima `format=pdf|xlsx|csv|docx`
  serta filter `assessmentId`, `classId`, `subjectId`, `academicYearId`, dan `semesterId`.
- Filter `assessmentId` ditambahkan ke `AnalyticsFilters`, `analyticsFilterSchema`, `resultRows`,
  `answerRows`, agregasi kelas, dan pretest/posttest sehingga laporan dan analitik memakai cakupan
  yang identik.
- `buildReportData` menggabungkan data nyata dari `overview`, `classAnalytics`,
  `learningObjectiveAnalytics`, `pretestPosttest`, `resultRows`, `reliabilityHistory`,
  `listItemAnalyses`, dan `remedialRecommendations`. Tidak ada angka hardcode pada dokumen.
- Generator server-side memakai `pdfkit`, `exceljs`, `docx`, dan CSV ber-BOM UTF-8. XLSX memiliki
  worksheet Ringkasan, Hasil Ujian, Per Kelas, Capaian TP, Psikometrik, Pretest Posttest, dan
  Distribusi.
- Akses memakai `requireAuth` + `requirePermission('report:export')`; scope dipaksa melalui
  `resolveSchoolId`. Audit `report:export` menyimpan format, sekolah, asesmen, dan jumlah baris.
- Halaman `apps/web/src/pages/ReportsPage.tsx` menampilkan lima filter, pratinjau KPI, dan empat
  kartu unduh. Rute/navigasi ditambahkan di `App.tsx`; tautan cepat di `DashboardPage.tsx`.
- Backup otomatis baru: `apps/api/src/services/backup-scheduler.ts` menyimpan jadwal di
  `apps/api/.data/backup-schedule.json`, menjalankan timer yang dihentikan lewat hook `onClose`,
  menghapus berkas lama sesuai retensi, dan mencatat `system.backup_auto`. Endpoint
  `GET/PATCH /api/system/backup-schedule` dan `POST /api/system/backup-schedule/run` tersedia di
  modul sistem.
- Halaman backup menampilkan pengaturan aktif/nonaktif, interval 1–168 jam, retensi 0–365 hari,
  waktu berikutnya/terakhir, tombol simpan, dan tombol jalankan sekarang.
- Dependensi baru: `pdfkit`, `exceljs`, `docx`, `@types/pdfkit` pada workspace `@ais/api`.
- Skrip Windows ditambahkan di `scripts/windows`; panduan instalasi, LAN/online, dan backup diperbarui.

#### Verifikasi otomatis

| Perintah | Hasil |
| --- | --- |
| `npm test` | 3 file test, 43 test lulus (3 test Fase 7 baru) |
| `npm run typecheck` | Semua workspace lulus |
| `npm run build` | Semua workspace lulus; hanya peringatan ukuran chunk Vite >500 kB |
| Restart API | `npm run start --workspace @ais/api`; `/api/health` mengembalikan `status: ok` |
| Probe ekspor nyata | Empat format menghasilkan 200 dengan tanda tangan `%PDF`, `PK`, teks CSV, dan `PK` DOCX |
| Probe jadwal nyata | PATCH aktif/6 jam/14 hari tersimpan, RUN membuat backup, audit `system.backup_auto` muncul |

#### Verifikasi manual via browser (http://localhost:3000)

- Super admin membuka `/reports` dengan sekolah aktif `SMA Negeri 1 Contoh`. Pratinjau menampilkan
  KPI dari `/analytics/overview` tanpa error konsol.
- Tombol **Unduh PDF**, **Unduh Excel**, **Unduh CSV**, dan **Unduh Word** masing-masing
  menghasilkan notifikasi sukses dan berkas nyata: PDF 3.170 byte, XLSX 12.412 byte, CSV 516 byte,
  DOCX 10.392 byte. Nama berkas memakai format dan timestamp UTC.
- Halaman `/system/backups` menampilkan kartu **Backup otomatis**. Jadwal diubah menjadi aktif,
  6 jam, retensi 14 hari, disimpan, lalu halaman dimuat ulang: ketiga nilai tetap tampil dan
  "Berikutnya" terisi.
- Tombol **Jalankan sekarang** membuat backup baru, memperbarui "Terakhir", dan memunculkan baris
  backup dengan catatan otomatis. Jadwal kemudian dinonaktifkan lagi agar timer tidak berjalan.
- Tidak ada error konsol aplikasi pada seluruh alur laporan dan backup otomatis.

#### Status saat ini

- Fase 7 dinyatakan **selesai** sesuai definisi selesai di `PROJECT_PLAN.md`.
- Berikutnya: **Fase 8 — Finalisasi** (uji 30/50/100/150 siswa, pengujian keamanan, perbaikan, dan
  dokumentasi akhir).

### Fase 8 — Finalisasi: SELESAI

Fase 8 memakai dua suite Vitest yang benar-benar terpisang dari data pengembangan maupun dari suite
integrasi utama. Setiap file menetapkan `DATA_DIR`, `MODE=local`, `NODE_ENV=test`, rahasia JWT
khusus test, dan alamat `x-forwarded-for` unik sebelum modul API diimpor secara dinamis.

#### Yang diimplementasikan

- `apps/api/test/fase8-load.test.ts`: membuat satu sekolah, kurikulum, TP/indikator, bank soal,
  satu soal pilihan ganda, satu kelas, empat asesmen, serta 330 baris siswa dan hasil ujian nyata
  melalui tabel `users`, `user_roles`, `students`, `assessment_participants`, `exam_sessions`,
  `student_answers`, dan `assessment_results`.
- Kohort 30/50/100/150 siswa masing-masing menerima 10 permintaan paralel: enam
  `/api/analytics/overview`, dua `/api/analytics/classes`, dan dua ekspor CSV. Nilai yang diuji
  adalah `summary.participants`, `summary.completed`, `summary.assessments`, tipe respons,
  dan latensi.
- `apps/api/test/fase8-security.test.ts`: menguji endpoint tanpa autentikasi, CSRF, kata sandi
  salah, token JWT rusak, refresh rotation, limit login 10/15 menit per IP, RBAC siswa/guru,
  scope dua sekolah, input SQL-like, dan jejak audit IP/user agent.
- Perbaikan yang muncul dari pengujian:
  - `ZodError` yang dilempar oleh `.parse()` pada rute sekarang ditangani error handler global
    sebagai `400 VALIDATION_ERROR`, bukan `500 INTERNAL_ERROR`.
  - `classAnalytics` sekarang menyertakan filter `assessmentId` pada query peserta, sehingga
    statistik kelas di halaman analitik dan laporan mengikuti cakupan asesmen yang dipilih.
  - Skrip Windows `setup.bat`, `start-lan.bat`, dan `backup-data.bat` dibuat sesuai klaim
    dokumentasi Fase 7.

#### Verifikasi otomatis

| Perintah | Hasil |
| --- | --- |
| `npx vitest run ... fase8-load.test.ts fase8-security.test.ts` | 2 file, 13 test lulus setelah perbaikan |
| `npm test` | 5 file test, 56 test lulus |
| `npm run typecheck` | Semua workspace lulus |
| `npm run build` | Semua workspace lulus; hanya peringatan ukuran chunk Vite >500 kB |
| Restart API | `npm run start --workspace @ais/api`; `/api/health` mengembalikan `status: ok` |

Bukti beban per kohort: setiap kohort mengembalikan 10 respons HTTP 200 dengan peserta dan hasil
selesai sama dengan ukuran kohort; total lintas kohort 330 siswa. Keempat format laporan juga
berhasil dibuat pada kohort 150 siswa.

Bukti keamanan: semua endpoint sensitif menolak anonymous dengan 401; mutasi tanpa CSRF ditolak
401; token rusak dan refresh lama ditolak 401; percobaan login ke-11 dari satu IP menghasilkan 429;
siswa/guru tidak dapat mengakses backup, siswa tidak dapat melihat siswa lain, admin A tidak dapat
mengakses schoolId B pada analitik, laporan, audit, maupun daftar siswa; input SQL-like ditolak
400 tanpa merusak data.

#### Verifikasi manual via browser (http://localhost:3000)

Setelah build terakhir dan restart API, halaman `/reports` dan `/system/backups` dimuat ulang.
Keduanya merender normal, kartu **Backup otomatis** tetap tampil, dan console browser tidak
memiliki error aplikasi baru.

#### Status akhir

- Seluruh Fase 1–8 dinyatakan **selesai** sesuai definisi di `PROJECT_PLAN.md`.
- Data sistem dan data verifikasi lokal dipertahankan; tidak ada mockup atau data dummy yang
  dijadikan hasil akhir aplikasi.
- Rahasia JWT lokal masih memakai nilai bawaan dan wajib diganti sebelum dipakai produksi. Untuk
  Windows, gunakan skrip di `scripts/windows` dan panduan di `docs/`.
