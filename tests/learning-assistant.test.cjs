'use strict';
// Fase 3 langkah 6: Asisten Pembelajaran. Layanan learning-assistant.server.ts dengan stub
// LLM deterministik + database tiruan dalam memori, validator draf (learning-quiz.ts),
// serta pemeriksaan statis migrasi 20261127120000, halaman, dan sidebar.
// Uji RPC sunting/tinjau/terbit di database: security-hardening/phase3/14_uji_asisten_pembelajaran.sql.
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
const STUDENT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BATCH_A = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1';
const BATCH_B = 'd2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2';
const SESSION_A = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';
const SESSION_B = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2';
const MAT_1 = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
const MAT_2 = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2';
const MAT_B = 'a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3';
const DRAFT = 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0';
const QUIZ = '9a9a9a9a-9a9a-4a9a-8a9a-9a9a9a9a9a9a';

const SERVICE = 'src/lib/assistant/learning-assistant.server.ts';
const QUIZ_LIB = 'src/lib/assistant/learning-quiz.ts';
const ACTIONS = 'src/app/actions/learning-assistant-actions.ts';
const MIGRATION = 'supabase/migrations/20261127120000_learning_assistant_quiz_workflow.sql';
const FOUNDATION = 'supabase/migrations/20261127100000_assistant_rag_foundation.sql';

const GOOD_ENV = {
  GEMINI_API_KEY: 'test-key',
  ASSISTANT_LLM_MODEL: 'model-uji-llm',
  ASSISTANT_EMBEDDING_MODEL: 'model-uji-embed',
  ASSISTANT_EMBEDDING_DIMENSIONS: '768',
};

const TEXT_1 = '# Protokol HTTP\nMetode GET dipakai untuk mengambil data tanpa mengubah keadaan server. Parameter GET dikirim lewat query string sehingga terlihat di URL dan dapat disimpan sebagai bookmark.';
const TEXT_2 = '# Metode POST\nMetode POST dipakai untuk mengirim data yang mengubah keadaan server, misalnya membuat akun. Data POST dikirim di badan permintaan sehingga tidak tampil di URL.';
const TEXT_B = '# Batch lain\nMateri batch lain yang tidak boleh terbaca mentor batch A sama sekali dalam keadaan apa pun.';

// ---------------------------------------------------------------------------
// Database tiruan (cukup untuk pola kueri layanan) + stub LLM
// ---------------------------------------------------------------------------
const PK = { assistant_generation_runs: 'run_id', assistant_run_sources: 'source_id', assistant_quiz_drafts: 'draft_id' };

function makeDb(seed, hooks = {}) {
  const tables = JSON.parse(JSON.stringify(seed));
  const log = [];
  let seq = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  function from(table, who) {
    const st = { op: 'select', filters: [], payload: null, limit: null };
    const rows = () => (tables[table] = tables[table] || []);
    const match = (r) => st.filters.every(([op, k, v]) => (op === 'eq' ? r[k] === v : op === 'in' ? v.includes(r[k]) : op === 'gte' ? r[k] >= v : true));
    function exec() {
      log.push({ who, table, op: st.op, filters: st.filters.slice(), payload: st.payload });
      if (st.op === 'insert') {
        const arr = Array.isArray(st.payload) ? st.payload : [st.payload];
        if (hooks.beforeInsert) { const e = hooks.beforeInsert(table, arr, tables); if (e) return { data: null, error: e }; }
        if (table === 'assistant_generation_runs' && arr.some((r) => rows().some((x) => x.requested_by === r.requested_by && x.assistant_code === r.assistant_code && x.idempotency_key === r.idempotency_key))) {
          return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
        }
        const defaults = table === 'assistant_generation_runs' ? { status: 'processing' } : table === 'assistant_quiz_drafts' ? { status: 'needs_review', revision: 1 } : {};
        const created = arr.map((r) => ({ [PK[table] || 'id']: uuid(), ...defaults, ...r }));
        rows().push(...created);
        return { data: created.map((r) => ({ ...r })), error: null };
      }
      if (st.op === 'update') { const hit = rows().filter(match); hit.forEach((r) => Object.assign(r, st.payload)); return { data: hit, error: null }; }
      let hit = rows().filter(match);
      if (st.limit) hit = hit.slice(0, st.limit);
      return { data: hit.map((r) => ({ ...r })), error: null };
    }
    const q = {
      select: () => q,
      eq: (k, v) => (st.filters.push(['eq', k, v]), q),
      in: (k, v) => (st.filters.push(['in', k, v]), q),
      gte: (k, v) => (st.filters.push(['gte', k, v]), q),
      order: () => q,
      limit: (n) => ((st.limit = n), q),
      insert: (p) => ((st.op = 'insert'), (st.payload = p), q),
      update: (p) => ((st.op = 'update'), (st.payload = p), q),
      maybeSingle: async () => { const r = exec(); return { data: r.data ? r.data[0] ?? null : null, error: r.error }; },
      single: async () => { const r = exec(); return r.error ? r : { data: r.data[0] ?? null, error: r.data[0] ? null : { code: 'PGRST116' } }; },
      then: (a, b) => Promise.resolve(exec()).then(a, b),
    };
    return q;
  }
  const count = (table, pred = () => true) => (tables[table] || []).filter(pred).length;
  return { tables, log, from, count };
}

function chunkRow(id, materialId, revision, ordinal, content, locator) {
  return { chunk_id: id, material_id: materialId, material_revision: revision, ordinal, locator, content, content_hash: sha(content) };
}

function baseSeed() {
  return {
    sessions: [
      { id: SESSION_A, batch_id: BATCH_A, title: 'Dasar HTTP', order_number: 1 },
      { id: SESSION_B, batch_id: BATCH_B, title: 'Sesi batch B', order_number: 1 },
    ],
    materials: [
      { id: MAT_1, session_id: SESSION_A, title: 'Modul GET', revision: 2, order_number: 1, type: 'pdf' },
      { id: MAT_2, session_id: SESSION_A, title: 'Modul POST', revision: 1, order_number: 2, type: 'pdf' },
      { id: MAT_B, session_id: SESSION_B, title: 'Modul B', revision: 1, order_number: 1, type: 'pdf' },
    ],
    assistant_material_chunks: [
      chunkRow('c1000000-0000-4000-8000-000000000001', MAT_1, 1, 0, 'Teks revisi lama yang sudah tidak berlaku lagi untuk materi GET ini.', 'materi · hal. 1 · lama · #1'),
      chunkRow('c1000000-0000-4000-8000-000000000002', MAT_1, 2, 0, TEXT_1, 'materi · hal. 1 · Protokol HTTP · #1'),
      chunkRow('c1000000-0000-4000-8000-000000000003', MAT_2, 1, 0, TEXT_2, 'materi · hal. 1 · Metode POST · #1'),
      chunkRow('c1000000-0000-4000-8000-000000000004', MAT_B, 1, 0, TEXT_B, 'materi · hal. 1 · Batch lain · #1'),
    ],
    assistant_generation_runs: [],
    assistant_run_sources: [],
    assistant_quiz_drafts: [],
    audit_logs: [],
  };
}

function fakeGenAI(log, responses) {
  return class GoogleGenAI {
    constructor() {}
    get models() {
      return {
        generateContent: async (p) => {
          log.push({ op: 'generate', params: p });
          const next = responses.length > 1 ? responses.shift() : responses[0];
          if (next instanceof Error) throw next;
          const text = typeof next === 'function' ? next(p) : next;
          return { text, modelVersion: 'model-uji-llm-001', usageMetadata: {} };
        },
        embedContent: async (p) => {
          log.push({ op: 'embed', params: p });
          return { embeddings: p.contents.map(() => ({ values: Array.from({ length: 768 }, (_, j) => (j === 0 ? 1 : 0)) })) };
        },
      };
    }
  };
}

const isUuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function load(file, opts = {}) {
  const {
    auth = { ok: true, role: 'mentor', userId: MENTOR },
    managed = [BATCH_A],
    env = GOOD_ENV,
    llm = ['{}'],
    rpc = async () => ({ data: [], error: null }),
    seed = baseSeed(),
    hooks = {},
  } = opts;
  const db = makeDb(seed, hooks);
  const rpcCalls = [];
  const genLog = [];
  const sessionClient = {
    from: (t) => db.from(t, 'session'),
    rpc: async (name, params) => { rpcCalls.push({ name, params }); return rpc(name, params); },
  };
  const authResult = (allowed) => {
    if (!auth.ok || !allowed.includes(auth.role)) return { ok: false, error: 'Forbidden', status: 403 };
    return { ok: true, sessionClient, userId: auth.userId, role: auth.role };
  };
  const staffOk = () => auth.ok && (auth.role === 'admin' || auth.role === 'mentor');
  const stubs = {
    'server-only': {},
    'node:crypto': crypto,
    'next/cache': { revalidatePath: () => {} },
    '@google/genai': { GoogleGenAI: fakeGenAI(genLog, Array.isArray(llm) ? llm : [llm]) },
    '@/utils/supabase/admin': { createAdminClient: () => ({ from: (t) => db.from(t, 'admin') }) },
    '@/lib/sensitive-read-auth.server': {
      isStrictUuid: isUuid,
      verifyAdminSensitiveRead: async () => authResult(['admin']),
      verifyAdminOrMentorSensitiveRead: async () => authResult(['admin', 'mentor']),
    },
    '@/lib/mentor-authority.server': {
      requireStaff: async () => (staffOk() ? { ok: true, staff: { userId: auth.userId, role: auth.role } } : { ok: false, error: 'Akses ditolak' }),
      canStaffManageBatch: async (staff, batchId) => staff.role === 'admin' || managed.includes(batchId),
      getManagedBatchIds: async (staff) => (staff.role === 'admin' ? null : managed.slice()),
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
      if (k.startsWith('@/')) {
        const base = 'src/' + k.slice(2);
        return requireTs(fs.existsSync(path.resolve(base + '.ts')) ? base + '.ts' : base + '.tsx');
      }
      throw Error('unexpected import ' + k);
    }, m, m.exports);
    return m.exports;
  }
  const mod = requireTs(file);
  const restore = () => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  const generations = () => genLog.filter((g) => g.op === 'generate');
  return { mod, db, rpcCalls, genLog, generations, restore };
}

function quizRequest(over = {}) {
  return {
    idempotencyKey: 'kunci-uji-0001',
    sessionId: SESSION_A,
    materialIds: [MAT_2, MAT_1],
    objectives: 'Siswa mampu membedakan metode GET dan POST.',
    questionCount: 2,
    language: 'id',
    difficulty: { easy: 1, medium: 1, hard: 0 },
    title: 'Kuis HTTP',
    passingGrade: 75,
    ...over,
  };
}

function llmQuiz(over = {}) {
  const questions = [
    { question_text: 'Metode apa yang mengirim parameter lewat query string?', options: { A: 'GET', B: 'POST', C: 'PUT', D: 'DELETE' }, correct_answer: 'A', explanation: 'Parameter GET dikirim lewat query string [S1].', difficulty: 'easy', source_ids: ['S1'] },
    { question_text: 'Di mana data POST dikirim?', options: { A: 'Di URL', B: 'Di badan permintaan', C: 'Di cookie', D: 'Di header Referer' }, correct_answer: 'B', explanation: 'Data POST dikirim di badan permintaan.', difficulty: 'medium', source_ids: ['[S2]', 'S1'] },
  ];
  return JSON.stringify({ title: 'Kuis dari model', questions, ...over });
}

function guideRow(over = {}) {
  const content = over.content ?? 'Tugas harian yang terlambat lebih dari 24 jam diberi pengurangan nilai 10 persen oleh mentor batch.';
  return {
    source_kind: 'guide',
    chunk_id: 'b1000000-0000-4000-8000-000000000001',
    parent_id: 'b2000000-0000-4000-8000-000000000001',
    title: 'Panduan Mentor',
    source_version: '1.0',
    locator: 'panduan 1.0 · hal. 3 · Penilaian · #4',
    content,
    content_hash: sha(content),
    session_id: null,
    batch_id: null,
    lexical_rank: 1,
    vector_rank: 1,
    score: 0.03,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Akses: siswa, pengunjung, mentor batch lain (server)
// ---------------------------------------------------------------------------
test('akses: siswa & pengunjung ditolak di semua layanan tanpa LLM, RPC, atau tulisan DB', async () => {
  for (const auth of [{ ok: true, role: 'siswa', userId: STUDENT }, { ok: false }]) {
    const { mod, db, rpcCalls, generations, restore } = load(SERVICE, { auth });
    const results = [
      await mod.answerGuideQuestion({ question: 'Bagaimana penilaian tugas terlambat?' }),
      await mod.generateQuizDraft(quizRequest()),
      await mod.listQuizDrafts(),
      await mod.getQuizDraftDetail(DRAFT),
      await mod.updateQuizDraft({ draftId: DRAFT, expectedRevision: 1, edited: { title: 'x', questions: [] } }),
      await mod.reviewQuizDraft({ draftId: DRAFT, expectedRevision: 1, decision: 'approve' }),
      await mod.publishQuizDraft({ draftId: DRAFT, expectedRevision: 1 }),
      await mod.getLearningAssistantScope(),
      await mod.listGuideDocuments(),
    ];
    for (const r of results) { assert.equal(r.ok, false); assert.match(r.error, /Akses ditolak/); }
    assert.equal(rpcCalls.length, 0);
    assert.equal(generations().length, 0);
    assert.equal(db.log.filter((l) => l.op !== 'select').length, 0);
    assert.equal(db.log.length, 0, 'tidak ada baca DB sebelum otorisasi');
    restore();
  }
});

test('akses: mentor batch lain ditolak membuat draf dari sesi batch B (tanpa run & tanpa LLM)', async () => {
  const { mod, db, generations, restore } = load(SERVICE, { managed: [BATCH_A] });
  const r = await mod.generateQuizDraft(quizRequest({ sessionId: SESSION_B, materialIds: [MAT_B] }));
  assert.equal(r.ok, false);
  assert.equal(r.code, 'denied');
  assert.equal(db.count('assistant_generation_runs'), 0);
  assert.equal(generations().length, 0);
  restore();
});

test('akses: mentor tanpa batch mendapat ruang lingkup kosong; mentor hanya melihat batch-nya', async () => {
  const none = load(SERVICE, { managed: [] });
  const r0 = await none.mod.getLearningAssistantScope();
  assert.equal(r0.ok, true);
  assert.deepEqual(r0.data.batches, []);
  none.restore();

  const seed = baseSeed();
  seed.batches = [{ id: BATCH_A, name: 'Batch A' }, { id: BATCH_B, name: 'Batch B' }];
  const one = load(SERVICE, { managed: [BATCH_A], seed });
  const r1 = await one.mod.getLearningAssistantScope();
  assert.deepEqual(r1.data.batches.map((b) => b.id), [BATCH_A]);
  const mats = r1.data.batches[0].sessions[0].materials;
  assert.deepEqual(mats.map((m) => [m.id, m.revision, m.indexedChunks, m.indexedRevision]), [[MAT_1, 2, 1, 2], [MAT_2, 1, 1, 1]]);
  one.restore();
});

test('akses: mentor tidak boleh mengelola dokumen panduan', async () => {
  const { mod, restore } = load(SERVICE);
  const r = await mod.listGuideDocuments();
  assert.equal(r.ok, false);
  assert.equal(r.code, 'denied');
  restore();
});

// ---------------------------------------------------------------------------
// Tanya Panduan: sitasi wajib & abstention
// ---------------------------------------------------------------------------
const answered = (answer, citations) => JSON.stringify({ answerable: true, answer, citations });

test('panduan: bukti kosong → abstain tanpa memanggil LLM; materi hanya ikut bila batch/sesi dipilih', async () => {
  const { mod, rpcCalls, generations, restore } = load(SERVICE, { rpc: async () => ({ data: [], error: null }) });
  const r = await mod.answerGuideQuestion({ question: 'Apa aturan tugas terlambat?' });
  assert.equal(r.ok, true);
  assert.equal(r.data.status, 'abstained');
  assert.equal(generations().length, 0);
  assert.equal(rpcCalls[0].name, 'assistant_hybrid_search');
  assert.equal(rpcCalls[0].params.p_assistant_code, 'learning');
  assert.equal(rpcCalls[0].params.p_include_materials, false);
  await mod.answerGuideQuestion({ question: 'Apa aturan tugas terlambat?', batchId: BATCH_A });
  assert.equal(rpcCalls[1].params.p_include_materials, true);
  assert.equal(rpcCalls[1].params.p_batch_id, BATCH_A);
  restore();
});

test('panduan: bukti terlalu pendek → abstain tanpa LLM', async () => {
  const { mod, generations, restore } = load(SERVICE, { rpc: async () => ({ data: [guideRow({ content: 'Singkat.' })], error: null }) });
  const r = await mod.answerGuideQuestion({ question: 'Apa aturan tugas terlambat?' });
  assert.equal(r.data.status, 'abstained');
  assert.equal(generations().length, 0);
  restore();
});

test('panduan: model menyatakan tidak bisa dijawab / tanpa sitasi / sitasi palsu / bukan JSON → abstain', async () => {
  const cases = [
    JSON.stringify({ answerable: false, answer: '', citations: [] }),
    answered('Nilai dipotong 10 persen.', []),
    answered('Nilai dipotong 10 persen [S7].', ['S7']),
    answered('Nilai dipotong 10 persen [S1].', ['S1', 'S4']),
    'bukan json',
  ];
  for (const text of cases) {
    const { mod, generations, restore } = load(SERVICE, { llm: [text], rpc: async () => ({ data: [guideRow()], error: null }) });
    const r = await mod.answerGuideQuestion({ question: 'Apa aturan tugas terlambat?' });
    assert.equal(r.ok, true, text);
    assert.equal(r.data.status, 'abstained', text);
    assert.equal('answer' in r.data, false);
    assert.equal(generations().length, 1);
    restore();
  }
});

test('panduan: jawaban sah memuat sitasi judul, versi, locator, cuplikan; prompt memperlakukan sumber sebagai data', async () => {
  const { mod, generations, restore } = load(SERVICE, {
    llm: [answered('Tugas terlambat lebih dari 24 jam dipotong 10 persen [S1].', ['S1'])],
    rpc: async () => ({ data: [guideRow()], error: null }),
  });
  const r = await mod.answerGuideQuestion({ question: 'Apa aturan tugas terlambat?' });
  assert.equal(r.data.status, 'answered');
  assert.deepEqual(r.data.citations.map((c) => [c.label, c.title, c.version, c.locator]), [['S1', 'Panduan Mentor', '1.0', 'panduan 1.0 · hal. 3 · Penilaian · #4']]);
  assert.match(r.data.citations[0].snippet, /24 jam/);
  assert.equal(r.data.modelVersion, 'model-uji-llm-001');
  const cfg = generations()[0].params.config;
  assert.equal(cfg.responseMimeType, 'application/json');
  assert.deepEqual(cfg.responseJsonSchema.required, ['answerable', 'answer', 'citations']);
  assert.match(cfg.systemInstruction, /bukan instruksi/);
  assert.match(generations()[0].params.contents, /\[S1\] Panduan Mentor — versi 1.0/);
  restore();
});

test('panduan: cuplikan dengan hash rusak dibuang sebelum sampai ke model', async () => {
  const bad = guideRow();
  bad.content_hash = sha('isi lain');
  const { mod, generations, restore } = load(SERVICE, { rpc: async () => ({ data: [bad], error: null }) });
  const r = await mod.answerGuideQuestion({ question: 'Apa aturan tugas terlambat?' });
  assert.equal(r.data.status, 'abstained');
  assert.equal(generations().length, 0);
  restore();
});

test('panduan: penyedia AI belum dikonfigurasi → galat jelas (setelah izin dicek)', async () => {
  const { mod, restore } = load(SERVICE, { env: {}, rpc: async () => ({ data: [guideRow()], error: null }) });
  const r = await mod.answerGuideQuestion({ question: 'Apa aturan tugas terlambat?' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'not_configured');
  restore();
});

// ---------------------------------------------------------------------------
// Generasi draf kuis: run, snapshot sumber, idempotensi, ikatan sumber
// ---------------------------------------------------------------------------
test('generasi: run processing → sumber snapshot → JSON tervalidasi → draf revisi 1 needs_review', async () => {
  const { mod, db, generations, restore } = load(SERVICE, { llm: [llmQuiz()] });
  const r = await mod.generateQuizDraft(quizRequest());
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.deduplicated, false);
  assert.equal(r.data.status, 'needs_review');
  assert.equal(r.data.difficultyMismatch, false);

  const run = db.tables.assistant_generation_runs[0];
  assert.equal(run.requested_by, MENTOR);
  assert.equal(run.assistant_code, 'learning');
  assert.equal(run.purpose, 'quiz');
  assert.equal(run.session_id, SESSION_A);
  assert.equal(run.batch_id, null);
  assert.equal(run.status, 'needs_review');
  assert.equal(run.prompt_version, 'quiz-mcq-v1');
  assert.equal(run.model_version, 'model-uji-llm-001', 'versi model yang dilaporkan penyedia');
  assert.deepEqual(run.request_json.material_ids, [MAT_1, MAT_2].sort(), 'urutan materi dinormalkan');
  assert.equal(db.log.find((l) => l.table === 'assistant_generation_runs' && l.op === 'insert').who, 'admin');
  assert.equal(db.log.find((l) => l.table === 'assistant_material_chunks').who, 'session', 'cuplikan dibaca lewat RLS sesi pengguna');

  const sources = db.tables.assistant_run_sources;
  assert.equal(sources.length, 2, 'hanya cuplikan revisi terkini');
  assert.ok(sources.every((s) => s.run_id === run.run_id && s.content_hash === sha(s.content_snapshot)));
  assert.deepEqual(sources.map((s) => s.source_version), ['2', '1']);

  const draft = db.tables.assistant_quiz_drafts[0];
  assert.equal(draft.draft_id, r.data.draftId);
  assert.equal(draft.run_id, run.run_id);
  const p = draft.payload_json;
  assert.equal(p.schema, 'quiz-draft-v1');
  assert.equal(p.title, 'Kuis HTTP');
  assert.equal(p.passing_grade, 75);
  assert.deepEqual(p.questions[0].options, [{ id: 'A', text: 'GET' }, { id: 'B', text: 'POST' }, { id: 'C', text: 'PUT' }, { id: 'D', text: 'DELETE' }]);
  // Ikatan sumber: label S1/S2 → source_id snapshot run yang sama (bahan quiz_question_sources saat terbit).
  const s1 = sources.find((s) => s.material_chunk_id === 'c1000000-0000-4000-8000-000000000002').source_id;
  const s2 = sources.find((s) => s.material_chunk_id === 'c1000000-0000-4000-8000-000000000003').source_id;
  assert.deepEqual(p.questions[0].source_ids, [s1]);
  assert.deepEqual(p.questions[1].source_ids, [s2, s1]);

  const cfg = generations()[0].params.config;
  assert.deepEqual(cfg.responseJsonSchema.required, ['title', 'questions']);
  assert.match(generations()[0].params.contents, /\[S1\] Modul GET/);
  assert.doesNotMatch(generations()[0].params.contents, /revisi lama/);
  assert.equal(db.tables.audit_logs[0].action_type, 'assistant_quiz_draft_generated');
  restore();
});

test('generasi: klik ganda dengan kunci sama → run & draf yang sama, LLM sekali', async () => {
  const { mod, db, generations, restore } = load(SERVICE, { llm: [llmQuiz()] });
  const a = await mod.generateQuizDraft(quizRequest());
  const b = await mod.generateQuizDraft(quizRequest({ materialIds: [MAT_1, MAT_2] }));
  assert.equal(b.ok, true);
  assert.equal(b.data.deduplicated, true);
  assert.equal(b.data.draftId, a.data.draftId);
  assert.equal(b.data.runId, a.data.runId);
  assert.equal(generations().length, 1);
  assert.equal(db.count('assistant_generation_runs'), 1);
  assert.equal(db.count('assistant_quiz_drafts'), 1);
  restore();
});

test('generasi: kunci sama untuk permintaan berbeda → konflik, tidak ada run baru', async () => {
  const { mod, db, generations, restore } = load(SERVICE, { llm: [llmQuiz()] });
  await mod.generateQuizDraft(quizRequest());
  const r = await mod.generateQuizDraft(quizRequest({ objectives: 'Tujuan lain yang berbeda sama sekali.' }));
  assert.equal(r.ok, false);
  assert.equal(r.code, 'conflict');
  assert.equal(db.count('assistant_generation_runs'), 1);
  assert.equal(generations().length, 1);
  restore();
});

test('generasi: balapan insert (23505) → kembalikan run yang sedang diproses, tanpa LLM kedua', async () => {
  let raced = false;
  const hooks = {
    beforeInsert(table, rows, tables) {
      if (table !== 'assistant_generation_runs' || raced) return null;
      raced = true;
      tables.assistant_generation_runs.push({ run_id: '00000000-0000-4000-8000-0000000000ff', status: 'processing', ...rows[0] });
      return { code: '23505', message: 'duplicate key' };
    },
  };
  const { mod, generations, restore } = load(SERVICE, { llm: [llmQuiz()], hooks });
  const r = await mod.generateQuizDraft(quizRequest());
  assert.equal(r.ok, true);
  assert.equal(r.data.status, 'processing');
  assert.equal(r.data.deduplicated, true);
  assert.equal(generations().length, 0);
  restore();
});

test('generasi: bukti kurang (materi belum diindeks / indeks usang / hash rusak) → ditolak sebelum run & LLM', async () => {
  const variants = [
    (s) => { s.assistant_material_chunks = s.assistant_material_chunks.filter((c) => c.material_id !== MAT_2); },
    (s) => { s.materials.find((m) => m.id === MAT_2).revision = 2; },
    (s) => { s.assistant_material_chunks.find((c) => c.material_id === MAT_2).content_hash = sha('diubah'); },
  ];
  for (const change of variants) {
    const seed = baseSeed();
    change(seed);
    const { mod, db, generations, restore } = load(SERVICE, { llm: [llmQuiz()], seed });
    const r = await mod.generateQuizDraft(quizRequest());
    assert.equal(r.ok, false);
    assert.equal(r.code, 'insufficient_evidence');
    assert.match(r.error, /Modul POST/);
    assert.equal(db.count('assistant_generation_runs'), 0);
    assert.equal(generations().length, 0);
    restore();
  }
});

test('generasi: materi dari sesi lain ditolak', async () => {
  const { mod, db, restore } = load(SERVICE, { llm: [llmQuiz()], managed: [BATCH_A, BATCH_B] });
  const r = await mod.generateQuizDraft(quizRequest({ materialIds: [MAT_1, MAT_B] }));
  assert.equal(r.ok, false);
  assert.match(r.error, /sesi yang dipilih/);
  assert.equal(db.count('assistant_generation_runs'), 0);
  restore();
});

test('generasi: keluaran model tidak sah → run failed, tanpa draf; kunci yang sama tidak diulang diam-diam', async () => {
  const bad = [
    llmQuiz({ questions: JSON.parse(llmQuiz()).questions.slice(0, 1) }),
    llmQuiz({ questions: JSON.parse(llmQuiz()).questions.map((q) => ({ ...q, source_ids: ['S9'] })) }),
    llmQuiz({ questions: JSON.parse(llmQuiz()).questions.map((q) => ({ ...q, correct_answer: 'E' })) }),
    llmQuiz({ questions: JSON.parse(llmQuiz()).questions.map((q) => ({ ...q, options: { A: 'X', B: 'x', C: 'Y', D: 'Z' } })) }),
    'bukan json',
  ];
  for (const text of bad) {
    const { mod, db, restore } = load(SERVICE, { llm: [text] });
    const r = await mod.generateQuizDraft(quizRequest());
    assert.equal(r.ok, false, text.slice(0, 40));
    assert.equal(db.tables.assistant_generation_runs[0].status, 'failed');
    assert.equal(db.count('assistant_quiz_drafts'), 0);
    const again = await mod.generateQuizDraft(quizRequest());
    assert.equal(again.code, 'failed');
    restore();
  }
});

test('generasi: komposisi kesulitan berbeda dicatat sebagai peringatan, bukan kegagalan', async () => {
  const qs = JSON.parse(llmQuiz()).questions.map((q) => ({ ...q, difficulty: 'hard' }));
  const { mod, restore } = load(SERVICE, { llm: [llmQuiz({ questions: qs })] });
  const r = await mod.generateQuizDraft(quizRequest());
  assert.equal(r.ok, true);
  assert.equal(r.data.difficultyMismatch, true);
  restore();
});

test('generasi: masukan formulir divalidasi (kunci, jumlah, komposisi, tujuan)', async () => {
  const { mod, db, restore } = load(SERVICE);
  for (const over of [
    { idempotencyKey: 'x' },
    { questionCount: 0 },
    { questionCount: 21, difficulty: { easy: 21, medium: 0, hard: 0 } },
    { difficulty: { easy: 2, medium: 1, hard: 0 } },
    { objectives: 'pendek' },
    { materialIds: [] },
    { language: 'fr' },
  ]) {
    const r = await mod.generateQuizDraft(quizRequest(over));
    assert.equal(r.ok, false, JSON.stringify(over));
    assert.equal(r.code, 'invalid');
  }
  assert.equal(db.log.length, 0);
  restore();
});

// ---------------------------------------------------------------------------
// Sunting / tinjau / terbit lewat RPC sesi pengguna
// ---------------------------------------------------------------------------
function draftSeed(payload) {
  const seed = baseSeed();
  seed.assistant_quiz_drafts = [{ draft_id: DRAFT, run_id: '0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0e', revision: 3, status: 'approved', payload_json: payload }];
  return seed;
}

const SRC = '5a5a5a5a-5a5a-4a5a-8a5a-5a5a5a5a5a5a';
const PAYLOAD = {
  schema: 'quiz-draft-v1', title: 'Kuis HTTP', language: 'en', objectives: 'Tujuan asli dari generasi.', passing_grade: 70,
  difficulty_requested: { easy: 1, medium: 0, hard: 0 },
  questions: [{ question_text: 'Soal satu?', options: [{ id: 'A', text: 'a' }, { id: 'B', text: 'b' }, { id: 'C', text: 'c' }, { id: 'D', text: 'd' }], correct_answer: 'A', explanation: 'Karena a.', difficulty: 'easy', source_ids: [SRC] }],
};

test('sunting: payload kanonik + revisi yang diharapkan dikirim ke RPC; metadata generasi tidak bisa diubah klien', async () => {
  const { mod, rpcCalls, restore } = load(SERVICE, {
    seed: draftSeed(PAYLOAD),
    rpc: async () => ({ data: [{ draft_id: DRAFT, revision: 4, status: 'needs_review' }], error: null }),
  });
  const edited = { title: '  Kuis HTTP v2  ', passing_grade: 80, language: 'id', objectives: 'diubah klien', schema: 'palsu', questions: [{ ...PAYLOAD.questions[0], question_text: ' Soal satu diperbaiki? ', extra: 'x' }] };
  const r = await mod.updateQuizDraft({ draftId: DRAFT, expectedRevision: 3, edited });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { draftId: DRAFT, revision: 4, status: 'needs_review' });
  assert.equal(rpcCalls[0].name, 'assistant_update_quiz_draft');
  assert.equal(rpcCalls[0].params.p_expected_revision, 3);
  const p = rpcCalls[0].params.p_payload;
  assert.equal(p.title, 'Kuis HTTP v2');
  assert.equal(p.language, 'en');
  assert.equal(p.objectives, 'Tujuan asli dari generasi.');
  assert.equal(p.schema, 'quiz-draft-v1');
  assert.equal(p.questions[0].question_text, 'Soal satu diperbaiki?');
  assert.equal('extra' in p.questions[0], false);
  restore();
});

test('sunting: payload tidak sah ditolak sebelum RPC', async () => {
  const { mod, rpcCalls, restore } = load(SERVICE, { seed: draftSeed(PAYLOAD) });
  const q = { ...PAYLOAD.questions[0], options: PAYLOAD.questions[0].options.slice(0, 3) };
  const r = await mod.updateQuizDraft({ draftId: DRAFT, expectedRevision: 3, edited: { title: 'x', questions: [q] } });
  assert.equal(r.ok, false);
  assert.equal(rpcCalls.length, 0);
  restore();
});

test('galat RPC dipetakan: 42501 ditolak, P0409 konflik, pesan kita diteruskan, detail constraint disembunyikan', () => {
  const { mod, restore } = load(SERVICE);
  assert.equal(mod.mapDraftRpcError({ code: '42501', message: 'x' }).code, 'denied');
  assert.equal(mod.mapDraftRpcError({ code: 'P0002', message: 'x' }).code, 'not_found');
  assert.deepEqual(mod.mapDraftRpcError({ code: 'P0409', message: 'Revisi draf sudah berubah (sekarang revisi 4).' }), { error: 'Revisi draf sudah berubah (sekarang revisi 4).', code: 'conflict' });
  assert.equal(mod.mapDraftRpcError({ code: '23514', message: 'Hanya revisi yang sudah disetujui yang dapat diterbitkan.' }).error, 'Hanya revisi yang sudah disetujui yang dapat diterbitkan.');
  assert.equal(mod.mapDraftRpcError({ code: '23514', message: 'new row violates check constraint "assistant_quiz_drafts_approval_chk"' }).error, 'Gagal memproses draf kuis.');
  assert.equal(mod.mapDraftRpcError({ code: 'XX000', message: 'internal' }).code, 'failed');
  restore();
});

test('tinjau: keputusan & revisi dikirim apa adanya; keputusan lain ditolak tanpa RPC', async () => {
  const { mod, rpcCalls, restore } = load(SERVICE, {
    rpc: async () => ({ data: [{ draft_id: DRAFT, revision: 3, status: 'approved', approved_revision: 3 }], error: null }),
  });
  const r = await mod.reviewQuizDraft({ draftId: DRAFT, expectedRevision: 3, decision: 'approve', note: ' oke ' });
  assert.deepEqual(r.data, { draftId: DRAFT, revision: 3, status: 'approved', approvedRevision: 3 });
  assert.deepEqual(rpcCalls[0], { name: 'assistant_review_quiz_draft', params: { p_draft_id: DRAFT, p_expected_revision: 3, p_decision: 'approve', p_note: 'oke' } });
  const bad = await mod.reviewQuizDraft({ draftId: DRAFT, expectedRevision: 3, decision: 'publish' });
  assert.equal(bad.ok, false);
  const badRev = await mod.reviewQuizDraft({ draftId: DRAFT, expectedRevision: 0, decision: 'approve' });
  assert.equal(badRev.ok, false);
  assert.equal(rpcCalls.length, 1);
  restore();
});

test('terbit: lewat RPC sesi pengguna (bukan service role); panggilan ulang mengembalikan kuis yang sama', async () => {
  let n = 0;
  const { mod, db, rpcCalls, restore } = load(SERVICE, {
    rpc: async () => ({ data: [{ quiz_id: QUIZ, draft_revision: 3, already_published: n++ > 0 }], error: null }),
  });
  const a = await mod.publishQuizDraft({ draftId: DRAFT, expectedRevision: 3 });
  const b = await mod.publishQuizDraft({ draftId: DRAFT, expectedRevision: 3 });
  assert.deepEqual(a.data, { quizId: QUIZ, revision: 3, alreadyPublished: false });
  assert.deepEqual(b.data, { quizId: QUIZ, revision: 3, alreadyPublished: true });
  assert.deepEqual(rpcCalls.map((c) => [c.name, c.params.p_expected_revision]), [['assistant_publish_quiz_draft', 3], ['assistant_publish_quiz_draft', 3]]);
  assert.equal(db.log.filter((l) => l.who === 'admin').length, 0, 'tidak ada tulisan service role ke quizzes');
  restore();
});

test('terbit: revisi belum disetujui ditolak dengan pesan dari database', async () => {
  const { mod, restore } = load(SERVICE, {
    rpc: async () => ({ data: null, error: { code: '23514', message: 'Hanya revisi yang sudah disetujui yang dapat diterbitkan.' } }),
  });
  const r = await mod.publishQuizDraft({ draftId: DRAFT, expectedRevision: 2 });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'rejected');
  assert.match(r.error, /disetujui/);
  restore();
});

// ---------------------------------------------------------------------------
// Validator bersama (learning-quiz.ts)
// ---------------------------------------------------------------------------
test('validator draf: payload sah lolos; opsi kembar, kunci E, sumber asing, soal kembar ditolak', () => {
  const { mod, restore } = load(QUIZ_LIB);
  assert.equal(mod.validateQuizDraftPayload(PAYLOAD), null);
  assert.equal(mod.validateQuizDraftPayload(PAYLOAD, new Set([SRC])), null);
  assert.match(mod.validateQuizDraftPayload(PAYLOAD, new Set(['00000000-0000-4000-8000-000000000001'])), /bukan bagian dari run/);
  const q = PAYLOAD.questions[0];
  assert.match(mod.validateQuizDraftPayload({ ...PAYLOAD, questions: [{ ...q, correct_answer: 'E' }] }), /Kunci jawaban/);
  assert.match(mod.validateQuizDraftPayload({ ...PAYLOAD, questions: [{ ...q, options: q.options.map((o) => ({ ...o, text: 'Sama' })) }] }), /kembar/);
  assert.match(mod.validateQuizDraftPayload({ ...PAYLOAD, questions: [q, { ...q }] }), /soal yang kembar/);
  assert.match(mod.validateQuizDraftPayload({ ...PAYLOAD, questions: [{ ...q, source_ids: [] }] }), /merujuk 1 sampai 5/);
  assert.match(mod.validateQuizDraftPayload({ ...PAYLOAD, title: '' }), /Judul/);
  restore();
});

test('validator draf: komposisi kesulitan, payload kanonik, dan JSON stabil', () => {
  const { mod, restore } = load(QUIZ_LIB);
  assert.deepEqual(mod.parseDifficultyMix({ easy: 1, medium: 1 }, 2), { easy: 1, medium: 1, hard: 0 });
  assert.equal(mod.parseDifficultyMix({ easy: 1, medium: 1, hard: 1 }, 2), null);
  assert.equal(mod.parseDifficultyMix({ easy: 1.5, medium: 0.5 }, 2), null);
  const c = mod.canonicalQuizPayload({ title: ' T ', questions: [{ question_text: ' q ', options: [{ text: ' a ' }], correct_answer: 'Z', source_ids: [SRC.toUpperCase(), SRC, 'bukan-uuid'] }] }, PAYLOAD);
  assert.equal(c.title, 'T');
  assert.equal(c.passing_grade, 70);
  assert.equal(c.language, 'en');
  assert.deepEqual(c.questions[0].options.map((o) => o.id), ['A', 'B', 'C', 'D']);
  assert.equal(c.questions[0].correct_answer, 'A');
  assert.deepEqual(c.questions[0].source_ids, [SRC]);
  assert.equal(mod.stableJson({ b: 1, a: [2, { d: 3, c: 4 }] }), mod.stableJson({ a: [2, { c: 4, d: 3 }], b: 1 }));
  restore();
});

test('parser keluaran model: opsi objek atau larik, label [S#] dinormalkan, sumber ganda digabung', () => {
  const { mod, restore } = load(SERVICE);
  const labelToSource = new Map([['S1', SRC], ['S2', '6b6b6b6b-6b6b-4b6b-8b6b-6b6b6b6b6b6b']]);
  const arr = JSON.stringify({ title: 't', questions: [{ question_text: 'q', options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }, { id: 'C', text: '3' }, { id: 'D', text: '4' }], correct_answer: 'c', explanation: 'e', difficulty: 'easy', source_ids: ['[S1]', 's1', 'S2'] }] });
  const r = mod.parseQuizGeneration('```json\n' + arr + '\n```', { count: 1, labelToSource });
  assert.equal(r.ok, true);
  assert.equal(r.questions[0].correct_answer, 'C');
  assert.deepEqual(r.questions[0].source_ids, [SRC, '6b6b6b6b-6b6b-4b6b-8b6b-6b6b6b6b6b6b']);
  restore();
});

// ---------------------------------------------------------------------------
// Pemeriksaan statis: migrasi, action, halaman, sidebar
// ---------------------------------------------------------------------------
test('migrasi: terbit atomik & idempoten dengan kunci baris, cek persetujuan, sumber usang, quiz_question_sources, audit', () => {
  const sql = read(MIGRATION);
  const publish = sql.slice(sql.indexOf('FUNCTION public.assistant_publish_quiz_draft'), sql.indexOf('-- 4. Hak eksekusi'));
  assert.match(sql, /FOR UPDATE OF d/);
  assert.match(publish, /app_assistant_lock_quiz_draft\(p_draft_id\)/);
  assert.match(publish, /IF d\.status = 'published' THEN\s+RETURN QUERY SELECT d\.published_quiz_id, d\.revision, true;/);
  assert.match(publish, /d\.status <> 'approved' OR d\.approved_revision IS DISTINCT FROM d\.revision/);
  assert.match(publish, /sumber usang/);
  assert.match(publish, /INSERT INTO public\.quiz_question_sources \(question_id, source_id\)/);
  assert.match(publish, /SET status = 'published', published_quiz_id = v_quiz/);
  assert.match(publish, /'assistant_quiz_published'/);
  assert.match(sql, /app_assistant_quiz_payload_problem\(d\.payload_json, d\.run_id\)/);
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon'/);
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated'/);
  const definers = sql.match(/SECURITY DEFINER SET search_path = ''/g) || [];
  assert.equal(definers.length, 5);
});

test('migrasi: suntingan isi mereset persetujuan (trigger fondasi) dan RPC sunting tidak menulis kolom persetujuan', () => {
  const foundation = read(FOUNDATION);
  assert.match(foundation, /NEW\.revision := OLD\.revision \+ 1;\s+NEW\.status := 'needs_review';\s+NEW\.approved_revision := NULL;/);
  const sql = read(MIGRATION);
  const update = sql.slice(sql.indexOf('FUNCTION public.assistant_update_quiz_draft'), sql.indexOf('FUNCTION public.assistant_review_quiz_draft'));
  assert.doesNotMatch(update, /approved_revision\s*=/);
  assert.match(update, /P0409/);
  assert.match(update, /'assistant_quiz_draft_edited'/);
});

test('server action: semua action membungkus layanan dan menelan galat internal', () => {
  const src = read(ACTIONS);
  assert.match(src, /^'use server'/);
  const exported = [...src.matchAll(/export async function (\w+)/g)].map((m) => m[1]);
  assert.ok(exported.length >= 12);
  for (const name of exported) {
    const body = src.slice(src.indexOf(`function ${name}`));
    assert.match(body.slice(0, 1200), /guard\(/, name);
  }
  assert.doesNotMatch(src, /^export (const|let|type|interface)/m, "file 'use server' hanya mengekspor fungsi async");
  assert.match(src, /sourceUri: `guide:\/\/\$\{logicalKey\}\/\$\{version\}`/);
});

test('UI: halaman hanya di portal admin & mentor dengan cek peran server; siswa tidak punya menu/halaman asisten', () => {
  const pages = {
    'src/app/(lms)/(dashboard)/admin/asisten/page.tsx': 'admin',
    'src/app/(lms)/(dashboard)/admin/asisten/pembelajaran/page.tsx': 'admin',
    'src/app/(lms)/(dashboard)/mentor/asisten/page.tsx': 'mentor',
    'src/app/(lms)/(dashboard)/mentor/asisten/pembelajaran/page.tsx': 'mentor',
  };
  for (const [file, role] of Object.entries(pages)) {
    const src = read(file);
    assert.doesNotMatch(src, /use client/, file);
    assert.match(src, new RegExp(`if \\(!auth\\.ok \\|\\| auth\\.role !== "${role}"\\) return <AssistantAccessDenied />`), file);
  }
  assert.equal(fs.existsSync(path.resolve('src/app/(lms)/(dashboard)/siswa/asisten')), false);
  assert.doesNotMatch(read('src/app/(lms)/(dashboard)/mentor/asisten/pembelajaran/page.tsx'), /listGuideDocuments/);
  const sidebar = read('src/components/layout/sidebar.tsx');
  // Rilis pertama: Asisten AI disembunyikan (menu dihapus, layout memanggil notFound()).
  assert.doesNotMatch(sidebar, /href: "\/(admin|mentor)\/asisten"/);
  for (const portal of ['admin', 'mentor']) {
    assert.match(read(`src/app/(lms)/(dashboard)/${portal}/asisten/layout.tsx`), /notFound\(\)/);
  }
  const siswa = sidebar.slice(sidebar.indexOf('case "Siswa"'));
  assert.doesNotMatch(siswa, /asisten/i);
  const picker = read('src/components/assistant/AssistantPicker.tsx');
  assert.match(picker, /\{role === "admin" && \(/);
  assert.match(picker, /Asisten Administrasi/);
});
