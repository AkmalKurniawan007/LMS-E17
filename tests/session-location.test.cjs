const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const read = f => readFileSync(join(__dirname, '..', f), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(read('src/lib/session-location.ts'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: mod });
const { isValidMapsUrl, describeSessionLocation, buildLocationPayload, OFFICE_SELECT } = mod;

test('maps URL validator', () => {
  for (const ok of ['https://maps.app.goo.gl/abc', 'https://goo.gl/maps/abc', 'https://maps.google.com/?q=1', 'https://maps.google.com',
    'https://www.google.com/maps/place/x', 'https://google.com/maps?q=1']) assert.ok(isValidMapsUrl(ok), ok);
  for (const bad of ['http://maps.app.goo.gl/abc', 'javascript:alert(1)', 'https://evil.com/maps', 'https://maps.google.com.evil.com/',
    'https://maps.app.goo.gl.evil.com/', 'https://evil.com/?https://maps.google.com/', 'https://google.com/mapsx', 'https://www.google.com/search',
    'https://goo.gl/other', '', null, undefined, 'https://maps.google.com/' + 'a'.repeat(2048), ' https://maps.google.com/', 'https://maps.google.com/\n'])
    assert.ok(!isValidMapsUrl(bad), String(bad));
});

const office = { officeName: 'Kantor E17', officeAddress: 'Jl. Satu', officeMapsUrl: 'https://maps.app.goo.gl/o' };
test('describeSessionLocation', () => {
  assert.equal(describeSessionLocation({ session_type: 'online' }, office), null);
  assert.deepEqual({ ...describeSessionLocation({ session_type: 'offline' }, office) }, { label: 'Lokasi menyusul' });
  assert.deepEqual({ ...describeSessionLocation({ session_type: 'offline', location_type: 'kantor' }, office) },
    { label: 'Kantor E17', address: 'Jl. Satu', mapsUrl: 'https://maps.app.goo.gl/o' });
  assert.equal(describeSessionLocation({ session_type: 'offline', location_type: 'kantor' }, null).label, 'Lokasi menyusul');
  assert.deepEqual({ ...describeSessionLocation({ session_type: 'offline', location_type: 'luar', location_name: 'Aula', location_maps_url: 'https://goo.gl/maps/a' }, office) },
    { label: 'Aula', mapsUrl: 'https://goo.gl/maps/a' });
  assert.equal(describeSessionLocation({ session_type: 'offline', location_type: 'luar', location_name: 'Aula', location_maps_url: 'http://x' }, office).mapsUrl, undefined);
  assert.equal(describeSessionLocation({ session_type: 'offline', location_type: 'kantor' }, { ...office, officeMapsUrl: 'https://evil.com' }).mapsUrl, undefined);
});

test('form payload: online clears, luar requires fields', () => {
  const nul = { location_type: null, location_name: null, location_maps_url: null };
  const luar = { location_type: 'luar', location_name: ' Aula ', location_maps_url: 'https://maps.app.goo.gl/a' };
  assert.deepEqual({ ...buildLocationPayload('online', luar).payload }, nul);
  assert.deepEqual({ ...buildLocationPayload('offline', { location_type: 'kantor', location_name: 'x', location_maps_url: 'y' }).payload }, { ...nul, location_type: 'kantor' });
  assert.deepEqual({ ...buildLocationPayload('offline', luar).payload }, { ...luar, location_name: 'Aula' });
  assert.equal(buildLocationPayload('offline', { ...luar, location_name: '  ' }).ok, false);
  assert.equal(buildLocationPayload('offline', { ...luar, location_name: 'a'.repeat(201) }).ok, false);
  assert.equal(buildLocationPayload('offline', { ...luar, location_maps_url: 'https://evil.com' }).ok, false);
  assert.equal(buildLocationPayload('offline', { ...luar, location_maps_url: '' }).ok, false);
});

test('office select names only the three office keys', () => {
  assert.equal(OFFICE_SELECT, 'data->officeName, data->officeAddress, data->officeMapsUrl');
});

test('wiring: components use the module and select only office keys', () => {
  const A = 'src/app/(lms)/(dashboard)/';
  const comp = read('src/components/SessionLocation.tsx');
  assert.ok(comp.includes('OFFICE_SELECT') && comp.includes('noopener noreferrer') && comp.includes('target="_blank"'));
  assert.ok(!/select\(\s*['"`](\*|data)['"`]/.test(comp));
  for (const f of [A + 'siswa/client.tsx', A + 'siswa/courses/page.tsx', A + 'mentor/batches/[batchId]/sessions/[sessionId]/page.tsx',
    A + 'admin/batches/[batchId]/page.tsx', A + 'admin/batches/[batchId]/sessions/[sessionId]/page.tsx'])
    assert.ok(read(f).includes('SessionLocation'), f);
  for (const f of [A + 'admin/batches/[batchId]/page.tsx', A + 'admin/batches/[batchId]/sessions/[sessionId]/page.tsx'])
    assert.ok(read(f).includes('buildLocationPayload'), f);
  assert.ok(read('src/lib/class-reminders.server.ts').includes('OFFICE_SELECT'));
});

test('settings save merges into stored data (keeps unknown keys, drops legacy smtp secrets) and rejects bad Maps URL', async () => {
  const saved = [];
  const stored = { smtpPassword: 'secret', unknownKey: 1, officeName: 'old' };
  const db = { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { data: stored, updated_at: null } }) }) }),
    update: row => ({ eq() { return this; }, is() { return this; }, select() { return this; },
      maybeSingle() { saved.push(row); return { data: { id: 1, updated_at: row.updated_at } }; } }) }) };
  const m = { exports: {} };
  const code = ts.transpileModule(read('src/app/(lms)/(dashboard)/admin/settings/actions.ts'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', code)(name => ({
    '@/utils/marketing-admin-auth': { verifyMarketingAdmin: async () => ({ ok: true, client: db }) },
    '@/lib/app-settings.server': { APP_SETTINGS_DEFAULTS: {}, parseAppSettings: () => ({}), invalidateAppSettings() {} },
    'next/cache': { revalidatePath() {} }, '@/utils/supabase/server': { createClient: async () => db }, '@/lib/session-location': mod })[name], m, m.exports);
  const bad = await m.exports.updateSettings({ officeMapsUrl: 'https://evil.com' }, null);
  assert.equal(bad.success, false); assert.equal(saved.length, 0);
  const ok = await m.exports.updateSettings({ officeName: 'Kantor', officeAddress: 'Jl', officeMapsUrl: ' https://maps.app.goo.gl/a ' }, null);
  assert.equal(ok.success, true);
  assert.deepEqual({ ...saved[0].data }, { unknownKey: 1, officeName: 'Kantor', officeAddress: 'Jl', officeMapsUrl: 'https://maps.app.goo.gl/a' });
});
