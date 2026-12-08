import { randomUUID } from 'node:crypto'
import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { createAdminClient } from '@/utils/supabase/admin'

const MAX_BYTES = 2 * 1024 * 1024
const SIGNATURES = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
}
const headers = { 'Cache-Control': 'private, no-store' }
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status, headers })
const invalidImage = () => fail(415, 'Pilih gambar JPG atau PNG yang valid.')
const tooLarge = () => fail(413, 'Ukuran gambar maksimal 2 MB.')
const uploadError = () => fail(500, 'Unggah gambar gagal. Silakan coba lagi.')

export async function POST(request: Request, context: { params: Promise<{ formId: string }> }) {
  const url = new URL(request.url)
  // Next can construct an internal URL; compare Origin with the browser's Host, not a forwarded host override.
  const host = request.headers.get('host') ?? url.host
  if (request.headers.get('origin') !== `${url.protocol}//${host.toLowerCase()}`) return fail(403, 'Permintaan unggah tidak diizinkan.')
  try {
    const auth = await verifyAdminSensitiveRead()
    if (!auth.ok || auth.role !== 'admin') return fail(!auth.ok ? auth.status : 403, 'Hanya Admin yang dapat mengunggah gambar header.')
    const { formId } = await context.params
    if (!isStrictUuid(formId)) return fail(404, 'Form tidak ditemukan.')
    const id = formId.toLowerCase()
    const mime = request.headers.get('content-type')
    if ((mime !== 'image/jpeg' && mime !== 'image/png') || !request.body) return invalidImage()
    if (Number(request.headers.get('content-length')) > MAX_BYTES) return tooLarge()

    const { data, error } = await auth.sessionClient.from('registration_forms').select('id').eq('id', id).maybeSingle()
    if (error) return uploadError()
    if (data?.id !== id) return fail(404, 'Form tidak ditemukan.')

    const reader = request.body.getReader()
    const bytes = new Uint8Array(MAX_BYTES)
    let length = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        if (length + value.byteLength > MAX_BYTES) {
          void reader.cancel().catch(() => {})
          return tooLarge()
        }
        bytes.set(value, length)
        length += value.byteLength
      }
    } finally {
      reader.releaseLock()
    }
    const signature = SIGNATURES[mime]
    if (length < signature.length || !signature.every((byte, index) => bytes[index] === byte)) return invalidImage()

    const path = `${id}/${randomUUID()}.${mime === 'image/jpeg' ? 'jpg' : 'png'}`
    const bucket = createAdminClient().storage.from('registration-headers')
    const uploaded = await bucket.upload(path, bytes.subarray(0, length), { contentType: mime, upsert: false, cacheControl: '0' })
    if (uploaded.error) return uploadError()
    const signed = await bucket.createSignedUrl(path, 60)
    if (signed.error || !signed.data?.signedUrl) return uploadError()
    // Save independently checks this object's form, bucket, size and MIME in its transaction.
    return Response.json({ ok: true, path, previewUrl: signed.data.signedUrl }, { headers })
  } catch {
    return uploadError()
  }
}
