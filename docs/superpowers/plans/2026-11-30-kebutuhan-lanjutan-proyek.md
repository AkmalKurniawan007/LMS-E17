# Kebutuhan untuk melanjutkan proyek E17 Course menuju rilis

Dibuat 30 Nov 2026 setelah UAT 29 Nov (14/14 OK) dan perbaikan lanjutan. Status fitur: sebagian besar lulus uji di `localhost:3000` (tersambung database bersama). Status siap rilis: belum — yang tersisa terutama versi online, layanan produksi, dan penutupan celah.

Keterangan kolom **Siapa**: **P** = pengguna (keputusan/akses/dashboard), **A** = agen (pengerjaan), **P+A** = bersama.

## A. Keputusan yang dibutuhkan dari pengguna

| No | Keputusan | Pilihan / contoh | Siapa | Status |
|---|---|---|---|---|
| A1 | Izin teknis di repo: commit semua perubahan, membuat file migrasi di `supabase/migrations/`, menjalankan `npm install`/`npm ci` dan `next build` | Ya | P | **Diizinkan 30 Nov** |
| A2 | Hosting dan domain | **Vercel** + domain pengguna (nama domain menyusul) | P | **Diputuskan** |
| A3 | Asisten AI pada rilis pertama | **Sembunyikan dulu** | P | **Diputuskan** |
| A4 | Metode bayar saat rilis | **QRIS saja** | P | **Diputuskan** |
| A5 | Masa akses video bawaan per paket | **2 bulan** (semua paket) | P | **Diputuskan** |
| A6 | Beli ulang setelah masa akses habis | **Ditunda**; sementara Admin memperpanjang lewat tab Akses Pembeli | P | **Diputuskan** |
| A7 | Fitur pindah/keluarkan peserta dari batch | Dikerjakan nanti (keputusan saat ini: dikunci) | P | Ditunda |

## B. Pengaturan yang dilakukan pengguna di dashboard (agen memandu, rahasia tidak dikirim ke chat)

| No | Pekerjaan | Catatan | Siapa | Status |
|---|---|---|---|---|
| B1 | Ajukan **aktivasi Midtrans produksi** | Butuh dokumen usaha; prosesnya paling lama, mulai lebih awal | P | Belum |
| B2 | Akun hosting + variabel lingkungan | Supabase, Midtrans, Resend, Google OAuth, `CRON_SECRET` (dan Gemini jika A3 = aktif) | P | Belum |
| B3 | DNS domain | Arahkan ke hosting; tambah record verifikasi Resend | P | Belum |
| B4 | Resend | Verifikasi domain pengirim, tetapkan alamat pengirim | P | Belum |
| B5 | Supabase Dashboard | Site URL + Redirect URL domain asli (termasuk rute reset password), Email OTP Expiration = 600, SMTP Auth | P | Belum |
| B6 | Google Cloud | Tambah redirect URI login Google untuk domain asli | P | Belum |
| B7 | Midtrans dashboard (setelah B1) | Kunci produksi di hosting, URL notifikasi permanen di domain asli; hentikan tunnel/URL Sandbox sementara | P+A | Belum |
| B8 | Akun staf | Admin dan mentor mengganti password bawaan | P | Belum |

## C. Pekerjaan agen (setelah izin A1)

| No | Pekerjaan | Siapa | Status |
|---|---|---|---|
| C1 | Commit semua perubahan dengan pesan yang jelas (tanpa push sebelum izin) | A | **Selesai** (fde546d, 9c1a24e akhir baris saja, d329334) |
| C2 | Ubah migrasi yang sudah dipasang langsung ke Produksi menjadi file migrasi di repo, sesuai riwayat `supabase_migrations` (curriculum_module_link_v1, mentoring_batch_registration_v1, mentoring_auto_placement_v1, quiz_task_is_bnsp_flag, lms_rls_batch_scope_v1, video_access_duration_v1, video_access_per_user_override_v1, midtrans_core_v3) | A | **Selesai** (cecf7c7) + `supabase/MIGRATIONS-STATUS.md` |
| C3 | Pasang dependensi (`@google/genai` belum terpasang) dan buat `next build` lulus | A | **Selesai**: `npm ci` + `next build` lulus di salinan terisolasi (Linux, env placeholder); `node_modules` checkout tidak diubah karena dipakai localhost Windows |
| C4 | Jalankan seluruh tes untuk baseline sebelum rilis | A | **Selesai**: 3661 tes, 3499 lulus, 161 gagal — 160 sama persis dengan baseline 29 Nov (kegagalan lama), 1 artefak salinan terisolasi (file bukti `.superpowers` tidak ikut); tidak ada regresi |
| C5 | Sembunyikan menu Asisten AI (jika A3 = sembunyikan) | A | **Selesai**: menu dihapus, `/admin/asisten` & `/mentor/asisten` → 404; terpasang di localhost |
| C6 | Kunci proyek akhir BNSP khusus Paket 3 di database (RLS insert `task_submissions`) | A | **Selesai 1 Des** (final_project_paket3_rls_v1) |
| C7 | Periksa izin tabel lama `video_access` dan izin penyimpanan file (storage) | A | **Selesai 1 Des** (video_access_acl_v1, storage_hardening_v1); smoke upload/pratinjau oleh pengguna |
| C8 | Beli ulang setelah masa akses habis (jika A6 = sebelum rilis) | A | Belum |
| C9 | Jadwal cron: rekonsiliasi pembayaran dan pengingat kelas dengan `CRON_SECRET` | A | **Selesai 1 Des** (harian, Vercel Hobby; class_reminder_logs_v1) |
| C10 | Bersihkan 3 profil yatim (setelah izin) | A | **Selesai 1 Des** (3 dihapus, 1 email dibebaskan) |
| C11 | Rencana rilis + cara pembatalan (rollback) + pemantauan error + backup database | A | Belum |

## D. Uji akhir di domain asli (pengguna + agen)

| No | Uji | Status |
|---|---|---|
| D1 | Daftar, OTP, login Google, reset password di domain asli | **Lulus (dikonfirmasi pengguna)** |
| D2 | Bayar Paket 2 dengan tab pembeli ditutup → status lunas lewat notifikasi Midtrans → email konfirmasi pembeli/Admin terkirim | **Lulus fungsi di Sandbox**: webhook mencatat Lunas; email pembeli diterima, email Admin diterima di Spam |
| D3 | Paket 3: bayar → masuk batch → kirim proyek akhir → dinilai mentor | **Lulus 3 Des** (Batch BNSP Frontend Bulan Desember): buka pendaftaran menempatkan otomatis 2 pembeli Paket 2 yang menunggu; pembeli Paket 3 uji masuk otomatis; 2 proyek akhir terkirim (1 baris per tugas) dan dinilai mentor, nilai+catatan tampil di siswa. Catatan: satu toast "Gagal menyimpan pengumpulan tugas" pada Test 2 — data menunjukkan Test 2 sudah tersimpan sekali (teks tersimpan = awalan teks di form), jadi itu kiriman kedua yang ditolak aturan 1 kiriman per tugas; pesan error bisa diperjelas |
| D4 | Paket 1: beli modul → video sesuai modul → masa akses tampil | Sebagian: pembelian modul lunas, kartu tampil di Kelas Aktif (commit 2814d3b, dicek pengguna "aman") |
| D5 | Chat batch dan tautan live (Gabung Meeting, Mulai Sesi sesuai jadwal, absen) | **Sebagian 3 Des**: Mulai Sesi terkunci sebelum jadwal dan aktif saat jadwal, absen Paket 2/3 tercatat, Selesaikan Sesi, kehadiran naik — lulus. **Chat gagal**: Produksi tidak punya `app_can_access_chat_room`/`get_or_create_direct_chat_room` dan kebijakan chat masih versi lama (draf 20261019000009/10 tidak pernah dipasang), tidak ada ruang grup untuk batch sejak 18 Sep (pesan terakhir 8 Okt). Perlu proyek terpisah: ruang grup otomatis per batch + izin chat. Label "Via: roll_call_online" diganti (67fa0bc). |
| D6 | Tampilan HP (Kelas Saya, Akses Video, Materi Belajar, checkout) | Belum — pengguna menemukan beberapa bagian UI mobile (selain Kelas Saya) bermasalah 2 Des; ditunda, kumpulkan screenshot |
| D7 | Satu pembayaran produksi nominal kecil sebelum dibuka untuk umum | Belum |

## E. Bisa menyusul setelah rilis

- BNI VA (jika A4 = QRIS saja).
- Asisten AI (migrasi asisten + pgvector + Gemini) jika disembunyikan di rilis pertama.
- Pindah/keluarkan peserta dari batch (A7).
- Halaman daftar pembeli lebih dari 1.000 orang; penyempurnaan UI kecil.
- Aturan waktu Mulai Sesi di tingkat database; “Selesaikan Sesi” dan halaman sesi Admin mengikuti jadwal.

## F. Yang sudah selesai (referensi, jangan dikerjakan ulang)

- Web Marketing v0.5: daftar/OTP, Google, reset password, kembali ke checkout (diuji pengguna).
- Midtrans Core v3 Sandbox QRIS: pembayaran lunas tercatat; kartu Kelas Saya.
- Kurikulum → Modul Paket 1, Simpan Semua, Terbitkan semua video.
- Penempatan otomatis Paket 2/3 + sakelar OFF/ON; uji nyata `lyntkurni` masuk Batch Bulan Desember.
- Izin database LMS per batch; penanda `is_bnsp`.
- Label Paket 2/3 untuk mentor; proyek akhir BNSP khusus Paket 3 (aplikasi).
- Perbaikan UAT 1–6 dan putaran 2–3 (Kelas Saya satu kartu, Dashboard, Akses Video per modul, jadwal sesi, Proyek Akhir mentor, nama mentor, masa akses per paket dan per pembeli).
- `AGENTS.md` diperbarui (aturan kerja agen).

## Langkah paling cepat untuk mulai

1. Pengguna menjawab **A1–A5** dan mulai **B1** (aktivasi Midtrans produksi).
2. Agen mengerjakan **C1–C4**, lalu C5–C7 dan C9.
3. Setelah hosting dan domain siap (B2–B6), agen memandu deploy dengan Midtrans Sandbox, lalu uji **D1–D6**.
4. Setelah Midtrans produksi aktif (B1, B7), uji **D7**, lalu rilis.

## Catatan teknis C1–C5 (30 Nov)

- 160 kegagalan tes lama tersebar di order-revocation-provenance (52), admin-order-confirmation-ui (25), midtrans-sandbox-operator (19), midtrans-closure-ui (18), marketing-security (14), module-landing-flow (8), tier-fail-closed-security (7), portfolio-moderation (6), midtrans-fix1-auth-cards (4) dan beberapa lainnya. Perlu dibereskan atau diperbarui sebelum rilis agar suite bersih — usulan tugas baru **C12**.
- 5 file migrasi di repo belum pernah diterapkan ke Produksi (lms_security_hardening, phase2 x2, assistant x2) — jangan jalankan `supabase db push`; lihat `supabase/MIGRATIONS-STATUS.md`.
- localhost:3000 sempat mati (log terakhir 30 Nov 00:06) dan dinyalakan ulang dengan launcher yang sama.

## Vercel tahap 1 (30 Nov)

- Project Vercel `lms-demo` → `https://lms-demo-seven-swart.vercel.app`, Production Branch `rilis-vercel`, Midtrans Sandbox.
- Env: SITE_URL/APP_URL = URL Vercel; Supabase Redirect URL `/**` ditambahkan; Google OAuth origin + `/api/auth/google/callback` ditambahkan.
- Dicek pengguna: login Admin dan login siswa berhasil di Vercel. Smoke anonim koordinator: `/`, `/en`, `/login`, Kelas Saya 200; tautan batch membawa `next` lengkap (kode terbaru).
- Belum: URL notifikasi Midtrans ke Vercel, cron rekonsiliasi (C9), domain sendiri, Resend domain.

## Domain dan email (1 Des)

- Domain `https://www.jarvis-project.my.id` (DNS Domainesia) aktif di Vercel; non-www → 308 ke www. Supabase Redirect URL, Google OAuth, SITE/APP_URL diperbarui oleh pengguna.
- Midtrans Sandbox Notification URL → `https://www.jarvis-project.my.id/api/webhooks/midtrans`. Awalnya 503 karena `MIDTRANS_GATEWAY_ACCOUNT_ID`/`MIDTRANS_CORE_CHECKOUT_ENABLED` belum ada di Vercel (di localhost disuntik launcher); setelah ditambah, POST tanpa tanda tangan → 400 (konfigurasi valid).
- Resend: domain `jarvis-project.my.id` Verified; `EMAIL_FROM` memakai domain.
- localhost:3000, proxy webhook, dan tunnel dimatikan; uji selanjutnya di domain.
