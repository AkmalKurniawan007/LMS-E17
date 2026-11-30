'use server'

import { createAdminClient } from '@/utils/supabase/admin'
import { getOwnedClassEnrollment } from '@/lib/enrollment-authority-actions'

const UUID = /^[a-f0-9-]{36}$/i

/** Display names only. Requires an active, verified enrollment in the batch. */
export async function getBatchMentorNames(batchId: string): Promise<{ data: string[]; error: string | null }> {
  if (typeof batchId !== 'string' || !UUID.test(batchId)) return { data: [], error: 'Batch tidak valid.' }
  const owned = await getOwnedClassEnrollment(batchId)
  if (owned.error || !owned.data || owned.data.batch_id !== batchId) return { data: [], error: 'Akses ditolak.' }
  const { data, error } = await createAdminClient().from('batch_mentors').select('users(full_name)').eq('batch_id', batchId)
  if (error || !Array.isArray(data)) return { data: [], error: 'Mentor belum dapat dimuat.' }
  const names = data.map((r: any) => (Array.isArray(r.users) ? r.users[0] : r.users)?.full_name)
    .filter((n: unknown): n is string => typeof n === 'string' && n.trim() !== '')
  return { data: [...new Set(names)], error: null }
}
