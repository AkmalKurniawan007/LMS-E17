'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import {
  isValidUuid,
  normalizeUuid,
  validateModuleTitle,
  validateModuleDescription,
  validateModulePrice,
  validateSortOrder,
  validateVideoUrl,
  type CourseModule,
  type CourseModuleLesson,
  type SafePublicModuleDTO,
} from '@/lib/module-commerce'
import { getPublicModuleCatalog } from '@/lib/module-commerce.server'

// ============================================================================
// ACTION RESULT TYPE & INTERNAL HELPERS
// ============================================================================

export type AdminActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: string; requiresReview?: boolean }

/**
 * Strict canonical admin verification.
 * Fails closed if session or role query error, missing error property, or role !== 'admin'.
 */
async function verifyStrictAdmin(supabase: any): Promise<{ ok: true; user: any } | { ok: false; error: string }> {
  try {
    const authRes = await supabase.auth.getUser()
    if (
      !authRes ||
      typeof authRes !== 'object' ||
      !('error' in authRes) ||
      authRes.error !== null ||
      !authRes.data?.user?.id ||
      !isValidUuid(authRes.data.user.id)
    ) {
      return { ok: false, error: 'Unauthorized: Sesi tidak ditemukan atau kedaluwarsa. Silakan login terlebih dahulu.' }
    }
    const user = authRes.data.user

    const userRes = await supabase
      .from('users')
      .select('id, role')
      .eq('id', user.id)
      .maybeSingle()

    if (
      !userRes ||
      typeof userRes !== 'object' ||
      !('error' in userRes) ||
      userRes.error !== null ||
      !userRes.data ||
      userRes.data.id !== user.id
    ) {
      return { ok: false, error: 'Forbidden: Gagal memverifikasi hak akses pengguna.' }
    }

    if (userRes.data.role !== 'admin') {
      return { ok: false, error: 'Forbidden: Tindakan ini hanya dapat diakses oleh admin.' }
    }

    return { ok: true, user }
  } catch (err: any) {
    return { ok: false, error: 'Terjadi kesalahan saat memverifikasi hak akses admin.' }
  }
}

/**
 * Validates strict mutation receipt.
 * Fails closed with requiresReview: true if receipt is missing, lacks 'error', or has non-null error.
 */
function validateMutationReceipt<T>(res: unknown): { ok: true; data: T } | { ok: false; error: string; requiresReview: boolean } {
  if (!res || typeof res !== 'object') {
    return { ok: false, error: 'Receipt mutasi tidak valid', requiresReview: true }
  }
  if (!('error' in res)) {
    return { ok: false, error: 'Receipt mutasi tidak menyertakan status error', requiresReview: true }
  }
  if ((res as any).error !== null) {
    const err = (res as any).error
    return {
      ok: false,
      error: ['42883', 'PGRST202'].includes(err?.code)
        ? 'Admin module database patch required: terapkan draft admin-module-authoring-security/01_apply.sql melalui operator database yang berwenang, lalu muat ulang schema cache API.'
        : typeof err === 'string' ? err : err?.message || 'Gagal menyimpan mutasi ke basis data',
      requiresReview: true,
    }
  }
  if (!('data' in res)) {
    return { ok: false, error: 'Field data tidak ditemukan dalam receipt', requiresReview: true }
  }
  return { ok: true, data: (res as any).data as T }
}

// RPC receipts are untrusted: require a complete, correctly scoped current row.
function validRow(row: any, programId: string, id?: string, moduleId?: string): boolean {
  try {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
      !isValidUuid(row.id) || (id !== undefined && row.id !== id) || row.program_id !== programId ||
      typeof row.is_published !== 'boolean' ||
      typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at)) ||
      typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at)) ||
      !(row.description === null || typeof row.description === 'string')) return false
    // Persisted rows follow the preserved database domain, not new-authoring
    // limits. Otherwise listing/archiving valid legacy rows can fail AFTER commit.
    if (typeof row.title !== 'string' || row.title.replace(/^ +| +$/g, '').length === 0 ||
      !Number.isInteger(row.sort_order) || row.sort_order < -2147483648 || row.sort_order > 2147483647) return false
    if (moduleId !== undefined) {
      if (row.module_id !== moduleId || !(row.video_url === null || typeof row.video_url === 'string')) return false
    } else if (!Number.isSafeInteger(row.price_idr) || row.price_idr < 0) return false
    return true
  } catch { return false }
}

function validateRowReceipt<T>(res: unknown, programId: string, id?: string, moduleId?: string, archived = false) {
  const receipt = validateMutationReceipt<T>(res)
  if (!receipt.ok) return receipt
  if (!validRow(receipt.data, programId, id, moduleId) || (archived && (receipt.data as any).is_published !== false)) {
    return { ok: false as const, error: 'Receipt tidak valid: data tidak ditemukan atau tidak cocok dengan lingkup yang ditentukan', requiresReview: true }
  }
  return receipt
}

function safeRevalidatePaths(paths: string[]) {
  for (const p of paths) {
    try {
      revalidatePath(p)
    } catch (revalErr) {
      console.warn(`[ModuleActions] Peringatan revalidasi path ${p}:`, revalErr)
    }
  }
}

// ============================================================================
// COURSE MODULE ACTIONS
// ============================================================================

export interface CreateCourseModuleInput {
  programId: string
  title: string
  description?: string | null
  priceIdr: number
  sortOrder?: number
  isPublished?: boolean
}

/**
 * Creates a new course module under a marketing program.
 */
export async function createCourseModuleAction(
  input: CreateCourseModuleInput
): Promise<AdminActionResult<CourseModule>> {
  try {
    // 1. Strict payload shape and publication boolean validation BEFORE write
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { success: false, error: 'Payload tindakan harus berupa objek yang valid' }
    }
    if (input.isPublished !== undefined && typeof input.isPublished !== 'boolean') {
      return { success: false, error: 'isPublished harus berupa nilai boolean (true atau false)' }
    }

    const supabase = await createClient()

    // 2. Strict admin authorization on EVERY action
    const authCheck = await verifyStrictAdmin(supabase)
    if (!authCheck.ok) {
      return { success: false, error: authCheck.error }
    }

    // 3. Input validation
    if (!isValidUuid(input.programId)) {
      return { success: false, error: 'Program ID tidak valid' }
    }
    const programId = normalizeUuid(input.programId, 'Program ID')
    const title = validateModuleTitle(input.title, 'Judul modul')
    const description = validateModuleDescription(input.description, 'Deskripsi modul')
    const priceIdr = validateModulePrice(input.priceIdr, 'Harga modul')
    const sortOrder = validateSortOrder(input.sortOrder ?? 0, 'Urutan modul')
    const isPublished = input.isPublished === true

    // The guarded RPC validates/locks the parent without direct table privileges.
    const insertRes = await supabase.rpc('admin_save_course_module_v1', {
      p_program_id: programId, p_module_id: null, p_title: title,
      p_description: description, p_price_idr: priceIdr,
      p_sort_order: sortOrder, p_is_published: isPublished,
    })

    const receipt = validateRowReceipt<CourseModule>(insertRes, programId)
    if (!receipt.ok || !receipt.data) {
      return {
        success: false,
        error: receipt.ok ? 'Data receipt modul baru kosong' : receipt.error,
        requiresReview: true,
      }
    }

    safeRevalidatePaths(['/admin/marketing/programs', `/admin/marketing/programs/${programId}`])

    return { success: true, data: receipt.data }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Kesalahan server saat membuat modul',
      requiresReview: true,
    }
  }
}

export interface UpdateCourseModuleInput {
  moduleId: string
  programId: string
  title: string
  description?: string | null
  priceIdr: number
  sortOrder: number
  isPublished: boolean
}

/**
 * Updates a course module with scoped parent/module IDs and strict receipt.
 */
export async function updateCourseModuleAction(
  input: UpdateCourseModuleInput
): Promise<AdminActionResult<CourseModule>> {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { success: false, error: 'Payload tindakan harus berupa objek yang valid' }
    }
    if (typeof input.isPublished !== 'boolean') {
      return { success: false, error: 'isPublished harus berupa nilai boolean (true atau false)' }
    }

    const supabase = await createClient()

    const authCheck = await verifyStrictAdmin(supabase)
    if (!authCheck.ok) {
      return { success: false, error: authCheck.error }
    }

    if (!isValidUuid(input.moduleId) || !isValidUuid(input.programId)) {
      return { success: false, error: 'Module ID atau Program ID tidak valid' }
    }
    const moduleId = normalizeUuid(input.moduleId, 'Module ID')
    const programId = normalizeUuid(input.programId, 'Program ID')
    const title = validateModuleTitle(input.title, 'Judul modul')
    const description = validateModuleDescription(input.description, 'Deskripsi modul')
    const priceIdr = validateModulePrice(input.priceIdr, 'Harga modul')
    const sortOrder = validateSortOrder(input.sortOrder, 'Urutan modul')
    const isPublished = input.isPublished === true

    const updateRes = await supabase.rpc('admin_save_course_module_v1', {
      p_program_id: programId, p_module_id: moduleId, p_title: title,
      p_description: description, p_price_idr: priceIdr,
      p_sort_order: sortOrder, p_is_published: isPublished,
    })

    const receipt = validateRowReceipt<CourseModule>(updateRes, programId, moduleId)
    if (!receipt.ok) {
      return {
        success: false,
        error: receipt.error,
        requiresReview: receipt.requiresReview,
      }
    }

    if (!receipt.data) {
      return {
        success: false,
        error: 'Modul tidak ditemukan atau tidak cocok dengan program yang ditentukan',
      }
    }

    safeRevalidatePaths(['/admin/marketing/programs', `/admin/marketing/programs/${programId}`])

    return { success: true, data: receipt.data }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Kesalahan server saat memperbarui modul',
      requiresReview: true,
    }
  }
}

/**
 * Soft archives a course module (sets is_published = false).
 * Strictly avoids hard DELETE.
 */
export async function archiveCourseModuleAction(
  moduleId: string,
  programId: string
): Promise<AdminActionResult<CourseModule>> {
  try {
    if (!isValidUuid(moduleId) || !isValidUuid(programId)) {
      return { success: false, error: 'Module ID atau Program ID tidak valid' }
    }
    const cleanModuleId = normalizeUuid(moduleId, 'Module ID')
    const cleanProgramId = normalizeUuid(programId, 'Program ID')

    const supabase = await createClient()

    const authCheck = await verifyStrictAdmin(supabase)
    if (!authCheck.ok) {
      return { success: false, error: authCheck.error }
    }

    const archiveRes = await supabase.rpc('admin_archive_course_module_v1', {
      p_program_id: cleanProgramId, p_module_id: cleanModuleId,
    })

    const receipt = validateRowReceipt<CourseModule>(archiveRes, cleanProgramId, cleanModuleId, undefined, true)
    if (!receipt.ok) {
      return {
        success: false,
        error: receipt.error,
        requiresReview: receipt.requiresReview,
      }
    }

    if (!receipt.data) {
      return {
        success: false,
        error: 'Modul tidak ditemukan atau tidak cocok dengan program yang ditentukan',
      }
    }

    safeRevalidatePaths(['/admin/marketing/programs', `/admin/marketing/programs/${cleanProgramId}`])

    return { success: true, data: receipt.data }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Kesalahan server saat mengarsipkan modul',
      requiresReview: true,
    }
  }
}

// ============================================================================
// COURSE MODULE LESSON ACTIONS
// ============================================================================

export interface CreateCourseModuleLessonInput {
  programId: string
  moduleId: string
  title: string
  description?: string | null
  videoUrl?: string | null
  sortOrder?: number
  isPublished?: boolean
}

/**
 * Creates a lesson composite-bound to (module_id, program_id).
 */
export async function createCourseModuleLessonAction(
  input: CreateCourseModuleLessonInput
): Promise<AdminActionResult<CourseModuleLesson>> {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { success: false, error: 'Payload tindakan harus berupa objek yang valid' }
    }
    if (input.isPublished !== undefined && typeof input.isPublished !== 'boolean') {
      return { success: false, error: 'isPublished harus berupa nilai boolean (true atau false)' }
    }

    const supabase = await createClient()

    const authCheck = await verifyStrictAdmin(supabase)
    if (!authCheck.ok) {
      return { success: false, error: authCheck.error }
    }

    if (!isValidUuid(input.programId) || !isValidUuid(input.moduleId)) {
      return { success: false, error: 'Program ID atau Module ID tidak valid' }
    }
    const programId = normalizeUuid(input.programId, 'Program ID')
    const moduleId = normalizeUuid(input.moduleId, 'Module ID')
    const title = validateModuleTitle(input.title, 'Judul pelajaran')
    const description = validateModuleDescription(input.description, 'Deskripsi pelajaran')
    const videoUrl = validateVideoUrl(input.videoUrl, 'URL video materi')
    const sortOrder = validateSortOrder(input.sortOrder ?? 0, 'Urutan pelajaran')
    const isPublished = input.isPublished === true

    const insertRes = await supabase.rpc('admin_save_course_module_lesson_v1', {
      p_program_id: programId, p_module_id: moduleId, p_lesson_id: null,
      p_title: title, p_description: description, p_video_url: videoUrl,
      p_sort_order: sortOrder, p_is_published: isPublished,
    })

    const receipt = validateRowReceipt<CourseModuleLesson>(insertRes, programId, undefined, moduleId)
    if (!receipt.ok || !receipt.data) {
      return {
        success: false,
        error: receipt.ok ? 'Data receipt pelajaran baru kosong' : receipt.error,
        requiresReview: true,
      }
    }

    safeRevalidatePaths(['/admin/marketing/programs', `/admin/marketing/programs/${programId}`])

    return { success: true, data: receipt.data }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Kesalahan server saat membuat pelajaran modul',
      requiresReview: true,
    }
  }
}

export interface UpdateCourseModuleLessonInput {
  lessonId: string
  moduleId: string
  programId: string
  title: string
  description?: string | null
  videoUrl?: string | null
  sortOrder: number
  isPublished: boolean
  expectedLinked?: Pick<CurriculumModulePlacement, 'updated_at' | 'is_published'>
}

/**
 * Updates a course module lesson with composite scope verification.
 */
export async function updateCourseModuleLessonAction(
  input: UpdateCourseModuleLessonInput
): Promise<AdminActionResult<CourseModuleLesson>> {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { success: false, error: 'Payload tindakan harus berupa objek yang valid' }
    }
    if (typeof input.isPublished !== 'boolean') {
      return { success: false, error: 'isPublished harus berupa nilai boolean (true atau false)' }
    }

    const supabase = await createClient()

    const authCheck = await verifyStrictAdmin(supabase)
    if (!authCheck.ok) {
      return { success: false, error: authCheck.error }
    }

    if (!isValidUuid(input.lessonId) || !isValidUuid(input.moduleId) || !isValidUuid(input.programId)) {
      return { success: false, error: 'Lesson ID, Module ID, atau Program ID tidak valid' }
    }
    const lessonId = normalizeUuid(input.lessonId, 'Lesson ID')
    const moduleId = normalizeUuid(input.moduleId, 'Module ID')
    const programId = normalizeUuid(input.programId, 'Program ID')
    const title = validateModuleTitle(input.title, 'Judul pelajaran')
    const description = validateModuleDescription(input.description, 'Deskripsi pelajaran')
    const videoUrl = validateVideoUrl(input.videoUrl, 'URL video materi')
    const sortOrder = validateSortOrder(input.sortOrder, 'Urutan pelajaran')
    const isPublished = input.isPublished === true

    const expected = input.expectedLinked
    if (expected !== undefined && (!expected || typeof expected.is_published !== 'boolean' ||
      typeof expected.updated_at !== 'string' || !Number.isFinite(Date.parse(expected.updated_at)) || videoUrl !== null)) {
      return { success: false, error: 'Data edit video Kurikulum tidak valid. Buka ulang formulir edit.' }
    }
    const payload = { p_program_id: programId, p_module_id: moduleId, p_lesson_id: lessonId,
      p_title: title, p_description: description, p_sort_order: sortOrder, p_is_published: isPublished }
    const updateRes = expected
      ? await supabase.rpc('admin_save_linked_curriculum_module_lesson_v1', {
        ...payload, p_expected_updated_at: expected.updated_at, p_expected_published: expected.is_published,
      })
      : await supabase.rpc('admin_save_course_module_lesson_v1', { ...payload, p_video_url: videoUrl })

    const receipt = validateRowReceipt<CourseModuleLesson & { curriculum_source_id?: string | null }>(updateRes, programId, lessonId, moduleId)
    if (!receipt.ok) return { success: false, error: receipt.error, requiresReview: receipt.requiresReview }
    if (!receipt.data || (expected && (!isValidUuid(receipt.data.curriculum_source_id) ||
      receipt.data.video_url !== null || receipt.data.is_published !== isPublished))) {
      return { success: false, error: 'Hasil edit video tidak dapat diverifikasi. Muat ulang daftar modul.', requiresReview: true }
    }

    safeRevalidatePaths(['/admin/marketing/programs', `/admin/marketing/programs/${programId}`])

    return { success: true, data: receipt.data }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Kesalahan server saat memperbarui pelajaran modul',
      requiresReview: true,
    }
  }
}

/**
 * Soft archives a course module lesson (sets is_published = false).
 */
export async function archiveCourseModuleLessonAction(
  lessonId: string,
  moduleId: string,
  programId: string
): Promise<AdminActionResult<CourseModuleLesson>> {
  try {
    if (!isValidUuid(lessonId) || !isValidUuid(moduleId) || !isValidUuid(programId)) {
      return { success: false, error: 'Lesson ID, Module ID, atau Program ID tidak valid' }
    }
    const cleanLessonId = normalizeUuid(lessonId, 'Lesson ID')
    const cleanModuleId = normalizeUuid(moduleId, 'Module ID')
    const cleanProgramId = normalizeUuid(programId, 'Program ID')

    const supabase = await createClient()

    const authCheck = await verifyStrictAdmin(supabase)
    if (!authCheck.ok) {
      return { success: false, error: authCheck.error }
    }

    const archiveRes = await supabase.rpc('admin_archive_course_module_lesson_v1', {
      p_program_id: cleanProgramId, p_module_id: cleanModuleId, p_lesson_id: cleanLessonId,
    })

    const receipt = validateRowReceipt<CourseModuleLesson>(archiveRes, cleanProgramId, cleanLessonId, cleanModuleId, true)
    if (!receipt.ok) {
      return {
        success: false,
        error: receipt.error,
        requiresReview: receipt.requiresReview,
      }
    }

    if (!receipt.data) {
      return {
        success: false,
        error: 'Pelajaran tidak ditemukan atau tidak cocok dengan modul dan program yang ditentukan',
      }
    }

    safeRevalidatePaths(['/admin/marketing/programs', `/admin/marketing/programs/${cleanProgramId}`])

    return { success: true, data: receipt.data }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Kesalahan server saat mengarsipkan pelajaran modul',
      requiresReview: true,
    }
  }
}

// ============================================================================
// CLIENT & ADMIN READ ACTIONS
// ============================================================================

export type AdminModuleWithLessons = CourseModule & {
  lessons: (CourseModuleLesson & { curriculum_source_id?: string | null })[]
}

export type CurriculumModulePlacement = Pick<CourseModuleLesson, 'id' | 'module_id' | 'is_published' | 'updated_at'>

type CurriculumPlacementInput = {
  programId: string
  curriculumId: string
  moduleId: string | null
  expected: CurriculumModulePlacement | null
  targetPublished: boolean | null
  confirmPublished: boolean
}

function validPlacement(row: any): row is CurriculumModulePlacement {
  return Boolean(row && !Array.isArray(row) && isValidUuid(row.id) && isValidUuid(row.module_id) &&
    typeof row.is_published === 'boolean' && typeof row.updated_at === 'string' && Number.isFinite(Date.parse(row.updated_at)))
}

export async function setCurriculumModuleAction(input: CurriculumPlacementInput): Promise<AdminActionResult<CurriculumModulePlacement | null>> {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.confirmPublished !== 'boolean' ||
      (input.expected !== null && !validPlacement(input.expected)) ||
      (input.moduleId === null ? input.targetPublished !== null : typeof input.targetPublished !== 'boolean')) {
      return { success: false, error: 'Data penempatan modul tidak valid' }
    }
    const programId = normalizeUuid(input.programId, 'Program ID')
    const curriculumId = normalizeUuid(input.curriculumId, 'Sesi Kurikulum')
    const moduleId = input.moduleId === null ? null : normalizeUuid(input.moduleId, 'Modul tujuan')
    const previousId = input.expected ? normalizeUuid(input.expected.id, 'Video modul') : null
    const previousModuleId = input.expected ? normalizeUuid(input.expected.module_id, 'Modul lama') : null
    const supabase = await createClient()
    const auth = await verifyStrictAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const res = await supabase.rpc('admin_set_curriculum_module_v1', {
      p_program_id: programId, p_curriculum_id: curriculumId, p_target_module_id: moduleId,
      p_expected_lesson_id: previousId, p_expected_module_id: previousModuleId,
      p_expected_published: input.expected?.is_published ?? null, p_expected_updated_at: input.expected?.updated_at ?? null,
      p_expected_target_published: input.targetPublished, p_confirm_published: input.confirmPublished,
    })
    if (['42883', 'PGRST202'].includes(res?.error?.code ?? '')) {
      return { success: false, error: 'Penempatan modul belum tersedia: patch basis data Kurikulum–Modul diperlukan.', requiresReview: true }
    }
    const receipt = validateMutationReceipt<{ program_id: string; curriculum_source_id: string; placement: CurriculumModulePlacement | null }>(res)
    if (!receipt.ok) return { success: false, error: receipt.error, requiresReview: true }
    const data = receipt.data
    const published = input.expected?.is_published === true && (previousModuleId === moduleId || input.targetPublished === true)
    if (data?.program_id !== programId || data.curriculum_source_id !== curriculumId ||
      (moduleId === null ? data.placement !== null : !validPlacement(data.placement) || data.placement.module_id !== moduleId ||
        data.placement.is_published !== published || (previousId !== null && data.placement.id !== previousId))) {
      return { success: false, error: 'Hasil penempatan tidak dapat diverifikasi. Muat ulang daftar modul.', requiresReview: true }
    }
    safeRevalidatePaths(['/admin/marketing/programs', `/admin/marketing/programs/${programId}`])
    return { success: true, data: data.placement }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Gagal menyimpan penempatan modul', requiresReview: true }
  }
}

/**
 * Public catalog reader for modular course checkout.
 * Safe public projection: strictly omits video URLs and filters published only.
 */
export async function getPublicModulesAction(
  programId: string
): Promise<{ success: boolean; data?: SafePublicModuleDTO[]; error?: string }> {
  try {
    if (!isValidUuid(programId)) {
      return { success: false, error: 'Program ID tidak valid' }
    }
    const cleanProgramId = normalizeUuid(programId, 'Program ID')

    const catalogRes = await getPublicModuleCatalog(cleanProgramId)
    if (!catalogRes.ok) {
      return { success: false, error: catalogRes.error }
    }

    return { success: true, data: catalogRes.data }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Kesalahan saat memuat katalog modul publik',
    }
  }
}

/**
 * Admin catalog reader for Module & Lesson Management UI.
 * Re-verifies authoritative admin permission, includes drafts and private video URLs.
 */
export async function getProgramModulesForAdminAction(
  programId: string
): Promise<AdminActionResult<AdminModuleWithLessons[]>> {
  try {
    if (!isValidUuid(programId)) {
      return { success: false, error: 'Program ID tidak valid' }
    }
    const cleanProgramId = normalizeUuid(programId, 'Program ID')

    const supabase = await createClient()

    const authCheck = await verifyStrictAdmin(supabase)
    if (!authCheck.ok) {
      return { success: false, error: authCheck.error }
    }

    const res = await supabase.rpc('admin_list_course_modules_v1', { p_program_id: cleanProgramId })
    const receipt = validateMutationReceipt<AdminModuleWithLessons[]>(res)
    if (!receipt.ok) return { success: false, error: receipt.error, requiresReview: true }
    if (!Array.isArray(receipt.data)) return { success: false, error: 'Receipt daftar modul tidak valid', requiresReview: true }
    const seen = new Set<string>()
    const sources = new Set<string>()
    for (const module of receipt.data) {
      if (!validRow(module, cleanProgramId) || seen.has(module.id) || !Array.isArray(module.lessons)) {
        return { success: false, error: 'Receipt daftar modul tidak valid', requiresReview: true }
      }
      seen.add(module.id)
      const lessons = new Set<string>()
      for (const lesson of module.lessons) {
        if (!validRow(lesson, cleanProgramId, undefined, module.id) || lessons.has(lesson.id)) {
          return { success: false, error: 'Receipt daftar pelajaran tidak valid', requiresReview: true }
        }
        lessons.add(lesson.id)
        const source = lesson.curriculum_source_id
        if (source != null) {
          if (!isValidUuid(source) || source !== normalizeUuid(source, 'Sesi Kurikulum') || lesson.video_url !== null || sources.has(source)) {
            return { success: false, error: 'Referensi Kurikulum pada daftar pelajaran tidak valid', requiresReview: true }
          }
          sources.add(source)
        }
      }
    }
    return { success: true, data: receipt.data }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Kesalahan saat memuat modul program untuk admin',
    }
  }
}

