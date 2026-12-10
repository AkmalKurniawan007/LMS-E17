import 'server-only'
import { createAdminClient } from '@/utils/supabase/admin'
import { sendEmail, generateClassReminderEmailHtml } from '@/lib/email-service'
import { sendInAppNotification } from '@/lib/notifications.server'
import { serviceEffectiveEnrollmentTier } from '@/lib/enrollment-authority.server'
import { describeSessionLocation, OFFICE_SELECT, type Office } from '@/lib/session-location'

// Internal worker, NOT a Server Action. Only verified admin/cron entry points may call it.
export interface ClassReminderResult {
  sessionId: string
  batchName: string
  sessionTitle: string
  mentorsNotified: number
  studentsNotified: number
  status: 'sent' | 'skipped' | 'failed'
  error?: string
}
export interface DailyReminderSummary {
  success: boolean
  targetDate: string
  totalSessions: number
  totalEmailsSent: number
  results: ClassReminderResult[]
  error?: string
}
export type ReminderOptions = { targetDate?: string; forceResend?: boolean }

export function isReminderOptions(value: unknown): value is ReminderOptions | undefined {
  if (value === undefined) return true
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const options = value as ReminderOptions
  if (options.forceResend !== undefined && typeof options.forceResend !== 'boolean') return false
  if (options.targetDate !== undefined) {
    if (typeof options.targetDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(options.targetDate)) return false
    const date = new Date(`${options.targetDate}T00:00:00.000Z`)
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== options.targetDate) return false
  }
  return true
}

export async function getTodayWibDateString(): Promise<string> {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export async function sendDailyClassReminders(options?: ReminderOptions): Promise<DailyReminderSummary> {
  if (!isReminderOptions(options)) return { success: false, targetDate: '', totalSessions: 0, totalEmailsSent: 0, results: [], error: 'Parameter pengingat tidak valid.' }
  const targetDate = options?.targetDate || await getTodayWibDateString()
  const forceResend = options?.forceResend || false
  const admin = createAdminClient()
  try {
    const { data: sessions, error: sessionError } = await admin.from('sessions')
      .select('id, order_number, title, description, format, scheduled_at, start_time, end_time, session_type, location_type, location_name, location_maps_url, meeting_link, status, batch_id, batches(id, name, status, program_id, programs(id, name))')
      .gte('scheduled_at', `${targetDate}T00:00:00+07:00`).lte('scheduled_at', `${targetDate}T23:59:59+07:00`).neq('status', 'cancelled')
    if (sessionError) throw sessionError
    let office: Office | null = null
    if ((sessions || []).some(s => s.session_type === 'offline' && s.location_type === 'kantor')) {
      const { data } = await admin.from('global_settings').select(OFFICE_SELECT).eq('id', 1).maybeSingle()
      office = data as Office | null
    }
    const results: ClassReminderResult[] = []
    let totalEmailsSent = 0
    for (const session of sessions || []) {
      const batch = Array.isArray(session.batches) ? session.batches[0] : session.batches
      const program = Array.isArray((batch as any)?.programs) ? (batch as any).programs[0] : (batch as any)?.programs
      const batchName = batch?.name || 'Batch'
      const programName = program?.name || 'Program Pelatihan'
      if (!forceResend) {
        const { data: existingLog, error: logError } = await admin.from('class_reminder_logs')
          .select('id').eq('session_id', session.id).eq('reminder_date', targetDate).maybeSingle()
        if (logError) throw logError
        if (existingLog) {
          results.push({ sessionId: session.id, batchName, sessionTitle: session.title, mentorsNotified: 0, studentsNotified: 0, status: 'skipped' })
          continue
        }
      }
      const { data: mentorRows, error: mentorError } = await admin.from('batch_mentors')
        .select('mentor_id, users:mentor_id(id, email, full_name, role)').eq('batch_id', session.batch_id)
      const { data: enrollmentRows, error: enrollmentError } = await admin.from('enrollments')
        .select('id, user_id, batch_id, tier, status, checkout_order_id, users:user_id(id, email, full_name)').eq('batch_id', session.batch_id).eq('status', 'aktif')
      // Never send meeting links using error+data or unverified enrollment tiers.
      if (mentorError || enrollmentError) throw mentorError || enrollmentError
      const scheduled = new Date(session.scheduled_at)
      const dateFormatted = scheduled.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      const timeFormatted = session.start_time && session.end_time
        ? `${session.start_time.slice(0, 5)} - ${session.end_time.slice(0, 5)} WIB`
        : scheduled.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB'
      const mentorEmails: string[] = [], studentEmails: string[] = []
      for (const row of mentorRows || []) {
        const user = Array.isArray(row.users) ? row.users[0] : row.users
        if (!user?.email || user.id !== row.mentor_id || user.role !== 'mentor') continue
        const html = generateClassReminderEmailHtml({ recipientName: user.full_name || 'Mentor', role: 'mentor', programName, batchName,
          sessionNumber: session.order_number, sessionTitle: session.title, dateFormatted, timeFormatted, sessionType: session.session_type || 'online', meetingLink: session.meeting_link, location: describeSessionLocation(session, office) })
        await sendEmail({ to: user.email, subject: `[Pengingat Mengajar] Sesi ${session.order_number}: ${session.title} - ${batchName}`, html })
        await sendInAppNotification({ userId: user.id, title: `Jadwal Mengajar Hari Ini: Sesi ${session.order_number}`,
          message: `Anda dijadwalkan mengajar "${session.title}" (${batchName}) pada pukul ${timeFormatted}.`,
          actionUrl: `/mentor/batches/${session.batch_id}/sessions/${session.id}` })
        mentorEmails.push(user.email); totalEmailsSent++
      }
      const students = []
      for (const row of enrollmentRows || []) {
        if (row.batch_id !== session.batch_id || !await serviceEffectiveEnrollmentTier(admin, row, batch?.program_id)) continue
        const user = Array.isArray(row.users) ? row.users[0] : row.users
        if (!user?.email || user.id !== row.user_id) continue
        students.push(user)
      }
      const sessionType = session.session_type || 'online'
      let blockedStudents: Set<string> | null = null
      if (students.length && session.meeting_link && ['online', 'hybrid'].includes(sessionType.toLowerCase())) {
        // The gate is per user: a marker can belong to a different batch than this session.
        const studentIds = new Set<string>(students.map(user => user.id))
        try {
          const { data, error } = await admin.rpc('bootcamp_reminder_blocked_users_v1', { p_user_ids: [...studentIds] })
          if (error === null && Array.isArray(data) && data.every(id => studentIds.has(id))) {
            blockedStudents = new Set(data)
          }
        } catch { /* Keep the dashboard-only fallback on transport failure. */ }
        if (!blockedStudents) console.error('[CLASS REMINDER] Status dokumen tidak diketahui; hanya tautan Dashboard LMS dikirim ke siswa.')
      }
      for (const user of students) {
        const html = generateClassReminderEmailHtml({ recipientName: user.full_name || 'Siswa', role: 'siswa', programName, batchName,
          sessionNumber: session.order_number, sessionTitle: session.title, dateFormatted, timeFormatted, sessionType, location: describeSessionLocation(session, office),
          meetingLink: blockedStudents && !blockedStudents.has(user.id) ? session.meeting_link : null })
        await sendEmail({ to: user.email, subject: `[Pengingat Kelas] Sesi ${session.order_number}: ${session.title} - ${batchName}`, html })
        await sendInAppNotification({ userId: user.id, title: `Kelas Hari Ini: Sesi ${session.order_number}`,
          message: `Sesi "${session.title}" (${batchName}) akan dimulai pada pukul ${timeFormatted}. Siapkan diri Anda!`, actionUrl: `/siswa/learn/${session.id}` })
        studentEmails.push(user.email); totalEmailsSent++
      }
      // Existing non-atomic send/log lifecycle remains a residual; no retry is added here.
      try {
        await admin.from('class_reminder_logs').upsert({ session_id: session.id, batch_id: session.batch_id, reminder_date: targetDate,
          total_recipients: mentorEmails.length + studentEmails.length, mentor_recipients: mentorEmails, student_recipients: studentEmails,
          status: 'sent', sent_at: new Date().toISOString() }, { onConflict: 'session_id,reminder_date' })
      } catch (error) { console.error('[CLASS REMINDER] Gagal mencatat log:', error) }
      results.push({ sessionId: session.id, batchName, sessionTitle: session.title, mentorsNotified: mentorEmails.length, studentsNotified: studentEmails.length, status: 'sent' })
    }
    return { success: true, targetDate, totalSessions: sessions?.length || 0, totalEmailsSent, results }
  } catch (error) {
    console.error('[CLASS REMINDER] Gagal memproses pengingat:', error)
    return { success: false, targetDate, totalSessions: 0, totalEmailsSent: 0, results: [], error: 'Gagal memproses pengingat kelas.' }
  }
}

export async function getTodayScheduledClassesWithStatus() {
  const targetDate = await getTodayWibDateString()
  const admin = createAdminClient()
  const { data: sessions, error } = await admin.from('sessions')
    .select('id, order_number, title, scheduled_at, start_time, end_time, session_type, meeting_link, status, batch_id, batches(id, name, programs(name))')
    .gte('scheduled_at', `${targetDate}T00:00:00+07:00`).lte('scheduled_at', `${targetDate}T23:59:59+07:00`).neq('status', 'cancelled').order('scheduled_at', { ascending: true })
  if (error) return { targetDate, sessions: [], error: 'Gagal memuat jadwal kelas.' }
  if (!sessions?.length) return { targetDate, sessions: [] }
  const { data: logs, error: logError } = await admin.from('class_reminder_logs')
    .select('*').in('session_id', sessions.map(s => s.id)).eq('reminder_date', targetDate)
  if (logError) return { targetDate, sessions: [], error: 'Gagal memuat status pengingat.' }
  const logMap = new Map((logs || []).map(l => [l.session_id, l]))
  return { targetDate, sessions: sessions.map(s => {
    const log = logMap.get(s.id)
    const batch = Array.isArray(s.batches) ? s.batches[0] : s.batches
    const program = Array.isArray((batch as any)?.programs) ? (batch as any).programs[0] : (batch as any)?.programs
    return { id: s.id, orderNumber: s.order_number, title: s.title, scheduledAt: s.scheduled_at, startTime: s.start_time, endTime: s.end_time,
      sessionType: s.session_type, meetingLink: s.meeting_link, batchName: batch?.name || 'Batch', programName: program?.name || 'Program',
      reminderSent: !!log, sentAt: log?.sent_at || null, totalRecipients: log?.total_recipients || 0 }
  }) }
}
