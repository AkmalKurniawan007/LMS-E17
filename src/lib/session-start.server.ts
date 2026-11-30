import 'server-only'
import { createAdminClient } from '@/utils/supabase/admin'
import { canStaffManageBatch, requireStaff } from '@/lib/mentor-authority.server'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'
import { sessionStartState } from '@/lib/session-schedule-window'

export type StartSessionResult = { ok: true } | { ok: false; error: string }

/** Re-reads the session + batch timezone, checks staff assignment and the start window, then updates. */
export async function startSessionCore(batchId: string, sessionId: string, now: Date): Promise<StartSessionResult> {
  if (!isStrictUuid(batchId) || !isStrictUuid(sessionId)) return { ok: false, error: 'Sesi tidak valid.' }
  const access = await requireStaff()
  if (!access.ok || !(await canStaffManageBatch(access.staff, batchId))) return { ok: false, error: 'Akses ditolak.' }

  const db = createAdminClient()
  const { data: row, error } = await db.from('sessions')
    .select('id, batch_id, status, scheduled_at, start_time, end_time, batches(timezone)')
    .eq('id', sessionId).maybeSingle()
  if (error || !row || row.batch_id !== batchId) return { ok: false, error: 'Sesi tidak ditemukan.' }
  if (row.status !== 'not_started') return { ok: false, error: 'Sesi sudah dimulai.' }

  // Admin keeps an override (the admin session page already allows starting freely).
  if (access.staff.role !== 'admin') {
    const batch = Array.isArray(row.batches) ? row.batches[0] : row.batches
    const state = sessionStartState(row, batch?.timezone, now)
    if (!state.canStart) return { ok: false, error: state.message }
  }

  const { data, error: updateError } = await db.from('sessions')
    .update({ status: 'ongoing', started_at: now.toISOString() })
    .eq('id', sessionId).eq('status', 'not_started').select('id')
  if (updateError || !data?.length) return { ok: false, error: 'Gagal memulai sesi.' }
  return { ok: true }
}
