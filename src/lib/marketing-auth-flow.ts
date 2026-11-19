/**
 * src/lib/marketing-auth-flow.ts
 * Pure basket target & OAuth callback URL builders, and strict SDK receipt predicates.
 *
 * Pure functions only. Zero side-effects, zero DB calls, zero server-only dependencies.
 */

import {
  sanitizeMarketingReturnPath,
  normalizeModuleSelection,
  parseMarketingQueryParams,
  reconcileAuthContext,
  reconcileModalBasket,
  type NormalizedModuleSelection,
  type MarketingQuerySelection,
  type AuthContextReconciliation,
} from '@/lib/marketing-return-path'

export {
  normalizeModuleSelection,
  parseMarketingQueryParams,
  reconcileAuthContext,
  reconcileModalBasket,
  type NormalizedModuleSelection,
  type MarketingQuerySelection,
  type AuthContextReconciliation,
}

export interface MarketingAuthTargetInput {
  next?: string | null
  program?: string | null
  tier?: string | null
  modules?: string | null
  selectedmodules?: string | null
  locale?: 'id' | 'en'
  [key: string]: unknown
}

/**
 * Strict predicate validating completion result from completeMarketingProfile / completeMarketingProfileAction.
 * Requires res.ok === true and nonempty string userId.
 */
export function isCompletionSuccessReceipt(
  res: unknown
): res is { ok: true; userId: string; [key: string]: unknown } {
  if (!res || typeof res !== 'object') return false
  const r = res as Record<string, unknown>
  return r.ok === true && typeof r.userId === 'string' && r.userId.trim().length > 0
}

/**
 * Resolves safe auth target URL after login or signup.
 * - Explicit safe `next` resolved first, with validation against internal selection conflicts.
 * - Canonical `modules` used throughout. Legacy `selectedmodules` accepted when consistent.
 * - Conflicting or invalid module selection routes to safe landing with error, never full checkout.
 * - Price parameters strictly rejected.
 */
export function buildMarketingAuthTarget(input: MarketingAuthTargetInput): string {
  const base = input.locale === 'en' ? '/en' : ''

  // 1. Reconcile explicit next if present
  if (input.next) {
    const reconciled = reconcileAuthContext(input)
    if (!reconciled.valid) {
      return reconciled.safeNext
    }
    if (reconciled.safeNext && reconciled.safeNext !== '/' && reconciled.safeNext !== '/en') {
      return reconciled.safeNext
    }
  }

  // 2. Validate outer selection
  const isInvalidError =
    input.error === 'invalid_selection' ||
    (typeof input.error === 'string' && input.error.includes('invalid_selection'))

  const outerNorm = normalizeModuleSelection(
    typeof input.modules === 'string' ? input.modules : undefined,
    typeof input.selectedmodules === 'string' ? input.selectedmodules : undefined
  )

  if (isInvalidError || (outerNorm.hasSelection && !outerNorm.valid)) {
    return input.program
      ? `${base}/belajar-mandiri/${encodeURIComponent(input.program)}?error=invalid_selection`
      : `${base || '/'}${base ? '?error=invalid_selection' : '?error=invalid_selection'}`
  }

  // 3. Fallback to program & tier
  const validatedSelection = outerNorm.normalized || null

  if (input.program) {
    const isJunior = input.tier === 'junior' || input.tier === 'self_paced'
    if (isJunior) {
      const qs = validatedSelection ? `?modules=${encodeURIComponent(validatedSelection)}` : ''
      return `${base}/belajar-mandiri/${encodeURIComponent(input.program)}${qs}`
    }

    if (input.tier) {
      const qs = validatedSelection ? `&modules=${encodeURIComponent(validatedSelection)}` : ''
      return `${base}/checkout?program=${encodeURIComponent(input.program)}&tier=${encodeURIComponent(input.tier)}${qs}`
    }
  }

  return base || '/'
}

/**
 * Constructs /auth/callback?next=... against validated browser origin.
 * Enforces http/https scheme, rejects credentials, userinfo, non-empty paths, query, and fragments.
 */
export function buildMarketingOAuthCallbackUrl(origin: string, next: string): string {
  if (!origin || typeof origin !== 'string') {
    throw new Error('Invalid browser origin: must be a non-empty string')
  }

  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    throw new Error('Invalid browser origin: malformed URL')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Invalid browser origin: scheme must be http or https')
  }

  if (parsed.username || parsed.password) {
    throw new Error('Invalid browser origin: credentials forbidden')
  }

  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    throw new Error('Invalid browser origin: path forbidden')
  }

  if (parsed.search || parsed.hash) {
    throw new Error('Invalid browser origin: query or fragment forbidden')
  }

  const cleanOrigin = `${parsed.protocol}//${parsed.host}`
  const safeNext = sanitizeMarketingReturnPath(next, { defaultPath: '/' })

  return `${cleanOrigin}/auth/callback?next=${encodeURIComponent(safeNext)}`
}

/**
 * Validates actual SDK Session required fields:
 * - nonempty access_token and refresh_token
 * - finite positive expires_in
 * - token_type === 'bearer'
 * - user.id matching receipt user id (and expectedUserId if provided)
 */
export function isSessionValid(session: unknown, expectedUserId?: string): boolean {
  if (!session || typeof session !== 'object') {
    return false
  }

  const s = session as Record<string, any>
  if (typeof s.access_token !== 'string' || !s.access_token.trim()) {
    return false
  }

  if (typeof s.refresh_token !== 'string' || !s.refresh_token.trim()) {
    return false
  }

  if (typeof s.expires_in !== 'number' || !Number.isFinite(s.expires_in) || s.expires_in <= 0) {
    return false
  }

  if (typeof s.token_type !== 'string' || s.token_type.trim().toLowerCase() !== 'bearer') {
    return false
  }

  if (!s.user || typeof s.user !== 'object' || typeof s.user.id !== 'string' || !s.user.id.trim()) {
    return false
  }

  if (expectedUserId && s.user.id !== expectedUserId) {
    return false
  }

  return true
}

/**
 * Strict predicate verifying a Supabase Auth receipt.
 * Requires object, error === null, data.user object with string id.
 */
export function isAuthReceiptValid(receipt: unknown): boolean {
  if (!receipt || typeof receipt !== 'object') {
    return false
  }

  const rec = receipt as Record<string, any>
  if (!('error' in rec) || rec.error !== null) {
    return false
  }

  if (!rec.data || typeof rec.data !== 'object') {
    return false
  }

  if (!rec.data.user || typeof rec.data.user !== 'object') {
    return false
  }

  if (typeof rec.data.user.id !== 'string' || !rec.data.user.id.trim()) {
    return false
  }

  return true
}

/**
 * Validates signInWithPassword receipt:
 * Requires error === null, valid user id, and valid session matching user.id.
 */
export function isSignInReceiptValid(
  receipt: unknown
): receipt is { data: { user: { id: string }; session: Record<string, any> }; error: null } {
  if (!receipt || typeof receipt !== 'object') {
    return false
  }

  const rec = receipt as Record<string, any>
  if (!('error' in rec) || rec.error !== null) {
    return false
  }

  if (!rec.data || typeof rec.data !== 'object') {
    return false
  }

  if (!rec.data.user || typeof rec.data.user !== 'object' || typeof rec.data.user.id !== 'string' || !rec.data.user.id.trim()) {
    return false
  }

  if (!isSessionValid(rec.data.session, rec.data.user.id)) {
    return false
  }

  return true
}

export type SignUpReceiptResult =
  | { valid: true; requiresConfirmation: boolean; user: { id: string } }
  | { valid: false }

/**
 * Validates signUp receipt:
 * Requires error === null, valid user.
 * Explicit null session indicates confirmation required.
 * Non-null session must be a valid Session object bound to user.id.
 */
export function isSignUpReceiptValid(receipt: unknown): SignUpReceiptResult {
  if (!receipt || typeof receipt !== 'object') {
    return { valid: false }
  }

  const rec = receipt as Record<string, any>
  if (!('error' in rec) || rec.error !== null) {
    return { valid: false }
  }

  if (!rec.data || typeof rec.data !== 'object') {
    return { valid: false }
  }

  if (!rec.data.user || typeof rec.data.user !== 'object' || typeof rec.data.user.id !== 'string' || !rec.data.user.id.trim()) {
    return { valid: false }
  }

  const userId = rec.data.user.id

  if ('session' in rec.data && rec.data.session === null) {
    return { valid: true, requiresConfirmation: true, user: { id: userId } }
  }

  if (rec.data.session && isSessionValid(rec.data.session, userId)) {
    return { valid: true, requiresConfirmation: false, user: { id: userId } }
  }

  return { valid: false }
}

/**
 * Validates OAuth initialization receipt from signInWithOAuth:
 * Requires object with error === null, valid data object with matching provider and valid http(s) URL.
 */
export function isOAuthInitReceiptValid(
  receipt: unknown,
  expectedProvider = 'google'
): boolean {
  if (!receipt || typeof receipt !== 'object') {
    return false
  }

  const rec = receipt as Record<string, any>
  if (!('error' in rec) || rec.error !== null) {
    return false
  }

  if (!rec.data || typeof rec.data !== 'object') {
    return false
  }

  if (
    typeof rec.data.provider !== 'string' ||
    rec.data.provider.toLowerCase() !== expectedProvider.toLowerCase()
  ) {
    return false
  }

  if (typeof rec.data.url !== 'string' || !rec.data.url.trim()) {
    return false
  }

  try {
    const parsed = new URL(rec.data.url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false
    }
    if (parsed.username || parsed.password) {
      return false
    }
  } catch {
    return false
  }

  return true
}

/**
 * Strict predicate verifying a Supabase Auth signOut receipt.
 * Requires object with 'error' property strictly equal to null.
 */
export function isSignOutReceiptValid(receipt: unknown): boolean {
  if (!receipt || typeof receipt !== 'object') {
    return false
  }

  const rec = receipt as Record<string, any>
  return 'error' in rec && rec.error === null
}

/**
 * Strict predicate verifying a canonical public.users profile receipt.
 * Requires object, error === null, data object with matching id, and valid role (null/admin/mentor/siswa).
 */
export function isProfileReceiptValid(receipt: unknown, expectedUserId?: string): boolean {
  if (!receipt || typeof receipt !== 'object') {
    return false
  }

  const rec = receipt as Record<string, any>
  if (!('error' in rec) || rec.error !== null) {
    return false
  }

  if (!rec.data || typeof rec.data !== 'object') {
    return false
  }

  if (typeof rec.data.id !== 'string' || !rec.data.id.trim()) {
    return false
  }

  if (expectedUserId && rec.data.id !== expectedUserId) {
    return false
  }

  if (!('role' in rec.data)) {
    return false
  }

  const allowedRoles = new Set([null, 'admin', 'mentor', 'siswa'])
  if (!allowedRoles.has(rec.data.role)) {
    return false
  }

  return true
}

const REGISTER_EMAIL_REGEX = /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]{2,}$/

export function isValidMarketingEmail(rawEmail: unknown): boolean {
  if (typeof rawEmail !== 'string') return false
  const trimmed = rawEmail.trim()
  return trimmed.length > 0 && trimmed.length <= 254 && REGISTER_EMAIL_REGEX.test(trimmed)
}

/**
 * Validates typed registration fields before dispatching signUp.
 * Only rejects fields when non-empty values contain typos/whitespace/invalid format,
 * preserving empty-field HTML native validation and existing test harnesses.
 */
export function validateMarketingRegisterInput(input: {
  name?: unknown
  email?: unknown
  password?: unknown
  minPasswordLength?: number
}): string | null {
  const minLen =
    typeof input.minPasswordLength === 'number' && input.minPasswordLength > 0
      ? input.minPasswordLength
      : 6

  if (typeof input.name === 'string' && input.name.length > 0) {
    const trimmedName = input.name.trim()
    if (!trimmedName) {
      return 'Gagal mendaftar akun: Nama lengkap tidak boleh hanya berisi spasi.'
    }
    if (trimmedName.length < 2) {
      return 'Gagal mendaftar akun: Nama lengkap minimal 2 karakter.'
    }
  }

  if (typeof input.email === 'string' && input.email.length > 0) {
    if (!isValidMarketingEmail(input.email)) {
      return 'Gagal mendaftar akun: Penulisan email tidak valid. Gunakan format seperti nama@email.com.'
    }
  }

  if (typeof input.password === 'string' && input.password.length > 0) {
    if (input.password.length < minLen) {
      return `Gagal mendaftar akun: Kata sandi minimal ${minLen} karakter.`
    }
  }

  return null
}

/**
 * Maps known Supabase Auth signUp error codes/messages into clear Indonesian messages
 * without leaking raw database internals or secrets.
 */
export function resolveMarketingSignUpError(
  receipt: unknown,
  fallbackMessage = 'Gagal mendaftar akun. Silakan periksa kembali data Anda.'
): string {
  if (!receipt || typeof receipt !== 'object') {
    return fallbackMessage
  }

  const rec = receipt as Record<string, any>
  const err = rec.error && typeof rec.error === 'object' ? (rec.error as Record<string, any>) : null
  if (!err) {
    return fallbackMessage
  }

  const code = typeof err.code === 'string' ? err.code.toLowerCase() : ''
  const msg = typeof err.message === 'string' ? err.message.toLowerCase() : ''
  const status = typeof err.status === 'number' ? err.status : 0

  if (
    code === 'email_address_invalid' ||
    msg.includes('unable to validate email') ||
    msg.includes('invalid email') ||
    (code === 'validation_failed' && msg.includes('email'))
  ) {
    return 'Gagal mendaftar akun: Format atau domain email tidak valid. Gunakan alamat email aktif yang benar.'
  }

  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    msg.includes('already registered') ||
    msg.includes('already exists')
  ) {
    return 'Gagal mendaftar akun: Email ini sudah terdaftar. Silakan masuk di halaman login.'
  }

  if (
    code === 'weak_password' ||
    (msg.includes('password') && (msg.includes('least') || msg.includes('weak') || msg.includes('short') || msg.includes('character')))
  ) {
    return 'Gagal mendaftar akun: Kata sandi terlalu lemah atau terlalu pendek. Gunakan minimal 6 karakter yang lebih aman.'
  }

  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    status === 429 ||
    msg.includes('rate limit')
  ) {
    return 'Gagal mendaftar akun: Terlalu banyak percobaan pendaftaran. Silakan tunggu beberapa saat sebelum mencoba lagi.'
  }

  if (msg.includes('database error saving new user') || code === 'unexpected_failure') {
    return 'Gagal mendaftar akun: Terjadi gangguan penyimpanan profil di database server. Pastikan migrasi pendaftaran telah dijalankan.'
  }

  if (code === 'signup_disabled') {
    return 'Gagal mendaftar akun: Pendaftaran akun baru sedang dinonaktifkan sementara.'
  }

  return fallbackMessage
}
