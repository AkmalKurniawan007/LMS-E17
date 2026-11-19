'use server'

import { completePasswordRecovery } from '@/lib/password-recovery.server'
import {
  getRecoveryContext, recoveryFormContext, recoveryState, singleRecoveryString,
  validRecoveryPassword, validRecoveryProof,
} from '@/lib/password-recovery'

export async function updatePassword(_prevState: unknown, formData: FormData) {
  if (!(formData instanceof FormData)) return recoveryState('validation_error', getRecoveryContext())
  const context = recoveryFormContext(formData)
  if (!context) return recoveryState('validation_error', getRecoveryContext())
  const proof = singleRecoveryString(formData, 'token_hash')
  if (!validRecoveryProof(proof)) return recoveryState('invalid_proof', context)
  const password = singleRecoveryString(formData, 'password')
  const confirmation = singleRecoveryString(formData, 'confirmPassword')
  if (!validRecoveryPassword(password) || password !== confirmation) return recoveryState('validation_error', context)
  return completePasswordRecovery(proof, password, context)
}
