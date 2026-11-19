import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { createClient } from '@/utils/supabase/server'
import { effectiveEnrollmentTier } from './enrollment-authority.server'
import { Tier, Capability, TIER_RANK, hasCapability, isEnrollmentTier, EnrollmentTier } from './access-tier'

export interface RequireCapabilityResult {
  tier: Tier
  enrollmentId: string | null
}

/**
 * Server-side guard untuk Server Actions / Route Handlers.
 * Memeriksa hak akses kapabilitas berdasarkan enrollment aktif atau video_access user.
 *
 * Kebijakan Keamanan Fail-Closed:
 * - Tier kanonikal untuk kelas LMS adalah enrollments.tier yang sah ('expert', 'complete', 'bootcamp').
 * - Baris legacy dengan tier NULL harus menunggu verifikasi admin; tidak diinfer dari checkout/video/default.
 * - Jika batchId spesifik diberikan: HANYA enrollment aktif pada batch tersebut milik user yang dicek.
 *   Tier batch lain atau video independen TIDAK BOLEH membuka akses ke batch ini.
 * - Jika batchId null: ambil tier dengan TIER_RANK tertinggi dari SEMUA enrollment aktif milik user
 *   yang memiliki tier kanonikal valid. Baris NULL/invalid diabaikan.
 * - Jika tidak ada enrollment aktif valid: cek video_access aktif dan belum kedaluwarsa.
 *   Jika ada, diset ke tier 'junior' (hanya memiliki kapabilitas video_materi).
 * - Semua kueri database yang menghasilkan error langsung fail closed (DATABASE_QUERY_ERROR).
 * - Jika !hasCapability(activeTier, cap) -> throw Error("FORBIDDEN_TIER_ACCESS").
 */
export async function requireCapability(
  userId: string,
  batchId: string | null,
  cap: Capability
): Promise<RequireCapabilityResult> {
  if (!userId) {
    throw new Error('UNAUTHORIZED_NO_USER')
  }

  const session = await createClient()
  const auth = await session.auth.getUser()
  if (auth?.error !== null || auth.data?.user?.id !== userId) throw new Error('UNAUTHORIZED_NO_USER')
  const reader = { userId, client: session }
  const supabaseAdmin = createAdminClient()

  let activeTier: Tier | null = null
  let matchedEnrollmentId: string | null = null

  if (batchId) {
    // 1. Jika batchId spesifik diberikan, cari enrollment aktif pada batch tersebut milik user SAJA
    const { data: enrollment, error } = await supabaseAdmin
      .from('enrollments')
      .select('id, user_id, batch_id, tier, status, checkout_order_id, batches!inner(program_id)')
      .eq('user_id', userId)
      .eq('batch_id', batchId)
      .eq('status', 'aktif')
      .maybeSingle()

    if (error) {
      console.error('requireCapability enrollment query error:', error)
      throw new Error(`DATABASE_QUERY_ERROR: ${error.message}`)
    }

    // Enrollment harus ada, status aktif, dan tier kanonikal valid ('expert' | 'complete' | 'bootcamp')
    // Baris NULL, junior, atau nilai tidak valid ditolak fail-closed
    if (!enrollment || !isEnrollmentTier(enrollment.tier)) {
      throw new Error('UNAUTHORIZED_NO_ACCESS')
    }

    const batch = Array.isArray(enrollment.batches) ? enrollment.batches[0] : enrollment.batches
    activeTier = await effectiveEnrollmentTier(supabaseAdmin, enrollment, userId, batch?.program_id, reader)
    matchedEnrollmentId = activeTier ? enrollment.id : null
  } else {
    // 2. Jika batchId null, kueri semua enrollment aktif milik user
    const { data: enrollments, error } = await supabaseAdmin
      .from('enrollments')
      .select('id, user_id, batch_id, tier, status, checkout_order_id, batches!inner(program_id)')
      .eq('user_id', userId)
      .eq('status', 'aktif')

    if (error) {
      console.error('requireCapability all enrollments query error:', error)
      throw new Error(`DATABASE_QUERY_ERROR: ${error.message}`)
    }

    if (enrollments && enrollments.length > 0) {
      // Filter hanya kandidat dengan tier kanonikal valid (abaikan NULL, junior, invalid)
      const validCandidates: { id: string; tier: EnrollmentTier; rank: number }[] = []

      for (const enr of enrollments) {
        const batch = Array.isArray(enr.batches) ? enr.batches[0] : enr.batches
        const tier = await effectiveEnrollmentTier(supabaseAdmin, enr, userId, batch?.program_id, reader)
        if (tier) validCandidates.push({ id: enr.id, tier, rank: TIER_RANK[tier] })
      }

      if (validCandidates.length > 0) {
        // Urutkan berdasarkan rank tertinggi
        validCandidates.sort((a, b) => b.rank - a.rank)
        activeTier = validCandidates[0].tier
        matchedEnrollmentId = validCandidates[0].id
      }
    }

    // 3. Jika tidak ditemukan enrollment aktif valid, periksa video_access aktif dan belum kedaluwarsa
    if (!activeTier) {
      const { data: videoAccessList, error: vaError } = await supabaseAdmin
        .from('video_access')
        .select('id, is_active, expires_at')
        .eq('user_id', userId)
        .eq('is_active', true)

      if (vaError) {
        console.error('requireCapability video_access query error:', vaError)
        throw new Error(`DATABASE_QUERY_ERROR: ${vaError.message}`)
      }

      if (videoAccessList && videoAccessList.length > 0) {
        const validVa = videoAccessList.find((va: any) => {
          if (!va.expires_at) return true
          const expDate = new Date(va.expires_at)
          return expDate.toString() !== 'Invalid Date' && expDate > new Date()
        })

        if (validVa) {
          // Akses video mandiri hanya memberikan hak tier 'junior' (video_materi)
          activeTier = 'junior'
          matchedEnrollmentId = null
        }
      }
    }
  }

  // 4. Jika tetap tidak memiliki akses apa pun -> tolak (unauthorized)
  if (!activeTier) {
    throw new Error('UNAUTHORIZED_NO_ACCESS')
  }

  // 5. Periksa apakah tier memiliki capability yang diminta
  if (!hasCapability(activeTier, cap)) {
    throw new Error('FORBIDDEN_TIER_ACCESS')
  }

  return {
    tier: activeTier,
    enrollmentId: matchedEnrollmentId,
  }
}
