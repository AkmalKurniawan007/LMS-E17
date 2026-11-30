import 'server-only'

import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { isValidUuid, normalizeUuid } from './module-commerce'
import { PRIVATE_MODULE_LESSON_FIELDS, resolveModuleLessonVideo, validSourceTiers, type PrivateModuleLesson } from './module-lesson-video.server'
import { isEnrollmentTier } from './access-tier'
import { earliestLimit, isExpired, latestLimit, loadGrantExpiries, videoAccessExpiredMessage, type GrantExpiryRow } from './video-access-expiry'
import { effectiveEnrollmentTier } from './enrollment-authority.server'
import { isCanonicalOrder } from './payments/checkout-routing'
import { parseMidtransRead } from './payments/midtrans-checkout-validation.server'
import type { SupabaseClient } from '@supabase/supabase-js'

// ============================================================================
// RESULT ENVELOPES & PURE HELPERS
// ============================================================================

export type LearnerServerActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status: 400 | 401 | 403 | 404 | 500 }

/**
 * Validates strict database response envelope.
 * Fails closed if 'error' property is missing or not null, or 'data' is missing.
 * Also fails closed if both data and error are present with an error.
 */
export function checkStrictDbEnvelope<T>(res: unknown): { ok: true; data: T } | { ok: false; error: string } {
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
export function isLifetimeOrUnexpired(expiresAt: unknown, now: Date): boolean {
  if (expiresAt === null) {
    return true // Explicit null represents perpetual / lifetime access
  }
  if (typeof expiresAt !== 'string' || expiresAt.trim() === '') {
    return false
  }
  const exp = new Date(expiresAt)
  if (isNaN(exp.getTime())) {
    return false
  }
  return exp > now
}

/**
 * Evaluates whether a user's tier satisfies a curriculum item's access_tiers restriction.
 * If accessTiers is null, undefined, or empty, access is open to all legitimate program buyers.
 * Admin users are always permitted.
 */
export function isTierAllowed(
  userTier: string | null | undefined,
  accessTiers?: string[] | null
): boolean {
  if (!accessTiers || accessTiers.length === 0) {
    return true
  }

  const normalizedTier = (userTier || '').trim().toLowerCase()
  if (!normalizedTier) return false

  if (normalizedTier === 'admin') return true

  const tiers = accessTiers.map(t => t.trim().toLowerCase())

  if (normalizedTier === 'bootcamp' || normalizedTier === 'complete') {
    return tiers.some(t => ['bootcamp', 'complete', 'expert', 'mentoring', 'junior', 'self_paced'].includes(t))
  }

  if (normalizedTier === 'expert' || normalizedTier === 'mentoring') {
    return tiers.some(t => ['expert', 'mentoring', 'junior', 'self_paced'].includes(t))
  }

  if (normalizedTier === 'junior' || normalizedTier === 'self_paced') {
    return tiers.some(t => ['junior', 'self_paced'].includes(t))
  }

  return tiers.includes(normalizedTier)
}

// ============================================================================
// DATA TRANSFER OBJECTS (STRICTLY SAFE - ZERO video_url EXPOSURE)
// ============================================================================

export interface SafeLearnerLessonDTO {
  id: string
  moduleId?: string | null
  title: string
  description: string | null
  duration: string | null
  sortOrder: number
  isLocked: boolean
  isPublished: boolean
  programSessionId?: string | null
}

export interface SafeLearnerModuleDTO {
  id: string
  programId: string
  title: string
  description: string | null
  sortOrder: number
  isPublished: boolean
  isOwned: boolean
  lessons: SafeLearnerLessonDTO[]
}

export interface SafeLearnerCurriculumItemDTO {
  id: string
  programId: string
  title: string
  description: string | null
  duration: string | null
  sortOrder: number
  accessTiers?: string[] | null
  isLocked: boolean
  // Display-only grouping: the module this session is linked to (no URL, no source ref).
  moduleGroup?: { id: string; title: string; sortOrder: number; lessonSortOrder: number } | null
}

export interface MarketingLearnerSyllabusDTO {
  program: {
    id: string
    slug: string
    name: string
    shortName: string | null
    description: string | null
    lmsProgramId: string | null
  }
  userAccess: {
    hasAccess: boolean
    isFullAccess: boolean
    tier: string | null
    role: string | null
    expiresAt: string | null
    ownedModuleIds: string[]
    /** Latest end date of an otherwise valid right that has already expired; drives the expiry message. */
    expiredAt: string | null
    /** Per owned module: end date, or null = forever. */
    moduleExpiries: Record<string, string | null>
  }
  curriculumType: 'modular' | 'legacy' | 'hybrid'
  modules: SafeLearnerModuleDTO[]
  curriculumItems: SafeLearnerCurriculumItemDTO[]
}

export interface AuthorizedLearnerVideoDTO {
  lessonId: string
  moduleId?: string | null
  programId: string
  title: string
  videoUrl: string | null
}

// ============================================================================
// INTERNAL RESOLVERS & VERIFIERS
// ============================================================================

export interface ResolvedMarketingProgram {
  id: string
  slug: string
  name: string
  short_name: string | null
  description: string | null
  is_active: boolean
  lms_program_id: string | null
}

/**
 * Authoritatively resolves a marketing program by slug, marketing UUID, or LMS program UUID.
 * Never casts unvalidated strings to UUID in Postgres.
 */
export async function resolveMarketingProgram(
  serviceClient: SupabaseClient,
  programIdentifier: string
): Promise<ResolvedMarketingProgram | null> {
  const cleanId = (programIdentifier || '').trim()
  if (!cleanId) return null

  // 1. Try slug first
  const { data: slugRow, error: slugErr } = await serviceClient
    .from('marketing_programs')
    .select('id, slug, name, short_name, description, is_active, lms_program_id')
    .eq('slug', cleanId)
    .maybeSingle()

  if (!slugErr && slugRow) {
    return slugRow as ResolvedMarketingProgram
  }

  // 2. If valid UUID, search by marketing program id or lms_program_id
  if (isValidUuid(cleanId)) {
    const normalizedId = normalizeUuid(cleanId, 'Program ID')

    const { data: idRow, error: idErr } = await serviceClient
      .from('marketing_programs')
      .select('id, slug, name, short_name, description, is_active, lms_program_id')
      .eq('id', normalizedId)
      .maybeSingle()

    if (!idErr && idRow) {
      return idRow as ResolvedMarketingProgram
    }

    const { data: lmsRow, error: lmsErr } = await serviceClient
      .from('marketing_programs')
      .select('id, slug, name, short_name, description, is_active, lms_program_id')
      .eq('lms_program_id', normalizedId)
      .maybeSingle()

    if (!lmsErr && lmsRow) {
      return lmsRow as ResolvedMarketingProgram
    }
  }

  return null
}

/**
 * Checks whether a mentor is explicitly assigned to this specific program via batches.
 * Mentors without an active assignment to this program are rejected (no global mentor bypass).
 */
export async function isMentorAssignedToProgram(
  serviceClient: SupabaseClient,
  mentorId: string,
  lmsProgramId: string | null
): Promise<boolean> {
  if (!lmsProgramId || !isValidUuid(mentorId) || !isValidUuid(lmsProgramId)) {
    return false
  }

  const cleanMentorId = normalizeUuid(mentorId, 'Mentor ID')
  const cleanLmsProgId = normalizeUuid(lmsProgramId, 'LMS Program ID')

  // Find batches belonging to this program
  const { data: batches, error: bErr } = await serviceClient
    .from('batches')
    .select('id, mentor_id')
    .eq('program_id', cleanLmsProgId)

  if (bErr || !batches || batches.length === 0) {
    return false
  }

  // Check direct batches.mentor_id
  if (batches.some(b => b.mentor_id === cleanMentorId)) {
    return true
  }

  // Check batch_mentors table
  const batchIds = batches.map(b => b.id)
  const { data: bm, error: bmErr } = await serviceClient
    .from('batch_mentors')
    .select('batch_id')
    .in('batch_id', batchIds)
    .eq('mentor_id', cleanMentorId)
    .limit(1)

  if (bmErr || !bm || bm.length === 0) {
    return false
  }

  return true
}

// ============================================================================
// LEARNER AUTHORIZATION CORE
// ============================================================================

export interface UserProgramAccessResult {
  hasAccess: boolean
  isFullAccess: boolean
  isAdmin: boolean
  isMentor: boolean
  tier: string | null
  expiresAt: string | null
  ownedModuleIds: string[]
  role: string | null
  expiredAt: string | null
  /** Per owned module: end date, or null = forever. */
  moduleExpiries: Record<string, string | null>
  /** Modules whose purchased access has ended: module id -> end date. */
  expiredModules: Record<string, string>
}

/**
 * Authoritatively inspects user access rights for a specific marketing program.
 * Enforces:
 * - Fresh admin override from public.users (never user_metadata)
 * - Assigned mentor only (no global bypass)
 * - Program-bound active enrollment (no arbitrary enrollment bypass)
 * - Legacy video_access / paid checkout_orders (including legacy junior)
 * - Active unexpired module_access_grants bound to paid/confirmed orders
 * - Role null buyers supported
 */
export async function verifyUserProgramAccess(
  serviceClient: SupabaseClient,
  userId: string,
  program: ResolvedMarketingProgram,
  verifiedReader?: { userId: string; client: SupabaseClient },
  includeIndependentGrants = false,
): Promise<LearnerServerActionResult<UserProgramAccessResult>> {
  try {
    const cleanUserId = normalizeUuid(userId, 'User ID')
    const now = new Date()

    // 1. Fetch authoritative role from public.users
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

    const role = userData.role || null
    const isAdmin = role === 'admin'

    // Admin has authoritative override
    if (isAdmin) {
      return {
        ok: true,
        data: {
          hasAccess: true,
          isFullAccess: true,
          isAdmin: true,
          isMentor: false,
          tier: 'complete',
          expiresAt: null,
          ownedModuleIds: [],
          role: 'admin',
          expiredAt: null,
          moduleExpiries: {},
          expiredModules: {},
        },
      }
    }

    // Mentor check: strictly assigned mentors only
    const isAssignedMentor = role === 'mentor' && await isMentorAssignedToProgram(serviceClient, cleanUserId, program.lms_program_id)

    // A linked source is not independent authority. Explicit NULL preserves legacy rights;
    // missing provenance or missing/mismatched parent fails closed for that source only.
    let bestFull: { tier: string; expiresAt: string | null } | null = isAssignedMentor ? { tier: 'complete', expiresAt: null } : null
    const rank = (tier: string) => ({ junior: 1, self_paced: 1, expert: 2, mentoring: 2, complete: 3, bootcamp: 3 }[tier] || 0)
    const consider = (tier: string | null, expiresAt: string | null = null) => {
      if (!tier) return
      const best = bestFull as { tier: string; expiresAt: string | null } | null
      if (!best || rank(tier) > rank(best.tier) ||
          (rank(tier) === rank(best.tier) && best.expiresAt !== null && (expiresAt === null || expiresAt > best.expiresAt))) bestFull = { tier, expiresAt }
    }
    // Expired rights are recorded (never granted) so the reader can say why access ended.
    let expiredAt: string | null = null
    const expiredModules: Record<string, string> = {}
    const moduleExpiries: Record<string, string | null> = {}
    const noteExpired = (iso: string | null | undefined): string | null => {
      if (typeof iso !== 'string' || isNaN(new Date(iso).getTime())) return null
      if (expiredAt === null || iso > expiredAt) expiredAt = iso
      return iso
    }
    let expiryLookupFailed = false
    let expiryCache: Promise<{ ok: true; rows: GrantExpiryRow[] } | { ok: false }> | null = null
    const grantExpiries = () => (expiryCache ??= loadGrantExpiries(serviceClient, cleanUserId, program.id))
    const isHighest = () => bestFull !== null && rank(bestFull.tier) === 3
    const fullResult = (ownedModuleIds: string[] = []) => ({ ok: true as const, data: { hasAccess: true, isFullAccess: true, isAdmin: false,
      isMentor: isAssignedMentor, tier: bestFull!.tier, expiresAt: bestFull!.expiresAt, ownedModuleIds, role,
      expiredAt: null, moduleExpiries, expiredModules } })
    if (isAssignedMentor && !includeIndependentGrants) return fullResult()
    const fullSource = async (sourceId: unknown, independentTier: string): Promise<string | null> => {
      if (sourceId === null) return independentTier
      if (typeof sourceId !== 'string') return null
      try {
      const parent = checkStrictDbEnvelope<any>(await serviceClient.from('checkout_orders')
        .select('id,user_id,program_id,payment_method,intent_id,scope_hash,order_kind,tier_type,status')
        .eq('id', sourceId).maybeSingle())
      if (!parent.ok || !parent.data || parent.data.id !== sourceId || parent.data.user_id !== cleanUserId ||
          ![program.id, program.slug].includes(parent.data.program_id) ||
          parent.data.order_kind === 'modular' || parent.data.tier_type === 'modular') return null
      const order = parent.data
      if (!isCanonicalOrder(order)) return ['paid','confirmed'].includes(order.status) ? independentTier : null
      if (order.payment_method !== 'midtrans' || order.order_kind !== 'bundle' || verifiedReader?.userId !== cleanUserId || order.program_id !== program.id) return null
      try {
        const receipt = checkStrictDbEnvelope<any>(await verifiedReader.client.rpc('get_midtrans_checkout_v2', { p_order_id: sourceId }))
        if (!receipt.ok) return null
        const current = parseMidtransRead(receipt.data, { order_id: sourceId, program_id: program.id })
        return current.order_kind === 'bundle' && current.tier_type === order.tier_type && current.payment_state === 'received' && current.material_state === 'available' ? current.tier_type : null
      } catch { return null }
      } catch { return null }
    }

    // 2. Check program-bound LMS enrollment (no arbitrary enrollment bypass)
    if (program.lms_program_id) {
      const enRes = await serviceClient
        .from('enrollments')
        .select(`
          id, user_id, batch_id, tier, status, checkout_order_id,
          batches!inner (
            id, program_id
          )
        `)
        .eq('user_id', cleanUserId)
        .eq('status', 'aktif')

      const enEnvelope = checkStrictDbEnvelope<Array<any>>(enRes)
      if (enEnvelope.ok && enEnvelope.data && enEnvelope.data.length > 0) {
        for (const en of enEnvelope.data) {
          const batch = Array.isArray(en.batches) ? en.batches[0] : en.batches
          if (batch?.program_id === program.lms_program_id && isEnrollmentTier(en.tier)) {
            // Placement from a canonical paid order is class access only; its video right (and expiry) is the bundle grant in step 4.
            // Unreadable/missing order fails closed for this source only.
            if (typeof en.checkout_order_id === 'string') {
              const po = checkStrictDbEnvelope<any>(await serviceClient.from('checkout_orders')
                .select('id,intent_id,scope_hash,payment_method').eq('id', en.checkout_order_id).maybeSingle())
              if (!po.ok || !po.data || isCanonicalOrder(po.data)) continue
            }
            consider(await effectiveEnrollmentTier(serviceClient, en, cleanUserId, program.lms_program_id, verifiedReader))
          }
        }
        if (isHighest() && !includeIndependentGrants) return fullResult()
      }
    }

    // 3. Check legacy full-program video_access for this program
    // video_access.program_id is TEXT legacy, check against program.id, slug, and lms_program_id
    const legacyIdentifiers = [program.id, program.slug]
    if (program.lms_program_id) legacyIdentifiers.push(program.lms_program_id)

    const vaRes = await serviceClient
      .from('video_access')
      .select('id, user_id, program_id, tier, is_active, expires_at, order_id')
      .eq('user_id', cleanUserId)

    const vaEnvelope = checkStrictDbEnvelope<Array<any>>(vaRes)
    if (!vaEnvelope.ok) return bestFull ? fullResult() : { ok: false, error: 'Gagal memverifikasi akses video (fail closed)', status: 500 }
    const hasExplicitVideoGrant = (vaEnvelope.data || []).some(va =>
      va.user_id === cleanUserId && typeof va.program_id === 'string' &&
      legacyIdentifiers.some(id => id && id.toLowerCase() === va.program_id.trim().toLowerCase()))
    if (vaEnvelope.data && vaEnvelope.data.length > 0) {
      const eligibleVa = vaEnvelope.data.filter((va: any) => {
        if (va.is_active !== true) return false
        if (va.user_id !== cleanUserId) return false
        const vaProg = typeof va.program_id === 'string' ? va.program_id.trim() : ''
        const matchesProgram = legacyIdentifiers.some(id => id && id.toLowerCase() === vaProg.toLowerCase())
        if (!matchesProgram) return false
        if (isLifetimeOrUnexpired(va.expires_at, now)) return true
        noteExpired(va.expires_at)
        return false
      })

      for (const va of eligibleVa) consider(await fullSource(va.order_id, va.tier || 'junior'), va.expires_at || null)
      if (isHighest() && !includeIndependentGrants) return fullResult()
    }

    // 4. Check confirmed / paid parent checkout_orders for full-program access
    const coRes = await serviceClient
      .from('checkout_orders')
      .select('id, user_id, program_id, tier_type, order_kind, status, payment_method, intent_id, scope_hash')
      .eq('user_id', cleanUserId)
      .in('status', ['confirmed', 'paid'])

    const coEnvelope = checkStrictDbEnvelope<Array<any>>(coRes)
    if (!coEnvelope.ok) return bestFull ? fullResult() : { ok: false, error: 'Gagal memverifikasi pesanan (fail closed)', status: 500 }
    // Only authenticated owner RPC can establish current canonical material authority.
    // Service client never impersonates owner; paid labels alone remain insufficient.
    const currentCanonical = new Map<string, ReturnType<typeof parseMidtransRead> | null>()
    const current = async (order: any) => {
      if (currentCanonical.has(order.id)) return currentCanonical.get(order.id)
      let row: ReturnType<typeof parseMidtransRead> | null = null
      if (verifiedReader?.userId === cleanUserId && order.payment_method === 'midtrans' &&
          order.user_id === cleanUserId && order.program_id === program.id) {
        try {
          const envelope = checkStrictDbEnvelope<any>(await verifiedReader.client.rpc('get_midtrans_checkout_v2', { p_order_id: order.id }))
          if (envelope.ok) {
            const parsed = parseMidtransRead(envelope.data, { order_id: order.id, program_id: program.id })
            if (parsed.order_kind === order.order_kind && parsed.tier_type === order.tier_type &&
                parsed.payment_state === 'received' && parsed.material_state === 'available') row = parsed
          }
        } catch { /* Current authority unavailable; independent rights survive. */ }
      }
      currentCanonical.set(order.id, row)
      return row
    }
    for (const order of coEnvelope.data || []) {
      if (!isCanonicalOrder(order) || order.order_kind !== 'bundle') continue
      const row = await current(order)
      if (!row) continue
      // Duration recorded when the bundle grant was created. No record = grant predates the feature = no limit.
      const recorded = await grantExpiries()
      if (!recorded.ok) { expiryLookupFailed = true; continue }
      const limits = recorded.rows.filter(r => r.grant_kind === 'bundle' && r.order_id === order.id).map(r => r.expires_at)
      const limit = limits.length ? earliestLimit(...limits) : null
      if (isExpired(limit, now)) { noteExpired(limit); continue }
      consider(row.tier_type, limit)
    }
    if (!hasExplicitVideoGrant && coEnvelope.data && coEnvelope.data.length > 0) {
      const matchingOrders = coEnvelope.data.filter((co: any) => {
        if (co.user_id !== cleanUserId || isCanonicalOrder(co)) return false
        // Modular orders grant module-specific rights via module_access_grants, NOT full-program access!
        if (co.tier_type === 'modular' || co.order_kind === 'modular') return false
        const coProg = typeof co.program_id === 'string' ? co.program_id.trim() : ''
        return legacyIdentifiers.some(id => id && id.toLowerCase() === coProg.toLowerCase())
      })

      for (const order of matchingOrders) consider(order.tier_type || 'junior')
    }
    if (bestFull && !includeIndependentGrants) return fullResult()

    // 5. Check active unexpired module_access_grants bound to paid/confirmed checkout orders
    const grantsRes = await serviceClient
      .from('module_access_grants')
      .select('id, user_id, program_id, module_id, checkout_order_id, is_active, expires_at')
      .eq('user_id', cleanUserId)
      .eq('program_id', program.id)
      .eq('is_active', true)

    const grantsEnvelope = checkStrictDbEnvelope<Array<any>>(grantsRes)
    if (!grantsEnvelope.ok) {
      return bestFull ? fullResult() : { ok: false, error: 'Gagal memeriksa hak akses modul (fail closed)', status: 500 }
    }

    const verifiedOwnedModuleIds = new Set<string>()

    if (grantsEnvelope.data && grantsEnvelope.data.length > 0) {
      for (const grant of grantsEnvelope.data) {
        if (grant.is_active !== true) continue
        if (grant.user_id !== cleanUserId) continue
        if (grant.program_id !== program.id || !isValidUuid(grant.module_id) || typeof grant.checkout_order_id !== 'string' || !grant.checkout_order_id) continue
        if (grant.expires_at !== null && typeof grant.expires_at !== 'string') continue
        const recorded = await grantExpiries()
        if (!recorded.ok) { expiryLookupFailed = true; continue }
        const limit = earliestLimit(grant.expires_at,
          ...recorded.rows.filter(r => r.grant_kind === 'module' && r.grant_id === grant.id).map(r => r.expires_at))

        // Check parent order binding
        const orderRes = await serviceClient
          .from('checkout_orders')
          .select('id, user_id, program_id, status, tier_type, order_kind, payment_method, intent_id, scope_hash')
          .eq('id', grant.checkout_order_id)
          .maybeSingle()

        const orderEnvelope = checkStrictDbEnvelope<any>(orderRes)
        if (!orderEnvelope.ok) {
          // Parent order lookup DB error must fail closed
          if (bestFull) continue
          return { ok: false, error: 'Gagal memverifikasi status pesanan hak akses modul', status: 500 }
        }

        const order = orderEnvelope.data
        if (!order || order.id !== grant.checkout_order_id || order.user_id !== cleanUserId) continue

        const orderProg = typeof order.program_id === 'string' ? order.program_id.trim().toLowerCase() : ''
        const programIdLower = program.id.toLowerCase()
        const programSlugLower = program.slug ? program.slug.toLowerCase() : ''
        if (orderProg !== programIdLower && orderProg !== programSlugLower) continue

        if (order.status !== 'confirmed' && order.status !== 'paid') continue
        if (order.order_kind != null && order.order_kind !== 'modular') continue
        if (isCanonicalOrder(order)) {
          if (order.order_kind !== 'modular') continue
          // Only Midtrans canonical orders grant modules; any other canonical provider is quarantined.
          if (order.payment_method !== 'midtrans') continue
          if (!(await current(order))) continue
        }

        const moduleKey = grant.module_id.toLowerCase()
        if (isExpired(limit, now)) {
          const at = noteExpired(limit)
          if (at && (!expiredModules[moduleKey] || at > expiredModules[moduleKey])) expiredModules[moduleKey] = at
          continue
        }
        verifiedOwnedModuleIds.add(moduleKey)
        const known = moduleKey in moduleExpiries ? [moduleExpiries[moduleKey], limit] : [limit]
        moduleExpiries[moduleKey] = latestLimit(known)
      }
    }
    for (const id of verifiedOwnedModuleIds) delete expiredModules[id]

    const ownedModuleIds = Array.from(verifiedOwnedModuleIds)
    if (bestFull) return fullResult(ownedModuleIds)
    const hasAccess = ownedModuleIds.length > 0
    if (!hasAccess && expiryLookupFailed && expiredAt === null) {
      return { ok: false, error: 'Gagal memverifikasi masa akses video (fail closed)', status: 500 }
    }

    return {
      ok: true,
      data: {
        hasAccess,
        isFullAccess: false,
        isAdmin: false,
        isMentor: false,
        tier: hasAccess ? 'modular' : null,
        expiresAt: null,
        ownedModuleIds,
        role,
        expiredAt,
        moduleExpiries,
        expiredModules,
      },
    }
  } catch (err: any) {
    return { ok: false, error: err.message || 'Kesalahan otorisasi pembelajaran internal', status: 500 }
  }
}

// ============================================================================
// SAFE LEARNER SYLLABUS DTO (SERVER PROJECTION ONLY - NO video_url)
// ============================================================================

export async function getMarketingLearnerSyllabus(
  programIdentifier: string,
  verifiedUser?: { id: string }
): Promise<LearnerServerActionResult<MarketingLearnerSyllabusDTO>> {
  try {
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

    // 1. Resolve program
    const program = await resolveMarketingProgram(serviceClient, programIdentifier)
    if (!program) {
      return { ok: false, error: 'Program tidak ditemukan', status: 404 }
    }

    // 2. Current canonical reads use real authenticated session, never service impersonation.
    const reader = await createClient()
    const readerAuth = await reader.auth.getUser()
    const verifiedReader = readerAuth?.error === null && readerAuth.data?.user?.id === cleanUserId
      ? { userId: cleanUserId, client: reader } : undefined
    const accessRes = await verifyUserProgramAccess(serviceClient, cleanUserId, program, verifiedReader, true)
    if (!accessRes.ok) {
      return accessRes
    }
    const access = accessRes.data

    if (!access.isAdmin && !program.is_active && !access.hasAccess) {
      return { ok: false, error: 'Program tidak aktif', status: 404 }
    }

    // Read tiers without URLs; the source ref is used only to choose a single syllabus route.
    const currRes = await serviceClient.from('marketing_program_curriculum')
      .select('id, program_id, title, description, duration, sort_order, access_tiers')
      .eq('program_id', program.id).order('sort_order', { ascending: true })
    const currEnvelope = checkStrictDbEnvelope<Array<any>>(currRes)
    const curriculumRows = currEnvelope.ok && Array.isArray(currEnvelope.data)
      ? currEnvelope.data.filter(c => c?.program_id === program.id) : []
    const curriculumById = new Map(curriculumRows.map(c => [c.id, c]))
    const allowedFromCurriculum = (c: any) => validSourceTiers(c.access_tiers) &&
      (access.isAdmin || (access.isFullAccess && isTierAllowed(access.tier, c.access_tiers)))
    const preferredModuleSources = new Set<string>()
    const moduleGroupBySource = new Map<string, NonNullable<SafeLearnerCurriculumItemDTO['moduleGroup']>>()

    // 3. Query modular course catalog (course_modules + course_module_lessons)
    let moduleRows: any[] = []
    const modQuery = serviceClient
      .from('course_modules')
      .select('id, program_id, title, description, sort_order, is_published')
      .eq('program_id', program.id)
      .order('sort_order', { ascending: true })

    const modRes = await modQuery
    const modEnvelope = checkStrictDbEnvelope<Array<any>>(modRes)
    if (modEnvelope.ok && modEnvelope.data) {
      moduleRows = modEnvelope.data
    }

    // Archive module availability rule:
    // User who paid for an archived module must NOT silently lose ownership of published lessons!
    // Visible modules for ordinary users: is_published === true OR ownedModuleIds includes module.id.
    const visibleModules = access.isAdmin
      ? moduleRows
      : moduleRows.filter(m => m.is_published === true || access.ownedModuleIds.includes(m.id.toLowerCase()))

    let safeModules: SafeLearnerModuleDTO[] = []

    if (visibleModules.length > 0) {
      const moduleIds = visibleModules.map(m => m.id)

      // Query lessons: SAFE fields only! STRICTLY NO video_url!
      const lesQuery = serviceClient
        .from('course_module_lessons')
        .select('id, module_id, program_id, title, description, sort_order, is_published, curriculum_source_id')
        .in('module_id', moduleIds)
        .eq('program_id', program.id)
        .order('sort_order', { ascending: true })

      const lesRes = await lesQuery
      const lesEnvelope = checkStrictDbEnvelope<Array<any>>(lesRes)
      const allLessons = (lesEnvelope.ok && lesEnvelope.data) ? lesEnvelope.data : []

      const lessonsByModule = new Map<string, SafeLearnerLessonDTO[]>()
      for (const les of allLessons) {
        // Draft lesson rule: ordinary users cannot see unpublished draft lessons
        if (!access.isAdmin && les.is_published !== true) {
          continue
        }

        const isModuleOwned = access.isAdmin || access.isFullAccess || access.ownedModuleIds.includes(les.module_id.toLowerCase())
        if (les.curriculum_source_id != null) {
          const source = curriculumById.get(les.curriculum_source_id)
          if (les.program_id !== program.id || !moduleIds.includes(les.module_id) || !source || !validSourceTiers(source.access_tiers)) continue
          const linkedModule = visibleModules.find(m => m.id === les.module_id)
          if (linkedModule && !moduleGroupBySource.has(source.id)) {
            moduleGroupBySource.set(source.id, { id: linkedModule.id, title: linkedModule.title, sortOrder: linkedModule.sort_order, lessonSortOrder: les.sort_order })
          }
          if (allowedFromCurriculum(source) || !access.ownedModuleIds.includes(les.module_id.toLowerCase())) continue
          preferredModuleSources.add(source.id)
        }
        const safeLesson: SafeLearnerLessonDTO = {
          id: les.id,
          moduleId: les.module_id,
          title: les.title,
          description: les.description || null,
          duration: null,
          sortOrder: les.sort_order,
          isLocked: !isModuleOwned,
          isPublished: les.is_published,
        }

        const list = lessonsByModule.get(les.module_id) || []
        list.push(safeLesson)
        lessonsByModule.set(les.module_id, list)
      }

      safeModules = visibleModules.map(m => {
        const isOwned = access.isAdmin || access.isFullAccess || access.ownedModuleIds.includes(m.id.toLowerCase())
        return {
          id: m.id,
          programId: m.program_id,
          title: m.title,
          description: m.description || null,
          sortOrder: m.sort_order,
          isPublished: m.is_published,
          isOwned,
          lessons: lessonsByModule.get(m.id) || [],
        }
      })
    }

    const safeCurriculumItems: SafeLearnerCurriculumItemDTO[] = curriculumRows.filter(c => !preferredModuleSources.has(c.id)).map(c => {
      return {
        id: c.id,
        programId: c.program_id,
        title: c.title,
        description: c.description || null,
        duration: c.duration || null,
        sortOrder: c.sort_order,
        accessTiers: validSourceTiers(c.access_tiers) ? c.access_tiers : null,
        isLocked: !allowedFromCurriculum(c),
        moduleGroup: moduleGroupBySource.get(c.id) ?? null,
      }
    })

    const hasModules = safeModules.length > 0 && safeModules.some(m => m.lessons.length > 0)
    const hasCurriculum = safeCurriculumItems.length > 0

    let curriculumType: 'modular' | 'legacy' | 'hybrid' = 'legacy'
    if (hasModules && hasCurriculum) {
      curriculumType = 'hybrid'
    } else if (hasModules) {
      curriculumType = 'modular'
    }

    return {
      ok: true,
      data: {
        program: {
          id: program.id,
          slug: program.slug,
          name: program.name,
          shortName: program.short_name,
          description: program.description,
          lmsProgramId: program.lms_program_id,
        },
        userAccess: {
          hasAccess: access.hasAccess,
          isFullAccess: access.isFullAccess,
          tier: access.tier,
          role: access.role,
          expiresAt: access.expiresAt,
          ownedModuleIds: access.ownedModuleIds,
          expiredAt: access.expiredAt,
          moduleExpiries: access.moduleExpiries,
        },
        curriculumType,
        modules: safeModules,
        curriculumItems: safeCurriculumItems,
      },
    }
  } catch (err: any) {
    return { ok: false, error: err.message || 'Kesalahan memuat kurikulum', status: 500 }
  }
}

// ============================================================================
// DEDICATED LESSON PLAYBACK AUTHORIZATION (SERVER ACTION ENGINE)
// ============================================================================

export interface AuthorizePlaybackParams {
  programIdentifier: string
  lessonId: string
  moduleId?: string | null
  type?: 'modular' | 'legacy'
  verifiedUser?: { id: string }
  expectedCurriculumSourceId?: string
}

/**
 * Authoritatively authorizes lesson playback on the server.
 * Returns the private video URL for the single requested lesson only.
 * 
 * Rules:
 * - Session authentication + public.users canonical role check
 * - Modular course: checks ownership of module_id, composite lesson binding, and is_published.
 * - Legacy curriculum: checks full-program access and exact access_tiers compatibility.
 * - Draft lessons: ordinary users denied; admin allowed.
 * - No raw URL fallback from public previews as paid proof.
 */
export async function getAuthorizedLearnerLessonVideo({
  programIdentifier,
  lessonId,
  moduleId,
  type,
  verifiedUser,
  expectedCurriculumSourceId,
}: AuthorizePlaybackParams): Promise<LearnerServerActionResult<AuthorizedLearnerVideoDTO>> {
  try {
    if (!lessonId || typeof lessonId !== 'string') {
      return { ok: false, error: 'ID materi tidak valid', status: 400 }
    }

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
        return { ok: false, error: 'Unauthorized: Silakan login untuk menonton video', status: 401 }
      }
      cleanUserId = normalizeUuid(authRes.data.user.id, 'User ID')
    }

    const serviceClient = createAdminClient()

    // 1. Resolve program
    const program = await resolveMarketingProgram(serviceClient, programIdentifier)
    if (!program || (expectedCurriculumSourceId !== undefined && program.id !== programIdentifier)) {
      return { ok: false, error: 'Program tidak ditemukan', status: 404 }
    }

    // 2. Current canonical reads use verified authenticated session.
    const reader = await createClient()
    const readerAuth = await reader.auth.getUser()
    const verifiedReader = readerAuth?.error === null && readerAuth.data?.user?.id === cleanUserId
      ? { userId: cleanUserId, client: reader } : undefined
    const accessRes = await verifyUserProgramAccess(serviceClient, cleanUserId, program, verifiedReader, type === 'modular' || Boolean(moduleId?.trim()))
    if (!accessRes.ok) {
      return accessRes
    }
    const access = accessRes.data

    if (!access.hasAccess && !access.isAdmin) {
      if (access.expiredAt) return { ok: false, error: videoAccessExpiredMessage(access.expiredAt), status: 403 }
      return {
        ok: false,
        error: 'Forbidden: Anda belum memiliki akses ke program pembelajaran ini',
        status: 403,
      }
    }

    // 3. Branch: Modular lesson or Legacy curriculum item
    const cleanLessonId = lessonId.trim()
    const cleanModuleId = moduleId ? moduleId.trim() : null
    const isModular = type === 'modular' || Boolean(cleanModuleId)

    if (isModular) {
      if (!cleanModuleId || !isValidUuid(cleanModuleId) || !isValidUuid(cleanLessonId)) {
        return { ok: false, error: 'ID modul atau materi pelajaran modular tidak valid', status: 400 }
      }

      const normLessonId = normalizeUuid(cleanLessonId, 'Lesson ID')
      const normModuleId = normalizeUuid(cleanModuleId, 'Module ID')

      // Check module ownership
      const isOwned = access.isAdmin || access.isFullAccess || access.ownedModuleIds.includes(normModuleId.toLowerCase())
      if (!isOwned) {
        const endedAt = access.expiredModules[normModuleId.toLowerCase()] ?? access.expiredAt
        if (endedAt) return { ok: false, error: videoAccessExpiredMessage(endedAt), status: 403 }
        return {
          ok: false,
          error: 'Forbidden: Modul ini belum dibeli atau hak akses Anda telah kedaluwarsa',
          status: 403,
        }
      }

      // Query private lesson with strict composite binding
      const lessonQuery = serviceClient.from('course_module_lessons').select(PRIVATE_MODULE_LESSON_FIELDS)
        .eq('id', normLessonId).eq('module_id', normModuleId).eq('program_id', program.id)
      if (expectedCurriculumSourceId !== undefined) lessonQuery.eq('curriculum_source_id', expectedCurriculumSourceId)
      const lessonRes = await lessonQuery.maybeSingle()

      const lessonEnvelope = checkStrictDbEnvelope<PrivateModuleLesson | null>(lessonRes)

      if (!lessonEnvelope.ok) {
        return { ok: false, error: 'Gagal memuat materi video pelajaran', status: 500 }
      }

      const lesson = lessonEnvelope.data
      if (!lesson) {
        return { ok: false, error: 'Materi pelajaran tidak ditemukan dalam modul ini', status: 404 }
      }

      // Composite integrity verification
      if (
        lesson.id.toLowerCase() !== normLessonId.toLowerCase() ||
        lesson.module_id.toLowerCase() !== normModuleId.toLowerCase() ||
        lesson.program_id.toLowerCase() !== program.id.toLowerCase() ||
        (expectedCurriculumSourceId !== undefined && lesson.curriculum_source_id !== expectedCurriculumSourceId)
      ) {
        return { ok: false, error: 'Integritas binding materi pelajaran tidak cocok', status: 403 }
      }

      // Draft lesson verification
      if (typeof lesson.is_published !== 'boolean') {
        return { ok: false, error: 'Status publikasi materi tidak valid', status: 500 }
      }
      if (!lesson.is_published && !access.isAdmin) {
        return { ok: false, error: 'Materi pelajaran belum dipublikasikan atau masih berstatus draft', status: 403 }
      }

      const video = resolveModuleLessonVideo(lesson)
      if (!video.ok) return video
      if (video.sourceTiers !== undefined && !access.isAdmin && !access.ownedModuleIds.includes(normModuleId) &&
        (!access.isFullAccess || !isTierAllowed(access.tier, video.sourceTiers))) {
        return { ok: false, status: 403, error: 'Paket belajar Anda tidak mencakup akses ke video materi ini' }
      }
      return {
        ok: true,
        data: {
          lessonId: lesson.id,
          moduleId: lesson.module_id,
          programId: lesson.program_id,
          title: lesson.title,
          videoUrl: video.videoUrl,
        },
      }
    } else {
      // Legacy curriculum item
      if (!isValidUuid(cleanLessonId)) {
        return { ok: false, error: 'ID kurikulum tidak valid', status: 400 }
      }
      const normCurriculumId = normalizeUuid(cleanLessonId, 'Curriculum ID')

      // Query private curriculum item with strict binding to this program
      const itemRes = await serviceClient
        .from('marketing_program_curriculum')
        .select('id, program_id, title, video_url, access_tiers')
        .eq('id', normCurriculumId)
        .eq('program_id', program.id)
        .maybeSingle()

      const itemEnvelope = checkStrictDbEnvelope<{
        id: string
        program_id: string
        title: string
        video_url: string | null
        access_tiers: string[] | null
      } | null>(itemRes)

      if (!itemEnvelope.ok) {
        return { ok: false, error: 'Gagal memuat video kurikulum', status: 500 }
      }

      const item = itemEnvelope.data
      if (!item) {
        return { ok: false, error: 'Materi kurikulum tidak ditemukan dalam program ini', status: 404 }
      }

      // Access tiers enforcement
      if (!access.isAdmin) {
        if (!access.isFullAccess) {
          return {
            ok: false,
            error: 'Forbidden: Anda memerlukan paket lengkap program untuk mengakses materi ini',
            status: 403,
          }
        }

        const tierPermitted = isTierAllowed(access.tier, item.access_tiers)
        if (!tierPermitted) {
          return {
            ok: false,
            error: 'Forbidden: Paket belajar Anda tidak mencakup akses ke video materi ini',
            status: 403,
          }
        }
      }

      return {
        ok: true,
        data: {
          lessonId: item.id,
          moduleId: null,
          programId: item.program_id,
          title: item.title,
          videoUrl: item.video_url || null,
        },
      }
    }
  } catch (err: any) {
    return { ok: false, error: err.message || 'Kesalahan otorisasi video pembelajaran', status: 500 }
  }
}

// ============================================================================
// OWNED PROGRAMS FOR THE "AKSES VIDEO" PAGE (METADATA ONLY - NO video_url)
// ============================================================================

export interface OwnedVideoProgramDTO {
  programId: string
  slug: string
  name: string
  shortName: string | null
  status: 'active' | 'expired'
  isAdmin: boolean
  isFullAccess: boolean
  tier: string | null
  /** Full-program rights: end date, or null = forever. */
  accessUntil: string | null
  /** Latest end date of a right that has already ended. */
  expiredAt: string | null
  /** Paket 1 (module) rights only. */
  modules: Array<{ id: string; title: string; accessUntil: string | null; expired: boolean; expiredAt: string | null }>
}

/**
 * Lists ONLY the programs the signed-in user actually has (or had) rights to:
 * bundle/module/legacy/enrollment rights or admin. Programs the user never bought are never returned.
 * Each program reuses verifyUserProgramAccess, so expiry is enforced by the same server logic as playback.
 */
export async function listOwnedVideoPrograms(
  verifiedUser?: { id: string },
): Promise<LearnerServerActionResult<OwnedVideoProgramDTO[]>> {
  try {
    let cleanUserId: string
    if (verifiedUser?.id && isValidUuid(verifiedUser.id)) {
      cleanUserId = normalizeUuid(verifiedUser.id, 'User ID')
    } else {
      const sessionSupabase = await createClient()
      const authRes = await sessionSupabase.auth.getUser()
      if (!authRes || typeof authRes !== 'object' || !('error' in authRes) || authRes.error !== null ||
          !authRes.data?.user?.id || !isValidUuid(authRes.data.user.id)) {
        return { ok: false, error: 'Unauthorized: Sesi tidak ditemukan atau kedaluwarsa', status: 401 }
      }
      cleanUserId = normalizeUuid(authRes.data.user.id, 'User ID')
    }

    const serviceClient = createAdminClient()
    const progRes = checkStrictDbEnvelope<ResolvedMarketingProgram[]>(await serviceClient
      .from('marketing_programs')
      .select('id, slug, name, short_name, description, is_active, lms_program_id')
      .order('sort_order', { ascending: true }))
    if (!progRes.ok || !Array.isArray(progRes.data)) {
      return { ok: false, error: 'Gagal memuat daftar program', status: 500 }
    }

    const reader = await createClient()
    const readerAuth = await reader.auth.getUser()
    const verifiedReader = readerAuth?.error === null && readerAuth.data?.user?.id === cleanUserId
      ? { userId: cleanUserId, client: reader } : undefined

    const checked = await Promise.all(progRes.data.map(async program => ({
      program,
      access: await verifyUserProgramAccess(serviceClient, cleanUserId, program, verifiedReader, true),
    })))
    // A failed check for one program must never reveal or grant anything: it is simply not listed.
    const rows: OwnedVideoProgramDTO[] = []
    for (const { program, access } of checked) {
      if (!access.ok) continue
      const a = access.data
      const owned = a.hasAccess
      const hadModules = Object.keys(a.expiredModules)
      if (!owned && !a.expiredAt && hadModules.length === 0) continue
      const dto: OwnedVideoProgramDTO = {
        programId: program.id, slug: program.slug, name: program.name, shortName: program.short_name,
        status: owned ? 'active' : 'expired', isAdmin: a.isAdmin, isFullAccess: a.isFullAccess, tier: a.tier,
        accessUntil: a.isFullAccess && !a.isAdmin ? a.expiresAt : null,
        expiredAt: a.expiredAt, modules: [],
      }
      if (!a.isFullAccess) {
        const ids = Array.from(new Set([...a.ownedModuleIds, ...hadModules]))
        if (ids.length) {
          const modRes = checkStrictDbEnvelope<Array<{ id: string; title: string; sort_order: number }>>(await serviceClient
            .from('course_modules').select('id, title, sort_order').eq('program_id', program.id).order('sort_order', { ascending: true }))
          const titles = modRes.ok && Array.isArray(modRes.data) ? modRes.data : []
          dto.modules = titles.filter(m => ids.includes(m.id.toLowerCase())).map(m => {
            const key = m.id.toLowerCase()
            const isOwned = a.ownedModuleIds.includes(key)
            return { id: m.id, title: m.title, accessUntil: isOwned ? (a.moduleExpiries[key] ?? null) : null,
              expired: !isOwned, expiredAt: isOwned ? null : (a.expiredModules[key] ?? null) }
          })
        }
      }
      rows.push(dto)
    }
    return { ok: true, data: rows }
  } catch (err: any) {
    return { ok: false, error: err.message || 'Kesalahan memuat program Anda', status: 500 }
  }
}
