'use server'

import { randomBytes } from 'node:crypto'
import { headers } from 'next/headers'
import { validateSubmission } from '@/lib/registration-form'
import {
  DOCUMENT_BUCKET, MAX_FILE_BYTES, MAX_PHOTO_BYTES, getPublicRegistrationForm, isRegistrationFileSize,
  isRegistrationId, isRegistrationMime, isRegistrationSlug, registrationDraftArgs, registrationGrantDraft,
  registrationRecord, verifyRegistrationObject, type RegistrationMime,
} from '@/lib/registration-public.server'
import { createAdminClient } from '@/utils/supabase/admin'

const invalid = { ok: false, error: 'Format permintaan tidak valid.' } as const
const unavailable = { ok: false, error: 'Permintaan tidak dapat diproses. Coba lagi.' } as const
const inactive = { ok: false, error: 'Form atau draf tidak lagi aktif. Muat ulang halaman dan coba lagi.' } as const
const rateLimited = { ok: false, error: 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.' } as const
const invalidFile = 'Lampiran tidak valid atau belum selesai diunggah.'

function failure(message: unknown) {
  if (message === 'rate_limited') return rateLimited
  if (message === 'inactive_draft' || message === 'inactive_form' || message === 'stale_definition') return inactive
  if (message === 'draft_limit') return { ok: false, error: 'Batas unggahan draf tercapai. Mulai ulang pendaftaran.' } as const
  if (message === 'invalid_upload' || message === 'invalid_file') return { ok: false, error: invalidFile } as const
  return unavailable
}

function validVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 2147483647
}

function validToken(value: unknown): value is string {
  return typeof value === 'string' && value.length === 64 && /^[0-9a-f]+$/.test(value)
}

function validAnswers(value: unknown): value is Record<string, unknown> {
  if (!registrationRecord(value)) return false
  const keys = Reflect.ownKeys(value)
  return keys.length <= 80 && keys.every(key => {
    if (!isRegistrationId(key)) return false
    const answer = value[key]
    return answer === null || (typeof answer === 'string' && answer.length <= 5000) ||
      (Array.isArray(answer) && answer.length <= 20 && Array.from(answer).every(
        item => typeof item === 'string' && item.length <= 1000))
  })
}

export async function startSubmissionAction(slug: unknown, version: unknown) {
  if (!isRegistrationSlug(slug) || !validVersion(version)) return invalid
  try {
    const draftToken = randomBytes(32).toString('hex')
    const args = registrationDraftArgs(slug, draftToken, await headers())
    const { data, error } = await createAdminClient().rpc('start_registration_draft_v1', {
      ...args, p_expected_version: version,
    })
    if (error || data?.status !== 'created') return failure(error?.message ?? data?.status)
    return { ok: true, draftToken } as const
  } catch {
    return unavailable
  }
}

export async function prepareUploadAction(slug: unknown, draftToken: unknown, questionId: unknown, mime: unknown, size: unknown) {
  if (!isRegistrationSlug(slug) || !validToken(draftToken) || !isRegistrationId(questionId) ||
    !isRegistrationMime(mime) || !isRegistrationFileSize(size)) return invalid
  try {
    const service = createAdminClient()
    const args = registrationDraftArgs(slug, draftToken, await headers())
    const form = await getPublicRegistrationForm(slug, service)
    if (!form?.isOpen) return inactive
    const question = form.definition.questions.find(q => q.id === questionId.toLowerCase() && q.type === 'file')
    if (!question || (question.system_key === 'pas_foto' && (mime === 'application/pdf' || size > MAX_PHOTO_BYTES))) {
      return failure('invalid_file')
    }
    const { data, error } = await service.rpc('prepare_registration_upload_v1', {
      ...args, p_question_id: question.id, p_mime_type: mime, p_size_bytes: size,
    })
    if (error || data?.status !== 'created') return failure(error?.message ?? data?.status)
    const { id, storage_path: path, expires_at: expiry } = data
    if (!isRegistrationId(id) || typeof path !== 'string' || !registrationGrantDraft(path, id, form.definition.id) ||
      data.question_id !== question.id || typeof expiry !== 'string' || !(Date.parse(expiry) > Date.now())) return unavailable

    const signed = await service.storage.from(DOCUMENT_BUCKET).createSignedUploadUrl(path, { upsert: false })
    if (signed.error || signed.data?.path !== path || !signed.data.token || Date.parse(expiry) <= Date.now()) return unavailable
    return { ok: true, uploadId: id, path, token: signed.data.token } as const
  } catch {
    return unavailable
  }
}

export async function submitRegistrationAction(slug: unknown, version: unknown, draftToken: unknown, answers: unknown, uploadIds: unknown) {
  if (!isRegistrationSlug(slug) || !validVersion(version) || !validToken(draftToken) || !validAnswers(answers) ||
    !Array.isArray(uploadIds) || uploadIds.length > 8) return invalid
  const ids = Array.from(uploadIds)
  if (!ids.every(isRegistrationId)) return invalid
  const uploadIdsNormalized = ids.map(id => id.toLowerCase())
  if (new Set(uploadIdsNormalized).size !== ids.length) return invalid

  try {
    const service = createAdminClient()
    const args = registrationDraftArgs(slug, draftToken, await headers())
    const form = await getPublicRegistrationForm(slug, service)
    if (!form?.isOpen || form.definition.definition_version !== version) return inactive
    const definition = form.definition
    // Preflight text before spending lookup quota; required files are enforced with the resolved grants below.
    const preflight = validateSubmission(ids.length ? { ...definition, questions: definition.questions.map(q =>
      q.type === 'file' ? { ...q, required: false } : q) } : definition, answers, {})
    if (!preflight.ok) return { ok: false, error: 'Periksa jawaban Anda.', fieldErrors: preflight.fieldErrors } as const

    const { data, error } = await service.rpc('get_registration_uploads_v1', { ...args, p_upload_ids: uploadIdsNormalized })
    if (error) return failure(error.message)
    if (!Array.isArray(data) || data.length !== ids.length) return failure('invalid_upload')
    const pendingIds = new Set(uploadIdsNormalized)
    const paths: Record<string, string> = {}
    const files: Record<string, { mime_type: RegistrationMime; size_bytes: number }> = {}
    let draftId: string | null = null
    for (const row of data) {
      if (!registrationRecord(row)) return failure('invalid_upload')
      const { id, question_id, storage_path, mime_type, size_bytes } = row
      if (!isRegistrationId(id) || !pendingIds.delete(id) || !isRegistrationId(question_id) || Object.hasOwn(files, question_id) ||
        typeof storage_path !== 'string' || !isRegistrationMime(mime_type) || !isRegistrationFileSize(size_bytes)) {
        return failure('invalid_upload')
      }
      const draft = registrationGrantDraft(storage_path, id, definition.id)
      if (!draft || (draftId && draft !== draftId)) return failure('invalid_upload')
      draftId = draft
      files[question_id] = { mime_type, size_bytes }
      paths[question_id] = storage_path
    }

    const checked = ids.length ? validateSubmission(definition, answers, files) : preflight
    if (!checked.ok) return { ok: false, error: 'Periksa jawaban Anda.', fieldErrors: checked.fieldErrors } as const
    for (const [questionId, { mime_type, size_bytes }] of Object.entries(checked.normalized.files)) {
      const verified = await verifyRegistrationObject(service.storage.from(DOCUMENT_BUCKET), paths[questionId],
        mime_type, MAX_FILE_BYTES, size_bytes)
      if (!verified) return { ok: false, error: 'Periksa lampiran Anda.', fieldErrors: { [questionId]: invalidFile } } as const
    }

    const result = await service.rpc('submit_registration_v1', {
      ...args, p_expected_version: version, p_answers: checked.normalized.answers, p_upload_ids: uploadIdsNormalized,
    })
    const status = result.data?.status
    if (!result.error && (status === 'submitted' || status === 'duplicate' || status === 'email_rate_limited')) {
      return { ok: true } as const
    }
    return failure(result.error?.message ?? status)
  } catch {
    return unavailable
  }
}
