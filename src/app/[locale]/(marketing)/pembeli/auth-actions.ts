'use server'

/**
 * src/app/[locale]/(marketing)/pembeli/auth-actions.ts
 * Thin use-server actions for marketing profile completion.
 * Exports async actions only.
 */

import { completeMarketingProfile, type ProfileCompletionResult } from '@/lib/marketing-auth-flow.server'

export async function completeMarketingProfileAction(): Promise<ProfileCompletionResult> {
  return completeMarketingProfile()
}
