import 'server-only'
import { createClient } from '@/utils/supabase/server'
import { isEnrollmentTier } from '@/lib/access-tier'

/**
 * Cek apakah string role termasuk role admin.
 * Memakai string role yang sudah ada di codebase ('admin', 'superadmin', 'super_admin').
 * Tidak menambah varian string role baru.
 */
export function isAdminRole(role: string | null | undefined): boolean {
  if (!role) return false
  return role === 'admin' || role === 'superadmin' || role === 'super_admin'
}

/**
 * Cek apakah string role adalah mentor.
 */
export function isMentorRole(role: string | null | undefined): boolean {
  return role === 'mentor'
}

/**
 * Helper tunggal server-only untuk memverifikasi login dan role pengguna dari public.users.
 */
export async function getAuthenticatedUserWithRole() {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) {
    return { user: null, role: null, isAdmin: false, isMentor: false }
  }

  const { data: userData, error: userError } = await supabase
    .from('users')
    .select('role')
    .eq('id', user.id)
    .single()

  if (userError || !userData) {
    return { user, role: null, isAdmin: false, isMentor: false }
  }

  const role = userData.role
  return {
    user,
    role,
    isAdmin: isAdminRole(role),
    isMentor: isMentorRole(role),
  }
}

/**
 * Memastikan user yang terdaftar dalam batch pembelajaran memiliki role 'siswa'
 * di tabel public.users jika sebelumnya bernilai NULL.
 *
 * Aturan Keamanan Fail-Closed:
 * - HANYA dipromosikan jika user memiliki enrollment aktif yang memiliki tier kanonikal valid
 *   ('expert', 'complete', 'bootcamp'). Enrollment NULL atau tier tidak dikenal TIDAK mempromosikan role.
 * - Tidak memakai limit(1) sebelum memfilter tier valid, agar campuran (NULL + valid) tetap dipromosikan.
 * - Melakukan conditional UPDATE dengan klausa .is('role', null) untuk menghindari menimpa role staf konkruen.
 * - Memeriksa hasil update / error secara ketat; tidak mengembalikan 'siswa' palsu jika update gagal.
 */
export async function syncUserRoleIfEnrolled(userId: string): Promise<string | null> {
  try {
    const { createAdminClient } = await import('@/utils/supabase/admin')
    const adminClient = createAdminClient()
    const { data: userData, error: userError } = await adminClient
      .from('users')
      .select('role')
      .eq('id', userId)
      .maybeSingle()

    if (userError || !userData) return null

    // Jika user sudah memiliki role (admin, mentor, siswa), pertahankan dan jangan ditimpa
    if (userData.role) return userData.role

    // Ambil semua enrollment aktif milik user (jangan limit(1) sebelum validasi tier)
    const { data: activeEnrollments, error: enrollError } = await adminClient
      .from('enrollments')
      .select('id, tier, status')
      .eq('user_id', userId)
      .eq('status', 'aktif')

    if (enrollError || !activeEnrollments || activeEnrollments.length === 0) {
      return null
    }

    // Pastikan terdapat setidaknya satu enrollment aktif dengan tier kanonikal valid
    const hasValidEnrollment = activeEnrollments.some((en: any) => isEnrollmentTier(en.tier))
    if (!hasValidEnrollment) {
      // Seluruh enrollment bernilai NULL atau tidak sah; tahan promosi peran
      return null
    }

    // Lakukan conditional update hanya jika role saat ini masih NULL
    const { data: updated, error: updateError } = await adminClient
      .from('users')
      .update({ role: 'siswa' })
      .eq('id', userId)
      .is('role', null)
      .select('role')

    if (updateError) {
      console.error('Error updating role in syncUserRoleIfEnrolled:', updateError)
      return null
    }

    if (updated && updated.length > 0) {
      return 'siswa'
    }

    // Jika 0 baris terupdate, periksa apakah role telah diisi oleh operasi konkruen
    const { data: recheckUser, error: recheckError } = await adminClient
      .from('users')
      .select('role')
      .eq('id', userId)
      .maybeSingle()

    if (recheckError) {
      console.error('Error rechecking user role in syncUserRoleIfEnrolled:', recheckError)
      return null
    }

    return recheckUser?.role ?? null
  } catch (err) {
    console.error('Error syncUserRoleIfEnrolled:', err)
    return null
  }
}
