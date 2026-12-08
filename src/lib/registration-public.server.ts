import 'server-only'

import { createHash, createHmac } from 'node:crypto'
import { isIP } from 'node:net'
import { validateFormDefinition, type RegistrationForm } from '@/lib/registration-form'
import { createAdminClient } from '@/utils/supabase/admin'

export const DOCUMENT_BUCKET = 'registration-files'
export const MAX_PHOTO_BYTES = 2 * 1024 ** 2
export const MAX_FILE_BYTES = 5 * 1024 ** 2
export type RegistrationService = ReturnType<typeof createAdminClient>

export function isRegistrationSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 3 && value.length <= 60 && !/[^a-z0-9-]/.test(value)
}

export function isRegistrationId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
}

export function registrationRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

// IPv6 users control a whole /64, so quota is per /64; IPv4-mapped addresses count as plain IPv4.
export function ipv6Source(address: string) {
  if (address.includes('%')) return 'unknown'
  // URL parsing normalizes embedded IPv4 to hex and keeps `::` compression, which is expanded here.
  const normalized = new URL(`http://[${address}]/`).hostname.slice(1, -1)
  const [head, tail = ''] = normalized.split('::')
  const left = head ? head.split(':') : []
  const hextets = normalized.includes('::') ?
    [...left, ...Array<string>(8 - left.length - (tail ? tail.split(':').length : 0)).fill('0'), ...(tail ? tail.split(':') : [])] : left
  if (hextets.slice(0, 5).every(h => parseInt(h, 16) === 0) && hextets[5] === 'ffff') {
    const [high, low] = [parseInt(hextets[6], 16), parseInt(hextets[7], 16)]
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`
  }
  return `${hextets.slice(0, 4).map(h => parseInt(h, 16).toString(16)).join(':')}::/64`
}

export function registrationDraftArgs(slug: string, token: string, headers: Pick<Headers, 'get'>) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) throw new Error('Layanan pendaftaran tidak tersedia.')

  // This header is only authoritative behind managed Vercel ingress. Other hosts share one quota bucket.
  const address = process.env.VERCEL === '1' ? headers.get('x-vercel-forwarded-for') ?? '' : ''
  const ipVersion = address.length <= 45 && !address.includes('%') ? isIP(address) : 0
  const source = ipVersion === 6 ? ipv6Source(address) : ipVersion === 4 ? address : 'unknown'
  return {
    p_slug: slug,
    p_token_hash: createHash('sha256').update(token).digest('hex'),
    p_source_hash: createHmac('sha256', secret).update('e17:registration:source:v1\0').update(source).digest('hex'),
  }
}

export async function getPublicRegistrationForm(slug: string, service?: RegistrationService) {
  if (!isRegistrationSlug(slug)) return null
  const { data, error } = await (service ?? createAdminClient()).rpc('get_public_registration_form_v1', { p_slug: slug })
  if (error) throw new Error('Form pendaftaran tidak dapat dimuat.')
  if (data === null) return null
  if (data?.is_open === false) return { isOpen: false } as const
  if (data?.is_open !== true || data.slug !== slug || !Array.isArray(data.sections) ||
    data.sections.length > 20 || !Array.isArray(data.questions) || data.questions.length > 80) {
    throw new Error('Definisi form pendaftaran tidak valid.')
  }

  const sections = (data.sections as RegistrationForm['sections']).filter(s => s?.archived_at === null)
    .map(({ id, position, title, description }) => ({ id, position, title, description, archived_at: null }))
  const activeSections = new Set(sections.map(s => s.id))
  const definition: RegistrationForm = {
    id: data.id, slug, title: data.title, description: data.description, theme_color: data.theme_color,
    is_open: true, definition_version: data.definition_version, header_image_path: null, sections,
    questions: (data.questions as RegistrationForm['questions']).filter(q => q?.archived_at === null && activeSections.has(q.section_id))
      .map(({ id, section_id, position, type, label, help_text, required, options, system_key }) =>
        ({ id, section_id, position, type, label, help_text, required, options, system_key, archived_at: null })),
  }
  if (!validateFormDefinition(definition).ok) throw new Error('Definisi form pendaftaran tidak valid.')
  const headerImageUrl = data.has_header === true ? `/api/registration-forms/${slug}/header` : null
  return { isOpen: true, definition, headerImageUrl } as const
}

export function registrationGrantDraft(path: unknown, id: string, formId?: string) {
  if (typeof path !== 'string' || path.length !== 110) return null
  const [form, draft, file] = path.split('/')
  if (!isRegistrationId(form) || !isRegistrationId(draft) || file !== id || (formId && form !== formId)) return null
  return draft
}

const signatures = {
  'image/jpeg': Buffer.from('ffd8ff', 'hex'),
  'image/png': Buffer.from('89504e470d0a1a0a', 'hex'),
  'application/pdf': Buffer.from('%PDF-'),
}
export type RegistrationMime = keyof typeof signatures

export function isRegistrationMime(mime: unknown): mime is RegistrationMime {
  return typeof mime === 'string' && Object.hasOwn(signatures, mime)
}

export function isRegistrationFileSize(size: unknown, max = MAX_FILE_BYTES): size is number {
  return typeof size === 'number' && Number.isInteger(size) && size > 0 && size <= max
}

export async function verifyRegistrationObject(
  bucket: ReturnType<RegistrationService['storage']['from']>, path: string, mime: RegistrationMime,
  max: number, expectedSize?: number,
) {
  const { data: metadata, error: infoError } = await bucket.info(path)
  const size = metadata?.size
  if (infoError || metadata?.contentType !== mime || !isRegistrationFileSize(size, max) ||
    (expectedSize !== undefined && size !== expectedSize)) return null

  const { data: stream, error } = await bucket.download(path, {}, { cache: 'no-store',
    signal: AbortSignal.timeout(15_000) }).asStream()
  if (error || !stream) return null
  const reader = stream.getReader()
  const signature = signatures[mime]
  // Attachments only retain their magic bytes; the header response keeps at most 2 MiB.
  const bytes = Buffer.alloc(expectedSize === undefined ? size : Math.min(signature.length, size))
  let received = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!(value instanceof Uint8Array) || value.byteLength > size - received) return null
      if (received < bytes.length) bytes.set(value.subarray(0, bytes.length - received), received)
      received += value.byteLength
    }
    return received === size && bytes.subarray(0, signature.length).equals(signature) ? bytes : null
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function readRegistrationHeader(slug: string) {
  if (!isRegistrationSlug(slug)) return null
  const service = createAdminClient()
  const lookup = () => service.from('registration_forms').select('id,header_image_path')
    .eq('slug', slug).eq('is_open', true).maybeSingle()
  const { data, error } = await lookup()
  if (error || !isRegistrationId(data?.id) || typeof data.header_image_path !== 'string') return null
  const [form, object, extra] = data.header_image_path.split('/')
  const mime = object?.endsWith('.jpg') ? 'image/jpeg' : object?.endsWith('.png') ? 'image/png' : null
  if (form !== data.id || !mime || extra !== undefined || !isRegistrationId(object.slice(0, -4))) return null

  const bytes = await verifyRegistrationObject(service.storage.from('registration-headers'),
    data.header_image_path, mime, MAX_PHOTO_BYTES)
  if (!bytes) return null
  const current = await lookup()
  if (current.error || current.data?.id !== data.id || current.data.header_image_path !== data.header_image_path) return null
  return { mime, bytes }
}
