import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { createClient } from '@/utils/supabase/server'
import { buildMarketingAuthTarget, isAuthReceiptValid, isSignInReceiptValid, isSignOutReceiptValid } from '@/lib/marketing-auth-flow'
import {
  configuredRecoveryOrigin, getRecoveryContext, recoveryState,
  validRecoveryEmail, validRecoveryPassword, validRecoveryProof,
  type RecoveryContext, type RecoveryContextInput, type RecoveryState,
} from '@/lib/password-recovery'

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function userId(receipt: unknown): string | null {
  if (!isAuthReceiptValid(receipt)) return null
  return (receipt as { data: { user: { id: string } } }).data.user.id
}

export async function requestPasswordRecovery(email: unknown, input: RecoveryContextInput = {}): Promise<RecoveryState> {
  const context = getRecoveryContext(input)
  const address = typeof email === 'string' ? email.trim() : email
  if (!validRecoveryEmail(address)) return recoveryState('validation_error', context)
  const origin = configuredRecoveryOrigin(process.env.NEXT_PUBLIC_SITE_URL, process.env.NODE_ENV)
  if (!origin) return recoveryState('configuration_error', context)
  const path = context.context === 'marketing'
    ? `${context.locale === 'en' ? '/en' : ''}/pembeli/atur-ulang-password`
    : '/update-password'
  const redirect = new URL(path, origin)
  redirect.searchParams.set('context', context.context)
  redirect.searchParams.set('locale', context.locale)
  if (context.next !== null) redirect.searchParams.set('next', context.next)
  try {
    const supabase = await createClient()
    const receipt: unknown = await supabase.auth.resetPasswordForEmail(address, { redirectTo: redirect.toString() })
    if (record(receipt) && receipt.error === null && record(receipt.data)) return recoveryState('request_accepted', context)
    const error = record(receipt) && record(receipt.error) ? receipt.error : null
    // Deliberately indistinguishable from an accepted request, never a delivery assertion.
    if (error && ['user_not_found', 'email_not_found'].includes(String(error.code))) return recoveryState('request_accepted', context)
    if (error && (error.status === 429 || error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit')) return recoveryState('rate_limited', context)
    return recoveryState('request_unavailable', context)
  } catch {
    return recoveryState('request_unavailable', context)
  }
}

// A new name prevents the old path-scoped cookie from shadowing the root-scoped marker.
const markerName = 'e17-password-recovery-v2'
const markerLifetime = 600
const markerOptions = () => ({
  httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/',
})
type RecoveryCookies = Awaited<ReturnType<typeof cookies>>

function clearMarker(store: RecoveryCookies) {
  store.set(markerName, '', { ...markerOptions(), maxAge: 0 })
}

// The signed marker is defense-in-depth, not the Supabase provider boundary.
function markerSignature(secret: string, expiry: string, id: string, context: RecoveryContext): Buffer {
  return createHmac('sha256', secret).update(JSON.stringify([markerName, expiry, id, context.context])).digest()
}

/** Explicit POST only: neither a normal session nor a PKCE code is proof. */
export async function beginPasswordRecovery(proof: unknown, context: RecoveryContext): Promise<RecoveryState> {
  const invalid = recoveryState('invalid_proof', context)
  if (!validRecoveryProof(proof)) return invalid
  try {
    const store = await cookies()
    if (store.get(markerName)) clearMarker(store)
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!secret) return invalid
    const supabase = await createClient()
    const verified: unknown = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: proof })
    if (!isSignInReceiptValid(verified)) return invalid
    const id = verified.data.user.id
    const account = await supabase.auth.getUser()
    if (userId(account) !== id) return invalid

    const expiry = String(Date.now() + markerLifetime * 1000)
    const signature = markerSignature(secret, expiry, id, context)
    store.set(markerName, `${expiry}.${signature.toString('hex')}`, { ...markerOptions(), maxAge: markerLifetime })
    const email = account.data.user?.email
    const state = recoveryState('verified', context)
    return validRecoveryEmail(email) ? { ...state, email } : state
  } catch {
    return invalid
  }
}

export async function completePasswordRecovery(newPassword: unknown, context: RecoveryContext): Promise<RecoveryState> {
  const invalid = recoveryState('invalid_proof', context)
  const store = await cookies()
  const marker = store.get(markerName)?.value
  if (marker === undefined) return invalid
  const reject = () => {
    clearMarker(store)
    return invalid
  }
  let updating = false
  try {
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
    const match = marker.match(/^(\d{13})\.([a-f0-9]{64})$/)
    if (!secret || !match || Number(match[1]) <= Date.now()) return reject()
    const [, expiry, signature] = match
    const supabase = await createClient()
    const id = userId(await supabase.auth.getUser())
    if (!id || Number(expiry) <= Date.now()) return reject()
    if (!timingSafeEqual(Buffer.from(signature, 'hex'), markerSignature(secret, expiry, id, context))) return reject()
    if (!validRecoveryPassword(newPassword, context.context)) return recoveryState('validation_error', context)

    clearMarker(store)
    updating = true
    const updated: unknown = await supabase.auth.updateUser({ password: newPassword })
    if (userId(updated) === id) {
      const success = recoveryState('updated', context)
      if (context.context !== 'marketing') return success
      try {
        if (isSignOutReceiptValid(await supabase.auth.signOut({ scope: 'local' }))) return success
      } catch {
        // A sign-out failure cannot undo the confirmed password update.
      }
      // A lingering recovery session could send staff from buyer login to the LMS.
      return { ...success, loginHref: buildMarketingAuthTarget({ locale: context.locale }) }
    }
    // The SDK also wraps lost responses/JSON failures as { user: null, error }.
    // Only recognized password-policy rejections establish a definite no-update outcome.
    const error = record(updated) && record(updated.error) ? updated.error : null
    const policyRejection = error && (error.status === 400 || error.status === 422) && (
      (error.name === 'AuthWeakPasswordError' && error.code === 'weak_password') ||
      (error.name === 'AuthApiError' && (error.code === 'weak_password' || error.code === 'same_password'))
    )
    if (policyRejection && record(updated) && record(updated.data) && updated.data.user === null) return recoveryState('update_rejected', context)
    return recoveryState('unknown', context)
  } catch {
    // Proof may already be consumed; no fallback to a normal session and no automatic replay.
    return updating ? recoveryState('unknown', context) : reject()
  }
}
