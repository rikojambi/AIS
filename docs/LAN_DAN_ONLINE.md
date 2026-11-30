# Mode LAN dan Online

## 1. Mode LAN (PGlite embedded) — bawaan

Mode LAN memakai PGlite, PostgreSQL embedded yang persisten di folder
`apps/api/.data/pglite`. Cocok untuk satu komputer server sekolah tanpa instalasi database.

### Menjalankan server LAN

Pada komputer yang menjadi server:

```cmd
npm run build
npm run start
```

Server mendengar di `0.0.0.0:3000`. Perangkat lain dalam jaringan yang sama membuka:

```text
http://<IP-LAN-server>:3000
```

Cari IP server dengan `ipconfig` (misalnya `192.168.1.10`).

### Firewall Windows

Izinkan inbound TCP port 3000:

```cmd
netsh advfirewall firewall add rule name="AIS LAN 3000" dir=in action=allow protocol=TCP localport=3000 profile=private
```

Jika jaringan sekolah memakai profil Domain, tambahkan `profile=domain` atau buat aturan
terpisah melalui *Windows Defender Firewall with Advanced Settings*.

### Akses dan keamanan LAN

- Gunakan HTTP hanya di jaringan lokal terpercaya.
- Ganti rahasia JWT di `.env` sebelum dipakai banyak pengguna:

```env
JWT_SECRET=<string acak panjang>
JWT_REFRESH_SECRET=<string acak panjang berbeda>
```

- Batasi akses fisik ke komputer server; backup otomatis dijelaskan di `docs/BACKUP_RESTORE.md`.
- Cookie auth memakai `SameSite=Strict`, sehingga aplikasi harus diakses dari satu origin yang
  sama (jangan mencampur `localhost` dan IP dalam satu sesi).

## 2. Mode Online (PostgreSQL + VPS)

Siapkan PostgreSQL 14+ dan database kosong, lalu isi `.env`:

```env
MODE=online
DATABASE_URL=postgres://user:password@host:5432/ais
JWT_SECRET=<string acak panjang>
JWT_REFRESH_SECRET=<string acak panjang berbeda>
WEB_ORIGIN=https://ais.sekolah.sch.id
PORT=3000
HOST=0.0.0.0
```

Jalankan migrasi/seed sekali, lalu start:

```cmd
npm run db:setup
npm run build
npm run start
```

Skema dan migrasi identik dengan mode LAN, sehingga tidak ada perbedaan struktur data.

### Reverse proxy & HTTPS

Disarankan memakai Caddy atau Nginx di depan Fastify dan mengakhiri TLS di proxy:

```text
Browser → HTTPS → Caddy/Nginx → http://127.0.0.1:3000 → Fastify
```

Fastify tidak perlu menangani TLS langsung. Pastikan proxy meneruskan cookie dan header
`X-CSRF-Token`. Setelah HTTPS aktif, ubah `WEB_ORIGIN` ke domain production.

## 3. Perpindahan data LAN → online

1. Di server LAN, buat backup penuh melalui menu **Backup & Pulihkan**.
2. Unduh berkas `ais-backup-*.json`.
3. Di server online, jalankan `npm run db:setup` terlebih dahulu.
4. Pulihkan backup lewat API/UI restore pada server online.
5. Verifikasi dashboard, akun, dan data master sebelum memakai aplikasi.

## 4. WebSocket

Server menyediakan `/ws` pada origin yang sama dengan API. Reverse proxy harus mendukung
upgrade WebSocket (`Connection: Upgrade`, `Upgrade: websocket`).
