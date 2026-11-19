import 'server-only'
import { createClient } from '@/utils/supabase/server'
import type { User, SupabaseClient } from '@supabase/supabase-js'

export type MarketingAdminAuthSuccess = {
  ok: true
  user: User
  client: SupabaseClient
}

export type MarketingAdminAuthFailure = {
  ok: false
  error: string
  status: 401 | 403
}

export type MarketingAdminAuthResult = MarketingAdminAuthSuccess | MarketingAdminAuthFailure

/**
 * Verifikasi otorisasi admin untuk Server Actions marketing.
 * 
 * Aturan keamanan:
 * 1. Menggunakan session client (createClient()) untuk auth.getUser().
 * 2. Memeriksa keberadaan user dan kegagalan auth (fail closed).
 * 3. Membaca peran otoritatif langsung dari tabel public.users menggunakan SESSION client
 *    (mematuhi RLS database, BUKAN user_metadata yang dapat dimanipulasi).
 * 4. Memastikan public.users.role === 'admin'. Snapshot enum hanya 'admin', 'mentor', 'siswa'.
 * 5. Menolak jika error query, data user tidak ditemukan, atau role !== 'admin' (fail closed).
 * 6. Tidak menyimpan cache auth antar-permintaan/pengguna (no shared per-request caching).
 */
export async function verifyMarketingAdmin(
  sessionClient?: SupabaseClient
): Promise<MarketingAdminAuthResult> {
  try {
    const client = sessionClient ?? (await createClient())
    const {
      data: { user },
      error: authError,
    } = await client.auth.getUser()

    if (authError || !user) {
      return {
        ok: false,
        error: 'Unauthorized: Sesi tidak ditemukan atau kedaluwarsa. Silakan login terlebih dahulu.',
        status: 401,
      }
    }

    // Ambil role secara otoritatif dari public.users menggunakan SESSION client
    const { data: userData, error: roleError } = await client
      .from('users')
      .select('role')
      .eq('id', user.id)
      .single()

    if (roleError || !userData) {
      return {
        ok: false,
        error: 'Forbidden: Gagal memverifikasi hak akses pengguna.',
        status: 403,
      }
    }

    if (userData.role !== 'admin') {
      return {
        ok: false,
        error: 'Forbidden: Tindakan ini hanya dapat diakses oleh admin.',
        status: 403,
      }
    }

    return {
      ok: true,
      user,
      client,
    }
  } catch (err) {
    console.error('verifyMarketingAdmin exception:', err)
    return {
      ok: false,
      error: 'Terjadi kesalahan server saat memvalidasi hak akses admin.',
      status: 403,
    }
  }
}

/**
 * Helper yang melempar exception jika user bukan admin.
 * Cocok untuk server actions yang menggunakan pola throw.
 */
export async function requireMarketingAdmin(
  sessionClient?: SupabaseClient
): Promise<{ user: User; client: SupabaseClient }> {
  const result = await verifyMarketingAdmin(sessionClient)
  if (!result.ok) {
    throw new Error(result.error)
  }
  return { user: result.user, client: result.client }
}
