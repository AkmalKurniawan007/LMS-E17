import 'server-only'
import { createAdminClient } from '@/utils/supabase/admin'
import { isStrictUuid, verifyAdminOrMentorSensitiveRead } from '@/lib/sensitive-read-auth.server'

export type StaffActor = {
  userId: string
  role: 'admin' | 'mentor'
}

export type StaffCheck = { ok: true; staff: StaffActor } | { ok: false; error: string }

const STAFF_ONLY = 'Akses ditolak: fitur ini hanya untuk mentor atau admin.'

/** Sesi valid + peran admin/mentor dibaca dari public.users (bukan dari input klien). */
export async function requireStaff(): Promise<StaffCheck> {
  const auth = await verifyAdminOrMentorSensitiveRead()
  if (!auth.ok) return { ok: false, error: STAFF_ONLY }
  return { ok: true, staff: { userId: auth.userId, role: auth.role } }
}

/** Daftar batch yang ditugaskan ke mentor. Admin tidak dibatasi (null). */
export async function getManagedBatchIds(staff: StaffActor): Promise<string[] | null> {
  if (staff.role === 'admin') return null
  const { data, error } = await createAdminClient()
    .from('batch_mentors')
    .select('batch_id')
    .eq('mentor_id', staff.userId)
  if (error || !Array.isArray(data)) return []
  return [...new Set(data.map(row => row.batch_id).filter((id): id is string => isStrictUuid(id)))]
}

/** Admin selalu boleh; mentor hanya batch yang ditugaskan kepadanya. */
export async function canStaffManageBatch(staff: StaffActor, batchId: string | null | undefined): Promise<boolean> {
  if (staff.role === 'admin') return true
  if (!isStrictUuid(batchId)) return false
  const { data, error } = await createAdminClient()
    .from('batch_mentors')
    .select('batch_id')
    .eq('mentor_id', staff.userId)
    .eq('batch_id', batchId)
    .maybeSingle()
  return !error && Boolean(data)
}

export type SubmissionScope = {
  id: string
  userId: string
  taskId: string
  taskTitle: string
  isFinalProject: boolean
  batchId: string | null
}

/** Baca kiriman tugas + batch-nya dengan service role, untuk dicek sebelum aksi mentor. */
export async function getSubmissionScope(submissionId: string): Promise<SubmissionScope | null> {
  if (!isStrictUuid(submissionId)) return null
  const { data, error } = await createAdminClient()
    .from('task_submissions')
    .select('id, user_id, task_id, tasks:task_id ( id, title, is_final_project, sessions:session_id ( batch_id ) )')
    .eq('id', submissionId)
    .maybeSingle()
  if (error || !data) return null
  const task = (Array.isArray(data.tasks) ? data.tasks[0] : data.tasks) as
    | { title?: string | null; is_final_project?: boolean; sessions?: { batch_id?: string | null } | { batch_id?: string | null }[] | null }
    | null
  const session = Array.isArray(task?.sessions) ? task?.sessions[0] : task?.sessions
  return {
    id: data.id,
    userId: data.user_id,
    taskId: data.task_id,
    taskTitle: task?.title || 'Tugas',
    isFinalProject: task?.is_final_project === true,
    batchId: session?.batch_id ?? null,
  }
}

/** Gabungan: staf + kiriman ada + staf memegang batch kiriman itu. */
export async function requireSubmissionStaff(
  submissionId: string
): Promise<{ ok: true; staff: StaffActor; submission: SubmissionScope } | { ok: false; error: string }> {
  const access = await requireStaff()
  if (!access.ok) return access
  const submission = await getSubmissionScope(submissionId)
  if (!submission) return { ok: false, error: 'Data tugas siswa tidak ditemukan.' }
  if (!(await canStaffManageBatch(access.staff, submission.batchId))) {
    return { ok: false, error: 'Akses ditolak: Anda tidak ditugaskan pada batch tugas ini.' }
  }
  return { ok: true, staff: access.staff, submission }
}

/** Id siswa yang terdaftar di batch-batch tertentu (untuk portofolio tanpa batch_id). */
export async function getStudentIdsInBatches(batchIds: string[]): Promise<string[]> {
  const ids = batchIds.filter(id => isStrictUuid(id))
  if (ids.length === 0) return []
  const { data, error } = await createAdminClient()
    .from('enrollments')
    .select('user_id')
    .in('batch_id', ids)
  if (error || !Array.isArray(data)) return []
  return [...new Set(data.map(row => row.user_id).filter((id): id is string => isStrictUuid(id)))]
}
