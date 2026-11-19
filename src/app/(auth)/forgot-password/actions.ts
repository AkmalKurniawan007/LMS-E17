'use server'

import { requestPasswordRecovery } from '@/lib/password-recovery.server'
import { getRecoveryContext, recoveryFormContext, recoveryState, singleRecoveryString } from '@/lib/password-recovery'

export async function resetPassword(_prevState: unknown, formData: FormData) {
  if (!(formData instanceof FormData)) return recoveryState('validation_error', getRecoveryContext())
  const context = recoveryFormContext(formData)
  if (!context) return recoveryState('validation_error', getRecoveryContext())
  return requestPasswordRecovery(singleRecoveryString(formData, 'email'), context)
}
