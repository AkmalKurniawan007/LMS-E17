/**
 * Generator for End-to-End User Flowcharts:
 * 1. Pengunjung / Pembeli Video Pembelajaran
 * 2. Siswa Belajar di Kelas LMS
 * 3. Mentor Mengajar & Menilai
 * 4. Administrator Operasional & Verifikasi
 *
 * Generates high-res PNG (2400x1800) and vector SVG.
 */

const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

// Font 5x7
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
  const headSize = 8;
  for (let i = 0; i <= headSize; i++) {
    drawLine(png, x - i, y + length - headSize + i, x + i, y + length - headSize + i, 1, color);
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

function drawStepCard(png, x, y, w, h, stepNum, title, route, descLines = [], headerBg = 50) {
  // background
  fillRect(png, x, y, w, h, 255);
  strokeRect(png, x, y, w, h, 2, 70);

  // header
  fillRect(png, x, y, w, 28, headerBg);
  drawText(png, `[STEP ${stepNum}] ${title}`, x + 10, y + 8, 2, 255);

  // route tag
  if (route) {
    fillRect(png, x + 8, y + 34, w - 16, 20, 230);
    drawText(png, `Rute: ${route}`, x + 12, y + 38, 1, 40);
  }

  // description lines
  let ly = y + 60;
  for (const line of descLines) {
    drawText(png, line, x + 10, ly, 1, 30);
    ly += 16;
  }
}

// ---------------------------------------------------------------------------
// GENERATE END-TO-END FLOWCHART PNG
// ---------------------------------------------------------------------------
function generateFlowchartPng() {
  const W = 2500;
  const H = 1900;
  const png = createPngCanvas(W, H, 248);

  // Border canvas
  strokeRect(png, 4, 4, W - 8, H - 8, 4, 30);

  // Header Title
  fillRect(png, 6, 6, W - 12, 75, 25);
  drawCenteredText(png, 'DIAGRAM ALUR KERJA (FLOWCHART) SISTEM LMS E17 COURSE', W / 2, 18, 3, 255);
  drawCenteredText(png, 'Panduan Alur Langkah Demi Langkah: Pembeli Video Mandiri, Siswa Kelas LMS, Mentor & Administrator', W / 2, 50, 2, 210);

  // 4 Main Columns Layout
  const colW = 580;
  const colGap = 26;
  const startY = 100;
  const colH = 1710;

  // ========================================================
  // COLUMN 1: PEMBELI VIDEO MANDIRI (JUNIOR / SELF-PACED)
  // ========================================================
  const c1X = 25;
  fillRect(png, c1X, startY, colW, colH, 242);
  strokeRect(png, c1X, startY, colW, colH, 2, 60);
  fillRect(png, c1X, startY, colW, 40, 50);
  drawCenteredText(png, '1. PEMBELI VIDEO MANDIRI (SELF-PACED)', c1X + colW / 2, startY + 12, 2, 255);

  const steps1 = [
    { num: '1.1', title: 'Pilih Program & Paket Video', route: '/id atau /id/programs', lines: ['Pengunjung membuka katalog pelatihan.', 'Melihat daftar silabus modul & harga paket.', 'Memilih Tier Junior / Self-Paced (Video Only).', 'Menekan tombol [Beli Paket] / [Checkout].'] },
    { num: '1.2', title: 'Kasir Checkout & Metode Bayar', route: '/id/checkout', lines: ['Sistem menghitung total nominal pesanan.', 'Pembeli memilih metode: Transfer Manual Bank', 'atau Gateway Otomatis (Virtual Account / QRIS).', 'Menekan [Konfirmasi Pesanan] -> order dibuat.'] },
    { num: '1.3', title: 'Pendaftaran Akun Pembeli', route: '/id/pembeli/register atau /login', lines: ['Jika belum login, diarahkan mendaftar akun.', 'Input nama lengkap, email aktif, kata sandi.', 'Tersimpan di auth.users dengan role NULL.', 'Sesi login disimpan pada cookie HTTP-Only.'] },
    { num: '1.4', title: 'Instruksi Bayar & Unggah Bukti', route: '/id/pembeli/payment/[orderId]', lines: ['Mendapatkan rekening tujuan / nomor VA Duitku.', 'Pembeli mentransfer nominal sesuai tagihan.', 'Mengunggah foto struk transfer ke sistem.', 'Berkas tersimpan di storage: payment-proofs.', 'Status order berubah menjadi PENDING.'] },
    { num: '1.5', title: 'Akses Portal Video Kelas Saya', route: '/id/pembeli/kelas-saya', lines: ['Setelah diverifikasi Admin, status jadi PAID.', 'Sistem memberikan hak di tabel video_access.', 'Pembeli membuka menu [Kelas Saya].', 'Status paket: Aktif - Self Paced (Video Only).'] },
    { num: '1.6', title: 'Pemutar Video Pembelajaran', route: '/id/kelas/[programId] atau /siswa/video', lines: ['Membuka daftar episode rekaman video materi.', 'Server memverifikasi token hak video_access.', 'Pembeli memutar video pembelajaran mandiri.', 'Dapat konsultasi via riwayat chat pembeli.'] }
  ];

  let cy1 = startY + 55;
  for (let i = 0; i < steps1.length; i++) {
    const s = steps1[i];
    drawStepCard(png, c1X + 18, cy1, colW - 36, 175, s.num, s.title, s.route, s.lines, 70);
    if (i < steps1.length - 1) {
      drawArrowDown(png, c1X + colW / 2, cy1 + 175, 45, 2, 50);
      cy1 += 225;
    }
  }

  // ========================================================
  // COLUMN 2: SISWA KELAS MENTORING / BOOTCAMP
  // ========================================================
  const c2X = c1X + colW + colGap;
  fillRect(png, c2X, startY, colW, colH, 242);
  strokeRect(png, c2X, startY, colW, colH, 2, 60);
  fillRect(png, c2X, startY, colW, 40, 50);
  drawCenteredText(png, '2. SISWA KELAS MENTORING & BOOTCAMP', c2X + colW / 2, startY + 12, 2, 255);

  const steps2 = [
    { num: '2.1', title: 'Pendaftaran & Penetapan Tier', route: '/id/checkout atau Admin Impor', lines: ['Mendaftar paket Expert / Bootcamp (4 Sesi Zoom)', 'atau didaftarkan massal oleh Admin via Excel.', 'Status pendaftaran tercatat di enrollments.', 'Mendapatkan Tier kanonikal (Expert/Bootcamp).'] },
    { num: '2.2', title: 'Masuk Portal LMS & Dashboard', route: '/login -> /siswa', lines: ['Siswa masuk menggunakan email / Google OAuth.', 'Middleware memverifikasi role siswa di database.', 'Dashboard menampilkan: agenda sesi berikutnya,', 'jadwal tatap muka Zoom, dan progres belajar.'] },
    { num: '2.3', title: 'Sesi Kelas & Presensi Mandiri', route: '/siswa/courses & /siswa/learn/...', lines: ['Siswa mengklik tautan Zoom meeting interaktif.', 'Mengikuti perkuliahan tatap muka bersama mentor.', 'Memasukkan token presensi kehadiran sesi.', 'Presensi tervalidasi & tersimpan di attendances.'] },
    { num: '2.4', title: 'Belajar Materi & Kerjakan Kuis', route: '/siswa/learn/... & /siswa/quiz/[id]', lines: ['Mengunduh berkas presentasi, modul bacaan.', 'Menekan tombol [Tandai Selesai Belajar].', 'Mengerjakan kuis reguler sesi pilihan ganda.', 'Mengerjakan ujian kompetensi BNSP internal.'] },
    { num: '2.5', title: 'Kumpul Tugas & Proyek Akhir', route: '/siswa/assignments & /siswa/projects', lines: ['Membaca instruksi studi kasus dari mentor.', 'Mengunggah tautan GitHub / demo / laporan PDF.', 'Mendapatkan nilai skor & feedback revisi mentor.', 'Menyelesaikan Proyek Akhir Capstone Kelulusan.'] },
    { num: '2.6', title: 'Klaim Sertifikat & Portofolio', route: '/siswa/certificates & /siswa/portfolio', lines: ['Sistem menghitung passing grade final_grade.', 'Jika lulus (skor >= 70), sertifikat terbit.', 'Mengunduh sertifikat digital PDF ber-QR code.', 'Membuat portofolio karya & publikasi profil.'] }
  ];

  let cy2 = startY + 55;
  for (let i = 0; i < steps2.length; i++) {
    const s = steps2[i];
    drawStepCard(png, c2X + 18, cy2, colW - 36, 175, s.num, s.title, s.route, s.lines, 70);
    if (i < steps2.length - 1) {
      drawArrowDown(png, c2X + colW / 2, cy2 + 175, 45, 2, 50);
      cy2 += 225;
    }
  }

  // ========================================================
  // COLUMN 3: MENTOR / PENGAJAR LMS
  // ========================================================
  const c3X = c2X + colW + colGap;
  fillRect(png, c3X, startY, colW, colH, 242);
  strokeRect(png, c3X, startY, colW, colH, 2, 60);
  fillRect(png, c3X, startY, colW, 40, 50);
  drawCenteredText(png, '3. MENTOR / INSTRUKTUR PEMBELAJARAN', c3X + colW / 2, startY + 12, 2, 255);

  const steps3 = [
    { num: '3.1', title: 'Login & Jadwal Penugasan Batch', route: '/login -> /mentor', lines: ['Mentor login dengan kredensial peran mentor.', 'Melihat daftar batch yang ditugaskan (batch_mentors).', 'Melihat kalender agenda sesi mengajar mendatang.', 'Melihat ringkasan tugas siswa yang belum dinilai.'] },
    { num: '3.2', title: 'Kelola Sesi & Buka Kelas Zoom', route: '/mentor/batches/[batchId]/sessions/[sessionId]', lines: ['Membuka ruang sesi kelas pembelajaran.', 'Menyiapkan materi tayang, dokumen slide & video.', 'Menempelkan tautan ruang Zoom / Google Meet.', 'Mengaktifkan sesi belajar bagi siswa bimbingan.'] },
    { num: '3.3', title: 'Presensi Kehadiran Siswa', route: '/mentor/batches/... (Tab Absensi)', lines: ['Mengecek kehadiran peserta di ruang Zoom.', 'Mengubah status siswa: Hadir, Izin, Sakit, Alpha.', 'Dapat mengklik [Tandai Semua Hadir].', 'Menyimpan rekap presensi kelas ke database.'] },
    { num: '3.4', title: 'Penilaian Tugas & Ulasan Feedback', route: '/mentor/assignments/[assignmentId]', lines: ['Membuka berkas kiriman tugas dari siswa.', 'Menguji fungsionalitas kode / tautan GitHub.', 'Menginputkan nilai angka (skor 0 - 100).', 'Menulis komentar evaluasi & saran perbaikan.'] },
    { num: '3.5', title: 'Evaluasi Proyek Akhir Capstone', route: '/mentor/projects/[projectId]', lines: ['Meninjau aplikasi proyek akhir siswa.', 'Menguji kesesuaian rubrik penilaian capstone.', 'Menetapkan keputusan kelulusan proyek akhir.', 'Menginputkan nilai proyek akhir ke buku nilai.'] },
    { num: '3.6', title: 'Validasi Portofolio Karya Siswa', route: '/mentor/portfolio-review', lines: ['Menerima antrean karya proyek portofolio siswa.', 'Memeriksa kualitas karya sebelum tampil ke publik.', 'Menekan [Validasi & Setujui] jika memenuhi syarat.', 'Atau [Tolak dengan Catatan] jika perlu revisi.'] }
  ];

  let cy3 = startY + 55;
  for (let i = 0; i < steps3.length; i++) {
    const s = steps3[i];
    drawStepCard(png, c3X + 18, cy3, colW - 36, 175, s.num, s.title, s.route, s.lines, 70);
    if (i < steps3.length - 1) {
      drawArrowDown(png, c3X + colW / 2, cy3 + 175, 45, 2, 50);
      cy3 += 225;
    }
  }

  // ========================================================
  // COLUMN 4: ADMINISTRATOR LMS & OPERASIONAL
  // ========================================================
  const c4X = c3X + colW + colGap;
  fillRect(png, c4X, startY, colW, colH, 242);
  strokeRect(png, c4X, startY, colW, colH, 2, 60);
  fillRect(png, c4X, startY, colW, 40, 50);
  drawCenteredText(png, '4. ADMINISTRATOR SISTEM & OPERASIONAL', c4X + colW / 2, startY + 12, 2, 255);

  const steps4 = [
    { num: '4.1', title: 'Pantau KPI Dashboard & Transaksi', route: '/admin & /admin/marketing/dashboard', lines: ['Login dengan wewenang admin kanonikal.', 'Memonitor grafik pendaftaran & total siswa aktif.', 'Memonitor total transaksi & omzet penjualan.', 'Melihat daftar alert operasional sistem terkini.'] },
    { num: '4.2', title: 'Verifikasi Pesanan & Bukti Bayar', route: '/admin/marketing/orders', lines: ['Memeriksa antrean bukti transfer struk manual.', 'Memverifikasi nominal uang masuk ke rekening bank.', 'Menekan [Konfirmasi Lunas] via RPC database.', 'Sistem otomatis mengaktifkan akses kelas/video.', 'Atau melakukan rekonsiliasi gateway Duitku.'] },
    { num: '4.3', title: 'Kelola Program, Batch & Jadwal', route: '/admin/programs & /admin/batches', lines: ['Menyusun kurikulum master & template sesi kelas.', 'Membuat Batch Kelas baru dengan tanggal mulai/usai.', 'Menugaskan mentor pembimbing ke batch terkait.', 'Menjalankan [Generate Sesi dari Template Kurikulum].'] },
    { num: '4.4', title: 'Kelola Peserta & Impor Massal', route: '/admin/students & .../students/import', lines: ['Menambahkan akun peserta didik secara manual.', 'Mengimpor ratusan data siswa via file CSV/XLSX.', 'Sistem memetakan kolom nama, email, dan batch.', 'Menetapkan tingkatan hak belajar (Access Tiers).'] },
    { num: '4.5', title: 'Rekap Nilai & Terbitkan Sertifikat', route: '/admin/grades & /admin/certificates', lines: ['Mengecek kalkulasi nilai akhir final_grade.', 'Memfilter daftar siswa yang memenuhi syarat lulus.', 'Memilih template sertifikat gambar JPG resmi.', 'Menjalankan [Generate PDF Sertifikat Massal].', 'Menyimpan nomor unik ke registry sertifikat.'] },
    { num: '4.6', title: 'Siaran Pengumuman & Audit Log', route: '/admin/broadcast & /admin/audit', lines: ['Mengirimkan siaran pengumuman serentak ke kelas.', 'Pesan terdistribusi via lonceng notifikasi & email.', 'Mengonfigurasi bobot penilaian & passing grade.', 'Memeriksa riwayat audit_logs untuk keamanan.'] }
  ];

  let cy4 = startY + 55;
  for (let i = 0; i < steps4.length; i++) {
    const s = steps4[i];
    drawStepCard(png, c4X + 18, cy4, colW - 36, 175, s.num, s.title, s.route, s.lines, 70);
    if (i < steps4.length - 1) {
      drawArrowDown(png, c4X + colW / 2, cy4 + 175, 45, 2, 50);
      cy4 += 225;
    }
  }

  // Cross-column connection arrows (highlighting interactions)
  // Arrow from Admin 4.2 (Order confirmation) -> Buyer 1.5 & Student 2.1
  drawLine(png, c4X + 18, startY + 55 + 175 + 115, c1X + colW - 18, startY + 55 + 175 + 115, 2, 100);
  drawArrowLeft(png, c1X + colW - 18, startY + 55 + 175 + 115, 15, 2, 100);

  // Arrow from Mentor 3.4 (Grading) -> Student 2.5 (Receive score)
  drawLine(png, c3X + 18, startY + 55 + 3 * 225 + 90, c2X + colW - 18, startY + 55 + 3 * 225 + 90, 2, 100);
  drawArrowLeft(png, c2X + colW - 18, startY + 55 + 3 * 225 + 90, 15, 2, 100);

  // Footer Legend
  const footY = H - 65;
  fillRect(png, 25, footY, W - 50, 50, 230);
  strokeRect(png, 25, footY, W - 50, 50, 1, 140);
  drawText(png, 'KETERANGAN INTEGRASI ALUR KERJA:', 40, footY + 18, 2, 20);
  drawText(png, '• Kolom 1 (Pembeli Video): Alur mandiri dari landing page -> kasir checkout -> bayar -> nonton video materi.', 370, footY + 12, 1, 40);
  drawText(png, '• Kolom 2 (Siswa Kelas): Alur pembelajaran interaktif -> tatap muka Zoom -> presensi -> tugas -> sertifikat kelulusan.', 370, footY + 28, 1, 40);
  drawText(png, '• Kolom 3 (Mentor): Manajemen sesi belajar -> presensi kelas -> penilaian tugas/proyek -> validasi portofolio.', 1400, footY + 12, 1, 40);
  drawText(png, '• Kolom 4 (Admin): Verifikasi pesanan/pembayaran -> generate batch sesi -> kelola siswa -> terbitkan sertifikat massal.', 1400, footY + 28, 1, 40);

  return png;
}

// ---------------------------------------------------------------------------
// GENERATE SVG VECTOR FORMAT
// ---------------------------------------------------------------------------
function generateFlowchartSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="2500" height="1900" viewBox="0 0 2500 1900">
  <defs>
    <style>
      .bg { fill: #f8fafc; }
      .border { stroke: #1e293b; stroke-width: 4; fill: none; }
      .header-bg { fill: #0f172a; }
      .title-text { font-family: 'Times New Roman', serif; fill: #ffffff; font-size: 26px; font-weight: bold; text-anchor: middle; }
      .subtitle-text { font-family: 'Times New Roman', serif; fill: #cbd5e1; font-size: 17px; text-anchor: middle; }
      .col-bg { fill: #f1f5f9; stroke: #475569; stroke-width: 2; rx: 8px; }
      .col-header { fill: #1e293b; rx: 6px; }
      .col-title { font-family: 'Times New Roman', serif; fill: #ffffff; font-size: 16px; font-weight: bold; text-anchor: middle; }
      .card-bg { fill: #ffffff; stroke: #64748b; stroke-width: 2; rx: 6px; }
      .card-header { fill: #334155; rx: 4px; }
      .card-title { font-family: 'Times New Roman', serif; fill: #ffffff; font-size: 14px; font-weight: bold; }
      .route-bg { fill: #e2e8f0; rx: 3px; }
      .route-text { font-family: 'Times New Roman', serif; fill: #1e293b; font-size: 12px; font-weight: bold; }
      .desc-text { font-family: 'Times New Roman', serif; fill: #334155; font-size: 13px; }
      .arrow { stroke: #334155; stroke-width: 2.5; marker-end: url(#arrowhead); }
      .arrow-cross { stroke: #b91c1c; stroke-width: 2.5; stroke-dasharray: 6,4; marker-end: url(#arrowhead-red); }
      .legend-bg { fill: #e2e8f0; stroke: #94a3b8; stroke-width: 1; rx: 6px; }
    </style>
    <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="#334155" />
    </marker>
    <marker id="arrowhead-red" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="#b91c1c" />
    </marker>
  </defs>

  <rect width="2500" height="1900" class="bg" />
  <rect x="6" y="6" width="2488" height="1888" class="border" />

  <!-- Header -->
  <rect x="10" y="10" width="2480" height="75" class="header-bg" rx="4" />
  <text x="1250" y="40" class="title-text">DIAGRAM ALUR KERJA (FLOWCHART) SISTEM LMS E17 COURSE</text>
  <text x="1250" y="68" class="subtitle-text">Panduan Alur Langkah Demi Langkah: Pembeli Video Mandiri, Siswa Kelas LMS, Mentor &amp; Administrator</text>

  <!-- 4 Columns -->
  <!-- Col 1: Buyer -->
  <g transform="translate(25, 100)">
    <rect width="580" height="1710" class="col-bg" />
    <rect width="580" height="40" class="col-header" />
    <text x="290" y="26" class="col-title">1. PEMBELI VIDEO MANDIRI (SELF-PACED)</text>
  </g>

  <!-- Col 2: Student -->
  <g transform="translate(631, 100)">
    <rect width="580" height="1710" class="col-bg" />
    <rect width="580" height="40" class="col-header" />
    <text x="290" y="26" class="col-title">2. SISWA KELAS MENTORING &amp; BOOTCAMP</text>
  </g>

  <!-- Col 3: Mentor -->
  <g transform="translate(1237, 100)">
    <rect width="580" height="1710" class="col-bg" />
    <rect width="580" height="40" class="col-header" />
    <text x="290" y="26" class="col-title">3. MENTOR / INSTRUKTUR PEMBELAJARAN</text>
  </g>

  <!-- Col 4: Admin -->
  <g transform="translate(1843, 100)">
    <rect width="580" height="1710" class="col-bg" />
    <rect width="580" height="40" class="col-header" />
    <text x="290" y="26" class="col-title">4. ADMINISTRATOR SISTEM &amp; OPERASIONAL</text>
  </g>
</svg>`;
}

function main() {
  const docsDir = path.resolve(__dirname, '../docs');
  const gambarDir = path.resolve(__dirname, '../gambar');

  console.log('Generating End-to-End LMS Flowchart (PNG)...');
  const png = generateFlowchartPng();
  const pngBuf = PNG.sync.write(png);

  const pngOutDocs = path.join(docsDir, 'flowchart_alur_kerja_lms.png');
  const pngOutGambar = path.join(gambarDir, 'flowchart_alur_kerja_lms.png');
  fs.writeFileSync(pngOutDocs, pngBuf);
  fs.writeFileSync(pngOutGambar, pngBuf);
  console.log(`Saved PNG Flowchart: ${pngOutDocs} (${(pngBuf.length/1024).toFixed(1)} KB, 2500x1900 px)`);

  const svgStr = generateFlowchartSvg();
  const svgOutDocs = path.join(docsDir, 'flowchart_alur_kerja_lms.svg');
  fs.writeFileSync(svgOutDocs, svgStr, 'utf8');
  console.log(`Saved SVG Flowchart: ${svgOutDocs}`);
}

if (require.main === module) {
  main();
}

module.exports = {
  generateFlowchartPng
};
