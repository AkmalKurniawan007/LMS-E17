'use server'

import { beginPasswordRecovery, completePasswordRecovery } from '@/lib/password-recovery.server'
import { getRecoveryContext, recoveryFormContext, recoveryState, singleRecoveryString } from '@/lib/password-recovery'

export async function verifyRecoveryLink(_prevState: unknown, formData: FormData) {
  const context = formData instanceof FormData ? recoveryFormContext(formData) : null
  if (!context) return recoveryState('invalid_proof', getRecoveryContext())
  return beginPasswordRecovery(singleRecoveryString(formData, 'token_hash'), context)
}

export async function updatePassword(_prevState: unknown, formData: FormData) {
  if (!(formData instanceof FormData)) return recoveryState('validation_error', getRecoveryContext())
  const context = recoveryFormContext(formData)
  if (!context) return recoveryState('validation_error', getRecoveryContext())
  const password = singleRecoveryString(formData, 'password')
  const confirmation = singleRecoveryString(formData, 'confirmPassword')
  return completePasswordRecovery(password === confirmation ? password : null, context)
}
