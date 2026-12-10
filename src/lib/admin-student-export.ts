export type ExportStudent = {
  userId: string
  name: string
  email: string
  phone: string
  batch: string
  status: string
  joinedAt: string
  createdAt: string
  domicile?: string
  institution?: string
}
export type PrivateProfile = { phone?: string | null; domicile?: string | null; institution?: string | null; current_status?: string | null }
export type ParticipantDocs = { pas_foto?: string; ijazah?: string }

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000
const wibMonth = (date: Date) => new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 7)

export const currentJakartaMonth = (now = new Date()) => wibMonth(now)

export function inJakartaMonth(iso: string, month: string): boolean {
  const date = new Date(iso)
  return !Number.isNaN(date.getTime()) && wibMonth(date) === month
}

export function pickValue(priv?: string | null, pub?: string | null): string {
  return priv?.trim() || pub?.trim() || '-'
}

export function buildExportRows(
  students: ExportStudent[],
  profiles: Record<string, PrivateProfile | undefined>,
  docs: Record<string, ParticipantDocs | undefined>,
  group: string,
  month: string,
) {
  const withDocs = group === 'bootcamp'
  const headers = ['Nama', 'Email', 'WhatsApp', 'Domisili', 'Status Saat Ini', 'Instansi', 'Batch', 'Status Kepesertaan', 'Tanggal Daftar', ...(withDocs ? ['Pas Foto', 'Ijazah'] : [])]
  const rows = students.filter((s) => inJakartaMonth(s.createdAt, month)).map((s) => {
    const p = profiles[s.userId], d = docs[s.userId]
    return [
      s.name, s.email, pickValue(p?.phone, s.phone), pickValue(p?.domicile, s.domicile), pickValue(p?.current_status),
      pickValue(p?.institution, s.institution), s.batch, s.status, s.joinedAt,
      ...(withDocs ? [d?.pas_foto ? 'Sudah' : 'Belum', d?.ijazah ? 'Sudah' : 'Belum'] : []),
    ]
  })
  return { headers, rows }
}
