import 'server-only'

import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import {
  isValidUuid,
  normalizeUuid,
  calculateModuleQuote,
  MODULE_COMMERCE_BOUNDS,
  type SafePublicModuleDTO,
  type SafePublicLessonDTO,
  type ModuleQuote,
  type AuthorizedLessonVideoDTO,
} from './module-commerce'
import { getAuthorizedLearnerLessonVideo } from './marketing-learning.server'
import { earliestLimit, isExpired, loadGrantExpiries, videoAccessExpiredMessage } from './video-access-expiry'

// ============================================================================
// RESULT ENVELOPES & INTERNAL HELPERS
// ============================================================================

export type ServerActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: 400 | 401 | 403 | 404 | 500 }

/**
 * Validates strict database response envelope.
 * Fails closed if 'error' property is missing or not null, or 'data' is missing.
 */
function checkStrictDbEnvelope<T>(res: unknown): { ok: true; data: T } | { ok: false; error: string } {
  if (!res || typeof res !== 'object') {
    return { ok: false, error: 'Respons database tidak valid' }
  }
  if (!('error' in res)) {
    return { ok: false, error: 'Field error tidak ditemukan dalam respons database' }
  }
  if ((res as any).error !== null) {
    const err = (res as any).error
    return { ok: false, error: typeof err === 'string' ? err : err.message || 'Kesalahan database' }
  }
  if (!('data' in res)) {
    return { ok: false, error: 'Field data tidak ditemukan dalam respons database' }
  }
  return { ok: true, data: (res as any).data as T }
}

/**
 * Checks whether an expiration field indicates lifetime (null) or a valid future timestamp.
 * Empty string (''), 0, false, undefined, or invalid dates NEVER grant lifetime.
 */
function isLifetimeOrUnexpired(expiresAt: unknown, now: Date): boolean {
  if (expiresAt === null) {
    return true // Explicit null represents perpetual / lifetime access
  }
  if (typeof expiresAt !== 'string' || expiresAt.trim() === '') {
    return false // Empty string or non-string timestamp is invalid
  }
  const exp = new Date(expiresAt)
  if (isNaN(exp.getTime())) {
    return false
  }
  return exp > now
}

// ============================================================================
// PUBLIC SAFE CATALOG PROJECTION
// ============================================================================

/**
 * Fetches the safe public catalog projection for a marketing program's modules.
 * 
 * SECURITY BOUNDARY:
 * - Uses late createAdminClient() for safe projection because new catalog tables
 *   have admin-only RLS policies in the draft schema (unprivileged session client
 *   would receive 0 rows).
 * - Omits private video_url completely from the projection.
 * - Filters strictly by is_published = true.
 */
export async function getPublicModuleCatalog(
  programId: string
): Promise<ServerActionResult<SafePublicModuleDTO[]>> {
  try {
    if (!isValidUuid(programId)) {
      return { ok: false, error: 'Program ID tidak valid', status: 400 }
    }
    const cleanProgramId = normalizeUuid(programId, 'Program ID')

    // Controlled service client projection for catalog metadata
    const serviceClient = createAdminClient()

    // 1. Verify program exists and is published
    const progRes = await serviceClient
      .from('marketing_programs')
      .select('id, is_active')
      .eq('id', cleanProgramId)
      .maybeSingle()

    const progEnvelope = checkStrictDbEnvelope<{ id: string; is_active: boolean } | null>(progRes)
    if (!progEnvelope.ok) {
      return { ok: false, error: 'Gagal memverifikasi program', status: 500 }
    }
    if (!progEnvelope.data || progEnvelope.data.is_active !== true) {
      return { ok: false, error: 'Program tidak ditemukan atau belum aktif', status: 404 }
    }

    // 2. Fetch published modules for this program
    const modRes = await serviceClient
      .from('course_modules')
      .select('id, program_id, title, description, price_idr, sort_order, is_published')
      .eq('program_id', cleanProgramId)
      .eq('is_published', true)
      .order('sort_order', { ascending: true })

    const modEnvelope = checkStrictDbEnvelope<Array<any>>(modRes)
    if (!modEnvelope.ok) {
      return { ok: false, error: 'Gagal memuat modul program', status: 500 }
    }

    const moduleRows = modEnvelope.data || []
    if (moduleRows.length === 0) {
      return { ok: true, data: [] }
    }

    const moduleIds = moduleRows.map((m: any) => m.id)

    // 3. Fetch published lessons for these modules (SAFE FIELDS ONLY - strictly NO video_url!)
    const lesRes = await serviceClient
      .from('course_module_lessons')
      .select('id, program_id, module_id, title, description, sort_order, is_published')
      .in('module_id', moduleIds)
      .eq('program_id', cleanProgramId)
      .eq('is_published', true)
      .order('sort_order', { ascending: true })

    const lesEnvelope = checkStrictDbEnvelope<Array<any>>(lesRes)
    if (!lesEnvelope.ok) {
      return { ok: false, error: 'Gagal memuat pelajaran modul', status: 500 }
    }

    // Group lessons by module_id
    const lessonsByModule = new Map<string, SafePublicLessonDTO[]>()
    for (const les of (lesEnvelope.data || [])) {
      const existing = lessonsByModule.get(les.module_id) || []
      existing.push({
        id: les.id,
        program_id: les.program_id,
        module_id: les.module_id,
        title: les.title,
        description: les.description || null,
        sort_order: les.sort_order,
        is_published: les.is_published,
      })
      lessonsByModule.set(les.module_id, existing)
    }

    // Assemble safe public DTO
    const result: SafePublicModuleDTO[] = moduleRows.map((m: any) => ({
      id: m.id,
      program_id: m.program_id,
      title: m.title,
      description: m.description || null,
      price_idr: m.price_idr,
      sort_order: m.sort_order,
      is_published: m.is_published,
      lessons: lessonsByModule.get(m.id) || [],
    }))

    return { ok: true, data: result }
  } catch (err: any) {
    return { ok: false, error: err.message || 'Kesalahan internal server', status: 500 }
  }
}

// ============================================================================
// OWNERSHIP & ACCESS VERIFICATION
// ============================================================================

export interface UserModuleOwnershipData {
  programId: string
  ownedModuleIds: string[]
  hasFullProgramAccess: boolean
  isAdmin: boolean
}

/**
 * Checks a user's authoritative ownership of course modules within a program.
 * 
 * Verifies:
 * 1. Admin status: Admins possess administrative preview rights.
 * 2. Legacy video_access: Active, unexpired full-program purchase grants access to all modules.
 * 3. Module grants: Active, unexpired grants tied to confirmed/paid checkout_orders.
 */
export async function getUserModuleOwnership(
  programId: string,
  verifiedUser?: { id: string }
): Promise<ServerActionResult<UserModuleOwnershipData>> {
  try {
    if (!isValidUuid(programId)) {
      return { ok: false, error: 'Program ID tidak valid', status: 400 }
    }
    const cleanProgramId = normalizeUuid(programId, 'Program ID')

    let cleanUserId: string
    if (verifiedUser?.id && isValidUuid(verifiedUser.id)) {
      cleanUserId = normalizeUuid(verifiedUser.id, 'User ID')
    } else {
      const sessionSupabase = await createClient()
      const authRes = await sessionSupabase.auth.getUser()
      if (
        !authRes ||
        typeof authRes !== 'object' ||
        !('error' in authRes) ||
        authRes.error !== null ||
        !authRes.data?.user?.id ||
        !isValidUuid(authRes.data.user.id)
      ) {
        return { ok: false, error: 'Unauthorized: Sesi tidak ditemukan atau kedaluwarsa', status: 401 }
      }
      cleanUserId = normalizeUuid(authRes.data.user.id, 'User ID')
    }

    const serviceClient = createAdminClient()

    // 1. Role verification directly from public.users (never user_metadata)
    const userRes = await serviceClient
      .from('users')
      .select('id, role')
      .eq('id', cleanUserId)
      .maybeSingle()

    const userEnvelope = checkStrictDbEnvelope<{ id: string; role: string | null } | null>(userRes)
    if (!userEnvelope.ok) {
      return { ok: false, error: 'Gagal memverifikasi profil pengguna (fail closed)', status: 403 }
    }

    const userData = userEnvelope.data
    if (!userData || userData.id !== cleanUserId) {
      return { ok: false, error: 'Profil pengguna tidak ditemukan dalam basis data', status: 403 }
    }

    const isAdmin = userData.role === 'admin'

    // 2. Check legacy full-program video_access for this user and program
    const legacyVaRes = await serviceClient
      .from('video_access')
      .select('id, user_id, program_id, tier, is_active, expires_at')
      .eq('user_id', cleanUserId)
      .eq('program_id', cleanProgramId)
      .eq('is_active', true)

    const vaEnvelope = checkStrictDbEnvelope<Array<any>>(legacyVaRes)
    if (!vaEnvelope.ok) {
      return { ok: false, error: 'Gagal memeriksa akses video historis', status: 500 }
    }

    const now = new Date()
    const hasValidLegacyVa = (vaEnvelope.data || []).some((va: any) => {
      if (va.is_active !== true) return false
      if (va.user_id !== cleanUserId) return false
      if (typeof va.program_id !== 'string' || va.program_id.trim().toLowerCase() !== cleanProgramId) return false
      return isLifetimeOrUnexpired(va.expires_at, now)
    })

    if (hasValidLegacyVa || isAdmin) {
      // Archive module availability rule: archival of a module must not revoke ownership
      // for users with legitimate program-wide video access or administrators.
      const allModsRes = await serviceClient
        .from('course_modules')
        .select('id')
        .eq('program_id', cleanProgramId)

      const allModsEnvelope = checkStrictDbEnvelope<Array<{ id: string }>>(allModsRes)
      if (!allModsEnvelope.ok) {
        return { ok: false, error: 'Gagal memuat daftar modul program', status: 500 }
      }

      const ownedIds = (allModsEnvelope.data || []).map((m: any) => m.id.toLowerCase())
      return {
        ok: true,
        data: {
          programId: cleanProgramId,
          ownedModuleIds: ownedIds,
          hasFullProgramAccess: true,
          isAdmin,
        },
      }
    }

    // 3. Check active module_access_grants for this user & program
    const grantsRes = await serviceClient
      .from('module_access_grants')
      .select('id, user_id, program_id, module_id, checkout_order_id, is_active, expires_at')
      .eq('user_id', cleanUserId)
      .eq('program_id', cleanProgramId)
      .eq('is_active', true)

    const grantsEnvelope = checkStrictDbEnvelope<Array<any>>(grantsRes)
    if (!grantsEnvelope.ok) {
      return { ok: false, error: 'Gagal memeriksa hak akses modul', status: 500 }
    }

    const verifiedOwnedModuleIds = new Set<string>()

    if (grantsEnvelope.data && grantsEnvelope.data.length > 0) {
      for (const grant of grantsEnvelope.data) {
        if (grant.is_active !== true) continue
        if (grant.user_id !== cleanUserId) continue
        if (grant.program_id !== cleanProgramId) continue

        if (!isLifetimeOrUnexpired(grant.expires_at, now)) {
          continue // Expired or malformed expiry
        }

        // Parent order binding verification
        const orderRes = await serviceClient
          .from('checkout_orders')
          .select('id, user_id, program_id, status')
          .eq('id', grant.checkout_order_id)
          .maybeSingle()

        const orderEnvelope = checkStrictDbEnvelope<{ id: string; user_id: string; program_id: string; status: string } | null>(orderRes)
        if (!orderEnvelope.ok) {
          // Parent order lookup DB error must fail closed (Probe 9)
          return { ok: false, error: 'Gagal memverifikasi status pesanan untuk hak akses modul', status: 500 }
        }

        const order = orderEnvelope.data
        if (!order) continue
        if (order.user_id !== cleanUserId) continue

        const orderProg = typeof order.program_id === 'string' ? order.program_id.trim().toLowerCase() : ''
        if (orderProg !== cleanProgramId) continue

        if (order.status !== 'confirmed' && order.status !== 'paid') continue

        verifiedOwnedModuleIds.add(grant.module_id.toLowerCase())
      }
    }

    return {
      ok: true,
      data: {
        programId: cleanProgramId,
        ownedModuleIds: Array.from(verifiedOwnedModuleIds),
        hasFullProgramAccess: false,
        isAdmin: false,
      },
    }
  } catch (err: any) {
    return { ok: false, error: err.message || 'Kesalahan internal server', status: 500 }
  }
}

// ============================================================================
// AUTHORITATIVE MODULE QUOTE
// ============================================================================

/**
 * Generates an authoritative module commerce quote on the server.
 * 
 * Prevalidates module IDs before queries.
 * Re-reads catalog prices and user ownership fresh from the database.
 */
export async function getAuthoritativeModuleQuote({
  programId,
  moduleIds,
}: {
  programId: string
  moduleIds: string[]
}): Promise<ServerActionResult<ModuleQuote>> {
  try {
    // Validate moduleIds shape before ANY database query
    if (!Array.isArray(moduleIds)) {
      return { ok: false, error: 'Pilihan modul harus berupa daftar (array)', status: 400 }
    }
    if (moduleIds.length === 0) {
      return { ok: false, error: 'Pilihan modul tidak boleh kosong', status: 400 }
    }
    if (moduleIds.length > MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT) {
      return {
        ok: false,
        error: `Jumlah modul yang dipilih melebihi batas maksimum (${MODULE_COMMERCE_BOUNDS.MAX_SELECTION_COUNT})`,
        status: 400,
      }
    }
    if (!isValidUuid(programId)) {
      return { ok: false, error: 'Program ID tidak valid', status: 400 }
    }
    const cleanProgramId = normalizeUuid(programId, 'Program ID')

    // Pre-validate each module ID format and duplicate detection BEFORE DB query
    const seen = new Set<string>()
    for (let i = 0; i < moduleIds.length; i++) {
      const raw = moduleIds[i]
      if (!isValidUuid(raw)) {
        return { ok: false, error: `Format ID modul ke-${i + 1} tidak valid`, status: 400 }
      }
      const norm = normalizeUuid(raw)
      if (seen.has(norm)) {
        return { ok: false, error: `Modul duplikat terdeteksi dalam pilihan: ${norm}`, status: 400 }
      }
      seen.add(norm)
    }

    // 1. Authenticate session user
    const sessionSupabase = await createClient()
    const authRes = await sessionSupabase.auth.getUser()
    if (
      !authRes ||
      typeof authRes !== 'object' ||
      !('error' in authRes) ||
      authRes.error !== null ||
      !authRes.data?.user?.id ||
      !isValidUuid(authRes.data.user.id)
    ) {
      return {
        ok: false,
        error: 'Unauthorized: Sesi tidak ditemukan atau kedaluwarsa. Silakan login terlebih dahulu.',
        status: 401,
      }
    }
    const user = authRes.data.user

    const serviceClient = createAdminClient()

    // 2. Fetch published program
    const progRes = await serviceClient
      .from('marketing_programs')
      .select('id, is_active')
      .eq('id', cleanProgramId)
      .maybeSingle()

    const progEnvelope = checkStrictDbEnvelope<{ id: string; is_active: boolean } | null>(progRes)
    if (!progEnvelope.ok || !progEnvelope.data || progEnvelope.data.is_active !== true) {
      return { ok: false, error: 'Program tidak ditemukan atau tidak aktif', status: 404 }
    }

    // 3. Fetch authoritative published modules from DB
    const modRes = await serviceClient
      .from('course_modules')
      .select('id, program_id, title, price_idr, sort_order, is_published')
      .eq('program_id', cleanProgramId)
      .eq('is_published', true)

    const modEnvelope = checkStrictDbEnvelope<Array<any>>(modRes)
    if (!modEnvelope.ok) {
      return { ok: false, error: 'Gagal memuat katalog modul server', status: 500 }
    }

    // 4. Fetch user's current ownership for this program reusing verified user
    const ownershipResult = await getUserModuleOwnership(cleanProgramId, user)
    if (!ownershipResult.ok) {
      return { ok: false, error: ownershipResult.error, status: ownershipResult.status }
    }

    if (ownershipResult.data.hasFullProgramAccess) {
      return { ok: false, error: 'Pengguna sudah memiliki akses penuh ke seluruh modul dalam program ini', status: 400 }
    }

    // 5. Calculate pure immutable quote
    const quote = calculateModuleQuote({
      programId: cleanProgramId,
      moduleIds,
      catalogModules: modEnvelope.data || [],
      ownedModuleIds: ownershipResult.data.ownedModuleIds,
    })

    return { ok: true, data: quote }
  } catch (err: any) {
    return { ok: false, error: err.message || 'Gagal menghitung quote modul', status: 400 }
  }
}

// ============================================================================
// AUTHORIZED LESSON VIDEO ACCESS
// ============================================================================

/**
 * Securely retrieves private video URL for an authorized user.
 * 
 * SECURITY BOUNDARY:
 * 1. Checks user authentication and authoritative DB role.
 * 2. Establishes authorization BEFORE querying the private lesson video_url:
 *    - Admin users possess administrative inspection access.
 *    - Users with valid legacy video_access possess program-wide access.
 *    - Users with active, unexpired module_access_grants bound to paid checkout orders.
 * 3. Enforces strict composite query binding: lesson.id = lessonId AND lesson.module_id = moduleId AND lesson.program_id = programId.
 * 4. Verifies lesson.is_published: ordinary paid buyers CANNOT view draft lessons.
 * 5. Mentor is NOT global admin and does not automatically bypass module ownership checks.
 */
export async function getAuthorizedLessonVideo({
  programId,
  moduleId,
  lessonId,
}: {
  programId: string
  moduleId: string
  lessonId: string
}): Promise<ServerActionResult<AuthorizedLessonVideoDTO>> {
  try {
    if (!isValidUuid(programId) || !isValidUuid(moduleId) || !isValidUuid(lessonId)) {
      return { ok: false, error: 'Parameter ID tidak valid', status: 400 }
    }

    const cleanProgramId = normalizeUuid(programId, 'Program ID')
    const cleanModuleId = normalizeUuid(moduleId, 'Module ID')
    const cleanLessonId = normalizeUuid(lessonId, 'Lesson ID')

    // 1. Session user authentication with strict envelope
    const sessionSupabase = await createClient()
    const authRes = await sessionSupabase.auth.getUser()
    if (
      !authRes ||
      typeof authRes !== 'object' ||
      !('error' in authRes) ||
      authRes.error !== null ||
      !authRes.data?.user?.id ||
      !isValidUuid(authRes.data.user.id)
    ) {
      return { ok: false, error: 'Unauthorized: Silakan login untuk mengakses video materi', status: 401 }
    }
    const cleanUserId = normalizeUuid(authRes.data.user.id, 'User ID')

    const serviceClient = createAdminClient()

    // 2. Fetch authoritative user role from public.users with strict envelope (never user_metadata)
    const userRes = await serviceClient
      .from('users')
      .select('id, role')
      .eq('id', cleanUserId)
      .maybeSingle()

    const userEnvelope = checkStrictDbEnvelope<{ id: string; role: string | null } | null>(userRes)
    if (!userEnvelope.ok) {
      return { ok: false, error: 'Gagal memverifikasi profil pengguna (fail closed)', status: 403 }
    }

    const userData = userEnvelope.data
    if (!userData || userData.id !== cleanUserId) {
      return { ok: false, error: 'Profil pengguna tidak ditemukan dalam basis data', status: 403 }
    }

    const isAdmin = userData.role === 'admin'
    const privateDenied = {
      ok: false, status: 403, error: 'Unauthorized: Modul ini belum dibeli atau hak akses Anda telah kedaluwarsa',
    } as const
    type LessonScope = { id: string; module_id: string; program_id: string; is_published: boolean; curriculum_source_id: string | null }
    const metadata = await serviceClient.from('course_module_lessons')
      .select('id, module_id, program_id, is_published, curriculum_source_id')
      .eq('id', cleanLessonId).eq('module_id', cleanModuleId).eq('program_id', cleanProgramId).maybeSingle()
    const meta = checkStrictDbEnvelope<LessonScope | null>(metadata)
    const matchesScope = (row: LessonScope) => row.id === cleanLessonId && row.module_id === cleanModuleId && row.program_id === cleanProgramId
    if (!meta.ok || (meta.data !== null && (!meta.data || !matchesScope(meta.data)))) return privateDenied
    if (meta.data && meta.data.curriculum_source_id !== null) {
      const sourceId = meta.data.curriculum_source_id
      if (!isValidUuid(sourceId) || typeof meta.data.is_published !== 'boolean' || (!meta.data.is_published && !isAdmin)) return privateDenied
      // Do not use the manual reader's pre-gate or expose which linked check failed.
      const linked = await getAuthorizedLearnerLessonVideo({ programIdentifier: cleanProgramId, moduleId: cleanModuleId,
        lessonId: cleanLessonId, type: 'modular', verifiedUser: { id: cleanUserId }, expectedCurriculumSourceId: sourceId })
      if (!linked.ok || linked.data.lessonId !== cleanLessonId || linked.data.moduleId !== cleanModuleId || linked.data.programId !== cleanProgramId) return privateDenied
      return { ok: true, data: { lessonId: cleanLessonId, moduleId: cleanModuleId, programId: cleanProgramId,
        title: linked.data.title, videoUrl: linked.data.videoUrl } }
    }

    let isAuthorized = false
    if (isAdmin) {
      isAuthorized = true
    }

    // Ended rights are remembered (never granted) so the denial can say when access ended.
    let expiredAt: string | null = null
    const noteExpired = (iso: unknown) => {
      if (typeof iso === 'string' && !isNaN(new Date(iso).getTime()) && (expiredAt === null || iso > expiredAt)) expiredAt = iso
    }

    // Check legacy full-program video_access
    if (!isAuthorized) {
      const now = new Date()
      const legacyVaRes = await serviceClient
        .from('video_access')
        .select('id, user_id, program_id, is_active, expires_at')
        .eq('user_id', cleanUserId)
        .eq('program_id', cleanProgramId)
        .eq('is_active', true)

      const vaEnvelope = checkStrictDbEnvelope<Array<any>>(legacyVaRes)
      if (vaEnvelope.ok && vaEnvelope.data && vaEnvelope.data.length > 0) {
        const hasValidVa = vaEnvelope.data.some((va: any) => {
          if (va.is_active !== true) return false
          if (va.user_id !== cleanUserId) return false
          if (typeof va.program_id !== 'string' || va.program_id.trim().toLowerCase() !== cleanProgramId) return false
          if (isLifetimeOrUnexpired(va.expires_at, now)) return true
          noteExpired(va.expires_at)
          return false
        })
        if (hasValidVa) {
          isAuthorized = true
        }
      }
    }

    // Check active module_access_grants for this specific module
    if (!isAuthorized) {
      const now = new Date()
      const grantsRes = await serviceClient
        .from('module_access_grants')
        .select('id, user_id, program_id, module_id, checkout_order_id, is_active, expires_at')
        .eq('user_id', cleanUserId)
        .eq('program_id', cleanProgramId)
        .eq('module_id', cleanModuleId)
        .eq('is_active', true)

      const grantsEnvelope = checkStrictDbEnvelope<Array<any>>(grantsRes)
      if (grantsEnvelope.ok && grantsEnvelope.data && grantsEnvelope.data.length > 0) {
        // Duration recorded at purchase. Lookup failure fails closed (no module grant is trusted).
        const recorded = await loadGrantExpiries(serviceClient, cleanUserId, cleanProgramId)
        const recordedRows = recorded.ok ? recorded.rows : []
        for (const grant of recorded.ok ? grantsEnvelope.data : []) {
          if (grant.is_active !== true) continue
          if (grant.user_id !== cleanUserId) continue
          if (grant.program_id !== cleanProgramId) continue
          if (grant.module_id !== cleanModuleId) continue

          if (grant.expires_at !== null && typeof grant.expires_at !== 'string') continue
          const limit = earliestLimit(grant.expires_at,
            ...recordedRows.filter(r => r.grant_kind === 'module' && r.grant_id === grant.id).map(r => r.expires_at))
          const ended = isExpired(limit, now)

          // Verify parent checkout order
          const orderRes = await serviceClient
            .from('checkout_orders')
            .select('id, user_id, program_id, status')
            .eq('id', grant.checkout_order_id)
            .maybeSingle()

          const orderEnvelope = checkStrictDbEnvelope<{ id: string; user_id: string; program_id: string; status: string } | null>(orderRes)
          if (!orderEnvelope.ok || !orderEnvelope.data) {
            continue
          }

          const order = orderEnvelope.data
          if (!grant.checkout_order_id || order.id !== grant.checkout_order_id || order.user_id !== cleanUserId) continue

          // Parent order program must match requested program! (Probe 2)
          const orderProg = typeof order.program_id === 'string' ? order.program_id.trim().toLowerCase() : ''
          if (orderProg !== cleanProgramId) continue

          if (order.status === 'confirmed' || order.status === 'paid') {
            if (ended) { noteExpired(limit); continue }
            isAuthorized = true
            break
          }
        }
      }
    }

    // If not authorized, deny BEFORE fetching private video record
    if (!isAuthorized && expiredAt) return { ok: false, status: 403, error: videoAccessExpiredMessage(expiredAt) } as const
    if (!isAuthorized) return privateDenied

    // 3. Query the private manual lesson with strict composite binding.
    const lessonRes = await serviceClient
      .from('course_module_lessons')
      .select('id, module_id, program_id, title, video_url, is_published, curriculum_source_id')
      .eq('id', cleanLessonId)
      .eq('module_id', cleanModuleId)
      .eq('program_id', cleanProgramId)
      .maybeSingle()

    const lessonEnvelope = checkStrictDbEnvelope<(LessonScope & { title: string; video_url: string | null }) | null>(lessonRes)

    if (!lessonEnvelope.ok) {
      return { ok: false, error: 'Gagal memuat materi video', status: 500 }
    }

    const lesson = lessonEnvelope.data
    if (!lesson) {
      return { ok: false, error: 'Materi pelajaran tidak ditemukan dalam modul ini', status: 404 }
    }

    // Recheck the scope and prevent a changed row from taking the manual path.
    if (!matchesScope(lesson) || lesson.curriculum_source_id !== null) {
      return { ok: false, error: 'Integritas binding materi pelajaran tidak cocok', status: 403 }
    }

    // Draft lesson gating: ordinary paid viewers CANNOT view unpublished lessons (Probe 3)
    if (typeof lesson.is_published !== 'boolean') {
      return { ok: false, error: 'Status publikasi materi tidak valid', status: 500 }
    }
    if (!lesson.is_published && !isAdmin) {
      return { ok: false, error: 'Materi pelajaran belum dipublikasikan atau masih berstatus draft', status: 403 }
    }

    return {
      ok: true,
      data: {
        lessonId: lesson.id,
        moduleId: lesson.module_id,
        programId: lesson.program_id,
        title: lesson.title,
        videoUrl: lesson.video_url || null,
      },
    }
  } catch (err: any) {
    return { ok: false, error: err.message || 'Kesalahan internal server', status: 500 }
  }
}
