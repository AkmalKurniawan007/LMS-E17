'use server'

import { revalidatePath } from 'next/cache'
import {
  answerGuideQuestion,
  generateQuizDraft,
  getLearningAssistantScope,
  getQuizDraftDetail,
  listGuideDocuments,
  listQuizDrafts,
  publishQuizDraft,
  reviewQuizDraft,
  updateQuizDraft,
  type ActionResult,
  type GuideAnswer,
  type GuideDocumentSummary,
  type LearningAssistantScope,
  type QuizDraftDetail,
  type QuizDraftSummary,
  type QuizGenerationOutcome,
} from '@/lib/assistant/learning-assistant.server'
import { indexGuideDocument, indexMaterialText, markGuideDocumentReviewed, type GuidePermission } from '@/lib/assistant/chunking.server'
import { getAssistantProvider } from '@/lib/assistant/llm-client.server'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'

/**
 * Server Action Asisten Pembelajaran. Setiap action adalah endpoint POST publik, jadi
 * otorisasi (sesi + peran + batch) selalu dijalankan ulang di lapisan layanan; action ini
 * hanya pembungkus tipis + penangkap galat agar detail internal tidak bocor ke klien.
 */

const FAILED = 'Terjadi kesalahan di server. Coba lagi.'
const MAX_CURATED_TEXT = 200_000

async function guard<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn()
  } catch {
    return { ok: false, error: FAILED }
  }
}

export async function getLearningScopeAction(): Promise<ActionResult<LearningAssistantScope>> {
  return guard(() => getLearningAssistantScope())
}

export async function askGuideAction(input: { question: string; batchId?: string | null; sessionId?: string | null }): Promise<ActionResult<GuideAnswer>> {
  return guard(() => answerGuideQuestion(input))
}

export async function generateQuizDraftAction(input: {
  idempotencyKey: string
  sessionId: string
  materialIds: string[]
  objectives: string
  questionCount: number
  language: 'id' | 'en'
  difficulty: { easy: number; medium: number; hard: number }
  title?: string
  passingGrade?: number
}): Promise<ActionResult<QuizGenerationOutcome>> {
  return guard(() => generateQuizDraft(input))
}

export async function listQuizDraftsAction(filter: { sessionId?: string | null; status?: string | null } = {}): Promise<ActionResult<QuizDraftSummary[]>> {
  return guard(() => listQuizDrafts(filter))
}

export async function getQuizDraftAction(draftId: string): Promise<ActionResult<QuizDraftDetail>> {
  return guard(() => getQuizDraftDetail(draftId))
}

export async function updateQuizDraftAction(input: { draftId: string; expectedRevision: number; edited: unknown }) {
  return guard(() => updateQuizDraft(input))
}

export async function reviewQuizDraftAction(input: {
  draftId: string
  expectedRevision: number
  decision: 'approve' | 'reject'
  note?: string
}) {
  return guard(() => reviewQuizDraft(input))
}

export async function publishQuizDraftAction(input: { draftId: string; expectedRevision: number }) {
  return guard(async () => {
    const result = await publishQuizDraft(input)
    if (result.ok && !result.data.alreadyPublished) {
      revalidatePath('/mentor/quizzes')
      revalidatePath('/siswa/courses')
    }
    return result
  })
}

// -----------------------------------------------------------------------------
// Pengindeksan sumber (teks terkurasi; tidak mengambil URL bebas)
// -----------------------------------------------------------------------------

function curatedText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.replace(/\r\n?/g, '\n')
  if (!text.trim() || text.length > MAX_CURATED_TEXT) return null
  return text
}

/** Indeks teks materi (admin atau mentor batch materi) untuk revisi materi saat ini. */
export async function indexMaterialTextAction(input: { materialId: string; text: string }) {
  return guard(async () => {
    if (!isStrictUuid(input?.materialId)) return { ok: false as const, error: 'Materi tidak valid.' }
    const text = curatedText(input.text)
    if (!text) return { ok: false as const, error: `Teks materi wajib diisi (maksimal ${MAX_CURATED_TEXT.toLocaleString('id-ID')} karakter).` }
    // Tanpa penyedia AI, cuplikan tetap tersimpan untuk pencarian leksikal (embedding NULL).
    return indexMaterialText({ materialId: input.materialId, text, embed: getAssistantProvider().ok })
  })
}

const GUIDE_KEY = /^[a-z0-9][a-z0-9._-]{1,79}$/
const GUIDE_VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/

/** Indeks satu versi panduan (status draft). Hanya admin; layanan memeriksa ulang peran. */
export async function indexGuideDocumentAction(input: {
  logicalKey: string
  version: string
  title: string
  text: string
  allowMentor: boolean
}) {
  return guard(async () => {
    const logicalKey = typeof input?.logicalKey === 'string' ? input.logicalKey.trim().toLowerCase() : ''
    const version = typeof input?.version === 'string' ? input.version.trim() : ''
    const title = typeof input?.title === 'string' ? input.title.trim() : ''
    if (!GUIDE_KEY.test(logicalKey)) return { ok: false as const, error: 'Kunci panduan: huruf kecil, angka, titik, minus, atau garis bawah (2–80 karakter).' }
    if (!GUIDE_VERSION.test(version)) return { ok: false as const, error: 'Versi panduan tidak valid (contoh: 1.0 atau 2026-11).' }
    if (!title || title.length > 200) return { ok: false as const, error: 'Judul panduan wajib diisi (maksimal 200 karakter).' }
    const text = curatedText(input.text)
    if (!text) return { ok: false as const, error: `Teks panduan wajib diisi (maksimal ${MAX_CURATED_TEXT.toLocaleString('id-ID')} karakter).` }
    const permissions: GuidePermission[] = [{ role: 'admin', assistant: 'learning' }]
    if (input.allowMentor === true) permissions.push({ role: 'mentor', assistant: 'learning' })
    return indexGuideDocument({
      logicalKey,
      version,
      title,
      sourceUri: `guide://${logicalKey}/${version}`,
      text,
      permissions,
      embed: getAssistantProvider().ok,
    })
  })
}

export async function markGuideReviewedAction(documentId: string) {
  return guard(() => markGuideDocumentReviewed(documentId))
}

export async function listGuideDocumentsAction(): Promise<ActionResult<GuideDocumentSummary[]>> {
  return guard(() => listGuideDocuments())
}
