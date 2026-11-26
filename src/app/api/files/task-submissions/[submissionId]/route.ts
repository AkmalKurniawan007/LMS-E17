import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'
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
    .select('id, user_id, file_url, tasks:task_id ( sessions:session_id ( batch_id ) )')
    .eq('id', submissionId)
    .maybeSingle()
  if (error || !submission) return notFound()

  let allowed = submission.user_id === viewerId
  if (!allowed) {
    const { data: viewer } = await admin.from('users').select('role').eq('id', viewerId).maybeSingle()
    if (viewer?.role === 'admin') {
      allowed = true
    } else if (viewer?.role === 'mentor') {
      const task = (Array.isArray(submission.tasks) ? submission.tasks[0] : submission.tasks) as
        | { sessions?: { batch_id?: string | null } | { batch_id?: string | null }[] | null }
        | null
      const session = Array.isArray(task?.sessions) ? task?.sessions[0] : task?.sessions
      const batchId = session?.batch_id
      if (isStrictUuid(batchId)) {
        const { data: assignment } = await admin
          .from('batch_mentors')
          .select('batch_id')
          .eq('batch_id', batchId)
          .eq('mentor_id', viewerId)
          .maybeSingle()
        allowed = Boolean(assignment)
      }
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
