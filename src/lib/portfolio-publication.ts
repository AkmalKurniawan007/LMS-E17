import {
  isStrictUuid,
  normalizePublicPortfolioUsername,
  validateConsentRow,
  type ConsentEvaluationResult,
} from './public-portfolio'

export interface OwnerPortfolioPublicationStatusDTO {
  userId: string
  username: string | null
  ownerOptIn: boolean
  moderationAllowed: boolean
}

export type OwnerPortfolioPublicationStatusResult =
  | { state: 'success'; data: OwnerPortfolioPublicationStatusDTO }
  | { state: 'unauthenticated' }
  | { state: 'unavailable' }

export interface OwnerPortfolioPublicationReceipt {
  userId: string
  ownerOptIn: boolean
  changed: boolean
}

export type SetOwnerPortfolioPublicationResult =
  | { success: true; receipt: OwnerPortfolioPublicationReceipt }
  | {
      success: false
      error: string
      code?: 'UNAUTHENTICATED' | 'ACCOUNT_MISMATCH' | 'MODERATION_BLOCKED' | 'UNCERTAIN' | 'FAILED'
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
