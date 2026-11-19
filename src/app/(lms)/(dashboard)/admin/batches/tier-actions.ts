'use server'

import { createClient } from '@/utils/supabase/server'
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'
import { isEnrollmentTier, type EnrollmentTier } from '@/lib/access-tier'
import { revalidatePath } from 'next/cache'

/** Admin tier assignment/review. The RPC locks, updates, and audits atomically. */
export async function updateStudentTier(enrollmentId: string, newTier: EnrollmentTier) {
  const supabase = await createClient()
  const auth = await verifyMarketingAdmin(supabase)
  if (!auth.ok) return { success: false, error: auth.error }

  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (typeof enrollmentId !== 'string' || !uuidPattern.test(enrollmentId) || !isEnrollmentTier(newTier)) {
    return { success: false, error: 'Enrollment atau tier tidak valid. Pilih expert, complete, atau bootcamp.' }
  }

  const canonicalId = enrollmentId.toLowerCase()
  const { data, error } = await supabase.rpc('set_enrollment_tier', {
    p_enrollment_id: canonicalId,
    p_tier: newTier,
  })
  if (error) return { success: false, error: `Gagal memperbarui tier: ${error.message}` }
  if (
    !data || typeof data !== 'object' || Array.isArray(data) ||
    data.enrollment_id !== canonicalId || data.new_tier !== newTier ||
    !(data.old_tier === null || isEnrollmentTier(data.old_tier)) ||
    typeof data.changed !== 'boolean' || data.changed !== (data.old_tier !== newTier)
  ) {
    // Do not retry a mutation automatically: its transaction may already have committed.
    return { success: false, error: 'Respons penetapan tier tidak valid. Periksa keadaan enrollment sebelum mencoba lagi.' }
  }

  if (typeof data.batch_id === 'string' && uuidPattern.test(data.batch_id)) {
    revalidatePath(`/admin/batches/${data.batch_id}`)
  }
  revalidatePath('/admin/batches')
  return {
    success: true,
    message: data.changed ? 'Tier berhasil ditetapkan dan dicatat.' : 'Tier sudah sesuai, tidak ada perubahan.',
    oldTier: data.old_tier as EnrollmentTier | null,
    newTier,
  }
}
