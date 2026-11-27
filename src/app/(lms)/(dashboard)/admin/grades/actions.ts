'use server'

import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { normalizeBatchGradeReport, type BatchGradeReport } from '@/lib/grade-report'

const ADMIN_ONLY = 'Akses ditolak: rekap nilai hanya untuk admin.'

export type GradeBatchOption = { id: string; name: string }

/** Pesan dari RPC (ditulis dalam bahasa Indonesia di migrasi) boleh diteruskan; selain itu pesan umum. */
function rpcMessage(error: { code?: string; message?: string } | null, fallback: string): string {
  const known = new Set(['42501', '23514', '22023', 'P0002'])
  return error?.code && known.has(error.code) && error.message ? error.message : fallback
}

/** Daftar batch untuk pilihan di halaman nilai/laporan. Hanya admin. */
export async function getGradeBatchOptions(): Promise<{ data: GradeBatchOption[]; error: string | null }> {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { data: [], error: ADMIN_ONLY }
  const { data, error } = await auth.sessionClient
    .from('batches')
    .select('id, name')
    .order('created_at', { ascending: false })
  if (error || !Array.isArray(data)) return { data: [], error: 'Daftar batch belum dapat dimuat.' }
  return {
    data: data
      .filter((b) => isStrictUuid(b.id))
      .map((b) => ({ id: b.id as string, name: (b.name as string) || 'Tanpa nama' })),
    error: null,
  }
}

/**
 * Rekap nilai satu batch dari database: komponen kuis/tugas/proyek, presensi, nilai akhir,
 * kelayakan lulus, dan sertifikat. Nilai akhir dihitung ulang di database sebelum dibaca.
 */
export async function getBatchGradeReport(batchId: string): Promise<{ data: BatchGradeReport | null; error: string | null }> {
  if (!isStrictUuid(batchId)) return { data: null, error: 'Batch tidak valid.' }
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { data: null, error: ADMIN_ONLY }
  const { data, error } = await auth.sessionClient.rpc('admin_batch_grade_report', { p_batch_id: batchId })
  if (error) return { data: null, error: rpcMessage(error, 'Rekap nilai belum dapat dimuat.') }
  const report = normalizeBatchGradeReport(data)
  if (!report) return { data: null, error: 'Rekap nilai belum dapat dimuat.' }
  return { data: report, error: null }
}

export type GraduationResult = { passed: number; failed: number; unchanged: number }

/**
 * Tetapkan kelulusan batch di database: yang memenuhi syarat (nilai akhir & presensi) jadi lulus,
 * peserta aktif lainnya jadi tidak_lulus bila markFailed. Tercatat di audit_logs oleh RPC.
 */
export async function finalizeBatchGraduation(
  batchId: string,
  markFailed: boolean
): Promise<{ data: GraduationResult | null; error: string | null }> {
  if (!isStrictUuid(batchId)) return { data: null, error: 'Batch tidak valid.' }
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { data: null, error: ADMIN_ONLY }
  const { data, error } = await auth.sessionClient.rpc('admin_finalize_batch_graduation', {
    p_batch_id: batchId,
    p_mark_failed: markFailed === true,
  })
  if (error || !data || typeof data !== 'object') {
    return { data: null, error: rpcMessage(error, 'Penetapan kelulusan gagal.') }
  }
  const result = data as Record<string, unknown>
  return {
    data: {
      passed: Number(result.passed) || 0,
      failed: Number(result.failed) || 0,
      unchanged: Number(result.unchanged) || 0,
    },
    error: null,
  }
}
