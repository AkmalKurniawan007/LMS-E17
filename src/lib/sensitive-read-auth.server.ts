import 'server-only'
import { createClient } from '@/utils/supabase/server'
import type { User, SupabaseClient } from '@supabase/supabase-js'

export type CanonicalSensitiveRole = 'admin' | 'mentor'

export interface SensitiveAuthSuccess {
  ok: true
  sessionClient: SupabaseClient
  user: User
  userId: string
  role: CanonicalSensitiveRole
}

export interface SensitiveAuthFailure {
  ok: false
  error: string
  status: 401 | 403
}

export type SensitiveAuthResult = SensitiveAuthSuccess | SensitiveAuthFailure

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isStrictUuid(id: unknown): id is string {
  return typeof id === 'string' && id.length === 36 && UUID_REGEX.test(id)
}

const ALLOWED_CANONICAL_ROLES: ReadonlySet<CanonicalSensitiveRole> = new Set(['admin', 'mentor'])

/**
 * Memverifikasi otorisasi pembaca data sensitif secara ketat (fail-closed).
 *
 * Aturan Otorisasi:
 * 1. Otentikasi fresh via sessionClient.auth.getUser(); error harus secara eksplisit bernilai null.
 * 2. User ID harus berupa UUID kanonikal 36 karakter yang valid.
 * 3. Mengambil role secara otoritatif langsung dari tabel public.users menggunakan SESSION client
 *    (mematuhi database RLS, BUKAN user_metadata atau input yang dapat dipalsukan).
 * 4. Error query tabel users harus secara eksplisit bernilai null (menolak error+data).
 * 5. Data profil pengguna harus non-null object dengan id yang persis cocok dengan session ID.
 * 6. Hanya peran kanonikal ('admin', 'mentor') yang diizinkan; menolak alias ('superadmin', 'super_admin').
 * 7. Tidak memakai cache auth lintas-permintaan (per-call fresh check).
 */
export async function verifySensitiveReadAuth(
  allowedRoles: CanonicalSensitiveRole[],
  sessionClient?: SupabaseClient
): Promise<SensitiveAuthResult> {
  try {
    if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) {
      return {
        ok: false,
        error: 'Forbidden: Konfigurasi peran otorisasi tidak valid.',
        status: 403,
      }
    }

    for (const role of allowedRoles) {
      if (!ALLOWED_CANONICAL_ROLES.has(role)) {
        return {
          ok: false,
          error: 'Forbidden: Peran otorisasi kanonikal tidak dikenali.',
          status: 403,
        }
      }
    }

    let client = sessionClient
    if (!client) {
      client = await createClient()
    }

    if (!client || typeof client.auth?.getUser !== 'function') {
      return {
        ok: false,
        error: 'Unauthorized: Sesi klien tidak tersedia.',
        status: 401,
      }
    }

    const authResponse = await client.auth.getUser()
    if (!authResponse || typeof authResponse !== 'object') {
      return {
        ok: false,
        error: 'Unauthorized: Respons otentikasi tidak valid.',
        status: 401,
      }
    }

    if (authResponse.error !== null) {
      return {
        ok: false,
        error: 'Unauthorized: Sesi tidak ditemukan atau kedaluwarsa. Silakan login terlebih dahulu.',
        status: 401,
      }
    }

    const user = authResponse.data?.user
    if (!user || typeof user !== 'object' || Array.isArray(user)) {
      return {
        ok: false,
        error: 'Unauthorized: Data pengguna tidak ditemukan dalam sesi.',
        status: 401,
      }
    }

    const userId = user.id
    if (typeof userId !== 'string' || !isStrictUuid(userId)) {
      return {
        ok: false,
        error: 'Unauthorized: Format pengenal pengguna tidak sah.',
        status: 401,
      }
    }

    const userQuery = await client
      .from('users')
      .select('id, role')
      .eq('id', userId)
      .maybeSingle()

    if (!userQuery || typeof userQuery !== 'object') {
      return {
        ok: false,
        error: 'Forbidden: Gagal membaca data peran pengguna.',
        status: 403,
      }
    }

    if (userQuery.error !== null) {
      return {
        ok: false,
        error: 'Forbidden: Gagal memverifikasi hak akses pengguna.',
        status: 403,
      }
    }

    const userData = userQuery.data
    if (!userData || typeof userData !== 'object' || Array.isArray(userData)) {
      return {
        ok: false,
        error: 'Forbidden: Profil otoritatif pengguna tidak ditemukan.',
        status: 403,
      }
    }

    if (userData.id !== userId) {
      return {
        ok: false,
        error: 'Forbidden: Anomali identitas akun pengguna terdeteksi.',
        status: 403,
      }
    }

    const rawRole = userData.role
    if (typeof rawRole !== 'string' || !ALLOWED_CANONICAL_ROLES.has(rawRole as CanonicalSensitiveRole)) {
      return {
        ok: false,
        error: 'Forbidden: Tindakan ini memerlukan peran kanonikal yang sah.',
        status: 403,
      }
    }

    const canonicalRole = rawRole as CanonicalSensitiveRole
    if (!allowedRoles.includes(canonicalRole)) {
      return {
        ok: false,
        error: 'Forbidden: Anda tidak memiliki hak akses untuk membaca sumber data ini.',
        status: 403,
      }
    }

    return {
      ok: true,
      sessionClient: client,
      user,
      userId,
      role: canonicalRole,
    }
  } catch {
    return {
      ok: false,
      error: 'Forbidden: Terjadi kesalahan saat memvalidasi otorisasi pembacaan data.',
      status: 403,
    }
  }
}

/**
 * Verifikasi khusus untuk pembacaan data tingkat admin (misalnya audit log).
 */
export async function verifyAdminSensitiveRead(
  sessionClient?: SupabaseClient
): Promise<SensitiveAuthResult> {
  return verifySensitiveReadAuth(['admin'], sessionClient)
}

/**
 * Verifikasi untuk pembacaan data yang diizinkan untuk admin atau mentor (misalnya kuis).
 */
export async function verifyAdminOrMentorSensitiveRead(
  sessionClient?: SupabaseClient
): Promise<SensitiveAuthResult> {
  return verifySensitiveReadAuth(['admin', 'mentor'], sessionClient)
}
