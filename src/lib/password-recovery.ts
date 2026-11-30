import { buildMarketingAuthTarget } from '@/lib/marketing-auth-flow'

/** Pure contracts only: never consume proof while rendering a page. */
export interface RecoveryContextInput {
  context?: unknown
  next?: unknown
  locale?: unknown
}
export interface RecoveryContext {
  context: 'marketing' | 'lms'
  locale: 'id' | 'en'
  next: string | null
  loginHref: string
  requestHref: string
}
export type RecoveryStatus =
  | 'idle' | 'validation_error' | 'configuration_error' | 'request_accepted'
  | 'rate_limited' | 'request_unavailable' | 'verified' | 'invalid_proof' | 'update_rejected'
  | 'unknown' | 'updated'
export interface RecoveryState {
  email?: string
  status: RecoveryStatus
  success: boolean
  error: string | null
  message: string
  terminal: boolean
  loginHref: string
  requestHref: string
}

// These limits allow the complete supported 50-UUID basket without silent truncation.
const MAX_RETURN_LENGTH = 16_384
function ambiguousReturn(raw: string): boolean {
  try {
    const url = new URL(raw, 'https://recovery.invalid')
    const seen = new Set<string>()
    let ambiguous = false
    url.searchParams.forEach((_value, key) => {
      const lower = key.toLowerCase()
      if (['program', 'tier', 'next'].includes(lower)) {
        if (seen.has(lower)) ambiguous = true
        seen.add(lower)
      }
    })
    return ambiguous
  } catch { return true }
}

export function getRecoveryContext(input: RecoveryContextInput = {}): RecoveryContext {
  const rawNext = typeof input.next === 'string' ? input.next : null
  const locale = input.locale === 'en' || (rawNext !== null && /^\/en(?:\/|\?|$)/.test(rawNext)) ? 'en' : 'id'
  const marketing = input.context === 'marketing' || (input.context !== 'lms' && rawNext !== null)
  if (!marketing) return { context: 'lms', locale, next: null, loginHref: '/login', requestHref: '/forgot-password' }
  const invalid = rawNext !== null && (rawNext.length > MAX_RETURN_LENGTH || ambiguousReturn(rawNext))
  const next = buildMarketingAuthTarget({ next: invalid ? null : rawNext, locale, error: invalid ? 'invalid_selection' : undefined })
  const loginHref = `${locale === 'en' ? '/en' : ''}/pembeli/login?${new URLSearchParams({ next })}`
  const requestHref = `${locale === 'en' ? '/en' : ''}/pembeli/lupa-password?${new URLSearchParams({ next })}`
  return { context: 'marketing', locale, next, loginHref, requestHref }
}

export function resolveRecoveryReturnPath(rawNext: unknown, context: 'marketing' | 'lms', locale?: 'id' | 'en'): string {
  return getRecoveryContext({ next: rawNext, context, locale }).loginHref
}

/** null means malformed/missing: never coerce a File or choose one repeated field. */
export function singleRecoveryString(input: { getAll(name: string): unknown[] }, name: string): string | null {
  const values = input.getAll(name)
  return values.length === 1 && typeof values[0] === 'string' ? values[0] : null
}
export function recoveryFormContext(data: FormData): RecoveryContext | null {
  const input: RecoveryContextInput = {}
  for (const name of ['context', 'next', 'locale'] as const) {
    const values = data.getAll(name)
    if (!values.length) continue
    if (values.length !== 1 || typeof values[0] !== 'string') return null
    input[name] = values[0]
  }
  return getRecoveryContext(input)
}
export function validRecoveryEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(value)
}
/** Web Marketing keeps its 8-character minimum (MARKETING_MIN_PASSWORD); LMS keeps 6. */
export function recoveryPasswordMin(context: RecoveryContext['context'] = 'lms'): number {
  return context === 'marketing' ? 8 : 6
}
export function validRecoveryPassword(value: unknown, context: RecoveryContext['context'] = 'lms'): value is string {
  return typeof value === 'string' && value.length >= recoveryPasswordMin(context) && value.length <= 128
}
export function validRecoveryProof(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,512}$/.test(value)
}

/** Trust configuration, never a request Host/Origin. No localhost fallback. */
export function configuredRecoveryOrigin(value: unknown, mode: unknown): string | null {
  if (typeof value !== 'string' || !value || value !== value.trim() || /[\\\x00-\x20\x7f@?#]/.test(value)) return null
  try {
    const url = new URL(value)
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local && mode !== 'production')) return null
    if (local && mode === 'production') return null
    return url.origin
  } catch { return null }
}

const messages: Record<RecoveryStatus, string> = {
  idle: '',
  validation_error: 'Periksa format email atau kata sandi dan konfirmasinya. Kata sandi harus 6–128 karakter.',
  configuration_error: 'Pemulihan akun belum tersedia. Silakan hubungi pengelola.',
  request_accepted: 'Jika alamat email memenuhi syarat, tautan pemulihan akan dikirim. Periksa juga folder Spam.',
  rate_limited: 'Terlalu banyak permintaan. Tunggu beberapa saat sebelum mencoba lagi.',
  request_unavailable: 'Permintaan belum dapat dipastikan. Silakan coba beberapa saat lagi.',
  verified: '',
  invalid_proof: 'Tautan pemulihan tidak dapat diverifikasi. Minta tautan baru untuk melanjutkan.',
  update_rejected: 'Kata sandi belum diperbarui. Minta tautan baru untuk mencoba kembali.',
  unknown: 'Hasil perubahan belum dapat dipastikan. Coba masuk dengan kata sandi baru atau minta tautan baru. Jangan ulangi tautan ini.',
  updated: 'Kata sandi berhasil diperbarui. Silakan masuk kembali.',
}
export function recoveryState(status: RecoveryStatus, context: RecoveryContext): RecoveryState {
  const success = status === 'request_accepted' || status === 'verified' || status === 'updated'
  const message = status === 'validation_error' && context.context === 'marketing'
    ? messages[status].replace('6–128', '8–128') : messages[status]
  return {
    status, success, error: success || status === 'idle' ? null : message, message,
    terminal: ['invalid_proof', 'update_rejected', 'unknown', 'updated'].includes(status),
    loginHref: context.loginHref, requestHref: context.requestHref,
  }
}
