'use server'

import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { canStaffManageBatch, requireStaff } from '@/lib/mentor-authority.server'
import { ENROLLMENT_PACKAGE_FIELDS, resolveEnrollmentPackage } from '@/lib/mentor-packages.server'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'

export async function getMentorBatchStudents(batchId: string) {
  const access = await requireStaff()
  if (!access.ok || !isStrictUuid(batchId) || !(await canStaffManageBatch(access.staff, batchId))) return null

  const session = await createClient()
  const { data, error } = await session.from('enrollments')
    .select(`${ENROLLMENT_PACKAGE_FIELDS},users(id,full_name,email,avatar_url,phone)`)
    .eq('batch_id', batchId)
  if (error || !data) return null
  const service = createAdminClient()
  return Promise.all(data.map(async row => {
    const user = Array.isArray(row.users) ? row.users[0] : row.users
    return {
      id: row.user_id,
      enrollmentId: row.id,
      name: user?.full_name || 'Siswa',
      email: user?.email || '-',
      avatar_url: user?.avatar_url,
      phone: user?.phone,
      ...await resolveEnrollmentPackage(service, row),
    }
  }))
}
