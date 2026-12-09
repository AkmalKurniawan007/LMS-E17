'use server'

import { isEnrollmentTier, type EnrollmentTier } from '@/lib/access-tier'
import type { SupabaseClient } from '@supabase/supabase-js'
import { parseBootcampRows, type BootcampRow } from '@/lib/bootcamp-import'
import { bootcampInviteKey, markedBootcampStudents, readPendingBootcampInvite, sendBootcampPasswordInvite } from '@/lib/bootcamp-invite.server'
import { normalizeEnrollmentStatus, type EnrollmentStatusValue } from '@/lib/enrollment-status'
import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { createAdminClient } from '@/utils/supabase/admin'

const profileFields = ['full_name', 'phone', 'domicile', 'institution', 'current_status'] as const

type RowResult = {
  row: number
  email: string
  outcome: 'enrolled' | 'already_enrolled' | 'staff_skipped' | 'error'
  message: string
  profileConflicts?: (typeof profileFields)[number][]
  existingTier?: EnrollmentTier | null
  existingStatus?: EnrollmentStatusValue | null
  resendUserId?: string
  inviteNeedsReview?: boolean
}

type ImportResult =
  | { ok: false; message: string; validationErrors?: ReturnType<typeof parseBootcampRows>['errors'] }
  | { ok: true; results: RowResult[]; validationErrors: ReturnType<typeof parseBootcampRows>['errors']; auditWarning?: string }

const adminOnly = 'Tindakan ini hanya tersedia untuk Admin.'

async function importRow(db: ReturnType<typeof createAdminClient>, session: SupabaseClient, actorId: string, batchId: string, row: BootcampRow): Promise<RowResult> {
  const identity = { row: row.row, email: row.email }
  const fail = (message: string): RowResult => ({ ...identity, outcome: 'error', message })
  let failure = 'Akun peserta tidak dapat diperiksa.'
  try {
    const lookup = () => db.from('users').select('id').eq('email', row.email).maybeSingle()
    const existing = await lookup()
    if (existing.error !== null) return fail(failure)
    let userId = existing.data?.id
    if (existing.data === null) {
      failure = 'Pembuatan akun belum dapat dikonfirmasi.'
      const created = await db.auth.admin.createUser({
        email: row.email, email_confirm: true, user_metadata: { full_name: row.full_name },
        app_metadata: { [bootcampInviteKey]: 'pending' },
      })
      if (created.error === null) {
        userId = created.data.user?.id
      } else if (created.error.code === 'email_exists' || created.error.code === 'user_already_exists' ||
        /already (?:been )?registered/i.test(created.error.message)) {
        const concurrent = await lookup()
        if (concurrent.error !== null) return fail(failure)
        userId = concurrent.data?.id
      }
    }
    if (!isStrictUuid(userId)) return fail(failure)

    failure = 'Pendaftaran kelas belum dapat dikonfirmasi. Periksa daftar peserta sebelum mencoba lagi.'
    const { data, error } = await db.rpc('bootcamp_import_participant_v1', {
      p_actor_id: actorId, p_batch_id: batchId, p_user_id: userId, p_full_name: row.full_name,
      p_phone: row.whatsapp, p_domicile: row.domisili, p_institution: row.instansi, p_current_status: row.status,
    })
    if (error !== null) return fail(failure)
    if (data?.outcome === 'staff_skipped') {
      return { ...identity, outcome: 'staff_skipped', message: 'Akun Admin atau Mentor dilewati.' }
    }
    if (!isStrictUuid(data?.enrollment_id)) return fail(failure)
    let result: RowResult
    if (data.outcome === 'already_enrolled') {
      result = { ...identity, outcome: 'already_enrolled', message: 'Sudah terdaftar di batch ini; data kelas tidak berubah.',
        existingTier: isEnrollmentTier(data.existing_tier) ? data.existing_tier : null,
        existingStatus: normalizeEnrollmentStatus(data.existing_status) }
    } else if (data.outcome === 'enrolled') {
      const conflicts: unknown[] = Array.isArray(data.profile_conflicts) ? data.profile_conflicts : []
      result = { ...identity, outcome: 'enrolled', message: 'Berhasil didaftarkan.',
        profileConflicts: profileFields.filter((field) => conflicts.some((item) =>
          item !== null && typeof item === 'object' && 'field' in item && item.field === field)) }
    } else return fail(failure)

    const invite = await sendBootcampPasswordInvite(session, userId)
    if (invite === 'ineligible') return result
    if (invite === 'sent') return { ...result, message: `${result.message} Email buat kata sandi terkirim.` }
    if (invite === 'failed') return { ...result, message: `${result.message} Email belum terkirim.`, resendUserId: userId }
    return { ...result, inviteNeedsReview: true, message: `${result.message} ${invite === 'sent_unconfirmed'
      ? 'Email terkirim, tetapi statusnya belum tercatat. Jangan kirim ulang otomatis.'
      : 'Status undangan belum dapat diperiksa. Periksa daftar undangan setelah proses selesai.'}` }
  } catch {
    return fail(failure)
  }
}

export async function importBootcampParticipants(records: unknown[], batchId: string, sourceRows?: number[]): Promise<ImportResult> {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { ok: false, message: adminOnly }
  if (!Array.isArray(records) || records.length > 10) {
    return { ok: false, message: 'Maksimal 10 baris per potongan impor.' }
  }
  const sourceRow = (index: number) => {
    const row = Array.isArray(sourceRows) && sourceRows.length === records.length ? sourceRows[index - 2] : undefined
    return typeof row === 'number' && Number.isInteger(row) && row >= 2 && row <= 1_048_576 ? row : index
  }
  const { rows, errors } = parseBootcampRows(records)
  const validationErrors = errors.map((entry) => ({ ...entry, row: entry.row ? sourceRow(entry.row) : 0 }))
  if (!rows.length) return { ok: false, message: 'Tidak ada baris valid untuk diimpor.', validationErrors }
  if (!isStrictUuid(batchId)) return { ok: false, message: 'Pilih batch tujuan yang valid.' }

  let failure = 'Batch tujuan tidak ditemukan atau tidak dapat dibaca.'
  try {
    const batch = await auth.sessionClient.from('batches').select('id').eq('id', batchId).maybeSingle()
    if (batch.error !== null || batch.data?.id !== batchId) return { ok: false, message: failure }
    failure = 'Catatan audit impor tidak dapat dibuat. Impor belum diproses.'
    const db = createAdminClient()
    const job = await db.from('bulk_import_jobs').insert({
      batch_id: batchId, created_by: auth.userId, status: 'processing', log_details: [],
    }).select('id').single()
    if (job.error !== null || !isStrictUuid(job.data?.id)) return { ok: false, message: failure }
    const jobId = job.data.id

    const results: RowResult[] = []
    let auditWarning: string | undefined
    try {
      for (const row of rows) results.push(await importRow(db, auth.sessionClient, auth.userId, batchId, { ...row, row: sourceRow(row.row) }))
    } finally {
      const issues = results.length !== rows.length || validationErrors.length > 0 ||
        results.some((row) => row.outcome === 'error' || row.resendUserId || row.inviteNeedsReview)
      const status = results.every((row) => row.outcome === 'error') ? 'failed' : issues ? 'partial_success' : 'completed'
      const logDetails = [
        ...results.map(({ resendUserId, inviteNeedsReview, ...row }) => ({
          ...row, status: row.outcome === 'enrolled' ? 'success' : row.outcome === 'error' ? 'error' : 'skipped',
          ...(resendUserId ? { invite: 'not_sent' } : inviteNeedsReview ? { invite: 'needs_review' } : {}),
        })),
        ...validationErrors.map((validation) => ({ ...validation, status: 'rejected' })),
      ]
      auditWarning = 'Status akhir audit potongan impor belum dapat dikonfirmasi. Periksa hasil sebelum mengulang impor.'
      try {
        const receipt = await db.from('bulk_import_jobs').update({ status, log_details: logDetails })
          .eq('id', jobId).eq('batch_id', batchId).eq('created_by', auth.userId).eq('status', 'processing')
          .select('id, status').maybeSingle()
        if (receipt.error === null && receipt.data?.id === jobId && receipt.data.status === status) auditWarning = undefined
      } catch {
        // Hasil pendaftaran tetap ditampilkan walaupun pembaruan audit tidak dapat dipastikan.
      }
    }
    return { ok: true, results, validationErrors, auditWarning }
  } catch {
    return { ok: false, message: failure }
  }
}

export async function resendBootcampInvite(userId: string): Promise<{ ok: boolean; message: string }> {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { ok: false, message: adminOnly }
  const ineligible = { ok: false, message: 'Peserta tidak memenuhi syarat untuk kirim ulang email Bootcamp.' }
  if (!isStrictUuid(userId)) return ineligible

  const invite = await sendBootcampPasswordInvite(auth.sessionClient, userId)
  if (invite === 'ineligible') return ineligible
  if (invite === 'sent') return { ok: true, message: 'Email buat kata sandi terkirim.' }
  if (invite === 'sent_unconfirmed') return { ok: true, message: 'Email terkirim, tetapi statusnya belum tercatat. Jangan kirim ulang otomatis.' }
  return { ok: false, message: 'Email belum terkirim atau statusnya belum dapat diperiksa. Silakan coba lagi nanti.' }
}

export async function listPendingBootcampInvites(batchId: string, offset = 0) {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { ok: false as const, message: adminOnly }
  const failed = { ok: false as const, message: 'Daftar undangan Bootcamp belum dapat diperiksa.' }
  if (!isStrictUuid(batchId) || !Number.isSafeInteger(offset) || offset < 0 || offset > Number.MAX_SAFE_INTEGER - 20) return failed

  try {
    const pageSize = 20
    const markers = await markedBootcampStudents(auth.sessionClient).eq('enrollments.batch_id', batchId)
      .order('enrollment_id').range(offset, offset + pageSize - 1)
    if (markers.error !== null || !Array.isArray(markers.data)) return failed
    const entries = markers.data as unknown as {
      user_id: string; enrollments: { user_id: string; users: { full_name: string | null } }
    }[]
    const { auth: { admin } } = createAdminClient()
    const pending = await Promise.all(entries.map(async ({ user_id, enrollments }) => {
      if (!isStrictUuid(user_id) || enrollments?.user_id !== user_id) return null
      const account = await readPendingBootcampInvite(admin, user_id)
      if (!account) return null
      return { name: enrollments.users?.full_name ?? '', email: account.email, resend: resendBootcampInvite.bind(null, user_id) }
    }))
    return { ok: true as const, participants: pending.filter((entry) => entry !== null),
      nextOffset: entries.length === pageSize ? offset + pageSize : null }
  } catch {
    return failed
  }
}
