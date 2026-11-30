# DATABASE DESIGN — AIS

Dialek: PostgreSQL. Skema didefinisikan sekali dengan Drizzle ORM
(`packages/schema/src/schema.ts`), digenerasi menjadi SQL migrasi oleh `drizzle-kit`, lalu
dijalankan oleh migrator internal yang sama untuk PGlite (LAN) dan `pg` (online).

## 1. Prinsip

- Semua tabel ber-relasi dengan `uuid` primary key (`gen_random_uuid()`).
- Setiap entitas sekolah memiliki `school_id` dan difilter menurut scope pengguna.
- Soft delete memakai `deleted_at`; hard delete dibatasi dan selalu diaudit.
- `created_at` / `updated_at` otomatis.
- `jsonb` dipakai untuk konfigurasi fleksibel (rubrik, aturan penskoran, metadata media).
- Index pada kolom yang sering difilter: sekolah, role, status, tanggal, foreign key.

## 2. ERD (ringkas)

```mermaid
erDiagram
    SCHOOLS ||--o{ USERS : has
    ROLES ||--o{ USER_ROLES : assigned
    USERS ||--o{ USER_ROLES : has
    ROLES ||--o{ ROLE_PERMISSIONS : has
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : has
    USERS ||--o{ AUDIT_LOGS : performs

    SCHOOLS ||--o{ ACADEMIC_YEARS : has
    ACADEMIC_YEARS ||--o{ SEMESTERS : has
    SCHOOLS ||--o{ DEPARTMENTS : has
    DEPARTMENTS ||--o{ CLASSES : has
    SCHOOLS ||--o{ SUBJECTS : has
    CLASSES ||--o{ CLASS_MEMBERS : has
    USERS ||--o{ STUDENTS : profile
    USERS ||--o{ TEACHERS : profile
    TEACHERS ||--o{ TEACHER_SUBJECTS : teaches
    SUBJECTS ||--o{ TEACHER_SUBJECTS : taught

    CURRICULA ||--o{ LEARNING_OUTCOMES : has
    PHASES ||--o{ LEARNING_OUTCOMES : has
    SUBJECTS ||--o{ LEARNING_OUTCOMES : has
    LEARNING_OUTCOMES ||--o{ LEARNING_OBJECTIVES : has
    LEARNING_OBJECTIVES ||--o{ TP_MATERIALS : maps
    MATERIALS ||--o{ TP_MATERIALS : maps
    LEARNING_OBJECTIVES ||--o{ QUESTION_INDICATORS : has

    SCHOOLS ||--o{ QUESTION_BANKS : has
    QUESTION_BANKS ||--o{ QUESTIONS : has
    LEARNING_OBJECTIVES ||--o{ QUESTIONS : required
    QUESTIONS ||--o{ QUESTION_OPTIONS : has
    QUESTIONS ||--o{ QUESTION_PAIRS : has
    QUESTIONS ||--o{ QUESTION_MEDIA : has
    QUESTIONS ||--o{ QUESTION_REVISIONS : has

    SCHOOLS ||--o{ ASSESSMENTS : has
    ASSESSMENTS ||--o{ ASSESSMENT_QUESTIONS : has
    QUESTIONS ||--o{ ASSESSMENT_QUESTIONS : used
    ASSESSMENTS ||--o{ ASSESSMENT_PARTICIPANTS : has
    ASSESSMENTS ||--o{ EXAM_SESSIONS : has
    ASSESSMENT_PARTICIPANTS ||--o{ STUDENT_ANSWERS : answers
    STUDENT_ANSWERS ||--o{ ANSWER_EVENTS : logs
    EXAM_SESSIONS ||--o{ EXAM_EVENTS : logs
    EXAM_SESSIONS ||--o{ EXAM_WARNINGS : warns
    ASSESSMENTS ||--o{ ASSESSMENT_RESULTS : produces
    ASSESSMENTS ||--o{ ITEM_ANALYSES : analysed
    ASSESSMENTS ||--o{ RELIABILITY_ANALYSES : analysed
    USERS ||--o{ STUDENT_PROGRESS : tracks
```

## 3. Daftar tabel dan tujuan

### Identitas & akses
| Tabel | Tujuan |
| --- | --- |
| `schools` | Data sekolah (multi-tenant) |
| `roles` | `super_admin`, `school_admin`, `teacher`, `student`, `invigilator` |
| `permissions` | Kode izin unik, mis. `question:create` |
| `role_permissions` | Relasi many-to-many role–permission |
| `users` | Akun: username unik, email, password_hash, is_active, last_login_at |
| `user_roles` | Relasi user–role, scope `school_id` per penugasan |
| `refresh_tokens` | Token refresh di-hash, rotation, revoked_at |
| `audit_logs` | actor, aksi, entitas, before/after JSON, IP, user agent, waktu |

### Kurikulum & pembelajaran
| Tabel | Tujuan |
| --- | --- |
| `curricula` | Kurikulum (mis. Kurikulum Merdeka) |
| `phases` | Fase Fondasi–Akhir |
| `subjects` | Mata pelajaran, dapat dikelompokkan per jurusan |
| `elements` | Elemen CP dalam mapel |
| `learning_outcomes` | Capaian Pembelajaran (CP) |
| `learning_objectives` | Tujuan Pembelajaran (TP): kode, deskripsi, kriteria, kompetensi |
| `materials` | Materi, terhubung ke mapel |
| `tp_materials` | Relasi TP–materi |
| `question_indicators` | Indikator soal, turunan TP |

### Master sekolah
| Tabel | Tujuan |
| --- | --- |
| `academic_years` | Tahun pelajaran + status aktif |
| `semesters` | Ganjil/genap, foreign key ke tahun pelajaran |
| `departments` | Jurusan/program keahlian |
| `classes` | Kelas, relasi ke jurusan & tahun pelajaran |
| `students` | Profil siswa: NISN, kelas, status |
| `teachers` | Profil guru: NIP, status |
| `teacher_subjects` | Guru mengampu mapel (bisa banyak kelas lewat JSON/relasi lanjutan) |
| `class_members` | Keanggotaan siswa per kelas per tahun ajaran |

### Bank soal & asesmen (Fase 2–4 aktif)
`question_banks`, `questions`, `question_options`, `question_pairs`, `question_media`,
`question_revisions`, `assessments`, `assessment_blueprints`, `assessment_questions`,
`assessment_participants`, `exam_sessions`, `student_answers`, `answer_events`,
`exam_events`, `exam_warnings`, `scoring_rubrics`, `manual_scores`, `assessment_results`,
`item_analyses`, `reliability_analyses`, `student_progress`, `backups`, `notifications`.

Kolom penting yang sudah disiapkan sejak awal:
- `questions.tp_id` **NOT NULL** → setiap soal wajib memiliki TP.
- `questions.cognitive_level` (`C1`…`C6`), `knowledge_dimension`, `difficulty_planned`,
  `context_type`, `question_type`, `weight`, `rubric` jsonb, `is_archived`.
- `assessments` menyimpan jadwal (`start_at`, `end_at`), durasi, `kktp`, `weight`,
  `result_policy`, opsi pengacakan, dan status `is_published`.
- `assessment_blueprints` menyimpan target jumlah soal per TP + level kognitif/kesukaran.
- `assessment_questions` menyimpan `random_seed`, `option_order`, `points`, dan satu
  `package_label` per butir; unique index `(assessment_id, question_id)` mencegah duplikat.
- `assessment_participants` menyimpan status undangan, attempt, waktu mulai/selesai, dan
  deadline; unique index `(assessment_id, student_id)` mencegah peserta ganda.
- `exam_sessions` menyimpan `token_hash` untuk header `x-exam-token`, `client_seed`,
  `last_seen_at`, `sync_state`, status sesi, `ip`, dan `device_info` (browser, platform,
  layar, timezone, kiosk). `last_seen_at` dipakai untuk status koneksi pengawas (stale > 90 detik).
- `student_answers` menyimpan jawaban JSON + `is_correct`, `score`, `flagged`,
  `time_spent_seconds`, `synced_at`, dan `client_timestamp`; unique index
  `(session_id, question_id)` dipakai untuk autosave idempoten.
- `exam_events`/`answer_events` mencatat kejadian ujian dan perubahan jawaban untuk monitoring;
  `manual_scores` menggantikan nilai otomatis per butir.
- `exam_warnings` menyimpan `session_id`, `rule_code`, `level`, `message`, `acknowledged_by`, dan
  `acknowledged_at` untuk setiap pelanggaran integritas yang diangkat dari event browser.
- `assessments.settings.monitoring` menyimpan `warnOnTabSwitch`, `blockCopyPaste`, `kioskMode`,
  dan `sebKey`; kunci SEB tidak pernah dikirim ke endpoint daftar ujian siswa.
- `assessment_results` unique per `(assessment_id, participant_id)` dan memiliki
  `published_at` untuk mengatur visibilitas hasil ke siswa.
- `item_analyses` menyimpan `difficulty_index`, `discrimination_index`, `point_biserial`,
  `item_total_corrected`, `significance`, `distractors`, `method`, `interpretation`,
  `recommendation`, dan `computed_at` sehingga riwayat bisa dibandingkan. Setiap
  `POST /api/psychometrics/analyze` menulis satu baris per butir; analisis juga membaca
  `manual_scores` agar butir autentik/esai tidak dianggap salah semua.
- `reliability_analyses` menyimpan `method` (KR-20/Cronbach alpha), `coefficient`,
  `sample_size`, `item_count`, dan `computed_at`; Fase 6 memakainya untuk grafik riwayat.
- `scoring_rubrics` menyimpan `assessment_id`, `question_id`, `criteria`, `levels`, dan
  `max_score`. Rubrik bisa menempel pada satu butir atau seluruh asesmen; `question_id` boleh
  null. `manual_scores.rubric_id` dapat menautkan penilaian ke rubrik yang dipakai.
- `student_progress` menyimpan `mastery_level`, `score`, `trend`, dan `evidence` per
  `(student_id, tp_id)`. Fase 5 mengisi ulang tabel ini dari jawaban yang sudah dinilai melalui
  `POST /api/analytics/progress/recompute`; penghapusan dan penyisipan dilakukan dalam satu
  transaksi dengan cakupan sekolah/kelas/siswa yang sama. Fase 6 membacanya sebagai sumber
  rekomendasi remedial (`score < 50`) atau pengayaan.

## 4. Integritas & keamanan data

- Foreign key dengan `onDelete: restrict` untuk data yang dipakai transaksi; `cascade` hanya
  untuk tabel anak murni (opsi soal, relasi role).
- Unique constraint: `users.username`, `users.email`, `roles.name`, `permissions.code`,
  `learning_objectives(school_id, code)`, `assessment_questions(assessment_id, question_id)`,
  `assessment_participants(assessment_id, student_id)`, `student_answers(session_id, question_id)`,
  `assessment_results(assessment_id, participant_id)`.
- Transaksi dipakai untuk pembuatan user + profil, import, penilaian, dan restore.
- Semua query dibatasi oleh `school_id` yang berasal dari token, bukan dari request body.
- Backup adalah snapshot JSON seluruh tabel + checksum, disimpan di `backups` dan folder
  `apps/api/.data/backups`; restore hanya `super_admin` dan selalu diaudit.
- Fase 4 menambah jejak audit `exam:warning_create`, `exam:warning_ack`, `exam:session_terminate`,
  `exam:kiosk_reject`, `realtime:connect`, dan `realtime:disconnect` dengan IP/user agent.
- Fase 5/6 menambah `analytics:progress_recompute`, `psychometrics:analyze`, `rubric:create`,
  `rubric:update`, dan `rubric:delete`. Saat restore mengganti baris `users`, audit restore
  menyimpan `actor_id = NULL` agar tidak melanggar foreign key.
- Fase 7 menambah aksi `report:export`, `system.backup_auto`, dan `system.backup_schedule_update`.
  Ekspor tidak menambah tabel baru: laporan dibaca dari `assessment_results`, `student_answers`,
  `student_progress`, `item_analyses`, `reliability_analyses`, dan tabel master yang sama dengan
  analitik. Jadwal backup otomatis disimpan di berkas JSON di luar database agar tidak ikut
  ditimpa saat restore; riwayat backup tetap berada di tabel `backups`.
- Fase 8 tidak menambah tabel atau kolom. Pengujian beban mengisi tabel yang sudah ada dengan
  330 siswa atau hasil uji lintas empat asesmen di database uji terpisah; pengujian keamanan
  memverifikasi bahwa scope `school_id`, CSRF, rotasi refresh token, dan rate limit per IP
  menghalangi akses lintas sekolah maupun mutasi tanpa izin. Validasi Zod yang gagal kini
  menghasilkan respons `400`, sehingga tidak ada transaksi yang terhubung dari input invalid.
- Penghentian sesi bersifat final untuk attempt tersebut: status `exam_sessions` menjadi
  `terminated`, peserta ditandai `finished`, dan `assessment_results` dihitung ulang dari jawaban
  yang sudah tersinkron.
