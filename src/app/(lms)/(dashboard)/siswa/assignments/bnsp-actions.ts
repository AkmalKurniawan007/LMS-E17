'use server'

import { getAppSettings } from '@/lib/app-settings.server'
import { submissionClosed } from '@/lib/task-deadline'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { requireCapability } from '@/lib/access-tier.server'
import { ensureBnspProgress } from '@/lib/bnsp.server'
import { requireFinalProjectEnrollment } from '@/lib/final-project.server'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'
import { extractTaskSubmissionPath, parseSubmissionValue } from '@/lib/private-storage.server'

type SubmissionType = 'file_upload' | 'text'

export async function submitFinalProject(taskId: string, fileUrl: string, submissionType: SubmissionType) {
  try {
    return await submitTask(taskId, fileUrl, submissionType, 'final')
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Gagal mengumpulkan proyek akhir.' }
  }
}

export async function submitBnspTask(taskId: string, fileUrl: string, submissionType: SubmissionType = 'file_upload') {
  return submitTask(taskId, fileUrl, submissionType, 'bnsp')
}

export async function submitClassAssignment(taskId: string, fileUrl: string, submissionType: SubmissionType) {
  return submitTask(taskId, fileUrl, submissionType, 'regular')
}

async function submitTask(taskId: string, fileUrl: string, submissionType: SubmissionType, kind: 'final' | 'bnsp' | 'regular') {
  if (!isStrictUuid(taskId) || typeof fileUrl !== 'string' || !fileUrl.trim() ||
      (submissionType !== 'text' && submissionType !== 'file_upload')) {
    throw new Error('Kiriman tidak valid.')
  }
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    throw new Error('Anda harus login terlebih dahulu.')
  }

  const supabaseAdmin = createAdminClient()

  // Ambil task untuk memperoleh batch_id
  const { data: task, error: taskError } = await supabaseAdmin
    .from('tasks')
    .select('id, is_final_project, is_bnsp, deadline, sessions(batch_id)')
    .eq('id', taskId)
    .single()

  if (taskError || !task) {
    throw new Error('Tugas tidak ditemukan.')
  }

  const session = Array.isArray(task.sessions) ? task.sessions[0] : task.sessions
  const batchId = session?.batch_id
  const isFinal = task.is_final_project === true
  const isBnsp = task.is_bnsp === true
  if ((kind === 'final') !== isFinal || (!isFinal && (kind === 'bnsp') !== isBnsp)) {
    throw new Error('Jenis tugas tidak cocok.')
  }
  if (!batchId) throw new Error('Batch tugas tidak valid.')
  const enrollmentId = isFinal ? await requireFinalProjectEnrollment(user.id, batchId)
    : (await requireCapability(user.id, batchId, isBnsp ? 'bnsp_exam' : 'class_assignments').catch(() => null))?.enrollmentId
  if (!enrollmentId) throw new Error('Hak tugas pada batch ini tidak tersedia.')
  if (task.deadline && submissionClosed(task.deadline, (await getAppSettings()).lateGraceHours)) throw new Error('Batas pengumpulan telah lewat.')
  if (submissionType === 'file_upload') {
    const { file } = parseSubmissionValue(fileUrl)
    const path = extractTaskSubmissionPath(file, user.id)
    if (!path?.startsWith(`${user.id}/${taskId}_`)) throw new Error('Berkas kiriman tidak valid.')
  }

  // Kiriman biasa tidak memerlukan perubahan progres BNSP.
  const { data: submission, error: subError } = await (isBnsp ? supabaseAdmin : supabase)
    .from('task_submissions')
    .insert({
      task_id: taskId,
      user_id: user.id,
      file_url: fileUrl,
      submission_type: submissionType,
    })
    .select('id')
    .single()

  // Unique (task_id, user_id): a second send of the same task, e.g. a double click.
  if (subError?.code === '23505') throw new Error('Jawaban untuk tugas ini sudah terkirim. Muat ulang halaman untuk melihatnya.')
  if (subError || !submission?.id) throw new Error('Gagal menyimpan pengumpulan tugas.')
  if (!isBnsp) return { success: true, submissionId: submission.id } as const

  // 2. Pastikan bnsp_progress ada dan update status portofolio
  await ensureBnspProgress(enrollmentId)

  const now = new Date().toISOString()
  const { error: updateProgressErr } = await supabaseAdmin
    .from('bnsp_progress')
    .update({
      portfolio_status: 'uploaded',
      portfolio_uploaded_at: now,
      updated_at: now,
    })
    .eq('enrollment_id', enrollmentId)

  if (updateProgressErr) {
    // Cleanup submission jika gagal update bnsp_progress
    if (submission?.id) {
      await supabaseAdmin
        .from('task_submissions')
        .delete()
        .eq('id', submission.id)
    }
    throw new Error(`Gagal memperbarui status portofolio BNSP: ${updateProgressErr.message}`)
  }

  return {
    success: true,
    submissionId: submission.id,
  } as const
}
