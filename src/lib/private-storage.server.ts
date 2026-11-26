import 'server-only'
import { createAdminClient } from '@/utils/supabase/admin'

export type PrivateBucket = 'task-submissions' | 'certificates' | 'materials'

export const SIGNED_URL_TTL_SECONDS = 60 * 60

const STORAGE_OBJECT_PATH = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/
const SAFE_OBJECT_PATH = /^[A-Za-z0-9][A-Za-z0-9 ._()\/-]{0,511}$/

function isSafeObjectPath(path: string): boolean {
  return SAFE_OBJECT_PATH.test(path) && !path.includes('..') && !path.includes('//')
}

/** Isi task_submissions.file_url bisa berupa URL, path, atau JSON {"url","text"}. */
export function parseSubmissionValue(raw: string | null | undefined): { file: string | null; text: string | null } {
  if (typeof raw !== 'string' || !raw) return { file: null, text: null }
  if (raw.startsWith('{"url"')) {
    try {
      const parsed = JSON.parse(raw) as { url?: unknown; text?: unknown }
      return {
        file: typeof parsed.url === 'string' ? parsed.url : null,
        text: typeof parsed.text === 'string' ? parsed.text : null,
      }
    } catch {
      return { file: raw, text: null }
    }
  }
  return { file: raw, text: null }
}

/** true bila nilai menunjuk ke objek Supabase Storage (URL public/sign lama). */
export function isStorageObjectUrl(value: string | null | undefined): boolean {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return false
  try {
    return STORAGE_OBJECT_PATH.test(new URL(value.trim()).pathname)
  } catch {
    return false
  }
}

/** Ambil path objek di bucket dari URL storage lama atau path polos. null bila tidak sah. */
export function extractStoragePath(bucket: PrivateBucket, value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null

  if (/^https?:\/\//i.test(trimmed)) {
    let pathname: string
    try {
      pathname = new URL(trimmed).pathname
    } catch {
      return null
    }
    const match = pathname.match(STORAGE_OBJECT_PATH)
    if (!match || match[1] !== bucket) return null
    let objectPath: string
    try {
      objectPath = decodeURIComponent(match[2])
    } catch {
      return null
    }
    return isSafeObjectPath(objectPath) ? objectPath : null
  }

  return isSafeObjectPath(trimmed) ? trimmed : null
}

/**
 * Path berkas tugas hanya diterima bila milik pengirimnya:
 * format baru "<user_id>/..." atau format lama "<user_id>_<task_id>_<waktu>.<ext>".
 * Ini mencegah siswa menyimpan path berkas siswa lain lalu membukanya lewat server.
 */
export function extractTaskSubmissionPath(value: string | null | undefined, ownerId: string | null | undefined): string | null {
  if (typeof ownerId !== 'string' || !ownerId) return null
  const objectPath = extractStoragePath('task-submissions', value)
  if (!objectPath) return null
  const owner = ownerId.toLowerCase()
  const lower = objectPath.toLowerCase()
  return lower.startsWith(`${owner}/`) || lower.startsWith(`${owner}_`) ? objectPath : null
}

export async function createSignedFileUrl(
  bucket: PrivateBucket,
  objectPath: string,
  expiresIn = SIGNED_URL_TTL_SECONDS
): Promise<string | null> {
  const { data, error } = await createAdminClient().storage.from(bucket).createSignedUrl(objectPath, expiresIn)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

export async function createSignedFileUrls(
  bucket: PrivateBucket,
  objectPaths: string[],
  expiresIn = SIGNED_URL_TTL_SECONDS
): Promise<Map<string, string>> {
  const unique = [...new Set(objectPaths.filter(Boolean))]
  const result = new Map<string, string>()
  if (unique.length === 0) return result
  const { data, error } = await createAdminClient().storage.from(bucket).createSignedUrls(unique, expiresIn)
  if (error || !Array.isArray(data)) return result
  for (const item of data) {
    if (!item.error && item.path && item.signedUrl) result.set(item.path, item.signedUrl)
  }
  return result
}

/**
 * Ubah berkas kiriman tugas menjadi tautan yang bisa dibuka staf yang SUDAH diverifikasi:
 * berkas storage -> signed URL; tautan luar (Drive, GitHub) -> apa adanya;
 * URL storage yang bukan milik pengirim -> disembunyikan.
 */
export async function signTaskSubmissionFiles(
  entries: Array<{ file: string | null | undefined; ownerId: string | null | undefined }>
): Promise<string[]> {
  const paths = entries.map(e => extractTaskSubmissionPath(e.file, e.ownerId))
  const signed = await createSignedFileUrls('task-submissions', paths.filter((p): p is string => Boolean(p)))
  return entries.map((entry, i) => {
    const objectPath = paths[i]
    if (objectPath) return signed.get(objectPath) || ''
    const file = typeof entry.file === 'string' ? entry.file : ''
    if (isStorageObjectUrl(file)) return ''
    return file
  })
}
