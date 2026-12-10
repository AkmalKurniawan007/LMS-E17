import 'server-only'

import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/utils/supabase/admin'
import { createClient } from '@/utils/supabase/server'

export type DocumentKind = 'pas_foto' | 'ijazah'

type SessionClient = Awaited<ReturnType<typeof createClient>>
type Bucket = ReturnType<ReturnType<typeof createAdminClient>['storage']['from']>
const BUCKET = 'participant-documents'
const formats = {
  jpg: { mime: 'image/jpeg', signature: Buffer.from('ffd8ff', 'hex') },
  png: { mime: 'image/png', signature: Buffer.from('89504e470d0a1a0a', 'hex') },
  pdf: { mime: 'application/pdf', signature: Buffer.from('%PDF-') },
} as const
const filePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|pdf)$/
const failure = (error: string) => ({ ok: false as const, error })
const LOGIN_REQUIRED = 'Silakan masuk kembali untuk mengunggah dokumen.'
const RETRY = 'Dokumen belum bisa diproses. Silakan coba lagi.'

function log(category: string) {
  console.warn(`[bootcamp-documents] ${category}`)
}

function isKind(value: unknown): value is DocumentKind {
  return value === 'pas_foto' || value === 'ijazah'
}

function limit(kind: DocumentKind) {
  return (kind === 'pas_foto' ? 2 : 5) * 1024 ** 2
}

export async function getDocumentSession() {
  try {
    const client = await createClient()
    const { data, error } = await client.auth.getUser()
    return !error && data.user?.id ? { client, userId: data.user.id } : null
  } catch {
    log('auth_failed')
    return null
  }
}

export async function readMissingDocuments(client: SessionClient): Promise<DocumentKind[] | null> {
  try {
    const { data, error } = await client.rpc('my_bootcamp_missing_documents_v1')
    if (!error && Array.isArray(data) && data.every(isKind)) return data
  } catch {
    // SDK or transport failure has the same user-facing outcome as an RPC error.
  }
  log('missing_read_failed')
  return null
}

// Same scope as the document marker: active bulk_import Bootcamp enrollment. null = read failed.
export async function readBirthDateMissing(client: SessionClient, userId: string): Promise<boolean | null> {
  try {
    const { data: markers, error } = await client.from('bootcamp_document_requirements')
      .select('enrollment_id, enrollments!inner(id)').eq('user_id', userId)
      .eq('enrollments.status', 'aktif').eq('enrollments.tier', 'bootcamp')
      .eq('enrollments.enrollment_source', 'bulk_import').limit(1)
    if (!error && Array.isArray(markers)) {
      if (!markers.length) return false
      const { data: profile, error: profileError } = await client.from('users').select('birth_date').eq('id', userId).single()
      if (!profileError && profile) return profile.birth_date == null
    }
  } catch {
    // Same user-facing outcome as a read error.
  }
  log('birth_date_read_failed')
  return null
}

export async function saveOwnBirthDate(value: unknown) {
  const session = await getDocumentSession()
  if (!session) return failure('Silakan masuk kembali untuk menyimpan tanggal lahir.')
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
  const parsed = typeof value === 'string' ? new Date(`${value}T00:00:00Z`) : null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed?.getTime()) ||
      parsed?.toISOString().slice(0, 10) !== value || value < '1900-01-01' || value > today) {
    return failure('Isi tanggal lahir yang valid.')
  }
  try {
    const { data, error } = await session.client.from('users').update({ birth_date: value }).eq('id', session.userId).select('id')
    if (!error && data?.length === 1) return { ok: true as const }
  } catch {
    // Raw backend errors are never shown.
  }
  log('birth_date_save_failed')
  return failure('Tanggal lahir belum bisa disimpan. Silakan coba lagi.')
}

export async function prepareUpload(kind: unknown, mime: unknown, size: unknown) {
  const session = await getDocumentSession()
  if (!session) return failure(LOGIN_REQUIRED)

  const ext = (Object.keys(formats) as (keyof typeof formats)[]).find(key => formats[key].mime === mime)
  if (!isKind(kind) || !ext || (kind === 'pas_foto' && ext === 'pdf') ||
      typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > limit(kind)) {
    return failure('Pilih dokumen dengan format dan ukuran yang sesuai.')
  }
  const missing = await readMissingDocuments(session.client)
  if (!missing) return failure(RETRY)
  if (!missing.includes(kind)) return failure('Dokumen ini tidak perlu diunggah.')

  const path = `${session.userId}/${kind}-${randomUUID()}.${ext}`
  try {
    const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false })
    if (!error && data?.token) return { ok: true as const, path, token: data.token }
  } catch {
    // Raw Storage errors can include private upload details.
  }
  log('sign_failed')
  return failure(RETRY)
}

function ownedFormat(path: unknown, userId: string, kind: DocumentKind) {
  const prefix = `${userId}/${kind}-`
  if (typeof path !== 'string' || !path.startsWith(prefix)) return null
  const name = path.slice(prefix.length)
  const match = filePattern.exec(name)
  if (!match || match[0] !== name || (kind === 'pas_foto' && match[1] === 'pdf')) return null
  return formats[match[1] as keyof typeof formats]
}

async function verifyBytes(bucket: Bucket, path: string, signature: Buffer, max: number) {
  const { data: stream, error } = await bucket.download(path, {}, { cache: 'no-store',
    signal: AbortSignal.timeout(15_000) }).asStream()
  if (error?.status === 404 || error?.statusCode === '404') return 'missing' as const
  if (error || !stream) throw new Error('download_failed')

  const reader = stream.getReader()
  const prefix = Buffer.alloc(signature.length)
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!(value instanceof Uint8Array)) throw new Error('download_failed')
      if (value.byteLength > max - size) return false
      if (size < prefix.length) prefix.set(value.subarray(0, prefix.length - size), size)
      size += value.byteLength
    }
    return size >= signature.length && prefix.equals(signature)
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function removeBestEffort(bucket: Bucket, path: string) {
  try {
    const { error } = await bucket.remove([path])
    if (!error) return
  } catch {
    // A cleanup failure must not undo a successful record.
  }
  log('cleanup_failed')
}

export async function confirmUpload(kind: unknown, path: unknown) {
  const failed = (reason: 'invalid' | 'retry', error: string) => ({ ...failure(error), reason })
  const session = await getDocumentSession()
  if (!session) return failed('retry', LOGIN_REQUIRED)
  if (!isKind(kind) || typeof path !== 'string') return failed('invalid', 'Dokumen tidak valid.')
  const format = ownedFormat(path, session.userId, kind)
  if (!format) return failed('invalid', 'Dokumen tidak valid.')

  try {
    const service = createAdminClient()
    const bucket = service.storage.from(BUCKET)
    const verified = await verifyBytes(bucket, path, format.signature, limit(kind))
    if (verified === 'missing') {
      const missing = await readMissingDocuments(session.client)
      if (!missing) return failed('retry', RETRY)
      return missing.includes(kind)
        ? failed('invalid', 'File unggahan tidak ditemukan. Pilih file lalu unggah kembali.')
        : { ok: true as const, missing }
    }
    if (!verified) {
      await removeBestEffort(bucket, path)
      return failed('invalid', 'Isi atau ukuran file tidak sesuai. Pilih file lain lalu unggah kembali.')
    }
    const { data, error } = await service.rpc('participant_document_record_v1', {
      p_user_id: session.userId, p_kind: kind, p_path: path,
    })
    if (error || data?.kind !== kind) {
      log('record_failed')
      if (error?.code === '22023' && error.message === 'documents_invalid_metadata') {
        return failed('invalid', 'Format atau ukuran dokumen tidak sesuai. Pilih file lain lalu unggah kembali.')
      }
      return failed('retry', RETRY)
    }
    return { ok: true as const, missing: await readMissingDocuments(session.client) }
  } catch {
    // Don't delete on an ambiguous transport failure: the object may already have been recorded.
    log('confirm_failed')
    return failed('retry', RETRY)
  }
}
