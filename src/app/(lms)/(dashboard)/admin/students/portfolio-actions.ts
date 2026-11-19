'use server'

import {
  getAdminPortfolioTargetStatus,
  setAdminPortfolioSuspension,
} from '@/lib/portfolio-moderation.server'
import type {
  AdminPortfolioTargetStatusResult,
  SetAdminPortfolioModerationResult,
} from '@/lib/portfolio-moderation'

/**
 * Server Action to read target student's portfolio moderation status.
 * Thin wrapper delegating to server-only Data Access Layer.
 */
export async function getAdminPortfolioTargetStatusAction(
  targetUserId: string,
  expectedAdminId?: string
): Promise<AdminPortfolioTargetStatusResult> {
  return getAdminPortfolioTargetStatus(targetUserId, expectedAdminId)
}

/**
 * Server Action to suspend or unsuspend target student's portfolio publication.
 * Thin wrapper delegating to server-only Data Access Layer.
 */
export async function setAdminPortfolioSuspensionAction(
  targetUserId: string,
  pSuspended: boolean,
  expectedAdminId: string
): Promise<SetAdminPortfolioModerationResult> {
  return setAdminPortfolioSuspension(targetUserId, pSuspended, expectedAdminId)
}
