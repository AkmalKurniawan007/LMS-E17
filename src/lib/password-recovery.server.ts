import 'server-only'
import { createClient } from '@/utils/supabase/server'
import { isAuthReceiptValid, isSignInReceiptValid } from '@/lib/marketing-auth-flow'
import {
  configuredRecoveryOrigin, getRecoveryContext, recoveryState,
  validRecoveryEmail, validRecoveryPassword, validRecoveryProof,
  type RecoveryContextInput, type RecoveryState,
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
  const redirect = new URL('/update-password', origin)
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

/** Explicit POST only. A cookie session, PKCE code, or client type flag is NOT recovery authority. */
export async function completePasswordRecovery(proof: unknown, newPassword: unknown, input: RecoveryContextInput = {}): Promise<RecoveryState> {
  const context = getRecoveryContext(input)
  if (!validRecoveryProof(proof)) return recoveryState('invalid_proof', context)
  if (!validRecoveryPassword(newPassword)) return recoveryState('validation_error', context)
  let updating = false
  try {
    const supabase = await createClient()
    const verified: unknown = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: proof })
    if (!isSignInReceiptValid(verified)) return recoveryState('invalid_proof', context)
    const id = verified.data.user.id
    const fresh: unknown = await supabase.auth.getUser()
    if (userId(fresh) !== id) return recoveryState('invalid_proof', context)

    updating = true
    const updated: unknown = await supabase.auth.updateUser({ password: newPassword })
    if (userId(updated) === id) return recoveryState('updated', context)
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
    return recoveryState(updating ? 'unknown' : 'invalid_proof', context)
  }
}
