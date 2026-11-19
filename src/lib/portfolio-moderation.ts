import {
  isStrictUuid,
  normalizePublicPortfolioUsername,
  validateConsentRow,
  type ConsentEvaluationResult,
} from './public-portfolio'

export type AdminPortfolioModerationState = 'allowed' | 'suspended' | 'legacy_blocked'

export interface AdminPortfolioTargetDTO {
  actorId: string
  userId: string
  username: string | null
  moderationState: AdminPortfolioModerationState
  ownerOptIn: boolean
}

export type AdminPortfolioTargetStatusResult =
  | { state: 'success'; data: AdminPortfolioTargetDTO }
  | { state: 'unauthenticated' }
  | { state: 'unauthorized' }
  | { state: 'not_found' }
  | { state: 'unavailable' }

export interface AdminPortfolioModerationReceipt {
  userId: string
  suspended: boolean
  changed: boolean
}

export type SetAdminPortfolioModerationResult =
  | { success: true; receipt: AdminPortfolioModerationReceipt }
  | {
      success: false
      error: string
      code?: 'UNAUTHENTICATED' | 'UNAUTHORIZED' | 'ACCOUNT_MISMATCH' | 'NOT_FOUND' | 'UNCERTAIN' | 'FAILED'
    }

export function isBoolean(val: unknown): val is boolean {
  return typeof val === 'boolean'
}

export {
  isStrictUuid,
  normalizePublicPortfolioUsername,
  validateConsentRow,
  type ConsentEvaluationResult,
}
