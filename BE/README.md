# GridWatch — aplikasi terpadu

Frontend Next.js, API TypeScript untuk Vercel, migrasi Supabase, dan firmware ESP32 untuk empat kanal/empat relay dalam satu proyek. Paket ini menggantikan susunan frontend/backend terpisah sebelumnya.

**ESP32 → HTTPS `/api/ingest` → API Vercel → Supabase → dashboard.** Balasan ingest membawa perintah relay/LED; ESP32 melaporkan GPIO pada pengiriman berikutnya. Dashboard mengambil data terbaru setiap tiga detik.

## Tanpa halaman login

Monitoring bisa langsung dibuka. Tidak ada halaman login/pendaftaran. Tindakan mengubah relay, pengaturan bersama, atau status peringatan membuka dialog **kode admin**, menggunakan `ADMIN_PASSWORD`. Sesi kontrol berlaku 12 jam pada tab tersebut. Ini mencegah pengunjung publik bebas menyalakan relay. Endpoint `/api/login` tetap digunakan secara internal oleh dialog; tidak memakai email atau Supabase Auth.

## Aktivasi cloud sekali saja

Kode integrasi tersedia, tetapi belum diunggah/diaktifkan pada akunmu. Koneksi akun dan pengisian secret perlu dilakukan sekali karena kode tidak bisa menebak kredensial. Setelah terhubung, push ke `main` memicu deployment Vercel dan migrasi Supabase, tanpa menempel SQL setiap perubahan.

1. Letakkan **isi folder ini pada root repository**. Root berisi `package.json`, `src/`, `supabase/`, `vercel.json`. Jangan unggah ZIP sebagai satu file, `.env.local`, `node_modules`, atau `.next`.
2. Pada integrasi GitHub **project Supabase yang sudah ada**, pilih repository tersebut, **Working directory `.`**, branch produksi `main`, aktifkan **Deploy to production**. Pastikan migrasi awal berhasil. Jika integrasi baru disambungkan setelah commit pertama, commit berikutnya memicu sinkronisasi. Jangan menjalankan pipeline `db push` kedua pada produksi yang sama.
3. Import repository ke Vercel atau gunakan proyek frontend Vercel yang sudah ada. **Framework Next.js**, **Root Directory `.`**, Node **22.x**, install `npm ci`, build `npm run build`, Output Directory default. Petunjuk lama dengan root `backend`/`frontend` atau Framework Other tidak berlaku untuk paket ini.
4. Isi lima environment variable berikut di Vercel untuk Production:

| Variabel | Nilai |
| --- | --- |
| `SUPABASE_URL` | `https://hglpvptbvqmgrrzthasy.supabase.co` |
| `SUPABASE_SECRET_KEY` | Secret key `sb_secret_...` project yang sama; legacy `service_role` juga didukung |
| `DEVICE_TOKEN` | Token acak, sama persis dengan ESP32 |
| `ADMIN_PASSWORD` | Kode admin acak yang kuat |
| `SESSION_SECRET` | String acak lain untuk tanda tangan sesi |

`npm run tokens` membantu membuat nilai acak di komputer sendiri. Jangan bagikan secret di chat/GitHub/screenshot. Jangan memakai awalan `NEXT_PUBLIC_` untuk kelima variabel. Frontend otomatis memakai API pada domain sendiri; tidak perlu URL backend terpisah atau publishable key Supabase. Untuk Preview, gunakan project uji jika ingin isolasi; bila mengisi kredensial produksi, preview juga bisa mengubah data produksi.

5. Deploy/redeploy Vercel setelah variabel tersimpan. Migrasi dan deployment bisa selesai pada waktu berbeda; tunggu keduanya. Pengaturan menampilkan hasil pemeriksaan koneksi sebenarnya. Domain produksi API harus bisa diakses ESP32 tanpa intervensi login Vercel.
6. Verifikasi read-only tanpa mengirim data palsu/menggerakkan relay:

```sh
npm ci
npm run verify:deployment -- https://NAMA-PROJECT.vercel.app
```

`/api/health` menyatakan connected hanya setelah konfigurasi lengkap dan RPC database berhasil. Database kosong tetap sah; dashboard menunggu sampel ESP32. Dokumentasi: [integrasi GitHub Supabase](https://supabase.com/docs/guides/deployment/branching/github-integration), [migrasi database](https://supabase.com/docs/guides/deployment/database-migrations), [Next.js di Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs).

## Database

Migrasi awal: `supabase/migrations/20261130045328_gridwatch_initial_schema.sql`, dibuat melalui CLI. Enam tabel: `pengukuran`, `status_perangkat`, `perintah`, `gridwatch_settings`, `gridwatch_alerts`, `gridwatch_activity_logs`. RLS aktif; akses langsung tabel/RPC oleh `anon`/`authenticated` dicabut. API server memakai secret/service role. Browser dan ESP32 tidak membawa secret Supabase.

Migrasi mempertahankan data tiga tabel prototipe lama dan menambah kolom yang diperlukan, tanpa menghapus tabel/data. Kompatibilitas diuji terhadap skema prototipe yang diketahui; perubahan skema lain bisa membutuhkan penyesuaian. Isi awal hanya konfigurasi/perintah, tanpa sampel sensor palsu. Untuk perubahan berikutnya buat migrasi baru dengan `supabase migration new nama_perubahan`; jangan mengedit migrasi yang sudah diterapkan.

## ESP32 sungguhan

Gunakan `firmware/esp32_energi_dc/esp32_energi_dc.ino` dan baca `firmware/PINOUT.md`. Library Arduino: ArduinoJson 7.x, Adafruit INA219/BusIO; TFT opsional membutuhkan Adafruit ILI9341/GFX. Board: ESP32 Dev Module.

Isi `WIFI_SSID`, `WIFI_PASS`, `API_URL` = domain Vercel + `/api/ingest`, dan `DEVICE_TOKEN` yang sama dengan Vercel. `PAKAI_SENSOR=true` untuk pembacaan asli. Alamat INA219: `0x40`, `0x41`, `0x44`, `0x45`; relay GPIO33/25/26/27. Sesuaikan `RELAY_AKTIF_LOW` dengan modul.

Payload minimal yang tetap didukung:

```json
{"kanal":[{"ch":1,"v":12,"i":0.2,"p":2.4}],"led_on":false}
```

Header: `Content-Type: application/json`, `x-device-token: DEVICE_TOKEN`. Empat kanal dikirim dalam satu array. Sketch relay menambahkan `relay_on:{"relay1":false,"relay2":false,"relay3":false,"relay4":false}`, RSSI, uptime. `p` opsional dihitung `v*i`; suhu opsional `temperature_c`. Balasan 200 berisi `ok` dan `perintah` dengan boolean `led`, `relay1`–`relay4`. Sketch LED sederhana tersedia untuk uji koneksi.

Confirmed berarti laporan GPIO sesuai perintah, bukan verifikasi kontak mekanis relay. Firmware belum dikompilasi Arduino/dicoba pada alat fisik dalam pengerjaan ini. Sketch masih memakai `setInsecure()`; tambahkan verifikasi sertifikat TLS sebelum penggunaan selain prototipe.

## API dan perilaku

| Endpoint | Akses / kegunaan |
| --- | --- |
| `GET /api/health` | Pemeriksaan konfigurasi dan database |
| `POST /api/ingest` | Device token, simpan sensor/status dan ambil perintah |
| `GET /api/pengukuran?limit=240` | Publik; status, perintah, data ASC sesuai kontrak; tambahan status kanal/ACK |
| `POST /api/perintah` | Sesi admin; `{target:"relay1",nilai:true}`, LED dan relay1–4 |
| `POST /api/login` | Kode admin menjadi sesi kontrol |
| `GET /api/history?range=today` | Publik; today, yesterday, 7d, 30d, zona WIB |
| `GET /api/settings`, `PUT /api/settings` | Baca publik, ubah dengan sesi admin |
| `GET /api/alerts`, `POST /api/alerts` | Baca publik, acknowledge/hide dengan sesi admin |
| `GET /api/activities` | Publik, riwayat tindakan tersimpan |

Endpoint tulis memakai `Authorization: Bearer ...` dari dialog. CORS/OPTIONS didukung. Sensor error/offline tidak menjadi nol palsu. Default Live; simulasi hanya jika dipilih sengaja. Grafik energi mengintegrasikan daya terhadap waktu dan mengecualikan jeda sampel >10 detik. Riwayat/alert/aktivitas dimuat sekitar tiap 15 detik. CSV tetap tersedia.

Perintah tetap tersimpan saat ESP32 offline. Batas tunggu konfirmasi UI 12 detik **tidak membatalkan perintah**; perangkat yang tersambung kembali bisa menjalankan perintah terakhir. Belum ada ID sampel/deduplikasi, sehingga retry paket dapat menambah baris baru. Tidak ada ML, push saat browser tertutup, atau retensi otomatis. Interval tiga detik × empat kanal menghasilkan sekitar 115.200 baris/hari; atur retensi sesuai kapasitas. Autentikasi kode bersama cocok untuk prototipe; akun per pengguna dan pembatasan percobaan terdistribusi belum diterapkan.

## Lokal dan pengujian

Salin `.env.example` ke `.env.local`, isi nilai asli, jalankan `npm ci` lalu `npm run dev`. Buka `http://localhost:3001`. Tidak perlu proses backend kedua. Jangan commit environment sebenarnya.

```sh
npm run typecheck
npm test
npm run test:database
npm run test:client
npm run build
npm run test:e2e
```

31 tes API, 29 tes database/integrasi PostgreSQL lokal PGlite, 6 tes adaptor frontend, dan uji alur HTTP melalui aplikasi Next.js hasil build. Jalankan build sebelum test:e2e. Tes tidak memakai database produksi. Workflow `.github/workflows/check.yml` memeriksa kode pada Node 22; deployment memakai integrasi native Vercel/Supabase. Kontrak asli ada di `docs/FRONTEND_API_CONTRACT.reference.md`; hasil pemeriksaan paket ada di `docs/VALIDATION.md`.
