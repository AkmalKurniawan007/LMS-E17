import 'server-only'
import { createAdminClient } from '@/utils/supabase/admin'
import { serviceEffectiveEnrollmentTier } from './enrollment-authority.server'
import { mentoringPackage, mentoringPackageLabel } from './mentoring-package'

export const ENROLLMENT_PACKAGE_FIELDS = 'id,user_id,batch_id,status,tier,checkout_order_id,batches!inner(program_id)' as const

type PackageEnrollment = Parameters<typeof serviceEffectiveEnrollmentTier>[1] & {
  batches: { program_id: string } | { program_id: string }[] | null
}

export async function resolveEnrollmentPackage(service: ReturnType<typeof createAdminClient>, row: PackageEnrollment) {
  const batch = Array.isArray(row.batches) ? row.batches[0] : row.batches
  const tier = batch?.program_id ? await serviceEffectiveEnrollmentTier(service, row, batch.program_id) : null
  return { package: mentoringPackage(tier), packageLabel: mentoringPackageLabel(tier) }
}

// Callers must scope the batch IDs to the verified staff actor before this service read.
export async function getEnrollmentPackages(batchIds: string[], userIds: string[]) {
  if (!batchIds.length || !userIds.length) return []
  const service = createAdminClient()
  const { data, error } = await service.from('enrollments')
    .select(ENROLLMENT_PACKAGE_FIELDS)
    .in('batch_id', [...new Set(batchIds)])
    .in('user_id', [...new Set(userIds)])
    .eq('status', 'aktif')
  if (error || !data) return []
  return Promise.all(data.map(async row => ({
    enrollmentId: row.id, batchId: row.batch_id, userId: row.user_id,
    ...await resolveEnrollmentPackage(service, row),
  })))
}