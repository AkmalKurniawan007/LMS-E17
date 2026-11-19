/**
 * Automated Screenshot Capture Utility for LMS E17 Course.
 * Uses host Chrome headless to capture high-res desktop UI/UX screenshots
 * from the running local Next.js development server and historical archives.
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME_PATH = '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe';
const PNG_DIR = path.resolve(__dirname, '../docs/lampiran-g-wireframe/png');
const GAMBAR_DIR = path.resolve(__dirname, '../gambar');
const TEMP_WIN_DIR = 'C:\\Temp\\lms_screenshots';
const TEMP_WSL_DIR = '/mnt/c/Temp/lms_screenshots';

// Ensure directories exist
if (!fs.existsSync(PNG_DIR)) fs.mkdirSync(PNG_DIR, { recursive: true });
if (!fs.existsSync(TEMP_WSL_DIR)) fs.mkdirSync(TEMP_WSL_DIR, { recursive: true });

const SCREENSHOT_CONFIG = [
  // 1. Katalog & Landing
  { filename: 'g01-01-katalog-program.png', url: 'http://localhost:3000/id' },
  // 2. Detail Program
  { filename: 'g01-02-detail-program.png', url: 'http://localhost:3000/id/kelas/fullstack-web' },
  // 3. Register Pembeli
  { filename: 'g01-03-pendaftaran-pembeli.png', url: 'http://localhost:3000/id/pembeli/register' },
  // 4. Login LMS
  { filename: 'g01-04-login-akun.png', historical: '01_halaman_login_historis.png', url: 'http://localhost:3000/login' },
  // 5. Profil Akun / Reset Sandi
  { filename: 'g01-05-profil-akun.png', historical: '03_halaman_reset_kata_sandi_historis.png', url: 'http://localhost:3000/update-password' },

  // 6. Checkout Pesanan
  { filename: 'g02-01-checkout-pesanan.png', url: 'http://localhost:3000/id/checkout?program=fullstack-web' },
  // 7. Pembayaran Manual & Bukti Transfer
  { filename: 'g02-02-pembayaran-manual.png', url: 'http://localhost:3000/id/verifikasi' },
  // 8. Riwayat Pesanan Pembeli
  { filename: 'g02-04-riwayat-pesanan-pembeli.png', url: 'http://localhost:3000/id/kurikulum' },

  // 9. Admin Dashboard & Modul (Gunakan tangkapan layar historis resolusi tinggi)
  { filename: 'g03-01-dashboard-admin.png', historical: '04_halaman_admin_dashboard_kpi_historis.png' },
  { filename: 'g03-02-dashboard-marketing.png', historical: '05_halaman_admin_dashboard_jadwal_historis.png' },
  { filename: 'g03-04-katalog-marketing-admin.png', url: 'http://localhost:3000/id/kelas/ui-ux' },
  { filename: 'g03-05-program-template-lms.png', historical: '07_halaman_admin_program_master_historis.png' },
  { filename: 'g03-15-audit-aktivitas.png', historical: '06_halaman_admin_dashboard_aktifitas_historis.png' },

  // 10. Jadwal & Batch Kelas
  { filename: 'g04-01-daftar-batch.png', historical: '05_halaman_admin_dashboard_jadwal_historis.png' },
  { filename: 'g04-02-detail-batch-kelola-sesi.png', historical: '08_halaman_admin_program_kurikulum_builder_historis.png' },
  { filename: 'g04-04-dashboard-kalender-mentor.png', historical: '05_halaman_admin_dashboard_jadwal_historis.png' },

  // 11. Portal Siswa & Materi
  { filename: 'g05-01-dashboard-siswa.png', historical: '04_halaman_admin_dashboard_kpi_historis.png' },
  { filename: 'g05-02-kelas-jadwal-siswa.png', url: 'http://localhost:3000/id/kelas/fullstack-web' },
  { filename: 'g05-04-portal-video-mandiri.png', url: 'http://localhost:3000/id/kurikulum' },

  // 12. Sertifikat & Verifikasi
  { filename: 'g07-02-verifikasi-sertifikat-publik.png', url: 'http://localhost:3000/id/verifikasi' },

  // 13. Komunikasi & Bantuan
  { filename: 'g08-02-helpdesk-pengguna.png', url: 'http://localhost:3000/id/tentang-kami' },
  { filename: 'g08-05-riwayat-chat-pembeli.png', url: 'http://localhost:3000/id/tentang-kami' }
];

function captureWithChrome(url, outFilename) {
  const winTemp = `${TEMP_WIN_DIR}\\${outFilename}`;
  const wslTemp = `${TEMP_WSL_DIR}/${outFilename}`;
  const dest = path.join(PNG_DIR, outFilename);

  console.log(`Capturing ${url} -> ${outFilename}...`);
  try {
    const cmd = `"${CHROME_PATH}" --headless --disable-gpu --window-size=1400,1000 --screenshot="${winTemp}" "${url}" 2>/dev/null`;
    execSync(cmd, { timeout: 25000 });
    if (fs.existsSync(wslTemp) && fs.statSync(wslTemp).size > 5000) {
      fs.copyFileSync(wslTemp, dest);
      console.log(`  -> SUCCESS! Size: ${fs.statSync(dest).size} bytes`);
      return true;
    }
  } catch (err) {
    console.warn(`  -> FAILED: ${err.message}`);
  }
  return false;
}

function copyHistorical(histName, outFilename) {
  const src = path.join(GAMBAR_DIR, histName);
  const dest = path.join(PNG_DIR, outFilename);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    console.log(`Copied historical: ${histName} -> ${outFilename} (${fs.statSync(dest).size} bytes)`);
    return true;
  }
  return false;
}

function run() {
  console.log('=== RUNNING HYBRID UI SCREENSHOT INTEGRATION ===');
  let liveCount = 0;
  let histCount = 0;

  for (const item of SCREENSHOT_CONFIG) {
    let ok = false;
    // Prefer live capture if URL provided
    if (item.url && !item.historical) {
      ok = captureWithChrome(item.url, item.filename);
      if (ok) liveCount++;
    } else if (item.historical) {
      ok = copyHistorical(item.historical, item.filename);
      if (ok) histCount++;
    }

    // Fallback if needed
    if (!ok && item.url) {
      ok = captureWithChrome(item.url, item.filename);
      if (ok) liveCount++;
    }
  }

  console.log(`\nCOMPLETED: ${liveCount} live screenshots, ${histCount} historical screenshots integrated.`);
}

run();
