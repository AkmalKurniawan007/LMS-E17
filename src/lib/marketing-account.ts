/**
 * src/lib/marketing-account.ts
 * Types and Shared DTOs for Buyer Account Management
 */

export interface BuyerProfileDTO {
  id: string
  email: string
  full_name: string | null
  role: string | null
  phone: string | null
  domicile: string | null
  institution: string | null
  created_at: string | null
  avatar_url: string | null
  username: string | null
  tagline: string | null
  bio: string | null
  portfolio_status: boolean | null
}

export interface UpdateBuyerProfileInput {
  full_name: string
  phone?: string | null
  domicile?: string | null
  institution?: string | null
}

export interface BuyerProfileUpdateReceipt {
  id: string
  email: string
  full_name: string
  role: string | null
  phone: string | null
  domicile: string | null
  institution: string | null
  updated_fields: string[]
  timestamp: string
}

export interface BuyerProfileActionResult {
  success: boolean
  error?: string
  receipt?: BuyerProfileUpdateReceipt
}

/** Login facts for the account page; read from Supabase Auth, never from the form. */
export interface AccountAuthInfo {
  userId: string
  email: string
  /** Address waiting for email-change verification, if any. */
  pendingEmail: string | null
  /** Has an email+password identity (can confirm the current password). */
  hasPasswordLogin: boolean
  hasGoogleLogin: boolean
}
