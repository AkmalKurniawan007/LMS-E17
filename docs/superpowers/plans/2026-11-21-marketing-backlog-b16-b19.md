# Marketing backlog B16–B19

> Eksekusi di sesi utama sesuai pilihan sebelumnya. Jangan commit, push, deploy, menjalankan DDL live, atau mengubah data pengguna. Workbook menjadi daftar penerimaan; ledger menyimpan level bukti.

- [x] **B16:** lacak server action siswa/mentor/riwayat, subscription Realtime, ACL dan helper SQL; jalankan tes tertutup dan buktikan cabang read/write dalam fixture PostgreSQL baru tanpa jaringan. Pisahkan masalah draf, source aplikasi, dan apa yang tidak diketahui tentang live.
- [x] **B17:** izin khusus lokal diperoleh. Patch kandidat terpisah merevisi salinan `000009` dan `000010`; arsip tetap dipatok dan tidak ada migrasi baru. Satu predicate internal, tanpa RPC baru atau perubahan gateway. Enrollment aktif memakai effective tier native; histori nonaktif mempertahankan enrollment mandiri dan legacy order dengan binding sah. Native v2 saat ini mensyaratkan enrollment aktif yang immutable. Filter Next.js saja tidak mencakup RLS/Realtime.
  - [x] RED PostgreSQL dummy: policy SELECT legacy draf memberi akses ketika kontrak baru harus menolaknya.
  - [x] GREEN di salinan sementara: predicate internal dengan guard owner/ACL dan prasyarat native resolver, dua draf dan assertion READ/INSERT/create-room.
  - [x] Review Main, 20 pemeriksaan PG, 109 tes aplikasi dan 35 tes struktur arsip; full-chain rollout/funded v2 dalam RLS dan transport live belum diuji.
- [ ] **B18:** siapkan skenario satu invoice BNI VA Sandbox yang belum dibayar untuk pembatalan dari UI. Tidak memakai profil live, provider, atau tunnel tanpa gate tersendiri. Setelah grace, inquiry invoice itu saja; buktikan closure/no payment/no grant. Jadwalkan expiry/deny terpisah; refund manual. Shutdown wajib; jangan sweep invoice lama.
- [ ] **B19:** praverifikasi lokal dengan fake transport dan PostgreSQL dummy untuk callback/inquiry, ACK setelah persistensi, retry/duplikasi, race dan rollback. Tutup task hanya setelah gate B18 dan bukti cakupan diterima; jangan menyebut precheck sebagai UAT provider.
- [x] Sinkronkan hasil B16–B17 ke workbook tanpa mengubah formula atau menghapus bukti sebelumnya. B18–B19 tetap terbuka.
