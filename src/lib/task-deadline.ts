import { resolveBatchTimezone } from '@/lib/session-schedule-window'

export function submissionClosed(deadline: string | null, graceHours: number, now = Date.now()) {
  return !!deadline && now > Date.parse(deadline) + graceHours * 3_600_000
}

export function isLateSubmission(deadline: string | null, submittedAt: string | null) {
  return !!submittedAt && submissionClosed(deadline, 0, Date.parse(submittedAt))
}

export function taskDeadline(deadline: string | null, graceHours: number, timezone?: string, submittedAt?: string) {
  if (!deadline) return { label: 'Tidak ada', closed: false, notice: '' }
  const zone = resolveBatchTimezone(timezone) ?? { label: 'WIB', offsetMinutes: 420 }
  const format = (ms: number) => new Date(ms + zone.offsetMinutes * 60_000).toLocaleString('id-ID', {
    timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short',
  }) + ' ' + zone.label
  const now = Date.now()
  const closed = submissionClosed(deadline, graceHours, now)
  const due = Date.parse(deadline)
  let notice = ''
  if (isLateSubmission(deadline, submittedAt ?? null)) notice = 'Terlambat'
  else if (!submittedAt && now > due && !closed) {
    notice = `Terlambat (masih bisa dikumpulkan sampai ${format(due + graceHours * 3_600_000)})`
  }
  return { label: format(due), closed, notice }
}
