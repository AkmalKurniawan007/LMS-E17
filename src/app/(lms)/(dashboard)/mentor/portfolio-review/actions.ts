'use server'

import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { revalidatePath } from 'next/cache'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'
import { getEnrollmentPackages } from '@/lib/mentor-packages.server'
import type { MentoringPackage } from '@/lib/mentoring-package'
import {
  canStaffManageBatch,
  getManagedBatchIds,
  getStudentIdsInBatches,
  requireStaff,
  type StaffActor,
} from '@/lib/mentor-authority.server'

export type PendingPortfolio = {
  id: string
  title: string
  description: string | null
  project_url: string | null
  status: string
  created_at: string
  user_id: string
  package: MentoringPackage | null
  packageLabel: string | null
  user?: {
    full_name: string
    avatar_url?: string
  }
  batch?: {
    program?: {
      name: string
    }
  }
}

// Portofolio tanpa batch_id hanya boleh ditinjau mentor yang mengajar siswa itu.
async function canStaffReviewPortfolio(
  staff: StaffActor,
  project: { user_id: string | null; batch_id: string | null }
): Promise<boolean> {
  if (staff.role === 'admin') return true
  if (project.batch_id) return canStaffManageBatch(staff, project.batch_id)
  if (!project.user_id) return false
  const managedBatchIds = await getManagedBatchIds(staff)
  if (!managedBatchIds || managedBatchIds.length === 0) return false
  const studentIds = await getStudentIdsInBatches(managedBatchIds)
  return studentIds.includes(project.user_id)
}

export async function getPendingPortfolios(): Promise<PendingPortfolio[]> {
  const access = await requireStaff()
  if (!access.ok) return []

  const supabase = await createClient()
  const managedBatchIds = await getManagedBatchIds(access.staff)

  let query = supabase
    .from('portfolio_projects')
    .select(`
      id,
      title,
      description,
      project_url,
      status,
      created_at,
      user_id,
      batch_id,
      users:user_id (
        full_name,
        avatar_url
      ),
      batches (
        programs (
          name
        )
      )
    `)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })

  if (managedBatchIds !== null) {
    if (managedBatchIds.length === 0) return []
    const batchFilter = `batch_id.in.(${managedBatchIds.join(',')})`
    const studentIds = await getStudentIdsInBatches(managedBatchIds)
    query = studentIds.length > 0
      ? query.or(`${batchFilter},and(batch_id.is.null,user_id.in.(${studentIds.join(',')}))`)
      : query.or(batchFilter)
  }

  const { data: portfolios, error } = await query

  if (error || !portfolios) return []

  const batchPortfolios = portfolios.filter(p => p.batch_id && (managedBatchIds === null || managedBatchIds.includes(p.batch_id)))
  const packages = await getEnrollmentPackages(batchPortfolios.flatMap(p => p.batch_id ? [p.batch_id] : []), batchPortfolios.map(p => p.user_id))
  const packageByOwner = new Map(packages.map(p => [`${p.batchId}/${p.userId}`, p]))

  return portfolios.map((p: any) => {
    const pkg = packageByOwner.get(`${p.batch_id}/${p.user_id}`)
    return {
      ...p,
      package: pkg?.package ?? null,
      packageLabel: pkg?.packageLabel ?? null,
      user: p.users ? { full_name: p.users.full_name } : { full_name: 'Unknown Student' },
      batch: p.batches ? { program: p.batches.programs } : undefined
    }
  })
}

export async function reviewPortfolio(
  id: string, 
  action: 'approve' | 'reject', 
  feedback?: string
): Promise<{success: boolean, error?: string}> {
  if (action !== 'approve' && action !== 'reject') {
    return { success: false, error: 'Aksi peninjauan tidak valid.' }
  }
  if (feedback !== undefined && feedback !== null && (typeof feedback !== 'string' || feedback.length > 5000)) {
    return { success: false, error: 'Feedback tidak valid (maksimal 5000 karakter).' }
  }
  if (!isStrictUuid(id)) {
    return { success: false, error: 'Portofolio tidak ditemukan.' }
  }

  const access = await requireStaff()
  if (!access.ok) return { success: false, error: access.error }
  const mentorId = access.staff.userId

  const { data: project, error: projectError } = await createAdminClient()
    .from('portfolio_projects')
    .select('id, user_id, batch_id, status')
    .eq('id', id)
    .maybeSingle()

  if (projectError || !project || project.status !== 'pending') {
    return { success: false, error: 'Portofolio tidak ditemukan atau sudah ditinjau.' }
  }
  if (!(await canStaffReviewPortfolio(access.staff, project))) {
    return { success: false, error: 'Akses ditolak: siswa ini bukan bagian dari batch yang Anda ampu.' }
  }

  const supabase = await createClient()
  const status = action === 'approve' ? 'validated' : 'rejected'
  
  const { error } = await supabase
    .from('portfolio_projects')
    .update({
      status,
      feedback: feedback || null,
      validated_by: mentorId,
      validated_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .eq('status', 'pending')

  if (error) {
    console.error("Error reviewing portfolio:", error)
    return { success: false, error: error.message }
  }

  revalidatePath('/mentor/portfolio-review')
  return { success: true }
}
