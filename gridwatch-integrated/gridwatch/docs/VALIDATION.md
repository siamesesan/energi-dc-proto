# Validasi GridWatch terpadu 2.0.0

Tanggal: 30 November 2026, Asia/Jakarta.

Pemeriksaan lokal berhasil:

- TypeScript strict: `npm run typecheck`.
- Build produksi Next.js: `npm run build`; halaman frontend dan route API dinamis dihasilkan, tanpa route halaman login.
- 31 tes API: autentikasi perangkat/admin, validasi payload, batas stream 8 KB, CORS, timeout/upstream, respons kontrak, adapter HTTP.
- 29 tes PostgreSQL lokal PGlite: upgrade skema tiga tabel lama, migrasi ulang, transaksi atomik, empat kanal, laporan GPIO, energi, alert, settings, aktivitas, RLS/GRANT, kecocokan kontrak frontend.
- 6 tes adaptor frontend: nilai kanal terakhir, error sensor, konfirmasi perintah, riwayat, bucket grafik yang tidak lengkap, validasi URL.
- Uji alur melalui aplikasi Next.js produksi yang benar-benar dijalankan: dashboard 200 tanpa login, `/login` 404, health berhasil, device token salah 401, empat sampel diterima dan dapat dibaca, perintah tanpa sesi 401, kode admin menghasilkan sesi, perintah pending sampai laporan GPIO sesuai, kemudian confirmed; settings/history/alerts/activities 200.
- Audit dependency saat penyusunan: tidak ada kerentanan yang dilaporkan npm. Ini hasil saat pemeriksaan, bukan jaminan sepanjang waktu.

Uji alur menggunakan server HTTP fixture Supabase RPC yang menjalankan SQL migrasi asli pada PostgreSQL PGlite dengan role service_role. Tidak meniru respons SQL dengan angka tetap. Semua URL/kredensial uji hanya lokal; tidak membaca `.env.local` dan tidak menghubungi project produksi.

Runtime pemeriksaan lokal Node 26.13.1; target deployment dan CI Node 22.x. Workflow Node 22 disertakan tetapi belum dijalankan pada GitHub. Tidak ada pengujian visual interaktif browser untuk perubahan dialog pada paket ini.

Belum diverifikasi: deployment pada akun Vercel, eksekusi migrasi native pada project Supabase pengguna, kredensial project sebenarnya, kompilasi firmware Arduino, dan perangkat/relay fisik. Paket siap untuk dihubungkan, tetapi tidak mengklaim project cloud pengguna sudah tersambung. `npm run verify:deployment -- https://DOMAIN` memeriksa koneksi sesungguhnya sesudah deployment tanpa menulis data.
