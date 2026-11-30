# TECHNICAL ARCHITECTURE — AIS

## 1. Diagram alur

```
Browser / PWA (React + TS)
   |  HTTPS/HTTP JSON + cookie httpOnly + header X-CSRF-Token
   v
Fastify API (Node + TS)  ---- WebSocket /ws ----> Monitoring & notifikasi
   |  Zod validation -> RBAC guard -> Service -> Audit
   v
Drizzle ORM
   |-- PGlite (LAN, embedded, folder .data/pglite)  [default]
   `-- node-postgres / DATABASE_URL (online/VPS)   [MODE=online]
```

Di production, Fastify juga menyajikan `apps/web/dist` (same-origin), sehingga CSRF
SameSite=Strict berfungsi optimal dan CORS tidak diperlukan. Saat development, Vite :5173
berbicara ke API :3000 dengan `credentials: include`.

## 2. Struktur folder

```
open33/
  package.json                 # npm workspaces + script global
  drizzle.config.ts            # generasi migrasi dari skema
  PROJECT_PLAN.md
  DATABASE_DESIGN.md
  TECHNICAL_ARCHITECTURE.md
  DEVELOPMENT_PROGRESS.md
  docs/
    INSTALASI_WINDOWS.md
    LAN_DAN_ONLINE.md
    BACKUP_RESTORE.md
  scripts/windows/
    setup.bat
    start-lan.bat
    backup-data.bat
  packages/
    schema/                    # SKEMA TUNGGAL (Drizzle) + enum + types
      src/schema.ts
      src/index.ts
    shared/                    # util murni (psychometrics, formatter, zod helper)
      src/index.ts
  apps/
    api/
      src/
        server.ts              # bootstrap Fastify
        app.ts                 # build AppInstance (diuji dengan inject)
        db/
          client.ts            # pilih PGlite / pg
          migrator.ts          # jalankan SQL migrasi
          seed.ts
        plugins/
          auth.ts              # cookie, JWT, CSRF, decorators
          security.ts          # helmet, cors, rate limit
        middleware/
          rbac.ts
        modules/
          auth/
          schools/
          master/
          curriculum/
          question-bank/
          exams/
          analytics/
          psychometrics/
          reports/
          dashboard/
          system/
        services/
          audit.ts
          backup.ts
          backup-scheduler.ts
        realtime/
          ws.ts
      drizzle/                 # SQL migrasi hasil generate
      .data/                   # PGlite + backup (gitignored)
    web/
      public/
        manifest.webmanifest
        sw.js
      src/
        main.tsx
        App.tsx
        lib/api.ts             # fetch wrapper + CSRF + error handling
        lib/examQueue.ts       # antrean jawaban offline (IndexedDB)
        lib/auth.tsx
        components/ui/...      # Button, Input, Card, Modal, Table, Toast, Select
        components/layout/...  # AppShell, Sidebar, Topbar
        pages/...
```

## 3. Autentikasi & otorisasi

- `POST /api/auth/login` → access JWT (15 menit, httpOnly, SameSite=Strict) + refresh token
  (30 hari, httpOnly, path `/api/auth/refresh`) + `csrfToken` di body & cookie non-httpOnly.
- `POST /api/auth/refresh` → verifikasi refresh token, rotation, keluarkan access baru.
- Setiap request mutasi wajib mengirim `X-CSRF-Token` sama dengan cookie `ais_csrf`.
- `requireAuth` memasang `request.ctx = { user, schoolId, roles, permissions }`.
- `requirePermission('master:create')` mengecek kode izin; super admin lolos semua.
- Scope sekolah: `schoolId` diambil dari ctx. Super admin boleh memilih `schoolId` lewat
  query parameter untuk endpoint administratif, tetapi secara default null = semua sekolah.
- Password: bcryptjs cost 12. Token refresh disimpan sebagai SHA-256 hash di DB.
- Rate limit: global 300/15 menit per IP; login 10/15 menit; refresh 30/15 menit.

## 4. Audit trail

`audit(ctx, action, entity, entityId, before, after)` menulis `audit_logs` dengan actor,
sekolah, IP, user agent, dan diff JSON. Dipanggil di setiap service mutasi (termasuk login
gagal, reset password, publish hasil, restore). Endpoint `/api/audit-logs` hanya untuk
super admin dan admin sekolah (scope sekolah masing-masing).

## 5. Realtime

WebSocket `/ws` diverifikasi dari cookie `ais_access` saat upgrade (tanpa token di URL).
Setiap koneksi menyimpan `userId`, `schoolId`, `roles`, dan `permissions`, lalu diaudit sebagai
`realtime:connect`/`realtime:disconnect`. Klien mengirim `ping`; server membalas `pong` dan
menjaga reconnect otomatis dengan backoff di `apps/web/src/lib/realtime.ts`.

Siaran server dibatasi oleh izin dan scope:
- `broadcastToMonitors(...)` hanya ke klien berizin `exam:monitor` (atau super admin) di sekolah
  yang sama: `exam:event`, `exam:answer`, `exam:heartbeat`, dan `exam:warning`.
- `broadcastToUsers(...)` ditujukan ke `userId` tertentu: `exam:warning` untuk siswa dan
  `exam:terminated` saat pengawas menghentikan sesi.
- `broadcast(...)` tersedia untuk siaran umum; helper `presence(schoolId)` menyediakan daftar
  pengguna online per sekolah.

Dashboard `/monitor` memakai kombinasi HTTP (`/api/assessments/:id/monitor`, `/warnings`,
`/events`) untuk keadaan awal dan WebSocket untuk penyegaran langsung. KlienExamPage memasang
pendengar realtime hanya selama sesi aktif.

## 6. Mode operasional

| Mode | Perintah | Database | Akses |
| --- | --- | --- | --- |
| Development | `npm run dev` | PGlite | `http://localhost:5173` |
| LAN | `npm run build && npm run start` | PGlite | `http://<IP-LAN>:3000` |
| Online | `MODE=online DATABASE_URL=postgres://... npm start` | PostgreSQL | domain + HTTPS (reverse proxy) |

Firewall Windows: izinkan inbound TCP 3000 untuk Profil Private/Jaringan Sekolah. HTTPS
online disarankan lewat Nginx/Caddy di VPS; Fastify tidak perlu menangani TLS langsung.

## 7. Offline & sinkronisasi (Fase 3)

Service worker menyimpan shell aplikasi. IndexedDB (`ais-exam-offline`, store `answers`)
menyimpan antrean jawaban saat koneksi putus dengan `client_timestamp`. Saat `online` event
atau tombol Sinkron ditekan, klien mengirim antrean ke
`POST /api/exam/sessions/:sessionId/answers` dengan header `x-exam-token`; server menyimpan
`synced_at`, menghitung skor, dan mengeluarkan butir dari antrean setelah respons sukses.
Konflik penulisan dicegah dengan kunci unik `(session_id, question_id)` dan perbandingan
`client_timestamp`/`updated_at`. Kunci jawaban tidak pernah dikirim ke browser siswa sebelum
asesmen berakhir dan kebijakan publikasi mengizinkan.

Grup endpoint Fase 3:

| Grup | Endpoint utama |
| --- | --- |
| Asesmen | `/api/assessments`, `/api/assessments/:id/blueprint`, `/api/assessments/:id/questions`, `/api/assessments/:id/participants`, `/api/assessments/:id/publish` |
| Penilaian | `/api/assessments/:id/results`, `/api/assessments/:id/results/publish`, `/api/assessment-participants/:participantId/manual-score` |
| Siswa | `/api/exam/available`, `/api/exam/:assessmentId/start`, `/api/exam/sessions/:sessionId`, `/answers`, `/events`, `/heartbeat`, `/finish`, `/api/exam/results/:assessmentId` |
| Monitoring | `/api/assessments/:id/events` (event tersimpan di `exam_events` dan disiarkan realtime) |

Grup endpoint Fase 4:

| Grup | Endpoint utama |
| --- | --- |
| Pengawas | `/api/assessments/:id/monitor`, `/api/assessments/:id/warnings`, `/api/exam-warnings/:warningId/acknowledge`, `/api/assessments/:id/sessions/:sessionId/terminate` |
| Realtime | `/ws` (`ping`/`pong`, siaran `exam:event`, `exam:answer`, `exam:heartbeat`, `exam:warning`, `exam:terminated`) |

Aturan integritas didefinisikan sekali di `packages/shared/src/index.ts` (`EXAM_INTEGRITY_RULES`,
`integrityRuleFor`) dan dipakai bersama oleh klien dan server. Klien mengirim event browser
melalui `POST /api/exam/sessions/:sessionId/events`; server menormalkan `tab_blur` menjadi
`window_blur`, menulis `exam_events`, mengangkat `exam_warnings` sesuai aturan, lalu menyiarkan
peringatan ke pengawas dan siswa. Mode kiosk/SEB membandingkan kunci yang dikirim klien dengan
`assessments.settings.monitoring.sebKey` di server; kegagalan menghasilkan 403 dan audit
`exam:kiosk_reject`.

Grup endpoint Fase 5:

| Grup | Endpoint utama |
| --- | --- |
| Analitik | `/api/analytics/options`, `/api/analytics/overview`, `/api/analytics/classes`, `/api/analytics/objectives`, `/api/analytics/students`, `/api/analytics/students/:studentId`, `/api/analytics/pretest-posttest` |
| Progres | `POST /api/analytics/progress/recompute` (audit `analytics:progress_recompute`) |

Semua endpoint analitik memakai `requireAuth` + `requirePermission('analytics:read')` dan
`resolveSchoolId(ctx, schoolId)`; klien siswa tidak bisa mengirim `studentId` orang lain karena
server menggantinya dengan profil siswa dari `ctx.userId`. Agregasi dihitung di API dari
`assessment_results`/`student_answers`, bukan dari data yang dikirim browser. Komponen grafik
menggunakan `recharts` yang sudah terpasang; tabel dan modal memakai komponen UI yang sama dengan
halaman lain.

Grup endpoint Fase 6:

| Grup | Endpoint utama |
| --- | --- |
| Analisis | `/api/psychometrics/assessments`, `POST /api/psychometrics/analyze`, `/items`, `/items/:questionId/history`, `/reliability`, `/hots`, `/authentic` |
| Rubrik | `GET/POST /api/psychometrics/rubrics`, `PATCH/DELETE /api/psychometrics/rubrics/:rubricId` |
| Tindak lanjut | `/api/psychometrics/remedial`, `/history` |

`analyze` dan semua endpoint GET memakai `analytics:read`; mutasi rubrik memakai
`question:update`. Karena UI mengirim `schoolId` sebagai query sementara test mengirim di body,
helper `inputOf(request)` menggabungkan keduanya sebelum validasi Zod. `PsychometricsPage`
memanggil enam endpoint GET secara paralel setelah asesmen dipilih dan memuat ulang semuanya
setelah `analyze` atau mutasi rubrik.

## 8. Ekspor & integritas pengukuran (Fase 5–7)

Fungsi psikometrik murni di `packages/shared` (point-biserial, KR-20, Cronbach alpha,
item-total corrected, distribusi) diuji terpisah dengan Vitest dan dipakai oleh modul
`psychometrics` Fase 6.

Grup endpoint Fase 7:

| Grup | Endpoint utama |
| --- | --- |
| Laporan | `/api/reports/export?format=pdf|xlsx|csv|docx` + filter `assessmentId`, `classId`, `subjectId`, `academicYearId`, `semesterId` |
| Jadwal backup | `GET/PATCH /api/system/backup-schedule`, `POST /api/system/backup-schedule/run` |

Semua format memakai satu `buildReportData(ctx, filters)` yang membaca tabel nyata yang sama
dengan modul analitik dan psikometrik; tidak ada render dari DOM browser. Akses ekspor memakai
`requirePermission('report:export')`, sedangkan jadwal backup memakai `system:backup`.
Generator memakai `pdfkit`, `exceljs`, `docx`, dan CSV UTF-8 dengan BOM. File dikirim dengan
`Content-Disposition: attachment` dan setiap ekspor diaudit sebagai `report:export`.

`backup-scheduler.ts` menyimpan jadwal di `backup-schedule.json` di dalam `DATA_DIR`, menjalankan
timer `setTimeout` tunggal, menjadwalkan ulang setelah setiap eksekusi, menghapus berkas lama
sesuai retensi, dan mencatat `system.backup_auto`. Hook `onClose` pada modul sistem memanggil
`stopBackupScheduler()` agar tidak ada timer yang menggantung saat API ditutup.

Skrip operasional Windows ada di `scripts/windows` (`setup.bat`, `start-lan.bat`,
`backup-data.bat`) dan panduan pemakaian ada di `docs/INSTALASI_WINDOWS.md`,
`docs/LAN_DAN_ONLINE.md`, serta `docs/BACKUP_RESTORE.md`.

## 9. Finalisasi & pengujian (Fase 8)

Dua file test terisolasi dibuat dengan Vitest `pool: forks`:

| File | Cakupan |
| --- | --- |
| `apps/api/test/fase8-load.test.ts` | Kohort 30/50/100/150 siswa dengan data nyata di DB uji, 10 permintaan paralel per kohort ke analitik dan ekspor CSV, serta ekspor empat format pada kohort terbesar. |
| `apps/api/test/fase8-security.test.ts` | Autentikasi, CSRF, refresh rotation, rate limit per IP, RBAC, scope sekolah, validasi input, dan audit IP/user agent. |

Keduanya menetapkan `DATA_DIR`, `MODE=local`, `NODE_ENV=test`, JWT secret khusus, dan
`x-forwarded-for` unik sebelum `buildApp()` diimpor. Data ujian dibuat sebagai baris database
nyata, bukan stub pada service, agar agregasi dan laporan benar-benar menjalankan query produksi.

Error handler global di `app.ts` juga menangani `ZodError` sebagai `400 VALIDATION_ERROR`. Ini
menutup celah ketika rute memakai `schema.parse(...)` langsung alih-alih pembungkus `validate(...)`;
sebelumnya kesalahan tersebut jadi `500`. Agregasi `classAnalytics` kini memakai `assessmentId`
pada query peserta sehingga filter laporan konsisten dengan `resultRows`.
