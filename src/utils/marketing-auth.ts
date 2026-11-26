import { createClient } from "@/utils/supabase/server"
import { isEnrollmentTier } from "@/lib/access-tier"

export type PurchasedProgramInfo = {
  programId: string
  tier: string
  source: 'enrollment' | 'video_access' | 'checkout_order'
  lmsProgramId?: string | null
  expiresAt?: string | null
}

export type MarketingSession = {
  isLoggedIn: boolean
  userId: string | null
  purchasedProgramId: string | undefined
  purchasedTier: string | undefined
  purchasedProgramIds: string[]
  purchasedPrograms: PurchasedProgramInfo[]
  role: string | null
  hasLmsAccess: boolean
}

export async function getMarketingSession(): Promise<MarketingSession> {
  let isLoggedIn = false
  let userId: string | null = null
  let purchasedProgramId: string | undefined = undefined
  let purchasedTier: string | undefined = undefined
  const purchasedPrograms: PurchasedProgramInfo[] = []
  const purchasedProgramIdsSet = new Set<string>()
  let role: string | null = null
  let hasLmsAccess = false

  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    // Tolak jika ada authError walaupun user object ada (fail closed)
    if (authError || !authData?.user) {
      return {
        isLoggedIn: false,
        userId: null,
        purchasedProgramId: undefined,
        purchasedTier: undefined,
        purchasedProgramIds: [],
        purchasedPrograms: [],
        role: null,
        hasLmsAccess: false
      }
    }

    const user = authData.user
    isLoggedIn = true
    userId = user.id

    // Lima bacaan berikut tidak saling bergantung, jadi dijalankan paralel
    // (sebelumnya berurutan: 5 kali bolak-balik ke database per halaman).
    const [
      { data: userData, error: userError },
      { data: enrollments, error: enError },
      { data: videoAccessList, error: vaError },
      { data: confirmedOrders, error: coError },
      { data: mpList, error: mpError },
    ] = await Promise.all([
      supabase
        .from('users')
        .select('role')
        .eq('id', user.id)
        .single(),
      supabase
        .from("enrollments")
        .select("id, tier, batch_id, batches(id, program_id, programs(id, name))")
        .eq("user_id", user.id)
        .eq("status", "aktif"),
      supabase
        .from("video_access")
        .select("program_id, tier, expires_at")
        .eq("user_id", user.id)
        .eq("is_active", true),
      supabase
        .from("checkout_orders")
        .select("program_id, tier_type")
        .eq("user_id", user.id)
        .in("status", ["confirmed", "paid"]),
      supabase
        .from("marketing_programs")
        .select("id, slug, lms_program_id"),
    ])

    if (!userError && userData) {
      role = userData.role
    }

    // Role staf diverifikasi dari database profil
    if (role === 'admin' || role === 'mentor') {
      hasLmsAccess = true
    }

    // 1. Enrollments aktif di LMS milik pengguna
    if (!enError && enrollments && enrollments.length > 0) {
      enrollments.forEach((en: any) => {
        // HANYA enrollment dengan tier kanonikal valid ('expert', 'complete', 'bootcamp')
        // Enrollment NULL atau tier tidak dikenal TIDAK BOLEH masuk purchasedPrograms atau memberi hasLmsAccess
        if (!isEnrollmentTier(en.tier)) {
          return
        }

        hasLmsAccess = true
        const batch = Array.isArray(en.batches) ? en.batches[0] : en.batches
        const progId = batch?.program_id || batch?.programs?.id
        if (progId) {
          purchasedPrograms.push({
            programId: progId,
            tier: en.tier,
            source: 'enrollment',
            lmsProgramId: progId
          })
          purchasedProgramIdsSet.add(progId)
        }
      })
    }

    // 2. SEMUA video_access aktif dan belum kedaluwarsa
    if (!vaError && videoAccessList && videoAccessList.length > 0) {
      videoAccessList.forEach((va) => {
        const isNotExpired = !va.expires_at || (new Date(va.expires_at).toString() !== 'Invalid Date' && new Date(va.expires_at) > new Date())
        if (isNotExpired && va.program_id) {
          purchasedPrograms.push({
            programId: va.program_id,
            tier: va.tier || 'junior',
            source: 'video_access',
            expiresAt: va.expires_at
          })
          purchasedProgramIdsSet.add(va.program_id)
        }
      })
    }

    // 3. Pesanan yang berstatus confirmed atau paid
    if (!coError && confirmedOrders && confirmedOrders.length > 0) {
      confirmedOrders.forEach((co) => {
        if (co.program_id) {
          purchasedPrograms.push({
            programId: co.program_id,
            tier: co.tier_type || 'junior',
            source: 'checkout_order'
          })
          purchasedProgramIdsSet.add(co.program_id)
        }
      })
    }

    // 4. Sinkronkan dengan pemetaan marketing_programs (slug <-> id <-> lms_program_id)
    if (!mpError && mpList && mpList.length > 0) {
      mpList.forEach((mp) => {
        const match = purchasedProgramIdsSet.has(mp.id) ||
                      (mp.slug && purchasedProgramIdsSet.has(mp.slug)) ||
                      (mp.lms_program_id && purchasedProgramIdsSet.has(mp.lms_program_id))

        if (match) {
          purchasedProgramIdsSet.add(mp.id)
          if (mp.slug) purchasedProgramIdsSet.add(mp.slug)
          if (mp.lms_program_id) purchasedProgramIdsSet.add(mp.lms_program_id)
        }
      })
    }

    // Tetapkan default program pertama untuk backward compatibility
    if (purchasedPrograms.length > 0) {
      purchasedProgramId = purchasedPrograms[0].programId
      purchasedTier = purchasedPrograms[0].tier
    }
  } catch (error) {
    console.error("Error fetching user session in marketing:", error)
  }

  const purchasedProgramIds = Array.from(purchasedProgramIdsSet)

  return { 
    isLoggedIn, 
    userId, 
    purchasedProgramId, 
    purchasedTier, 
    purchasedProgramIds,
    purchasedPrograms,
    role, 
    hasLmsAccess 
  }
}

/**
 * Memeriksa secara spesifik apakah user memiliki hak akses ke program tertentu.
 * Menghindari bug di mana akses LMS satu program membuka seluruh program lain.
 */
export async function checkProgramAccess(
  userId: string,
  program: { id: string; slug?: string | null; lms_program_id?: string | null },
  role?: string | null
): Promise<boolean> {
  if (!userId) return false

  // 1. Admin dan Mentor memiliki hak akses ke program
  if (role === 'admin' || role === 'mentor') {
    return true
  }

  try {
    const supabase = await createClient()

    const candidateIds = [program.id]
    if (program.slug) candidateIds.push(program.slug)
    if (program.lms_program_id) candidateIds.push(program.lms_program_id)

    // 2. Periksa video_access yang aktif dan belum kedaluwarsa
    const { data: vaList, error: vaErr } = await supabase
      .from('video_access')
      .select('id, expires_at')
      .eq('user_id', userId)
      .eq('is_active', true)
      .in('program_id', candidateIds)

    if (!vaErr && vaList && vaList.length > 0) {
      const hasValidVa = vaList.some((va) => {
        if (!va.expires_at) return true
        const exp = new Date(va.expires_at)
        return exp.toString() !== 'Invalid Date' && exp > new Date()
      })
      if (hasValidVa) return true
    }

    // 3. Periksa pesanan checkout_orders yang sudah lunas / dikonfirmasi
    const { data: coList, error: coErr } = await supabase
      .from('checkout_orders')
      .select('id')
      .eq('user_id', userId)
      .in('status', ['confirmed', 'paid'])
      .in('program_id', candidateIds)
      .limit(1)

    if (!coErr && coList && coList.length > 0) {
      return true
    }

    // 4. Periksa enrollments LMS aktif jika program ini dipetakan ke program LMS
    if (program.lms_program_id) {
      const { data: enList, error: enErr } = await supabase
        .from('enrollments')
        .select(`
          id,
          tier,
          status,
          batch_id,
          batches (
            id,
            program_id
          )
        `)
        .eq('user_id', userId)
        .eq('status', 'aktif')

      if (!enErr && enList && enList.length > 0) {
        const hasMatchingEnrollment = enList.some((en: any) => {
          // Hanya baris dengan tier kanonikal valid yang memberi hak program
          if (!isEnrollmentTier(en.tier)) return false
          const batch = Array.isArray(en.batches) ? en.batches[0] : en.batches
          return batch?.program_id === program.lms_program_id
        })
        if (hasMatchingEnrollment) return true
      }
    }
  } catch (err) {
    console.error('Error in checkProgramAccess:', err)
  }

  return false
}
