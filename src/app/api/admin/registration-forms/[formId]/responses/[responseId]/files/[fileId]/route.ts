import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { createAdminClient } from '@/utils/supabase/admin'

export const dynamic = 'force-dynamic'

const MAX_BYTES = 5 * 1024 * 1024
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' } as const
const BASE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' }
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status, headers: BASE_HEADERS })
const notFound = () => fail(404, 'Lampiran tidak ditemukan.')
const unavailable = () => fail(503, 'Lampiran tidak dapat diunduh.')

type Question = { id: string; type: string; system_key: string | null }

export async function GET(_request: Request,
  context: { params: Promise<{ formId: string; responseId: string; fileId: string }> }) {
  try {
    const auth = await verifyAdminSensitiveRead()
    if (!auth.ok || auth.role !== 'admin') return fail(!auth.ok ? auth.status : 403, 'Hanya Admin yang dapat mengunduh lampiran.')
    const params = await context.params
    if (!isStrictUuid(params.formId) || !isStrictUuid(params.responseId) || !isStrictUuid(params.fileId)) return notFound()
    const [formId, responseId, id] = [params.formId, params.responseId, params.fileId].map((value) => value.toLowerCase())

    const { data: row, error: rowError } = await auth.sessionClient.from('registration_responses')
      .select('id,form_id,definition_snapshot').eq('form_id', formId).eq('id', responseId).maybeSingle()
    if (rowError) return unavailable()
    const snapshot = row?.definition_snapshot as { id?: string; questions?: Question[] } | undefined
    if (row?.id !== responseId || row.form_id !== formId || snapshot?.id !== formId || !Array.isArray(snapshot.questions)) return notFound()

    const { data: file, error } = await auth.sessionClient.from('registration_response_files')
      .select('id,form_id,response_id,question_id,storage_path,mime_type,size_bytes')
      .eq('form_id', formId).eq('response_id', responseId).eq('id', id).maybeSingle()
    if (error) return unavailable()
    const questions = snapshot.questions.filter((question) => question.type === 'file')
    const question = questions.find((item) => item.id === file?.question_id)
    if (!file || file.id !== id || file.form_id !== formId || file.response_id !== responseId || !question) return notFound()
    const path = file.storage_path as string
    const parts = path.split('/')
    if (parts.length !== 3 || parts[0] !== formId || !isStrictUuid(parts[1]) || parts[2] !== id ||
      !Object.hasOwn(EXTENSIONS, file.mime_type) || !Number.isInteger(file.size_bytes) ||
      file.size_bytes < 0 || file.size_bytes > MAX_BYTES) return notFound()
    const mime = file.mime_type as keyof typeof EXTENSIONS
    const base = question.system_key === 'pas_foto' ? 'pas-foto' : question.system_key === 'ijazah' ? 'ijazah'
      : `lampiran-${questions.indexOf(question) + 1}`

    const { data: blob, error: downloadError } = await createAdminClient().storage.from('registration-files').download(path)
    if (downloadError || !blob || blob.size > file.size_bytes) return unavailable()
    return new Response(await blob.arrayBuffer(), { headers: {
      ...BASE_HEADERS,
      'Content-Type': mime,
      'Content-Disposition': `attachment; filename="${base}.${EXTENSIONS[mime]}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
    } })
  } catch {
    return unavailable()
  }
}
