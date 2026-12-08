const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { createClient } = require('@supabase/supabase-js');

const src = path.resolve(__dirname, '../src');
const actionsPath = path.join(src, 'app/(lms)/(dashboard)/admin/forms/actions.ts');
const routePath = path.join(src, 'app/api/admin/registration-forms/[formId]/header/route.ts');
const sidebarPath = path.join(src, 'components/layout/sidebar.tsx');
const uuid = (n) => `a0000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const [form, other, actor, section] = [1, 2, 3, 4].map(uuid);
const header = `${form}/${uuid(5)}.jpg`;
const origin = 'https://offline.test';
const jpg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0);
const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const limit = 2 * 1024 * 1024;

function load(filename, aliases) {
  assert.ok(fs.existsSync(filename), `Belum diimplementasikan: ${path.basename(filename)}`);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = new Module(filename, module);
  mod.require = (name) => Object.hasOwn(aliases, name) ? aliases[name] : require(name);
  mod._compile(compiled.outputText, filename);
  return mod.exports;
}

const validation = load(path.join(src, 'lib/registration-form.ts'), {});
const definition = {
  id: form, slug: 'form-uji', title: 'Form uji', description: '', theme_color: '#243B53',
  header_image_path: header, is_open: true, definition_version: 4,
  sections: [{ id: section, position: 0, title: 'Data Peserta', description: '', archived_at: null }],
  questions: validation.DEFAULT_SYSTEM_QUESTIONS.map((q, position) => ({
    ...q, id: uuid(position + 10), position, section_id: section, help_text: '', archived_at: null,
  })),
};

function fixture({ role = 'admin', exists = true, rpcError = null } = {}) {
  const calls = [];
  const sessionClient = createClient(origin, 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input) => {
      const url = new URL(input);
      calls.push({ query: url });
      assert.equal(url.pathname, '/rest/v1/registration_forms');
      const select = url.searchParams.get('select');
      assert.doesNotMatch(select, /created_by|reviewed_by|answers|\*/);
      const { id, slug, title, is_open } = definition;
      // Real schema: questions only reference sections (form_id, section_id), so they must be embedded under sections.
      const { sections, questions, ...formRow } = definition;
      const nested = { ...formRow, sections: sections.map((s) => ({ ...s, questions: questions.filter((q) => q.section_id === s.id) })) };
      const rows = select.includes('registration_form_sections(') ? [nested]
        : select.includes('registration_responses(count)') ? [{ id, slug, title, is_open, registration_responses: [{ count: 7 }] }]
        : [{ id }];
      return Response.json(exists && url.searchParams.get('id') !== `eq.${other}` ? rows : [], {
        headers: { 'content-range': '0-0/1' },
      });
    } },
  });
  const aliases = {
    'server-only': {},
    'next/cache': { revalidatePath: (value) => calls.push({ revalidate: value }) },
    '@/lib/registration-form': validation,
    '@/lib/sensitive-read-auth.server': {
      verifyAdminSensitiveRead: async () => {
        calls.push('auth');
        return role ? { ok: true, role, userId: actor, sessionClient } : { ok: false, status: 401, error: 'private' };
      },
      isStrictUuid: (s) => typeof s === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s) && s.length === 36,
    },
    '@/utils/supabase/admin': { createAdminClient: () => {
      calls.push('service');
      return {
        rpc: async (name, args) => {
          calls.push({ name, args });
          return { error: rpcError, data: name === 'create_registration_form_v1'
            ? { id: form, slug: args.p_slug, definition_version: 1 }
            : { id: form, slug: args.p_definition.slug, definition_version: args.p_expected_version + 1, is_open: args.p_definition.is_open } };
        },
        storage: { from: (bucket) => ({
          upload: async (...args) => { calls.push({ bucket, upload: args }); return { error: null }; },
          createSignedUrl: async (...args) => {
            calls.push({ bucket, sign: args });
            return { error: null, data: { signedUrl: `${origin}/signed` } };
          },
        }) },
      };
    } },
  };
  return { calls, actions: () => load(actionsPath, aliases), route: () => load(routePath, aliases) };
}

function request(bytes, mime = 'image/jpeg', extra = {}, requestOrigin = origin) {
  return new Request(`${requestOrigin}/api/admin/registration-forms/${form}/header`, {
    method: 'POST', headers: { origin, 'content-type': mime, ...extra }, body: bytes, duplex: 'half',
  });
}
const params = (id = form) => ({ params: Promise.resolve({ formId: id }) });

for (const role of [null, 'mentor']) test(`${role ?? 'anonim'} ditolak sebelum akses data atau Storage`, async () => {
  const { actions, route, calls } = fixture({ role });
  const api = actions();
  for (const result of [api.listForms(), api.getForm(form), api.createForm('Coba'), api.saveForm(definition)]) {
    const resolved = await result;
    assert.equal(resolved.ok, false);
    assert.doesNotMatch(resolved.error, /private/);
  }
  assert.equal((await route().POST(request(jpg), params())).status, role ? 403 : 401);
  assert.deepEqual(calls, Array(5).fill('auth'));
});

test('daftar menghitung jawaban lewat relasi RLS dan editor hanya memuat bagian/pertanyaan aktif', async () => {
  const { actions, calls } = fixture();
  const api = actions();
  assert.deepEqual((await api.listForms()).forms, [{ id: form, slug: 'form-uji', title: 'Form uji', is_open: true, responseCount: 7 }]);
  const editor = await api.getForm(form.toUpperCase());
  assert.deepEqual(editor, { ok: true, definition, headerImageUrl: `${origin}/signed` });
  const [list, detail] = calls.flatMap((call) => call.query ? [call.query.searchParams] : []);
  assert.match(list.get('select'), /registration_responses\(count\)/);
  assert.equal(detail.get('id'), `eq.${form}`);
  assert.equal(detail.get('sections.archived_at'), 'is.null');
  assert.match(detail.get('select'), /registration_form_sections\([^)]*registration_form_questions\(/);
  assert.equal(detail.get('sections.questions.archived_at'), 'is.null');
  assert.equal(detail.get('questions.archived_at'), null);
  assert.deepEqual(calls.find((call) => call.sign), { bucket: 'registration-headers', sign: [header, 60] });
});

test('buat form tertutup dengan delapan pertanyaan melalui satu RPC create yang diuji Task 1', async () => {
  const { actions, calls } = fixture();
  const api = actions();
  assert.equal((await api.createForm('   ')).ok, false);
  assert.deepEqual(calls, ['auth']);
  assert.deepEqual(await api.createForm('  Form Uji  '), { ok: true, id: form });
  const writes = calls.filter((call) => call.name);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, 'create_registration_form_v1');
  assert.equal(writes[0].args.p_actor_id, actor);
  assert.equal(writes[0].args.p_title, 'Form Uji');
  assert.match(writes[0].args.p_slug, /^form-uji-[a-f0-9]+$/);
  assert.deepEqual(Object.keys(writes[0].args).sort(), ['p_actor_id', 'p_slug', 'p_title']);
});

test('save menolak definisi invalid, arsip di payload, status/string, dan path lintas form sebelum service', async () => {
  const { actions, calls } = fixture();
  const api = actions();
  for (const change of [null, { is_open: 'false' }, { questions: [] }, { title: 'x'.repeat(201) },
    { header_image_path: `${other}/${uuid(5)}.jpg` }, { sections: [{ ...definition.sections[0], form_id: other }] },
    { sections: [...definition.sections, { ...definition.sections[0], id: uuid(50), archived_at: '2026-12-08T00:00:00Z' }] }]) {
    assert.equal((await api.saveForm(change === null ? null : { ...definition, ...change })).ok, false);
  }
  assert.deepEqual(calls, Array(7).fill('auth'));
});

test('save meneruskan satu versi dan status atomik, hanya DTO aktif; konflik tidak mengklaim sukses', async () => {
  const input = { ...definition, is_open: false, title: '  Revisi  ', created_by: other };
  const ok = fixture();
  const result = await ok.actions().saveForm(input);
  assert.deepEqual(result, { ok: true, definition: { ...definition, title: 'Revisi', is_open: false, definition_version: 5 } });
  const writes = ok.calls.filter((call) => call.name);
  const { id, definition_version, ...payload } = result.definition;
  assert.deepEqual(writes, [{ name: 'save_registration_form_v1', args: {
    p_actor_id: actor, p_form_id: id, p_expected_version: definition_version - 1, p_definition: payload,
  } }]);
  const conflict = fixture({ rpcError: { code: 'P0001', message: 'stale_definition', details: 'private' } });
  const rejected = await conflict.actions().saveForm(input);
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /versi|diubah/i);
  assert.match(rejected.error, /perubahan.*(masih|tetap)/i);
  assert.doesNotMatch(rejected.error, /private|stale_definition/);
  assert.equal(conflict.calls.filter((call) => call.name).length, 1);
  assert.equal(input.definition_version, 4);
  assert.equal(input.title, '  Revisi  ');
});

test('POST menolak lintas origin, form yang tidak ada, dan tipe/ukuran aktual yang tidak sah', async () => {
  const { route, calls } = fixture();
  const { POST } = route();
  assert.equal((await POST(request(jpg, 'image/jpeg', { origin: 'https://elsewhere.test' }), params())).status, 403);
  assert.equal((await POST(request(jpg, 'image/jpeg', { host: 'offline.test', origin: 'https://internal.test' }, 'https://internal.test'), params())).status, 403);
  assert.equal((await POST(request(jpg), params(other))).status, 404);
  assert.equal((await POST(request(jpg, 'application/pdf'), params())).status, 415);
  assert.equal((await POST(request(png), params())).status, 415);
  assert.equal((await POST(request(new Uint8Array()), params())).status, 415);
  const bytes = new ReadableStream({ start(c) { c.enqueue(jpg); c.enqueue(new Uint8Array(limit)); c.close(); } });
  assert.equal((await POST(request(bytes, 'image/jpeg', { 'content-length': '4' }), params())).status, 413);
  assert.ok(!calls.includes('service'));
});

test('POST menerima JPG/PNG saat tepat 2 MiB, path unik terikat form, tidak overwrite dan pratinjau 60 detik', async () => {
  const { route, calls } = fixture();
  const { POST } = route();
  for (const [signature, mime, extension] of [[jpg, 'image/jpeg', 'jpg'], [png, 'image/png', 'png']]) {
    const bytes = new Uint8Array(limit);
    bytes.set(signature);
    const res = await POST(request(bytes, mime, { host: 'offline.test' }, 'https://internal.test'), params());
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /no-store/);
    const result = await res.json();
    assert.equal(result.ok, true);
    assert.match(result.path, new RegExp(`^${form}/[a-f0-9-]{36}\\.${extension}$`));
    assert.equal(result.previewUrl, `${origin}/signed`);
    const uploaded = calls.filter((call) => call.upload).at(-1);
    assert.equal(uploaded.bucket, 'registration-headers');
    assert.equal(uploaded.upload[0], result.path);
    assert.equal(uploaded.upload[1].byteLength, limit);
    assert.deepEqual(uploaded.upload[2], { contentType: mime, upsert: false, cacheControl: '0' });
    assert.deepEqual(calls.filter((call) => call.sign).at(-1), { bucket: 'registration-headers', sign: [result.path, 60] });
  }
  assert.equal(new Set(calls.filter((call) => call.upload).map((call) => call.upload[0].split('/')[1].split('.')[0])).size, 2);
});

test('menu Form Pendaftaran ada tepat sekali di navigasi Admin LMS, bukan Marketing/Mentor/Siswa', () => {
  const sidebar = fs.readFileSync(sidebarPath, 'utf8');
  assert.equal(sidebar.match(/href: "\/admin\/forms"/g)?.length, 1, 'Item sidebar belum ada atau digandakan');
  assert.match(sidebar.split('const lmsAdminItems = [')[1].split('const marketingAdminItems')[0],
    /name: "Form Pendaftaran", href: "\/admin\/forms"/);
  assert.match(sidebar, /case "Super Admin":\s*const lmsAdminItems/);
  assert.match(sidebar, /return adminMode === "lms" \? lmsAdminItems : marketingAdminItems/);
});
