import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { requireFinalProjectEnrollment } from '@/lib/final-project.server'
import { FINAL_PROJECT_PACKAGE_ONLY } from '@/lib/mentoring-package'

export default async function SiswaProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ projectId: string }>
}) {
  const { projectId } = await params
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    redirect('/login')
  }

  const supabaseAdmin = createAdminClient()
  const { data: task, error } = await supabaseAdmin
    .from('tasks')
    .select('id, is_final_project, sessions(batch_id)')
    .eq('id', projectId)
    .maybeSingle()

  if (error || task?.is_final_project !== true) redirect('/siswa/projects')
  const session = Array.isArray(task.sessions) ? task.sessions[0] : task.sessions
  try {
    await requireFinalProjectEnrollment(user.id, session?.batch_id)
  } catch {
    return <p className="py-16 text-center text-slate-600">{FINAL_PROJECT_PACKAGE_ONLY}</p>
  }

  return <>{children}</>
}
