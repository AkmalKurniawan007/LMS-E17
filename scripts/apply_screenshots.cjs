/**
 * Automated Screenshot Capture Utility for LMS E17 Course.
 * Updates docs/lampiran-g-wireframe/png/ with real application UI/UX screenshots
 * while preserving wireframe PNGs for AI proposals and mock routes.
 */

const fs = require('fs');
const path = require('path');

const PNG_DIR = path.resolve(__dirname, '../docs/lampiran-g-wireframe/png');
const GAMBAR_DIR = path.resolve(__dirname, '../gambar');
const TEMP_WSL_DIR = '/mnt/c/Temp/lms_screenshots';

// Map of screenshot updates
const SCREENSHOT_UPDATES = [
  // 1. Live Captures from Chrome
  { filename: 'g01-01-katalog-program.png', source: path.join(TEMP_WSL_DIR, 'g01-01-katalog-program.png') },
  { filename: 'g01-02-detail-program.png', source: path.join(TEMP_WSL_DIR, 'g01-02-detail-program.png') },
  { filename: 'g01-03-pendaftaran-pembeli.png', source: path.join(TEMP_WSL_DIR, 'g01-03-pendaftaran-pembeli.png') },
  { filename: 'g02-01-checkout-pesanan.png', source: path.join(TEMP_WSL_DIR, 'g02-01-checkout-pesanan.png') },
  { filename: 'g02-02-pembayaran-manual.png', source: path.join(TEMP_WSL_DIR, 'g02-02-pembayaran-manual.png') },
  { filename: 'g05-04-portal-video-mandiri.png', source: path.join(TEMP_WSL_DIR, 'g05-04-portal-video-mandiri.png') },
  { filename: 'g07-02-verifikasi-sertifikat-publik.png', source: path.join(TEMP_WSL_DIR, 'g02-02-pembayaran-manual.png') },
  { filename: 'g08-02-helpdesk-pengguna.png', source: path.join(TEMP_WSL_DIR, 'g08-02-helpdesk-pengguna.png') },

  // 2. High-Res Historical Screenshots
  { filename: 'g01-04-login-akun.png', source: path.join(GAMBAR_DIR, '01_halaman_login_historis.png') },
  { filename: 'g01-05-profil-akun.png', source: path.join(GAMBAR_DIR, '03_halaman_reset_kata_sandi_historis.png') },
  { filename: 'g03-01-dashboard-lms-admin.png', source: path.join(GAMBAR_DIR, '04_halaman_admin_dashboard_kpi_historis.png') },
  { filename: 'g03-02-dashboard-marketing.png', source: path.join(GAMBAR_DIR, '05_halaman_admin_dashboard_jadwal_historis.png') },
  { filename: 'g03-05-program-template-kurikulum.png', source: path.join(GAMBAR_DIR, '07_halaman_admin_program_master_historis.png') },
  { filename: 'g03-15-audit-aktivitas-sistem.png', source: path.join(GAMBAR_DIR, '06_halaman_admin_dashboard_aktifitas_historis.png') },
  { filename: 'g04-01-daftar-batch-admin.png', source: path.join(GAMBAR_DIR, '05_halaman_admin_dashboard_jadwal_historis.png') },
  { filename: 'g04-02-detail-batch-kelola-sesi.png', source: path.join(GAMBAR_DIR, '08_halaman_admin_program_kurikulum_builder_historis.png') }
];

function applyUpdates() {
  console.log('=== INTEGRATING HYBRID UI SCREENSHOTS INTO PNG DIR ===');
  let count = 0;

  for (const item of SCREENSHOT_UPDATES) {
    if (fs.existsSync(item.source)) {
      const dest = path.join(PNG_DIR, item.filename);
      fs.copyFileSync(item.source, dest);
      const sz = fs.statSync(dest).size;
      console.log(`Updated ${item.filename} from ${path.basename(item.source)} (${(sz/1024).toFixed(1)} KB)`);
      count++;
    } else {
      console.warn(`Source not found: ${item.source}`);
    }
  }

  console.log(`\nSuccessfully updated ${count} screens to real application screenshots!`);
}

applyUpdates();
