// Bentuk data rekap nilai dari RPC admin_batch_grade_report (migrasi 20261126130000).
// Semua angka sudah dihitung di database; berkas ini hanya merapikan tipe dan menyiapkan baris ekspor.

export type GradeSettings = {
  passingGrade: number
  minAttendance: number
  weightAttendance: number
  weightTaskQuiz: number
  weightProject: number
}

export type GradeRow = {
  enrollmentId: string
  userId: string
  name: string
  email: string
  avatarUrl: string | null
  status: string
  tier: string | null
  quiz: number | null
  task: number | null
  finalProject: number | null
  taskQuiz: number | null
  attendance: number | null
  finalGrade: number | null
  eligible: boolean
  certificateNumber: string | null
  certificateStatus: string | null
}

export type BatchGradeReport = {
  batch: { id: string; name: string; programName: string | null; quizWeight: number; taskWeight: number }
  settings: GradeSettings
  rows: GradeRow[]
}

type Json = Record<string, unknown>

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function obj(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
}

/** Rapikan jsonb dari RPC. Nilai yang tidak sah menjadi null (bukan 0) supaya "belum ada nilai" tetap terlihat. */
export function normalizeBatchGradeReport(raw: unknown): BatchGradeReport | null {
  const root = obj(raw)
  const batch = obj(root.batch)
  const settings = obj(root.settings)
  const batchId = text(batch.id)
  if (!batchId) return null

  const rows = (Array.isArray(root.rows) ? root.rows : []).map((r): GradeRow => {
    const row = obj(r)
    return {
      enrollmentId: text(row.enrollment_id) ?? '',
      userId: text(row.user_id) ?? '',
      name: text(row.full_name) ?? 'Siswa',
      email: text(row.email) ?? '-',
      avatarUrl: text(row.avatar_url),
      status: text(row.status) ?? 'aktif',
      tier: text(row.tier),
      quiz: num(row.quiz_score),
      task: num(row.task_score),
      finalProject: num(row.project_score),
      taskQuiz: num(row.task_quiz_score),
      attendance: num(row.attendance_percentage),
      finalGrade: num(row.final_grade),
      eligible: row.eligible === true,
      certificateNumber: text(row.certificate_number),
      certificateStatus: text(row.certificate_status),
    }
  })

  return {
    batch: {
      id: batchId,
      name: text(batch.name) ?? 'Batch',
      programName: text(batch.program_name),
      quizWeight: num(batch.quiz_weight) ?? 50,
      taskWeight: num(batch.task_weight) ?? 50,
    },
    settings: {
      passingGrade: num(settings.passing_grade) ?? 70,
      minAttendance: num(settings.min_attendance) ?? 80,
      weightAttendance: num(settings.weight_attendance) ?? 10,
      weightTaskQuiz: num(settings.weight_task_quiz) ?? 40,
      weightProject: num(settings.weight_project) ?? 50,
    },
    rows,
  }
}

/** Urutan peringkat: nilai akhir tertinggi dulu, yang belum punya nilai di bawah. */
export function rankGradeRows(rows: GradeRow[]): GradeRow[] {
  return [...rows].sort((a, b) => (b.finalGrade ?? -1) - (a.finalGrade ?? -1) || a.name.localeCompare(b.name))
}

const STATUS_LABEL: Record<string, string> = {
  aktif: 'Aktif',
  lulus: 'Lulus',
  tidak_lulus: 'Tidak Lulus',
  mengundurkan_diri: 'Mengundurkan Diri',
  nonaktif: 'Nonaktif',
}

export function enrollmentStatusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status
}

/** Status kelulusan yang ditampilkan: status resmi di database, ditambah kelayakan bagi yang masih aktif. */
export function graduationLabel(row: Pick<GradeRow, 'status' | 'eligible'>): string {
  if (row.status === 'aktif') return row.eligible ? 'Aktif (memenuhi syarat lulus)' : 'Aktif (belum memenuhi syarat)'
  return enrollmentStatusLabel(row.status)
}

export function formatScore(value: number | null): string {
  return value === null ? '-' : String(Math.round(value * 100) / 100)
}

/** Baris Excel laporan akademik. Header memuat bobot nyata dari pengaturan dan batch. */
export function gradeReportToSheetRows(report: BatchGradeReport): Record<string, string | number>[] {
  const { settings, batch } = report
  const quizHeader = `Rata-rata Kuis (bobot batch ${batch.quizWeight})`
  const taskHeader = `Rata-rata Tugas (bobot batch ${batch.taskWeight})`
  const tqHeader = `Tugas & Kuis (${settings.weightTaskQuiz}%)`
  const projectHeader = `Proyek Akhir (${settings.weightProject}%)`
  const attHeader = `Kehadiran % (${settings.weightAttendance}%, min ${settings.minAttendance})`
  return rankGradeRows(report.rows).map((row) => ({
    'Nama Siswa': row.name,
    Email: row.email,
    [attHeader]: row.attendance ?? '-',
    [quizHeader]: row.quiz ?? '-',
    [taskHeader]: row.task ?? '-',
    [tqHeader]: row.taskQuiz ?? '-',
    [projectHeader]: row.finalProject ?? '-',
    [`Nilai Akhir (min ${settings.passingGrade})`]: row.finalGrade ?? '-',
    'Memenuhi Syarat Lulus': row.eligible ? 'YA' : 'TIDAK',
    'Status Kelulusan': enrollmentStatusLabel(row.status).toUpperCase(),
    'No. Sertifikat': row.certificateNumber ?? '-',
    'Status Sertifikat': row.certificateStatus ?? '-',
  }))
}
