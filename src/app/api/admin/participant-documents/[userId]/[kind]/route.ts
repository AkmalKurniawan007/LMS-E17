import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { createAdminClient } from '@/utils/supabase/admin'

export const dynamic = 'force-dynamic'

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' } as const
const RULES = {
  pas_foto: { base: 'pas-foto', max: 2 * 1024 * 1024, mimes: ['image/jpeg', 'image/png'] },
  ijazah: { base: 'ijazah', max: 5 * 1024 * 1024, mimes: ['application/pdf', 'image/jpeg', 'image/png'] },
} as const
const BASE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' }
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status, headers: BASE_HEADERS })
const notFound = () => fail(404, 'Dokumen tidak ditemukan.')
const unavailable = () => fail(503, 'Dokumen tidak dapat diunduh.')

export async function GET(_request: Request, context: { params: Promise<{ userId: string; kind: string }> }) {
  try {
    const auth = await verifyAdminSensitiveRead()
    if (!auth.ok || auth.role !== 'admin') return fail(!auth.ok ? auth.status : 403, 'Hanya Admin yang dapat melihat dokumen.')
    const params = await context.params
    if (!isStrictUuid(params.userId) || !Object.hasOwn(RULES, params.kind)) return notFound()
    const userId = params.userId.toLowerCase()
    const kind = params.kind as keyof typeof RULES
    const rule = RULES[kind]

    const { data: row, error } = await auth.sessionClient.from('participant_documents')
      .select('user_id,kind,storage_path,mime_type,size_bytes').eq('user_id', userId).eq('kind', kind).maybeSingle()
    if (error) return unavailable()
    if (!row || row.user_id !== userId || row.kind !== kind) return notFound()
    const mime = row.mime_type as keyof typeof EXTENSIONS
    if (!Object.hasOwn(EXTENSIONS, mime) || !(rule.mimes as readonly string[]).includes(mime) ||
      !Number.isInteger(row.size_bytes) || row.size_bytes < 0 || row.size_bytes > rule.max) return notFound()
    const ext = EXTENSIONS[mime]
    const path = row.storage_path as string
    const match = /^([^/]+)\/([a-z_]+)-([^/.]+)\.([a-z]+)$/.exec(path)
    if (!match || match[1] !== userId || match[2] !== kind || !isStrictUuid(match[3]) || match[4] !== ext) return notFound()

    const { data: blob, error: downloadError } = await createAdminClient().storage.from('participant-documents').download(path)
    if (downloadError || !blob || blob.size > row.size_bytes) return unavailable()
    const isPdf = mime === 'application/pdf'
    return new Response(await blob.arrayBuffer(), { headers: {
      ...BASE_HEADERS,
      'Content-Type': mime,
      'Content-Disposition': `${isPdf ? 'attachment' : 'inline'}; filename="${rule.base}.${ext}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': isPdf ? "default-src 'none'; sandbox" : "default-src 'none'; img-src 'self'; sandbox",
      'Referrer-Policy': 'no-referrer',
    } })
  } catch {
    return unavailable()
  }
}
