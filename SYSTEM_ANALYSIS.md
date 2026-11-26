# E17 Course LMS - Comprehensive System Analysis Report

## Checkpoint sesi terbaru — audit read-only dan handoff

> **Baca checkpoint ini terlebih dahulu.** Laporan lama di bawah dipertahankan sebagai riwayat, bukan bukti kondisi sekarang. Angka penyelesaian ~65%, label “working/100%”, dan checklist lama belum divalidasi ulang secara end-to-end; beberapa saling bertentangan. Jangan menggunakannya sebagai dasar klaim kesiapan produksi.

### Tujuan, keputusan, dan batasan
- Tujuan pengguna: menilai apakah semua fungsi LMS sudah bisa digunakan, lalu menyimpan checkpoint agar sesi berikutnya tidak mengulang audit.
- Audit ini read-only; belum ada persetujuan implementasi perbaikan LMS. Permintaan terakhir hanya mengizinkan pembaruan dokumentasi ini. Tidak ada perubahan kode aplikasi, migrasi, seed, commit, push, atau deploy oleh agen.
- Stack terverifikasi dari kode/package: Next.js 16.3.3, React 19.2.8, TypeScript, Supabase PostgreSQL + Auth + Storage + RLS.
- **Instance database aktif belum diidentifikasi/diverifikasi.** Alamatnya dikonfigurasi melalui `NEXT_PUBLIC_SUPABASE_URL`; nilai konfigurasi dan isi `.env` tidak dibaca. Audit SQL repositori bukan audit database aktif.
- Jangan membaca/menyimpan kredensial atau isi `.env`; jangan menjalankan skrip audit/seed root tanpa review keamanan dan izin karena dapat melakukan mutasi.
- Workflow proyek dimuat sejak awal sesi dari `AGENTS.md` di root repo: OpenAI sebagai koordinator; implementasi substantif didelegasikan ke profil `coder`, model `nine-router/pi`; koreksi kecil boleh langsung. Profil global coder diperiksa: tools `read, write, edit, bash`, standalone, tanpa delegasi tambahan. Ketersediaan file pada sesi baru bukan bukti instruksinya sudah dimuat; periksa konteks sesi.
- Sebelum implementasi Next.js, baca panduan relevan dalam `node_modules/next/dist/docs/`. Panduan `01-app/02-guides/server-actions.md` sudah dibaca pada audit ini: action memerlukan autentikasi/otorisasi sendiri, bukan hanya pembatasan halaman.

### Pekerjaan selesai dan pembagian peran
- **Coder (`coder-2`, model `nine-router/pi`)**: audit statis LMS admin/mentor/siswa dan SQL di `src/` serta `supabase/`; tidak mengedit. Temuan yang belum direview ulang koordinator ditandai di bawah.
- **Koordinator OpenAI**: meninjau auth/middleware, bagian transaksi marketing, memeriksa ulang temuan utama, mencoba TypeScript/ESLint, memeriksa log startup dan koneksi lokal. Tidak memperbaiki kode LMS; pembaruan langsung hanya checkpoint ini.
- Sumber schema/dokumentasi: `supabase/e17.sql`, `supabase/migrations/`, `supabase/drafts/legacy-sql/markdown.sql`. Kondisi database aktif dapat berbeda.

### Fakta kode yang diverifikasi ulang koordinator (belum diuji melalui akun/browser)
| Prioritas | Temuan dan lokasi | Makna/batas bukti |
|---|---|---|
| Kritis | `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: `updateOrderStatus` sekitar baris 427 dan `grantVideoAccess` sekitar 936 mengambil user tetapi tidak menolak user kosong/non-admin sebelum admin client | Pemeriksaan izin hilang pada jalur yang diperiksa. Helper admin hanya memeriksa konfigurasi dan membuat client elevated. Action perubahan status dipakai UI orders. Belum dilakukan eksploitasi/mutasi untuk pembuktian runtime. |
| Tinggi | `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx` sekitar 69–82 dan 140–190 mengambil `correct_answer`, menghitung skor client-side, dan mengirim skor ke `quiz_attempts` | Kunci jawaban reguler terkirim ke browser; skor client tidak dapat dipercaya. Jalur BNSP berbeda, tetapi belum terbukti aman menyeluruh melalui runtime. |
| Tinggi | `src/app/(lms)/(dashboard)/mentor/assignments/create/page.tsx` | Pilihan batch/sesi statis; tombol distribusi di luar form tanpa handler penyimpanan. Halaman ini belum membuat tugas nyata. |
| Tinggi | `src/app/(lms)/(dashboard)/admin/grades/page.tsx` sekitar 52–70 | Komponen quiz/task/finalProject di-hardcode 0; total membaca `enrollments.final_grade`. Pencarian sumber tidak menemukan pembaruan otomatis final_grade/attendance_percentage. Jangan mengklaim semua nilai DB pasti nol: data/trigger eksternal belum diperiksa. |
| Tinggi | `src/app/verify/[certId]/page.tsx` sekitar 54–85 | Query gagal beralih ke sertifikat mock (termasuk status valid); skor tampilan juga hardcoded. Policy yang terdokumentasi tidak menunjukkan SELECT anon yang dibutuhkan; kegagalan publik masih kondisional sampai RLS aktif diverifikasi. |
| Sedang | `src/app/(lms)/(dashboard)/siswa/courses/page.tsx` sekitar 42–45 | Query enrollment berdasarkan user memakai `.single()`; lebih dari satu enrollment berpotensi menghasilkan data null/akses kelas gagal. |
| Sedang | `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx` sekitar 49 | “Tandai Selesai” hanya mengubah React state, tidak menyimpan progres permanen. |
| Sedang | `src/utils/supabase/middleware.ts`, `src/utils/marketing-auth.ts`, dan marketing `actions.ts` | Role `superadmin` vs `super_admin` tidak konsisten. Cocokkan dengan nilai role database sebenarnya. |

### Temuan tambahan coder — perlu konfirmasi terarah, bukan ulang audit keseluruhan
- Mock/no-op: `mentor/portfolio-review/[id]/page.tsx` (data contoh + alert), `admin/reports/attendance/page.tsx` (rekap statis), bagian `admin/certificates/page.tsx` (simpan template/bulk upload), tab absensi detail sesi admin, dan tab pengumuman batch mentor. Path relatif di bawah `src/app/(lms)/(dashboard)/`.
- Provisioning bucket `task-submissions`, `avatars`, `certificate-templates`, `certificates` belum ditemukan lengkap di SQL repo; provisioning `payment-proofs` ada. **Bukan bukti bucket aktif tidak ada.**
- Constraint urutan sesi maksimal 10 pada schema repo berpotensi berbenturan dengan sesi proyek sistem yang dibuat sebagai jumlah sesi + 1 (`mentor/batches/[batchId]/page.tsx`).
- Inisialisasi chat grup batch serta UI template materi/tugas/kuis program belum ditemukan lengkap. Tabel token absensi dan session unlock tampak belum tersambung.
- Helpdesk, direct messages, impor siswa, penerbitan sertifikat per batch, review tugas, dan jalur BNSP memiliki implementasi; **belum dinyatakan berjalan end-to-end**. Jangan mewarisi label “berjalan baik/100% terbukti” dari laporan coder tanpa pengujian.

### Pengujian dan kondisi runtime yang benar-benar diperiksa
| Perintah/pemeriksaan | Hasil aktual |
|---|---|
| `npm run dev` (menjalankan `next dev --webpack`) | Foreground timeout 20 detik; lalu diluncurkan via nohup. Log sempat menulis Ready tetapi akhirnya gagal load next.config.ts karena native `@parcel/watcher-linux-x64-glibc` tidak tersedia. **Belum ada perintah startup LMS yang terbukti berhasil melayani HTTP.** |
| `ss -ltn '( sport = :3000 or sport = :3001 )'` | Tidak ada listener pada saat pemeriksaan. PID background historis bukan bukti proses masih hidup. |
| `curl -I --max-time 5 http://localhost:3000` | Exit 7, gagal terhubung. |
| `./node_modules/.bin/tsc --noEmit --incremental false` | Timeout 120 detik; bukan PASS maupun diagnosis error TypeScript. Tidak membuat tsbuildinfo dari perintah ini. |
| `npm run lint` | Timeout 120 detik; log hanya header `eslint`, bukan PASS. |
| Build produksi, tes browser/E2E, upload storage, RPC/migrasi, pemeriksaan DB aktif | Belum dijalankan. Tool browser tidak tersedia pada sesi audit. Tidak ada script `test` pada package.json yang diperiksa. |

Log sementara (dapat hilang antar sesi/reboot): `/tmp/e17course-dev-CsZexR.log`, `/tmp/e17course-audit-tsc.log`, `/tmp/e17course-audit-eslint.log`. Jangan memasukkan nilai konfigurasi rahasia saat menyalin log. `npm run build` dan `npm run start` tersedia pada package.json tetapi belum diuji; jangan tulis sebagai perintah yang terbukti bekerja.

### Kondisi Git dan perlindungan pekerjaan pengguna
- Sebelum checkpoint, `git status --porcelain=v1` menunjukkan **189 file tracked modified**, tanpa staged/untracked yang tampil. Perubahan tersebut sudah ada sebelum agen memperbarui dokumentasi; jangan menganggapnya hasil audit.
- Termasuk `AGENTS.md`, `SYSTEM_ANALYSIS.md`, package/lock/config, banyak `src/app` auth/admin/mentor/siswa/marketing, komponen, utils Supabase, i18n, SQL/migrasi, dan skrip root. Semua harus dipertahankan; jangan reset/restore/format massal.
- `SYSTEM_ANALYSIS.md` sendiri sudah modified sebelum checkpoint (numstat saat itu 640/640); isi lama sengaja tidak diganti. Kontribusi sesi checkpoint hanyalah bagian baru ini.
- Snapshot status sebelum dokumentasi: `/tmp/e17course-checkpoint-git-before.txt` (sementara). Jalankan ulang `git status --short` pada sesi baru; path snapshot bukan sumber permanen.

### Langkah berikutnya — urutan prioritas yang direkomendasikan, belum persetujuan implementasi
1. Klarifikasi instance Supabase development/staging yang dimaksud pengguna melalui informasi non-rahasia; verifikasi schema/RLS/trigger/bucket aktif secara read-only dengan izin. Jangan membuka `.env` atau memakai service key tanpa izin.
2. Pulihkan startup Linux/WSL terkait native dependency. Perubahan dependency/install membutuhkan izin; konfirmasi server benar-benar melayani HTTP sebelum E2E.
3. Dengan persetujuan perbaikan, delegasikan otorisasi action transaksi/pemberian akses; uji anonim, siswa, mentor, admin, ownership, serta status/tier input. Hindari transaksi/data produksi.
4. Pindahkan evaluasi kuis reguler ke server, hentikan pengiriman kunci jawaban, dan uji anti-manipulasi skor/retry.
5. Selesaikan halaman mock jalur utama; agregasi nilai/absensi dan persistensi progres; verifikasi sertifikat tanpa fallback valid dummy.
6. Benahi role, multi-enrollment, provisioning storage, constraint sesi, lalu integrasi lint/typecheck/build dan E2E tiap peran di lingkungan uji.
7. Update checkpoint berdasarkan hasil nyata. Jangan memberi persentase kesiapan tanpa kriteria dan pengujian terukur.

### Percobaan workflow terpisah (bukan implementasi LMS)
- Pengguna sebelumnya meminta modul Python di `/tmp`; coder membuat `cart.py`, `test_cart.py`, `__init__.py`, `README.md` dalam `/tmp/cart-workflow-goXSlT` tanpa mengubah LMS.
- Koordinator menemukan dan memperbaiki validasi keyword `item=` yang menerima objek bukan Item; menambah tes regresi dan menghapus import tidak terpakai.
- Perintah **terbukti berhasil saat sesi ini**: `cd /tmp/cart-workflow-goXSlT && python3 -m unittest -v` → **31 tests, OK (0.007s)**. Smoke test import/API total 34000 juga lulus. Sebelum koreksi 30 tes lulus tetapi probe tambahan menemukan celah.
- Ini memakai standard library dan Decimal, tidak berkaitan dengan npm/test LMS; direktori `/tmp` bisa hilang. Tidak ada kredensial atau commit.

---

## Laporan historis (belum direkonsiliasi dengan checkpoint)
**Date**: September 10, 2026  
**Version**: 1.5 (Draft)  
**Status**: Analytical Review Complete

---

## Executive Summary

E17 Course adalah Learning Management System (LMS) berbasis **Next.js + Supabase** yang dirancang untuk mengelola bootcamp nasional dengan 6 program dan 10 sesi per program. Platform mendukung pembelajaran hibrida (online/offline) dengan fokus pada absensi real-time, penilaian terintegrasi, dan sertifikasi digital terverifikasi.

### Overall Completion: **~65%**
- ✅ **Foundations**: Authentication, database, multi-role dashboards operational
- ⚠️ **Core Features**: Session management, content upload, task submissions partial
- ❌ **Critical**: Session 3-component structure, live attendance, PDF certificates incomplete

---

## 1. Architecture Overview

### 1.1 Technology Stack
```
Frontend:
├── Next.js 16.3.3 (App Router, Server Components)
├── React 19.2.8
├── TypeScript 5
├── Tailwind CSS 4
└── UI Libraries: Radix UI, Lucide React, Sonner, Recharts

Backend & Database:
├── Supabase (PostgreSQL)
├── Supabase Auth (SSR pattern)
├── Row Level Security (RLS) policies
└── Supabase Storage (for files)

Supporting Libraries:
├── PapaParse (CSV import)
├── XLSX (Excel export)
├── react-qr-code (QR generation)
├── react-datepicker (Date selection)
└── date-fns (Date utilities)
```

### 1.2 System Architecture Diagram
```
┌─────────────────────────────────────────────────────────────┐
│                     CLIENT LAYER                             │
│  Next.js App Router + React Components + TypeScript         │
│  ├── Auth Pages (/login, /forgot-password)                  │
│  ├── Admin Dashboard (programs, batches, students)          │
│  ├── Mentor Dashboard (batches, grading, assignments)       │
│  └── Student Dashboard (courses, assignments, certificates) │
└─────────────────────────────────────────────────────────────┘
                            ↓
        ┌───────────────────────────────────────────┐
        │    SERVER ACTIONS & MIDDLEWARE            │
        │  ├── Authentication (middleware.ts)       │
        │  ├── CRUD Operations (actions.ts)         │
        │  └── Audit Logging (logger-actions.ts)    │
        └───────────────────────────────────────────┘
                            ↓
┌─────────────────────────────────────────────────────────────┐
│              SUPABASE BACKEND                                │
│  ├── Auth Service (Email/Password)                          │
│  ├── PostgreSQL Database                                    │
│  │   ├── users, programs, batches, sessions                │
│  │   ├── enrollments, materials, quizzes, tasks            │
│  │   ├── quiz_attempts, task_submissions, material_progress│
│  │   └── certificates (partial), batch_mentors             │
│  ├── Storage (for file uploads)                             │
│  └── RLS Policies (per-role access control)                │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Current Implementation Status

### 2.1 Feature Completion Matrix

| Feature | Coverage | Status | Notes |
|---------|----------|--------|-------|
| **Authentication** | 100% | ✅ | Login, logout, forgot password working |
| **Role-based Access** | 100% | ✅ | Admin, Mentor, Siswa roles with navigation |
| **Program Management** | 100% | ✅ | Full CRUD, 6 programs supported |
| **Batch/Cohort System** | 85% | ⚠️ | Created but missing lifecycle (start/end) |
| **Student Enrollment** | 90% | ✅ | Single + bulk CSV import working |
| **Session Structure** | 50% | ❌ | Database schema exists, UI incomplete |
| **Material Upload** | 40% | ❌ | UI ready, backend storage missing |
| **Task Management** | 30% | ❌ | Mostly mock data, no real submissions |
| **Quiz System** | 75% | ⚠️ | Quiz engine works, answer storage incomplete |
| **Attendance** | 60% | ⚠️ | Click button exists, session context missing |
| **Grading** | 50% | ⚠️ | UI shows grades, storage incomplete |
| **Certificates** | 40% | ❌ | Verification page works, PDF generation missing |
| **Reporting** | 80% | ✅ | Good Excel export options |
| **Audit Logging** | 60% | ⚠️ | JSON-based, should migrate to DB |

### 2.2 Database Schema Completeness
```
✅ COMPLETE & WORKING:
  - users (authentication)
  - programs (curriculum templates)
  - batches (cohort instances)
  - batch_mentors (mentor assignments)
  - enrollments (student registration)
  - sessions (learning sessions)
  - materials (course content)
  - quizzes (assessments)
  - quiz_questions (quiz items)
  - material_progress (completion tracking)

⚠️ PARTIAL:
  - quiz_attempts (scoring works, storage unclear)
  - task_submissions (schema exists, storage not integrated)
  - certificates (exists but PDF generation missing)

❌ MISSING:
  - attendances (no dedicated table)
  - audit_logs (JSON file instead of table)
  - app_settings (JSON file instead of table)
  - batch_material_overrides (no per-batch customization)
```

---

## 3. Critical Gaps (Per PRD v1.5)

### Gap 1: Session 3-Component Structure ❌
**Requirement**: Each session MUST have 3 components:
1. Material upload slot (mentor optional, student view-only)
2. Task/Quiz slot (mentor creates, student submits)
3. Attendance button (MANDATORY, student clicks)

**Current State**: Schema exists but UI integration missing

**Solution Needed**:
```typescript
// New page: src/app/(dashboard)/admin/batches/[batchId]/sessions/[sessionId]/page.tsx
// Should display 3-column layout:
// ┌─────────────────────────────────────────┐
// │ Material Slot │ Task/Quiz │ Attendance  │
// ├───────────────┼──────────┼─────────────┤
// │ Upload area   │ Create   │ [Click]     │
// │ (Mentor only) │ task/quiz│ Button      │
// │               │ (M only) │ (All)       │
// └─────────────────────────────────────────┘
```

### Gap 2: Live Session Management ❌
**Requirement**: Mentor must start/stop sessions to activate attendance button

**Current State**: No session lifecycle implementation

**Solution Needed**:
```typescript
// Session states: draft → active → completed
// - Mentor clicks "Mulai Sesi" → session.status = 'active'
// - Attendance buttons become visible/clickable to students
// - Mentor clicks "Akhiri Sesi" → session.status = 'completed'
// - Auto-record attendance timestamps
```

### Gap 3: Task Submission Storage ❌
**Requirement**: Students upload files, mentor reviews and grades

**Current State**: UI exists but Supabase Storage not integrated

**Solution Needed**:
```typescript
// Student: 
// 1. Click "Kumpulkan Tugas"
// 2. Select file from computer
// 3. Upload to Supabase Storage: /batches/{batchId}/tasks/{taskId}/{userId}/
// 4. Store file reference in task_submissions.file_url
// 5. Set status = 'submitted'

// Mentor:
// 1. See list of submitted tasks
// 2. Download student file from Storage
// 3. Leave feedback + score
// 4. Set status = 'graded'
```

### Gap 4: PDF Certificate Generation ❌
**Requirement**: Auto-generate digital certificates when student passes

**Current State**: Verification page works but PDF generation missing

**Solution Needed**:
```typescript
// Trigger on enrollment completion:
// if (final_grade >= 70 && attendance >= 80%) {
//   1. Generate PDF using jsPDF/html2pdf
//   2. Generate QR code → links to /verify/[certId]
//   3. Save PDF to Supabase Storage
//   4. Create certificate record
//   5. Email to student
// }
```

### Gap 5: Per-Batch Material Customization ❌
**Requirement**: Mentor can override/customize materials per batch

**Current State**: No UI or database support

**Solution Needed**:
```typescript
// New table: batch_material_overrides
// If override exists for this batch → use override
// Otherwise → use template material
// This allows: same program, different batches, different materials
```

---

## 4. Data Flow Analysis

### 4.1 Student Learning Flow (Current vs. Required)
```
CURRENT (Incomplete):
┌─────────────────────────────────────────────────────────┐
│ 1. Student Login → Dashboard                            │
│ 2. View Batch/Program (mock data)                       │
│ 3. See Sessions list (read-only)                        │
│ 4. View Materials (no actual content upload)            │
│ 5. View Tasks (mostly mock)                             │
│ 6. Take Quiz (engine works, answers not saved)          │
│ └─ Attendance: Click button (no session context)        │
└─────────────────────────────────────────────────────────┘

REQUIRED (PRD v1.5):
┌─────────────────────────────────────────────────────────┐
│ 1. Student Login → Dashboard                            │
│ 2. Select Batch/Program → View Sessions (1-10)         │
│ 3. Enter Session → See 3-component layout              │
│   a. Material Slot: Watch video/read PDF               │
│   b. Task Slot: See assignment details                 │
│   c. Attendance: Click "Klik Absen" (if session active)│
│ 4. Complete Material → Mark complete                   │
│ 5. Submit Task → Upload file → Get feedback            │
│ 6. Take Quiz → Answer questions → Store attempt        │
│ 7. Auto: Calculate grade → If pass → Get certificate   │
│ 8. Share: Public portfolio with certificate            │
└─────────────────────────────────────────────────────────┘
```

### 4.2 Mentor Content Upload Flow (Current vs. Required)
```
CURRENT (UI Only):
❌ Upload UI exists but files not stored
❌ No Supabase Storage integration
❌ No file persistence

REQUIRED (Full Integration):
✅ Mentor login → Select Batch
✅ Select Session → See 3 slots
✅ Material Slot: Upload PDF/embed video
   - Files → Supabase Storage
   - Links → materials table
✅ Task Slot: Create task with description/deadline
   - Store in tasks table
✅ Attendance Slot: No mentor action (automatic)
✅ All changes immediate, no separate save button
```

---

## 5. Implementation Priorities

### Priority 1: Session Management (Weeks 1-2)
**Impact**: Enables core learning experience  
**Effort**: 80 hours

- [x] Create `attendances` table
- [x] Build session detail page (3-component layout)
- [x] Implement mentor start/end session
- [x] Connect attendance button to real data
- [x] Add manual override for attendance

### Priority 2: Task Submission System (Weeks 3-4)
**Impact**: Enables student assessment  
**Effort**: 60 hours

- [x] Setup Supabase Storage bucket
- [x] Build student task upload UI
- [x] Implement file storage backend
- [x] Build mentor grading interface
- [x] Add notification system

### Priority 3: Certificates (Weeks 5-6)
**Impact**: Enables credential verification  
**Effort**: 40 hours

- [x] Setup PDF library (jsPDF)
- [x] Design certificate template
- [x] Implement auto-generation trigger
- [x] Add QR code with verification link
- [x] Setup email delivery

### Priority 4: Data Migration (Weeks 7-8)
**Impact**: Production readiness  
**Effort**: 40 hours

- [ ] Create `audit_logs` table
- [ ] Create `app_settings` table
- [ ] Migrate JSON data to database
- [ ] Implement database logging
- [ ] Add proper indexing

---

## 6. Technical Debt & Risks

### High Priority (Fix Before Production)
1. **Security**: 
   - Default password 'password123' hardcoded → Randomize
   - Verify RLS policies enforced in Supabase
   - Add CSRF protection

2. **Storage**:
   - Settings in JSON file → Migrate to database
   - Audit logs max 1000 → Move to unlimited database
   - No error handling for file operations

3. **Performance**:
   - Client-side filtering instead of server queries
   - No pagination optimization
   - No query caching strategy

### Medium Priority (Clean Up)
1. Remove mock data patterns
2. Add comprehensive error boundaries
3. Implement proper logging
4. Add input validation/sanitization
5. Complete TypeScript strict mode

### Low Priority (Nice to Have)
1. Add real-time features (Supabase subscriptions)
2. Implement broadcast messaging
3. Add analytics dashboard
4. Create admin analytics

---

## 7. File Structure Recommendations

### New Files to Create
```
src/
├── app/
│   └── (dashboard)/
│       ├── admin/
│       │   ├── batches/[batchId]/
│       │   │   ├── page.tsx (batch detail with sessions)
│       │   │   └── sessions/[sessionId]/
│       │   │       ├── page.tsx (session 3-component editor)
│       │   │       └── actions.ts (session CRUD)
│       │   └── sessions/
│       │       └── actions.ts (shared session actions)
│       ├── mentor/
│       │   ├── batches/[batchId]/
│       │   │   └── sessions/[sessionId]/
│       │   │       ├── page.tsx (mentor session view)
│       │   │       └── actions.ts (mentor session actions)
│       │   └── grading/
│       │       ├── page.tsx (task grading list)
│       │       └── actions.ts (grading actions)
│       └── siswa/
│           └── learn/[sessionId]/
│               ├── page.tsx (student session learning view)
│               └── actions.ts (attendance, task submit)
│
├── components/
│   ├── session/
│   │   ├── SessionEditor.tsx (3-component layout)
│   │   ├── MaterialSlot.tsx (material upload/view)
│   │   ├── TaskSlot.tsx (task management)
│   │   └── AttendanceSlot.tsx (attendance button)
│   ├── task/
│   │   ├── TaskSubmissionForm.tsx (student submission)
│   │   └── TaskGradingPanel.tsx (mentor grading)
│   └── certificate/
│       ├── CertificateTemplate.tsx (visual design)
│       └── CertificatePreview.tsx (preview before send)
│
└── utils/
    ├── certificate-generator.ts (PDF generation)
    ├── storage-helper.ts (Supabase Storage operations)
    └── attendance-calculator.ts (attendance percentage logic)
```

### Database Tables to Create
```sql
-- Attendance tracking
CREATE TABLE public.attendances (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id uuid NOT NULL REFERENCES sessions(id),
  user_id uuid NOT NULL REFERENCES users(id),
  attended boolean DEFAULT true,
  attended_at timestamp with time zone DEFAULT now(),
  marked_by uuid REFERENCES users(id),
  created_at timestamp with time zone DEFAULT now(),
  UNIQUE(session_id, user_id)
);

-- Audit logs (migrate from JSON)
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  role varchar NOT NULL,
  action varchar NOT NULL,
  details text,
  user_id uuid REFERENCES users(id),
  target_id uuid,
  created_at timestamp with time zone DEFAULT now()
);

-- Application settings (migrate from JSON)
CREATE TABLE public.app_settings (
  key varchar PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamp with time zone DEFAULT now(),
  updated_by uuid REFERENCES users(id)
);

-- Per-batch material overrides
CREATE TABLE public.batch_material_overrides (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  batch_id uuid NOT NULL REFERENCES batches(id),
  material_id uuid NOT NULL REFERENCES materials(id),
  override_url text NOT NULL,
  override_title varchar,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamp with time zone DEFAULT now()
);
```

---

## 8. Code Examples for Quick Start

### Example 1: Session 3-Component Layout
```typescript
// src/app/(dashboard)/admin/batches/[batchId]/sessions/[sessionId]/page.tsx
export default function SessionDetailPage() {
  const [session, setSession] = useState(null)
  const [materials, setMaterials] = useState([])
  const [tasks, setTasks] = useState([])
  const [quizzes, setQuizzes] = useState([])

  return (
    <div className="grid grid-cols-3 gap-4">
      {/* Material Slot */}
      <div className="border-2 border-blue-200 rounded-lg p-4">
        <h3 className="font-bold mb-4">📚 Material Pembelajaran</h3>
        <MaterialSlot sessionId={sessionId} mentorOnly={true} />
      </div>

      {/* Task/Quiz Slot */}
      <div className="border-2 border-green-200 rounded-lg p-4">
        <h3 className="font-bold mb-4">✅ Tugas & Kuis</h3>
        <TaskSlot sessionId={sessionId} mentorOnly={true} />
      </div>

      {/* Attendance Slot */}
      <div className="border-2 border-yellow-200 rounded-lg p-4">
        <h3 className="font-bold mb-4">👥 Absensi Siswa</h3>
        <AttendanceSlot sessionId={sessionId} />
      </div>
    </div>
  )
}
```

### Example 2: Task Submission with Storage
```typescript
// src/app/(dashboard)/siswa/learn/[sessionId]/actions.ts
'use server'

import { createClient } from '@/utils/supabase/server'

export async function submitTask(taskId: string, file: File) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Upload file to Storage
  const fileName = `${Date.now()}-${file.name}`
  const { data: storageData, error: storageError } = await supabase
    .storage
    .from('task-submissions')
    .upload(`tasks/${taskId}/${user.id}/${fileName}`, file)

  if (storageError) throw storageError

  // Record submission
  const { error: dbError } = await supabase
    .from('task_submissions')
    .insert({
      task_id: taskId,
      user_id: user.id,
      file_url: storageData.path,
      submission_type: 'file_upload'
    })

  if (dbError) throw dbError
  return { success: true }
}
```

### Example 3: Certificate Auto-Generation
```typescript
// src/utils/certificate-generator.ts
import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'

export async function generateCertificate(student: any, enrollment: any) {
  // Create PDF
  const doc = new jsPDF()
  
  // Add background
  doc.setFillColor(255, 212, 0) // Gold (#FFD400)
  doc.rect(0, 0, 210, 297, 'F')
  
  // Add certificate text
  doc.setFontSize(24)
  doc.text('SERTIFIKAT KELULUSAN', 105, 50, { align: 'center' })
  
  doc.setFontSize(14)
  doc.text(`Diberikan kepada: ${student.full_name}`, 105, 100, { align: 'center' })
  
  // Generate QR code
  const qrUrl = `https://e17course.com/verify/${enrollment.verification_code}`
  const qrDataUrl = await QRCode.toDataURL(qrUrl)
  doc.addImage(qrDataUrl, 'PNG', 160, 200, 40, 40)
  
  // Save to file
  doc.save(`sertifikat-${student.id}.pdf`)
}
```

---

## 9. Testing Checklist

### Unit Tests
- [ ] Attendance calculation logic
- [ ] Grade calculation formula
- [ ] Role-based access control
- [ ] Form validation

### Integration Tests
- [ ] Student submission flow end-to-end
- [ ] Mentor grading workflow
- [ ] Certificate generation trigger
- [ ] Email notifications

### E2E Tests
- [ ] Student login → attend session → submit task → get grade
- [ ] Mentor login → create session → upload material → grade submission
- [ ] Admin login → create batch → assign mentor → view reports

### Security Tests
- [ ] RLS policies enforced
- [ ] Unauthorized access blocked
- [ ] Session hijacking prevented
- [ ] SQL injection protection

---

## 10. Deployment Readiness Checklist

Before going to production:

- [ ] All environment variables configured
- [ ] Database backups automated
- [ ] RLS policies tested and verified
- [ ] HTTPS enforced on all domains
- [ ] Error monitoring setup (Sentry/LogRocket)
- [ ] Performance monitoring active
- [ ] API rate limiting configured
- [ ] User authentication hardened
- [ ] Audit logging complete
- [ ] Data privacy compliance verified (GDPR/PDP)
- [ ] Accessibility audit (WCAG 2.1 AA)
- [ ] Load testing passed (1000+ concurrent users)

---

## 11. Recommendations & Next Steps

### Immediate (This Week)
1. **Prioritize Session Management** - This is the core learning experience
2. **Plan Sprint 1** - Define story points and team capacity
3. **Setup Development Database** - Ensure RLS policies are correct
4. **Code Review Session** - Check existing patterns and standards

### Short Term (Next 2 Weeks)
1. Implement attendance system
2. Build task submission flow
3. Create mentor grading interface
4. Setup testing framework

### Medium Term (Month 1-2)
1. Generate and deliver certificates
2. Migrate JSON storage to database
3. Implement real-time features
4. Security hardening and audit

### Long Term (Month 3+)
1. Performance optimization
2. Analytics and reporting enhancements
3. Mobile app consideration
4. Advanced features (AI grading, etc.)

---

## 12. Resources & References

### Documentation
- [Next.js 16 Docs](https://nextjs.org/docs)
- [Supabase Docs](https://supabase.com/docs)
- [Tailwind CSS Docs](https://tailwindcss.com/docs)
- [PRD v1.5](./PRD_E17_Course_v1_4.md)

### Libraries
- PDF Generation: `jspdf`, `html2pdf`
- QR Code: `react-qr-code` (already installed)
- File Upload: `react-dropzone`
- Email: `nodemailer` or Supabase Auth emails

### Tools
- TypeScript strict mode for type safety
- ESLint for code quality
- GitHub Actions for CI/CD
- Vercel for hosting/deployment

---

**Report Generated**: 2026-09-10  
**Next Review**: 2026-09-24  
**Status**: Ready for Development Sprint Planning
