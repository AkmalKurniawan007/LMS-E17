/**
 * Generator for Lampiran A Architecture Diagrams:
 * 1. Gambar A.1: Arsitektur LMS Lengkap (High-Level Overall Architecture)
 * 2. Gambar A.2: Arsitektur Dua Asisten dan Batas Akses (AI Assistants & Security Boundary)
 *
 * Produces crisp, publication-ready grayscale/monochrome PNG and SVG diagrams.
 */

const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

// 5x7 font data
const FONT_5X7 = {
  ' ': [0, 0, 0, 0, 0],
  '!': [0, 0, 95, 0, 0],
  '"': [0, 7, 0, 7, 0],
  '#': [20, 127, 20, 127, 20],
  '$': [36, 42, 127, 42, 18],
  '%': [35, 19, 8, 100, 98],
  '&': [54, 73, 85, 34, 80],
  "'": [0, 5, 3, 0, 0],
  '(': [0, 28, 34, 65, 0],
  ')': [0, 65, 34, 28, 0],
  '*': [20, 8, 62, 8, 20],
  '+': [8, 8, 62, 8, 8],
  ',': [0, 80, 48, 0, 0],
  '-': [8, 8, 8, 8, 8],
  '.': [0, 96, 96, 0, 0],
  '/': [32, 16, 8, 4, 2],
  '0': [62, 81, 73, 69, 62],
  '1': [0, 66, 127, 64, 0],
  '2': [66, 97, 81, 73, 70],
  '3': [33, 65, 69, 75, 49],
  '4': [24, 20, 18, 127, 16],
  '5': [39, 69, 69, 69, 57],
  '6': [60, 74, 73, 73, 48],
  '7': [1, 113, 9, 5, 3],
  '8': [54, 73, 73, 73, 54],
  '9': [6, 73, 73, 41, 30],
  ':': [0, 54, 54, 0, 0],
  ';': [0, 86, 54, 0, 0],
  '<': [8, 20, 34, 65, 0],
  '=': [20, 20, 20, 20, 20],
  '>': [0, 65, 34, 20, 8],
  '?': [2, 1, 81, 9, 6],
  '@': [50, 73, 121, 65, 62],
  'A': [126, 17, 17, 17, 126],
  'B': [127, 73, 73, 73, 54],
  'C': [62, 65, 65, 65, 34],
  'D': [127, 65, 65, 34, 28],
  'E': [127, 73, 73, 73, 65],
  'F': [127, 9, 9, 9, 1],
  'G': [62, 65, 73, 73, 58],
  'H': [127, 8, 8, 8, 127],
  'I': [0, 65, 127, 65, 0],
  'J': [32, 64, 65, 63, 1],
  'K': [127, 8, 20, 34, 65],
  'L': [127, 64, 64, 64, 64],
  'M': [127, 2, 12, 2, 127],
  'N': [127, 4, 8, 16, 127],
  'O': [62, 65, 65, 65, 62],
  'P': [127, 9, 9, 9, 6],
  'Q': [62, 65, 81, 33, 94],
  'R': [127, 9, 25, 41, 70],
  'S': [70, 73, 73, 73, 49],
  'T': [1, 1, 127, 1, 1],
  'U': [63, 64, 64, 64, 63],
  'V': [31, 32, 64, 32, 31],
  'W': [127, 32, 24, 32, 127],
  'X': [99, 20, 8, 20, 99],
  'Y': [7, 8, 112, 8, 7],
  'Z': [97, 81, 73, 69, 67],
  '[': [0, 127, 65, 65, 0],
  '\\': [2, 4, 8, 16, 32],
  ']': [0, 65, 65, 127, 0],
  '^': [4, 2, 1, 2, 4],
  '_': [64, 64, 64, 64, 64],
  '`': [0, 1, 2, 4, 0],
  'a': [32, 84, 84, 84, 120],
  'b': [127, 72, 68, 68, 56],
  'c': [56, 68, 68, 68, 32],
  'd': [56, 68, 68, 72, 127],
  'e': [56, 84, 84, 84, 24],
  'f': [8, 126, 9, 1, 2],
  'g': [24, 164, 164, 164, 124],
  'h': [127, 8, 4, 4, 120],
  'i': [0, 68, 125, 64, 0],
  'j': [32, 64, 68, 61, 0],
  'k': [127, 16, 40, 68, 0],
  'l': [0, 65, 127, 64, 0],
  'm': [124, 4, 24, 4, 120],
  'n': [124, 8, 4, 4, 120],
  'o': [56, 68, 68, 68, 56],
  'p': [252, 36, 36, 36, 24],
  'q': [24, 36, 36, 36, 252],
  'r': [124, 8, 4, 4, 8],
  's': [72, 84, 84, 84, 32],
  't': [4, 62, 68, 64, 32],
  'u': [60, 64, 64, 32, 124],
  'v': [28, 32, 64, 32, 28],
  'w': [60, 64, 48, 64, 60],
  'x': [68, 40, 16, 40, 68],
  'y': [156, 160, 160, 160, 124],
  'z': [68, 100, 84, 76, 68],
  '{': [0, 8, 54, 65, 0],
  '|': [0, 0, 127, 0, 0],
  '}': [0, 65, 54, 8, 0],
  '~': [2, 1, 2, 4, 2]
};

function createPngCanvas(w, h, bg = 255) {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = bg;
    png.data[i + 1] = bg;
    png.data[i + 2] = bg;
    png.data[i + 3] = 255;
  }
  return png;
}

function fillRect(png, x, y, w, h, color) {
  const x1 = Math.max(0, x);
  const y1 = Math.max(0, y);
  const x2 = Math.min(png.width, x + w);
  const y2 = Math.min(png.height, y + h);
  for (let py = y1; py < y2; py++) {
    for (let px = x1; px < x2; px++) {
      const idx = (png.width * py + px) << 2;
      png.data[idx] = color;
      png.data[idx + 1] = color;
      png.data[idx + 2] = color;
      png.data[idx + 3] = 255;
    }
  }
}

function strokeRect(png, x, y, w, h, thickness = 1, color = 0) {
  fillRect(png, x, y, w, thickness, color);
  fillRect(png, x, y + h - thickness, w, thickness, color);
  fillRect(png, x, y, thickness, h, color);
  fillRect(png, x + w - thickness, y, thickness, h, color);
}

function strokeDashedRect(png, x, y, w, h, dash = 8, gap = 6, thickness = 1, color = 0) {
  // top & bottom
  for (let cx = x; cx < x + w; cx += dash + gap) {
    const segW = Math.min(dash, x + w - cx);
    fillRect(png, cx, y, segW, thickness, color);
    fillRect(png, cx, y + h - thickness, segW, thickness, color);
  }
  // left & right
  for (let cy = y; cy < y + h; cy += dash + gap) {
    const segH = Math.min(dash, y + h - cy);
    fillRect(png, x, cy, thickness, segH, color);
    fillRect(png, x + w - thickness, cy, thickness, segH, color);
  }
}

function drawLine(png, x0, y0, x1, y1, thickness = 1, color = 0) {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0;
  let cy = y0;

  const half = Math.floor(thickness / 2);
  while (true) {
    for (let tx = -half; tx <= half; tx++) {
      for (let ty = -half; ty <= half; ty++) {
        const px = cx + tx;
        const py = cy + ty;
        if (px >= 0 && px < png.width && py >= 0 && py < png.height) {
          const idx = (png.width * py + px) << 2;
          png.data[idx] = color;
          png.data[idx + 1] = color;
          png.data[idx + 2] = color;
          png.data[idx + 3] = 255;
        }
      }
    }
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
}

function drawArrowDown(png, x, y, length = 30, thickness = 2, color = 40) {
  drawLine(png, x, y, x, y + length, thickness, color);
  // Arrow head
  const headSize = 8;
  for (let i = 0; i <= headSize; i++) {
    drawLine(png, x - i, y + length - headSize + i, x + i, y + length - headSize + i, 1, color);
  }
}

function drawArrowUp(png, x, y, length = 30, thickness = 2, color = 40) {
  drawLine(png, x, y, x, y - length, thickness, color);
  const headSize = 8;
  for (let i = 0; i <= headSize; i++) {
    drawLine(png, x - i, y - length + headSize - i, x + i, y - length + headSize - i, 1, color);
  }
}

function drawArrowRight(png, x, y, length = 30, thickness = 2, color = 40) {
  drawLine(png, x, y, x + length, y, thickness, color);
  const headSize = 8;
  for (let i = 0; i <= headSize; i++) {
    drawLine(png, x + length - headSize + i, y - i, x + length - headSize + i, y + i, 1, color);
  }
}

function drawArrowLeft(png, x, y, length = 30, thickness = 2, color = 40) {
  drawLine(png, x, y, x - length, y, thickness, color);
  const headSize = 8;
  for (let i = 0; i <= headSize; i++) {
    drawLine(png, x - length + headSize - i, y - i, x - length + headSize - i, y + i, 1, color);
  }
}

function drawChar(png, ch, startX, startY, scale = 1, color = 0) {
  const glyph = FONT_5X7[ch] || FONT_5X7['?'] || [0, 0, 0, 0, 0];
  for (let col = 0; col < 5; col++) {
    const bits = glyph[col];
    for (let row = 0; row < 7; row++) {
      if ((bits >> row) & 1) {
        for (let dx = 0; dx < scale; dx++) {
          for (let dy = 0; dy < scale; dy++) {
            const px = startX + col * scale + dx;
            const py = startY + row * scale + dy;
            if (px >= 0 && px < png.width && py >= 0 && py < png.height) {
              const idx = (png.width * py + px) << 2;
              png.data[idx] = color;
              png.data[idx + 1] = color;
              png.data[idx + 2] = color;
              png.data[idx + 3] = 255;
            }
          }
        }
      }
    }
  }
}

function drawText(png, text, startX, startY, scale = 2, color = 0) {
  let curX = startX;
  const str = String(text || '');
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '\n') {
      startY += 10 * scale;
      curX = startX;
      continue;
    }
    drawChar(png, c, curX, startY, scale, color);
    curX += 6 * scale;
  }
}

function drawCenteredText(png, text, centerX, startY, scale = 2, color = 0) {
  const str = String(text || '');
  const textWidth = str.length * 6 * scale;
  const startX = Math.round(centerX - textWidth / 2);
  drawText(png, str, startX, startY, scale, color);
}

function drawBoxWithHeader(png, x, y, w, h, title, sublines = [], isDashed = false, headerColor = 60) {
  // background
  fillRect(png, x, y, w, h, 255);
  // header
  fillRect(png, x, y, w, 32, headerColor);
  // border
  if (isDashed) {
    strokeDashedRect(png, x, y, w, h, 8, 5, 2, 50);
  } else {
    strokeRect(png, x, y, w, h, 2, 60);
  }
  // title text
  drawCenteredText(png, title, x + w / 2, y + 9, 2, 255);

  // sublines
  let lineY = y + 42;
  for (const line of sublines) {
    drawText(png, line, x + 12, lineY, 1, 40);
    lineY += 16;
  }
}

function drawActorBox(png, x, y, w, h, roleTitle, desc) {
  fillRect(png, x, y, w, h, 245);
  strokeRect(png, x, y, w, h, 2, 40);
  // small actor icon placeholder
  fillRect(png, x + w / 2 - 12, y + 10, 24, 24, 80);
  drawCenteredText(png, roleTitle, x + w / 2, y + 42, 2, 20);
  drawCenteredText(png, desc, x + w / 2, y + 64, 1, 80);
}

// ---------------------------------------------------------------------------
// 1. GENERATE GAMBAR A.1: ARSITEKTUR LMS LENGKAP
// ---------------------------------------------------------------------------
function generateGambarA1() {
  const W = 2200;
  const H = 1600;
  const png = createPngCanvas(W, H, 250);

  // Outer canvas border
  strokeRect(png, 4, 4, W - 8, H - 8, 3, 40);

  // Main Document Header
  fillRect(png, 6, 6, W - 12, 65, 35);
  drawCenteredText(png, 'ARSITEKTUR PRODUK LMS E17 COURSE (MENYELURUH)', W / 2, 18, 3, 255);
  drawCenteredText(png, 'Gambar A.1 Arsitektur LMS Lengkap - Topologi Lapisan Komponen & Batas Usulan Asisten AI', W / 2, 46, 2, 210);

  // ==========================================
  // LAYER 1: AKTOR PENGGUNA (Y: 90 - 190)
  // ==========================================
  fillRect(png, 20, 90, W - 40, 105, 240);
  strokeRect(png, 20, 90, W - 40, 105, 1, 160);
  drawText(png, '1. LAPISAN AKTOR PENGGUNA (ACTORS)', 32, 98, 2, 30);

  const actors = [
    { title: 'Pengunjung / Publik', desc: 'Landing Page & Verifikasi' },
    { title: 'Pembeli Terdaftar', desc: 'Kasir & Modul Mandiri' },
    { title: 'Siswa (4 Tiers)', desc: 'Kelas, Tugas, Kuis, BNSP' },
    { title: 'Mentor / Pengajar', desc: 'Sesi, Presensi & Penilaian' },
    { title: 'Administrator', desc: 'Operasional, Verifikasi & Audit' }
  ];
  const actW = 390;
  const actGap = 35;
  for (let i = 0; i < 5; i++) {
    const ax = 40 + i * (actW + actGap);
    drawActorBox(png, ax, 120, actW, 65, actors[i].title, actors[i].desc);
    // Draw connector arrow down
    drawArrowDown(png, ax + actW / 2, 185, 25, 2, 60);
  }

  // ==========================================
  // LAYER 2: PRESENTATION LAYER (Y: 225 - 530)
  // ==========================================
  fillRect(png, 20, 225, W - 40, 310, 245);
  strokeRect(png, 20, 225, W - 40, 310, 2, 80);
  fillRect(png, 20, 225, W - 40, 32, 50);
  drawText(png, '2. LAPISAN ANTARMUKA PENGGUNA (PRESENTATION LAYER - Next.js 16 Client & Server Components)', 32, 233, 2, 255);

  // Subsystem Boxes in Presentation Layer
  // 1. Portal Publik & Marketing
  drawBoxWithHeader(png, 40, 270, 480, 250, 'Portal Publik & Marketing', [
    '[EKSISTING - rute [locale]/(marketing)]',
    '- Landing Page, Kurikulum, Biaya & Detail Paket',
    '- Kasir Checkout (Pilihan Metode Transfer & Gateway)',
    '- Showcase Portofolio Publik ([username])',
    '- Laman Verifikasi Sertifikat Publik (/verify/[id])',
    '- Formulir Hubungi Kami & Lead CRM Tracking'
  ], false, 70);

  // 2. Portal Pembeli
  drawBoxWithHeader(png, 545, 270, 480, 250, 'Portal Akun Pembeli', [
    '[EKSISTING - rute pembeli/*]',
    '- Dashboard Pembeli & Ringkasan Status Transaksi',
    '- Instruksi Pembayaran (VA Duitku & Struk Transfer)',
    '- Katalog Kelas Saya & Modul Mandiri (Module Grants)',
    '- Koleksi Video Mandiri & Evaluasi Hak Akses',
    '- Riwayat Chat Percakapan (Read-Only Archive)'
  ], false, 70);

  // 3. Portal LMS Terotentikasi (Siswa, Mentor, Admin)
  drawBoxWithHeader(png, 1050, 270, 560, 250, 'Portal LMS Terotentikasi (RBAC)', [
    '[EKSISTING - rute (lms)/(dashboard)/*]',
    '- Siswa: Kelas Saya, Materi, Presensi, Kuis & Tugas, BNSP',
    '- Mentor: Kalender Sesi, Presensi Kelas, Penilaian Tugas/Proyek',
    '- Admin: Operasional Batch, Program Master, Staf & User RBAC,',
    '  Verifikasi Pembayaran Manual & Rekonsiliasi Gateway Duitku,',
    '  Laporan Pertumbuhan/Akademik, Pengaturan Bobot & Audit Log',
    '- Komunikasi: Chat Kelas/DM Realtime & Helpdesk Tiket'
  ], false, 70);

  // 4. USULAN AI: Antarmuka Asisten Cerdas
  drawBoxWithHeader(png, 1635, 270, 525, 250, 'Modul Asisten AI (Usulan)', [
    '[USULAN PENELITIAN - BELUM DIIMPLEMENTASIKAN]',
    '- Halaman Pemilih Asisten (Belajar vs Administrasi)',
    '- Dialog Chat Asisten Pembelajaran (Tutor & Abstention)',
    '- Form Penyusun Draf Kuis Otomatis Bersumber Materi',
    '- Dialog Chat Asisten Administrasi (Laporan Transaksi)',
    '- Antrean Peninjauan Manusia (Human-in-the-Loop Review)',
    '- Konfirmasi Publikasi Kuis ke Kelas & Siaran Pengumuman'
  ], true, 25);

  // Draw connectors between Layer 2 and Layer 3
  drawArrowDown(png, 280, 535, 35, 2, 60);
  drawArrowDown(png, 785, 535, 35, 2, 60);
  drawArrowDown(png, 1330, 535, 35, 2, 60);
  drawArrowDown(png, 1895, 535, 35, 2, 60);

  // ==========================================
  // LAYER 3: APPLICATION & LOGIC LAYER (Y: 580 - 930)
  // ==========================================
  fillRect(png, 20, 580, W - 40, 355, 245);
  strokeRect(png, 20, 580, W - 40, 355, 2, 80);
  fillRect(png, 20, 580, W - 40, 32, 50);
  drawText(png, '3. LAPISAN APLIKASI & LOGIKA BISNIS (APPLICATION & LOGIC LAYER - Next.js App Router & Engine)', 32, 588, 2, 255);

  // 1. Middleware & Otorisasi
  drawBoxWithHeader(png, 40, 625, 480, 295, 'Middleware & Boundary Guard', [
    '[EKSISTING - src/middleware.ts & lib/auth.server.ts]',
    '- Sesi Auth Cookie Refresh (updateSession via Supabase SSR)',
    '- Penegakan Multi-Bahasa next-intl ([locale])',
    '- Otorisasi Peran Kanonikal Admin (isAdminRole / sensitive-read)',
    '- Penegakan Hak Tier Peserta (isEnrollmentTier & hasCapability)',
    '- Proteksi API Route & Webhook Signature Verification'
  ], false, 70);

  // 2. Engine Transaksi & Pembayaran
  drawBoxWithHeader(png, 545, 625, 480, 295, 'Engine Transaksi & Kasir', [
    '[EKSISTING - src/lib/payments/* & lib/modular-checkout*]',
    '- Generator Intent Checkout & Penguncian Mutasi Pembeli',
    '- Verifikasi Struk Transfer Manual (Tolak/Konfirmasi via RPC)',
    '- Gateway Adapter Duitku: Invoicing, Status Inquiry, Reconcile',
    '- Route Handler Webhook Penerima (/api/webhooks/duitku)',
    '- Pemenuhan Pesanan Otomatis (settle_duitku_invoice_v1 RPC)'
  ], false, 70);

  // 3. Engine Akademik, Evaluasi & Kredensial
  drawBoxWithHeader(png, 1050, 625, 560, 295, 'Engine Akademik, Evaluasi & Kredensial', [
    '[EKSISTING - src/app/(lms)/.../actions.ts & lib/*]',
    '- Generator Sesi & Jadwal dari Template Kurikulum Program',
    '- Mutasi Presensi Siswa/Mentor & Pencatatan Token Kehadiran',
    '- Penilaian Tugas, Proyek Akhir & Scoring Kuis BNSP Server-Side',
    '- Generator Nomor Sertifikat Unik & Registry Revokasi',
    '- Consent Publikasi Portofolio Siswa & Moderasi Showcase Admin',
    '- Pengirim Notifikasi Email Transaksional & Daily Class Reminder'
  ], false, 70);

  // 4. Engine Asisten AI (Usulan)
  drawBoxWithHeader(png, 1635, 625, 525, 295, 'Mesin Asisten AI (Usulan)', [
    '[USULAN PENELITIAN - BELUM DIIMPLEMENTASIKAN]',
    '- Router Intent & Validasi Parameter Berstruktur (Zod Schema)',
    '- Kamus Alias Bisnis Deterministik (Mapping Istilah Pengguna)',
    '- Allowlisted Function Calling (Query SQL Agregat Read-Only)',
    '- Orchestrator RAG: Chunking & Retrieval Berizin pada Silabus',
    '- Generator Draf Paket Kuis & Draf Pengumuman Terlacak',
    '- Verifikasi Hak Akses: Penolakan Netral bagi Non-Admin'
  ], true, 25);

  // Connectors Layer 3 to Layer 4
  drawArrowDown(png, 280, 935, 35, 2, 60);
  drawArrowDown(png, 785, 935, 35, 2, 60);
  drawArrowDown(png, 1330, 935, 35, 2, 60);
  drawArrowDown(png, 1895, 935, 35, 2, 60);

  // ==========================================
  // LAYER 4: INTEGRATION & BaaS LAYER (Y: 980 - 1230)
  // ==========================================
  fillRect(png, 20, 980, W - 40, 255, 245);
  strokeRect(png, 20, 980, W - 40, 255, 2, 80);
  fillRect(png, 20, 980, W - 40, 32, 50);
  drawText(png, '4. LAPISAN INTEGRASI & LAYANAN BaaS (INTEGRATION & BACKEND-AS-A-SERVICE LAYER)', 32, 988, 2, 255);

  // 1. Supabase Auth & Realtime
  drawBoxWithHeader(png, 40, 1025, 480, 195, 'Supabase Auth & Realtime', [
    '[EKSISTING]',
    '- Autentikasi Pengguna (Email/Password, Session Cookie)',
    '- Google OAuth Callback Handler',
    '- Realtime Postgres Changes: Ruang Chat Kelas & DM',
    '- Distribusi Pesan Siaran (Broadcast) & Bell Notifikasi'
  ], false, 70);

  // 2. Supabase Storage Buckets
  drawBoxWithHeader(png, 545, 1025, 480, 195, 'Supabase Storage Buckets', [
    '[EKSISTING & USULAN]',
    '- Private: payment-proofs (Struk Transfer Pembeli)',
    '- Private: task-submissions (Berkas Dokumen Tugas Siswa)',
    '- Private: assessment-evidence (Bukti Portofolio Asesmen)',
    '- Public: certificate-pdf (Berkas Sertifikat Kelulusan)',
    '- [USULAN] Private: syllabus-docs (Rujukan Korpus RAG)'
  ], false, 70);

  // 3. Gerbang Pembayaran Duitku & SMTP
  drawBoxWithHeader(png, 1050, 1025, 560, 195, 'Eksternal: Duitku & Email SMTP', [
    '[EKSISTING]',
    '- Duitku Payment Gateway API (Virtual Account & QRIS)',
    '- Validasi Hash HMAC-SHA256 & Inquiry Status Server',
    '- SMTP Nodemailer: Pengingat Kelas Harian & Notifikasi Akun',
    '- Penanganan Kegagalan: Fail-Closed & Logging Simulasi'
  ], false, 70);

  // 4. Eksternal: LLM & Embedding API
  drawBoxWithHeader(png, 1635, 1025, 525, 195, 'Penyedia Model AI (Usulan)', [
    '[USULAN PENELITIAN - BELUM DIIMPLEMENTASIKAN]',
    '- LLM Inference Provider (Ekstraksi Entitas & Sintesis Jawaban)',
    '- Embedding Inference Provider (Representasi Vektor Korpus)',
    '- Vector Database / pgvector Index (Pencarian Kemiripan Semantik)',
    '- Batas Keamanan: Model TIDAK memegang kredensial DB langsung'
  ], true, 25);

  // Connectors Layer 4 to Layer 5
  drawArrowDown(png, 280, 1235, 30, 2, 60);
  drawArrowDown(png, 785, 1235, 30, 2, 60);
  drawArrowDown(png, 1330, 1235, 30, 2, 60);
  drawArrowDown(png, 1895, 1235, 30, 2, 60);

  // ==========================================
  // LAYER 5: DATA & PERSISTENCE LAYER (Y: 1275 - 1525)
  // ==========================================
  fillRect(png, 20, 1275, W - 40, 250, 245);
  strokeRect(png, 20, 1275, W - 40, 250, 2, 80);
  fillRect(png, 20, 1275, W - 40, 32, 50);
  drawText(png, '5. LAPISAN BASIS DATA & PERSISTENSI (POSTGRESQL MANAGED BY SUPABASE - Relasi, RLS & RPC)', 32, 1283, 2, 255);

  // 1. Relasi Akun, Kelas & Kurikulum
  drawBoxWithHeader(png, 40, 1320, 480, 190, 'Tabel Identitas & Kelas (Eksisting)', [
    '- users, enrollments (tier kanonikal), batch_mentors',
    '- programs, batches, program_sessions, sessions',
    '- session_unlocks, program_templates',
    '- Seluruh 46 tabel public dilindungi Row Level Security (RLS)',
    '- Service-Role bypass hanya pada boundary terisolasi ketat'
  ], false, 70);

  // 2. Relasi Pembelajaran, Evaluasi & Kredensial
  drawBoxWithHeader(png, 545, 1320, 480, 190, 'Tabel Evaluasi & Kredensial (Eksisting)', [
    '- materials, material_progress, tasks, submissions',
    '- quizzes, questions, quiz_attempts, manual_grades',
    '- attendances, attendance_tokens, bnsp_progress',
    '- certificates, portfolios, portfolio_projects, consents',
    '- Prosedur RPC: generate_certificate_number, sync triggers'
  ], false, 70);

  // 3. Relasi Transaksi & Pemasaran
  drawBoxWithHeader(png, 1050, 1320, 560, 190, 'Tabel Transaksi & Pemasaran (Eksisting)', [
    '- marketing_programs, marketing_leads, page_views',
    '- checkout_orders, module_access_grants, video_access',
    '- payment_invoices, payment_accounts (Bank & Gateway)',
    '- Prosedur RPC Otoritatif: settle_duitku_invoice_v1,',
    '  confirm_checkout_order, lock_checkout_buyer_v1'
  ], false, 70);

  // 4. Objek Data Asisten AI (Usulan)
  drawBoxWithHeader(png, 1635, 1320, 525, 190, 'Tabel Asisten AI (Usulan Tambahan)', [
    '[USULAN PENELITIAN - BELUM DIIMPLEMENTASIKAN]',
    '- assistant_logs (Audit Kueri AI, Parameter & Waktu Eksekusi)',
    '- knowledge_chunks (Pecahan Teks Silabus & Vektor Embedding)',
    '- quiz_question_sources (Keterlacakan Draf Soal ke Rujukan Materi)',
    '- Batas Keamanan: TIDAK ADA akses tulis langsung dari model ke data'
  ], true, 25);

  // ==========================================
  // FOOTER & LEGENDA (Y: 1540 - 1590)
  // ==========================================
  fillRect(png, 20, 1535, W - 40, 55, 230);
  strokeRect(png, 20, 1535, W - 40, 55, 1, 140);

  drawText(png, 'LEGENDA ARSITEKTUR:', 35, 1555, 2, 20);

  // Solid box legend
  fillRect(png, 320, 1547, 30, 24, 255);
  strokeRect(png, 320, 1547, 30, 24, 2, 60);
  drawText(png, 'Komponen Eksisting (Terpasang / Source Tersedia)', 360, 1555, 1, 40);

  // Dashed box legend
  fillRect(png, 900, 1547, 30, 24, 255);
  strokeDashedRect(png, 900, 1547, 30, 24, 5, 4, 2, 30);
  drawText(png, 'Komponen Usulan Penelitian TA (Belum Diimplementasikan)', 940, 1555, 1, 40);

  // Arrow legend
  drawLine(png, 1520, 1560, 1560, 1560, 2, 50);
  drawArrowRight(png, 1550, 1560, 15, 2, 50);
  drawText(png, 'Aliran Pemanggilan & Kontrak Data Antar-Lapisan (Fail-Closed)', 1580, 1555, 1, 40);

  return png;
}

// ---------------------------------------------------------------------------
// 2. GENERATE GAMBAR A.2: ARSITEKTUR DUA ASISTEN DAN BATAS AKSES
// ---------------------------------------------------------------------------
function generateGambarA2() {
  const W = 2200;
  const H = 1500;
  const png = createPngCanvas(W, H, 250);

  // Canvas border
  strokeRect(png, 4, 4, W - 8, H - 8, 3, 40);

  // Document Header
  fillRect(png, 6, 6, W - 12, 65, 35);
  drawCenteredText(png, 'ARSITEKTUR DUA ASISTEN FUNGSIONAL & BATAS OTORISASI DATA', W / 2, 18, 3, 255);
  drawCenteredText(png, 'Gambar A.2 Arsitektur Dua Asisten dan Batas Akses - Pemisahan Konteks RAG, Function Calling, dan Persetujuan Manusia', W / 2, 46, 2, 210);

  // Subtitle banner: USULAN
  fillRect(png, 20, 80, W - 40, 36, 20);
  drawCenteredText(png, 'STATUS SELURUH KOMPONEN PADA GAMBAR INI: USULAN PENELITIAN TUGAS AKHIR — BELUM DIIMPLEMENTASIKAN DI RUNTIME', W / 2, 90, 2, 255);

  // ========================================================
  // LEFT COLUMN: KONTEKS ASISTEN PEMBELAJARAN (X: 30 - 1080)
  // ========================================================
  const leftX = 30;
  const colW = 1050;
  fillRect(png, leftX, 130, colW, 1260, 245);
  strokeDashedRect(png, leftX, 130, colW, 1260, 10, 6, 2, 40);
  fillRect(png, leftX, 130, colW, 40, 60);
  drawCenteredText(png, 'KONTEKS 1: ASISTEN PEMBELAJARAN (TUTOR & DRAF KUIS SISWA/MENTOR)', leftX + colW / 2, 142, 2, 255);

  // Actors inside Context 1
  drawActorBox(png, leftX + 40, 190, 460, 70, 'Siswa (Learner)', 'Bertanya konsep materi & klarifikasi pemahaman');
  drawActorBox(png, leftX + 540, 190, 460, 70, 'Mentor (Instructor)', 'Meminta draf paket soal kuis dari modul ajar');

  drawArrowDown(png, leftX + 270, 265, 30, 2, 50);
  drawArrowDown(png, leftX + 770, 265, 30, 2, 50);

  // Pipeline 1A: Tutor Siswa (RAG Berizin)
  drawBoxWithHeader(png, leftX + 30, 305, 480, 410, 'Alur Tutor Belajar Berizin (RAG)', [
    '1. Input: Pertanyaan konsep materi via antarmuka obrolan',
    '2. Pemeriksaan Hak Akses Siswa:',
    '   - Verifikasi enrollment siswa aktif pada batch terkait',
    '   - Tolak kueri jika materi di luar silabus kelas yang dibeli',
    '3. Embedding & Retrieval Semantik:',
    '   - Ekstraksi vektor kueri melalui Embedding Model',
    '   - Pencarian kemiripan pada pecahan korpus materi ajar',
    '   - Ambil potongan teks silabus yang terotorisasi',
    '4. Sintesis Jawaban dengan Atribusi Sumber:',
    '   - Prompt terstruktur mengikat konteks materi ajar',
    '   - LLM merumuskan penjelasan ramah pembelajar',
    '   - Setiap poin jawaban memuat rujukan bab & materi',
    '5. Mekanisme Abstention (Penolakan Aman):',
    '   - Jika materi tidak ditemukan di silabus -> Sistem',
    '     menyatakan tidak memiliki data, tidak berhalusinasi'
  ], true, 70);

  // Pipeline 1B: Generator Draf Kuis Mentor
  drawBoxWithHeader(png, leftX + 530, 305, 480, 410, 'Alur Penyusun Draf Kuis Mentor', [
    '1. Input: Pemilihan berkas materi modul & jumlah soal',
    '2. Ekstraksi Konsep & Parameter Kuis:',
    '   - Pemilihan tingkat kesulitan (Mudah, Sedang, Sulit)',
    '   - Pengambilan materi sumber terverifikasi dari modul',
    '3. Generasi Calon Paket Soal (LLM):',
    '   - Pembuatan pertanyaan pilihan ganda & kunci jawaban',
    '   - Penyusunan penjelasan pembuktian jawaban benar',
    '4. Penyimpanan Berstatus DRAF PRIVAT:',
    '   - Disimpan ke tabel quiz_question_sources',
    '   - Status: DRAFT_BELUM_PUBLISH',
    '   - Siswa TIDAK DAPAT melihat atau mengakses kuis',
    '5. Keterlacakan Sumber Soal:',
    '   - Setiap soal menautkan ID modul & baris materi rujukan'
  ], true, 70);

  // Human in the loop for quiz
  drawArrowDown(png, leftX + 770, 720, 35, 2, 50);
  drawBoxWithHeader(png, leftX + 30, 765, 980, 260, 'Gerbang Peninjauan Manusia (Human-in-the-Loop Review Kuis)', [
    'STATUS KRUSIAL: KUIS AI TIDAK BOLEH TERBIT SECARA OTOMATIS KE KELAS SISWA',
    '1. Antrean Review Mentor: Mentor membuka antarmuka telaah draf paket soal kuis (Gambar G.16-01)',
    '2. Pemeriksaan Kunci & Redaksi: Mentor memeriksa kebenaran kunci jawaban, distractor, dan relevansi kurikulum',
    '3. Tindakan Evaluator Manusia: Mentor dapat menyunting kalimat soal, meminta revisi versi baru, atau menyetujui',
    '4. Tindakan Publikasi Eksplisit: Kuis baru resmi aktif setelah mentor menekan [Publikasikan Kuis ke Kelas]',
    '5. Konversi ke Kuis LMS: Soal yang disetujui dimigrasikan ke tabel quizzes & questions eksisting LMS E17'
  ], true, 30);

  // Result box Context 1
  drawArrowDown(png, leftX + 520, 1030, 30, 2, 50);
  drawBoxWithHeader(png, leftX + 30, 1070, 980, 290, 'Keluaran Konteks Pembelajaran pada LMS Eksisting', [
    '- Siswa memperoleh jawaban bimbingan belajar berbasis referensi modul ajar resmi LMS',
    '- Integritas akademik terjaga melalui abstention (tidak ada jawaban halusinasi di luar materi)',
    '- Paket kuis kelas yang diujikan kepada siswa 100% merupakan hasil kurasi & persetujuan mentor manusia',
    '- Seluruh pengerjaan kuis siswa tetap dievaluasi secara tertutup di sisi server (mencegah manipulasi nilai)',
    '- Riwayat percakapan tutor dicatat dalam assistant_logs untuk kebutuhan audit pedagogis'
  ], false, 60);

  // ========================================================
  // RIGHT COLUMN: KONTEKS ASISTEN ADMINISTRASI (X: 1110 - 2170)
  // ========================================================
  const rightX = 1110;
  fillRect(png, rightX, 130, colW, 1260, 245);
  strokeDashedRect(png, rightX, 130, colW, 1260, 10, 6, 2, 40);
  fillRect(png, rightX, 130, colW, 40, 60);
  drawCenteredText(png, 'KONTEKS 2: ASISTEN ADMINISTRASI (PELAPORAN TRANSAKSI & DRAF PENGUMUMAN)', rightX + colW / 2, 142, 2, 255);

  // Actors inside Context 2
  drawActorBox(png, rightX + 40, 190, 460, 70, 'Administrator Operasional', 'Meminta laporan transaksi & ringkasan omzet');
  drawActorBox(png, rightX + 540, 190, 460, 70, 'Staf Administrasi', 'Menyusun draf pengumuman siaran resmi kelas');

  drawArrowDown(png, rightX + 270, 265, 30, 2, 50);
  drawArrowDown(png, rightX + 770, 265, 30, 2, 50);

  // Pipeline 2A: Pelaporan Transaksi Berizin (Deterministic Function Calling)
  drawBoxWithHeader(png, rightX + 30, 305, 480, 410, 'Pelaporan Transaksi (Allowlisted SQL)', [
    '1. Input: Kueri bahasa alami (contoh: "Total transaksi Web?")',
    '2. Gerbang Otorisasi Ketat (Fail-Closed):',
    '   - Verifikasi peran Admin kanonikal (app_is_admin)',
    '   - JIKA dipanggil Siswa/Mentor -> AKSES DITOLAK NETRAL',
    '3. Router Intent & Kamus Alias (Zod Schema):',
    '   - Ekstraksi parameter: rentang tanggal, program, status',
    '   - Kamus alias memetakan istilah non-teknis ke kode kanonik',
    '4. Pemanggilan Fungsi Terdaftar (Allowlisted Function):',
    '   - TIDAK ADA text-to-SQL bebas (mencegah SQL Injection)',
    '   - Sistem hanya memanggil fungsi pelaporan agregat terdaftar',
    '   - Kueri SQL deterministik dieksekusi di database server',
    '5. Sintesis Jawaban & Atribusi Sumber:',
    '   - Menampilkan angka agregat (Total Omzet, N Transaksi)',
    '   - Menyertakan rujukan tabel (payment_invoices / orders)'
  ], true, 70);

  // Pipeline 2B: Generator Draf Pengumuman
  drawBoxWithHeader(png, rightX + 530, 305, 480, 410, 'Penyusun Draf Pengumuman Siaran', [
    '1. Input: Target audiens (Semua/Batch) & poin informasi',
    '2. Perumusan Draf Pesan Siaran (LLM):',
    '   - Penyusunan kalimat pengumuman formal, jelas & sopan',
    '   - Penyesuaian variabel dinamis ([Nama Batch], tanggal)',
    '3. Penyimpanan Berstatus DRAF PRIVAT:',
    '   - Disimpan sementara sebagai usulan pengumuman',
    '   - Sistem TIDAK mengirimkan email atau notifikasi',
    '4. Penegakan Batasan Komunikasi:',
    '   - Pengumuman tidak boleh disiarkan langsung oleh AI',
    '   - Mencegah spam dan penyebaran misinformasi siaran',
    '5. Keterlacakan Pembuat:',
    '   - Mencatat admin penanggung jawab draf pesan'
  ], true, 70);

  // Human in the loop for announcement
  drawArrowDown(png, rightX + 770, 720, 35, 2, 50);
  drawBoxWithHeader(png, rightX + 30, 765, 980, 260, 'Gerbang Peninjauan & Persetujuan Siaran Pengumuman', [
    'STATUS KRUSIAL: PENGUMUMAN AI TIDAK DAPAT TERKIRIM TANPA PERSETUJUAN EKSPLISIT MANUSIA',
    '1. Pratinjau Tampilan Admin: Admin memeriksa redaksi pengumuman pada tampilan in-app & email (Gambar G.17-02)',
    '2. Verifikasi Sasaran: Admin memverifikasi daftar penerima (jumlah peserta aktif pada batch sasaran)',
    '3. Penyuntingan Kalimat: Admin dapat menyempurnakan teks, tanggal sesi meeting, atau tautan pengumuman',
    '4. Tindakan Persetujuan Otoritatif: Pengiriman hanya dieksekusi saat admin menekan [Setujui & Kirim Pengumuman]',
    '5. Integrasi ke LMS Eksisting: Pesan resmi disisipkan ke tabel broadcasts dan didistribusikan via In-App / SMTP'
  ], true, 30);

  // Result box Context 2
  drawArrowDown(png, rightX + 520, 1030, 30, 2, 50);
  drawBoxWithHeader(png, rightX + 30, 1070, 980, 290, 'Keluaran Konteks Administrasi pada LMS Eksisting', [
    '- Administrator memperoleh jawaban laporan transaksi instan dengan akurasi matematis 100% deterministik',
    '- Data keuangan aman: tidak ada celah kebocoran data transaksi kepada siswa atau mentor non-admin',
    '- Seluruh kueri laporan tercatat lengkap pada audit log sistem untuk kepatuhan tata kelola data',
    '- Siaran pengumuman ke seluruh kelas terjamin akurat dan sepenuhnya disetujui otoritas pengelola',
    '- Model AI berposisi sebagai asisten analis dan perumus draf, BUKAN pengambil keputusan operasional'
  ], false, 60);

  // Bottom Legend
  fillRect(png, 20, 1410, W - 40, 75, 230);
  strokeRect(png, 20, 1410, W - 40, 75, 1, 140);
  drawText(png, 'PRINSIP KEAMANAN & BATAS INTEGRASI DUA ASISTEN:', 35, 1425, 2, 20);
  drawText(png, '1. Isolasi Konteks: Data keuangan admin tidak pernah memasuki konteks belajar siswa/mentor.', 35, 1450, 1, 40);
  drawText(png, '2. Allowlisted Execution: Tidak ada eksekusi SQL bebas; laporan agregat dieksekusi melalui fungsi server terdaftar.', 35, 1466, 1, 40);
  drawText(png, '3. Human-in-the-Loop: Kuis dan pengumuman wajib diverifikasi dan disetujui secara sadar oleh manusia sebelum aktif.', 1050, 1450, 1, 40);
  drawText(png, '4. Zero Direct DB Credential: Model AI tidak memegang kredensial koneksi basis data maupun hak mutasi langsung.', 1050, 1466, 1, 40);

  return png;
}

// ---------------------------------------------------------------------------
// 3. SVG EXPORT HELPERS (FOR VECTOR SHARPNESS)
// ---------------------------------------------------------------------------
function generateGambarA1Svg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="2200" height="1600" viewBox="0 0 2200 1600">
  <defs>
    <style>
      .bg { fill: #f8fafc; }
      .border { stroke: #334155; stroke-width: 3; fill: none; }
      .header-bg { fill: #0f172a; }
      .layer-header-bg { fill: #1e293b; }
      .layer-bg { fill: #ffffff; stroke: #64748b; stroke-width: 2; }
      .box-bg { fill: #ffffff; stroke: #475569; stroke-width: 2; }
      .box-dashed { fill: #ffffff; stroke: #334155; stroke-width: 2; stroke-dasharray: 8,5; }
      .box-header { fill: #334155; }
      .box-header-ai { fill: #0f172a; }
      .text-white { font-family: 'Times New Roman', serif; fill: #ffffff; font-weight: bold; }
      .text-title { font-family: 'Times New Roman', serif; fill: #ffffff; font-size: 26px; font-weight: bold; text-anchor: middle; }
      .text-sub { font-family: 'Times New Roman', serif; fill: #cbd5e1; font-size: 18px; text-anchor: middle; }
      .layer-title { font-family: 'Times New Roman', serif; fill: #ffffff; font-size: 18px; font-weight: bold; }
      .box-title { font-family: 'Times New Roman', serif; fill: #ffffff; font-size: 16px; font-weight: bold; text-anchor: middle; }
      .item-text { font-family: 'Times New Roman', serif; fill: #1e293b; font-size: 14px; }
      .badge-ai { font-family: 'Times New Roman', serif; fill: #0f172a; font-size: 13px; font-weight: bold; }
      .actor-box { fill: #f1f5f9; stroke: #334155; stroke-width: 2; }
      .actor-title { font-family: 'Times New Roman', serif; fill: #0f172a; font-size: 17px; font-weight: bold; text-anchor: middle; }
      .actor-desc { font-family: 'Times New Roman', serif; fill: #475569; font-size: 13px; text-anchor: middle; }
      .arrow { stroke: #334155; stroke-width: 2.5; marker-end: url(#arrowhead); }
    </style>
    <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="#334155" />
    </marker>
  </defs>

  <!-- Background & Border -->
  <rect width="2200" height="1600" class="bg" />
  <rect x="6" y="6" width="2188" height="1588" class="border" />

  <!-- Title Header -->
  <rect x="10" y="10" width="2180" height="65" class="header-bg" />
  <text x="1100" y="38" class="text-title">ARSITEKTUR PRODUK LMS E17 COURSE (MENYELURUH)</text>
  <text x="1100" y="62" class="text-sub">Gambar A.1 Arsitektur LMS Lengkap - Topologi Lapisan Komponen &amp; Batas Usulan Asisten AI</text>

  <!-- Layer 1: Actors -->
  <rect x="25" y="90" width="2150" height="105" class="layer-bg" />
  <rect x="25" y="90" width="2150" height="28" class="layer-header-bg" />
  <text x="40" y="110" class="layer-title">1. LAPISAN AKTOR PENGGUNA (ACTORS)</text>

  <!-- Actors -->
  <g transform="translate(45, 125)"><rect width="390" height="60" class="actor-box" rx="6"/><text x="195" y="28" class="actor-title">Pengunjung / Publik</text><text x="195" y="48" class="actor-desc">Landing Page &amp; Verifikasi Sertifikat</text></g>
  <g transform="translate(475, 125)"><rect width="390" height="60" class="actor-box" rx="6"/><text x="195" y="28" class="actor-title">Pembeli Terdaftar</text><text x="195" y="48" class="actor-desc">Kasir Checkout &amp; Modul Mandiri</text></g>
  <g transform="translate(905, 125)"><rect width="390" height="60" class="actor-box" rx="6"/><text x="195" y="28" class="actor-title">Siswa (4 Tiers)</text><text x="195" y="48" class="actor-desc">Kelas LMS, Tugas, Kuis &amp; BNSP</text></g>
  <g transform="translate(1335, 125)"><rect width="390" height="60" class="actor-box" rx="6"/><text x="195" y="28" class="actor-title">Mentor / Pengajar</text><text x="195" y="48" class="actor-desc">Sesi, Presensi &amp; Evaluasi Tugas</text></g>
  <g transform="translate(1765, 125)"><rect width="390" height="60" class="actor-box" rx="6"/><text x="195" y="28" class="actor-title">Administrator</text><text x="195" y="48" class="actor-desc">Operasional, Verifikasi &amp; Audit</text></g>

  <!-- Arrows 1 -> 2 -->
  <line x1="240" y1="185" x2="240" y2="225" class="arrow" />
  <line x1="670" y1="185" x2="670" y2="225" class="arrow" />
  <line x1="1100" y1="185" x2="1100" y2="225" class="arrow" />
  <line x1="1530" y1="185" x2="1530" y2="225" class="arrow" />
  <line x1="1960" y1="185" x2="1960" y2="225" class="arrow" />

  <!-- Layer 2: Presentation -->
  <rect x="25" y="225" width="2150" height="310" class="layer-bg" />
  <rect x="25" y="225" width="2150" height="32" class="layer-header-bg" />
  <text x="40" y="247" class="layer-title">2. LAPISAN ANTARMUKA PENGGUNA (PRESENTATION LAYER - Next.js 16 App Router Client &amp; Server Components)</text>

  <!-- Boxes in Presentation Layer -->
  <g transform="translate(45, 270)">
    <rect width="480" height="250" class="box-bg" rx="4"/>
    <rect width="480" height="32" class="box-header" rx="4"/>
    <text x="240" y="22" class="box-title">Portal Publik &amp; Marketing</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING - rute [locale]/(marketing)]</text>
    <text x="16" y="82" class="item-text">• Landing Page, Katalog Program &amp; Silabus</text>
    <text x="16" y="106" class="item-text">• Kasir Checkout (Transfer Manual &amp; Duitku Gateway)</text>
    <text x="16" y="130" class="item-text">• Halaman Verifikasi Pembayaran &amp; Bukti Transfer</text>
    <text x="16" y="154" class="item-text">• Showcase Portofolio Siswa Publik ([username])</text>
    <text x="16" y="178" class="item-text">• Laman Verifikasi Keabsahan Sertifikat Publik (/verify/[id])</text>
    <text x="16" y="202" class="item-text">• Pelacakan Leads CRM &amp; Perekam Kunjungan Web</text>
  </g>

  <g transform="translate(545, 270)">
    <rect width="480" height="250" class="box-bg" rx="4"/>
    <rect width="480" height="32" class="box-header" rx="4"/>
    <text x="240" y="22" class="box-title">Portal Akun Pembeli</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING - rute pembeli/*]</text>
    <text x="16" y="82" class="item-text">• Dashboard Pembeli &amp; Ringkasan Status Transaksi</text>
    <text x="16" y="106" class="item-text">• Instruksi Bayar (Virtual Account Duitku &amp; QRIS)</text>
    <text x="16" y="130" class="item-text">• Akses Modul Mandiri (Module Access Grants)</text>
    <text x="16" y="154" class="item-text">• Koleksi Video Pembelajaran Mandiri (Video Access)</text>
    <text x="16" y="178" class="item-text">• Riwayat Percakapan Obrolan (Read-Only Split Chat)</text>
    <text x="16" y="202" class="item-text">• Pengaturan Profil &amp; Consent Portofolio Pembeli</text>
  </g>

  <g transform="translate(1045, 270)">
    <rect width="560" height="250" class="box-bg" rx="4"/>
    <rect width="560" height="32" class="box-header" rx="4"/>
    <text x="280" y="22" class="box-title">Portal LMS Terotentikasi (RBAC)</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING - rute (lms)/(dashboard)/*]</text>
    <text x="16" y="82" class="item-text">• Siswa: Kelas Saya, Viewer Materi, Presensi Mandiri, Tugas &amp; Kuis</text>
    <text x="16" y="106" class="item-text">• Siswa: Uji Kompetensi BNSP Internal, Sertifikat &amp; Portofolio</text>
    <text x="16" y="130" class="item-text">• Mentor: Kalender Sesi, Presensi Kelas, Penilaian Tugas &amp; Capstone</text>
    <text x="16" y="154" class="item-text">• Mentor: Evaluasi Portofolio Siswa &amp; Asesmen BNSP</text>
    <text x="16" y="178" class="item-text">• Admin: CRUD Batch/Program Master, Staf &amp; User Management,</text>
    <text x="16" y="202" class="item-text">  Verifikasi Bukti Transfer &amp; Rekonsiliasi Gateway, Pengaturan &amp; Audit</text>
    <text x="16" y="226" class="item-text">• Komunikasi: Chat Kelas/DM Realtime &amp; Helpdesk Tiket Bantuan</text>
  </g>

  <g transform="translate(1625, 270)">
    <rect width="530" height="250" class="box-dashed" rx="4"/>
    <rect width="530" height="32" class="box-header-ai" rx="4"/>
    <text x="265" y="22" class="box-title">Modul Antarmuka Asisten AI (Usulan)</text>
    <text x="16" y="58" class="badge-ai">[USULAN PENELITIAN TA - BELUM DIIMPLEMENTASIKAN]</text>
    <text x="16" y="82" class="item-text">• Halaman Pemilih Asisten (Belajar vs Administrasi)</text>
    <text x="16" y="106" class="item-text">• Dialog Asisten Belajar: Tutor Silabus &amp; Abstention</text>
    <text x="16" y="130" class="item-text">• Form Generator Draf Paket Soal Kuis dari Modul Ajar</text>
    <text x="16" y="154" class="item-text">• Dialog Asisten Administrasi: Pelaporan Transaksi Berizin</text>
    <text x="16" y="178" class="item-text">• Antrean Peninjauan Manusia (Human-in-the-Loop Review)</text>
    <text x="16" y="202" class="item-text">• Persetujuan Publikasi Kuis ke Siswa &amp; Draf Siaran Broadcast</text>
  </g>

  <!-- Arrows 2 -> 3 -->
  <line x1="285" y1="520" x2="285" y2="580" class="arrow" />
  <line x1="785" y1="520" x2="785" y2="580" class="arrow" />
  <line x1="1325" y1="520" x2="1325" y2="580" class="arrow" />
  <line x1="1890" y1="520" x2="1890" y2="580" class="arrow" />

  <!-- Layer 3: Application & Logic -->
  <rect x="25" y="580" width="2150" height="355" class="layer-bg" />
  <rect x="25" y="580" width="2150" height="32" class="layer-header-bg" />
  <text x="40" y="602" class="layer-title">3. LAPISAN APLIKASI &amp; LOGIKA BISNIS (APPLICATION &amp; LOGIC LAYER - Next.js App Router &amp; Server Actions)</text>

  <!-- Boxes in Logic Layer -->
  <g transform="translate(45, 625)">
    <rect width="480" height="295" class="box-bg" rx="4"/>
    <rect width="480" height="32" class="box-header" rx="4"/>
    <text x="240" y="22" class="box-title">Middleware &amp; Boundary Guard</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING - src/middleware.ts &amp; lib/auth.server.ts]</text>
    <text x="16" y="82" class="item-text">• Refresh Sesi Auth Cookie (Supabase SSR updateSession)</text>
    <text x="16" y="106" class="item-text">• Penegakan Multi-Bahasa next-intl ([locale])</text>
    <text x="16" y="130" class="item-text">• Otorisasi Peran Kanonikal Admin (isAdminRole / sensitive-read)</text>
    <text x="16" y="154" class="item-text">• Penegakan Hak Tier Peserta (isEnrollmentTier &amp; hasCapability)</text>
    <text x="16" y="178" class="item-text">• Proteksi API Route &amp; Webhook Signature HMAC-SHA256</text>
    <text x="16" y="202" class="item-text">• Pemulihan Kata Sandi Mandiri (Token Kedaluwarsa Ketat)</text>
  </g>

  <g transform="translate(545, 625)">
    <rect width="480" height="295" class="box-bg" rx="4"/>
    <rect width="480" height="32" class="box-header" rx="4"/>
    <text x="240" y="22" class="box-title">Engine Transaksi &amp; Kasir</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING - src/lib/payments/* &amp; modular-checkout*]</text>
    <text x="16" y="82" class="item-text">• Generator Intent Checkout &amp; Mutasi Pembeli Terkunci</text>
    <text x="16" y="106" class="item-text">• Verifikasi Struk Transfer Manual (Konfirmasi/Tolak via RPC)</text>
    <text x="16" y="130" class="item-text">• Gateway Adapter Duitku: Invoicing, Status Check, Reconcile</text>
    <text x="16" y="154" class="item-text">• Route Handler Webhook Penerima (/api/webhooks/duitku)</text>
    <text x="16" y="178" class="item-text">• Pemenuhan Pesanan Otomatis (settle_duitku_invoice_v1 RPC)</text>
    <text x="16" y="202" class="item-text">• Penanganan Status Review &amp; Sinkronisasi Hak Modul</text>
  </g>

  <g transform="translate(1045, 625)">
    <rect width="560" height="295" class="box-bg" rx="4"/>
    <rect width="560" height="32" class="box-header" rx="4"/>
    <text x="280" y="22" class="box-title">Engine Akademik, Evaluasi &amp; Kredensial</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING - src/app/(lms)/.../actions.ts &amp; lib/*]</text>
    <text x="16" y="82" class="item-text">• Generator Sesi &amp; Jadwal Batch dari Template Kurikulum Master</text>
    <text x="16" y="106" class="item-text">• Mutasi Presensi Siswa/Mentor &amp; Token Kehadiran Sesi</text>
    <text x="16" y="130" class="item-text">• Penilaian Tugas, Proyek Akhir &amp; Server-Side Scoring Kuis BNSP</text>
    <text x="16" y="154" class="item-text">• Generator Nomor Sertifikat Unik &amp; Registry Revokasi Otoritatif</text>
    <text x="16" y="178" class="item-text">• Consent Publikasi Portofolio Siswa &amp; Moderasi Showcase Admin</text>
    <text x="16" y="202" class="item-text">• Pengirim Notifikasi Email Transaksional &amp; Daily Class Reminder Cron</text>
  </g>

  <g transform="translate(1625, 625)">
    <rect width="530" height="295" class="box-dashed" rx="4"/>
    <rect width="530" height="32" class="box-header-ai" rx="4"/>
    <text x="265" y="22" class="box-title">Mesin Asisten AI (Usulan)</text>
    <text x="16" y="58" class="badge-ai">[USULAN PENELITIAN TA - BELUM DIIMPLEMENTASIKAN]</text>
    <text x="16" y="82" class="item-text">• Router Intent &amp; Validasi Parameter Berstruktur (Zod Schema)</text>
    <text x="16" y="106" class="item-text">• Kamus Alias Bisnis Deterministik (Mapping Istilah Pengguna)</text>
    <text x="16" y="130" class="item-text">• Allowlisted Function Calling (Query SQL Agregat Read-Only)</text>
    <text x="16" y="154" class="item-text">• Orchestrator RAG: Chunking &amp; Retrieval Berizin pada Silabus</text>
    <text x="16" y="178" class="item-text">• Generator Draf Paket Kuis &amp; Draf Pengumuman Terlacak</text>
    <text x="16" y="202" class="item-text">• Verifikasi Wewenang: Penolakan Netral bagi Non-Admin</text>
  </g>

  <!-- Arrows 3 -> 4 -->
  <line x1="285" y1="935" x2="285" y2="980" class="arrow" />
  <line x1="785" y1="935" x2="785" y2="980" class="arrow" />
  <line x1="1325" y1="935" x2="1325" y2="980" class="arrow" />
  <line x1="1890" y1="935" x2="1890" y2="980" class="arrow" />

  <!-- Layer 4: Integration & BaaS -->
  <rect x="25" y="980" width="2150" height="255" class="layer-bg" />
  <rect x="25" y="980" width="2150" height="32" class="layer-header-bg" />
  <text x="40" y="1002" class="layer-title">4. LAPISAN INTEGRASI &amp; LAYANAN BaaS (INTEGRATION &amp; BACKEND-AS-A-SERVICE LAYER)</text>

  <!-- Boxes in BaaS Layer -->
  <g transform="translate(45, 1025)">
    <rect width="480" height="195" class="box-bg" rx="4"/>
    <rect width="480" height="32" class="box-header" rx="4"/>
    <text x="240" y="22" class="box-title">Supabase Auth &amp; Realtime</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING]</text>
    <text x="16" y="82" class="item-text">• Autentikasi Pengguna (Email/Password, JWT Cookie)</text>
    <text x="16" y="106" class="item-text">• Google OAuth Redirect Handler &amp; Session Exchange</text>
    <text x="16" y="130" class="item-text">• Realtime Postgres Changes: Ruang Chat Kelas &amp; DM</text>
    <text x="16" y="154" class="item-text">• Distribusi Pesan Siaran (Broadcast) &amp; Lonceng Notifikasi</text>
  </g>

  <g transform="translate(545, 1025)">
    <rect width="480" height="195" class="box-bg" rx="4"/>
    <rect width="480" height="32" class="box-header" rx="4"/>
    <text x="240" y="22" class="box-title">Supabase Storage Buckets</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING &amp; USULAN]</text>
    <text x="16" y="82" class="item-text">• Private: payment-proofs (Struk Transfer Pembeli)</text>
    <text x="16" y="106" class="item-text">• Private: task-submissions (Berkas Dokumen Tugas Siswa)</text>
    <text x="16" y="130" class="item-text">• Private: assessment-evidence (Bukti Portofolio Asesmen)</text>
    <text x="16" y="154" class="item-text">• Public: certificate-pdf (Berkas Sertifikat Kelulusan)</text>
    <text x="16" y="178" class="item-text">• [USULAN] Private: syllabus-docs (Rujukan Korpus RAG)</text>
  </g>

  <g transform="translate(1045, 1025)">
    <rect width="560" height="195" class="box-bg" rx="4"/>
    <rect width="560" height="32" class="box-header" rx="4"/>
    <text x="280" y="22" class="box-title">Eksternal: Duitku &amp; Email SMTP</text>
    <text x="16" y="58" class="badge-ai">[EKSISTING]</text>
    <text x="16" y="82" class="item-text">• Duitku Payment Gateway API (Virtual Account &amp; QRIS)</text>
    <text x="16" y="106" class="item-text">• Validasi Hash HMAC-SHA256 &amp; Inquiry Status Server</text>
    <text x="16" y="130" class="item-text">• SMTP Nodemailer: Pengingat Kelas Harian &amp; Notifikasi Akun</text>
    <text x="16" y="154" class="item-text">• Penanganan Kegagalan: Fail-Closed &amp; Logging Simulasi</text>
  </g>

  <g transform="translate(1625, 1025)">
    <rect width="530" height="195" class="box-dashed" rx="4"/>
    <rect width="530" height="32" class="box-header-ai" rx="4"/>
    <text x="265" y="22" class="box-title">Penyedia Model AI (Usulan)</text>
    <text x="16" y="58" class="badge-ai">[USULAN PENELITIAN TA - BELUM DIIMPLEMENTASIKAN]</text>
    <text x="16" y="82" class="item-text">• LLM Inference Provider (Ekstraksi Entitas &amp; Sintesis Jawaban)</text>
    <text x="16" y="106" class="item-text">• Embedding Inference Provider (Representasi Vektor Korpus)</text>
    <text x="16" y="130" class="item-text">• Vector Database / pgvector Index (Pencarian Kemiripan Semantik)</text>
    <text x="16" y="154" class="item-text">• Batas Keamanan: Model TIDAK memegang kredensial DB langsung</text>
  </g>

  <!-- Arrows 4 -> 5 -->
  <line x1="285" y1="1235" x2="285" y2="1275" class="arrow" />
  <line x1="785" y1="1235" x2="785" y2="1275" class="arrow" />
  <line x1="1325" y1="1235" x2="1325" y2="1275" class="arrow" />
  <line x1="1890" y1="1235" x2="1890" y2="1275" class="arrow" />

  <!-- Layer 5: Data Layer -->
  <rect x="25" y="1275" width="2150" height="250" class="layer-bg" />
  <rect x="25" y="1275" width="2150" height="32" class="layer-header-bg" />
  <text x="40" y="1297" class="layer-title">5. LAPISAN BASIS DATA &amp; PERSISTENSI (POSTGRESQL MANAGED BY SUPABASE - Relasi, RLS &amp; Prosedur Tersimpan)</text>

  <!-- Boxes in Data Layer -->
  <g transform="translate(45, 1320)">
    <rect width="480" height="190" class="box-bg" rx="4"/>
    <rect width="480" height="30" class="box-header" rx="4"/>
    <text x="240" y="21" class="box-title">Tabel Identitas &amp; Kelas (Eksisting)</text>
    <text x="16" y="52" class="item-text">• users, enrollments (tier kanonikal), batch_mentors</text>
    <text x="16" y="74" class="item-text">• programs, batches, program_sessions, sessions</text>
    <text x="16" y="96" class="item-text">• session_unlocks, program_templates, audit_logs</text>
    <text x="16" y="118" class="item-text">• Seluruh 46 tabel public dilindungi Row Level Security (RLS)</text>
    <text x="16" y="140" class="item-text">• Service-Role bypass hanya pada boundary terisolasi ketat</text>
  </g>

  <g transform="translate(545, 1320)">
    <rect width="480" height="190" class="box-bg" rx="4"/>
    <rect width="480" height="30" class="box-header" rx="4"/>
    <text x="240" y="21" class="box-title">Tabel Evaluasi &amp; Kredensial (Eksisting)</text>
    <text x="16" y="52" class="item-text">• materials, material_progress, tasks, submissions</text>
    <text x="16" y="74" class="item-text">• quizzes, questions, quiz_attempts, manual_grades</text>
    <text x="16" y="96" class="item-text">• attendances, attendance_tokens, bnsp_progress</text>
    <text x="16" y="118" class="item-text">• certificates, portfolios, portfolio_projects, consents</text>
    <text x="16" y="140" class="item-text">• Prosedur RPC: generate_certificate_number, sync triggers</text>
  </g>

  <g transform="translate(1045, 1320)">
    <rect width="560" height="190" class="box-bg" rx="4"/>
    <rect width="560" height="30" class="box-header" rx="4"/>
    <text x="280" y="21" class="box-title">Tabel Transaksi &amp; Pemasaran (Eksisting)</text>
    <text x="16" y="52" class="item-text">• marketing_programs, marketing_leads, page_views</text>
    <text x="16" y="74" class="item-text">• checkout_orders, module_access_grants, video_access</text>
    <text x="16" y="96" class="item-text">• payment_invoices, payment_accounts (Bank &amp; Gateway)</text>
    <text x="16" y="118" class="item-text">• Prosedur RPC Otoritatif: settle_duitku_invoice_v1,</text>
    <text x="16" y="140" class="item-text">  confirm_checkout_order, lock_checkout_buyer_v1</text>
  </g>

  <g transform="translate(1625, 1320)">
    <rect width="530" height="190" class="box-dashed" rx="4"/>
    <rect width="530" height="30" class="box-header-ai" rx="4"/>
    <text x="265" y="21" class="box-title">Tabel Asisten AI (Usulan Tambahan)</text>
    <text x="16" y="52" class="badge-ai">[USULAN PENELITIAN TA - BELUM DIIMPLEMENTASIKAN]</text>
    <text x="16" y="74" class="item-text">• assistant_logs (Audit Kueri AI, Parameter &amp; Waktu Eksekusi)</text>
    <text x="16" y="96" class="item-text">• knowledge_chunks (Pecahan Teks Silabus &amp; Vektor Embedding)</text>
    <text x="16" y="118" class="item-text">• quiz_question_sources (Keterlacakan Draf Soal ke Materi)</text>
    <text x="16" y="140" class="item-text">• Batas Keamanan: TIDAK ADA akses tulis langsung dari model ke data</text>
  </g>

  <!-- Legend Footer -->
  <rect x="25" y="1535" width="2150" height="55" class="layer-bg" />
  <text x="40" y="1568" style="font-family:'Times New Roman',serif; font-size:16px; font-weight:bold; fill:#0f172a;">LEGENDA ARSITEKTUR:</text>

  <rect x="250" y="1550" width="30" height="24" class="box-bg" />
  <text x="290" y="1567" class="item-text">Komponen Eksisting (Terpasang / Source Tersedia di Repositori)</text>

  <rect x="800" y="1550" width="30" height="24" class="box-dashed" />
  <text x="840" y="1567" class="item-text">Komponen Usulan Penelitian TA (Rancangan Asisten AI - Belum Diimplementasikan)</text>

  <line x1="1450" y1="1562" x2="1490" y2="1562" class="arrow" />
  <text x="1510" y="1567" class="item-text">Aliran Pemanggilan &amp; Kontrak Data Antar-Lapisan (Fail-Closed)</text>
</svg>`;
}

// ---------------------------------------------------------------------------
// 4. MAIN RUNNER
// ---------------------------------------------------------------------------
function main() {
  const docsDir = path.resolve(__dirname, '../docs');
  const proposalDocsDir = path.resolve(__dirname, '../docs/proposal-ta-d4');
  const gambarDir = path.resolve(__dirname, '../gambar');

  if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
  if (!fs.existsSync(proposalDocsDir)) fs.mkdirSync(proposalDocsDir, { recursive: true });
  if (!fs.existsSync(gambarDir)) fs.mkdirSync(gambarDir, { recursive: true });

  console.log('Generating Gambar A.1: Arsitektur LMS Lengkap (PNG & SVG)...');
  const pngA1 = generateGambarA1();
  const bufA1 = PNG.sync.write(pngA1);
  const svgA1 = generateGambarA1Svg();

  // Save Gambar A.1
  const outPngA1 = path.join(docsDir, 'gambar_a1_arsitektur_lms_lengkap.png');
  const outSvgA1 = path.join(docsDir, 'gambar_a1_arsitektur_lms_lengkap.svg');
  const outPngA1Gambar = path.join(gambarDir, 'gambar_a1_arsitektur_lms_lengkap.png');

  fs.writeFileSync(outPngA1, bufA1);
  fs.writeFileSync(outSvgA1, svgA1, 'utf8');
  fs.writeFileSync(outPngA1Gambar, bufA1);
  console.log(`Saved Gambar A.1 PNG: ${outPngA1} (${bufA1.length} bytes, 2200x1600 px)`);
  console.log(`Saved Gambar A.1 SVG: ${outSvgA1}`);

  console.log('Generating Gambar A.2: Arsitektur Dua Asisten dan Batas Akses (PNG)...');
  const pngA2 = generateGambarA2();
  const bufA2 = PNG.sync.write(pngA2);

  // Save Gambar A.2
  const outPngA2 = path.join(docsDir, 'gambar_a2_arsitektur_dua_asisten.png');
  const outPngA2Gambar = path.join(gambarDir, 'gambar_a2_arsitektur_dua_asisten.png');

  fs.writeFileSync(outPngA2, bufA2);
  fs.writeFileSync(outPngA2Gambar, bufA2);
  console.log(`Saved Gambar A.2 PNG: ${outPngA2} (${bufA2.length} bytes, 2200x1500 px)`);

  console.log('All architecture diagrams successfully generated!');
}

if (require.main === module) {
  main();
}

module.exports = {
  generateGambarA1,
  generateGambarA2
};
