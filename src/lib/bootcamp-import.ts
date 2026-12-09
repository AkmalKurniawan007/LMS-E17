export const BOOTCAMP_STATUS_OPTIONS = ['Pelajar', 'Mahasiswa', 'Fresh Graduate', 'Karyawan', 'Umum'] as const
export const BOOTCAMP_IMPORT_COLUMNS = ['email', 'full_name', 'whatsapp', 'domisili', 'status', 'instansi'] as const
export const MAX_BOOTCAMP_IMPORT_ROWS = 500

export type BootcampStatus = (typeof BOOTCAMP_STATUS_OPTIONS)[number]
export type BootcampRow = {
  row: number
  email: string
  full_name: string
  whatsapp: string
  domisili: string
  status: BootcampStatus
  instansi: string
}

type Column = (typeof BOOTCAMP_IMPORT_COLUMNS)[number]
type ImportError = { row: number; field: string; message: string }
const CONTROL = /\p{Cc}/u
const EMAIL = /^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const WHATSAPP = /^(?:\+62|62|0)8[0-9]{7,12}$/

function text(value: unknown): string | undefined {
  if (value == null) return ''
  if (typeof value === 'string' && !CONTROL.test(value)) return value.trim()
}

function whatsappText(value: unknown): string {
  if (typeof value !== 'number') return text(value)?.replace(/([0-9])[\p{Zs}-]+(?=[0-9])/gu, '$1') ?? ''
  if (!Number.isSafeInteger(value) || value <= 0) return ''
  const digits = String(value)
  // Excel menghilangkan nol awal saat nomor lokal disimpan sebagai angka.
  return digits.startsWith('8') ? '0' + digits : digits
}

export function parseBootcampRows(records: unknown[]): { rows: BootcampRow[]; errors: ImportError[] } {
  if (records.length > MAX_BOOTCAMP_IMPORT_ROWS) {
    return { rows: [], errors: [{ row: 0, field: 'file', message: `Maksimal ${MAX_BOOTCAMP_IMPORT_ROWS} baris per file` }] }
  }
  if (records.length === 0) return { rows: [], errors: [] }

  const headers = new Set<Column>()
  const inputs: { row: number; cells?: Partial<Record<Column, unknown>> }[] = []
  for (const [index, record] of records.entries()) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      inputs.push({ row: index + 2 })
      continue
    }
    const cells: Partial<Record<Column, unknown>> = {}
    for (const [key, value] of Object.entries(record)) {
      const header = text(key)?.toLowerCase().replace(/[\p{Zs}_]+/gu, '_')
      // SheetJS menambahkan akhiran _1, _2, dst. pada header duplikat.
      const base = header?.replace(/_[0-9]+$/, '')
      const column = BOOTCAMP_IMPORT_COLUMNS.find((candidate) => candidate === base)
      if (!column) continue
      if (header !== column || column in cells) {
        const name = header === column ? column : `${column} (${header})`
        return { rows: [], errors: [{ row: 0, field: 'header', message: `Kolom ganda atau bentrok: ${name}. Ubah nama atau hapus kolom tambahan.` }] }
      }
      headers.add(column)
      cells[column] = value
    }
    // SheetJS melewati baris kosong tetapi menyimpan indeks baris asli (mulai dari nol).
    const descriptor = Object.getOwnPropertyDescriptor(record, '__rowNum__')
    const indexInSheet: unknown = descriptor?.enumerable === false ? descriptor.value : undefined
    const row = typeof indexInSheet === 'number' && Number.isSafeInteger(indexInSheet) && indexInSheet >= 1
      ? indexInSheet + 1 : index + 2
    inputs.push({ row, cells })
  }

  const missing = BOOTCAMP_IMPORT_COLUMNS.filter((column) => column !== 'instansi' && !headers.has(column))
  if (missing.length && inputs.some(({ cells }) => cells)) {
    return { rows: [], errors: [{ row: 0, field: 'header', message: `Kolom wajib tidak ditemukan: ${missing.join(', ')}` }] }
  }

  const rows: BootcampRow[] = []
  const errors: ImportError[] = []
  const seenEmails = new Set<string>()
  for (const { row, cells } of inputs) {
    const addError = (field: string, message: string) => errors.push({ row, field, message })
    if (!cells) {
      addError('row', 'Format baris tidak valid')
      continue
    }
    if (Object.values(cells).every((value) => text(value) === '')) continue

    const before = errors.length
    const email = text(cells.email)?.toLowerCase() ?? ''
    const full_name = text(cells.full_name) ?? ''
    const whatsapp = whatsappText(cells.whatsapp)
    const domisili = text(cells.domisili) ?? ''
    const currentStatus = text(cells.status)?.toLowerCase()
    const status = BOOTCAMP_STATUS_OPTIONS.find((option) => option.toLowerCase() === currentStatus)
    const instansi = text(cells.instansi)

    if (email.length > 254 || email.indexOf('@') > 64 || !EMAIL.test(email)) {
      addError('email', 'Format email tidak valid')
    } else if (seenEmails.has(email)) {
      addError('email', 'Email ganda dalam file')
    } else {
      seenEmails.add(email)
    }
    if (!full_name || [...full_name].length > 200) addError('full_name', 'Nama lengkap harus berupa teks 1–200 karakter')
    if (!WHATSAPP.test(whatsapp)) addError('whatsapp', 'Format nomor WhatsApp tidak valid')
    if (!domisili || [...domisili].length > 200) addError('domisili', 'Domisili harus berupa teks 1–200 karakter')
    if (!status) addError('status', `Status harus salah satu: ${BOOTCAMP_STATUS_OPTIONS.join(', ')}`)
    if (instansi === undefined || [...instansi].length > 200) addError('instansi', 'Instansi harus berupa teks maksimal 200 karakter')

    if (errors.length === before && status && instansi !== undefined) {
      rows.push({ row, email, full_name, whatsapp, domisili, status, instansi })
    }
  }
  return { rows, errors }
}
