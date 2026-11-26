// Nilai kanonik enum public.enrollment_status (sejak migrasi 20261126120000).
// Varian lama berspasi ('tidak lulus', 'mengundurkan diri') dinormalkan ke garis bawah.
export const ENROLLMENT_STATUSES = ['aktif', 'lulus', 'tidak_lulus', 'mengundurkan_diri', 'nonaktif'] as const

export type EnrollmentStatusValue = (typeof ENROLLMENT_STATUSES)[number]

export const ENROLLMENT_STATUS_LABELS: Record<EnrollmentStatusValue, string> = {
  aktif: 'Aktif',
  lulus: 'Lulus',
  tidak_lulus: 'Tidak Lulus',
  mengundurkan_diri: 'Mengundurkan Diri',
  nonaktif: 'Nonaktif',
}

/** Ubah nilai dari DB atau label tampilan menjadi nilai enum kanonik; null bila tidak dikenal. */
export function normalizeEnrollmentStatus(value: unknown): EnrollmentStatusValue | null {
  if (typeof value !== 'string') return null
  const key = value.trim().toLowerCase().replace(/\s+/g, '_')
  return (ENROLLMENT_STATUSES as readonly string[]).includes(key) ? (key as EnrollmentStatusValue) : null
}
