'use server'

import {
  getMyPortfolioPublicationStatus,
  setMyPortfolioPublicationOptIn,
} from '@/lib/portfolio-publication.server'
import type {
  OwnerPortfolioPublicationStatusResult,
  SetOwnerPortfolioPublicationResult,
} from '@/lib/portfolio-publication'

/**
 * Server Action to read owner portfolio publication consent status.
 * Thin wrapper around server-only DAL getMyPortfolioPublicationStatus.
 */
export async function getMyPortfolioPublicationStatusAction(
  expectedUserId?: string
): Promise<OwnerPortfolioPublicationStatusResult> {
  return getMyPortfolioPublicationStatus(expectedUserId)
}

/**
 * Server Action to mutate owner portfolio publication opt-in / withdrawal.
 * Thin wrapper around server-only DAL setMyPortfolioPublicationOptIn.
 */
export async function setMyPortfolioPublicationOptInAction(
  targetOptIn: boolean,
  expectedUserId: string
): Promise<SetOwnerPortfolioPublicationResult> {
  return setMyPortfolioPublicationOptIn(targetOptIn, expectedUserId)
}
