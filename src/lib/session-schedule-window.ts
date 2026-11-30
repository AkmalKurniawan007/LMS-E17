// Pure helpers: batch timezone, derived batch status and session start window.
// scheduled_at is a UTC calendar-date token (see admin session-schedule.ts);
// start_time/end_time are wall-clock times in the batch timezone.
import { sessionDateToken } from '@/app/(lms)/(dashboard)/admin/batches/[batchId]/session-schedule'

export type BatchTimezone = { label: 'WIB' | 'WITA' | 'WIT'; offsetMinutes: number }
export type BatchStatus = 'akan_datang' | 'berjalan' | 'selesai'

export const BATCH_STATUS_LABELS: Record<BatchStatus, string> = {
  akan_datang: 'Akan Datang',
  berjalan: 'Berjalan',
  selesai: 'Selesai',
}

export const SESSION_START_LEAD_MINUTES = 15
const MIN = 60_000
const ZONES: Record<string, BatchTimezone> = {
  wib: { label: 'WIB', offsetMinutes: 420 },
  'asia/jakarta': { label: 'WIB', offsetMinutes: 420 },
  wita: { label: 'WITA', offsetMinutes: 480 },
  'asia/makassar': { label: 'WITA', offsetMinutes: 480 },
  wit: { label: 'WIT', offsetMinutes: 540 },
  'asia/jayapura': { label: 'WIT', offsetMinutes: 540 },
}

/** Empty/null defaults to WIB; unknown names return null (callers fail closed). */
export function resolveBatchTimezone(value: string | null | undefined): BatchTimezone | null {
  const key = (value ?? '').trim().toLowerCase()
  return key ? ZONES[key] ?? null : ZONES.wib
}

function dayToken(value: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '')
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

export function deriveBatchStatus(
  batch: { start_date: string | null; end_date: string | null; timezone?: string | null },
  now: Date = new Date(),
): BatchStatus | null {
  const tz = resolveBatchTimezone(batch.timezone)
  const start = dayToken(batch.start_date)
  if (!tz || !start) return null
  const today = new Date(now.getTime() + tz.offsetMinutes * MIN).toISOString().slice(0, 10)
  if (today < start) return 'akan_datang'
  const end = dayToken(batch.end_date)
  return end && today > end ? 'selesai' : 'berjalan'
}

function parseTime(value: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec((value ?? '').trim())
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

type ScheduleInput = { scheduled_at: string | null; start_time: string | null; end_time: string | null }

/** Wall-clock minutes encoded as UTC ms (not real instants) plus real start/end instants. */
function scheduleParts(s: ScheduleInput, tz: BatchTimezone) {
  const token = sessionDateToken(s.scheduled_at)
  const a = parseTime(s.start_time), b = parseTime(s.end_time)
  if (!token || a === null || b === null || b <= a) return null
  const dayMs = Date.parse(`${token}T00:00:00.000Z`)
  const wallStart = dayMs + a * MIN
  return { wallStart, startMs: wallStart - tz.offsetMinutes * MIN, endMs: dayMs + b * MIN - tz.offsetMinutes * MIN }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}.${String(min % 60).padStart(2, '0')}`

export function formatSessionTimeRange(s: ScheduleInput, timezone: string | null | undefined): string {
  const tz = resolveBatchTimezone(timezone)
  const a = parseTime(s.start_time), b = parseTime(s.end_time)
  return tz && a !== null && b !== null ? `${hhmm(a)}–${hhmm(b)} ${tz.label}` : ''
}

export type SessionStartState = {
  canStart: boolean
  reason: 'incomplete' | 'early' | 'ended' | null
  message: string
}

/** Start opens 15 min before the scheduled start and closes at the scheduled end (exclusive). */
export function sessionStartState(s: ScheduleInput, timezone: string | null | undefined, now: Date = new Date()): SessionStartState {
  const tz = resolveBatchTimezone(timezone)
  const p = tz ? scheduleParts(s, tz) : null
  if (!tz || !p) return { canStart: false, reason: 'incomplete', message: 'Jadwal belum lengkap' }
  const t = now.getTime()
  const opens = p.startMs - SESSION_START_LEAD_MINUTES * MIN
  if (t >= p.endMs) return { canStart: false, reason: 'ended', message: 'Jadwal sesi sudah lewat' }
  if (t < opens) {
    const w = new Date(p.wallStart - SESSION_START_LEAD_MINUTES * MIN)
    const clock = `${String(w.getUTCHours()).padStart(2, '0')}.${String(w.getUTCMinutes()).padStart(2, '0')}`
    return { canStart: false, reason: 'early', message: `Bisa dimulai ${w.getUTCDate()} ${MONTHS[w.getUTCMonth()]} pukul ${clock} ${tz.label}` }
  }
  return { canStart: true, reason: null, message: '' }
}
