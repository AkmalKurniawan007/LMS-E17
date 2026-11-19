# Desain singkat Excel backlog marketing

Pengguna meminta Excel pekerjaan tersisa, urutan yang dikerjakan dahulu, dan deadline; memilih usulan15hari kerja tanpa tanggal wajib. Ini artefak perencanaan, bukan izin implementasi backlog, aktivasi, migrasi, pembayaran, atau deployment. Pekerjaan Midtrans tetap prioritas; penulis artefak tidak mengedit aplikasi.

Pendekatan dipilih koordinator: XLSX asli multi-sheet, bukan CSV yang kehilangan beberapa sheet/format. Tanpa dependensi/install baru; Python stdlib zipfile/XML cukup. Alternatif CSV lebih ringan tetapi tidak sesuai hasil Excel terstruktur; otomasiOffice tidak tersedia dan tidak diperlukan.

Empat sheet: Ringkasan, Backlog, Timeline15hari, Catatan. Backlog memuatID/urutan/prioritas/kategori/pekerjaan/status/bukti atau konteks/langkah/hasil penerimaan/dependensi/PICusulan/hari-mulai/hari-target/tanggal mulai/deadlineusulan/izin atau prasyarat/catatan risiko. Semua sel BahasaIndonesia, filter/freeze/headerwrap/warna/dateformat, statusdropdown bila praktis, hyperlink internal opsional. Timeline tanggalkerja nyata dan blok perpekerjaan. Ringkasan tidak mengklaim80% terukur.

Baseline 17November2026 (WIB);15hari Senin–Jumat inklusif berakhir7Desember2026. Tidak mengklaim pengecualian liburnasional atau perataan kapasitas; rentanghari dapatberirisan untukreview/QA, hanya satu penulis kode substantif bersamaan. Tanggal usulan bergantungkapasitas/blocker/persetujuan.

Data hanya konteks publik/sanitized: accepted source19 paths0Critical/Important4Minor; sequential312/312 vs earlierparallel311/312; historical104failurerecords (86leaves18parents), bukan104bugunik. SQLsudahdipasangdan6fieldtransfer/accountnonaktifboundSUDAHSELESAI, bukanbacklogulang. Runtimegagal next.config.ts, dependencyinvestigationinprogress; proxy/tunnel/Dashboard/provider/browser/UAT/deploybelumsiap. Jangan memasukkan secret,merchantactual,UUIDactual,privateprofilecontents,students/authstore/vendordata. Sumber nama/pathauditpublik boleh.

Backlog harus membedakan temuanconfirmed, belumdiverifikasi, danusulanhardening; tidak mengaranghasilbrowsertests. Tag izin padaDB/activation/payment/deploy. Hasil akhir XLSX+generator+verifierstandalone pada docs/perencanaan/. Tidak ada perubahanproduk/package/config/SQL atau operasi eksternal.
