/**
 * src/lib/marketing-auth-flow.server.ts
 * Session-bound Profile Completion DAL for Marketing Auth
 *
 * CRITICAL PRODUCTION RULING:
 * Production triggers (on_auth_user_created, on_marketing_signup) and role guards
 * conflict with buyer role=NULL authority. Under this deliverable, missing profiles
 * fail safely with PROFILE_UNAVAILABLE pending separate operator DB remediation.
 * DO NOT invoke ensure_marketing_profile here; existing canonical profile is read-only.
 */

import 'server-only'
import { createClient } from '@/utils/supabase/server'
import { isAuthReceiptValid, isProfileReceiptValid } from '@/lib/marketing-auth-flow'
import type { LmsUserRole } from '@/lib/lms-auth-redirect'

export type ProfileCompletionResult =
  | { ok: true; userId: string; role: LmsUserRole }
  | { ok: false; code: 'UNAUTHENTICATED' | 'PROFILE_UNAVAILABLE'; message: string }

/**
 * Checks existing canonical profile binding for the authenticated session.
 * Read-only check; does NOT invoke ensure_marketing_profile or mutate user role.
 * Catches all thrown failures and returns typed failure receipts.
 */
export async function completeMarketingProfile(): Promise<ProfileCompletionResult> {
  let userId: string

  try {
    const supabase = await createClient()

    // 1. Strict auth.getUser receipt check
    const userRes = await supabase.auth.getUser()
    const user = userRes?.data?.user

    if (!isAuthReceiptValid(userRes) || !user || !user.id) {
      return {
        ok: false,
        code: 'UNAUTHENTICATED',
        message: 'Sesi autentikasi tidak ditemukan. Silakan login kembali.',
      }
    }

    userId = user.id

    // 2. Read own canonical profile from public.users
    try {
      const profileRes = await supabase
        .from('users')
        .select('id, role')
        .eq('id', userId)
        .maybeSingle()

      if (!isProfileReceiptValid(profileRes, userId)) {
        return {
          ok: false,
          code: 'PROFILE_UNAVAILABLE',
          message: 'Profil akun belum tersedia di database. Silakan coba beberapa saat lagi atau hubungi admin.',
        }
      }

      // Canonical profile exists and identity/role validated
      return {
        ok: true,
        userId,
        role: profileRes.data.role,
      }
    } catch {
      return {
        ok: false,
        code: 'PROFILE_UNAVAILABLE',
        message: 'Terjadi kegagalan komunikasi saat membaca profil akun.',
      }
    }
  } catch {
    return {
      ok: false,
      code: 'UNAUTHENTICATED',
      message: 'Terjadi kegagalan komunikasi dengan server autentikasi.',
    }
  }
}
