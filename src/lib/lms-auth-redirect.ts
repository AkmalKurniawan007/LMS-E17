/**
 * src/lib/lms-auth-redirect.ts
 * Pure helpers for LMS Login, Google OAuth callback origin validation,
 * open-redirect sanitization, and role-safe post-login destination routing.
 *
 * Pure functions only. Zero side effects, zero DB calls, zero server-only imports.
 */

import { reconcileAuthContext, sanitizeMarketingReturnPath } from '@/lib/marketing-return-path'

export type LmsUserRole =
  | 'admin'
  | 'superadmin'
  | 'super_admin'
  | 'mentor'
  | 'siswa'
  | null

const ALLOWED_LMS_ROLES = new Set<unknown>([
  'admin',
  'superadmin',
  'super_admin',
  'mentor',
  'siswa',
  null,
])

function matchesSegmentPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/**
 * Validates and sanitizes an LMS `next` redirect path.
 * Rejects non-strings, empty values, control characters, backslashes (`\` and `%5c`),
 * protocol-relative paths (`//`), URL schemes (`http:`, `javascript:`, etc.), `@`,
 * and internal `/api/` or `/auth/` endpoints.
 * Ensures single leading `/` and same-origin resolution.
 */
export function sanitizeLmsNextPath(rawNext: unknown): string | null {
  if (typeof rawNext !== 'string') {
    return null
  }

  // Check control chars before trimming
  if (/[\x00-\x1f\x7f]/.test(rawNext)) {
    return null
  }

  const trimmed = rawNext.trim()
  if (!trimmed) {
    return null
  }

  if (
    trimmed.includes('\\') ||
    /%5c/i.test(trimmed) ||
    trimmed.includes('@') ||
    /%40/i.test(trimmed)
  ) {
    return null
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return null
  }

  if (trimmed.startsWith('//') || /^\/%2f/i.test(trimmed)) {
    return null
  }

  if (!trimmed.startsWith('/')) {
    return null
  }

  let decoded: string
  try {
    decoded = decodeURIComponent(trimmed)
  } catch {
    return null
  }

  if (
    /[\x00-\x1f\x7f]/.test(decoded) ||
    decoded.includes('\\') ||
    decoded.includes('@') ||
    decoded.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded)
  ) {
    return null
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost')
    if (
      parsed.origin !== 'http://localhost' ||
      parsed.username ||
      parsed.password ||
      !parsed.pathname.startsWith('/') ||
      parsed.pathname.startsWith('//')
    ) {
      return null
    }

    let decodedPathname: string
    try {
      decodedPathname = decodeURIComponent(parsed.pathname)
    } catch {
      return null
    }

    if (
      decodedPathname.includes('//') ||
      /[\\@%?#]/.test(decodedPathname) ||
      /%2f/i.test(parsed.pathname)
    ) {
      return null
    }

    const lowerPath = parsed.pathname.toLowerCase()
    const strippedLowerPath = lowerPath.replace(/^\/(?:en|id)(?=\/|$)/, '') || '/'
    if (
      matchesSegmentPrefix(lowerPath, '/api') ||
      matchesSegmentPrefix(lowerPath, '/auth') ||
      matchesSegmentPrefix(strippedLowerPath, '/api') ||
      matchesSegmentPrefix(strippedLowerPath, '/auth')
    ) {
      return null
    }

    return `${parsed.pathname}${parsed.search}`
  } catch {
    return null
  }
}

/** Keeps LMS intent during auth; only the post-login resolver may use it to navigate. */
export function sanitizeLmsAreaNextPath(rawNext: unknown): string | null {
  const next = sanitizeLmsNextPath(rawNext)
  return next && /^\/(?:admin|mentor|siswa|profile)(?:[/?]|$)/.test(next) ? next : null
}

/** Destination selection is not access control; LMS pages still check entitlement. */
export function resolveLmsPostLoginDestination(
  role: unknown,
  rawNext?: unknown,
  locale?: 'id' | 'en'
): string {
  const safeNext = sanitizeLmsNextPath(rawNext)
  const pathname = safeNext ? new URL(safeNext, 'http://localhost').pathname : null
  const targetLocale = pathname && matchesSegmentPrefix(pathname, '/en') ? 'en'
    : pathname && matchesSegmentPrefix(pathname, '/id') ? 'id' : locale
  const fallback = `${targetLocale === 'en' ? '/en' : ''}/pembeli/kelas-saya`
  if (!ALLOWED_LMS_ROLES.has(role)) return fallback

  if (role === 'admin' || role === 'superadmin' || role === 'super_admin') {
    if (
      safeNext &&
      pathname &&
      (matchesSegmentPrefix(pathname, '/admin') ||
        matchesSegmentPrefix(pathname, '/profile'))
    ) {
      return safeNext
    }
    return '/admin'
  }

  if (role === 'mentor') {
    if (
      safeNext &&
      pathname &&
      (matchesSegmentPrefix(pathname, '/mentor') ||
        matchesSegmentPrefix(pathname, '/profile'))
    ) {
      return safeNext
    }
    return '/mentor'
  }

  // A student with no explicit intent (the login default is the same Kelas Saya fallback) lands on the LMS dashboard.
  if (role === 'siswa' && (!safeNext || safeNext === fallback)) return '/siswa'

  if (role === 'siswa' && safeNext && pathname &&
      (matchesSegmentPrefix(pathname, '/siswa') || matchesSegmentPrefix(pathname, '/profile'))) {
    return safeNext
  }

  const marketingNext = sanitizeMarketingReturnPath(safeNext, {
    defaultPath: fallback,
    currentLocale: targetLocale,
  })
  return reconcileAuthContext({ next: marketingNext, locale: targetLocale }).safeNext
}

/**
 * Resolves trusted redirect origin for LMS OAuth server callback.
 * Same strict rules as `/auth/callback/route.ts`:
 * - Validates configured `NEXT_PUBLIC_SITE_URL` (`https:` in prod, `http://localhost` or `http://127.0.0.1`
 *   allowed when `nodeEnv !== 'production'`, no credentials/path/query/hash).
 * - In `nodeEnv === 'production'`, returns `null` if unconfigured or invalid.
 * - In non-production, falls back to `requestOrigin` only when `requestHostname` is `localhost` or `127.0.0.1`.
 */
export function resolveLmsCallbackOrigin(
  configuredUrl: unknown,
  nodeEnv: unknown,
  requestHostname: string,
  requestOrigin: string
): string | null {
  if (typeof configuredUrl === 'string' && configuredUrl.trim()) {
    try {
      const trimmed = configuredUrl.trim()
      if (trimmed === configuredUrl && !/[\x00-\x20\x7f]/.test(trimmed)) {
        const parsed = new URL(trimmed)
        const isHttps = parsed.protocol === 'https:'
        const isLocal =
          parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
        const hasValidScheme =
          isHttps ||
          (nodeEnv !== 'production' && parsed.protocol === 'http:' && isLocal)
        const hasNoCreds = !parsed.username && !parsed.password
        const hasNoPath = parsed.pathname === '/' || parsed.pathname === ''
        const hasNoQuery = !parsed.search && !parsed.hash

        if (hasValidScheme && hasNoCreds && hasNoPath && hasNoQuery) {
          return `${parsed.protocol}//${parsed.host}`
        }
      }
    } catch {
      // invalid configured URL
    }
  }

  if (nodeEnv === 'production') {
    return null
  }

  if (requestHostname === 'localhost' || requestHostname === '127.0.0.1') {
    try {
      const parsedReq = new URL(requestOrigin)
      if (
        (parsedReq.protocol === 'http:' || parsedReq.protocol === 'https:') &&
        !parsedReq.username &&
        !parsedReq.password &&
        (parsedReq.hostname === 'localhost' || parsedReq.hostname === '127.0.0.1')
      ) {
        return `${parsedReq.protocol}//${parsedReq.host}`
      }
    } catch {
      return null
    }
  }

  return null
}

/**
 * Constructs `${origin}/auth/lms-callback` (preserving safe `next` query param if present)
 * against a validated browser origin.
 */
export function buildLmsOAuthCallbackUrl(
  origin: string,
  rawNext?: unknown
): string {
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
  const safeNext = sanitizeLmsNextPath(rawNext)
  if (safeNext) {
    return `${cleanOrigin}/auth/lms-callback?next=${encodeURIComponent(safeNext)}`
  }

  return `${cleanOrigin}/auth/lms-callback`
}

/**
 * Strict predicate verifying a canonical `public.users` profile receipt for LMS auth.
 * Supports `null`, `'admin'`, `'superadmin'`, `'super_admin'`, `'mentor'`, `'siswa'`.
 */
export function isLmsProfileReceiptValid(
  receipt: unknown,
  expectedUserId?: string
): receipt is { data: { id: string; role: LmsUserRole }; error: null } {
  if (!receipt || typeof receipt !== 'object') {
    return false
  }

  const rec = receipt as Record<string, unknown>
  if (!('error' in rec) || rec.error !== null) {
    return false
  }

  if (!rec.data || typeof rec.data !== 'object') {
    return false
  }

  const data = rec.data as Record<string, unknown>
  if (typeof data.id !== 'string' || !data.id.trim()) {
    return false
  }

  if (expectedUserId && data.id !== expectedUserId) {
    return false
  }

  if (!('role' in data)) {
    return false
  }

  if (!ALLOWED_LMS_ROLES.has(data.role)) {
    return false
  }

  return true
}
