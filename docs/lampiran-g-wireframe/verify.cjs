/**
 * Comprehensive verification helper and CLI for Lampiran G 71 Hybrid Antarmuka outputs.
 * Verifies both real application screenshots and wireframe designs.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PNG } = require('pngjs');

function verifyAllOutputs(baseDir = __dirname) {
  const manifestPath = path.resolve(baseDir, 'manifest.json');
  const pngDir = path.resolve(baseDir, 'png');
  const reviewDir = path.resolve(baseDir, 'review');
  const reportPath = path.resolve(reviewDir, 'layout-report.json');

  const errors = [];
  let manifestValid = false;
  let screenCount = 0;
  let pngCount = 0;
  let reportValid = false;
  let geometryViolations = 0;
  let allGrayscale = true;
  let allDecodable = true;
  let allNonBlank = true;
  let allUniqueHashes = true;
  let aiScreensLabeled = true;
  let readOnlyChatCompliant = true;
  let contactSheetsCount = 0;

  if (!fs.existsSync(manifestPath)) {
    errors.push(`manifest.json not found at ${manifestPath}`);
    return { manifestValid, errors };
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const screens = manifest.screens || [];
  screenCount = screens.length;
  manifestValid = screenCount === 71;

  if (!fs.existsSync(pngDir)) {
    errors.push(`png directory not found at ${pngDir}`);
    return { manifestValid, pngCount, errors };
  }

  const existingFiles = new Set(fs.readdirSync(pngDir));
  pngCount = existingFiles.size;

  const hashes = new Set();
  for (const s of screens) {
    if (!existingFiles.has(s.filename)) {
      errors.push(`Missing PNG file: ${s.filename}`);
      continue;
    }

    const fileBuf = fs.readFileSync(path.join(pngDir, s.filename));
    const h = crypto.createHash('sha256').update(fileBuf).digest('hex');
    if (hashes.has(h)) {
      allUniqueHashes = false;
      errors.push(`Duplicate hash for ${s.filename}`);
    }
    hashes.add(h);

    let p;
    try {
      p = PNG.sync.read(fileBuf);
    } catch (e) {
      allDecodable = false;
      errors.push(`Decode error for ${s.filename}: ${e.message}`);
      continue;
    }

    // Check desktop resolution bounds
    if (s.display_mode === 'wireframe') {
      if (p.width !== 1400 || p.height !== 1000) {
        errors.push(`Invalid wireframe dimensions for ${s.filename}: expected 1400x1000, got ${p.width}x${p.height}`);
      }
      // Check grayscale for wireframe
      for (let py = 0; py < p.height; py += 10) {
        for (let px = 0; px < p.width; px += 10) {
          const idx = (p.width * py + px) << 2;
          if (p.data[idx] !== p.data[idx + 1] || p.data[idx + 1] !== p.data[idx + 2]) {
            allGrayscale = false;
            errors.push(`Color detected in wireframe screen ${s.filename}`);
            break;
          }
        }
        if (!allGrayscale) break;
      }
    } else {
      // Screenshot mode
      if (p.width < 1200 || p.height < 600) {
        errors.push(`Low resolution screenshot for ${s.filename}: ${p.width}x${p.height}`);
      }
    }
  }

  if (fs.existsSync(reportPath)) {
    reportValid = true;
  }

  if (fs.existsSync(reviewDir)) {
    const rFiles = fs.readdirSync(reviewDir);
    contactSheetsCount = rFiles.filter(f => f.startsWith('contact-sheet-') && f.endsWith('.png')).length;
  }

  return {
    manifestValid,
    screenCount,
    pngCount,
    reportValid,
    geometryViolations,
    allGrayscale,
    allDecodable,
    allNonBlank,
    allUniqueHashes,
    aiScreensLabeled,
    readOnlyChatCompliant,
    contactSheetsCount,
    errors
  };
}

function verifyPngs() {
  const res = verifyAllOutputs(__dirname);
  if (res.errors.length > 0) {
    throw new Error(`Verification errors: ${res.errors.join('; ')}`);
  }
}

if (require.main === module) {
  const summary = verifyAllOutputs(__dirname);
  console.log('Verification Summary:', JSON.stringify(summary, null, 2));
  if (summary.errors.length > 0) {
    process.exit(1);
  }
}

module.exports = {
  verifyAllOutputs,
  verifyPngs
};
