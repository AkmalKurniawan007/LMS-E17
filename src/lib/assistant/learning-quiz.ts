/**
 * Tipe & validasi draf kuis Asisten Pembelajaran yang dipakai bersama oleh server dan UI.
 * Modul ini murni (tanpa akses DB/LLM) sehingga aman diimpor komponen klien.
 *
 * Aturan yang sama ditegakkan ulang di database oleh
 * public.app_assistant_quiz_payload_problem() (migrasi 20261127120000); validasi di sini
 * hanya untuk umpan balik cepat dan pemeriksaan keluaran LLM sebelum disimpan.
 */

export const QUIZ_DRAFT_SCHEMA = 'quiz-draft-v1'
export const OPTION_IDS = ['A', 'B', 'C', 'D'] as const
export type OptionId = (typeof OPTION_IDS)[number]

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]
export type DifficultyMix = Record<Difficulty, number>
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: 'Mudah', medium: 'Sedang', hard: 'Sulit' }

export type QuizLanguage = 'id' | 'en'
export const LANGUAGE_LABEL: Record<QuizLanguage, string> = { id: 'Bahasa Indonesia', en: 'English' }

export const MAX_GENERATED_QUESTIONS = 20
export const MAX_DRAFT_QUESTIONS = 30
export const MAX_SOURCES_PER_QUESTION = 5
export const MAX_SELECTED_MATERIALS = 10
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/

export type DraftStatus = 'needs_review' | 'approved' | 'rejected' | 'published'
export const DRAFT_STATUS_LABEL: Record<DraftStatus, string> = {
  needs_review: 'Perlu ditinjau',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  published: 'Terbit di LMS',
}

export type QuizDraftOption = { id: OptionId; text: string }

export type QuizDraftQuestion = {
  question_text: string
  options: QuizDraftOption[]
  correct_answer: OptionId
  explanation: string
  difficulty: Difficulty
  /** source_id di assistant_run_sources milik run draf ini. */
  source_ids: string[]
}

export type QuizDraftPayload = {
  schema: typeof QUIZ_DRAFT_SCHEMA
  title: string
  language: QuizLanguage
  objectives: string
  passing_grade: number
  difficulty_requested: DifficultyMix
  questions: QuizDraftQuestion[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === 'string' && (DIFFICULTIES as readonly string[]).includes(value)
}

export function emptyDifficultyMix(): DifficultyMix {
  return { easy: 0, medium: 0, hard: 0 }
}

/** Komposisi kesulitan bilangan bulat ≥ 0 yang totalnya sama dengan jumlah soal. */
export function parseDifficultyMix(raw: unknown, questionCount: number): DifficultyMix | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const mix = emptyDifficultyMix()
  for (const d of DIFFICULTIES) {
    const v = r[d] ?? 0
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_GENERATED_QUESTIONS) return null
    mix[d] = v
  }
  return mix.easy + mix.medium + mix.hard === questionCount ? mix : null
}

export function countDifficulties(questions: Pick<QuizDraftQuestion, 'difficulty'>[]): DifficultyMix {
  const mix = emptyDifficultyMix()
  for (const q of questions) if (isDifficulty(q.difficulty)) mix[q.difficulty] += 1
  return mix
}

export function sameDifficultyMix(a: DifficultyMix, b: DifficultyMix): boolean {
  return DIFFICULTIES.every(d => a[d] === b[d])
}

const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/**
 * Validasi isi draf. Mengembalikan pesan galat pertama (Bahasa Indonesia) atau null.
 * `allowedSourceIds` (opsional) membatasi rujukan ke sumber milik run draf.
 */
export function validateQuizDraftPayload(raw: unknown, allowedSourceIds?: ReadonlySet<string>): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'Isi draf harus berupa objek.'
  const p = raw as Record<string, unknown>
  const title = clean(p.title)
  if (!title || title.length > 200) return 'Judul kuis wajib diisi (maksimal 200 karakter).'
  if (p.passing_grade !== undefined) {
    if (typeof p.passing_grade !== 'number' || !Number.isFinite(p.passing_grade) || p.passing_grade < 0 || p.passing_grade > 100) {
      return 'Nilai lulus harus angka 0–100.'
    }
  }
  if (!Array.isArray(p.questions)) return 'Daftar soal tidak ditemukan.'
  if (p.questions.length < 1 || p.questions.length > MAX_DRAFT_QUESTIONS) return `Jumlah soal harus 1 sampai ${MAX_DRAFT_QUESTIONS}.`
  const seen = new Set<string>()
  for (let i = 0; i < p.questions.length; i++) {
    const n = i + 1
    const q = p.questions[i] as Record<string, unknown> | null
    if (!q || typeof q !== 'object' || Array.isArray(q)) return `Soal ${n} tidak valid.`
    const text = clean(q.question_text)
    if (!text || text.length > 2000) return `Teks soal ${n} wajib diisi (maksimal 2000 karakter).`
    const key = text.toLowerCase()
    if (seen.has(key)) return 'Ada soal yang kembar.'
    seen.add(key)
    if (!Array.isArray(q.options) || q.options.length !== 4) return `Soal ${n} wajib punya tepat 4 opsi (A–D).`
    const optionTexts = new Set<string>()
    for (let k = 0; k < 4; k++) {
      const o = q.options[k] as Record<string, unknown> | null
      if (!o || typeof o !== 'object' || o.id !== OPTION_IDS[k] || typeof o.text !== 'string') {
        return `Opsi soal ${n} harus berlabel A, B, C, D berurutan.`
      }
      const t = o.text.trim()
      if (!t || t.length > 500) return `Teks opsi soal ${n} wajib diisi (maksimal 500 karakter).`
      optionTexts.add(t.toLowerCase())
    }
    if (optionTexts.size !== 4) return `Opsi soal ${n} tidak boleh kembar.`
    if (!(OPTION_IDS as readonly unknown[]).includes(q.correct_answer)) return `Kunci jawaban soal ${n} harus A, B, C, atau D.`
    const explanation = clean(q.explanation)
    if (!explanation || explanation.length > 2000) return `Pembahasan soal ${n} wajib diisi (maksimal 2000 karakter).`
    if (q.difficulty !== undefined && !isDifficulty(q.difficulty)) return `Tingkat kesulitan soal ${n} tidak dikenal.`
    if (!Array.isArray(q.source_ids) || q.source_ids.length < 1 || q.source_ids.length > MAX_SOURCES_PER_QUESTION) {
      return `Soal ${n} wajib merujuk 1 sampai ${MAX_SOURCES_PER_QUESTION} sumber.`
    }
    for (const sid of q.source_ids) {
      if (!isUuid(sid)) return `Rujukan sumber soal ${n} tidak valid.`
      if (allowedSourceIds && !allowedSourceIds.has(sid.toLowerCase())) return `Sumber soal ${n} bukan bagian dari run draf ini.`
    }
  }
  return null
}

/**
 * Bentuk payload kanonik dari isian editor: hanya kolom yang dikenal, teks dirapikan.
 * Metadata generasi (bahasa, tujuan, komposisi diminta) diambil dari draf asal.
 */
export function canonicalQuizPayload(
  edited: { title: unknown; passing_grade?: unknown; questions: unknown },
  base: Pick<QuizDraftPayload, 'language' | 'objectives' | 'difficulty_requested'>,
): QuizDraftPayload {
  const questions = Array.isArray(edited.questions) ? edited.questions : []
  const pg = typeof edited.passing_grade === 'number' && Number.isFinite(edited.passing_grade) ? edited.passing_grade : 70
  return {
    schema: QUIZ_DRAFT_SCHEMA,
    title: clean(edited.title),
    language: base.language === 'en' ? 'en' : 'id',
    objectives: clean(base.objectives),
    passing_grade: pg,
    difficulty_requested: base.difficulty_requested ?? emptyDifficultyMix(),
    questions: questions.map((raw): QuizDraftQuestion => {
      const q = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
      const opts = Array.isArray(q.options) ? q.options : []
      return {
        question_text: clean(q.question_text),
        options: OPTION_IDS.map((id, k) => {
          const o = (opts[k] && typeof opts[k] === 'object' ? opts[k] : {}) as Record<string, unknown>
          return { id, text: clean(o.text) }
        }),
        correct_answer: (OPTION_IDS as readonly unknown[]).includes(q.correct_answer) ? (q.correct_answer as OptionId) : 'A',
        explanation: clean(q.explanation),
        difficulty: isDifficulty(q.difficulty) ? q.difficulty : 'medium',
        source_ids: Array.isArray(q.source_ids)
          ? [...new Set(q.source_ids.filter(isUuid).map(s => s.toLowerCase()))]
          : [],
      }
    }),
  }
}

/** JSON yang stabil (kunci objek diurutkan) untuk sidik permintaan idempoten. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}
