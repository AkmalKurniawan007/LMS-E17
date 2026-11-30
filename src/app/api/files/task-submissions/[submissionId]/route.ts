import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'
import { canStaffManageBatch } from '@/lib/mentor-authority.server'
import { requireFinalProjectEnrollment } from '@/lib/final-project.server'
import {
  createSignedFileUrl,
  extractTaskSubmissionPath,
  isStorageObjectUrl,
  parseSubmissionValue,
} from '@/lib/private-storage.server'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

function notFound() {
  return NextResponse.json({ error: 'Berkas tidak ditemukan.' }, { status: 404, headers: NO_STORE })
}

// Membuka berkas tugas privat: pemilik, admin, atau mentor batch tugas itu.
export async function GET(_request: Request, { params }: { params: Promise<{ submissionId: string }> }) {
  const { submissionId } = await params
  if (!isStrictUuid(submissionId)) return notFound()

  const supabase = await createClient()
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData?.user) {
    return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401, headers: NO_STORE })
  }
  const viewerId = authData.user.id

  const admin = createAdminClient()
  const { data: submission, error } = await admin
    .from('task_submissions')
    .select('id, user_id, file_url, tasks:task_id ( is_final_project, sessions:session_id ( batch_id ) )')
    .eq('id', submissionId)
    .maybeSingle()
  if (error || !submission) return notFound()

  const task = Array.isArray(submission.tasks) ? submission.tasks[0] : submission.tasks
  if (!task) return notFound()
  const session = Array.isArray(task.sessions) ? task.sessions[0] : task.sessions
  const batchId = session?.batch_id
  let allowed = submission.user_id === viewerId
  if (allowed && task.is_final_project) {
    allowed = Boolean(await requireFinalProjectEnrollment(viewerId, batchId).catch(() => null))
  } else if (!allowed) {
    const { data: viewer, error: viewerError } = await admin.from('users').select('role').eq('id', viewerId).maybeSingle()
    if (!viewerError && (viewer?.role === 'admin' || viewer?.role === 'mentor')) {
      allowed = await canStaffManageBatch({ userId: viewerId, role: viewer.role }, batchId)
    }
  }
  // 404 juga untuk yang tidak berhak, agar keberadaan berkas tidak bocor.
  if (!allowed) return notFound()

  const { file } = parseSubmissionValue(submission.file_url)
  const objectPath = extractTaskSubmissionPath(file, submission.user_id)
  if (!objectPath) {
    // Tautan luar (misalnya Google Drive) yang dikirim siswa sebagai jawaban.
    if (file && /^https?:\/\//i.test(file) && !isStorageObjectUrl(file)) {
      return NextResponse.redirect(file, { status: 302, headers: NO_STORE })
    }
    return notFound()
  }

  const signedUrl = await createSignedFileUrl('task-submissions', objectPath, 60)
  if (!signedUrl) return notFound()
  return NextResponse.redirect(signedUrl, { status: 302, headers: NO_STORE })
}
