'use server'

import { createAdminClient } from '@/utils/supabase/admin'
import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import {
  summarizeAttendance,
  type AttendanceRecap,
  type RecapAttendanceRow,
  type RecapEnrollmentRow,
  type RecapSessionRow,
} from '@/lib/attendance-recap'

const ADMIN_ONLY = 'Akses ditolak: rekap presensi hanya untuk admin.'

export async function getAverageAttendance(): Promise<{ data: number | null; error: string | null }> {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { data: null, error: ADMIN_ONLY }

  try {
    const result = await auth.sessionClient.rpc('admin_average_attendance_v1')
    if (result?.status === 200 && result.error === null) {
      const { data } = result
      if (data === null || (typeof data === 'number' && Number.isInteger(data) && data >= 0 && data <= 100)) {
        return { data, error: null }
      }
    }
  } catch {
    // Kegagalan transport memakai pesan yang sama dengan respons RPC yang gagal.
  }
  return { data: null, error: 'Rata-rata kehadiran belum dapat dimuat.' }
}

export type AttendanceBatchOption = {
  id: string
  name: string
  programName: string
  status: string | null
  startDate: string | null
}

/** Daftar batch untuk filter rekap presensi. Hanya admin. */
export async function getAttendanceBatchOptions(): Promise<{ data: AttendanceBatchOption[]; error: string | null }> {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { data: [], error: ADMIN_ONLY }
  const { data, error } = await createAdminClient()
    .from('batches')
    .select('id, name, status, start_date, programs(name)')
    .order('start_date', { ascending: false, nullsFirst: false })
  if (error || !Array.isArray(data)) return { data: [], error: 'Daftar batch belum dapat dimuat.' }
  return {
    data: data
      .filter(b => isStrictUuid(b.id))
      .map(b => {
        const program = Array.isArray(b.programs) ? b.programs[0] : b.programs
        return {
          id: b.id as string,
          name: (b.name as string) || 'Tanpa nama',
          programName: (program as { name?: string } | null)?.name || 'Tanpa program',
          status: (b.status as string | null) ?? null,
          startDate: (b.start_date as string | null) ?? null,
        }
      }),
    error: null,
  }
}

/** Matriks kehadiran nyata satu batch dari tabel sessions, enrollments, users, dan attendances. Hanya admin. */
export async function getAttendanceRecap(batchId: string): Promise<{ data: AttendanceRecap | null; error: string | null }> {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { data: null, error: ADMIN_ONLY }
  if (!isStrictUuid(batchId)) return { data: null, error: 'Batch tidak valid.' }

  const db = createAdminClient()
  const [sessions, enrollments] = await Promise.all([
    db.from('sessions')
      .select('id, order_number, title, scheduled_at, status, started_at, ended_at')
      .eq('batch_id', batchId)
      .order('order_number', { ascending: true }),
    db.from('enrollments')
      .select('id, user_id, status, attendance_percentage, users(full_name, email)')
      .eq('batch_id', batchId),
  ])
  if (sessions.error || enrollments.error || !Array.isArray(sessions.data) || !Array.isArray(enrollments.data)) {
    return { data: null, error: 'Rekap presensi belum dapat dimuat.' }
  }

  const sessionIds = sessions.data.map(s => s.id).filter(isStrictUuid)
  let attendances: RecapAttendanceRow[] = []
  if (sessionIds.length > 0) {
    const result = await db.from('attendances').select('session_id, user_id').in('session_id', sessionIds)
    if (result.error || !Array.isArray(result.data)) return { data: null, error: 'Data presensi belum dapat dimuat.' }
    attendances = result.data as RecapAttendanceRow[]
  }

  return {
    data: summarizeAttendance(
      sessions.data as RecapSessionRow[],
      enrollments.data as RecapEnrollmentRow[],
      attendances,
    ),
    error: null,
  }
}
