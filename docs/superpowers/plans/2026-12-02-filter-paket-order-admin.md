# Filter Paket Order Admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin dapat melihat pembeli menurut Paket 2/3 di daftar Order Pendaftaran yang sudah ada, termasuk pesanan Paket 3 saat ini dan lama.

**Architecture:** Tetap memakai data, filter status, pencarian, dan detail penempatan yang sudah ada. Hanya perbaiki saringan tier dan label yang terkait pada halaman Admin.

**Tech Stack:** Next.js App Router, React, TypeScript, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-02-filter-paket-order-admin-design.md` (disetujui pengguna; status penempatan tetap di detail).

## Global Constraints

- Tidak ada perubahan pembayaran, penempatan, role, DB, mapping, izin, modal Tambah Siswa Manual, atau kode layanan.
- Paket 2 = `expert`; Paket 3 = `complete` dan `bootcamp` lama. Pilihan video dan Semua Paket tetap berfungsi. Label `Paket 2 – Mentoring Plus` dan `Paket 3 – Pro Bootcamp (BNSP)`.
- Branch kerja proyek `rilis-vercel`; pertahankan semua perubahan yang sudah ada, CRLF/LF, dan cadangan SHA-256. Tes terisolasi dari database bersama. Tanpa `.env*`, install, `next dev`, commit, push, deploy, atau subagen tambahan dari implementer.

## Review Focus

- `complete` baru tidak hilang dari Paket 3; `bootcamp` lama tetap tampil.
- `expert` tetap hanya Paket 2; paket video tidak ikut tersaring sebagai Paket 3; mode Semua tetap utuh.
- Filter status Lunas, pencarian, dan detail penempatan tidak disentuh.
- `select` punya label aksesibel dan nilai opsi cocok dengan filter.
- Tidak ada perubahan terhadap hak atau tindakan pembayaran/penempatan.

## Task 1: Saringan paket pada daftar yang ada

**Files:**
- Modify: `src/app/(lms)/(dashboard)/admin/marketing/orders/page.tsx`
- Create: `tests/admin-order-package-filter.test.cjs`

**Interfaces:** gunakan filter tier yang sudah ada; opsi Paket 3 boleh memakai `complete` atau `bootcamp` sebagai nilai, selama keduanya terlihat dan tidak ada dua opsi Paket 3.

- [x] Tulis tes perilaku yang menjalankan saringan aktual dari halaman, dengan pesanan fiktif: Paket 3 melihat `complete` dan `bootcamp`, Paket 2 hanya `expert`, video `junior`, dan kosong menampilkan semua. Tidak ada data asli, jaringan atau dependency baru. Hindari menambah API/abstraksi produksi hanya agar dapat dites.
- [x] Jalankan `env -i PATH=/usr/bin:/bin HOME="$HOME" node --test tests/admin-order-package-filter.test.cjs`; harapkan RED karena `complete` tidak ikut hasil Paket 3 (bukan karena harness). Catat log dan exit.
- [x] Baca panduan Next.js Client Components lokal, cadangkan TSX (SHA-256), lalu ubah kondisi filter dan label opsi dengan diff terkecil. Gunakan label aksesibel pada pilihan paket. Biarkan filter status/pencarian dan detail pesanan utuh.
- [x] Jalankan ulang tes baru dan `git -c core.whitespace=cr-at-eol diff --check` pada file TSX; verifikasi akhir baris. Catat hasil dan `scoped.diff`, termasuk tes baru, tanpa commit.
