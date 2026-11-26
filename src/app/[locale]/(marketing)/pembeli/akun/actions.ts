'use server'

import { updateBuyerProfile, getBuyerProfile, syncOwnProfileEmail } from '@/lib/marketing-account.server'
import type { UpdateBuyerProfileInput, BuyerProfileActionResult } from '@/lib/marketing-account'

export async function handleUpdateProfile(input: UpdateBuyerProfileInput): Promise<BuyerProfileActionResult> {
  return updateBuyerProfile(input)
}

export async function handleGetProfile() {
  return getBuyerProfile()
}

export async function handleSyncEmail() {
  return syncOwnProfileEmail()
}
