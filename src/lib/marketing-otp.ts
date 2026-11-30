/**
 * src/lib/marketing-otp.ts
 * Pure helpers for the marketing email-code (OTP) flows: sign-up verification,
 * unverified login, password recovery and email change.
 *
 * Pure functions only: no Supabase client, no DB, safe for the browser.
 */

/** Minimum password length for every new marketing password (register, reset, change). */
import { isSignInReceiptValid } from '@/lib/marketing-auth-flow'

export const MARKETING_MIN_PASSWORD = 8
export const MARKETING_MAX_PASSWORD = 128

/** Supabase only allows one email per address per 60 seconds by default. */
export const OTP_RESEND_COOLDOWN_SECONDS = 60

/** Supabase email OTP length is configurable (6 by default, up to 10). */
const OTP_FORMAT = /^\d{6,10}$/

/** Keep digits only (users often paste "123 456" or "123-456"). */
export function normalizeOtpCode(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\D/g, '').slice(0, 10)
}

export function isOtpCodeFormat(raw: unknown): boolean {
  return typeof raw === 'string' && OTP_FORMAT.test(raw)
}

export function isValidNewPassword(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.length >= MARKETING_MIN_PASSWORD && raw.length <= MARKETING_MAX_PASSWORD
}

export type AuthEmailErrorKey =
  | 'otp_invalid'
  | 'otp_rate_limit'
  | 'otp_not_authorized'
  | 'otp_send_failed'
  | 'pw_same'
  | 'pw_weak'
  | 'email_taken'
  | 'email_invalid_addr'
  | 'reauth_needed'
  | 'session_expired'
  | 'generic'

function errorParts(error: unknown): { code: string; msg: string; status: number } {
  if (!error || typeof error !== 'object') return { code: '', msg: '', status: 0 }
  const e = error as Record<string, unknown>
  return {
    code: typeof e.code === 'string' ? e.code.toLowerCase() : '',
    msg: typeof e.message === 'string' ? e.message.toLowerCase() : '',
    status: typeof e.status === 'number' ? e.status : 0,
  }
}

/**
 * Maps a Supabase Auth error (verifyOtp, resend, updateUser, resetPasswordForEmail)
 * to a translation key. Never exposes the raw server message.
 */
export function resolveAuthEmailErrorKey(error: unknown): AuthEmailErrorKey {
  const { code, msg, status } = errorParts(error)
  if (code === 'otp_expired' || msg.includes('token has expired') || msg.includes('invalid otp') || msg.includes('otp has expired')) {
    return 'otp_invalid'
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || status === 429 || msg.includes('rate limit') || msg.includes('for security purposes')) {
    return 'otp_rate_limit'
  }
  if (code === 'email_address_not_authorized' || msg.includes('email address not authorized')) return 'otp_not_authorized'
  if (code === 'same_password' || msg.includes('should be different from the old password')) return 'pw_same'
  if (code === 'weak_password') return 'pw_weak'
  if (code === 'email_exists' || code === 'user_already_exists' || msg.includes('already been registered') || msg.includes('already registered')) return 'email_taken'
  if (code === 'email_address_invalid' || msg.includes('unable to validate email')) return 'email_invalid_addr'
  if (code === 'reauthentication_needed' || code === 'reauthentication_not_valid') return 'reauth_needed'
  if (code === 'session_not_found' || code === 'session_expired' || code === 'no_authorization' || msg.includes('auth session missing')) return 'session_expired'
  if (code === 'email_provider_disabled' || code === 'otp_disabled' || msg.includes('error sending')) return 'otp_send_failed'
  return 'generic'
}

/** signInWithPassword rejects a correct password with this code while the email is unverified. */
export function isEmailNotConfirmedError(error: unknown): boolean {
  const { code, msg } = errorParts(error)
  return code === 'email_not_confirmed' || msg.includes('email not confirmed')
}

/**
 * With "Confirm email" on, signing up an address that already has a confirmed account
 * returns an obfuscated user with no identities and no error (anti-enumeration).
 */
export function isObfuscatedExistingSignUp(receipt: unknown): boolean {
  if (!receipt || typeof receipt !== 'object') return false
  const data = (receipt as Record<string, any>).data
  const identities = data?.user?.identities
  return Array.isArray(identities) && identities.length === 0
}

/** verifyOtp / signIn receipt with a session that belongs to the returned user. */
export function verifiedSessionUserId(receipt: unknown): string | null {
  if (!receipt || typeof receipt !== 'object') return null
  const rec = receipt as Record<string, any>
  if (rec.error !== null && rec.error !== undefined) return null
  const user = rec.data?.user
  const session = rec.data?.session
  if (!user || typeof user.id !== 'string' || !user.id) return null
  if (!session || typeof session.access_token !== 'string' || !session.access_token) return null
  if (session.user && typeof session.user.id === 'string' && session.user.id !== user.id) return null
  return user.id
}

/** Minimal auth surface the OTP helpers need (browser or server Supabase client). */
export interface OtpAuthClient {
  auth: {
    verifyOtp: (params: any) => Promise<any>
    resend: (params: any) => Promise<any>
  }
}

export type OtpResult = { ok: true; userId: string } | { ok: false; error: AuthEmailErrorKey }

/**
 * Confirms a sign-up with the code from the "Confirm signup" email.
 * Supabase documents type 'email' for this (the 'signup' type is deprecated).
 */
export async function verifySignupOtp(client: OtpAuthClient, email: string, rawCode: string): Promise<OtpResult> {
  const token = normalizeOtpCode(rawCode)
  if (!isOtpCodeFormat(token)) return { ok: false, error: 'otp_invalid' }
  try {
    const res = await client.auth.verifyOtp({ email: email.trim(), token, type: 'email' })
    if (isSignInReceiptValid(res)) return { ok: true, userId: res.data.user.id }
    return { ok: false, error: resolveAuthEmailErrorKey(res?.error) }
  } catch {
    return { ok: false, error: 'generic' }
  }
}

/** Sends the sign-up code again. Returns null on success. */
export async function resendSignupOtp(client: OtpAuthClient, email: string, redirectTo?: string): Promise<AuthEmailErrorKey | null> {
  try {
    const res = await client.auth.resend({
      type: 'signup',
      email: email.trim(),
      ...(redirectTo ? { options: { emailRedirectTo: redirectTo } } : {}),
    })
    return res?.error === null ? null : resolveAuthEmailErrorKey(res?.error)
  } catch {
    return 'generic'
  }
}

/** Confirms the code from the "Reset password" email; the browser then holds a session for that user. */
export async function verifyRecoveryOtp(client: OtpAuthClient, email: string, rawCode: string): Promise<OtpResult> {
  const token = normalizeOtpCode(rawCode)
  if (!isOtpCodeFormat(token)) return { ok: false, error: 'otp_invalid' }
  try {
    const res = await client.auth.verifyOtp({ email: email.trim(), token, type: 'recovery' })
    const userId = verifiedSessionUserId(res)
    if (userId) return { ok: true, userId }
    return { ok: false, error: resolveAuthEmailErrorKey(res?.error) }
  } catch {
    return { ok: false, error: 'generic' }
  }
}

export interface PasswordAuthClient {
  auth: { updateUser: (attributes: any) => Promise<any> }
}

/** Sets a new password for the signed-in user. Returns null on success. */
export async function updateSessionPassword(client: PasswordAuthClient, password: string, expectedUserId?: string): Promise<AuthEmailErrorKey | null> {
  if (!isValidNewPassword(password)) return 'pw_weak'
  try {
    const res = await client.auth.updateUser({ password })
    const id = res?.data?.user?.id
    if (!res?.error && typeof id === 'string' && (!expectedUserId || id === expectedUserId)) return null
    return res?.error ? resolveAuthEmailErrorKey(res.error) : 'generic'
  } catch {
    return 'generic'
  }
}
