const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');

const source = (path) => readFileSync(resolve(__dirname, '..', path), 'utf8');
const admin = (path) => source(`src/app/(lms)/(dashboard)/admin/${path}`);
const sidebar = source('src/components/layout/sidebar.tsx');
const dashboard = admin('marketing/dashboard/page.tsx');
const catalog = admin('marketing/programs/page.tsx');
const programs = admin('programs/[programId]/page.tsx');
const orders = admin('marketing/orders/page.tsx');
const programActions = admin('marketing/program-actions.ts');
const orderActions = admin('marketing/actions.ts');
const registration = admin('batches/[batchId]/mentoring-registration.tsx');

test('Admin sidebar and dashboard display Course as the area name', () => {
  assert.match(sidebar, />\s*Course\s*<\/button>/);
  assert.match(sidebar, /name: "Dashboard Course"/);
  assert.match(dashboard, />Dashboard Course<\/h1>/);
  assert.match(dashboard, /konversi di E17 Course\./);
  assert.match(dashboard, />Edit Course<\/p>/);
});

test('Admin program integration and curriculum editor refer to Course', () => {
  assert.match(catalog, /title="Salin silabus Course ini ke blueprint LMS"/);
  assert.match(catalog, /mengisi halaman Course\./);
  assert.match(programs, />Integrasi Course<\/label>/);
  assert.match(programs, /silabus publik Course\./);
  assert.match(programs, /Sinkronkan ke Course/);
  assert.match(programs, /<strong>Course &gt; Program &amp; Video<\/strong>/);
  assert.match(programs, /berhasil disinkronkan ke Course/);
  assert.match(programs, /sinkronisasi ke Course gagal/);
  assert.match(programs, /kurikulum diselaraskan dengan Course\./);
});

test('Order and batch mapping guidance refers to program Course', () => {
  assert.match(orders, /Harap edit program Course ini terlebih dahulu\./);
  assert.match(orderActions, /error: 'Program Course tidak ditemukan'/);
  assert.match(programActions, /error: 'Program Course tidak ditemukan\.'/);
  assert.match(programActions, /Program Course ini belum dipetakan ke program LMS/);
  assert.match(programActions, /Tidak ada program Course yang terhubung dengan program LMS ini/);
  assert.match(programActions, /Gagal sinkronisasi ke Course\./);
  assert.match(registration, /program_not_mapped: "Program batch belum terhubung ke program Course\."/);
});

test('Course keeps the existing admin links, internal mode, and guards', () => {
  assert.match(sidebar, /useState<"lms" \| "marketing">\("lms"\)/);
  assert.match(sidebar, /pathname\.startsWith\("\/admin\/marketing"\)/);
  assert.match(sidebar, /\{role === "Super Admin" && \([\s\S]*?setAdminMode\("marketing"\)\s*router\.push\("\/admin\/marketing\/dashboard"\)/);
  assert.match(sidebar, /name: "Program & Video", href: "\/admin\/marketing\/programs"/);
  assert.match(dashboard, /href="\/admin\/marketing\/orders"/);
  assert.match(dashboard, /href="\/admin\/marketing"/);
  for (const [file, action] of [
    [orderActions, 'getProgramBatches'],
    [programActions, 'syncMarketingCurriculumWithLms'],
    [programActions, 'syncCurriculumToMarketing'],
  ]) {
    const body = file.split(`export async function ${action}(`)[1]?.split('export async function ')[0] ?? '';
    assert.match(body, /const auth = await verifyMarketingAdmin\(supabase\)\s*if \(!auth\.ok\) return \{ success: false, error: auth\.error \}[\s\S]*?\.from\('marketing_programs'\)/, action);
  }
});
