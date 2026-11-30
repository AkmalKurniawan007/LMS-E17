'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'
import { getCachedActiveMarketingPrograms, revalidateMarketingCatalog } from '@/lib/marketing-catalog.server'
import { mapBuyerRows, validateOverrideInput, type GrantKind, type OverrideMode, type VideoAccessBuyer } from '@/lib/video-access-buyers'

// ================================================================
// TYPES
// ================================================================

export type MarketingProgram = {
  id: string
  slug: string
  name: string
  short_name: string
  description: string | null
  sessions_count: number
  modules_count: number
  rating: number
  students_count: number
  thumbnail_text: string | null
  is_active: boolean
  is_flagship?: boolean | null
  sort_order: number
  updated_at: string
  lms_program_id: string | null
  tiers?: MarketingProgramTier[]
  curriculum?: MarketingCurriculumItem[]
}

export type MarketingProgramTier = {
  id: string
  program_id: string
  tier_type: 'junior' | 'expert' | 'complete' | 'bootcamp'
  label: string
  price: number
  original_price: number
  is_popular: boolean
  is_active: boolean
  sort_order: number
  features: string[]
  excludes: string[]
}

export type MarketingCurriculumItem = {
  id: string
  program_id: string
  title: string
  description: string | null
  duration: string | null
  video_url: string | null
  preview_video_url: string | null
  sort_order: number
  access_tiers?: string[]
  program_session_id?: string | null
}

// ================================================================
// READ
// ================================================================

export async function getAllMarketingPrograms(): Promise<MarketingProgram[]> {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return []

    // Fresh canonical admin verified. Migrate private read to controlled service client
    // before table SELECT is revoked from authenticated role in the DB patch.
    const serviceClient = createAdminClient()
    const { data, error } = await serviceClient
      .from('marketing_programs')
      .select(`
        *,
        tiers: marketing_program_tiers(* ),
        curriculum: marketing_program_curriculum(*)
      `)
      .order('sort_order', { ascending: true })

    if (error) throw error

    return (data || []).map((p) => ({
      ...p,
      tiers: (p.tiers || []).sort((a: any, b: any) => a.sort_order - b.sort_order),
      curriculum: (p.curriculum || []).sort((a: any, b: any) => a.sort_order - b.sort_order),
    })) as MarketingProgram[]
  } catch (err) {
    console.error('getAllMarketingPrograms error:', err)
    return []
  }
}

export async function getActiveMarketingPrograms(): Promise<MarketingProgram[]> {
  try {
    // Katalog publik di-cache lintas request; lihat src/lib/marketing-catalog.server.ts.
    return await getCachedActiveMarketingPrograms()
  } catch (err) {
    console.error('getActiveMarketingPrograms error:', err)
    return []
  }
}

// ================================================================
// PROGRAM CRUD
// ================================================================

export async function getAllLmsPrograms() {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return []

    const { data, error } = await supabase
      .from('programs')
      .select('id, name')
      .order('name')
    if (error) throw error
    return data || []
  } catch (err) {
    console.error('getAllLmsPrograms error:', err)
    return []
  }
}

export async function createMarketingProgram(data: {
  slug: string
  name: string
  shortName: string
  description?: string
  sessionsCount?: number
  modulesCount?: number
  rating?: number
  studentsCount?: number
  thumbnailText?: string
  sortOrder?: number
}) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }
    const user = auth.user

    const { data: created, error } = await supabase
      .from('marketing_programs')
      .insert({
        slug: data.slug,
        name: data.name,
        short_name: data.shortName,
        description: data.description ?? null,
        sessions_count: data.sessionsCount ?? 0,
        modules_count: data.modulesCount ?? 0,
        rating: data.rating ?? 5.0,
        students_count: data.studentsCount ?? 0,
        thumbnail_text: data.thumbnailText ?? null,
        sort_order: data.sortOrder ?? 0,
        updated_by: user?.id ?? null,
      })
      .select('id')
      .single()

    if (error) return { success: false, error: error.message }

    revalidateMarketingCatalog()
    revalidatePath('/admin/marketing/programs')
    return { success: true, id: created.id }
  } catch (err) {
    console.error('createMarketingProgram error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function updateMarketingProgram(
  programId: string,
  data: Partial<{
    name: string
    shortName: string
    description: string
    sessionsCount: number
    modulesCount: number
    rating: number
    studentsCount: number
    thumbnailText: string
    isActive: boolean
    sortOrder: number
    lmsProgramId: string | null
  }>
) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }
    const user = auth.user

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: user?.id ?? null }
    if (data.name !== undefined) payload.name = data.name
    if (data.shortName !== undefined) payload.short_name = data.shortName
    if (data.description !== undefined) payload.description = data.description
    if (data.sessionsCount !== undefined) payload.sessions_count = data.sessionsCount
    if (data.modulesCount !== undefined) payload.modules_count = data.modulesCount
    if (data.rating !== undefined) payload.rating = data.rating
    if (data.studentsCount !== undefined) payload.students_count = data.studentsCount
    if (data.thumbnailText !== undefined) payload.thumbnail_text = data.thumbnailText
    if (data.isActive !== undefined) payload.is_active = data.isActive
    if (data.sortOrder !== undefined) payload.sort_order = data.sortOrder
    if (data.lmsProgramId !== undefined) payload.lms_program_id = data.lmsProgramId

    const { error } = await supabase
      .from('marketing_programs')
      .update(payload)
      .eq('id', programId)

    if (error) return { success: false, error: error.message }

    revalidateMarketingCatalog()
    revalidatePath('/admin/marketing/programs')
    return { success: true }
  } catch (err) {
    console.error('updateMarketingProgram error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function deleteMarketingProgram(programId: string) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { error } = await supabase
      .from('marketing_programs')
      .delete()
      .eq('id', programId)

    if (error) return { success: false, error: error.message }

    revalidateMarketingCatalog()
    revalidatePath('/admin/marketing/programs')
    return { success: true }
  } catch (err) {
    console.error('deleteMarketingProgram error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

// ================================================================
// TIER CRUD
// ================================================================

export async function upsertMarketingTier(data: {
  programId: string
  tierType: 'junior' | 'expert' | 'complete' | 'bootcamp'
  label: string
  price: number
  originalPrice: number
  isPopular?: boolean
  isActive?: boolean
  sortOrder?: number
  features: string[]
  excludes: string[]
}) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { error } = await supabase
      .from('marketing_program_tiers')
      .upsert({
        program_id: data.programId,
        tier_type: data.tierType,
        label: data.label,
        price: data.price,
        original_price: data.originalPrice,
        is_popular: data.isPopular ?? false,
        is_active: data.isActive ?? true,
        sort_order: data.sortOrder ?? 0,
        features: data.features,
        excludes: data.excludes,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'program_id,tier_type' })

    if (error) return { success: false, error: error.message }

    revalidateMarketingCatalog()
    revalidatePath('/admin/marketing/programs')
    return { success: true }
  } catch (err) {
    console.error('upsertMarketingTier error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

// ================================================================
// CURRICULUM CRUD
// ================================================================

export async function addCurriculumItem(data: {
  programId: string
  title: string
  description?: string
  duration?: string
  videoUrl?: string
  previewVideoUrl?: string
  sortOrder?: number
  accessTiers?: string[]
  programSessionId?: string | null
}) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const insertPayload: Record<string, any> = {
      program_id: data.programId,
      title: data.title,
      description: data.description ?? null,
      duration: data.duration ?? null,
      video_url: data.videoUrl ?? null,
      preview_video_url: data.previewVideoUrl ?? null,
      sort_order: data.sortOrder ?? 0,
      access_tiers: data.accessTiers ?? ['junior', 'expert', 'bootcamp'],
    }
    if (data.programSessionId) {
      insertPayload.program_session_id = data.programSessionId
    }

    const { data: created, error } = await supabase
      .from('marketing_program_curriculum')
      .insert(insertPayload)
      .select('id')
      .single()

    if (error) return { success: false, error: error.message }

    revalidateMarketingCatalog()
    revalidatePath('/admin/marketing/programs')
    return { success: true, id: created.id }
  } catch (err) {
    console.error('addCurriculumItem error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function updateCurriculumItem(
  itemId: string,
  data: Partial<{
    title: string
    description: string
    duration: string
    videoUrl: string
    previewVideoUrl: string
    sortOrder: number
    accessTiers: string[]
    programSessionId: string | null
  }>
) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (data.title !== undefined) payload.title = data.title
    if (data.description !== undefined) payload.description = data.description
    if (data.duration !== undefined) payload.duration = data.duration
    if (data.videoUrl !== undefined) payload.video_url = data.videoUrl
    if (data.previewVideoUrl !== undefined) payload.preview_video_url = data.previewVideoUrl
    if (data.sortOrder !== undefined) payload.sort_order = data.sortOrder
    if (data.accessTiers !== undefined) payload.access_tiers = data.accessTiers
    if (data.programSessionId !== undefined) payload.program_session_id = data.programSessionId

    // Private RETURNING columns are deliberately not readable by any JWT role.
    // Construct the backend client only after fresh canonical admin verification.
    const { data: updatedItem, error } = await createAdminClient()
      .from('marketing_program_curriculum')
      .update(payload)
      .eq('id', itemId)
      .select('id, program_id, program_session_id, title, description, duration, video_url, preview_video_url')
      .single()

    if (error) return { success: false, error: error.message }

    // If linked to a program_session, sync fields back to LMS blueprint as well
    if (updatedItem?.program_session_id) {
      const sessPayload: Record<string, any> = {}
      if (data.title !== undefined) sessPayload.title = data.title
      if (data.description !== undefined) sessPayload.description = data.description
      if (data.duration !== undefined) sessPayload.duration = data.duration
      if (data.videoUrl !== undefined) sessPayload.video_url = data.videoUrl
      if (data.previewVideoUrl !== undefined) sessPayload.preview_video_url = data.previewVideoUrl

      if (Object.keys(sessPayload).length > 0) {
        try {
          await supabase
            .from('program_sessions')
            .update(sessPayload)
            .eq('id', updatedItem.program_session_id)
        } catch {
          // ignore if column doesn't exist yet
        }
      }
    }

    revalidateMarketingCatalog()
    revalidatePath('/admin/marketing/programs')
    return { success: true }
  } catch (err) {
    console.error('updateCurriculumItem error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function deleteCurriculumItem(itemId: string) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { data: deleted, error } = await supabase
      .from('marketing_program_curriculum')
      .delete()
      .eq('id', itemId)
      .select('id')
      .maybeSingle()

    if (error?.code === '23503' && error.message.includes('fk_module_lesson_curriculum_source')) {
      return { success: false, error: 'Lepaskan video dari Modul Paket 1 sebelum menghapus sesi ini.' }
    }
    if (error) return { success: false, error: error.message }
    if (deleted?.id !== itemId) return { success: false, error: 'Sesi tidak ditemukan atau tidak dapat dihapus.' }

    revalidateMarketingCatalog()
    revalidatePath('/admin/marketing/programs')
    return { success: true }
  } catch (err) {
    console.error('deleteCurriculumItem error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

// ================================================================
// CURRICULUM UNIFICATION & SYNCHRONIZATION
// ================================================================

export async function syncMarketingCurriculumWithLms(
  marketingProgramId: string,
  direction: 'pull_from_lms' | 'push_to_lms' = 'pull_from_lms'
) {
  let fallbackWriteAttempted = false
  try {
    if (direction !== 'pull_from_lms' && direction !== 'push_to_lms') {
      return { success: false, error: 'Arah sinkronisasi tidak valid.' }
    }
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    // Controlled service client for private admin curriculum synchronization
    const serviceClient = createAdminClient()

    // 1. Fetch marketing program
    const { data: mp, error: mpErr } = await supabase
      .from('marketing_programs')
      .select('id, name, lms_program_id')
      .eq('id', marketingProgramId)
      .single()

    if (mpErr !== null || !mp || mp.id !== marketingProgramId) {
      return { success: false, error: 'Program marketing tidak ditemukan.' }
    }

    if (!mp.lms_program_id) {
      return {
        success: false,
        error: 'Program marketing ini belum dipetakan ke program LMS (lms_program_id kosong). Silakan pilih Program LMS terlebih dahulu di bagian Informasi Program.'
      }
    }

    const revalidate = () => {
      revalidateMarketingCatalog()
      revalidatePath('/admin/marketing/programs')
      revalidatePath(`/admin/programs/${mp.lms_program_id}`)
    }
    const rpc = await supabase.rpc('sync_curriculum_lms_and_marketing', {
      p_marketing_program_id: marketingProgramId,
      p_direction: direction,
    })
    if (rpc?.error === null && rpc.data?.success === true && rpc.data.direction === direction &&
      Number.isSafeInteger(rpc.data.synced_count) && rpc.data.synced_count >= 0) {
      revalidate()
      return { success: true, syncedCount: rpc.data.synced_count, direction }
    }
    const missingRpc = rpc?.error?.code === 'PGRST202' || (rpc?.error?.code === '42883' &&
      /function\s+(?:public\.)?sync_curriculum_lms_and_marketing\(/i.test(rpc.error.message))
    if (rpc?.data !== null || !missingRpc) {
      return { success: false, error: rpc?.error?.message || rpc?.data?.error || 'Hasil sinkronisasi tidak dapat diverifikasi.' }
    }

    // A missing RPC is the only safe reason to use the non-transactional fallback.
    const rows = <T>(receipt: { data: T[] | null; error: { message: string } | null }, label: string): T[] => {
      if (receipt.error !== null || !Array.isArray(receipt.data)) throw new Error(receipt.error?.message || label)
      return receipt.data
    }
    type SyncWriteRow = { id: string; program_id?: string; program_session_id?: string | null }
    const saved = (receipt: { data: unknown; error: { message: string } | null }, matches: (row: SyncWriteRow) => boolean) => {
      const row = receipt.data as SyncWriteRow | null
      if (receipt.error !== null || !row || typeof row.id !== 'string' || !row.id || !matches(row)) {
        throw new Error(receipt.error?.message || 'Hasil simpan sinkronisasi tidak cocok dengan sesi/program.')
      }
      return row
    }
    if (direction === 'pull_from_lms') {
      const refRows = rows(await serviceClient.from('course_module_lessons')
        .select('program_id,curriculum_source_id').eq('program_id', marketingProgramId), 'Gagal membaca kaitan modul.')
      if (refRows.some(row => row.program_id !== marketingProgramId || (row.curriculum_source_id !== null && typeof row.curriculum_source_id !== 'string'))) {
        throw new Error('Daftar kaitan modul tidak valid.')
      }
      const linked = new Set(refRows.map(row => row.curriculum_source_id))
      const sessionProof = 'id,program_id,program_session_id'

      const lmsSessions = rows(await supabase.from('program_sessions').select('*')
        .eq('program_id', mp.lms_program_id).order('order_number', { ascending: true }), 'Gagal membaca sesi LMS.')
      if (lmsSessions.some(sess => sess.program_id !== mp.lms_program_id || !sess.id)) throw new Error('Daftar sesi LMS tidak cocok dengan program.')
      if (lmsSessions.length === 0) {
        return { success: false, error: 'Program LMS ini belum memiliki sesi kurikulum.' }
      }

      const currList = rows(await serviceClient.from('marketing_program_curriculum').select('*')
        .eq('program_id', marketingProgramId).order('id'), 'Gagal membaca Kurikulum.')
      if (currList.some(c => c.program_id !== marketingProgramId || !c.id ||
        (c.program_session_id !== null && typeof c.program_session_id !== 'string'))) throw new Error('Daftar Kurikulum tidak valid.')
      let count = 0

      for (const sess of lmsSessions) {
        const existing = currList.find(c => c.program_session_id === sess.id) ?? currList.find(c =>
          c.program_session_id === null && c.sort_order === sess.order_number && !linked.has(c.id))
        const matches = (row: SyncWriteRow) =>
          Boolean(row.id) && row.program_id === marketingProgramId && row.program_session_id === sess.id && (!existing || row.id === existing.id)
        fallbackWriteAttempted = true

        if (existing) {
          const updatePayload: Record<string, any> = {
            title: sess.title,
            sort_order: sess.order_number,
            updated_at: new Date().toISOString(),
            program_session_id: sess.id,
          }
          if (sess.description) updatePayload.description = sess.description
          if (sess.duration) updatePayload.duration = sess.duration
          if (sess.video_url) updatePayload.video_url = sess.video_url
          if (sess.preview_video_url) updatePayload.preview_video_url = sess.preview_video_url

          const update = serviceClient.from('marketing_program_curriculum').update(updatePayload)
            .eq('id', existing.id).eq('program_id', marketingProgramId)
          const scoped = existing.program_session_id === null ? update.is('program_session_id', null) : update.eq('program_session_id', existing.program_session_id)
          saved(await scoped.select(sessionProof).single(), matches)
          existing.program_session_id = sess.id
        } else {
          const newRow: Record<string, any> = {
            program_id: marketingProgramId,
            title: sess.title,
            description: sess.description || null,
            duration: sess.duration || '30:00',
            video_url: sess.video_url || null,
            preview_video_url: sess.preview_video_url || null,
            sort_order: sess.order_number,
            access_tiers: ['junior', 'expert', 'bootcamp'],
            program_session_id: sess.id,
          }
          saved(await serviceClient.from('marketing_program_curriculum').insert(newRow).select(sessionProof).single(), matches)
        }
        count++
      }

      // Update sessions_count
      saved(await supabase.from('marketing_programs').update({ sessions_count: lmsSessions.length, updated_at: new Date().toISOString() })
        .eq('id', marketingProgramId).select('id').single(), row => row.id === marketingProgramId)

      revalidate()
      return { success: true, syncedCount: count, direction }
    }
    // Push cannot guarantee an empty slot and atomic binding across multiple HTTP writes.
    return { success: false, error: 'Dorong ke LMS memerlukan RPC sinkronisasi yang aktif. Tidak ada perubahan.' }
  } catch (err: any) {
    const message = err?.message || 'Terjadi kesalahan sinkronisasi.'
    return { success: false, error: fallbackWriteAttempted ? `Sinkronisasi terhenti; sebagian perubahan mungkin sudah tersimpan. ${message}` : message }
  }
}

export async function syncCurriculumToMarketing(lmsProgramId: string) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { data: mp } = await supabase
      .from('marketing_programs')
      .select('id')
      .eq('lms_program_id', lmsProgramId)
      .maybeSingle()

    if (!mp) return { success: false, error: 'Tidak ada program marketing yang terhubung dengan program LMS ini.' }

    return await syncMarketingCurriculumWithLms(mp.id, 'pull_from_lms')
  } catch (err: any) {
    return { success: false, error: err?.message || 'Gagal sinkronisasi ke marketing.' }
  }
}


// ================================================================
// VIDEO ACCESS DURATION (per program + package; NULL = forever)
// Applies to NEW purchases only; the database records the end date when a grant is created.
// ================================================================

export type VideoAccessPackage = 'module' | 'expert' | 'complete'
export type VideoAccessDurations = Record<VideoAccessPackage, number | null>

const VIDEO_ACCESS_PACKAGES: readonly VideoAccessPackage[] = ['module', 'expert', 'complete']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function getVideoAccessDurations(programId: string): Promise<
  { success: true; durations: VideoAccessDurations } | { success: false; error: string }
> {
  try {
    if (typeof programId !== 'string' || !UUID_RE.test(programId)) return { success: false, error: 'Program tidak valid.' }
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { data, error } = await supabase
      .from('video_access_duration_config')
      .select('package, months')
      .eq('program_id', programId)
    if (error || !Array.isArray(data)) return { success: false, error: 'Gagal memuat masa akses video.' }

    const durations: VideoAccessDurations = { module: null, expert: null, complete: null }
    for (const row of data) {
      if (VIDEO_ACCESS_PACKAGES.includes(row?.package) && Number.isInteger(row.months)) durations[row.package as VideoAccessPackage] = row.months
    }
    return { success: true, durations }
  } catch (err) {
    console.error('getVideoAccessDurations error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function setVideoAccessDuration(data: {
  programId: string
  package: VideoAccessPackage
  /** Whole months (1-120). null = "Selamanya". */
  months: number | null
}) {
  try {
    if (typeof data?.programId !== 'string' || !UUID_RE.test(data.programId)) return { success: false, error: 'Program tidak valid.' }
    if (!VIDEO_ACCESS_PACKAGES.includes(data.package)) return { success: false, error: 'Paket tidak valid.' }
    if (data.months !== null && (typeof data.months !== 'number' || !Number.isInteger(data.months) || data.months < 1 || data.months > 120)) {
      return { success: false, error: 'Masa akses harus bilangan bulat 1-120 bulan, atau kosong untuk selamanya.' }
    }

    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    // Session client on purpose: the table is admin-only under RLS, so the database enforces this as well.
    const { error } = await supabase
      .from('video_access_duration_config')
      .upsert({ program_id: data.programId, package: data.package, months: data.months }, { onConflict: 'program_id,package' })
    if (error) return { success: false, error: 'Gagal menyimpan masa akses video.' }

    revalidatePath('/admin/marketing/programs')
    return { success: true }
  } catch (err) {
    console.error('setVideoAccessDuration error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

// ================================================================
// PER-BUYER VIDEO ACCESS (admin override; the database RPCs are the authority)
// ================================================================
// The RPCs verify the persisted admin role again, check the grant belongs to the program, upsert ONE expiry row and write an audit row.
// Payment and grant rows are never touched. Readers read the expiry table, so an override applies on the buyer's next request.

export async function getVideoAccessBuyers(programId: string): Promise<
  { success: true; buyers: VideoAccessBuyer[] } | { success: false; error: string }
> {
  try {
    if (typeof programId !== 'string' || !UUID_RE.test(programId)) return { success: false, error: 'Program tidak valid.' }
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { data, error } = await supabase.rpc('admin_list_video_access_buyers_v1', { p_program_id: programId })
    if (error || !Array.isArray(data)) return { success: false, error: 'Gagal memuat daftar akses pembeli.' }
    return { success: true, buyers: mapBuyerRows(data, new Date()) }
  } catch (err) {
    console.error('getVideoAccessBuyers error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function setBuyerVideoAccess(input: {
  programId: string
  grantKind: GrantKind
  grantId: string
  mode: OverrideMode
  /** Whole months (1-120) for the month modes; null for "Selamanya". */
  months: number | null
}): Promise<{ success: true; expiresAt: string | null } | { success: false; error: string }> {
  try {
    const parsed = validateOverrideInput(input)
    if (!parsed.ok) return { success: false, error: parsed.error }
    const v = parsed.value

    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { data, error } = await supabase.rpc('admin_set_video_access_expiry_v1', {
      p_program_id: v.programId,
      p_grant_kind: v.grantKind,
      p_grant_id: v.grantId,
      p_mode: v.mode,
      p_months: v.months,
    })
    if (error) {
      if (error.code === 'P0002') return { success: false, error: 'Akses pembeli tidak ditemukan untuk program ini.' }
      if (error.code === '42501') return { success: false, error: 'Tindakan ini hanya dapat dilakukan oleh admin.' }
      return { success: false, error: 'Gagal menyimpan masa akses pembeli.' }
    }

    revalidatePath('/admin/marketing/programs')
    const expiresAt = data && typeof data === 'object' && typeof (data as { expires_at?: unknown }).expires_at === 'string' ? (data as { expires_at: string }).expires_at : null
    return { success: true, expiresAt }
  } catch (err) {
    console.error('setBuyerVideoAccess error:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}
