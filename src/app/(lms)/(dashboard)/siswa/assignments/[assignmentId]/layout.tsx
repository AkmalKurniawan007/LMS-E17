import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { requireCapability } from '@/lib/access-tier.server'

export default async function SiswaAssignmentLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ assignmentId: string }>
}) {
  const { assignmentId } = await params
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    redirect('/login')
  }

  const supabaseAdmin = createAdminClient()
  const { data: task, error } = await supabaseAdmin
    .from('tasks')
    .select('id, is_bnsp, is_final_project, sessions(batch_id)')
    .eq('id', assignmentId)
    .maybeSingle()

  if (error || !task) redirect('/siswa/assignments')
  if (task.is_final_project) redirect(`/siswa/projects/${task.id}`)

  if (task.is_bnsp) {
    const session = Array.isArray(task.sessions) ? task.sessions[0] : task.sessions
    const batchId = session?.batch_id
    try {
      if (!batchId) throw new Error('Batch tugas tidak valid.')
      await requireCapability(user.id, batchId, 'bnsp_exam')
    } catch {
      redirect('/siswa/courses?locked=bnsp')
    }
  }

  return <>{children}</>
}
