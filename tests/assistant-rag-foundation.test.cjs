'use strict';
// Fase 3 langkah 5: fondasi RAG asisten. Unit chunking/hash, konfigurasi penyedia,
// pembungkus LLM/embedding, retrieval berizin (fail-closed), dan pemeriksaan statis migrasi
// 20261127100000. Uji RLS 12 tabel di database: security-hardening/staging-sync/13_uji_asisten_rag.sql.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');
const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MENTOR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BATCH_A = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1';
const BATCH_B = 'd2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2';
const SESSION_A = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';
const CHUNK = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
const PARENT = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const MATERIAL = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';

const CONFIG = 'src/lib/assistant/config.server.ts';
const LLM = 'src/lib/assistant/llm-client.server.ts';
const CHUNKING = 'src/lib/assistant/chunking.server.ts';
const RETRIEVAL = 'src/lib/assistant/retrieval.server.ts';
const MIGRATION = 'supabase/migrations/20261127100000_assistant_rag_foundation.sql';

const GOOD_ENV = {
  GEMINI_API_KEY: 'test-key',
  ASSISTANT_LLM_MODEL: 'model-uji-llm',
  ASSISTANT_EMBEDDING_MODEL: 'model-uji-embed',
  ASSISTANT_EMBEDDING_DIMENSIONS: '768',
};

function fakeGenAI(log, opts = {}) {
  return class GoogleGenAI {
    constructor(o) { log.push({ op: 'ctor', apiKey: o.apiKey }); }
    get models() {
      return {
        generateContent: async (p) => {
          log.push({ op: 'generate', params: p });
          return { text: opts.text ?? 'jawaban', modelVersion: opts.modelVersion, usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7 } };
        },
        embedContent: async (p) => {
          log.push({ op: 'embed', params: p });
          const dims = opts.dims ?? 768;
          const n = opts.dropOne ? p.contents.length - 1 : p.contents.length;
          return { embeddings: Array.from({ length: n }, (_, i) => ({ values: Array.from({ length: dims }, (_, j) => (j === i % dims ? 1 : 0)) })) };
        },
      };
    }
  };
}

function makeQuery(rows, log, table) {
  const filters = [];
  const q = {
    select: () => q,
    eq: (k, v) => { filters.push(['eq', k, v]); return q; },
    gte: (k, v) => { filters.push(['gte', k, v]); return q; },
    maybeSingle: async () => { log.push({ table, op: 'read', filters: [...filters] }); return { data: (rows[table] || [])[0] || null, error: null }; },
    single: async () => ({ data: (rows[table] || [])[0] || null, error: null }),
    upsert: async (r, o) => { log.push({ table, op: 'upsert', rows: r, options: o }); return { error: null }; },
    insert: (r) => { log.push({ table, op: 'insert', rows: r }); const p = Promise.resolve({ error: null }); p.select = () => ({ single: async () => ({ data: { document_id: PARENT }, error: null }) }); return p; },
    update: (r) => { log.push({ table, op: 'update', rows: r }); return q; },
    delete: () => { log.push({ table, op: 'delete' }); return q; },
    then: (a, b) => { log.push({ table, op: 'await', filters: [...filters] }); return Promise.resolve({ data: rows[table] || [], error: null }).then(a, b); },
  };
  return q;
}

function load(file, opts = {}) {
  const { auth = { ok: true, role: 'mentor', userId: MENTOR }, rpc = async () => ({ data: [], error: null }), env = GOOD_ENV, genai = {}, rows = {}, managed = true } = opts;
  const rpcCalls = []; const authCalls = []; const genLog = []; const dbLog = [];
  const sessionClient = { rpc: async (name, params) => { rpcCalls.push({ name, params }); return rpc(name, params); } };
  const authResult = (allowed) => {
    authCalls.push(allowed);
    if (!auth.ok || !allowed.includes(auth.role)) return { ok: false, error: 'Forbidden', status: 403 };
    return { ok: true, sessionClient, userId: auth.userId, role: auth.role };
  };
  const stubs = {
    'server-only': {},
    'node:crypto': crypto,
    '@google/genai': { GoogleGenAI: fakeGenAI(genLog, genai) },
    '@/utils/supabase/admin': { createAdminClient: () => ({ from: (t) => makeQuery(rows, dbLog, t) }) },
    '@/lib/sensitive-read-auth.server': {
      isStrictUuid: (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
      verifyAdminSensitiveRead: async () => authResult(['admin']),
      verifyAdminOrMentorSensitiveRead: async () => authResult(['admin', 'mentor']),
    },
    '@/lib/mentor-authority.server': {
      requireStaff: async () => (auth.ok && (auth.role === 'admin' || auth.role === 'mentor')
        ? { ok: true, staff: { userId: auth.userId, role: auth.role } }
        : { ok: false, error: 'Akses ditolak: fitur ini hanya untuk mentor atau admin.' }),
      canStaffManageBatch: async (staff, batchId) => { dbLog.push({ op: 'canManage', batchId }); return staff.role === 'admin' || (managed && batchId === BATCH_A); },
    },
  };
  const saved = {};
  for (const k of Object.keys(GOOD_ENV).concat('ASSISTANT_LLM_PROVIDER')) { saved[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, env);
  const cache = {};
  function requireTs(rel) {
    if (cache[rel]) return cache[rel].exports;
    const src = ts.transpileModule(read(rel), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const m = { exports: {} };
    cache[rel] = m;
    new Function('require', 'module', 'exports', src)((k) => {
      if (stubs[k]) return stubs[k];
      if (k.startsWith('@/')) return requireTs('src/' + k.slice(2) + '.ts');
      throw Error('unexpected import ' + k);
    }, m, m.exports);
    return m.exports;
  }
  const mod = requireTs(file);
  const restore = () => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  return { mod, rpcCalls, authCalls, genLog, dbLog, restore };
}

// ---------------------------------------------------------------------------
// Chunking & hash
// ---------------------------------------------------------------------------
test('hash: SHA-256 hex UTF-8 identik dengan encode(sha256(convert_to(..,UTF8)),hex) di Postgres', () => {
  const { mod, restore } = load(CHUNKING);
  // nilai acuan dihitung di PostgreSQL 16: select encode(sha256(convert_to('Materi: Figma — auto layout é ✓','UTF8')),'hex')
  assert.equal(mod.sha256Hex('Materi: Figma — auto layout é ✓'), '57a34cccf2d8a40d24bac7f4fdd343a393ff6550b661c31779b1d11d6b4e9403');
  assert.equal(mod.sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  restore();
});

test('chunking: ordinal berurutan, locator berisi halaman & judul, hash = isi', () => {
  const { mod, restore } = load(CHUNKING);
  const text = '# Pengantar\nFigma adalah alat desain.\n\n## Auto Layout\nAuto layout mengatur jarak.\fHalaman dua berisi komponen.';
  const chunks = mod.chunkText(text, { locatorPrefix: 'materi' });
  assert.deepEqual(chunks.map((c) => c.ordinal), chunks.map((_, i) => i));
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].locator, 'materi · hal. 1 · Pengantar · #1');
  assert.equal(chunks[1].locator, 'materi · hal. 1 · Pengantar › Auto Layout · #2');
  assert.equal(chunks[2].locator, 'materi · hal. 2 · Pengantar › Auto Layout · #3');
  assert.equal(chunks[1].content, 'Auto layout mengatur jarak.');
  for (const c of chunks) {
    assert.equal(c.contentHash, sha(c.content));
    assert.match(c.contentHash, /^[0-9a-f]{64}$/);
    assert.ok(!c.content.includes('#'), 'baris judul tidak masuk isi');
  }
  restore();
});

test('chunking: deterministik dan kebal CRLF/spasi akhir/NUL', () => {
  const { mod, restore } = load(CHUNKING);
  const a = mod.chunkText('Baris satu.  \r\nBaris dua.\r\n\r\n\r\n\r\nParagraf baru.\u0000', { locatorPrefix: 'p' });
  const b = mod.chunkText('Baris satu.\nBaris dua.\n\nParagraf baru.', { locatorPrefix: 'p' });
  assert.deepEqual(a, b);
  assert.equal(a.length, 1);
  assert.equal(a[0].content, 'Baris satu.\nBaris dua.\n\nParagraf baru.');
  assert.deepEqual(mod.chunkText('   \n\n ', { locatorPrefix: 'p' }), []);
  assert.throws(() => mod.chunkText('isi', { locatorPrefix: ' ' }), /locatorPrefix/);
  restore();
});

test('chunking: paragraf panjang dipecah per kalimat dan tidak melebihi batas', () => {
  const { mod, restore } = load(CHUNKING);
  const sentence = 'Kalimat uji yang cukup panjang untuk memenuhi potongan. ';
  const long = sentence.repeat(60);
  const huge = 'x'.repeat(950);
  const chunks = mod.chunkText(long + '\n\n' + huge, { locatorPrefix: 'm', maxChars: 300 });
  assert.ok(chunks.length > 10);
  for (const c of chunks) assert.ok(c.content.length <= 300, `panjang ${c.content.length}`);
  assert.ok(chunks.some((c) => c.content.startsWith('Kalimat uji') && c.content.endsWith('potongan.')));
  assert.equal(chunks.filter((c) => /^x+$/.test(c.content)).map((c) => c.content.length).reduce((s, n) => s + n, 0), 950);
  restore();
});

test('indeks materi: mentor batch lain ditolak sebelum embedding/penyimpanan', async () => {
  const h = load(CHUNKING, { managed: false, rows: { materials: [{ id: MATERIAL, revision: 2, sessions: { batch_id: BATCH_B } }] } });
  const r = await h.mod.indexMaterialText({ materialId: MATERIAL, text: 'isi materi' });
  assert.equal(r.ok, false);
  assert.match(r.error, /batch yang Anda kelola/);
  assert.equal(h.genLog.filter((x) => x.op === 'embed').length, 0);
  assert.equal(h.dbLog.filter((x) => x.op === 'upsert').length, 0);
  const bad = await h.mod.indexMaterialText({ materialId: "x' or 1=1", text: 'a' });
  assert.equal(bad.error, 'Materi tidak valid.');
  h.restore();
});

test('indeks materi: siswa/pengunjung ditolak', async () => {
  const h = load(CHUNKING, { auth: { ok: false } });
  const r = await h.mod.indexMaterialText({ materialId: MATERIAL, text: 'isi' });
  assert.equal(r.ok, false);
  assert.equal(h.dbLog.length, 0);
  h.restore();
});

test('indeks materi: revisi materi dipakai, embedding vector(768) + nama model disimpan, sisa ordinal dihapus', async () => {
  const h = load(CHUNKING, { rows: { materials: [{ id: MATERIAL, revision: 3, sessions: { batch_id: BATCH_A } }] } });
  const r = await h.mod.indexMaterialText({ materialId: MATERIAL, text: 'Paragraf satu.\n\nParagraf dua.' });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data, { materialId: MATERIAL, revision: 3, chunkCount: 1, embeddingModel: 'model-uji-embed' });
  const up = h.dbLog.find((x) => x.op === 'upsert');
  assert.equal(up.table, 'assistant_material_chunks');
  assert.equal(up.options.onConflict, 'material_id,material_revision,ordinal');
  const row = up.rows[0];
  assert.equal(row.material_revision, 3);
  assert.equal(row.content_hash, sha(row.content));
  assert.equal(row.embedding_model, 'model-uji-embed');
  assert.match(row.embedding, /^\[(?:[-0-9.e]+,){767}[-0-9.e]+\]$/);
  const embed = h.genLog.find((x) => x.op === 'embed');
  assert.equal(embed.params.model, 'model-uji-embed');
  assert.equal(embed.params.config.outputDimensionality, 768);
  assert.equal(embed.params.config.taskType, 'RETRIEVAL_DOCUMENT');
  const prune = h.dbLog.filter((x) => x.table === 'assistant_material_chunks' && x.op === 'await').pop();
  assert.deepEqual(prune.filters, [['eq', 'material_id', MATERIAL], ['eq', 'material_revision', 3], ['gte', 'ordinal', 1]]);
  h.restore();
});

test('indeks panduan: hanya admin; izin mentor+administration ditolak', async () => {
  const m = load(CHUNKING);
  const r = await m.mod.indexGuideDocument({ logicalKey: 'k', version: 'v1', title: 't', sourceUri: 'guide://a.md', text: 'isi', permissions: [{ role: 'mentor', assistant: 'learning' }] });
  assert.match(r.error, /hanya untuk admin/);
  m.restore();
  const a = load(CHUNKING, { auth: { ok: true, role: 'admin', userId: ADMIN } });
  const bad = await a.mod.indexGuideDocument({ logicalKey: 'k', version: 'v1', title: 't', sourceUri: 'guide://a.md', text: 'isi', permissions: [{ role: 'mentor', assistant: 'administration' }] });
  assert.equal(bad.error, 'Izin panduan tidak valid.');
  const url = await a.mod.indexGuideDocument({ logicalKey: 'k', version: 'v1', title: 't', sourceUri: 'https://evil.example/x', text: 'isi', permissions: [{ role: 'admin', assistant: 'learning' }] });
  assert.equal(url.error, 'Sumber panduan harus jalur terkurasi.');
  a.restore();
});

test('indeks panduan: versi reviewed tidak ditimpa; versi baru tersimpan draft dengan izin', async () => {
  const locked = load(CHUNKING, { auth: { ok: true, role: 'admin', userId: ADMIN }, rows: { assistant_guide_documents: [{ document_id: PARENT, review_status: 'reviewed' }] } });
  const r1 = await locked.mod.indexGuideDocument({ logicalKey: 'k', version: 'v1', title: 't', sourceUri: 'guide://a.md', text: 'isi', permissions: [{ role: 'admin', assistant: 'learning' }] });
  assert.match(r1.error, /buat versi baru/);
  assert.equal(locked.genLog.filter((x) => x.op === 'embed').length, 0);
  locked.restore();
  const fresh = load(CHUNKING, { auth: { ok: true, role: 'admin', userId: ADMIN } });
  const r2 = await fresh.mod.indexGuideDocument({
    logicalKey: 'panduan-mentor', version: 'v2', title: 'Panduan', sourceUri: 'guide://mentor.md', text: '# Kuis\nBuat soal dari materi.',
    permissions: [{ role: 'mentor', assistant: 'learning' }, { role: 'mentor', assistant: 'learning' }, { role: 'admin', assistant: 'learning' }],
  });
  assert.equal(r2.ok, true, r2.error);
  const doc = fresh.dbLog.find((x) => x.table === 'assistant_guide_documents' && x.op === 'insert');
  assert.equal(doc.rows.content_hash, sha('# Kuis\nBuat soal dari materi.'));
  assert.equal(doc.rows.review_status, undefined, 'status draft diisi default database');
  const chunks = fresh.dbLog.find((x) => x.table === 'assistant_guide_chunks' && x.op === 'insert').rows;
  assert.equal(chunks[0].locator, 'panduan v2 · Kuis · #1');
  const perms = fresh.dbLog.find((x) => x.table === 'assistant_guide_permissions' && x.op === 'insert').rows;
  assert.deepEqual(perms.map((p) => `${p.role_code}:${p.assistant_code}`), ['mentor:learning', 'admin:learning']);
  fresh.restore();
});

// ---------------------------------------------------------------------------
// Konfigurasi & pembungkus LLM
// ---------------------------------------------------------------------------
test('konfigurasi: model dari env, dimensi wajib 768, penyedia lain ditolak', () => {
  const { mod, restore } = load(CONFIG);
  assert.equal(mod.DB_EMBEDDING_DIMENSIONS, 768);
  assert.deepEqual(mod.readAssistantAiConfig(GOOD_ENV), { ok: true, config: { provider: 'gemini', apiKey: 'test-key', llmModel: 'model-uji-llm', embeddingModel: 'model-uji-embed', embeddingDimensions: 768 } });
  assert.match(mod.readAssistantAiConfig({ ...GOOD_ENV, GEMINI_API_KEY: '' }).error, /GEMINI_API_KEY/);
  assert.match(mod.readAssistantAiConfig({ ...GOOD_ENV, ASSISTANT_LLM_MODEL: undefined }).error, /ASSISTANT_LLM_MODEL/);
  assert.match(mod.readAssistantAiConfig({ ...GOOD_ENV, ASSISTANT_EMBEDDING_DIMENSIONS: '3072' }).error, /harus 768/);
  assert.match(mod.readAssistantAiConfig({ ...GOOD_ENV, ASSISTANT_LLM_PROVIDER: 'openai' }).error, /tidak didukung/);
  restore();
});

test('LLM: model_version diambil dari respons penyedia, jatuh ke model diminta bila kosong', async () => {
  const h = load(LLM, { genai: { modelVersion: 'model-uji-llm-002' } });
  const r = await h.mod.generateAssistantText({ systemInstruction: 'sistem', prompt: 'buat soal' });
  assert.equal(r.modelVersion, 'model-uji-llm-002');
  assert.equal(r.requestedModel, 'model-uji-llm');
  assert.deepEqual(r.usage, { promptTokens: 5, outputTokens: 7 });
  const g = h.genLog.find((x) => x.op === 'generate');
  assert.equal(g.params.model, 'model-uji-llm');
  assert.equal(g.params.config.systemInstruction, 'sistem');
  h.restore();
  const h2 = load(LLM);
  assert.equal((await h2.mod.generateAssistantText({ systemInstruction: 's', prompt: 'p' })).modelVersion, 'model-uji-llm');
  h2.restore();
});

test('LLM: tanpa konfigurasi gagal tertutup; dimensi/jumlah embedding salah ditolak', async () => {
  const none = load(LLM, { env: {} });
  await assert.rejects(none.mod.embedAssistantTexts(['a'], 'query'), /GEMINI_API_KEY/);
  assert.equal(none.genLog.length, 0);
  none.restore();
  const dims = load(LLM, { genai: { dims: 3072 } });
  await assert.rejects(dims.mod.embedAssistantTexts(['a'], 'query'), /Dimensi embedding harus 768/);
  dims.restore();
  const drop = load(LLM, { genai: { dropOne: true } });
  await assert.rejects(drop.mod.embedAssistantTexts(['a', 'b'], 'document'), /Jumlah embedding/);
  drop.restore();
  const ok = load(LLM);
  assert.equal(ok.mod.toPgVector([0.5, -1, 2e-7]), '[0.5,-1,2e-7]');
  const many = await ok.mod.embedAssistantTexts(Array.from({ length: 205 }, (_, i) => `teks ${i}`), 'document');
  assert.equal(many.vectors.length, 205);
  assert.deepEqual(ok.genLog.filter((x) => x.op === 'embed').map((x) => x.params.contents.length), [100, 100, 5]);
  ok.restore();
});

// ---------------------------------------------------------------------------
// Retrieval berizin
// ---------------------------------------------------------------------------
const goodRow = (over = {}) => {
  const content = over.content ?? 'Materi batch A tentang auto layout.';
  return { source_kind: 'material', chunk_id: CHUNK, parent_id: PARENT, title: 'Materi A', source_version: '1', locator: 'materi · #1', content, content_hash: sha(content), session_id: SESSION_A, batch_id: BATCH_A, lexical_rank: 1, vector_rank: 2, score: 0.03, ...over };
};

test('retrieval: siswa/pengunjung ditolak tanpa memanggil embedding atau RPC', async () => {
  const h = load(RETRIEVAL, { auth: { ok: false } });
  const r = await h.mod.retrieveAssistantContext({ assistant: 'learning', query: 'auto layout', batchId: BATCH_A });
  assert.deepEqual(r, { ok: false, error: 'Akses ditolak: asisten hanya untuk pengguna berwenang.' });
  assert.equal(h.rpcCalls.length, 0);
  assert.equal(h.genLog.filter((x) => x.op === 'embed').length, 0);
  h.restore();
});

test('retrieval: mentor ditolak Asisten Administrasi (verifikasi admin), masukan buruk ditolak dulu', async () => {
  const h = load(RETRIEVAL);
  const r = await h.mod.retrieveAssistantContext({ assistant: 'administration', query: 'rekap pembayaran' });
  assert.equal(r.ok, false);
  assert.deepEqual(h.authCalls, [['admin']]);
  assert.equal(h.rpcCalls.length, 0);
  assert.equal((await h.mod.retrieveAssistantContext({ assistant: 'admin', query: 'x' })).error, 'Kode asisten tidak dikenal.');
  assert.equal((await h.mod.retrieveAssistantContext({ assistant: 'learning', query: 'x', batchId: "1' or '1'='1" })).error, 'Batch atau sesi tidak valid.');
  assert.equal((await h.mod.retrieveAssistantContext({ assistant: 'learning', query: '   ' })).error, 'Pertanyaan kosong atau terlalu panjang.');
  assert.equal(h.authCalls.length, 1);
  h.restore();
});

test('retrieval: RPC dipanggil dengan session client pengguna + embedding kueri berlabel model', async () => {
  const h = load(RETRIEVAL, { rpc: async () => ({ data: [goodRow()], error: null }) });
  const r = await h.mod.retrieveAssistantContext({ assistant: 'learning', query: 'auto layout', batchId: BATCH_A, matchCount: 99 });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.chunks.length, 1);
  assert.equal(r.data.chunks[0].locator, 'materi · #1');
  assert.equal(r.data.embeddingModel, 'model-uji-embed');
  assert.match(r.data.retrievalVersion, /^hybrid-rrf60-.*\+chunk-v1-1200$/);
  const call = h.rpcCalls[0];
  assert.equal(call.name, 'assistant_hybrid_search');
  assert.equal(call.params.p_assistant_code, 'learning');
  assert.equal(call.params.p_batch_id, BATCH_A);
  assert.equal(call.params.p_match_count, 20);
  assert.equal(call.params.p_embedding_model, 'model-uji-embed');
  assert.match(call.params.p_query_embedding, /^\[(?:[-0-9.e]+,){767}[-0-9.e]+\]$/);
  assert.equal(h.genLog.find((x) => x.op === 'embed').params.config.taskType, 'RETRIEVAL_QUERY');
  assert.ok(!('p_role_code' in call.params) && !('p_user_id' in call.params), 'peran/identitas tidak dikirim dari klien');
  h.restore();
});

test('retrieval: penolakan database (42501) diteruskan sebagai akses ditolak', async () => {
  const h = load(RETRIEVAL, { rpc: async () => ({ data: null, error: { code: '42501', message: 'Tidak berwenang atas batch ini.' } }) });
  const r = await h.mod.retrieveAssistantContext({ assistant: 'learning', query: 'auto layout', batchId: BATCH_B });
  assert.deepEqual(r, { ok: false, error: 'Akses ditolak: asisten hanya untuk pengguna berwenang.' });
  h.restore();
});

test('retrieval: hash tidak cocok / materi di luar lingkup dibuang (pertahanan berlapis)', async () => {
  const rows = [
    goodRow(),
    goodRow({ chunk_id: 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2', content_hash: 'f'.repeat(64) }),
    goodRow({ chunk_id: 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3', batch_id: BATCH_B }),
    goodRow({ chunk_id: 'c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4', source_kind: 'guide', session_id: null, batch_id: null }),
    goodRow({ chunk_id: 'c5c5c5c5-c5c5-4c5c-8c5c-c5c5c5c5c5c5', source_kind: 'quiz_answer' }),
  ];
  const h = load(RETRIEVAL, { rpc: async () => ({ data: rows, error: null }) });
  const r = await h.mod.retrieveAssistantContext({ assistant: 'learning', query: 'auto layout', batchId: BATCH_A });
  assert.deepEqual(r.data.chunks.map((c) => c.chunkId), [CHUNK, 'c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4']);
  const noScope = await h.mod.retrieveAssistantContext({ assistant: 'learning', query: 'auto layout' });
  assert.deepEqual(noScope.data.chunks.map((c) => c.sourceKind), ['guide']);
  h.restore();
});

test('retrieval: tanpa penyedia embedding tetap berjalan leksikal (izin tetap di database)', async () => {
  const h = load(RETRIEVAL, { env: {}, rpc: async () => ({ data: [goodRow()], error: null }) });
  const r = await h.mod.retrieveAssistantContext({ assistant: 'learning', query: 'auto layout', sessionId: SESSION_A });
  assert.equal(r.ok, true);
  assert.equal(r.data.embeddingModel, null);
  assert.equal(h.rpcCalls[0].params.p_query_embedding, null);
  assert.equal(h.rpcCalls[0].params.p_session_id, SESSION_A);
  h.restore();
});

// ---------------------------------------------------------------------------
// Migrasi (statis; uji perilaku ada di 13_uji_asisten_rag.sql)
// ---------------------------------------------------------------------------
test('migrasi: 12 tabel Lampiran F + pgvector + RLS + pencarian hibrida', () => {
  const sql = read(MIGRATION);
  const tables = ['assistant_product_aliases', 'assistant_guide_documents', 'assistant_guide_permissions', 'assistant_guide_chunks',
    'assistant_report_runs', 'assistant_report_evidence', 'assistant_material_chunks', 'assistant_generation_runs',
    'assistant_run_sources', 'assistant_quiz_drafts', 'assistant_announcement_drafts', 'quiz_question_sources'];
  for (const t of tables) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS public.${t} (`), t);
    assert.ok(new RegExp(`'${t}'`).test(sql), `${t} masuk daftar RLS`);
  }
  assert.match(sql, /CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions/);
  assert.equal((sql.match(/extensions\.vector\(768\)/g) || []).length, 3);
  assert.match(sql, /CONSTRAINT assistant_run_sources_exactly_one_chk CHECK \(num_nonnulls\(guide_chunk_id, material_chunk_id\) = 1\)/);
  assert.match(sql, /UNIQUE \(requested_by, assistant_code, idempotency_key\)/);
  assert.match(sql, /USING hnsw \(embedding extensions\.vector_cosine_ops\)/);
  assert.match(sql, /USING gin \(tsv\)/);
  assert.match(sql, /CREATE FUNCTION public\.assistant_hybrid_search\(/);
  assert.ok(!/FOR (INSERT|UPDATE|DELETE|ALL) TO (authenticated|anon)/.test(sql), 'tidak ada policy tulis browser');
  assert.ok(!/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*TO (authenticated|anon)/i.test(sql), 'tidak ada hak tulis browser');
});
