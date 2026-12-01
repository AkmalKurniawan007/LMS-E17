# Template email Supabase Auth (E17 Course)

Dipasang manual di **Supabase → Authentication → Emails → Templates**. Salin seluruh isi file HTML ke kolom **Message body** (mode source/HTML), isi **Subject**, lalu **Save**.

| Template Supabase | File | Subject | Isi |
|---|---|---|---|
| Confirm signup | `confirm-signup.html` | `Kode verifikasi akun E17 Course` | Kode OTP besar (kuning) |
| Reset Password | `reset-password.html` | `Atur ulang kata sandi E17 Course` | Tombol tautan reset (utama) + kode kecil untuk halaman Akun |
| Change Email Address | `change-email.html` | `Konfirmasi perubahan email E17 Course` | Kode OTP (biru) |

## Jangan diubah

- Tautan reset wajib tetap `{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=recovery` — aplikasi memverifikasi `token_hash` di halaman atur ulang (`/pembeli/atur-ulang-password` atau `/update-password`). Jangan diganti `{{ .ConfirmationURL }}`.
- `{{ .Token }}` di template reset tetap ada: halaman **Akun → Keamanan** memverifikasi kode pemulihan (`verifyOtp type=recovery`).
- Logo diambil dari `https://www.jarvis-project.my.id/assets/logo-wide.png`; jika domain berubah, perbarui URL logo dan footer.
- Masa berlaku “10 menit” mengasumsikan **Email OTP Expiration = 600** (Authentication → Providers → Email).

## Uji setelah memasang

1. Daftar akun baru → email “Kode verifikasi akun E17 Course”, kode terbaca, verifikasi berhasil.
2. Lupa kata sandi → email “Atur ulang kata sandi E17 Course”, tombol **Buat Kata Sandi Baru** membuka `jarvis-project.my.id`.
3. Ganti email dari halaman Akun → email biru dengan kode.
