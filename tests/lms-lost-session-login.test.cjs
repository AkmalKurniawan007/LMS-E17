const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('LMS lost-session guards go to /login, not the buyer login', () => {
  const layout = read('src/app/(lms)/layout.tsx');
  assert.doesNotMatch(layout, /redirect\('\/pembeli\/login'\)/);
  assert.equal((layout.match(/redirect\(loginTarget\)/g) || []).length, 3);
  assert.match(layout, /redirect\('\/pembeli\/kelas-saya'\)/);
  assert.match(read('src/app/(lms)/(dashboard)/siswa/page.tsx'), /redirect\("\/login\?next=%2Fsiswa"\)/);
  assert.match(read('src/app/(lms)/(dashboard)/mentor/page.tsx'), /redirect\("\/login\?next=%2Fmentor"\)/);
  for (const f of ['siswa', 'mentor']) assert.doesNotMatch(read(`src/app/(lms)/(dashboard)/${f}/page.tsx`), /pembeli\/login/);
});
