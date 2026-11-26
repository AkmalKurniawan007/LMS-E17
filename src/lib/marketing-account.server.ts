/**
 * src/lib/marketing-account.server.ts
 * Server-side Authenticated Actions for Buyer Account Management
 * 
 * Strict boundary guarantees:
 * - Scoped strictly to session authenticated user (auth.uid())
 * - Denies arbitrary caller user ID
 * - Ignores and rejects role, email, password, and admin fields
 * - Never references nonexistent `updated_at` column in public.users
 * - Returns structured receipt DTO
 */

import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'
import type { AccountAuthInfo, BuyerProfileDTO, UpdateBuyerProfileInput, BuyerProfileActionResult } from './marketing-account'

const PHONE_REGEX = /^[\d\s+\-()]{6,25}$/

/**
 * Fetches the authenticated buyer's own profile.
 * Fails closed if session is absent or database query returns error.
 */
export async function getBuyerProfile(): Promise<BuyerProfileDTO | null> {
  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    if (authError || !authData?.user) {
      return null
    }

    const user = authData.user

    // Explicit projection of existing public.users columns (NO updated_at)
    const { data, error } = await supabase
      .from('users')
      .select('id, email, full_name, role, phone, domicile, institution, created_at, avatar_url, username, tagline, bio, portfolio_status')
      .eq('id', user.id)
      .single()

    if (error || !data) {
      return null
    }

    return {
      id: data.id,
      email: data.email || user.email || '',
      full_name: data.full_name || null,
      role: data.role || null,
      phone: data.phone || null,
      domicile: data.domicile || null,
      institution: data.institution || null,
      created_at: data.created_at || null,
      avatar_url: data.avatar_url || null,
      username: data.username || null,
      tagline: data.tagline || null,
      bio: data.bio || null,
      portfolio_status: typeof data.portfolio_status === 'boolean' ? data.portfolio_status : null,
    }
  } catch (err) {
    console.error('getBuyerProfile exception:', err)
    return null
  }
}

/**
 * Updates basic buyer profile information (full_name, phone, domicile, institution).
 * Guarded against privilege escalation and arbitrary ID injection.
 */
export async function updateBuyerProfile(
  rawInput: UpdateBuyerProfileInput
): Promise<BuyerProfileActionResult> {
  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    if (authError || !authData?.user) {
      return {
        success: false,
        error: 'Sesi Anda tidak valid atau telah berakhir. Silakan masuk kembali.',
      }
    }

    const callerId = authData.user.id

    // 1. Validate full_name
    const fullName = typeof rawInput?.full_name === 'string' ? rawInput.full_name.trim() : ''
    if (!fullName || fullName.length < 1 || fullName.length > 100) {
      return {
        success: false,
        error: 'Nama lengkap wajib diisi (1 - 100 karakter).',
      }
    }

    // 2. Validate phone
    let phone: string | null = null
    if (rawInput.phone !== undefined && rawInput.phone !== null) {
      const trimmedPhone = String(rawInput.phone).trim()
      if (trimmedPhone.length > 0) {
        if (!PHONE_REGEX.test(trimmedPhone)) {
          return {
            success: false,
            error: 'Nomor telepon tidak valid. Gunakan format angka standar (6 - 25 karakter).',
          }
        }
        phone = trimmedPhone
      }
    }

    // 3. Validate domicile
    let domicile: string | null = null
    if (rawInput.domicile !== undefined && rawInput.domicile !== null) {
      const trimmedDomicile = String(rawInput.domicile).trim()
      if (trimmedDomicile.length > 100) {
        return {
          success: false,
          error: 'Domisili tidak boleh melebihi 100 karakter.',
        }
      }
      domicile = trimmedDomicile.length > 0 ? trimmedDomicile : null
    }

    // 4. Validate institution
    let institution: string | null = null
    if (rawInput.institution !== undefined && rawInput.institution !== null) {
      const trimmedInstitution = String(rawInput.institution).trim()
      if (trimmedInstitution.length > 100) {
        return {
          success: false,
          error: 'Nama institusi tidak boleh melebihi 100 karakter.',
        }
      }
      institution = trimmedInstitution.length > 0 ? trimmedInstitution : null
    }

    // 5. Execute UPDATE: only touches safe allowed columns, strictly bounded to callerId
    const updatePayload = {
      full_name: fullName,
      phone,
      domicile,
      institution,
    }

    const { data, error } = await supabase
      .from('users')
      .update(updatePayload)
      .eq('id', callerId)
      .select('id, email, full_name, role, phone, domicile, institution, created_at')
      .single()

    if (error) {
      console.error('updateBuyerProfile database error:', error)
      return {
        success: false,
        error: error.message || 'Gagal menyimpan perubahan profil.',
      }
    }

    if (!data) {
      return {
        success: false,
        error: 'Pembaruan profil tidak menghasilkan data yang tersimpan.',
      }
    }

    try {
      revalidatePath('/pembeli/akun')
      revalidatePath('/pembeli/kelas-saya')
    } catch {
      // Ignore cache revalidation errors in non-Next runtime/tests
    }

    return {
      success: true,
      receipt: {
        id: data.id,
        email: data.email || authData.user.email || '',
        full_name: data.full_name,
        role: data.role || null,
        phone: data.phone || null,
        domicile: data.domicile || null,
        institution: data.institution || null,
        updated_fields: ['full_name', 'phone', 'domicile', 'institution'],
        timestamp: new Date().toISOString(),
      },
    }
  } catch (err: any) {
    console.error('updateBuyerProfile exception:', err)
    return {
      success: false,
      error: err?.message || 'Terjadi kesalahan sistem saat memperbarui profil.',
    }
  }
}

/** Auth-side facts for the account page (email, pending change, sign-in methods). */
export async function getAccountAuthInfo(): Promise<AccountAuthInfo | null> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.auth.getUser()
    const user = data?.user
    if (error || !user || !user.email) return null
    const providers = Array.isArray(user.app_metadata?.providers)
      ? (user.app_metadata.providers as unknown[]).filter((p): p is string => typeof p === 'string')
      : []
    const identities = Array.isArray(user.identities) ? user.identities.map((i) => i.provider) : []
    const has = (provider: string) => providers.includes(provider) || identities.includes(provider)
    return {
      userId: user.id,
      email: user.email,
      pendingEmail: typeof user.new_email === 'string' && user.new_email ? user.new_email : null,
      hasPasswordLogin: has('email'),
      hasGoogleLogin: has('google'),
    }
  } catch {
    return null
  }
}

/**
 * After a verified email change, copies the Auth email into the caller's own
 * public.users row (admin lists and receipts read it from there). The value comes
 * from supabase.auth.getUser(), never from the client.
 */
export async function syncOwnProfileEmail(): Promise<{ success: boolean; email?: string }> {
  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()
    const user = authData?.user
    if (authError || !user || !user.email) return { success: false }

    const { data, error } = await supabase
      .from('users')
      .update({ email: user.email })
      .eq('id', user.id)
      .select('id, email')
      .single()
    if (error || !data || data.email !== user.email) return { success: false }

    try {
      revalidatePath('/pembeli/akun')
    } catch {
      // Ignore cache revalidation errors in non-Next runtime/tests
    }
    return { success: true, email: user.email }
  } catch {
    return { success: false }
  }
}
