const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const XLSX = require('xlsx');
const { createClient } = require('@supabase/supabase-js');

const actionsPath = path.resolve(__dirname, '../src/app/(lms)/(dashboard)/admin/forms/[formId]/responses/actions.ts');
const uid = (n) => `a0000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const [form, otherForm, response, otherResponse, file, draft, admin, wrongFile] = Array.from({ length: 8 }, (_, i) => uid(i));
const [section, name, email, phone, doc, note] = Array.from({ length: 6 }, (_, i) => uid(i + 10));
const storagePath = `${form}/${draft}/${file}`;
const question = (id, label, type, system_key = null) => ({ id, section_id: section, label, type, system_key });
const baseResponse = {
  id: response, form_id: form, status: 'baru', submitted_at: '2026-12-08T00:00:00Z',
  reviewed_by: admin, reviewed_at: null, email_normalized: 'fixture@example.test',
  definition_snapshot: {
    id: form, definition_version: 3, sections: [{ id: section, title: 'Bagian lama' }],
    questions: [question(name, '+Nama lama', 'short_text', 'full_name'), question(email, 'Email', 'email', 'email'),
      question(phone, 'WhatsApp', 'phone', 'phone'), question(doc, 'Ijazah lama', 'file', 'ijazah'),
      question(note, '=Catatan lama', 'paragraph')],
  },
  answers: { [name]: ' \t=9+9', [email]: 'fixture@example.test', [phone]: '+628123456789', [doc]: storagePath,
    [note]: ' \t@SUM(1,1)', unrelated: 'https://example.test/private-token' },
};
const linkedFile = { id: file, form_id: form, response_id: response, question_id: doc,
  storage_path: storagePath, mime_type: 'application/pdf', size_bytes: 42 };

function load(filename, aliases) {
  assert.ok(fs.existsSync(filename), 'Server Actions jawaban Tahap 1 belum dibuat');
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = new Module(filename, module);
  mod.require = (name) => Object.hasOwn(aliases, name) ? aliases[name] : require(name);
  mod._compile(compiled.outputText, filename);
  return mod.exports;
}

function fixture({ authorized = true, responses = [baseResponse], files = [linkedFile], rowLimit = Infinity,
  truncateLastBatch = false } = {}) {
  const calls = [];
  const sessionClient = createClient('https://offline.test', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(input);
      const table = url.pathname.split('/').at(-1);
      const params = url.searchParams;
      const method = init.method;
      calls.push({ table, params, method });
      const tables = { registration_forms: [{ id: form, title: 'Form uji' }, { id: otherForm, title: 'Form lain' }],
        registration_responses: responses, registration_response_files: files };
      assert.ok(Object.hasOwn(tables, table), `Unexpected table: ${table}`);
      assert.equal(params.has('or'), false);
      let rows = tables[table];
      for (const [key, filter] of params) {
        if (filter.startsWith('eq.')) rows = rows.filter((row) => row[key] === filter.slice(3));
        if (filter.startsWith('in.(')) rows = rows.filter((row) => filter.slice(4, -1).split(',').includes(row[key]));
      }
      const total = rows.length;
      const headers = new Headers(init.headers);
      const count = headers.get('prefer')?.includes('count=exact');
      if (method === 'HEAD') return new Response(null, { headers: count ? { 'content-range': `*/${total}` } : {} });
      const order = params.get('order')?.split(',') ?? [];
      rows = rows.toSorted((a, b) => {
        for (const term of order) {
          const [key, direction] = term.split('.');
          const comparison = a[key].localeCompare(b[key]);
          if (comparison !== 0) return direction === 'desc' ? -comparison : comparison;
        }
        return 0;
      });
      const from = Number(params.get('offset') ?? 0);
      rows = rows.slice(from, from + Math.min(rowLimit, Number(params.get('limit') ?? rows.length)));
      const select = (params.get('select') ?? '').split(',');
      if (truncateLastBatch && select.includes('answers') && rows.length < 20) rows.pop();
      rows = rows.map((row) => Object.fromEntries(select.filter((key) => Object.hasOwn(row, key)).map((key) => [key, row[key]])));
      return Response.json(rows, { headers: count ? { 'content-range': `0-${rows.length - 1}/${total}` } : {} });
    } },
  });
  const actions = load(actionsPath, {
    'server-only': {},
    '@/lib/sensitive-read-auth.server': {
      isStrictUuid: (s) => typeof s === 'string' && s.length === 36 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s),
      verifyAdminSensitiveRead: async () => {
        calls.push('auth');
        return authorized ? { ok: true, sessionClient, userId: admin, role: 'admin' } : { ok: false, status: 403 };
      },
    },
    '@/utils/supabase/admin': { createAdminClient: () => {
      calls.push('service');
      return {
        rpc: async (name, params) => { calls.push({ name, params }); return { error: null, data: params.p_response_ids.length }; },
        storage: { from: (bucket) => ({ createSignedUrl: async (...args) => {
          calls.push({ bucket, args });
          return { error: null, data: { signedUrl: 'https://offline.test/signed?token=synthetic' } };
        } }) },
      };
    } },
    '@/lib/registration-form': load(path.resolve(__dirname, '../src/lib/registration-form.ts'), {}),
  });
  return { actions, calls };
}

const denied = async (result) => assert.equal((await result).ok, false);

test('semua action menolak non-Admin sebelum kueri data atau service client', async () => {
  const { actions, calls } = fixture({ authorized: false });
  await denied(actions.listResponses(form, {}));
  await denied(actions.getResponse(form, response));
  await denied(actions.setResponseStatus(form, [response], 'diterima'));
  await denied(actions.exportResponses(form, {}));
  assert.deepEqual(calls, Array(4).fill('auth'));
});

test('ID, status filter, status tulis, duplikat UUID dan halaman tidak valid ditolak sebelum I/O data', async () => {
  const { actions, calls } = fixture();
  await denied(actions.listResponses(`${form}\n`, {}));
  await denied(actions.listResponses(form, { page: '1' }));
  await denied(actions.listResponses(form, { page: 0 }));
  await denied(actions.listResponses(form, { status: 'SEMUA' }));
  await denied(actions.setResponseStatus(form, [response], 'didaftarkan'));
  await denied(actions.setResponseStatus(form, [response, response.toUpperCase()], 'diterima'));
  assert.deepEqual(calls, Array(6).fill('auth'));
});

test('daftar dan pencarian literal memakai snapshot, status, dan lingkup form tanpa kolom privat', async () => {
  const { actions, calls } = fixture({ responses: [baseResponse,
    { ...baseResponse, id: otherResponse, form_id: otherForm, status: 'didaftarkan' }] });
  for (const q of ['=9+9', 'FIXTURE@EXAMPLE.TEST', '8123456789']) {
    const result = await actions.listResponses(form, { q, status: 'baru' });
    assert.equal(result.ok, true);
    assert.equal(result.total, 1);
    assert.deepEqual(result.rows, [{ id: response, name: ' \t=9+9', email: 'fixture@example.test',
      phone: '+628123456789', status: 'baru', submittedAt: '2026-12-08T00:00:00Z' }]);
  }
  assert.equal((await actions.listResponses(form, { q: ',status.eq.baru%' })).total, 0);
  assert.equal((await actions.listResponses(form, { status: 'didaftarkan' })).total, 0);
  assert.equal((await actions.listResponses(form, { page: 2 })).rows.length, 0);
  const reads = calls.filter((call) => call.table === 'registration_responses');
  assert.ok(reads.every(({ params }) => params.get('form_id') === `eq.${form}`));
  assert.equal(reads.at(-1).params.get('offset'), '25');
  assert.ok(!calls.includes('service'));
});

test('pencarian serta Excel gagal jelas bila kandidat terlalu banyak atau API memangkas hasil', async () => {
  const responses = Array.from({ length: 201 }, (_, i) => ({ ...baseResponse, id: uid(100 + i) }));
  const { actions, calls } = fixture({ responses });
  assert.match((await actions.listResponses(form, { q: 'fixture', status: 'baru' })).error, /200/);
  assert.match((await actions.exportResponses(form, { status: 'baru' })).error, /200/);
  assert.deepEqual(calls.filter((call) => call.table === 'registration_responses').map(({ method, params }) =>
    [method, params.get('select'), params.get('form_id'), params.get('status')]),
  Array(2).fill(['HEAD', 'id', `eq.${form}`, 'eq.baru']));
  const capped = fixture({ responses: responses.slice(0, 2), rowLimit: 1 }).actions;
  await denied(capped.listResponses(form, { q: 'fixture' }));
  await denied(capped.exportResponses(form, {}));
  assert.equal((await capped.listResponses(form, { status: 'ditolak' })).total, 0);
});

const wideReads = (calls) => calls.filter(({ table, params, method }) => table === 'registration_responses' &&
  method === 'GET' && params.get('select').split(',').includes('answers'));

test('scan menjaga urutan saat waktu sama, memakai batch kecil, dan menolak batch kedua yang terpangkas', async () => {
  const responses = Array.from({ length: 27 }, (_, i) => ({ ...baseResponse, id: uid(100 + i) }));
  const { actions, calls } = fixture({ responses });
  const page = await actions.listResponses(form, { q: 'fixture', page: 2 });
  assert.equal(page.total, 27);
  assert.deepEqual(page.rows.map(({ id }) => id), [uid(101), uid(100)]);
  assert.deepEqual(wideReads(calls).map(({ params }) => params.get('limit')), ['20', '7']);
  assert.ok(wideReads(calls).every(({ params }) => params.get('order') === 'submitted_at.desc,id.desc'));
  const broken = fixture({ responses, truncateLastBatch: true });
  await denied(broken.actions.listResponses(form, { q: 'fixture' }));
  await denied(broken.actions.exportResponses(form, {}));
  assert.deepEqual(wideReads(broken.calls).map(({ params }) => params.get('limit')), ['20', '7', '20', '7']);
});

function syntheticParagraphResponses(count, fields, content) {
  const questions = Array.from({ length: fields }, (_, i) => question(uid(1000 + i), `Paragraf ${i}`, 'paragraph'));
  return Array.from({ length: count }, (_, row) => ({ ...baseResponse, id: uid(100 + row),
    definition_snapshot: { ...baseResponse.definition_snapshot, questions: [...baseResponse.definition_snapshot.questions, ...questions] },
    answers: { ...baseResponse.answers, ...Object.fromEntries(questions.map(({ id }, field) => [id, content(row, field)])) },
  }));
}

test('ekspor berhenti membaca batch berikutnya saat teks melampaui batas', async () => {
  const text = 'A'.repeat(5000);
  const { actions, calls } = fixture({ responses: syntheticParagraphResponses(60, 40, () => text) });
  assert.match((await actions.exportResponses(form)).error, /Teks ekspor terlalu besar/);
  assert.deepEqual(wideReads(calls).map(({ params }) => params.get('limit')), ['20']);
});

test('ekspor menolak XLSX base64 di atas 4 juta byte meski teks di bawah batas', async () => {
  const responses = syntheticParagraphResponses(60, 4, (row, field) => {
    const bits = createHash('shake256', { outputLength: 9000 }).update(`${row}/${field}`).digest();
    return Array.from({ length: 4500 }, (_, i) => String.fromCharCode(0x4e00 + bits.readUInt16LE(i * 2) % 0x5000)).join('');
  });
  const { actions } = fixture({ responses });
  const result = await actions.exportResponses(form);
  assert.equal(result.ok, false, `XLSX base64 dikirim: ${result.base64?.length} byte`);
  assert.match(result.error, /4 MB/);
  assert.equal(Object.hasOwn(result, 'base64'), false);
});

test('detail dibatasi pada respons dan form, memakai label lama tanpa data file privat', async () => {
  const { actions, calls } = fixture();
  await denied(actions.getResponse(otherForm, response));
  const result = await actions.getResponse(form, response);
  assert.equal(result.ok, true);
  assert.equal(result.definitionVersion, 3);
  assert.deepEqual(result.sections[0].fields.find((field) => field.label === 'Ijazah lama'),
    { id: doc, label: 'Ijazah lama', type: 'file', value: null, fileId: file });
  assert.ok(result.sections[0].fields.some((field) => field.label === '=Catatan lama'));
  assert.doesNotMatch(JSON.stringify(result), /storage_path|private-token|reviewed_by|synthetic|\/a000/);
  const read = calls.find((call) => call.table === 'registration_response_files');
  assert.equal(read.params.get('form_id'), `eq.${form}`);
  assert.equal(read.params.get('response_id'), `eq.${response}`);
  assert.ok(!read.params.get('select').includes('storage_path'));
  assert.ok(!calls.includes('service'));
});

test('perubahan status menolak seluruh pilihan jika lintas form atau sudah Didaftarkan', async () => {
  const { actions, calls } = fixture({ responses: [baseResponse,
    { ...baseResponse, id: otherResponse, form_id: otherForm },
    { ...baseResponse, id: uid(99), status: 'didaftarkan' }] });
  await denied(actions.setResponseStatus(form, [response, otherResponse], 'diterima'));
  await denied(actions.setResponseStatus(form, [response, uid(99)], 'ditolak'));
  assert.ok(!calls.includes('service'));
  assert.deepEqual(await actions.setResponseStatus(form, [response.toUpperCase()], 'diterima'), { ok: true, updated: 1 });
  assert.deepEqual(calls.at(-1), { name: 'set_registration_response_status_v1', params: {
    p_actor_id: admin, p_form_id: form, p_response_ids: [response], p_status: 'diterima',
  } });
});

test('XLSX nyata memuat semua teks hasil filter sebagai string aman tanpa formula, hyperlink, atau kolom file', async () => {
  const { actions, calls } = fixture({ responses: [baseResponse, { ...baseResponse, id: otherResponse, status: 'ditolak',
    answers: { ...baseResponse.answers, [name]: 'Jangan ikut ekspor' } }] });
  const result = await actions.exportResponses(form, { status: 'baru', q: '=9+9' });
  assert.equal(result.ok, true);
  assert.equal(result.filename, 'jawaban-pendaftaran.xlsx');
  const workbook = XLSX.read(Buffer.from(result.base64, 'base64'), { type: 'buffer' });
  const cells = Object.values(workbook.Sheets).flatMap((sheet) => Object.entries(sheet)
    .filter(([key]) => !key.startsWith('!')).map(([, cell]) => cell));
  assert.ok(cells.length > 0);
  assert.ok(cells.every((cell) => cell.t === 's' && !cell.f && !cell.l));
  const values = cells.map((cell) => cell.v);
  for (const safe of ["' \t=9+9", "'+628123456789", "'=Catatan lama", "' \t@SUM(1,1)", 'fixture@example.test']) {
    assert.ok(values.includes(safe), `Missing ${safe}`);
  }
  assert.doesNotMatch(values.join('\n'), /private-token|synthetic|Ijazah|Jangan ikut ekspor|\/a000/);
  assert.ok(!calls.some((call) => call.table === 'registration_response_files' || call === 'service'));
});
