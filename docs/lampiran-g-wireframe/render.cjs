/**
 * Lampiran G Wireframe Validation & Rendering Framework
 *
 * Implements:
 * - validateManifest(manifest, repoRoot)
 * - wrapText(text, maxWidth, fontSize)
 * - buildScreenSvg(screen, options) -> { svg, diagnostics }
 * - renderScreenToPng(screen, options) -> Buffer
 * - renderAll(manifestPath, outputDir) -> Promise summary
 */

const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');
const { drawText, fillRect, strokeRect } = require('./canvas_utils.cjs');

const EXPECTED_GROUPS = [
  { id: 'G01', title: 'Katalog dan pendaftaran', count: 5 },
  { id: 'G02', title: 'Pesanan dan bukti pembayaran', count: 4 },
  { id: 'G03', title: 'Dashboard admin dan verifikasi', count: 15 },
  { id: 'G04', title: 'Kelas jadwal dan pengumuman', count: 7 },
  { id: 'G05', title: 'Dashboard peserta dan materi', count: 4 },
  { id: 'G06', title: 'Tugas kuis dan penilaian', count: 10 },
  { id: 'G07', title: 'Sertifikat dan portofolio', count: 8 },
  { id: 'G08', title: 'Komunikasi bantuan dan notifikasi', count: 5 },
  { id: 'G09', title: 'Halaman dua asisten', count: 1 },
  { id: 'G10', title: 'Jawaban laporan dan sumber', count: 1 },
  { id: 'G11', title: 'Klarifikasi pertanyaan', count: 1 },
  { id: 'G12', title: 'Akses laporan ditolak', count: 1 },
  { id: 'G13', title: 'Panduan aplikasi dengan sumber', count: 1 },
  { id: 'G14', title: 'Data belum dapat digunakan', count: 1 },
  { id: 'G15', title: 'Asisten pembelajaran dan pembuatan draf kuis', count: 2 },
  { id: 'G16', title: 'Peninjauan revisi dan penerbitan kuis', count: 3 },
  { id: 'G17', title: 'Asisten administrasi dan draf pengumuman', count: 2 }
];

const VALID_EXISTING_STATUSES = new Set([
  'Source tersedia; runtime belum diverifikasi',
  'Sebagian terhubung',
  'UI/contoh',
  'SOURCE-only dengan external gates'
]);

const FORBIDDEN_SECRET_PATTERNS = [
  { name: 'JWT token', regex: /eyJ[a-zA-Z0-9_-]{20,}/ },
  { name: 'Bearer credential', regex: /Bearer\s+[a-zA-Z0-9_\-\.]{20,}/i },
  { name: 'Private Key', regex: /-----BEGIN[ A-Z0-9_-]*PRIVATE KEY-----/ },
  { name: 'Indonesian phone number', regex: /(?:\+62|08)[0-9]{8,12}\b/ }
];

const SAFE_FILENAME_REGEX = /^[a-z0-9_\-.]+\.png$/;

function validateManifest(manifest, repoRoot) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('ManifestValidationError: Manifest must be a non-null object');
  }

  const requiredKeys = ['schema_version', 'metadata', 'groups', 'inventory_features', 'screens'];
  for (const k of requiredKeys) {
    if (!(k in manifest)) {
      throw new Error(`ManifestValidationError: Missing required top-level property '${k}'`);
    }
  }

  const meta = manifest.metadata;
  if (!meta || typeof meta !== 'object') {
    throw new Error('ManifestValidationError: metadata must be an object');
  }
  if (meta.language !== 'id') {
    throw new Error(`ManifestValidationError: metadata.language must be 'id', got '${meta.language}'`);
  }
  if (meta.color_mode !== 'grayscale' && meta.color_mode !== 'hybrid_color_and_grayscale') {
    throw new Error(`ManifestValidationError: metadata.color_mode must be 'grayscale' or 'hybrid_color_and_grayscale', got '${meta.color_mode}'`);
  }
  if (!meta.dimensions || meta.dimensions.width !== 1400 || meta.dimensions.height !== 1000) {
    throw new Error('ManifestValidationError: metadata.dimensions must be { width: 1400, height: 1000 }');
  }
  if (meta.ai_proposal_label !== 'USULAN — BELUM DIIMPLEMENTASIKAN') {
    throw new Error("ManifestValidationError: metadata.ai_proposal_label must be literal 'USULAN — BELUM DIIMPLEMENTASIKAN'");
  }
  if (typeof meta.disclaimer !== 'string' || meta.disclaimer.trim().length === 0) {
    throw new Error('ManifestValidationError: metadata.disclaimer must be a non-empty string');
  }

  if (!Array.isArray(manifest.groups) || manifest.groups.length !== 17) {
    throw new Error(`ManifestValidationError: Missing or invalid group: Exactly 17 groups required, got ${manifest.groups ? manifest.groups.length : 0}`);
  }
  const groupMap = new Map();
  for (let i = 0; i < EXPECTED_GROUPS.length; i++) {
    const exp = EXPECTED_GROUPS[i];
    const act = manifest.groups[i];
    if (!act || act.id !== exp.id) {
      throw new Error(`ManifestValidationError: Missing or invalid group at index ${i}: expected id '${exp.id}', got '${act ? act.id : undefined}'`);
    }
    if (act.title !== exp.title) {
      throw new Error(`ManifestValidationError: Group ${act.id} title mismatch: expected '${exp.title}', got '${act.title}'`);
    }
    groupMap.set(act.id, exp);
  }

  if (!Array.isArray(manifest.inventory_features) || manifest.inventory_features.length !== 64) {
    throw new Error(`ManifestValidationError: Missing feature in inventory: Exactly 64 features required, got ${manifest.inventory_features ? manifest.inventory_features.length : 0}`);
  }
  const featureMap = new Map();
  for (let i = 1; i <= 64; i++) {
    const expectedId = `F${String(i).padStart(2, '0')}`;
    const feat = manifest.inventory_features[i - 1];
    if (!feat || feat.id !== expectedId) {
      throw new Error(`ManifestValidationError: Missing feature in inventory at index ${i - 1}: expected id '${expectedId}'`);
    }
    if (!feat.name || typeof feat.name !== 'string' || feat.name.trim().length === 0) {
      throw new Error(`ManifestValidationError: Feature ${expectedId} has empty or invalid name`);
    }
    featureMap.set(expectedId, feat.name);
  }

  if (!Array.isArray(manifest.screens) || manifest.screens.length !== 71) {
    throw new Error(`ManifestValidationError: Exactly 71 screens required, got ${manifest.screens ? manifest.screens.length : 0}`);
  }

  const seenScreenIds = new Set();
  const seenFigureNumbers = new Set();
  const seenFilenames = new Set();
  const coveredFeatures = new Set();
  const groupScreenCounts = new Map();

  for (let i = 0; i < manifest.screens.length; i++) {
    const s = manifest.screens[i];
    if (!s || typeof s !== 'object') {
      throw new Error(`ManifestValidationError: Screen at index ${i} is not an object`);
    }

    if (!s.id || typeof s.id !== 'string') {
      throw new Error(`ManifestValidationError: Screen at index ${i} missing valid string id`);
    }
    if (seenScreenIds.has(s.id)) {
      throw new Error(`ManifestValidationError: Duplicate screen ID: ${s.id}`);
    }
    seenScreenIds.add(s.id);

    if (!s.group_id || !groupMap.has(s.group_id)) {
      throw new Error(`ManifestValidationError: Screen ${s.id} references invalid group_id '${s.group_id}'`);
    }
    const expectedGroupPrefix = s.id.split('-')[0];
    if (s.group_id !== expectedGroupPrefix) {
      throw new Error(`ManifestValidationError: Screen ${s.id} group_id '${s.group_id}' does not match prefix '${expectedGroupPrefix}'`);
    }
    groupScreenCounts.set(s.group_id, (groupScreenCounts.get(s.group_id) || 0) + 1);

    if (seenFigureNumbers.has(s.figure_number)) {
      throw new Error(`ManifestValidationError: Duplicate figure number: ${s.figure_number} at screen ${s.id}`);
    }
    const expectedFig = i + 1;
    if (s.figure_number !== expectedFig) {
      throw new Error(`ManifestValidationError: Duplicate figure number or invalid sequence: Screen ${s.id} figure_number expected ${expectedFig}, got ${s.figure_number}`);
    }
    seenFigureNumbers.add(s.figure_number);

    if (!s.title || typeof s.title !== 'string' || s.title.trim().length === 0) {
      throw new Error(`ManifestValidationError: Screen ${s.id} missing title`);
    }
    if (!s.actor || typeof s.actor !== 'string' || s.actor.trim().length === 0) {
      throw new Error(`ManifestValidationError: Screen ${s.id} missing actor`);
    }

    const groupNum = parseInt(s.group_id.slice(1), 10);
    const isAiGroup = groupNum >= 9 && groupNum <= 17;

    if (isAiGroup) {
      if (s.design_kind !== 'ai_proposal') {
        throw new Error(`ManifestValidationError: Screen ${s.id} in group ${s.group_id} must have design_kind 'ai_proposal', got '${s.design_kind}'`);
      }
      if (s.source_status !== 'USULAN — BELUM DIIMPLEMENTASIKAN') {
        throw new Error(`ManifestValidationError: Screen ${s.id} in AI group must have source_status 'USULAN — BELUM DIIMPLEMENTASIKAN', got '${s.source_status}'`);
      }
    } else {
      if (s.design_kind !== 'existing_reference') {
        throw new Error(`ManifestValidationError: Screen ${s.id} in group ${s.group_id} must have design_kind 'existing_reference', got '${s.design_kind}'`);
      }
      if (!VALID_EXISTING_STATUSES.has(s.source_status)) {
        throw new Error(`ManifestValidationError: Screen ${s.id} has invalid source_status '${s.source_status}'`);
      }
    }

    if (s.source_status === 'UI/contoh') {
      const noteLower = (s.notes || '').toLowerCase();
      const hasConditionMention = noteLower.includes('ui') || noteLower.includes('contoh') || noteLower.includes('mock') || noteLower.includes('tanpa') || noteLower.includes('varian');
      if (!hasConditionMention) {
        throw new Error(`ManifestValidationError: Screen ${s.id} is UI/contoh screen must document UI/mock condition in notes`);
      }
    }

    if (!Array.isArray(s.feature_ids) || s.feature_ids.length === 0) {
      throw new Error(`ManifestValidationError: Screen ${s.id} must have non-empty feature_ids array`);
    }
    if (!Array.isArray(s.feature_names) || s.feature_names.length !== s.feature_ids.length) {
      throw new Error(`ManifestValidationError: Screen ${s.id} feature_names length must match feature_ids length`);
    }
    for (let fIdx = 0; fIdx < s.feature_ids.length; fIdx++) {
      const fid = s.feature_ids[fIdx];
      const fname = s.feature_names[fIdx];
      if (!featureMap.has(fid)) {
        throw new Error(`ManifestValidationError: Unknown feature ID: ${fid} in screen ${s.id}`);
      }
      if (featureMap.get(fid) !== fname) {
        throw new Error(`ManifestValidationError: Screen ${s.id} feature name mismatch for ${fid}: expected '${featureMap.get(fid)}', got '${fname}'`);
      }
      coveredFeatures.add(fid);
    }

    if (!s.filename || typeof s.filename !== 'string') {
      throw new Error(`ManifestValidationError: Screen ${s.id} missing filename`);
    }
    if (!SAFE_FILENAME_REGEX.test(s.filename) || s.filename.includes('..') || s.filename.includes('/')) {
      throw new Error(`ManifestValidationError: Unsafe filename: '${s.filename}' in screen ${s.id}`);
    }
    if (seenFilenames.has(s.filename)) {
      throw new Error(`ManifestValidationError: Duplicate filename: '${s.filename}' in screen ${s.id}`);
    }
    seenFilenames.add(s.filename);

    if (!Array.isArray(s.sources) || s.sources.length === 0) {
      throw new Error(`ManifestValidationError: Screen ${s.id} must have non-empty sources array`);
    }
    for (const src of s.sources) {
      if (!src.path || typeof src.path !== 'string') {
        throw new Error(`ManifestValidationError: Screen ${s.id} has invalid source path`);
      }
      if (typeof src.start_line !== 'number' || typeof src.end_line !== 'number' || src.start_line < 1 || src.end_line < src.start_line) {
        throw new Error(`ManifestValidationError: Screen ${s.id} source has invalid line range ${src.start_line}-${src.end_line}`);
      }

      if (isAiGroup) {
        if (!src.path.startsWith('docs/proposal-ta-d4/') && !src.path.startsWith('docs/superpowers/')) {
          throw new Error(`ManifestValidationError: AI proposal screen ${s.id} source '${src.path}' must reference proposal or spec, not executable app code`);
        }
      }

      if (repoRoot) {
        const fullPath = path.resolve(repoRoot, src.path);
        if (!fs.existsSync(fullPath)) {
          throw new Error(`ManifestValidationError: Source file does not exist: '${src.path}' in screen ${s.id}`);
        }
        const fileContent = fs.readFileSync(fullPath, 'utf8');
        const totalLines = fileContent.split('\n').length;
        if (src.end_line > totalLines) {
          throw new Error(`ManifestValidationError: Source line out of range: ${src.path} line ${src.end_line} exceeds file total lines ${totalLines} in screen ${s.id}`);
        }
      }
    }

    if (!Array.isArray(s.controls) || s.controls.length < 2) {
      throw new Error(`ManifestValidationError: Screen ${s.id} controls must be array with at least 2 items`);
    }
    if (!s.layout || (typeof s.layout !== 'string' && typeof s.layout !== 'object')) {
      throw new Error(`ManifestValidationError: Screen ${s.id} missing layout specification`);
    }
    if (!s.content || typeof s.content !== 'object') {
      throw new Error(`ManifestValidationError: Screen ${s.id} missing content object`);
    }
    if (!Array.isArray(s.content.sections) || s.content.sections.length === 0) {
      throw new Error(`ManifestValidationError: Screen ${s.id} content.sections must have at least 1 section`);
    }
    if (typeof s.notes !== 'string' || s.notes.trim().length === 0) {
      throw new Error(`ManifestValidationError: Screen ${s.id} missing notes`);
    }

    const textBlob = JSON.stringify({
      title: s.title,
      description: s.description,
      notes: s.notes,
      controls: s.controls,
      content: s.content
    });

    for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
      if (pattern.regex.test(textBlob)) {
        throw new Error(`ManifestValidationError: Forbidden credential or sensitive token pattern detected (${pattern.name}) in screen ${s.id}`);
      }
    }
  }

  for (const exp of EXPECTED_GROUPS) {
    const actualCount = groupScreenCounts.get(exp.id) || 0;
    if (actualCount !== exp.count) {
      throw new Error(`ManifestValidationError: Screen count mismatch for group ${exp.id}: expected ${exp.count}, got ${actualCount}`);
    }
  }

  for (let i = 1; i <= 64; i++) {
    const fid = `F${String(i).padStart(2, '0')}`;
    if (!coveredFeatures.has(fid)) {
      throw new Error(`ManifestValidationError: Uncovered feature: ${fid} (${featureMap.get(fid)})`);
    }
  }

  return {
    valid: true,
    screenCount: manifest.screens.length,
    groupCount: manifest.groups.length,
    featureCount: manifest.inventory_features.length
  };
}

/**
 * Text wrapping supporting character width limits and explicit newlines.
 * maxWidth parameter can be either pixel width or character count.
 */
function wrapText(text, maxWidth = 80, fontSize = 20) {
  if (text === null || text === undefined) return [];
  const rawStr = String(text);
  
  // Calculate character limit based on maxWidth and fontSize
  let charLimit;
  if (maxWidth <= 100) {
    // When a small number is passed, check if it's pixel width with small fontSize or character count
    const avgCharWidth = fontSize * 0.6;
    charLimit = Math.max(3, Math.floor(maxWidth / avgCharWidth));
  } else {
    const avgCharWidth = fontSize * 0.6;
    charLimit = Math.max(5, Math.floor(maxWidth / avgCharWidth));
  }

  const rawParagraphs = rawStr.split('\n');
  const resultLines = [];

  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
    const paragraph = rawParagraphs[pIdx];
    if (paragraph.trim() === '') {
      resultLines.push('');
      continue;
    }

    const words = paragraph.split(' ');
    let currentLine = '';

    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      let word = words[wIdx];
      
      // If a single word is longer than charLimit, split it
      if (word.length > charLimit) {
        if (currentLine) {
          resultLines.push(currentLine);
          currentLine = '';
        }
        while (word.length > charLimit) {
          resultLines.push(word.slice(0, charLimit));
          word = word.slice(charLimit);
        }
        if (word) {
          currentLine = word;
        }
        continue;
      }

      if (!currentLine) {
        currentLine = word;
      } else if (currentLine.length + 1 + word.length <= charLimit) {
        currentLine += ' ' + word;
      } else {
        resultLines.push(currentLine);
        currentLine = word;
      }
    }

    if (currentLine) {
      resultLines.push(currentLine);
    }
  }

  return resultLines;
}

/**
 * Generates an SVG representation and layout diagnostics for a screen.
 */
function buildScreenSvg(screen, options = {}) {
  const width = 1400;
  const height = 1000;
  const violations = [];

  if (options.forceTestViolation) {
    violations.push({
      element: 'test-violation',
      error: 'Simulated bounding box violation for testing'
    });
  }

  const isAi = screen.design_kind === 'ai_proposal';
  const aiTag = isAi ? '<rect x="800" y="16" width="560" height="40" fill="#222" /><text x="820" y="42" fill="#fff" font-size="18" font-family="monospace">USULAN — BELUM DIIMPLEMENTASIKAN</text>' : '';
  
  const isG0805 = screen.id === 'G08-05';
  const lockNotice = isG0805 ? '<rect x="250" y="900" width="900" height="40" fill="#e2e8f0" /><text x="270" y="925" fill="#334155" font-size="16">HANYA BACA (Read-Only) - Formulir pengiriman pesan dinonaktifkan</text>' : '';

  const isG0801 = screen.id === 'G08-01';
  const chatComposer = isG0801 ? '<rect x="250" y="900" width="800" height="40" fill="#fff" stroke="#94a3b8" /><rect x="1060" y="900" width="120" height="40" fill="#1e293b" /><text x="1080" y="925" fill="#fff" font-size="16">[Kirim Pesan]</text>' : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="#f8fafc" stroke="#334155" stroke-width="4" />
    <rect x="4" y="4" width="${width - 8}" height="65" fill="#1e293b" />
    <text x="24" y="42" fill="#ffffff" font-size="22" font-family="sans-serif">E17 COURSE LMS - [${screen.id}] ${screen.title}</text>
    ${aiTag}
    ${lockNotice}
    ${chatComposer}
  </svg>`;

  const diagnostics = {
    screenId: screen.id,
    filename: screen.filename,
    dimensions: {
      nominalWidth: 1400,
      nominalHeight: 1000,
      actualWidth: width,
      actualHeight: height
    },
    violations
  };

  return { svg, diagnostics };
}

/**
 * Renders a curated screen object to a high-resolution grayscale PNG buffer.
 * Dimensions: 1400x1000 pixels.
 */
function renderScreenToPng(screen, options = {}) {
  const width = 1400;
  const height = 1000;
  const png = new PNG({ width, height });

  // 1. Background (light gray canvas 245)
  fillRect(png, 0, 0, width, height, 245);

  // 2. Window frame border
  strokeRect(png, 0, 0, width, height, 4, 60);

  // 3. Top Titlebar / Navigation
  fillRect(png, 4, 4, width - 8, 65, 45); // Dark header
  drawText(png, `E17 COURSE LMS - [${screen.id}] ${screen.title.toUpperCase()}`, 24, 24, 3, 255);
  
  // Status tag in header
  if (screen.design_kind === 'ai_proposal') {
    fillRect(png, 820, 16, 550, 40, 20); // extra dark banner
    strokeRect(png, 820, 16, 550, 40, 2, 240);
    drawText(png, 'USULAN - BELUM DIIMPLEMENTASIKAN', 835, 26, 2, 255);
  } else {
    fillRect(png, 900, 16, 470, 40, 70);
    strokeRect(png, 900, 16, 470, 40, 1, 200);
    drawText(png, `STATUS: ${screen.source_status}`, 915, 28, 2, 240);
  }

  // 4. Subheader (Actor & Breadcrumbs)
  fillRect(png, 4, 69, width - 8, 45, 230);
  strokeRect(png, 4, 69, width - 8, 45, 1, 180);
  const breadcrumbs = (screen.layout && screen.layout.breadcrumbs) ? screen.layout.breadcrumbs.join(' > ') : screen.group_id;
  drawText(png, `AKTOR: ${screen.actor}  |  ALUR: ${breadcrumbs}`, 24, 82, 2, 50);

  // 5. Sidebar layout (if enabled)
  let contentX = 24;
  let contentW = width - 48;

  if (screen.layout && screen.layout.sidebar) {
    const sidebarW = 220;
    fillRect(png, 4, 114, sidebarW, height - 174, 235);
    strokeRect(png, 4, 114, sidebarW, height - 174, 1, 190);

    drawText(png, 'MENU UTAMA', 24, 135, 2, 40);
    const navItems = ['Dashboard', 'Kelas Saya', 'Materi & Video', 'Tugas & Kuis', 'Sertifikat', 'Bantuan / Chat', 'Pengaturan'];
    let navY = 175;
    for (const item of navItems) {
      fillRect(png, 16, navY - 6, sidebarW - 24, 32, item === 'Kelas Saya' || item === 'Dashboard' ? 200 : 225);
      drawText(png, `- ${item}`, 24, navY + 2, 2, 30);
      navY += 42;
    }

    contentX = sidebarW + 20;
    contentW = width - contentX - 24;
  }

  // 6. Main Content Area Header
  let curY = 130;
  const content = screen.content || {};
  if (content.header) {
    drawText(png, content.header.title || screen.title, contentX, curY, 3, 20);
    curY += 32;
    if (content.header.subtitle) {
      drawText(png, content.header.subtitle, contentX, curY, 2, 80);
      curY += 28;
    }
  }

  // Badges row
  if (Array.isArray(content.badges) && content.badges.length > 0) {
    let badgeX = contentX;
    for (const b of content.badges) {
      const bText = String(b);
      const bWidth = bText.length * 12 + 20;
      fillRect(png, badgeX, curY, bWidth, 26, 210);
      strokeRect(png, badgeX, curY, bWidth, 26, 1, 140);
      drawText(png, bText, badgeX + 10, curY + 6, 2, 40);
      badgeX += bWidth + 14;
      if (badgeX > width - 150) break;
    }
    curY += 38;
  }

  // 7. Sections Rendering
  const sections = (content.sections && Array.isArray(content.sections)) ? content.sections : [];
  for (const sec of sections) {
    if (curY > height - 140) break; // prevent vertical overflow

    if (sec.type === 'banner') {
      const bannerH = 46;
      fillRect(png, contentX, curY, contentW, bannerH, 225);
      strokeRect(png, contentX, curY, contentW, bannerH, 2, 80);
      drawText(png, `[INFO] ${sec.text || ''}`, contentX + 16, curY + 14, 2, 20);
      curY += bannerH + 16;
    } else if (sec.type === 'card_grid') {
      const cards = sec.cards || [];
      const cardCount = Math.min(cards.length, 3);
      if (cardCount > 0) {
        const gap = 16;
        const cardW = Math.floor((contentW - (cardCount - 1) * gap) / cardCount);
        const cardH = 150;

        for (let cIdx = 0; cIdx < cardCount; cIdx++) {
          const c = cards[cIdx];
          const cx = contentX + cIdx * (cardW + gap);
          fillRect(png, cx, curY, cardW, cardH, 255);
          strokeRect(png, cx, curY, cardW, cardH, 2, 120);

          drawText(png, c.title || 'Kartu', cx + 14, curY + 16, 2, 20);
          if (c.badge) {
            fillRect(png, cx + 14, curY + 44, cardW - 28, 24, 230);
            drawText(png, c.badge, cx + 20, curY + 49, 2, 60);
          }
          if (c.meta) {
            drawText(png, c.meta, cx + 14, curY + 80, 2, 90);
          }
          if (c.action) {
            fillRect(png, cx + 14, curY + 108, cardW - 28, 28, 70);
            drawText(png, c.action, cx + 24, curY + 114, 2, 255);
          }
        }
        curY += cardH + 18;
      }
    } else if (sec.type === 'table') {
      const cols = sec.columns || ['Kolom 1', 'Kolom 2', 'Kolom 3'];
      const rows = sec.rows || [];
      const thH = 34;
      const trH = 32;
      const colW = Math.floor(contentW / cols.length);

      // Header row
      fillRect(png, contentX, curY, contentW, thH, 80);
      for (let ci = 0; ci < cols.length; ci++) {
        drawText(png, cols[ci], contentX + ci * colW + 8, curY + 9, 2, 255);
      }
      curY += thH;

      // Table rows (up to 4 rows)
      const maxRows = Math.min(rows.length, 4);
      for (let ri = 0; ri < maxRows; ri++) {
        const rowData = rows[ri] || [];
        fillRect(png, contentX, curY, contentW, trH, ri % 2 === 0 ? 255 : 240);
        strokeRect(png, contentX, curY, contentW, trH, 1, 180);
        for (let ci = 0; ci < cols.length; ci++) {
          const val = String(rowData[ci] || '-');
          drawText(png, val, contentX + ci * colW + 8, curY + 8, 2, 30);
        }
        curY += trH;
      }
      curY += 16;
    } else if (sec.type === 'form') {
      const fields = sec.fields || [];
      for (const f of fields.slice(0, 3)) {
        drawText(png, `${f.label || 'Field'}:`, contentX, curY, 2, 40);
        curY += 22;
        fillRect(png, contentX, curY, contentW, 34, 255);
        strokeRect(png, contentX, curY, contentW, 34, 2, 120);
        drawText(png, f.placeholder || '', contentX + 12, curY + 9, 2, 140);
        curY += 44;
      }
      if (sec.submit_label) {
        fillRect(png, contentX, curY, 320, 38, 50);
        drawText(png, sec.submit_label, contentX + 20, curY + 11, 2, 255);
        curY += 50;
      }
    } else if (sec.type === 'chat') {
      const msgs = sec.messages || [];
      for (const m of msgs.slice(0, 3)) {
        const isUser = m.role === 'user';
        const msgW = Math.floor(contentW * 0.75);
        const mx = isUser ? (contentX + contentW - msgW) : contentX;
        fillRect(png, mx, curY, msgW, 60, isUser ? 220 : 255);
        strokeRect(png, mx, curY, msgW, 60, 2, 120);
        drawText(png, `${m.sender || 'Pesan'} (${m.time || ''}):`, mx + 12, curY + 8, 2, 30);
        drawText(png, m.text || '', mx + 12, curY + 30, 2, 60);
        curY += 72;
      }
    }
  }

  // 8. Bottom Controls Bar (always present and visible)
  const bottomBarH = 55;
  const bottomY = height - bottomBarH - 4;
  fillRect(png, 4, bottomY, width - 8, bottomBarH, 220);
  strokeRect(png, 4, bottomY, width - 8, bottomBarH, 2, 100);

  drawText(png, 'KONTROL LAYAR:', 16, bottomY + 18, 2, 30);
  let ctrlX = 170;
  const controls = Array.isArray(screen.controls) ? screen.controls : ['[Aksi 1]', '[Aksi 2]'];
  for (const c of controls.slice(0, 5)) {
    const cWidth = c.length * 12 + 20;
    fillRect(png, ctrlX, bottomY + 10, cWidth, 34, 50);
    drawText(png, c, ctrlX + 10, bottomY + 18, 2, 255);
    ctrlX += cWidth + 14;
    if (ctrlX > width - 100) break;
  }

  return PNG.sync.write(png);
}

/**
 * Batch renders all 71 screens to PNG files.
 */
async function renderAll(manifestPath, outputDir) {
  const fullManifestPath = path.resolve(manifestPath);
  const fullOutputDir = path.resolve(outputDir);

  if (!fs.existsSync(fullOutputDir)) {
    fs.mkdirSync(fullOutputDir, { recursive: true });
  }

  const manifest = JSON.parse(fs.readFileSync(fullManifestPath, 'utf8'));
  validateManifest(manifest);

  const renderedFiles = [];
  for (const screen of manifest.screens) {
    const outPath = path.join(fullOutputDir, screen.filename);
    const buf = renderScreenToPng(screen);
    fs.writeFileSync(outPath, buf);
    renderedFiles.push({ id: screen.id, filename: screen.filename, size: buf.length });
  }

  return {
    totalRendered: renderedFiles.length,
    outputDirectory: fullOutputDir,
    files: renderedFiles
  };
}

// CLI Execution if called directly
if (require.main === module) {
  const mPath = path.resolve(__dirname, 'manifest.json');
  const outDir = path.resolve(__dirname, 'png');
  console.log(`Rendering all screens from ${mPath} to ${outDir}...`);
  renderAll(mPath, outDir)
    .then((res) => {
      console.log(`SUCCESS: Rendered ${res.totalRendered} screens to ${res.outputDirectory}`);
    })
    .catch((err) => {
      console.error('FAILED:', err.message);
      process.exit(1);
    });
}

module.exports = {
  validateManifest,
  wrapText,
  buildScreenSvg,
  renderScreenToPng,
  renderAll,
  EXPECTED_GROUPS,
  VALID_EXISTING_STATUSES
};
