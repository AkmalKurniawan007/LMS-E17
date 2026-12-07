// Rekap presensi per batch. Aturannya sama dengan fungsi SQL public.app_recalc_batch_attendance:
// sesi dihitung "sudah berlangsung" bila statusnya bukan not_started/cancelled, sudah punya
// started_at/ended_at, atau sudah ada minimal satu presensi. Persentase = sesi dihadiri / sesi berlangsung.
import { ENROLLMENT_STATUS_LABELS, normalizeEnrollmentStatus } from './enrollment-status'

export type RecapSessionRow = {
  id: string
  order_number: number | null
  title: string | null
  scheduled_at: string | null
  status: string | null
  started_at: string | null
  ended_at: string | null
}

export type RecapEnrollmentRow = {
  id: string
  user_id: string
  status: string | null
  attendance_percentage: number | string | null
  users?: { full_name?: string | null; email?: string | null } | { full_name?: string | null; email?: string | null }[] | null
}

export type RecapAttendanceRow = { session_id: string; user_id: string }

export type RecapCell = 'present' | 'absent' | 'upcoming'

export type AttendanceRecap = {
  sessions: { id: string; label: string; title: string; scheduledAt: string | null; held: boolean }[]
  heldCount: number
  students: {
    enrollmentId: string
    userId: string
    name: string
    email: string
    statusLabel: string
    cells: RecapCell[]
    attended: number
    /** Nilai enrollments.attendance_percentage yang sah, null bila kosong atau di luar rentang. */
    storedPercentage: number | null
    /** Hitungan ulang dari data presensi, null bila belum ada sesi yang berlangsung. */
    computedPercentage: number | null
    /** Yang ditampilkan: nilai DB bila ada, selain itu hitungan ulang. */
    percentage: number | null
  }[]
}

const NOT_HELD_STATUSES = new Set(['not_started', 'cancelled'])

export function isSessionHeld(session: RecapSessionRow, sessionsWithAttendance: ReadonlySet<string>): boolean {
  if (sessionsWithAttendance.has(session.id)) return true
  if (session.started_at || session.ended_at) return true
  return !NOT_HELD_STATUSES.has(session.status ?? 'not_started')
}

export function attendancePercentage(attended: number, held: number): number | null {
  if (held <= 0) return null
  return Math.round((attended * 10000) / held) / 100
}

function toStoredPercentage(value: unknown): number | null {
  // shortcut: Number bisa membulatkan nilai di luar rentang ke 0/100; pakai desimal presisi jika batas subpresisi perlu dibedakan.
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof number === 'number' && number >= 0 && number <= 100 ? number : null
}

export function summarizeAttendance(
  sessionRows: readonly RecapSessionRow[],
  enrollmentRows: readonly RecapEnrollmentRow[],
  attendanceRows: readonly RecapAttendanceRow[],
): AttendanceRecap {
  const ordered = [...sessionRows].sort((a, b) => (a.order_number ?? 0) - (b.order_number ?? 0))
  const sessionIds = new Set(ordered.map(s => s.id))
  const present = new Set<string>()
  const withAttendance = new Set<string>()
  for (const row of attendanceRows) {
    if (!sessionIds.has(row.session_id)) continue
    present.add(`${row.user_id}:${row.session_id}`)
    withAttendance.add(row.session_id)
  }
  const sessions = ordered.map((s, i) => ({
    id: s.id,
    label: `S${s.order_number ?? i + 1}`,
    title: s.title || `Sesi ${s.order_number ?? i + 1}`,
    scheduledAt: s.scheduled_at,
    held: isSessionHeld(s, withAttendance),
  }))
  const heldCount = sessions.filter(s => s.held).length

  const students = enrollmentRows.map(e => {
    const user = Array.isArray(e.users) ? e.users[0] : e.users
    const cells: RecapCell[] = sessions.map(s =>
      present.has(`${e.user_id}:${s.id}`) ? 'present' : s.held ? 'absent' : 'upcoming',
    )
    const attended = cells.filter(c => c === 'present').length
    const computedPercentage = attendancePercentage(attended, heldCount)
    const storedPercentage = toStoredPercentage(e.attendance_percentage)
    const status = normalizeEnrollmentStatus(e.status)
    return {
      enrollmentId: e.id,
      userId: e.user_id,
      name: user?.full_name || user?.email || 'Tanpa nama',
      email: user?.email || '',
      statusLabel: status ? ENROLLMENT_STATUS_LABELS[status] : '-',
      cells,
      attended,
      storedPercentage,
      computedPercentage,
      percentage: storedPercentage ?? computedPercentage,
    }
  }).sort((a, b) => a.name.localeCompare(b.name, 'id'))

  return { sessions, heldCount, students }
}
