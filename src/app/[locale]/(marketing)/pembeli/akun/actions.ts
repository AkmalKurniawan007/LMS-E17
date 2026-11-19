'use server'

import { updateBuyerProfile, getBuyerProfile } from '@/lib/marketing-account.server'
import type { UpdateBuyerProfileInput, BuyerProfileActionResult } from '@/lib/marketing-account'

export async function handleUpdateProfile(input: UpdateBuyerProfileInput): Promise<BuyerProfileActionResult> {
  return updateBuyerProfile(input)
}

export async function handleGetProfile() {
  return getBuyerProfile()
}
