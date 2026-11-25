#!/usr/bin/env python3
"""Buat XLSX rencana marketing dengan Python stdlib saja, tanpa akses layanan.

Jalankan: python3 docs/perencanaan/buat_backlog_marketing.py
Pembuatan ulang memerlukan --force; --check-reproducible tidak menulis file.
Versi 2026-11-19 menambahkan sheet Checklist: setiap item pekerjaan dicentang
Ya/Belum, lalu Progres %, Status otomatis dan Ringkasan dihitung Excel.
Tanggal dan Timeline15hari tetap snapshot usulan.
"""
from collections import Counter
from datetime import date, timedelta
from io import BytesIO
from pathlib import Path
import hashlib
import sys
import xml.etree.ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

OUTPUT = Path(__file__).with_name('Backlog_Web_Marketing_2026-11-19.xlsx')
S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
P = 'http://schemas.openxmlformats.org/package/2006/relationships'
CHECKLIST_MAX_ROW = 2000  # jangkauan dropdown/CF/formula agar item tambahan ikut terhitung
STATUSES = ['Belum dimulai', 'Dikerjakan', 'Terblokir', 'Menunggu pengguna', 'Menunggu izin', 'Perlu verifikasi', 'Selesai']
# Bukti nyata per 19 November 2026; hanya dipakai untuk prefill Checklist.
BUKTI = {
    'B01': 'Runtime privat listen stabil, rute webhook menolak data rusak (400) — terverifikasi berulang 18–19 Nov.',
    'B02': 'Matriks 7 native binding terverifikasi (17 Nov); runtime berjalan 18–19 Nov.',
    'B03': 'API Sandbox terautentikasi: inquiry status (404 not found, auth diterima) dan Snap create 201 (19 Nov).',
    'B04': 'Webhook loopback 400 untuk data rusak (18–19 Nov).',
    'B05': 'Oracle regresi proxy diterima; review independen 0C/0I/0M (17 Nov).',
    'B06': 'Matriks proxy loopback 5/5 (18–19 Nov).',
    'B07': 'Tunnel HTTPS + matriks publik 6/6 termasuk TLS 1.2 (19 Nov).',
    'B08': 'Pengguna menyimpan URL notifikasi Sandbox (19 Nov).',
    'B09': 'Notifikasi Midtrans asli diterima lewat tunnel dengan 200 OK (durable ACK); settlement tercatat (19 Nov).',
    'B12': 'Pengguna menjalankan manual daftar akun, login, halaman program dan checkout Midtrans di browser (19 Nov); uji sistematis belum.',
    'B18': 'Jalur sukses Sandbox 19 Nov: aktivasi ≤15 menit, checkout, Snap, bayar simulator, settlement, bundle Expert, shutdown, inquiry. Expire/cancel/deny/refund belum.',
    'B23': 'UAT pengguna baru pada alur pembayaran/checkout 19 Nov; alur lain belum.',
}
# Prefill 19 Nov 2026: kunci = substring item (lowercase) yang dianggap selesai.
SELESAI_PENUH = {'B%02d' % n for n in range(1, 10)}  # seluruh item P0 sudah Ya
SELESAI_19NOV = {
    'B12': ['daftar akun', 'halaman program', 'periksa login', 'buyer checkout'],
    'B18': ['jalur sukses'],
    'B23': ['checkout', 'midtrans'],
}
# Status manual (kolom F) per 19 November 2026.
STATUS_MANUAL = {
    'B01': 'Dikerjakan', 'B02': 'Terblokir', 'B03': 'Belum dimulai', 'B04': 'Terblokir', 'B05': 'Belum dimulai',
    'B06': 'Terblokir', 'B07': 'Terblokir', 'B08': 'Belum dimulai', 'B09': 'Belum dimulai',
    'B10': 'Perlu verifikasi', 'B11': 'Belum dimulai', 'B12': 'Belum dimulai', 'B13': 'Perlu verifikasi',
    'B14': 'Menunggu izin', 'B15': 'Belum dimulai', 'B16': 'Perlu verifikasi', 'B17': 'Menunggu izin',
    'B18': 'Menunggu izin', 'B19': 'Belum dimulai', 'B20': 'Belum dimulai', 'B21': 'Belum dimulai',
    'B22': 'Belum dimulai', 'B23': 'Menunggu pengguna', 'B24': 'Belum dimulai', 'B25': 'Menunggu izin',
    'B26': 'Menunggu izin',
}
TASKS = []

def task(ident, priority, start, end, deps, status, category, title, context, steps, acceptance, owner, permission, risk):
    TASKS.append(dict(id=ident, priority=priority, start=start, end=end, deps=deps,
                      status=status, category=category, title=title, context=context,
                      steps=steps, acceptance=acceptance, owner=owner,
                      permission=permission, risk=risk))

task('B01', 'P0', 1, 3, '-', 'Dikerjakan', 'Runtime',
     'Diagnosis dan pulihkan runtime Next terisolasi',
     'Gagal memuat next.config.ts. Pemeriksaan koordinator tanpa kredensial menemukan kegagalan plugin next-intl menyebut prebuild @parcel/watcher-linux-x64-glibc yang hilang; investigasi dependency aktif, belum ada klaim perbaikan.',
     'Rekam error teredaksi; periksa konfigurasi dan dependency pada lingkungan terisolasi yang disetujui; tentukan perbaikan minimal. Jangan jalankan Next di root asli atau restart buta mirror gagal.',
     'Runtime listen stabil DAN route merespons sesuai harapan; simpan bukti probe dan batasan. TCP terbuka saja tidak cukup.',
     'Engineer runtime (usulan)', 'Provisioning atau perubahan tambahan memerlukan izin terpisah.',
     'Paket yang disebut error bukan bukti seluruh akar masalah; jadwal hilir bergeser bila runtime belum stabil.')
task('B02', 'P0', 3, 3, 'B01', 'Terblokir', 'Dependency Linux',
     'Verifikasi akhir dependency Linux, ABI, lock, dan probe',
     'Lima dependency/probe awal sudah diverifikasi; tugas ini menutup gap akhir setelah runtime diperbaiki, bukan mengulang klaim bahwa semua probe awal hilang.',
     'Bandingkan set dependency akhir, ABI dan lock dengan lingkungan target; ulang probe yang relevan secara terbatas; catat gap.',
     'Matriks dependency/ABI/lock/probe akhir berisi hasil aktual dan setiap gap; tidak ada perubahan repo atau instalasi dari tugas verifikasi ini.',
     'Engineer runtime / reviewer (usulan)', 'B01 stabil; tanpa perubahan repo/install. Eskalasi kebutuhan provisioning untuk izin baru.',
     'Hasil lima probe awal tidak menjamin seluruh jalur runtime akhir.')
task('B03', 'P0', 3, 4, 'B01,B02', 'Belum dimulai', 'Sandbox API',
     'Cek kredensial dan cakupan API Sandbox secara nonmutasi',
     'Akun Sandbox SNAP asli yang tidak aktif sudah bound; API provider belum diverifikasi. Jangan mengulang setup akun sebagai TODO.',
     'Gunakan pemeriksaan terotorisasi, dibatasi waktu dan nonmutasi; catat hanya status/metadata aman; jangan mencetak secret.',
     'Bukti status autentikasi dan cakupan akses atau blocker yang spesifik; tidak membuat payment, tidak mengklaim kepemilikan client.',
     'Engineer integrasi + pengguna (usulan)', 'B01 dan B02 selesai; akses rahasia melalui kanal aman yang sudah diizinkan.',
     'Kredensial/scope dapat ditolak; autentikasi berhasil bukan bukti lifecycle pembayaran.')
task('B04', 'P0', 3, 4, 'B01,B02', 'Terblokir', 'Webhook loopback',
     'Kompilasi dan uji webhook loopback',
     'Backend runtime harus stabil; tidak ada klaim webhook live berhasil.',
     'Kompilasi route; kirim fixture lokal aman; periksa notifikasi malformed dan kondisi backend gagal tanpa settlement.',
     'Malformed menghasilkan 400 generik; kegagalan menghasilkan 503 generik; bukti respons teredaksi dan tidak ada settlement.',
     'Engineer integrasi (usulan)', 'Runtime B01/B02 stabil; fixture loopback nonfinansial saja.',
     'ACK/kompilasi saja tidak membuktikan persistensi atau pembayaran valid.')
task('B05', 'P0', 4, 5, 'B04', 'Belum dimulai', 'Regresi Minor M4',
     'Sinkronisasi regresi abort proxy dan diagnosis konkurensi',
     'Sequential 312/312 lulus; parallel sebelumnya 311/312 dengan satu kegagalan proxy Timer yang tidak berubah. Retry bukan penutupan temuan M4.',
     'Dengan dummy loopback, tunggu upstream benar-benar masuk secara bounded; abort lalu tunggu close acknowledgement; bandingkan eksekusi sequential/parallel.',
     'Regresi deterministik dengan bukti entry, abort dan close; penyebab konkurensi dijelaskan; bukti gagal sebelumnya tetap dicatat.',
     'Engineer pengujian (usulan)', 'B04; hanya fixture dummy loopback dan perubahan scoped yang disetujui.',
     'Flaky hijau tidak menutup kegagalan lama; hindari timeout tanpa batas.')
task('B06', 'P0', 5, 5, 'B04,B05', 'Terblokir', 'Proxy terbatas',
     'Verifikasi proxy loopback khusus notifikasi yang ketat',
     'Proxy ketat belum terbukti siap menjadi pintu masuk tunnel.',
     'Batasi POST dan exact path; uji batas payload/waktu, stripping header, exact ACK, penolakan path lain dan kegagalan upstream.',
     'Matriks positif/negatif lulus di loopback; kegagalan 503 generik; hanya endpoint notifikasi dapat diteruskan.',
     'Engineer integrasi + reviewer (usulan)', 'B04 dan B05; tidak membuka seluruh aplikasi Next.',
     'Header atau path bocor dapat memperluas permukaan akses; hentikan bila pembatasan gagal.')
task('B07', 'P0', 5, 6, 'B06', 'Terblokir', 'Tunnel sementara',
     'Siapkan HTTPS tunnel hanya untuk notifikasi',
     'Tunnel publik belum diverifikasi; tidak boleh mengekspos seluruh Next.',
     'Setelah izin, gunakan tool resmi versi dipin; arahkan hanya ke proxy B06; verifikasi TLS, route yang ditolak, dan prosedur menghentikan tunnel.',
     'Endpoint HTTPS sementara hanya menerima alur notifikasi yang dibatasi; bukti versi, batas akses dan rencana penghentian.',
     'Engineer integrasi (usulan)', 'B06 lulus; provisioning/tool/tunnel baru memerlukan persetujuan sesuai scope.',
     'URL dan ketersediaan sementara dapat berubah; jangan menjanjikan uptime atau URL tetap.')
task('B08', 'P0', 6, 6, 'B07', 'Menunggu pengguna', 'Dashboard Sandbox',
     'Pengguna mengatur URL notifikasi Sandbox dan menyimpan URL lama',
     'Browser Dashboard terautentikasi belum tersedia; tindakan Dashboard dilakukan pengguna.',
     'Minta pengguna menyimpan URL lama pada kanal aman lalu memasang URL tunnel terverifikasi; konfirmasi metadata aman tanpa tangkapan layar kunci.',
     'Pengguna mengonfirmasi URL notifikasi Sandbox dan jalur rollback URL lama; tidak ada secret di workbook/log.',
     'Pengguna pemilik Dashboard (usulan)', 'B07 aktif dan persetujuan pengguna; jangan meminta screenshot kunci.',
     'Ketersediaan pengguna/tunnel dapat menggeser semua pengujian provider.')
task('B09', 'P0', 6, 7, 'B08,B03', 'Belum dimulai', 'Transport provider',
     'Uji transport/notifikasi provider nonfinansial bersama pengguna',
     'API, Dashboard dan pengiriman provider belum dibuktikan end-to-end.',
     'Jalankan uji nonfinansial yang disepakati; cocokkan kirim/terima dan respons; bedakan delivered 400/404 dengan notifikasi valid yang menghasilkan durable 200.',
     'Bukti transport dan klasifikasi respons aktual; tidak mengklaim invoice, payment, aktivasi, atau lifecycle sudah diterima.',
     'Engineer integrasi + pengguna (usulan)', 'B08 dan B03; batas nonfinansial, tanpa membuat pembayaran.',
     'Transport sampai tidak sama dengan notifikasi valid/durable atau penerimaan pembayaran.')
task('B10', 'P1', 1, 5, '-', 'Perlu verifikasi', 'Triage historis',
     'Triage catatan kegagalan historis dan pisahkan utang marketing',
     '104 catatan kegagalan di 5 file = 86 leaf + 18 parent; bukan 104 bug unik.',
     'Dedup leaf/parent; pilih suite aman secara eksplisit; repro hanya cakupan relevan; tandai marketing, tidak terkait, atau belum terverifikasi. Jangan glob seluruh suite native/DB.',
     'Daftar repro, bukti, pemilik usulan dan cakupan; tidak mengubah failure record menjadi jumlah bug unik.',
     'QA / reviewer (usulan)', 'Suite eksplisit dan aman; native/DB memerlukan cakupan izin terpisah.',
     'Catatan historis tidak membuktikan semua masalah masih ada saat ini.')
task('B11', 'P1', 7, 8, 'B10', 'Belum dimulai', 'Owner UI Minor M1',
     'Perbaiki mock owner UI dan assertion jalur normal',
     'Minor M1 pada review sumber: mock/assertion owner UI perlu ditindaklanjuti secara terbatas.',
     'Repro dari B10; sesuaikan kontrak mock; tambah assertion jalur normal dan error yang nyata; review perubahan.',
     'Tes scoped membuktikan jalur normal; error isEnrollmentTier tidak ditelan agar tes tampak hijau.',
     'Engineer UI + reviewer (usulan)', 'B10; perubahan kode scoped melalui satu penulis dan persetujuan kerja terkait.',
     'Mock terlalu longgar menghasilkan hijau semu.')
task('B12', 'P1', 7, 9, 'B04,B08', 'Belum dimulai', 'Browser marketing',
     'Uji browser alur marketing kritis',
     'Belum ada klaim browser hijau untuk alur ini; runtime dan Dashboard masih gate.',
     'Dengan akun uji terotorisasi, periksa landing, program, pricing, login, register, recovery, buyer checkout, history dan navigasi learning; dokumentasikan hasil per alur.',
     'Matriks aktual pass/fail/terblokir dan bukti aman; tidak mengedit pelanggan asli atau membuat pembayaran nyata tanpa izin.',
     'QA browser (usulan)', 'B04/B08 siap; akun dan data uji terotorisasi; mutasi akun uji hanya sesuai izin.',
     'Browser/provider belum diverifikasi; QA paralel memerlukan kapasitas reviewer independen.')
task('B13', 'P1', 5, 7, 'B10', 'Perlu verifikasi', 'Audit checkout',
     'Audit gap wiring RPC/source checkout manual dan modular saat ini',
     'Gap manual/modular perlu konfirmasi segar; jangan berasumsi setiap RPC tidak ada.',
     'Lacak kontrak pemanggil, RPC dan source aktif; buat repro terisolasi; klasifikasikan gap terkonfirmasi vs dugaan.',
     'Peta wiring saat ini, kontrak dan repro teredaksi; temuan yang tidak terkonfirmasi tidak dijadikan bug pasti.',
     'Engineer backend / reviewer (usulan)', 'B10; audit tidak memberi izin DDL atau perubahan produksi.',
     'Draft/histori dapat berbeda dari keadaan aktif.')
task('B14', 'P1', 8, 10, 'B13', 'Menunggu izin', 'Perbaikan checkout kondisional',
     'Perbaiki backend/source manual-modular bila audit mengonfirmasi gap',
     'Kondisional pada B13; spreadsheet ini bukan otorisasi perubahan.',
     'Ajukan scope dan izin; perbaiki source/fixture minimal untuk gap terkonfirmasi; uji kontrak dan review; pisahkan kebutuhan DDL.',
     'Bukti fixture scoped dan review untuk gap nyata; jika tidak terbukti, catat tidak perlu perubahan. DDL/produksi tetap gate terpisah.',
     'Engineer backend + reviewer (usulan)', 'Izin eksplisit scope perbaikan setelah B13; DDL DB/penerapan produksi perlu izin terpisah.',
     'Tanpa izin tetap terblokir; tidak melakukan migrasi otomatis.')
task('B15', 'P1', 10, 11, 'B11,B14', 'Belum dimulai', 'Regresi otoritas',
     'Regresi role dan otoritas learning saat ini',
     'Verifikasi otoritas tidak boleh mengandalkan upgrade credit sebagai authorization.',
     'Dengan fixture lokal yang diizinkan, uji null buyer role, enrollment independen, transfer manual dan akses learning; pastikan upgrade credit bukan otoritas akses.',
     'Matriks positif/negatif membuktikan role/current learning authority sesuai kontrak; tidak memakai data siswa asli.',
     'Engineer pengujian + reviewer (usulan)', 'B11/B14; fixture lokal dan izin yang sesuai, bukan mutasi akun pelanggan.',
     'Gate perbaikan backend dapat menggeser regresi; kredensial bukan data fixture.')
task('B16', 'P1', 6, 8, 'B10', 'Perlu verifikasi', 'Audit chat/RLS',
     'Audit chat, RLS dan status draft dengan repro scoped',
     'Draft yang sudah ada bukan izin rollout; masalah saat ini belum otomatis terkonfirmasi.',
     'Audit kontrak chat dan kebijakan akses; identifikasi status draft; buat repro scoped tanpa patch produksi luas.',
     'Peta temuan terkonfirmasi/tidak terkonfirmasi dan batas pengaruh; rancangan koreksi bila diperlukan.',
     'Reviewer keamanan / backend (usulan)', 'B10; audit tidak mengizinkan migrasi atau rollout draft.',
     'RLS menyangkut isolasi data; hindari akses data pelanggan/siswa.')
task('B17', 'P1', 9, 11, 'B16', 'Menunggu izin', 'Koreksi chat/RLS kondisional',
     'Koreksi chat/RLS hanya bila temuan terkonfirmasi dan diizinkan',
     'Perubahan kondisional hasil audit B16, bukan persetujuan menerapkan draft lama.',
     'Ajukan scope/izin; perbaiki minimal; buktikan pembatasan akses melalui fixture positif/negatif dan review.',
     'Bukti fixture scoped dan review; tidak ada migrasi/reset DB yang belum diizinkan.',
     'Engineer backend + reviewer keamanan (usulan)', 'Izin eksplisit setelah B16; migrasi DB atau reset membutuhkan izin terpisah.',
     'Jika audit tidak mengonfirmasi masalah, catat tidak perlu perubahan; jangan patch produksi luas.')
task('B18', 'P1', 11, 12, 'B09,B15', 'Menunggu izin', 'UAT lifecycle Sandbox',
     'UAT lifecycle pembayaran Sandbox hanya setelah izin baru',
     'Pembayaran, penulisan pelanggan, aktivasi umum dan real-money saat ini tidak diizinkan; transport B09 bukan penerimaan lifecycle.',
     'Minta izin baru dan scope test yang spesifik; siapkan data uji dan skenario lifecycle Sandbox; jalankan hanya tindakan yang disetujui.',
     'Jika disetujui: bukti aktual sesuai scope. Jika belum: tetap terblokir dan geser deadline; tidak ada klaim lifecycle/aktivasi diterima.',
     'Pengguna + QA integrasi (usulan)', 'Izin baru EKSPLISIT untuk payment lifecycle Sandbox dan scope test; B09/B15 selesai. Tidak mencakup real-money/aktivasi umum.',
     'Tanggal sepenuhnya bergantung izin; tidak menjalankan payment atau mutasi pelanggan dari backlog ini.')
task('B19', 'P1', 12, 13, 'B18', 'Belum dimulai', 'Regresi callback',
     'Regresi callback, inquiry, durability, retry dan race',
     'Signature valid saja tidak berarti paid; ACK harus sesudah commit durable.',
     'Setelah gate B18, uji local/mock yang terotorisasi: callback/inquiry, persistensi, duplikasi/retry, race dan kegagalan commit; jangan melakukan settlement nyata.',
     'Bukti assertion signature bukan paid; ACK sesudah durable commit; hasil retry/race aktual beserta batasan.',
     'Engineer pengujian integrasi (usulan)', 'B18 dan scope local/mock yang diizinkan; settlement nyata perlu izin baru terpisah.',
     'Jika B18 tertahan, geser jadwal; hasil mock tidak mengklaim settlement provider nyata.')
task('B20', 'P2', 7, 8, 'B05', 'Belum dimulai', 'Mirror Minor M2',
     'Perbaiki topology direktori kosong pada tooling mirror',
     'Minor M2 dari review sumber; bukan blocker runtime yang sudah terbukti.',
     'Setelah persetujuan terpisah, buat repro kosong/bertingkat pada fixture tooling; perbaiki scoped dan review.',
     'Tes topology direktori kosong dan review scoped; mirror lama tidak di-rebaseline.',
     'Engineer tooling + reviewer (usulan)', 'B05; perubahan tooling memerlukan persetujuan scope terpisah.',
     'Jangan mengubah baseline mirror lama atau mengambil alih perbaikan runtime.')
task('B21', 'P2', 8, 9, 'B20', 'Belum dimulai', 'Mirror Minor M3',
     'Verifikasi/perbaiki parent fsync direktori antara pada mirror',
     'Minor M3: fsync parent direktori antara perlu pembuktian scoped.',
     'Dengan izin scoped, tambah failure tests dan pembuktian urutan parent fsync; review perubahan tooling, bukan rebaseline mirror.',
     'Bukti scoped dan failure tests menjelaskan jaminan aktual; tidak mengklaim crash durability melampaui pengujian.',
     'Engineer tooling + reviewer (usulan)', 'B20; persetujuan tooling terpisah dan fixture terisolasi.',
     'Durability bergantung filesystem/lingkungan; tidak overclaim dari tes unit.')
task('B22', 'P1', 13, 14, 'B17,B19,B21', 'Belum dimulai', 'Regresi akhir',
     'Regresi targeted akhir dan perbandingan utang',
     'Accepted source: 19 path, 0 Critical/Important, 4 Minor; tidak sama dengan seluruh website pristine green.',
     'Jalankan suite aman yang eksplisit; bandingkan debt awal; perbaiki/review Critical/Important marketing yang benar-benar terkonfirmasi; simpan hasil lengkap.',
     'Daftar command, hasil aktual, temuan tersisa dan review; tidak menyembunyikan kegagalan atau mengklaim semua suite hijau.',
     'QA / reviewer independen (usulan)', 'B17/B19/B21; scope aman; perubahan temuan baru tetap perlu persetujuan sesuai risiko.',
     'P1 bergantung B21 P2; pengurutan prioritas bukan urutan kalender mutlak.')
task('B23', 'P1', 14, 14, 'B12,B22', 'Menunggu pengguna', 'UAT pengguna',
     'UAT pengguna untuk marketing inti',
     'Belum ada hasil penerimaan pengguna; akun/data uji harus diizinkan.',
     'Sepakati alur inti dan batas uji; dampingi pengguna pada data uji yang diizinkan; catat pass/fail dan yang di luar cakupan.',
     'Catatan UAT aktual dengan keputusan pengguna dan blocker terbuka; bukan asumsi penerimaan.',
     'Pengguna + QA (usulan)', 'B12/B22; ketersediaan pengguna dan data uji yang diizinkan.',
     'UAT satu hari adalah usulan, dapat bergeser sesuai temuan dan kapasitas.')
task('B24', 'P1', 14, 15, 'B23', 'Belum dimulai', 'Rencana rilis terbatas',
     'Siapkan review rilis terbatas dan rencana backup/rollback',
     'Ini penyusunan rencana/runbook, bukan ekspor data, push atau deployment aktual.',
     'Rangkum UAT/risiko tersisa; siapkan runbook, rencana backup-rollback dan smoke/reconcile nonmutasi; tentukan scope rilis minimal.',
     'Dokumen review rilis dan rencana rollback yang dapat direview; tidak mengekspor data atau commit/push/deploy.',
     'Engineer rilis + reviewer (usulan)', 'B23; hanya perencanaan, tindakan operasional memerlukan izin terpisah.',
     'Dirty branch dan utang tidak boleh tersapu ke rilis tanpa review.')
task('B25', 'P1', 15, 15, 'B24', 'Menunggu izin', 'Gate keputusan rilis',
     'Keputusan eksplisit rilis DAN gate aktivasi pembayaran terpisah',
     'Workbook tidak memberi izin rilis maupun aktivasi; pengguna boleh menolak/menunda.',
     'Ajukan scope rilis, bukti dan risiko; rekam keputusan rilis; ajukan keputusan aktivasi pembayaran secara terpisah bila diminta.',
     'Keputusan eksplisit terpisah dan batasnya tercatat; tanpa persetujuan, gate tetap tertutup.',
     'Pengguna pemberi persetujuan (usulan)', 'Izin rilis eksplisit setelah B24 DAN izin aktivasi pembayaran terpisah; bukan persetujuan otomatis.',
     'Penolakan/penundaan adalah hasil valid; tanggal bukan komitmen rilis.')
task('B26', 'P1', 15, 15, 'B25', 'Menunggu izin', 'Deployment kondisional',
     'Deployment terotorisasi bersyarat dan smoke/reconcile nonmutasi',
     'Deployment belum diverifikasi atau diizinkan; tidak ada sweeping push dirty branch.',
     'Hanya jika B25 terbuka dan scope disetujui, jalankan deployment terbatas; smoke/reconcile nonmutasi sesuai runbook; ikuti gate aktivasi terpisah.',
     'Jika diizinkan: bukti deploy dan smoke aktual pada scope. Jika gate tertutup: tetap terblokir, bukan selesai.',
     'Engineer rilis + reviewer (usulan)', 'Izin eksplisit deployment dan scope setelah B25; tidak ada aktivasi tanpa izin aktivasi terpisah.',
     'Gate tertutup berarti terblokir dan deadline bergeser; jangan push seluruh dirty branch atau mengaktifkan pembayaran diam-diam.')
TASKS.sort(key=lambda t: t['priority'])

# ---------- Checklist: pecahan langkah & hasil penerimaan per tugas ----------
def checklist_items(t):
    """Daftar item checklist: (awalan hasil?, teks item) untuk satu tugas."""
    ident = t['id']
    items = []
    if ident == 'B01':
        items += [(False, 'Rekam error teredaksi'), (False, 'Periksa konfigurasi dan dependency pada lingkungan terisolasi yang disetujui'),
                  (False, 'Tentukan perbaikan minimal'), (True, 'Runtime privat listen stabil'), (True, 'Route merespons sesuai harapan')]
    elif ident == 'B02':
        items += [(False, 'Bandingkan set dependency akhir dengan lingkungan target'), (False, 'Bandingkan ABI dan lock akhir'),
                  (False, 'Ulangi probe relevan secara terbatas'), (False, 'Catat gap yang tersisa'),
                  (True, 'Matriks dependency/ABI/lock/probe akhir berisi hasil aktual'), (True, 'Tidak ada perubahan repo atau instalasi')]
    elif ident == 'B03':
        items += [(False, 'Jalankan pemeriksaan API terotorisasi, dibatasi waktu dan nonmutasi'), (False, 'Catat hanya status/metadata aman'),
                  (False, 'Jangan mencetak secret'), (True, 'Bukti status autentikasi dan cakupan akses atau blocker spesifik'),
                  (True, 'Tidak membuat payment dan tidak mengklaim kepemilikan client')]
    elif ident == 'B04':
        items += [(False, 'Kompilasi route webhook'), (False, 'Kirim fixture lokal aman'), (False, 'Periksa notifikasi malformed dan kondisi backend gagal'),
                  (True, 'Malformed menghasilkan 400 generik'), (True, 'Kegagalan upstream menghasilkan 503 generik'),
                  (True, 'Bukti respons teredaksi dan tidak ada settlement')]
    elif ident == 'B05':
        items += [(False, 'Tunggu upstream benar-benar masuk secara bounded dengan dummy loopback'), (False, 'Abort lalu tunggu close acknowledgement'),
                  (False, 'Bandingkan eksekusi sequential dan parallel'), (True, 'Regresi deterministik dengan bukti entry, abort dan close'),
                  (True, 'Penyebab konkurensi dijelaskan'), (True, 'Bukti gagal sebelumnya tetap dicatat')]
    elif ident == 'B06':
        items += [(False, 'Batasi POST dan exact path'), (False, 'Uji batas payload/waktu dan stripping header'),
                  (False, 'Uji exact ACK dan penolakan path lain'), (False, 'Uji kegagalan upstream'),
                  (True, 'Matriks positif/negatif lulus di loopback'), (True, 'Kegagalan upstream 503 generik'),
                  (True, 'Hanya endpoint notifikasi dapat diteruskan')]
    elif ident == 'B07':
        items += [(False, 'Gunakan tool resmi versi yang dipin setelah izin'), (False, 'Arahkan tunnel hanya ke proxy B06'),
                  (False, 'Verifikasi TLS dan route yang ditolak'), (False, 'Siapkan prosedur menghentikan tunnel'),
                  (True, 'Endpoint HTTPS sementara hanya menerima alur notifikasi terbatas'),
                  (True, 'Bukti versi, batas akses dan rencana penghentian')]
    elif ident == 'B08':
        items += [(False, 'Pengguna menyimpan URL notifikasi lama pada kanal aman'),
                  (False, 'Pengguna memasang URL tunnel terverifikasi di Dashboard Sandbox'),
                  (False, 'Konfirmasi metadata aman tanpa tangkapan layar kunci'),
                  (True, 'Pengguna mengonfirmasi URL notifikasi Sandbox dan jalur rollback URL lama'),
                  (True, 'Tidak ada secret di workbook/log')]
    elif ident == 'B09':
        items += [(False, 'Jalankan uji transport nonfinansial yang disepakati'), (False, 'Cocokkan kirim/terima dan klasifikasi respons'),
                  (True, 'Bukti transport dan klasifikasi respons aktual'),
                  (True, 'Tidak mengklaim invoice, payment, aktivasi atau lifecycle diterima')]
    elif ident == 'B10':
        items += [(False, 'Dedup catatan leaf dan parent'), (False, 'Pilih suite aman secara eksplisit'),
                  (False, 'Repro hanya pada cakupan yang relevan'),
                  (False, 'Tandai tiap temuan: marketing, tidak terkait, atau belum terverifikasi'),
                  (True, 'Daftar repro, bukti, pemilik usulan dan cakupan'),
                  (True, 'Tidak mengubah failure record menjadi jumlah bug unik')]
    elif ident == 'B11':
        items += [(False, 'Repro temuan dari B10'), (False, 'Sesuaikan kontrak mock owner UI'),
                  (False, 'Tambah assertion jalur normal dan jalur error nyata'), (False, 'Review perubahan'),
                  (True, 'Tes scoped membuktikan jalur normal'), (True, 'Error isEnrollmentTier tidak ditelan agar tes tampak hijau')]
    elif ident == 'B12':
        items += [(False, 'Periksa landing page'), (False, 'Periksa halaman program'),
                  (False, 'Periksa pricing'), (False, 'Periksa login (manual 19 Nov: pengguna menjalankannya)'),
                  (False, 'Periksa daftar akun (manual 19 Nov: pengguna menjalankannya)'),
                  (False, 'Periksa recovery akun'), (False, 'Periksa buyer checkout (Midtrans, manual 19 Nov)'),
                  (False, 'Periksa history pembelian'), (False, 'Periksa navigasi learning'),
                  (True, 'Matriks aktual pass/fail/terblokir dan bukti aman'),
                  (True, 'Tidak mengedit pelanggan asli atau membuat pembayaran nyata tanpa izin')]
    elif ident == 'B13':
        items += [(False, 'Lacak kontrak pemanggil'), (False, 'Lacak RPC dan source aktif'),
                  (False, 'Buat repro terisolasi'), (False, 'Klasifikasikan gap terkonfirmasi vs dugaan'),
                  (True, 'Peta wiring saat ini, kontrak dan repro teredaksi'),
                  (True, 'Temuan yang tidak terkonfirmasi tidak dijadikan bug pasti')]
    elif ident == 'B14':
        items += [(False, 'Ajukan scope dan izin perbaikan'), (False, 'Perbaiki source/fixture minimal untuk gap terkonfirmasi'),
                  (False, 'Uji kontrak hasil perbaikan'), (False, 'Review perubahan'), (False, 'Pisahkan kebutuhan DDL'),
                  (True, 'Bukti fixture scoped dan review untuk gap nyata'),
                  (True, 'Jika gap tidak terbukti, catat tidak perlu perubahan'), (True, 'DDL/produksi tetap gate terpisah')]
    elif ident == 'B15':
        items += [(False, 'Siapkan fixture lokal yang diizinkan'), (False, 'Uji null buyer role'),
                  (False, 'Uji enrollment independen'), (False, 'Uji transfer manual'), (False, 'Uji akses learning'),
                  (True, 'Matriks positif/negatif membuktikan role dan current learning authority sesuai kontrak'),
                  (True, 'Upgrade credit tidak dipakai sebagai otoritas akses'), (True, 'Tidak memakai data siswa asli')]
    elif ident == 'B16':
        items += [(False, 'Audit kontrak chat dan kebijakan akses'), (False, 'Identifikasi status draft'),
                  (False, 'Buat repro scoped tanpa patch produksi luas'),
                  (True, 'Peta temuan terkonfirmasi/tidak terkonfirmasi dan batas pengaruh'),
                  (True, 'Rancangan koreksi bila diperlukan')]
    elif ident == 'B17':
        items += [(False, 'Ajukan scope dan izin setelah B16'), (False, 'Perbaiki minimal sesuai temuan terkonfirmasi'),
                  (False, 'Buktikan pembatasan akses dengan fixture positif/negatif'), (False, 'Review perubahan'),
                  (True, 'Bukti fixture scoped dan review'), (True, 'Tidak ada migrasi/reset DB yang belum diizinkan')]
    elif ident == 'B18':
        items += [(False, 'Minta izin baru dan scope test yang spesifik'), (False, 'Siapkan data uji dan skenario lifecycle Sandbox'),
                  (False, 'Jalankan hanya tindakan yang disetujui'), (False, 'Jalur sukses Sandbox: aktivasi ≤15 menit, checkout, Snap, bayar simulator, settlement, bundle Expert fulfilled, shutdown, inquiry (19 Nov)'),
                  (False, 'Uji lifecycle expire'), (False, 'Uji lifecycle cancel'), (False, 'Uji lifecycle deny'), (False, 'Uji lifecycle refund'),
                  (True, 'Bukti aktual sesuai scope atau tetap terblokir dengan deadline bergeser'),
                  (True, 'Tidak ada klaim lifecycle/aktivasi diterima di luar scope')]
    elif ident == 'B19':
        items += [(False, 'Uji callback dan inquiry pada local/mock terotorisasi'), (False, 'Uji persistensi dan durabilitas'),
                  (False, 'Uji duplikasi dan retry'), (False, 'Uji race dan kegagalan commit'),
                  (True, 'Bukti assertion signature bukan paid'), (True, 'ACK sesudah durable commit'),
                  (True, 'Hasil retry/race aktual beserta batasan')]
    elif ident == 'B20':
        items += [(False, 'Buat repro direktori kosong/bertingkat pada fixture tooling'), (False, 'Perbaiki scoped'),
                  (False, 'Review perubahan'), (True, 'Tes topology direktori kosong dan review scoped'),
                  (True, 'Mirror lama tidak di-rebaseline')]
    elif ident == 'B21':
        items += [(False, 'Tambah failure tests'), (False, 'Buktikan urutan parent fsync direktori antara'),
                  (False, 'Review perubahan tooling'), (True, 'Bukti scoped dan failure tests menjelaskan jaminan aktual'),
                  (True, 'Tidak mengklaim crash durability melampaui pengujian')]
    elif ident == 'B22':
        items += [(False, 'Jalankan suite aman yang eksplisit'), (False, 'Bandingkan dengan debt awal'),
                  (False, 'Perbaiki/review Critical/Important marketing yang terkonfirmasi'), (False, 'Simpan hasil lengkap'),
                  (True, 'Daftar command, hasil aktual, temuan tersisa dan review'),
                  (True, 'Tidak menyembunyikan kegagalan atau mengklaim semua suite hijau')]
    elif ident == 'B23':
        items += [(False, 'Sepakati alur inti dan batas uji'), (False, 'Dampingi pengguna pada data uji yang diizinkan'),
                  (False, 'Daftar akun dan login di browser oleh pengguna (19 Nov)'),
                  (False, 'Halaman program di browser oleh pengguna (19 Nov)'),
                  (False, 'Checkout Midtrans di browser oleh pengguna (19 Nov)'),
                  (True, 'Catatan UAT aktual dengan keputusan pengguna dan blocker terbuka'),
                  (True, 'Bukan asumsi penerimaan pengguna')]
    elif ident == 'B24':
        items += [(False, 'Rangkum hasil UAT dan risiko tersisa'), (False, 'Siapkan runbook rilis terbatas'),
                  (False, 'Siapkan rencana backup dan rollback'), (False, 'Tentukan smoke/reconcile nonmutasi'),
                  (True, 'Dokumen review rilis dan rencana rollback yang dapat direview'),
                  (True, 'Tidak mengekspor data atau commit/push/deploy')]
    elif ident == 'B25':
        items += [(False, 'Ajukan scope rilis, bukti dan risiko'), (False, 'Rekam keputusan rilis eksplisit'),
                  (False, 'Ajukan keputusan aktivasi pembayaran secara terpisah bila diminta'),
                  (True, 'Keputusan eksplisit terpisah dan batasnya tercatat'),
                  (True, 'Tanpa persetujuan, gate tetap tertutup')]
    elif ident == 'B26':
        items += [(False, 'Pastikan B25 terbuka dan scope deployment disetujui'), (False, 'Jalankan deployment terbatas'),
                  (False, 'Jalankan smoke/reconcile nonmutasi sesuai runbook'), (False, 'Ikuti gate aktivasi terpisah'),
                  (True, 'Bukti deploy dan smoke aktual pada scope, atau tetap terblokir bila gate tertutup')]
    else:
        raise AssertionError(ident)
    return items

def checklist_rows():
    rows = []
    for t in TASKS:
        for index, (is_gate, text) in enumerate(checklist_items(t), 1):
            label = f'Hasil: {text}' if is_gate else text
            done = 'Ya' if t['id'] in SELESAI_PENUH or any(
                needle in text.lower() for needle in SELESAI_19NOV.get(t['id'], [])) else 'Belum'
            note = BUKTI.get(t['id'], '') if done == 'Ya' else ''
            date_selesai = '' if done == 'Belum' else '2026-11-19'
            rows.append([t['id'], index, label, done, date_selesai, note])
    return rows

def workdays():
    result, current = [], date(2026, 11, 17)
    while len(result) < 15:
        if current.weekday() < 5:
            result.append(current)
        current += timedelta(days=1)
    return result

def serial(day):
    return (day - date(1899, 12, 30)).days

def col(index):
    result = ''
    while index:
        index, remainder = divmod(index - 1, 26)
        result = chr(65 + remainder) + result
    return result

def xml_bytes(element):
    return ET.tostring(element, encoding='utf-8', xml_declaration=True)

def formula(text, cached):
    return ('formula', text, cached)

FILLS = [
    ('none', None), ('gray125', None), ('solid', '17365D'), ('solid', 'FCE4D6'), ('solid', 'FFF2CC'),
    ('solid', 'E2F0D9'), ('solid', 'EDEDED'), ('solid', 'DDEBF7'), ('solid', 'FFC7CE'), ('solid', 'C6EFCE'),
]
F_HEADER, F_P0, F_P1, F_P2, F_GREY, F_BLUE, F_RED, F_GREEN = 2, 3, 4, 5, 6, 7, 8, 9
ST_PLAIN, ST_HEADER, ST_P0, ST_P1, ST_P2, ST_DATE, ST_DATE_HEAD, ST_PCT, ST_GREY, ST_BLUE, ST_RED, ST_GREEN, ST_CENTER = range(13)

def worksheet(rows, widths, date_columns=(), timeline=False, backlog=False, checklist=False,
              validations=None, cond_formats=None, freeze_cols=1, heights=(88, 192, 55, 30),
              pct_labels=()):
    """Bangun satu sheet. heights = (default, backlog, timeline, checklist) untuk baris data."""
    root = ET.Element('worksheet', xmlns=S)
    ET.SubElement(root, 'dimension', ref=f'A1:{col(len(widths))}{len(rows)}')
    views = ET.SubElement(root, 'sheetViews')
    view = ET.SubElement(views, 'sheetView', workbookViewId='0', zoomScale='70' if backlog else '85')
    ET.SubElement(view, 'pane', xSplit=str(freeze_cols), ySplit='1', topLeftCell=f'{col(freeze_cols + 1)}2',
                  activePane='bottomRight', state='frozen')
    ET.SubElement(view, 'selection', pane='bottomRight', activeCell=f'{col(freeze_cols + 1)}2', sqref=f'{col(freeze_cols + 1)}2')
    ET.SubElement(root, 'sheetFormatPr', defaultRowHeight='30')
    columns = ET.SubElement(root, 'cols')
    for i, width in enumerate(widths, 1):
        ET.SubElement(columns, 'col', min=str(i), max=str(i), width=str(width), customWidth='1')
    data = ET.SubElement(root, 'sheetData')
    row_height = heights[1] if backlog else heights[2] if timeline else heights[3]
    label_rows = {str(v[0]): i for i, v in enumerate(rows, 1) if v}
    for ri, values in enumerate(rows, 1):
        height = 48 if ri == 1 else row_height
        row = ET.SubElement(data, 'row', r=str(ri), ht=str(height), customHeight='1')
        for ci, value in enumerate(values, 1):
            style = ST_HEADER if ri == 1 else 0
            if backlog and ri > 1 and ci in (1, 2, 3):
                style = {0: 0, 'P0': ST_P0, 'P1': ST_P1, 'P2': ST_P2}[values[2]]
            if checklist and ri > 1:
                style = ST_CENTER if ci in (2, 4, 5) else 0
            if timeline and ri > 1 and ci >= 3 and value != '—':
                style = {'P0': ST_P0, 'P1': ST_P1, 'P2': ST_P2}[TASKS[ri - 2]['priority']]
            if backlog and ri > 1 and ci == 18:
                style = ST_PCT
            if pct_labels and ci == 2 and ri > 1 and str(values[0]) in pct_labels:
                style = ST_PCT
            if ci in date_columns and isinstance(value, int):
                style = ST_DATE_HEAD if ri == 1 else ST_DATE
            cell = ET.SubElement(row, 'c', r=f'{col(ci)}{ri}', s=str(style))
            if isinstance(value, tuple) and value[0] == 'formula':
                cached = value[2]
                if isinstance(cached, bool):
                    cell.set('t', 'b')
                    ET.SubElement(cell, 'f').text = value[1]
                    ET.SubElement(cell, 'v').text = '1' if cached else '0'
                elif isinstance(cached, (int, float)) and not isinstance(cached, bool):
                    ET.SubElement(cell, 'f').text = value[1]
                    ET.SubElement(cell, 'v').text = repr(float(cached)) if cached != int(cached) else str(cached)
                else:
                    # ECMA-376: hasil cache string pada sel formula WAJIB t="str", bukan angka.
                    cell.set('t', 'str')
                    ET.SubElement(cell, 'f').text = value[1]
                    ET.SubElement(cell, 'v').text = str(cached)
            elif isinstance(value, (int, float)):
                ET.SubElement(cell, 'v').text = str(value)
            else:
                cell.set('t', 'inlineStr')
                ET.SubElement(ET.SubElement(cell, 'is'), 't').text = str(value)
    ET.SubElement(root, 'autoFilter', ref=f'A1:{col(len(widths))}{len(rows)}')
    # Urutan anak worksheet WAJIB sesuai ECMA-376: conditionalFormatting sebelum dataValidations,
    # keduanya sebelum pageMargins. Excel menolak (repair) bila urutan ini dilanggar.
    priority = 0
    if cond_formats:
        for sqref, rules in cond_formats:
            node = ET.SubElement(root, 'conditionalFormatting', sqref=sqref)
            for text, dxf in rules:
                priority += 1
                rule = ET.SubElement(node, 'cfRule', type='expression', dxfId=str(dxf), priority=str(priority))
                ET.SubElement(rule, 'formula').text = text
    for spec in validations or []:
        dvs = ET.SubElement(root, 'dataValidations', count='1')
        dv = ET.SubElement(dvs, 'dataValidation', type='list', allowBlank='0', showErrorMessage='1',
                           showInputMessage='1', errorStyle='stop', errorTitle=spec['error_title'],
                           error=spec['error'], promptTitle=spec['prompt_title'], prompt=spec['prompt'],
                           sqref=spec['sqref'])
        ET.SubElement(dv, 'formula1').text = spec['items']
    ET.SubElement(root, 'pageMargins', left='0.25', right='0.25', top='0.5', bottom='0.5', header='0.2', footer='0.2')
    return xml_bytes(root)

def styles():
    root = ET.Element('styleSheet', xmlns=S)
    nf = ET.SubElement(root, 'numFmts', count='2')
    ET.SubElement(nf, 'numFmt', numFmtId='164', formatCode='dd mmm yyyy')
    ET.SubElement(nf, 'numFmt', numFmtId='165', formatCode='0%')
    fonts = ET.SubElement(root, 'fonts', count='2')
    for color, bold in [('243746', False), ('FFFFFF', True)]:
        font = ET.SubElement(fonts, 'font')
        ET.SubElement(font, 'sz', val='11')
        ET.SubElement(font, 'name', val='Calibri')
        ET.SubElement(font, 'color', rgb='FF' + color)
        if bold:
            ET.SubElement(font, 'b')
    fills = ET.SubElement(root, 'fills', count=str(len(FILLS)))
    for pattern, color in FILLS:
        fill = ET.SubElement(fills, 'fill')
        p = ET.SubElement(fill, 'patternFill', patternType=pattern)
        if color:
            ET.SubElement(p, 'fgColor', rgb='FF' + color)
            ET.SubElement(p, 'bgColor', indexed='64')
    borders = ET.SubElement(root, 'borders', count='1')
    border = ET.SubElement(borders, 'border')
    for side in ['left', 'right', 'top', 'bottom', 'diagonal']:
        e = ET.SubElement(border, side)
        if side != 'diagonal':
            e.set('style', 'hair')
            ET.SubElement(e, 'color', rgb='FFD9E1F2')
    base = ET.SubElement(root, 'cellStyleXfs', count='1')
    ET.SubElement(base, 'xf', numFmtId='0', fontId='0', fillId='0', borderId='0')
    plain = [(0, 0, 0), (1, F_GREY, 0), (0, F_P0, 0), (0, F_P1, 0), (0, F_P2, 0), (0, 0, 164), (1, F_GREY, 164),
             (0, 0, 165), (0, F_GREY, 0), (0, F_BLUE, 0), (0, F_RED, 0), (0, F_GREEN, 0), (0, 0, 0)]
    xfs = ET.SubElement(root, 'cellXfs', count=str(len(plain)))
    for order, (font_id, fill_id, fmt) in enumerate(plain):
        xf = ET.SubElement(xfs, 'xf', numFmtId=str(fmt), fontId=str(font_id), fillId=str(fill_id),
                           borderId='0', xfId='0', applyAlignment='1', applyNumberFormat='1', applyFill='1', applyFont='1')
        alignment = ET.SubElement(xf, 'alignment', vertical='top', wrapText='1')
        if order == ST_CENTER:
            alignment.set('horizontal', 'center')
    cs = ET.SubElement(root, 'cellStyles', count='1')
    ET.SubElement(cs, 'cellStyle', name='Normal', xfId='0', builtinId='0')
    # dxf untuk conditional formatting: 0 Selesai, 1 Dikerjakan, 2 Terblokir/Menunggu, 3 Perlu verifikasi, 4 netral.
    dxf_specs = [('C6EFCE', '006100'), ('FFEB9C', '9C6500'), ('FFCC99', '833C0B'), ('DDEBF7', '1F4E78'), ('EDEDED', '3C3C3C')]
    dxfs = ET.SubElement(root, 'dxfs', count=str(len(dxf_specs)))
    for bg, fg in dxf_specs:
        dxf = ET.SubElement(dxfs, 'dxf')
        font = ET.SubElement(dxf, 'font')
        ET.SubElement(font, 'color', rgb='FF' + fg)
        ET.SubElement(font, 'b')
        fill = ET.SubElement(dxf, 'fill')
        p = ET.SubElement(fill, 'patternFill')
        ET.SubElement(p, 'fgColor', rgb='FF' + bg)
        ET.SubElement(p, 'bgColor', rgb='FF' + bg)
    ET.SubElement(root, 'tableStyles', count='0', defaultTableStyle='TableStyleMedium2', defaultPivotStyle='PivotStyleLight16')
    return xml_bytes(root)

ITEM_STATUS_ROW = {}   # ident -> (jumlah item, jumlah selesai) untuk cached value

def item_counts():
    rows = checklist_rows()
    total, done = Counter(), Counter()
    for r in rows:
        total[r[0]] += 1
        done[r[0]] += r[3] == 'Ya'
    return rows, total, done

def automatic_status(ident, done, total, manual):
    progress = done / total if total else 0
    if progress >= 1:
        return 'Selesai'
    if progress > 0:
        return 'Dikerjakan'
    return manual

def build():
    days = workdays()
    item_rows, total, done = item_counts()
    backlog_first, checklist_first = 2, 2
    checklist_last = checklist_first + len(item_rows) - 1
    # Jangkauan formula lebih lebar dari data: item tambahan pengguna (s.d. baris 2000) ikut terhitung.
    rng_last = CHECKLIST_MAX_ROW
    last_id = 27
    priority = Counter(t['priority'] for t in TASKS)
    manual = {t['id']: STATUS_MANUAL[t['id']] for t in TASKS}
    auto = {t['id']: automatic_status(t['id'], done[t['id']], total[t['id']], manual[t['id']]) for t in TASKS}
    counts = Counter(auto.values())
    total_items = sum(total.values())
    done_items = sum(done.values())
    tasks_done = sum(1 for v in auto.values() if v == 'Selesai')
    prio_total, prio_done = Counter(), Counter()
    for t in TASKS:
        prio_total[t['priority']] += total[t['id']]
        prio_done[t['priority']] += done[t['id']]

    def prog_formula(ident):
        return (f'IF(COUNTIF(Checklist!$A${checklist_first}:$A${rng_last},"{ident}")=0,0,'
                f'COUNTIFS(Checklist!$A${checklist_first}:$A${rng_last},"{ident}",'
                f'Checklist!$D${checklist_first}:$D${rng_last},"Ya")'
                f'/COUNTIF(Checklist!$A${checklist_first}:$A${rng_last},"{ident}"))')

    def item_formula(ident):
        return (f'COUNTIF(Checklist!$A${checklist_first}:$A${rng_last},"{ident}")')

    def status_formula(progress_ref, manual_cell):
        return f'IF({progress_ref}>=1,"Selesai",IF({progress_ref}>0,"Dikerjakan",{manual_cell}))'

    summary = [
        ['Ringkasan progres backlog marketing — 19 November 2026 WIB', 'Jumlah / nilai', 'Penjelasan dan batasan'],
        ['Total pekerjaan backlog ini', formula(f'COUNTA(Backlog!A{backlog_first}:A{last_id})', len(TASKS)), 'Bukan jumlah bug atau progres seluruh website.'],
        ['P0 — prioritas utama', formula(f'COUNTIF(Backlog!C{backlog_first}:C{last_id},"P0")', priority['P0']), 'Runtime dan jalur notifikasi Midtrans didahulukan.'],
        ['P1 — mutu, alur utama, gate rilis', formula(f'COUNTIF(Backlog!C{backlog_first}:C{last_id},"P1")', priority['P1']), 'Ikuti dependensi dan izin, bukan hanya nomor urut.'],
        ['P2 — tooling mirror', formula(f'COUNTIF(Backlog!C{backlog_first}:C{last_id},"P2")', priority['P2']), 'B21 tetap prasyarat B22 meskipun baris P2 ditampilkan terakhir.'],
        ['Awal usulan', serial(days[0]), '15 hari Senin–Jumat, inklusif; basis WIB.'],
        ['Akhir usulan, bukan janji', serial(days[-1]), '7 Desember 2026; tanpa kalender libur nasional atau jaminan kapasitas.'],
    ]
    for status in STATUSES:
        summary.append([status, formula(f'COUNTIF(Backlog!S{backlog_first}:S{last_id},"{status}")', counts[status]),
                        'Hitungan Status otomatis pada backlog ini; bukan persentase website.'])
    summary.extend([
        ['Total item checklist', formula(f'COUNTA(Checklist!C{checklist_first}:C{rng_last})', total_items),
         'Satu baris Checklist = satu item yang bisa dicentang Ya/Belum.'],
        ['Item selesai', formula(f'COUNTIF(Checklist!D{checklist_first}:D{rng_last},"Ya")', done_items),
         'Dihitung dari kolom Selesai? di sheet Checklist.'],
        ['Progres keseluruhan (item)', formula(f'IF(COUNTA(Checklist!C{checklist_first}:C{rng_last})=0,0,'
                                              f'COUNTIF(Checklist!D{checklist_first}:D{rng_last},"Ya")'
                                              f'/COUNTA(Checklist!C{checklist_first}:C{rng_last}))', round(done_items / total_items, 4)),
         'Item selesai / total item; bukan persentase website.'],
        ['Tugas selesai (Status otomatis = Selesai)', formula(f'COUNTIF(Backlog!S{backlog_first}:S{last_id},"Selesai")', tasks_done),
         'Tugas dengan seluruh itemnya Ya.'],
        ['Persentase tugas selesai', formula(f'IF(COUNTA(Backlog!A{backlog_first}:A{last_id})=0,0,'
                                             f'COUNTIF(Backlog!S{backlog_first}:S{last_id},"Selesai")'
                                             f'/COUNTA(Backlog!A{backlog_first}:A{last_id}))',
                                             round(tasks_done / len(TASKS), 4)),
         f'{tasks_done} dari 26 tugas backlog.'],
    ])
    for prio in ['P0', 'P1', 'P2']:
        summary.append([f'Progres {prio} (item)',
                        formula(f'IF(SUM(COUNTIF(Backlog!$C${backlog_first}:$C${last_id},"{prio}"))=0,0,'
                                f'SUMPRODUCT((Backlog!$C${backlog_first}:$C${last_id}="{prio}")'
                                f'*Backlog!$R${backlog_first}:$R${last_id})'
                                f'/SUM(COUNTIF(Backlog!$C${backlog_first}:$C${last_id},"{prio}")))',
                                round(prio_done[prio] / prio_total[prio], 4) if prio_total[prio] else 0),
                        f'Rata-rata Progres % (berbobot item) untuk tugas {prio}; hitung dari Backlog kolom R.'])
    summary.extend([
        ['Cara membaca', 'Isi kolom Selesai? di sheet Checklist; status dan persentase terupdate otomatis. Tambah item baru di baris kosong bawah (sampai baris 2000) dengan ID tugas yang sama.',
         'Progres %, Status otomatis dan seluruh hitungan Ringkasan memakai formula; centang Ya/Belum lalu Excel menghitung ulang.'],
        ['Gate utama', 'Runtime → proxy → tunnel → pengguna → transport',
         'Pembayaran lifecycle, perubahan DB, aktivasi dan deployment punya izin terpisah. Daftar ini bukan izin implementasi.'],
        ['Penyuntingan', 'Dropdown Selesai? di Checklist kolom D; Status manual di Backlog kolom F',
         'Status manual hanya dipakai saat belum ada item selesai (mis. Terblokir/Menunggu izin). Tanggal/timeline snapshot; sinkronkan bila jadwal diubah.'],
        ['Kapasitas', 'Satu penulis kode substantif pada satu waktu',
         'Overlap audit/QA mengasumsikan reviewer independen. Jika kapasitas/gate tidak tersedia, geser tanggal, jangan klaim selesai.'],
    ])
    headers = ['ID', 'Urutan', 'Prioritas', 'Kategori', 'Pekerjaan', 'Status manual', 'Konteks / bukti', 'Langkah',
               'Hasil penerimaan', 'Dependensi', 'PIC usulan', 'Hari mulai', 'Hari target', 'Tanggal mulai',
               'Deadline usulan', 'Izin / prasyarat', 'Risiko', 'Progres %', 'Status otomatis', 'Jumlah item']
    backlog = [headers]
    timeline = [['ID', 'Pekerjaan / prioritas'] + [serial(d) for d in days]]
    progress_values = {t['id']: (done[t['id']] / total[t['id']] if total[t['id']] else 0) for t in TASKS}
    for order, t in enumerate(TASKS, 1):
        row = order + 1
        backlog.append([t['id'], order, t['priority'], t['category'], t['title'], manual[t['id']], t['context'],
                        t['steps'], t['acceptance'], t['deps'], t['owner'], t['start'], t['end'],
                        serial(days[t['start'] - 1]), serial(days[t['end'] - 1]), t['permission'], t['risk'],
                        formula(prog_formula(t['id']), round(progress_values[t['id']], 4)),
                        formula(status_formula(f'R{row}', f'F{row}'), auto[t['id']]),
                        formula(item_formula(t['id']), total[t['id']])])
        timeline.append([t['id'], f"{t['priority']} — {t['title']}"] +
                        [f"H{n}\n{('Mulai / target' if t['start'] == t['end'] else 'Mulai' if n == t['start'] else 'Target' if n == t['end'] else 'Rencana')}"
                         if t['start'] <= n <= t['end'] else '—' for n in range(1, 16)])
    checklist = [['ID tugas', 'No', 'Item yang harus selesai', 'Selesai?', 'Tanggal selesai', 'Catatan / bukti']]
    for r in item_rows:
        checklist.append([r[0], r[1], r[2], r[3], r[4], r[5]])
    notes = [
        ['Topik', 'Catatan / baseline', 'Implikasi'],
        ['Pembaruan 19 Nov 2026', 'B01–B09 (seluruh P0) selesai dan terverifikasi 17–19 Nov: runtime privat listen stabil, webhook menolak data rusak 400, proxy loopback 5/5, tunnel HTTPS 6/6 termasuk TLS 1.2, notifikasi Midtrans asli 200 OK durable dan settlement tercatat.', 'Checklist menandai seluruh item B01–B09 Ya. Status dan persentase dihitung ulang otomatis dari kolom Selesai?.'],
        ['Pembaruan 19 Nov 2026 — parsial', 'B18 jalur sukses lifecycle Sandbox selesai (aktivasi ≤15 menit sampai inquiry); B12 pengguna sudah menjalankan manual daftar akun, login, halaman program dan checkout Midtrans; B23 baru alur pembayaran/checkout.', 'Sisa item B12/B18/B23 tetap Belum; status manual B23 tetap Menunggu pengguna. Expire/cancel/deny/refund belum diuji.'],
        ['Cara memakai checklist', 'Sheet Checklist berisi 2–6 item per tugas; isi kolom Selesai? dengan Ya/Belum (dropdown) dan catat bukti/tanggal bila perlu. Tambah item baru di baris kosong bawah (sampai baris 2000) dengan ID tugas yang sama.', 'Backlog!Progres % = item Ya / total item; Status otomatis = Selesai (100%), Dikerjakan (>0%) atau Status manual (0%). Jumlah item di Backlog juga formula COUNTIF, jadi item tambahan ikut terhitung.'],
        ['Tujuan dan otorisasi', 'Excel pekerjaan tersisa, urutan dan deadline usulan; bukan izin implementasi, financial mutation, migrasi, aktivasi atau deployment.', 'Status awal bukan bukti pelaksanaan. Pengguna boleh menolak atau menunda setiap gate.'],
        ['SUDAH SELESAI — setup', 'SQL sudah dipasang; enam field sudah disalin; akun Sandbox SNAP asli yang tidak aktif sudah bound.', 'Baseline selesai, bukan TODO baru. Tidak menyimpan nilai field, secret, merchant, UUID atau data akun.'],
        ['Baseline review sumber', 'Accepted source: 19 path; 0 Critical, 0 Important, 4 Minor.', 'M1 owner UI mock; M2 topology direktori kosong; M3 fsync parent direktori antara; M4 sinkronisasi proxy abort. Bukan seluruh website tanpa risiko.'],
        ['Baseline tes', 'Sequential 312/312 lulus vs parallel sebelumnya 311/312; satu kegagalan proxy Timer tidak berubah.', 'Retry tidak menutup kegagalan; pertahankan bukti awal dan diagnosis M4.'],
        ['Histori kegagalan', '104 catatan kegagalan pada 5 file = 86 leaf + 18 parent; bukan 104 bug unik.', 'Triage sebelum perbaikan; klasifikasikan marketing vs utang tidak terkait. Jangan menjalankan glob native/DB secara buta.'],
        ['Estimasi website', 'Sekitar 80% hanyalah estimasi diskusi kasar, bukan progres terukur.', 'Ringkasan hanya menghitung 26 pekerjaan/item/status backlog ini, tanpa persentase seluruh website.'],
        ['Runtime saat baseline', 'next.config.ts gagal; investigasi dependency aktif. Pemeriksaan koordinator tanpa kredensial: plugin next-intl menyebut prebuild @parcel/watcher-linux-x64-glibc yang hilang.', 'Tidak mengklaim paket tersebut satu-satunya akar masalah. Status runtime 19 Nov: listen stabil dan route menolak data rusak dengan 400.'],
        ['Yang belum diverifikasi', 'Browser sistematis, UAT pengguna penuh, lifecycle expire/cancel/deny/refund, dan deployment belum diterima.', 'Transport delivered 400/404 bukan genuine valid durable 200. Signature valid bukan paid; ACK sesudah commit durable.'],
        ['Horizon usulan', '17 November 2026 WIB sampai 7 Desember 2026 = 15 hari kerja Senin–Jumat inklusif.', 'Tidak mengecualikan libur nasional; bukan jaminan kapasitas/deadline. Jika blocker/izin belum selesai, geser horizon.'],
        ['Kapasitas dan overlap', 'Hanya satu penulis kode substantif sekaligus; reviewer/QA independen diasumsikan untuk tanggal yang beririsan.', 'Tanggal bukan alokasi orang yang sudah disetujui; PIC berupa peran usulan, bukan penugasan nama.'],
        ['Dependensi intrahari', 'Mulai pada hari target prasyarat berarti handoff intrahari setelah penerimaan, bukan boleh mendahului gate.', 'B22 bergantung B21 walau P2 di bagian akhir. Jika handoff tidak mungkin atau tugas kondisional belum diputuskan, geser jadwal dan rekam keputusan.'],
        ['Gate izin', 'Perubahan DB/DDL/produksi, payment lifecycle Sandbox, aktivasi, dan rilis/deployment memerlukan izin eksplisit sesuai scope.', 'B18 perlu izin baru; rilis B25 dan aktivasi pembayaran adalah keputusan terpisah. B26 tetap terblokir bila gate tertutup. Tidak ada real-money/customer writes yang diizinkan sekarang.'],
        ['Keamanan dan data', 'Gunakan fixture lokal/mock atau akun uji terotorisasi; tidak meminta screenshot kunci, tidak mencetak secret, tidak memakai data siswa/pelanggan asli.', 'Tidak membuka seluruh Next melalui tunnel; hanya proxy notifikasi ketat. Simpan URL Dashboard lama secara aman oleh pengguna.'],
        ['Sumber aman — review', 'C/final-source-independent-review1.md', 'Rujukan path publik dari ringkasan koordinator; bukan salinan isi file privat.'],
        ['Sumber aman — audit', 'docs/audit/2026-11-16-midtrans-sandbox-schema-installation.md', 'Setup SQL/six-field/account inactive-bound adalah baseline selesai.'],
        ['Sumber aman — konteks', '.superpowers/sdd/2026-11-17-marketing-backlog-excel/task-1-brief.md, update-2026-11-19-brief.md dan status aman koordinator.', 'Artefak dibuat dari brief/desain serta update runtime terkonfirmasi; bukan inspeksi kredensial atau operasi backend.'],
        ['Cara edit dan validasi', 'Checklist: dropdown Selesai? Ya/Belum + warna hijau/merah. Backlog: Status manual dropdown, Progres % dan Status otomatis berbasis formula, warna baris/status mengikuti Status otomatis.', 'Ringkasan, Progres % dan Status otomatis menghitung ulang saat dibuka (fullCalcOnLoad). Timeline dan tanggal snapshot: edit konsisten atau regenerasi.'],
        ['Batas verifikasi artefak', 'Verifikasi otomatis memeriksa ZIP, XML/OOXML, sheet, dropdown, format kondisional, formula dan cached value terhadap rekomputasi Python; tidak membuka GUI Excel.', 'Tidak mengklaim kalkulasi ulang Excel asli, uji aplikasi/browser, runtime pulih, implementasi backlog, deployment, atau lifecycle pembayaran.'],
    ]
    status_rules = []
    for word, dxf in [('Selesai', 0), ('Dikerjakan', 1), ('Terblokir', 2), ('Menunggu', 2), ('Perlu verifikasi', 3)]:
        status_rules.append((f'$S2="{word}"', dxf))
    if_counts = [(f'$D2="Ya"', 0), (f'$D2="Belum"', 4)]
    backlog_status_rules = ([(f'ISNUMBER(SEARCH("Selesai",$S2))', 0), ('$S2="Dikerjakan"', 1),
                             ('$S2="Terblokir"', 2), ('ISNUMBER(SEARCH("Menunggu",$S2))', 2),
                             ('$S2="Perlu verifikasi"', 3), ('$S2="Belum dimulai"', 4)],)
    sheets = [
        worksheet(summary, [54, 28, 105], date_columns=(2,), pct_labels={
            'Progres keseluruhan (item)', 'Persentase tugas selesai',
            'Progres P0 (item)', 'Progres P1 (item)', 'Progres P2 (item)'}),
        worksheet(backlog, [10, 9, 11, 27, 56, 25, 78, 82, 78, 24, 36, 12, 12, 21, 21, 76, 76, 12, 22, 11],
                  date_columns=(14, 15), backlog=True,
                  validations=[dict(items='"' + ','.join(STATUSES) + '"', sqref=f'F2:F{last_id}',
                                    error_title='Status tidak valid', error='Pilih status dari daftar.',
                                    prompt_title='Status manual', prompt='Dipakai hanya bila belum ada item selesai di Checklist.')],
                  cond_formats=[(f'S2:S{last_id}', backlog_status_rules[0])]),
        worksheet(checklist, [11, 6, 82, 12, 18, 78], checklist=True, heights=(30, 30, 30, 30),
                  validations=[dict(items='"Ya,Belum"', sqref=f'D2:D{rng_last}',
                                    error_title='Pilihan tidak valid', error='Pilih Ya atau Belum.',
                                    prompt_title='Selesai?', prompt='Pilih Ya bila item ini benar-benar selesai.')],
                  cond_formats=[(f'D2:D{rng_last}', if_counts)]),
        worksheet(timeline, [10, 64] + [17] * 15, date_columns=tuple(range(3, 18)), timeline=True),
        worksheet(notes, [36, 112, 112]),
    ]
    book = ET.Element('workbook', xmlns=S, attrib={'xmlns:r': R})
    views = ET.SubElement(book, 'bookViews')
    ET.SubElement(views, 'workbookView', activeTab='0')
    sheet_list = ET.SubElement(book, 'sheets')
    names = ['Ringkasan', 'Backlog', 'Checklist', 'Timeline15hari', 'Catatan']
    for i, name in enumerate(names, 1):
        ET.SubElement(sheet_list, 'sheet', name=name, sheetId=str(i), attrib={'r:id': f'rId{i}'})
    ET.SubElement(book, 'calcPr', calcId='191029', fullCalcOnLoad='1')
    relations = ET.Element('Relationships', xmlns=P)
    for i in range(1, len(names) + 1):
        ET.SubElement(relations, 'Relationship', Id=f'rId{i}', Type=R + '/worksheet', Target=f'worksheets/sheet{i}.xml')
    ET.SubElement(relations, 'Relationship', Id=f'rId{len(names) + 1}', Type=R + '/styles', Target='styles.xml')
    package_relations = ET.Element('Relationships', xmlns=P)
    ET.SubElement(package_relations, 'Relationship', Id='rId1', Type=R + '/officeDocument', Target='xl/workbook.xml')
    content = ET.Element('Types', xmlns='http://schemas.openxmlformats.org/package/2006/content-types')
    for extension, ctype in [('rels', 'application/vnd.openxmlformats-package.relationships+xml'), ('xml', 'application/xml')]:
        ET.SubElement(content, 'Default', Extension=extension, ContentType=ctype)
    for path, kind in [('workbook', 'sheet.main'), ('styles', 'styles')]:
        ET.SubElement(content, 'Override', PartName=f'/xl/{path}.xml', ContentType=f'application/vnd.openxmlformats-officedocument.spreadsheetml.{kind}+xml')
    for i in range(1, len(names) + 1):
        ET.SubElement(content, 'Override', PartName=f'/xl/worksheets/sheet{i}.xml', ContentType='application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml')
    parts = {'[Content_Types].xml': xml_bytes(content), '_rels/.rels': xml_bytes(package_relations),
             'xl/workbook.xml': xml_bytes(book), 'xl/_rels/workbook.xml.rels': xml_bytes(relations), 'xl/styles.xml': styles()}
    parts.update({f'xl/worksheets/sheet{i}.xml': data for i, data in enumerate(sheets, 1)})
    output = BytesIO()
    with ZipFile(output, 'w', compression=ZIP_DEFLATED) as archive:
        for name, data in parts.items():
            info = ZipInfo(name, date_time=(2026, 11, 19, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            archive.writestr(info, data)
    return output.getvalue()

if __name__ == '__main__':
    args = sys.argv[1:]
    if args == ['--check-reproducible']:
        first, second = build(), build()
        assert first == second
        rows, total, done = item_counts()
        print(f'PASS generator deterministik: {len(first)} byte; SHA256 {hashlib.sha256(first).hexdigest()}; '
              f'{len(rows)} item; {sum(done.values())}/{sum(total.values())} selesai')
    elif args in ([], ['--force']):
        data = build()
        # Mode eksklusif melindungi artefak yang sudah ada; overwrite harus disengaja.
        with OUTPUT.open('wb' if args == ['--force'] else 'xb') as target:
            target.write(data)
        rows, total, done = item_counts()
        print(f'DIBUAT: {OUTPUT} ({len(data)} byte; 26 pekerjaan; {len(rows)} item; '
              f'{sum(done.values())}/{sum(total.values())} item selesai; 5 sheet)')
    else:
        raise SystemExit('Pemakaian: buat_backlog_marketing.py [--force | --check-reproducible]')
