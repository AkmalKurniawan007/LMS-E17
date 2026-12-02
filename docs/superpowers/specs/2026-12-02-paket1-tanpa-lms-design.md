# Paket 1 tidak bisa masuk LMS (kecuali upgrade)

Disetujui pengguna 2 Des 2026.

- **Tujuan:** pembeli yang hanya punya Paket 1 (`video_access` tanpa pendaftaran kelas aktif) tidak bisa membuka LMS. Videonya tetap diputar di situs utama (Kelas Saya → `/kelas/[programId]`, `/belajar-mandiri/...`).
- **Upgrade:** setelah membeli Paket 2/3 dan lunas, penempatan otomatis membuat pendaftaran aktif → LMS terbuka otomatis (perilaku yang sudah ada, tidak diubah).
- **Perubahan:** di `src/app/(lms)/layout.tsx`, cabang "video-only" (`accept('junior', 'Pengguna')`) diganti `redirect('/pembeli/kelas-saya')`. Admin, mentor, dan siswa berpendaftaran aktif tidak berubah. Tautan di situs utama yang mengarahkan pembeli Paket 1 ke LMS (bila ada) diarahkan ke halaman video situs utama.
- **Pendekatan lain (ditolak):** menyembunyikan menu saja — LMS tetap bisa dibuka lewat alamat langsung.
- **Tidak diubah:** penempatan, pembayaran, video_access, database. Lulusan tanpa pendaftaran aktif sudah dialihkan hari ini (tetap).
