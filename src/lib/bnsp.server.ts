import 'server-only'
import { createAdminClient } from '@/utils/supabase/admin'
import { createClient } from '@/utils/supabase/server'
import { getAuthenticatedUserWithRole } from './auth.server'
import { Tier, isEnrollmentTier, hasCapability } from './access-tier'

export interface BnspBatchOption {
  id: string
  name: string
}

/**
 * Helper server-only untuk memastikan record bnsp_progress ada untuk enrollment tertentu.
 * DILARANG diekspor dari file 'use server' demi keamanan server action.
 *
 * Persyaratan Keamanan:
 * - Enrollment harus berstatus aktif.
 * - Tier enrollment harus merupakan tier kanonikal valid ('complete' atau 'bootcamp')
 *   yang memiliki hak kapabilitas 'bnsp_exam'.
 * - Enrollment dengan tier NULL, junior, expert, atau non-aktif DITOLAK sebelum membaca/menulis bnsp_progress.
 * - Data progress lama tidak pernah dihapus.
 */
export async function ensureBnspProgress(enrollmentId: string): Promise<string | null> {
  if (!enrollmentId) {
    throw new Error('UNAUTHORIZED_NO_ACCESS: Enrollment ID wajib diberikan.')
  }

  const supabaseAdmin = createAdminClient()

  // 1. Verifikasi kelayakan enrollment (status aktif & tier kanonikal BNSP-eligible)
  const { data: enrollment, error: enError } = await supabaseAdmin
    .from('enrollments')
    .select('id, tier, status')
    .eq('id', enrollmentId)
    .maybeSingle()

  if (enError) {
    console.error('Error fetching enrollment in ensureBnspProgress:', enError)
    throw new Error(`DATABASE_QUERY_ERROR: ${enError.message}`)
  }

  if (!enrollment || enrollment.status !== 'aktif') {
    throw new Error('FORBIDDEN_BNSP_INACTIVE: Enrollment siswa tidak aktif atau tidak ditemukan.')
  }

  const tier = enrollment.tier as Tier
  if (!isEnrollmentTier(tier) || !hasCapability(tier, 'bnsp_exam')) {
    throw new Error('FORBIDDEN_BNSP_TIER: Tier enrollment tidak memenuhi syarat evaluasi BNSP.')
  }

  // 2. Cek apakah sudah ada record progress untuk enrollment ini
  const { data: existing, error: existingError } = await supabaseAdmin
    .from('bnsp_progress')
    .select('id')
    .eq('enrollment_id', enrollmentId)
    .maybeSingle()

  if (existingError) {
    console.error('Error fetching existing bnsp_progress:', existingError)
    throw new Error(`DATABASE_QUERY_ERROR: ${existingError.message}`)
  }

  if (existing) {
    return existing.id
  }

  // 3. Jika belum ada, buat baru
  const { data: inserted, error } = await supabaseAdmin
    .from('bnsp_progress')
    .insert({
      enrollment_id: enrollmentId,
    })
    .select('id')
    .maybeSingle()

  // Abaikan error duplicate key jika terjadi race condition (PostgreSQL code 23505)
  if (error && error.code !== '23505') {
    console.error('Error in ensureBnspProgress:', error)
    throw new Error(`Gagal menginisialisasi progress BNSP: ${error.message}`)
  }

  return inserted?.id ?? null
}

/**
 * Fetch daftar batch untuk Admin (Server-only query).
 * Memverifikasi login + role admin SEBELUM query.
 */
export async function getAdminBnspBatches(): Promise<BnspBatchOption[]> {
  const { user, isAdmin } = await getAuthenticatedUserWithRole()
  if (!user || !isAdmin) {
    throw new Error('FORBIDDEN_NOT_ADMIN: Hanya admin yang dapat mengakses daftar batch penilaian BNSP.')
  }

  const supabase = await createClient()
  const { data: batches, error } = await supabase
    .from('batches')
    .select('id, name')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[getAdminBnspBatches] Error fetching batches:', error)
    return []
  }

  return batches || []
}

/**
 * Fetch daftar batch untuk Mentor (Server-only query).
 * Memverifikasi login + role mentor SEBELUM query, hanya batch miliknya via batch_mentors.
 */
export async function getMentorBnspBatches(): Promise<BnspBatchOption[]> {
  const { user, isMentor } = await getAuthenticatedUserWithRole()
  if (!user || !isMentor) {
    throw new Error('FORBIDDEN_NOT_MENTOR: Hanya mentor yang dapat mengakses batch penilaian BNSP.')
  }

  const supabase = await createClient()
  const { data: mentorBatches, error } = await supabase
    .from('batch_mentors')
    .select(`
      batch_id,
      batches ( id, name, created_at )
    `)
    .eq('mentor_id', user.id)

  if (error) {
    console.error('[getMentorBnspBatches] Error fetching mentor batches:', error)
    return []
  }

  if (!mentorBatches) return []

  return mentorBatches
    .map((mb: any) => mb.batches)
    .filter(Boolean)
    .map((b: any) => ({ id: b.id, name: b.name }))
}
