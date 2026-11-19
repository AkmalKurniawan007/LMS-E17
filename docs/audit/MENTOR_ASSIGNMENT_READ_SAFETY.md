# Laporan Audit Keamanan: Fail-Closed Initial Read & Validasi Penugasan Mentor (Item 13 P13-D1)

**Tanggal:** 27 Oktober 2026  
**Cakupan Subagen:** Coder Subagent (Autonomous Task P13-D1)  
**Status:** DITERIMA sebagai patch lokal terbatas P13-D1; Item 13 keseluruhan BELUM CLOSED, bukan persetujuan rollout  
**ID Celah Terkait:** SEC-P13-08 (`docs/audit/PROVISIONING_PARTIAL_FAILURE_ANALYSIS.md`)

---

## 1. Ringkasan Eksekutif & Atribusi

Audit dan perbaikan ini mengimplementasikan langkah **Item 13 P13-D1**: penanganan *fail-closed initial assignment read* serta validasi runtime ketat sebelum mutasi destruktif penugasan batch ke mentor pada dua Server Actions LMS:
1. `src/app/(lms)/(dashboard)/admin/users/actions.ts` (`assignBatchesToMentor`)
2. `src/app/(lms)/(dashboard)/admin/mentors/actions.ts` (`assignBatchesToMentor`)

Implementasi aplikasi dikerjakan oleh subagen `coder` (`nine-router/pi`). OpenAI mereview diff dan sumber, menjalankan tes serta typecheck independen, memperkuat pemeriksaan nol mutasi/urutan audit di tes, dan mengoreksi laporan ini; tidak mengedit kode aplikasi pada P13-D1. Cakupan dibatasi pada 4 berkas tanpa mengubah ekspor lain, signature, helper bersama, SQL/migrasi, atau UI.

---

## 2. Berkas Target & Batasan Lingkup (*Exact Allowlist*)

| No | Berkas | Jenis Perubahan | Catatan |
|---|---|---|---|
| 1 | `src/app/(lms)/(dashboard)/admin/users/actions.ts` | Edit targeted | Hanya fungsi `assignBatchesToMentor` (baris ~167–261). CRLF dipertahankan. |
| 2 | `src/app/(lms)/(dashboard)/admin/mentors/actions.ts` | Edit targeted | Hanya fungsi `assignBatchesToMentor` (baris ~61–156). CRLF dipertahankan. |
| 3 | `tests/mentor-assignment-read-safety.test.cjs` | Pembuatan berkas baru | Harness mock offline terbatas (98 entri runner = 6 suite induk + 92 tes leaf). |
| 4 | `docs/audit/MENTOR_ASSIGNMENT_READ_SAFETY.md` | Pembuatan berkas baru | Dokumen laporan audit dan bukti verifikasi teknis ini. |

*Catatan Integritas:*
- Tidak ada modifikasi pada ekspor lain seperti `getAdminAndMentorUsers`, `createInternalUser`, `updateUserRole`, `revokeUserAccess`, `createMentorAccount`, atau `removeMentor`.
- Tidak ada penambahan dependensi pihak ketiga atau ekspor baru ke file global.
- Format *line terminator* CRLF pada kedua berkas tindakan asli dipertahankan sepenuhnya.

---

## 3. Analisis Akar Masalah (SEC-P13-08 Baseline)

Pada kode baseline sebelum perbaikan:
```typescript
// Baseline users/actions.ts & mentors/actions.ts:
const { data: currentAssignments } = await supabaseAdmin
  .from('batch_mentors')
  .select('batch_id')
  .eq('mentor_id', mentorId)

const currentBatchIds = currentAssignments?.map(a => a.batch_id) || []
```

Kelemahan teknis yang teridentifikasi:
1. **Pengabaian Error Pembacaan Basis Data:** Objek `{ error }` dari kueri Supabase tidak ditangkap. Pada error, data dapat bernilai null/undefined atau bentuk lain; timeout tidak membuktikan satu bentuk respons atau outcome tertentu. Operator `|| []` secara keliru mengasumsikan mentor saat ini memiliki 0 penugasan (`currentBatchIds = []`).
2. **Tabrakan Batasan Unik (*Unique Constraint Collision*):** Karena `currentBatchIds` kosong, logika diff menyimpulkan bahwa semua ID pada parameter `batchIds` adalah penugasan baru (`toAdd`). Jika ID yang hendak ditambahkan sebenarnya sudah terdaftar, insert dapat ditolak constraint unik pasangan mentor/batch. Tidak semua kegagalan baca pasti menghasilkan tabrakan; SDK juga dapat mengembalikan objek error, bukan melempar exception.
3. **Ketiadaan Validasi Runtime Masukan:** Nilai `mentorId` dan `batchIds` tidak divalidasi terhadap tipe data non-string, string kosong (*blank whitespace*), elemen array yang korup/null/undefined, atau duplikasi ID penugasan sebelum klien berkewenangan tinggi (`createAdminClient()`) diinisialisasi.
4. **False Success saat Clear Gagal Dibaca:** Pada implementasi lama, desired `[]` dan hasil baca gagal yang dianggap `[]` menghasilkan diff kosong, sehingga tidak ada penghapusan tetapi respons dapat tetap sukses. Patch menghentikan proses pada kegagalan baca, bukan mengklaim fallback lama selalu menghapus assignment.

---

## 4. Rincian Perbaikan yang Diterapkan

### 4.1 Otorisasi Admin Otoritatif Berbasis Basis Data
Otorisasi pemanggil diperiksa secara ketat sebelum pembentukan klien admin dan sebelum operasi apa pun dilakukan:
```typescript
const auth = await verifyMarketingAdmin()
if (!auth.ok) return { success: false, message: auth.error }
```
Pemeriksaan membaca kolom peran `public.users.role === 'admin'` menggunakan session client, menolak pemanggil anonim, siswa, maupun mentor (*fail-closed*).

### 4.2 Validasi Runtime Ketat Argumen Masukan
Validasi dijalankan di tingkat Server Actions sebelum pemanggilan basis data:
- `mentorId`: Wajib berupa tipe `string` dan tidak boleh kosong atau hanya berupa spasi (`typeof mentorId !== 'string' || mentorId.trim() === ''`). Tidak dilakukan normalisasi spasi otomatis guna mencegah ambiguitas identitas.
- `batchIds`: Wajib berupa `Array`.
- Setiap elemen `batchIds`: Wajib bertipe `string` non-kosong dan non-blank.
- Deteksi Duplikasi: Menggunakan `Set<string>` lokal untuk menolak masukan yang mengandung ID batch ganda, mencegah tabrakan *unique key* di tingkat basis data.
- Pengosongan eksplisit (`batchIds = []`): Diterima secara valid sebagai instruksi pencabutan seluruh penugasan mentor.

### 4.3 Pembacaan Data Penugasan Inisial yang Aman (*Read-Safety Fail-Closed*)
Kueri penugasan awal mendestrukturisasi `{ data: currentAssignments, error: readError }`:
- **Pemeriksaan Error Pertama Kali (*Error Dominates Data*):** Jika `readError` bernilai truthy, eksekusi langsung berhenti dan mengembalikan pesan kesalahan tanpa menyentuh data penugasan, meskipun terdapat data yang terbawa.
- **Pemeriksaan Tipe Array & Baris:** Menolak kembalian yang bernilai `null`, `undefined`, atau bukan array.
- **Validasi Integritas Baris DB:** Setiap baris divalidasi berupa objek non-null dan non-array (bukan pemeriksaan prototipe objek), kolom `batch_id` harus bertipe `string` non-kosong, dan tidak boleh ada duplikasi `batch_id` dari basis data.
- **Array Kosong Sejati (`[]`):** Array kosong hasil kueri yang berhasil dianggap valid (*legitimate zero rows*), bukan sebagai indikator kegagalan otorisasi atau pembacaan.
- **Proteksi Hapus pada Error:** Pengosongan penugasan (`batchIds = []`) HANYA diizinkan jika pembacaan inisial berhasil secara valid. Jika pembacaan gagal, tidak ada mutasi `delete` yang dijalankan.

### 4.4 Mutasi Diff Terarah & Isolasi Data
- Logika diff membandingkan `currentBatchIds` terverifikasi dengan `batchIds` masukan:
  - `toRemove`: Batch yang ada di basis data namun tidak ada di masukan yang diinginkan.
  - `toAdd`: Batch yang ada di masukan yang diinginkan namun belum terdaftar di basis data.
- Filter Presisi: Operasi penghapusan memakai filter ketat `.eq('mentor_id', mentorId).in('batch_id', toRemove)` sehingga penugasan mentor lain di tabel `batch_mentors` terisolasi dan tidak tersentuh.
- Operasi Same-Set (No-op): Apabila penugasan yang diinginkan identik dengan penugasan yang ada (meskipun urutannya berbeda), sistem tidak menjalankan operasi `delete` maupun `insert` sama sekali (0 writes).
- Penanganan Kegagalan Multi-tahap:
  - Jika `delete` menghasilkan error, eksekusi berhenti seketika sebelum `insert` dipanggil.
  - Jika `insert` gagal setelah `delete` berhasil, kegagalan dilaporkan secara transparan tanpa klaim palsu bahwa penghapusan telah di-rollback (mengakui keterbatasan tanpa transaksi SQL tunggal).
- `logAction`: Hanya dieksekusi pada akhir proses ketika seluruh mutasi delete dan insert telah selesai dengan sukses.

---

## 5. Batasan & Risiko Residual (*Residual Concurrency & Boundaries*)

1. **Ketiadaan Transaksi SQL Tunggal (Non-Atomic DML):**  
   Operasi pembacaan, penghapusan (`delete`), dan penambahan (`insert`) dilakukan dalam siklus terpisah melalui antarmuka HTTP/REST Supabase client. Kondisi balapan (*race condition*) antara fase pembacaan (*read*) dan mutasi (*delete/insert*) masih dapat terjadi apabila terdapat dua sesi admin yang mengubah penugasan mentor yang sama secara simultan. Penggabungan mutasi menjadi satu transaksi SQL atomik membutuhkan fungsi database RPC (`public.sync_mentor_batch_assignments`), yang dijadwalkan pada fase P13-D2/P13-D3.
2. **Ketiadaan Verifikasi Baris Terhapus (*Zero Affected Rows*):**  
   Operasi delete saat ini tidak memverifikasi apakah jumlah baris yang dihapus sama persis dengan panjang array `toRemove`.
3. **Audit Log & Kredensial Default:**  
   Pencatatan `logAction` masih memakai file JSON lokal, terpisah dari tabel SQL audit_logs dan transaksi mutasi. Nilai return `{ success: false }` dari logger masih diabaikan; no-op yang sah juga dapat dicatat sebagai sukses. Kredensial default bawaan pembuatan mentor tetap merupakan risiko di luar scope ini dan belum diperbaiki; nilai literal tidak diulang dalam laporan.
4. **Bukan Sertifikasi Backend Penuh:**  
   Patch hanya memperbaiki validasi bentuk input/hasil baca dan penghentian sebelum mutasi saat baca gagal. Ia belum memvalidasi seluruh eligibility role mentor/batch, UUID kanonikal atau alias ID, input non-blank dengan spasi di tepi, race antarsesi, atau seluruh backend. ID tidak dinormalisasi diam-diam. Transport putus berarti outcome UNKNOWN: mutasi bisa belum, sebagian, atau seluruhnya tersimpan; tidak ada rollback lintas request otomatis.

---

## 6. Verifikasi & Hasil Pengujian

Pengujian dilakukan secara lokal dan offline tanpa koneksi jaringan eksternal, tanpa eksekusi migrasi SQL, dan tanpa modifikasi konfigurasi lingkungan.

### 6.1 Uji Fitur Baru: `tests/mentor-assignment-read-safety.test.cjs`
Perintah:
```bash
node --test tests/mentor-assignment-read-safety.test.cjs
```
Hasil:
- **SUITE 1: Caller Authorization Gate** (8 uji leaf: anonymous, siswa, mentor, session error untuk kedua fungsi) - **PASS**
- **SUITE 2: Runtime Argument Validation** (36 uji leaf: variasi mentorId null/undefined/number/empty/blank/object, batchIds null/undefined/string/number/object, elemen invalid, duplikasi input) - **PASS**
- **SUITE 3: Initial Read Failure & Error Dominance** (8 uji leaf: read error, error+data dominansi, thrown exception, proteksi penghapusan saat read error) - **PASS**
- **SUITE 4: Malformed Database Read Shape Fail-Closed Matrix** (24 uji leaf: null, undefined, primitif, single object, baris null, baris array, kolom batch_id tidak valid, duplikasi baris DB) - **PASS**
- **SUITE 5: Diff Mutations & Non-Destructive State Transitions** (10 uji leaf: []+[] valid noop 0 writes, []+new insert only, old+[] delete only, same-set 0 writes, isolasi mentor target dari mentor lain) - **PASS**
- **SUITE 6: Mutation Failure Propagation & Non-Atomic Partial State Reality** (6 uji leaf: delete error membatalkan insert, insert error melaporkan kegagalan parsial tanpa janji rollback, urutan logAction) - **PASS**

*Total Uji Baru:* **98/98 entri runner lulus: 92 tes leaf + 6 suite induk, 0 fail/skip**. Pemeriksaan no-write melihat log operasi, bukan hanya state akhir. Uji urutan audit memeriksa pembacaan batch_mentors → insert → pemanggilan logger stub, bukan hanya pembacaan role untuk autentikasi.

### 6.2 Uji Regresi Keseluruhan
Perintah:
```bash
node --test tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs tests/order-revocation-provenance.test.cjs
```
Hasil:
- **186/186 entri runner lulus (termasuk suite induk), 0 fail/skip**. Regresi terkait checkout, marketing, admin provisioning, dan order revocation tetap lulus; bukan bukti semua invariant/runtime backend telah diverifikasi.

*Akumulasi:* **284/284 entri runner (98 baru + 186 sebelumnya), 0 fail/skip**. Pengujian mengeksekusi dua action TypeScript sebenarnya dengan Supabase/logger mock, bukan PostgreSQL, REST/JWT, Auth API, atau filesystem log nyata.

### 6.3 Pemeriksaan Tipe TypeScript
Perintah:
```bash
./node_modules/.bin/tsc --noEmit --diagnostics
```
Hasil:
- 0 error kompilasi TypeScript (*clean typecheck*).
- Total file teranalisis: 1.776 berkas.
- Total baris teranalisis: 355.253 baris.
- Typecheck independen OpenAI: exit 0, ~64,53 detik; incremental compiler dapat menulis cache meskipun noEmit. ESLint/build tidak dijalankan pada scope ini.

---

## 7. Status & Langkah Berikutnya

P13-D1 diterima sebagai patch lokal terbatas setelah review/verifikasi koordinator. Snapshot348selected `/tmp/e17-p13d1-before.cug9cjub` dipakai untuk membedakan perubahan dari pekerjaan pengguna; ini bukan attestation seluruh tree/config/binary/cache/env. Semua migrasi000004–000012 dan fixture SQL tetap draf JANGAN dijalankan. Tidak ada SQL/parser/engine/DB/AuthAPI/server/browser/network/email/install/config/commit/deploy pada pekerjaan ini. Item13 tetap terbuka; RPC transaksi, rekonsiliasi provisioning, dan model provenance multi-sumber memerlukan scope berikut terpisah.
