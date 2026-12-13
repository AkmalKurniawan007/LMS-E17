'use strict';
// Kuis reguler: soal tanpa correct_answer, nilai dihitung & disimpan di server.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ACTION = 'src/app/(lms)/(dashboard)/siswa/quiz/quiz-actions.ts';
const PAGE = 'src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx';
const USER = '11111111-1111-4111-8111-111111111111';
const QUIZ = '22222222-2222-4222-8222-222222222222';
const BATCH = '33333333-3333-4333-8333-333333333333';

function harness({ quiz = {}, attempts = [], capability = true, user = USER, insertError = null } = {}) {
  const rows = {
    quizzes: [{ id: QUIZ, title: 'Kuis 1', passing_grade: 70, max_retries: 3, deadline: null, sessions: { batch_id: BATCH }, ...quiz }],
    quiz_questions: [
      { id: 'q1', quiz_id: QUIZ, question_text: 'Satu', options: [{ id: 'A', text: 'a', is_correct: true }, { id: 'B', text: 'b' }], correct_answer: 'A', order_number: 1 },
      { id: 'q2', quiz_id: QUIZ, question_text: 'Dua', options: [{ id: 'A', text: 'a' }, { id: 'B', text: 'b' }], correct_answer: 'B', order_number: 2 },
    ],
    quiz_attempts: attempts.map((a) => ({ quiz_id: QUIZ, user_id: USER, ...a })),
  };
  const inserts = [];
  const selects = [];
  const service = {
    from(table) {
      const filters = [];
      const q = {
        select: (cols) => { selects.push({ table, cols }); return q; },
        eq: (k, v) => { filters.push((r) => r[k] === v); return q; },
        order: () => q,
        maybeSingle: async () => ({ data: rows[table].find((r) => filters.every((f) => f(r))) || null, error: null }),
        insert: async (row) => { if (insertError) return { error: insertError }; inserts.push({ table, row }); rows[table].push(row); return { error: null }; },
        then: (a, b) => Promise.resolve({ data: rows[table].filter((r) => filters.every((f) => f(r))), error: null }).then(a, b),
      };
      return q;
    },
  };
  const session = { auth: { getUser: async () => ({ data: { user: user ? { id: user } : null }, error: null }) } };
  const capCalls = [];
  const mods = {
    '@/lib/app-settings.server': { getAppSettings: async () => ({ maxQuizRetries: 1 }) },
    '@/utils/supabase/server': { createClient: async () => session },
    '@/utils/supabase/admin': { createAdminClient: () => service },
    '@/lib/access-tier.server': { requireCapability: async (...args) => { capCalls.push(args); if (!capability) throw Error('UNAUTHORIZED_NO_ACCESS'); return { tier: 'complete', enrollmentId: 'e1' }; } },
    '@/utils/logger-actions': { logAction: async () => {} },
  };
  const m = { exports: {} };
  const src = ts.transpileModule(fs.readFileSync(path.resolve(ACTION), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', src)((k) => { if (!mods[k]) throw Error('unexpected import ' + k); return mods[k]; }, m, m.exports);
  return { action: m.exports, inserts, selects, capCalls };
}

test('soal reguler dikirim tanpa correct_answer dan tanpa penanda opsi', async () => {
  const h = harness();
  const r = await h.action.getRegularQuizQuestions(QUIZ);
  assert.equal(r.success, true);
  assert.equal(r.questions.length, 2);
  assert.doesNotMatch(JSON.stringify(r), /correct|is_correct/);
  assert.ok(!h.selects.some((s) => s.table === 'quiz_questions' && /correct_answer/.test(s.cols)));
  assert.deepEqual(h.capCalls[0], [USER, BATCH, 'class_assignments']);
});

test('nilai dihitung di server dari kunci DB dan disimpan sebagai percobaan berikutnya', async () => {
  const h = harness({ attempts: [{ score: 0, attempt_number: 1 }] });
  const r = await h.action.submitQuizAttempt(QUIZ, { q1: 'A', q2: 'A' });
  assert.equal(r.success, true);
  assert.equal(r.score, 50);
  assert.equal(r.isPassed, false);
  assert.equal(r.attemptNumber, 2);
  assert.deepEqual(h.inserts[0].row, { quiz_id: QUIZ, user_id: USER, score: 50, is_passed: false, attempt_number: 2 });
});

test('batas kuis NULL ikut pengaturan, nilai eksplisit tetap berlaku', async () => {
  for (const max_retries of [null, 3]) {
    const h = harness({ quiz: { max_retries }, attempts: [{ score: 10 }] });
    const questions = await h.action.getRegularQuizQuestions(QUIZ);
    assert.equal(questions.maxRetries, max_retries ?? 1);
    const r = await h.action.submitQuizAttempt(QUIZ, { q1: 'A' });
    assert.equal(r.success, max_retries === 3);
  }
});

test('jawaban benar semua lulus', async () => {
  const r = await harness().action.submitQuizAttempt(QUIZ, { q1: 'A', q2: 'B' });
  assert.equal(r.score, 100);
  assert.equal(r.isPassed, true);
});

for (const [name, opts, answers] of [
  ['tanpa login', { user: null }, { q1: 'A' }],
  ['tanpa hak batch', { capability: false }, { q1: 'A' }],
  ['lewat deadline', { quiz: { deadline: '2000-01-01T00:00:00Z' } }, { q1: 'A' }],
  ['max_retries habis', { attempts: [1, 2, 3].map((n) => ({ score: 10, attempt_number: n })) }, { q1: 'A' }],
  ['sudah nilai 100', { attempts: [{ score: 100, attempt_number: 1 }] }, { q1: 'A' }],
  ['kuis BNSP', { quiz: { is_bnsp: true } }, { q1: 'A' }],
  ['jawaban bukan objek', {}, ['A', 'B']],
]) test('ditolak: ' + name, async () => {
  const h = harness(opts);
  const r = await h.action.submitQuizAttempt(QUIZ, answers);
  assert.equal(r.success, false);
  assert.equal(h.inserts.length, 0);
});

test('submit bersamaan (indeks unik 23505) tidak dianggap berhasil', async () => {
  const r = await harness({ insertError: { code: '23505', message: 'duplicate' } }).action.submitQuizAttempt(QUIZ, { q1: 'A' });
  assert.equal(r.success, false);
});

test('halaman kuis tidak lagi membaca kunci atau menulis quiz_attempts dari browser', () => {
  const page = fs.readFileSync(path.resolve(PAGE), 'utf8');
  assert.doesNotMatch(page, /correct_answer|correctAnswer/);
  assert.doesNotMatch(page, /from\('quiz_questions'\)/);
  assert.doesNotMatch(page, /from\('quiz_attempts'\)\.insert/);
  assert.match(page, /submitQuizAttempt/);
  assert.match(page, /submitBnspQuiz/);
});
