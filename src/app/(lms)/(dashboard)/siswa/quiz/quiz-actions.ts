'use server'

import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { requireCapability } from '@/lib/access-tier.server'
import { getAppSettings } from '@/lib/app-settings.server'
import { logAction } from '@/utils/logger-actions'

/**
 * Kuis reguler (non-BNSP): soal dimuat dan dinilai di server.
 * Kolom correct_answer tidak pernah dikirim ke browser, dan siswa tidak
 * menulis quiz_attempts sendiri. Kuis BNSP tetap memakai bnsp-actions.ts.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_ANSWER_LENGTH = 50

type Fail = { success: false; error: string }
type QuizOption = { id: string; text: string }
type GuardedQuiz = {
  userId: string
  quiz: { id: string; title: string; passing_grade: number; max_retries: number | null; deadline: string | null }
}

const fail = (error: string): Fail => ({ success: false, error })

async function guardRegularQuiz(quizId: string): Promise<GuardedQuiz | Fail> {
  if (typeof quizId !== 'string' || !UUID.test(quizId)) return fail('Kuis tidak valid.')

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Anda harus login terlebih dahulu.')

  const admin = createAdminClient()
  // select('*'): kolom is_bnsp belum ada di semua database (mis. produksi).
  const { data: quiz, error } = await admin
    .from('quizzes')
    .select('*, sessions(batch_id)')
    .eq('id', quizId)
    .maybeSingle()
  if (error || !quiz) return fail('Kuis tidak ditemukan.')
  if (quiz.is_bnsp === true) return fail('Kuis ini adalah ujian BNSP.')

  const session = Array.isArray(quiz.sessions) ? quiz.sessions[0] : quiz.sessions
  const batchId = session?.batch_id
  if (typeof batchId !== 'string' || !batchId) return fail('Batch kuis tidak valid.')

  try {
    await requireCapability(user.id, batchId, 'class_assignments')
  } catch {
    return fail('Hak kuis pada batch ini tidak tersedia.')
  }

  const maxRetries = Number(quiz.max_retries ?? (await getAppSettings()).maxQuizRetries)
  return {
    userId: user.id,
    quiz: {
      id: quiz.id,
      title: String(quiz.title ?? ''),
      passing_grade: Number(quiz.passing_grade ?? 70),
      max_retries: Number.isFinite(maxRetries) && maxRetries > 0 ? maxRetries : null,
      deadline: quiz.deadline ?? null,
    },
  }
}

function toOptions(value: unknown): QuizOption[] {
  if (!Array.isArray(value)) return []
  // Hanya id dan teks opsi yang dikirim, jaga-jaga bila JSON opsi memuat penanda jawaban.
  return value
    .filter((o): o is Record<string, unknown> => !!o && typeof o === 'object')
    .map((o) => ({ id: String(o.id ?? ''), text: String(o.text ?? '') }))
}

/** Memuat soal kuis reguler TANPA correct_answer. */
export async function getRegularQuizQuestions(quizId: string) {
  const guard = await guardRegularQuiz(quizId)
  if ('success' in guard) return guard

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('quiz_questions')
    .select('id, question_text, options, order_number')
    .eq('quiz_id', guard.quiz.id)
    .order('order_number', { ascending: true })
  if (error) return fail('Gagal memuat soal kuis.')

  return {
    success: true as const,
    maxRetries: guard.quiz.max_retries,
    questions: (data || []).map((q) => ({
      id: String(q.id),
      text: String(q.question_text ?? ''),
      options: toOptions(q.options),
    })),
  }
}

/**
 * Menilai dan menyimpan satu percobaan kuis reguler di server.
 * answers: { [questionId]: optionId }. Setiap submit dihitung sebagai satu percobaan,
 * sehingga server tidak bisa dipakai menebak kunci jawaban tanpa batas.
 */
export async function submitQuizAttempt(quizId: string, answers: Record<string, string | null | undefined>) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return fail('Jawaban tidak valid.')
  const entries = Object.entries(answers)
  if (entries.length > 500 || entries.some(([k, v]) => k.length > 64 || (v != null && (typeof v !== 'string' || v.length > MAX_ANSWER_LENGTH)))) {
    return fail('Jawaban tidak valid.')
  }

  const guard = await guardRegularQuiz(quizId)
  if ('success' in guard) return guard
  const { quiz, userId } = guard

  if (quiz.deadline && new Date() > new Date(quiz.deadline)) {
    return fail('Batas waktu pengerjaan kuis telah terlewati.')
  }

  const admin = createAdminClient()
  const { data: previous, error: attemptErr } = await admin
    .from('quiz_attempts')
    .select('score')
    .eq('quiz_id', quiz.id)
    .eq('user_id', userId)
  if (attemptErr) return fail('Gagal memeriksa riwayat percobaan.')

  const attemptCount = previous?.length ?? 0
  if (quiz.max_retries && attemptCount >= quiz.max_retries) {
    return fail(`Batas maksimal percobaan (${quiz.max_retries}x) telah tercapai.`)
  }
  if ((previous || []).some((a) => Number(a.score) >= 100)) {
    return fail('Anda sudah mendapat nilai sempurna pada kuis ini.')
  }

  const { data: keys, error: keyErr } = await admin
    .from('quiz_questions')
    .select('id, correct_answer')
    .eq('quiz_id', quiz.id)
  if (keyErr || !keys || keys.length === 0) return fail('Data soal kuis tidak valid.')

  const correct = keys.filter((q) => {
    const answer = answers[String(q.id)]
    return typeof answer === 'string' && answer === String(q.correct_answer)
  }).length
  const score = Math.round((correct / keys.length) * 100)
  const isPassed = score >= quiz.passing_grade
  const attemptNumber = attemptCount + 1

  const { error: insertErr } = await admin.from('quiz_attempts').insert({
    quiz_id: quiz.id,
    user_id: userId,
    score,
    is_passed: isPassed,
    attempt_number: attemptNumber,
  })
  if (insertErr) {
    // 23505: submit lain dengan nomor percobaan sama sudah tersimpan (indeks unik).
    if (insertErr.code === '23505') return fail('Percobaan ini sudah tercatat. Muat ulang halaman.')
    return fail('Gagal menyimpan nilai kuis.')
  }

  try {
    await logAction('siswa', 'Pengerjaan Kuis', `Menyelesaikan kuis "${quiz.title}" dengan nilai ${score}`, { user_id: userId, target_id: quiz.id })
  } catch {
    // Log gagal tidak membatalkan nilai yang sudah tersimpan.
  }

  return {
    success: true as const,
    score,
    isPassed,
    attemptNumber,
    maxRetries: quiz.max_retries,
  }
}
