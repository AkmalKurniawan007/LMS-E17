/**
 * src/lib/google-oauth.ts
 * Browser-safe pure helpers for Direct First-Party Google OAuth start URL
 * construction and error message mapping.
 *
 * Pure functions only. Zero side effects, zero Node crypto, zero server-only imports.
 */

import { sanitizeLmsNextPath } from '@/lib/lms-auth-redirect'
import { sanitizeMarketingReturnPath } from '@/lib/marketing-return-path'

export function buildGoogleOAuthStartUrl(input: {
  flow: 'marketing' | 'lms'
  locale?: 'id' | 'en'
  next?: string | null
}): string {
  if (input.flow === 'lms') {
    const safeNext = sanitizeLmsNextPath(input.next)
    if (safeNext) {
      return `/api/auth/google?flow=lms&next=${encodeURIComponent(safeNext)}`
    }
    return '/api/auth/google?flow=lms'
  }

  const locale: 'id' | 'en' = input.locale === 'en' ? 'en' : 'id'
  const defaultPath = locale === 'en' ? '/en' : '/'
  const safeNext = sanitizeMarketingReturnPath(input.next, {
    defaultPath,
    currentLocale: locale,
  })
  return `/api/auth/google?flow=marketing&locale=${locale}&next=${encodeURIComponent(safeNext)}`
}

export function resolveGoogleAuthErrorMessage(errorParam: unknown): string | null {
  if (errorParam === 'google_not_configured') {
    return 'Autentikasi Google belum dikonfigurasi pada server. Gunakan login email atau hubungi pengelola.'
  }
  if (errorParam === 'auth_failed') {
    return 'Autentikasi Google gagal atau sesi telah berakhir. Silakan coba lagi.'
  }
  if (errorParam === 'profile_unavailable') {
    return 'Profil akun belum dapat diverifikasi di sistem. Silakan coba beberapa saat lagi atau hubungi admin.'
  }
  return null
}
