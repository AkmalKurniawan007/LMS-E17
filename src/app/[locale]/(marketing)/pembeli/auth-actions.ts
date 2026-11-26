'use server'

/**
 * src/app/[locale]/(marketing)/pembeli/auth-actions.ts
 * Thin use-server actions for marketing profile completion.
 * Exports async actions only.
 */

import { completeMarketingProfile, type ProfileCompletionResult } from '@/lib/marketing-auth-flow.server'
import { recordVerifiedSignupLead, type SignupLeadResult } from '@/lib/marketing-signup-lead.server'

export async function completeMarketingProfileAction(): Promise<ProfileCompletionResult> {
  return completeMarketingProfile()
}

/** Best effort: records the verified, newly created account as a web_register lead. */
export async function recordSignupLeadAction(): Promise<SignupLeadResult> {
  return recordVerifiedSignupLead()
}
