
<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Kebijakan delegasi LMS (Pi)

Kebijakan ini melengkapi aturan Next.js di atas, bukan menggantikannya. Berlaku untuk agen utama dan subagen yang bekerja pada proyek ini.

1. **Koordinator utama: OpenAI.** Agen utama memahami kebutuhan, berdiskusi, menyusun rencana, memeriksa kode, dan mereview hasil. Pertahankan model utama OpenAI dan konfigurasi provider lain; jangan mengganti model utama dengan model coder.

2. **Delegasi implementasi substantif secara default.** Gunakan subagen bernama `coder` dengan profil global `~/.pi/agent/agents/coder.md` dan model `nine-router/pi` untuk fitur baru, perubahan lintas file, refactor, perbaikan bug yang cukup kompleks, serta pembuatan pengujian yang menyertainya. Jangan menunggu pengguna menyebut kata "subagen". Kebijakan pemilihan/delegasi ini dijalankan oleh koordinator; coder hanya mengerjakan tugas yang diberikan dan tidak boleh spawn agen tambahan.

3. **Pengecualian untuk koreksi kecil.** OpenAI boleh mengedit langsung untuk koreksi kecil dan terlokalisasi, seperti typo, penyesuaian sederhana, atau kekurangan kecil hasil coder. Jangan memakai pengecualian ini untuk mengerjakan seluruh fitur sendiri. Ukuran risiko lebih penting daripada jumlah baris.

4. **Bedakan diskusi dan implementasi.** Untuk permintaan diskusi/rancangan saja, jangan mulai implementasi. Untuk permintaan implementasi yang jelas, lanjutkan sesuai lingkup tanpa meminta persetujuan berulang yang tidak diperlukan.

5. **Berikan brief coder yang lengkap.** Saat memanggil tool `subagent`, gunakan `agent: "coder"`, tetapkan `cwd` ke direktori tugas yang sesuai, dan sertakan:
   - tujuan dan keputusan rancangan yang telah disepakati;
   - konteks kode serta file/dokumen yang relevan, termasuk instruksi proyek dan panduan Next.js yang perlu dibaca;
   - batasan lingkup dan hal yang tidak boleh diubah, termasuk perubahan pengguna yang sudah ada;
   - kriteria penerimaan;
   - pengujian yang perlu dilakukan.
   Jangan menganggap coder otomatis melihat semua percakapan; profilnya memakai `session-mode: standalone`. Profil coder menggunakan tool `read, write, edit, bash` tanpa kemampuan spawn tambahan.

6. **Hindari edit bersamaan.** Selama coder sedang mengedit, OpenAI jangan mengedit file yang sama. Tunggu coder selesai atau koordinasikan penghentiannya sebelum mengambil alih perbaikan. `subagent` bersifat asynchronous: acknowledgement peluncuran bukan hasil selesai; tunggu hasil otomatis dari extension, jangan melakukan polling untuk mendeteksi penyelesaian. Pesan steering melalui `subagent_message` bukan bukti bahwa coder telah berhenti mengedit.

7. **Review dan verifikasi wajib.** Setelah coder selesai, OpenAI wajib meninjau diff dengan membedakan perubahan coder dari perubahan pengguna yang sudah ada, lalu memverifikasi hasil dengan pengujian yang relevan. Perbaiki kekurangan kecil secara langsung; delegasikan kembali kekurangan substantif ke coder.

8. **Jika coder atau 9router gagal.** Beri tahu pengguna. OpenAI boleh menyelesaikan perbaikan kecil, tetapi harus meminta persetujuan sebelum mengambil alih implementasi besar. Jangan diam-diam mengganti model/provider atau mengklaim delegasi berhasil saat belum ada hasil.

9. **Lindungi pekerjaan pengguna.** Pertahankan perubahan pengguna yang sudah ada; jangan menimpa atau membatalkannya. Jangan commit, push, melakukan migrasi database, atau deploy tanpa izin pengguna. Terapkan batasan ini juga pada brief coder.

10. **Laporan akhir yang dapat diverifikasi.** Jelaskan pekerjaan coder, koreksi langsung OpenAI (atau nyatakan tidak ada), pengujian yang benar-benar dijalankan beserta hasilnya, dan batasan yang tersisa. Jangan mengklaim pengujian yang tidak dijalankan.

