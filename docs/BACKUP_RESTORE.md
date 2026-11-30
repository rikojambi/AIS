# Backup dan Restore

## 1. Lokasi berkas

Backup disimpan di:

```text
apps/api/.data/backups/ais-backup-<timestamp>.json
```

Folder ini berada di bawah `DATA_DIR` dan gitignore. Jangan menyimpan backup hanya di komputer
yang sama dengan database tanpa salinan ke lokasi lain.

## 2. Membuat backup

Melalui antarmuka: buka **Backup & Pulihkan → Buat backup**, isi catatan opsional, klik
**Buat backup**. Backup mencakup seluruh tabel aplikasi, termasuk akun dan data kurikulum.

Melalui API:

```bash
curl --noproxy "*" -X POST http://localhost:3000/api/system/backups \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: <token>" \
  -b "ais_access=<jwt>; ais_csrf=<token>" \
  -d "{\"note\":\"sebelum ujian\"}"
```

Setiap backup memiliki checksum SHA-256 yang diverifikasi saat restore.

## 3. Mengunduh backup

Klik tombol **Unduh** pada baris backup, atau GET:

```text
/api/system/backups/:id/download
```

Permintaan tetap memakai cookie dan header CSRF. Respons berupa `application/json`.

## 4. Memulihkan backup

Melalui antarmuka: klik tombol **Pulihkan** pada baris backup, baca peringatan, lalu
konfirmasi **Pulihkan sekarang**. Seluruh data saat ini akan diganti; tindakan ini dicatat di
audit log sebagai `system.restore`.

Melalui API:

```bash
curl --noproxy "*" -X POST http://localhost:3000/api/system/backups/:id/restore \
  -H "X-CSRF-Token: <token>" \
  -b "ais_access=<jwt>; ais_csrf=<token>"
```

Catatan penting:

- File backup tidak boleh diubah; perubahan kecil pun membuat checksum tidak cocok dan restore
  ditolak dengan `CHECKSUM_MISMATCH`.
- String tanggal pada JSON dikembalikan ke tipe `Date` sebelum ditulis ke kolom timestamp,
  sehingga restore kompatibel dengan mode PGlite maupun PostgreSQL.
- Setelah restore, muat ulang halaman browser agar data tampil terbaru.
- `audit_logs` tidak ikut ditimpa, sehingga jejak audit tetap ada. Riwayat `backups` ikut
  disimpan dalam berkas dan dikembalikan setelah pemulihan; backup yang sedang dipulihkan
  ditandai `Dipulihkan` dan tetap dapat dipilih lagi.

## 5. Backup otomatis

Buka **Backup & Pulihkan → Backup otomatis**, lalu aktifkan jadwal. Pengaturan tersimpan di
`apps/api/.data/backup-schedule.json`:

- interval 1–168 jam;
- retensi 0–365 hari (`0` = selamanya);
- tombol **Jalankan sekarang** membuat backup tanpa menunggu jadwal.

Jadwal berjalan di proses API dan dihentikan dengan aman saat API ditutup. Setiap backup otomatis
mencatat `system.backup_auto` di audit log. Berkas yang lebih tua dari retensi dihapus, kecuali
backup yang baru saja dibuat. Karena jadwal disimpan di luar database, pengaturan ini tidak ikut
ditimpa saat restore.

Melalui API:

```bash
curl --noproxy "*" -X PATCH http://localhost:3000/api/system/backup-schedule \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: <token>" \
  -b "ais_access=<jwt>; ais_csrf=<token>" \
  -d "{\"enabled\":true,\"intervalHours\":24,\"retentionDays\":30}"

curl --noproxy "*" -X POST http://localhost:3000/api/system/backup-schedule/run \
  -H "X-CSRF-Token: <token>" \
  -b "ais_access=<jwt>; ais_csrf=<token>"
```

## 6. Jadwal yang disarankan

- Harian: buat backup sebelum jam masuk sekolah dan simpan salinan ke folder/Disk lain.
- Sebelum perubahan besar (import data, penggantian tahun ajaran): backup manual dengan catatan.
- Uji restore secara berkala di lingkungan terpisah; backup yang tidak pernah diuji tidak
  dianggap valid.

## 7. Pemulihan bencana cepat (PGlite)

Jika folder `apps/api/.data/pglite` rusak:

1. Hentikan API.
2. Kembalikan folder `.data` dari salinan terakhir (termasuk `backups/`).
3. Jalankan `npm run db:setup` hanya jika migrasi belum pernah diterapkan pada salinan tersebut.
4. Jalankan `npm run build && npm run start`, lalu verifikasi login dan dashboard.
