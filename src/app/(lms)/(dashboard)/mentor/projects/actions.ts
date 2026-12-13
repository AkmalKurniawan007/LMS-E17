'use server'

import { isLateSubmission } from '@/lib/task-deadline'
import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'
import { logAction } from '@/utils/logger-actions'
import { getManagedBatchIds, requireStaff, requireSubmissionStaff } from '@/lib/mentor-authority.server'
import { parseSubmissionValue, signTaskSubmissionFiles } from '@/lib/private-storage.server'
import { getEnrollmentPackages } from '@/lib/mentor-packages.server'
import type { MentoringPackage } from '@/lib/mentoring-package'

async function getFinalProjectPackage(batchId: string | null, userId: string) {
  if (!batchId) return null
  const matches = await getEnrollmentPackages([batchId], [userId])
  return matches.find(p => p.batchId === batchId && p.userId === userId && p.package === 'complete') ?? null
}

export type SubmissionItem = {
  isLate: boolean
  id: string
  student: string
  studentEmail: string
  studentAvatar: string | null
  package: MentoringPackage
  packageLabel: string | null
  task: string
  taskDescription: string
  batch: string
  program: string
  status: 'pending' | 'graded'
  score: number | null
  time: string
  submittedAt: string
  link: string
  comment: string
}

export type SubmissionDetail = {
  id: string
  student: string
  studentEmail: string
  studentAvatar: string | null
  packageLabel: string | null
  task: {
    id: string
    title: string
    description: string
    dueDate: string
    batch: string
    program: string
    session: string
  }
  status: 'pending' | 'graded'
  time: string
  submittedAt: string
  link: string
  submissionType: string
  answerText: string | null
  score: number | null
  feedback: string | null
  feedbackAt: string | null
  gradedBy: string | null
}

function formatRelativeTime(dateString: string): string {
  if (!dateString) return '-'
  const date = new Date(dateString)
  const now = new Date()
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000)

  if (diffInSeconds < 60) return 'Baru saja'
  const diffInMinutes = Math.floor(diffInSeconds / 60)
  if (diffInMinutes < 60) return `${diffInMinutes} menit yang lalu`
  const diffInHours = Math.floor(diffInMinutes / 60)
  if (diffInHours < 24) return `${diffInHours} jam yang lalu`
  const diffInDays = Math.floor(diffInHours / 24)
  if (diffInDays < 30) return `${diffInDays} hari yang lalu`
  
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
}

function formatDateTime(dateString: string): string {
  if (!dateString) return '-'
  const date = new Date(dateString)
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export async function getMentorSubmissions(): Promise<SubmissionItem[]> {
  // Hanya admin/mentor; peran dibaca dari public.users, bukan dari klien.
  const access = await requireStaff()
  if (!access.ok) {
    return []
  }

  const supabase = await createClient()
  const managedBatchIds = await getManagedBatchIds(access.staff)

  let allowedTaskIds: string[] | null = null

  if (managedBatchIds !== null) {
    // 1. Batch yang ditugaskan ke mentor ini
    if (managedBatchIds.length === 0) {
      return []
    }

    const batchIds = managedBatchIds

    // 2. Fetch sessions in these batches
    const { data: sessions, error: sessError } = await supabase
      .from('sessions')
      .select('id')
      .in('batch_id', batchIds)

    if (sessError || !sessions || sessions.length === 0) {
      return []
    }

    const sessionIds = sessions.map(s => s.id)

    // 3. Fetch tasks in these sessions that are final projects
    const { data: tasks, error: taskError } = await supabase
      .from('tasks')
      .select('id')
      .in('session_id', sessionIds)
      .eq('is_final_project', true)

    if (taskError || !tasks || tasks.length === 0) {
      return []
    }

    allowedTaskIds = tasks.map(t => t.id)
  }

  // Build query
  let query = supabase
    .from('task_submissions')
    .select(`
      id,
      file_url,
      submission_type,
      submitted_at,
      feedback,
      feedback_at,
      feedback_by,
      users:user_id (
        id,
        full_name,
        email,
        avatar_url
      ),
      tasks:task_id!inner (
        id,
        title,
        description,
        deadline,
        is_final_project,
        session_id,
        sessions:session_id (
          id,
          title,
          batch_id,
          batches:batch_id (
            id,
            name,
            programs:program_id (
              name
            )
          )
        )
      ),
      manual_grades (
        id,
        score,
        component_name,
        graded_by,
        created_at
      )
    `)
    .order('submitted_at', { ascending: false })

  if (allowedTaskIds) {
    // Mentor tanpa tugas di batchnya tidak boleh jatuh ke query tanpa filter.
    if (allowedTaskIds.length === 0) {
      return []
    }
    query = query.in('task_id', allowedTaskIds)
  }

  const { data, error } = await query.eq('tasks.is_final_project', true)

  if (error || !data) {
    console.error('Error fetching submissions:', error)
    return []
  }

  const scoped = data.flatMap(sub => {
    const user = [sub.users].flat()[0]
    const task = [sub.tasks].flat()[0]
    const batchId = [task?.sessions].flat()[0]?.batch_id
    return task?.is_final_project && user?.id && batchId && (managedBatchIds === null || managedBatchIds.includes(batchId))
      ? [{ sub, batchId, userId: user.id }] : []
  })
  const packages = await getEnrollmentPackages(scoped.map(s => s.batchId), scoped.map(s => s.userId))
  const packageByOwner = new Map(packages.filter(p => p.package === 'complete').map(p => [`${p.batchId}/${p.userId}`, p]))
  const eligible = scoped.flatMap(s => {
    const pkg = packageByOwner.get(`${s.batchId}/${s.userId}`)
    return pkg ? [{ ...s, pkg }] : []
  })

  // Berkas privat hanya di-sign setelah cek batch dan Paket 3.
  const signedLinks = await signTaskSubmissionFiles(
    eligible.map(({ sub, userId }) => ({
      file: sub.submission_type === 'file_upload' ? parseSubmissionValue(sub.file_url).file : null,
      ownerId: userId,
    }))
  )

  return eligible.map(({ sub, pkg }, index) => {
    const studentObj = [sub.users].flat()[0]
    const taskObj = [sub.tasks].flat()[0]
    const sessionObj = [taskObj?.sessions].flat()[0]
    const batchObj = [sessionObj?.batches].flat()[0]
    const programObj = [batchObj?.programs].flat()[0]

    const gradeRecord = Array.isArray(sub.manual_grades) && sub.manual_grades.length > 0
      ? sub.manual_grades[0]
      : null

    const hasGrade = gradeRecord && gradeRecord.score !== null && gradeRecord.score !== undefined
    const scoreVal = hasGrade ? Number(gradeRecord.score) : null

    const fileUrl = sub.submission_type === 'file_upload'
      ? signedLinks[index]
      : parseSubmissionValue(sub.file_url).file || ''

    return {
      id: sub.id,
      student: studentObj?.full_name || 'Siswa',
      studentEmail: studentObj?.email || '-',
      studentAvatar: studentObj?.avatar_url || null,
      package: 'complete',
      packageLabel: pkg.packageLabel,
      task: taskObj?.title || 'Tugas',
      taskDescription: taskObj?.description || '',
      batch: batchObj?.name || 'Kelas / Batch',
      program: programObj?.name || '',
      status: hasGrade ? 'graded' : 'pending',
      score: scoreVal,
      time: formatRelativeTime(sub.submitted_at),
      submittedAt: formatDateTime(sub.submitted_at),
      isLate: isLateSubmission(taskObj?.deadline, sub.submitted_at),
      link: fileUrl,
      comment: sub.feedback || '',
    }
  })
}

export async function getSubmissionDetail(id: string): Promise<SubmissionDetail | null> {
  // Admin, atau mentor yang ditugaskan pada batch kiriman ini.
  const access = await requireSubmissionStaff(id)
  if (!access.ok || !access.submission.isFinalProject) return null
  const pkg = await getFinalProjectPackage(access.submission.batchId, access.submission.userId)
  if (!pkg) return null

  const supabase = await createClient()

  const { data, error } = await supabase
    .from('task_submissions')
    .select(`
      id,
      file_url,
      submission_type,
      submitted_at,
      feedback,
      feedback_at,
      feedback_by,
      users:user_id (
        id,
        full_name,
        email,
        avatar_url
      ),
      tasks:task_id (
        id,
        title,
        description,
        deadline,
        session_id,
        sessions:session_id (
          id,
          title,
          batch_id,
          batches:batch_id (
            id,
            name,
            programs:program_id (
              name
            )
          )
        )
      ),
      manual_grades (
        id,
        score,
        component_name,
        graded_by,
        created_at
      )
    `)
    .eq('id', id)
    .maybeSingle()

  if (error || !data) {
    console.error('Error fetching submission detail:', error)
    return null
  }

  const studentObj = (data.users as any) || {}
  const taskObj = (data.tasks as any) || {}
  const sessionObj = taskObj.sessions || {}
  const batchObj = sessionObj.batches || {}
  const programObj = batchObj.programs || {}

  const gradeRecord = Array.isArray(data.manual_grades) && data.manual_grades.length > 0
    ? data.manual_grades[0]
    : null

  const hasGrade = gradeRecord && gradeRecord.score !== null && gradeRecord.score !== undefined
  const scoreVal = hasGrade ? Number(gradeRecord.score) : null

  const parsedValue = parseSubmissionValue(data.file_url)
  const studentText = parsedValue.text
  let fileUrl = parsedValue.file
  if (data.submission_type === 'file_upload') {
    const [signedLink] = await signTaskSubmissionFiles([{ file: fileUrl, ownerId: access.submission.userId }])
    fileUrl = signedLink
  }

  return {
    id: data.id,
    student: studentObj.full_name || 'Siswa',
    studentEmail: studentObj.email || '-',
    studentAvatar: studentObj.avatar_url || null,
    packageLabel: pkg.packageLabel,
    task: {
      id: taskObj.id || '',
      title: taskObj.title || 'Tugas',
      description: taskObj.description || 'Tidak ada instruksi khusus untuk tugas ini.',
      dueDate: taskObj.deadline ? formatDateTime(taskObj.deadline) : 'Tidak ditentukan',
      batch: batchObj.name || 'Batch',
      program: programObj.name || '',
      session: sessionObj.title || '',
    },
    status: hasGrade ? 'graded' : 'pending',
    time: formatRelativeTime(data.submitted_at),
    submittedAt: formatDateTime(data.submitted_at),
    link: fileUrl || '',
    submissionType: data.submission_type || 'file_upload',
    answerText: studentText || ((data.submission_type === 'text' || data.submission_type === 'link') ? fileUrl : null),
    score: scoreVal,
    feedback: data.feedback || null,
    feedbackAt: data.feedback_at ? formatDateTime(data.feedback_at) : null,
    gradedBy: gradeRecord?.graded_by || null,
  }
}

export async function gradeSubmission(
  submissionId: string,
  score: number,
  feedback: string
): Promise<{ success: boolean; error?: string }> {
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100) {
    return { success: false, error: 'Nilai harus berupa angka antara 0 sampai 100.' }
  }
  if (typeof feedback !== 'string' || feedback.length > 5000) {
    return { success: false, error: 'Feedback tidak valid (maksimal 5000 karakter).' }
  }

  // 1. Hanya admin, atau mentor yang ditugaskan pada batch tugas ini
  const access = await requireSubmissionStaff(submissionId)
  if (!access.ok) {
    return { success: false, error: access.error }
  }

  const supabase = await createClient()
  const mentorId = access.staff.userId
  const studentId = access.submission.userId

  if (!access.submission.isFinalProject) return { success: false, error: 'Kiriman ini bukan proyek akhir.' }
  const pkg = await getFinalProjectPackage(access.submission.batchId, studentId)
  if (!pkg) return { success: false, error: 'Hak Paket 3 peserta belum terverifikasi.' }
  const enrollmentId = pkg.enrollmentId

  // 3. Upsert or create manual_grades
  const { data: existingGrade } = await supabase
    .from('manual_grades')
    .select('id')
    .eq('task_submission_id', submissionId)
    .maybeSingle()

  const componentName = access.submission.taskTitle

  if (existingGrade) {
    const { error: updateGradeError } = await supabase
      .from('manual_grades')
      .update({
        score,
        graded_by: mentorId,
        enrollment_id: enrollmentId,
      })
      .eq('id', existingGrade.id)

    if (updateGradeError) {
      return { success: false, error: `Gagal memperbarui nilai: ${updateGradeError.message}` }
    }
  } else {
    const { error: insertGradeError } = await supabase
      .from('manual_grades')
      .insert({
        task_submission_id: submissionId,
        score,
        component_name: componentName,
        graded_by: mentorId,
        enrollment_id: enrollmentId,
        weight_percentage: 100,
      })

    if (insertGradeError) {
      return { success: false, error: `Gagal menyimpan nilai: ${insertGradeError.message}` }
    }
  }

  // 4. Update feedback on task_submissions
  const { error: updateSubError } = await supabase
    .from('task_submissions')
    .update({
      feedback,
      feedback_by: mentorId,
      feedback_at: new Date().toISOString(),
    })
    .eq('id', submissionId)

  if (updateSubError) {
    return { success: false, error: `Gagal menyimpan feedback: ${updateSubError.message}` }
  }

  revalidatePath('/mentor/projects')
  revalidatePath(`/mentor/projects/${submissionId}`)

  await logAction(
    'mentor', 
    'Penilaian Proyek Akhir', 
    `Memberikan nilai ${score} untuk proyek akhir (Submission ID: ${submissionId})`, 
    { user_id: mentorId, target_id: submissionId }
  )

  return { success: true }
}
