'use server'

/**
 * Marketing password recovery by email code.
 * The request reuses the shared recovery sender (same Reset Password email as the LMS,
 * whose template carries both the link and the {{ .Token }} code). The code itself is
 * verified in the browser with supabase.auth.verifyOtp({ type: 'recovery' }).
 */
import { requestPasswordRecovery } from '@/lib/password-recovery.server'
import type { RecoveryStatus } from '@/lib/password-recovery'

export async function requestRecoveryCodeAction(email: unknown, next: unknown, locale: unknown): Promise<{ status: RecoveryStatus }> {
  const state = await requestPasswordRecovery(email, {
    context: 'marketing',
    next: typeof next === 'string' ? next : null,
    locale: locale === 'en' ? 'en' : 'id',
  })
  return { status: state.status }
}
