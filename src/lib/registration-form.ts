const QUESTION_TYPES = [
  'short_text', 'paragraph', 'multiple_choice', 'dropdown', 'checkboxes', 'date', 'phone', 'email', 'file',
] as const

export type QuestionType = typeof QUESTION_TYPES[number]
export type SystemKey =
  | 'full_name' | 'email' | 'phone' | 'domicile'
  | 'current_status' | 'institution' | 'pas_foto' | 'ijazah'

export interface FormSection {
  id: string
  form_id?: string
  position: number
  title: string
  description: string | null
  archived_at: string | null
}

export interface FormQuestion {
  id: string
  form_id?: string
  section_id: string
  position: number
  type: QuestionType
  label: string
  help_text: string | null
  required: boolean
  options: string[]
  system_key: SystemKey | null
  archived_at: string | null
}

/** Editable definition; build a separate allowlisted DTO for the public page. */
export interface RegistrationForm {
  id: string
  slug: string
  title: string
  description: string | null
  theme_color: string
  header_image_path: string | null
  is_open: boolean
  definition_version: number
  sections: FormSection[]
  questions: FormQuestion[]
}

export const DEFAULT_SYSTEM_QUESTIONS = [
  { system_key: 'full_name', type: 'short_text', label: 'Nama Lengkap', required: true, options: [] },
  { system_key: 'email', type: 'email', label: 'Email', required: true, options: [] },
  { system_key: 'phone', type: 'phone', label: 'WhatsApp', required: true, options: [] },
  { system_key: 'domicile', type: 'short_text', label: 'Domisili', required: true, options: [] },
  {
    system_key: 'current_status', type: 'multiple_choice', label: 'Status Saat Ini', required: true,
    options: ['Pelajar', 'Mahasiswa', 'Fresh Graduate', 'Karyawan', 'Umum'],
  },
  { system_key: 'institution', type: 'short_text', label: 'Asal Instansi/Universitas', required: false, options: [] },
  { system_key: 'pas_foto', type: 'file', label: 'Pas Foto', required: false, options: [] },
  { system_key: 'ijazah', type: 'file', label: 'Ijazah Terakhir', required: false, options: [] },
] as const satisfies ReadonlyArray<Pick<FormQuestion, 'system_key' | 'type' | 'label' | 'required'> & { options: readonly string[] }>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MIB = 1024 * 1024
const MAX_FILES = 8
const EMAIL = /^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const WHATSAPP = /^(\+62|62|0)8[0-9]{7,12}$/

type DefinitionResult = { ok: true } | { ok: false; errors: string[] }
type VerifiedFile = { mime_type: 'image/jpeg' | 'image/png' | 'application/pdf'; size_bytes: number }
type SubmissionResult = {
  ok: true
  normalized: {
    email_normalized: string
    answers: Record<string, string | string[]>
    files: Record<string, VerifiedFile>
  }
} | { ok: false; fieldErrors: Record<string, string> }

function record(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max && !/[\0\p{Cs}]/u.test(value)
}

function nonblank(value: unknown, max: number): value is string {
  return text(value, max) && value.trim().length > 0
}

function nullableText(value: unknown, max: number): boolean {
  return value === null || text(value, max)
}

function uuid(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && UUID.test(value)
}

function integer(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= 2147483647
}

function isoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function archiveDate(value: unknown): boolean {
  return value === null || (typeof value === 'string' && value.length <= 40 &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    isoDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value)))
}

function sameForm(value: Record<string, unknown>, formId: string): boolean {
  return !Object.hasOwn(value, 'form_id') || (uuid(value.form_id) && value.form_id.toLowerCase() === formId)
}

function definitionIssue(def: unknown): string | undefined {
  if (!record(def) || !uuid(def.id) || !text(def.slug, 60) || !/^[a-z0-9-]{3,60}$/.test(def.slug) ||
    !nonblank(def.title, 1000) || !nullableText(def.description, 5000) || !text(def.theme_color, 7) ||
    !/^#[0-9a-f]{6}$/i.test(def.theme_color) || !nullableText(def.header_image_path, 1000) ||
    typeof def.is_open !== 'boolean' || !integer(def.definition_version, 1)) {
    return 'Identitas atau pengaturan form tidak valid.'
  }
  const formId = def.id.toLowerCase()
  if (!Array.isArray(def.sections) || def.sections.length === 0 || def.sections.length > 20) {
    return 'Form harus memiliki 1–20 bagian.'
  }
  const sections = new Map<string, boolean>()
  for (const section of def.sections as unknown[]) {
    if (!record(section) || !uuid(section.id) || !sameForm(section, formId) || !integer(section.position, 0) ||
      !nonblank(section.title, 1000) || !nullableText(section.description, 5000) || !archiveDate(section.archived_at) ||
      sections.has(section.id.toLowerCase())) return 'Bagian form tidak valid atau duplikat.'
    sections.set(section.id.toLowerCase(), section.archived_at === null)
  }
  // Bound untrusted history separately from the limit for questions shown to applicants.
  if (!Array.isArray(def.questions) || def.questions.length > 4096) return 'Daftar pertanyaan tidak valid.'
  const ids = new Set<string>()
  const systemKeys = new Set<SystemKey>()
  let active = 0
  let requiredFiles = 0
  for (const question of def.questions as unknown[]) {
    if (!record(question) || !uuid(question.id) || !sameForm(question, formId) || !uuid(question.section_id) ||
      !sections.has(question.section_id.toLowerCase()) || !integer(question.position, 0) ||
      !QUESTION_TYPES.some((type) => type === question.type) || !nonblank(question.label, 1000) ||
      !nullableText(question.help_text, 5000) || typeof question.required !== 'boolean' ||
      !archiveDate(question.archived_at) || ids.has(question.id.toLowerCase())) {
      return 'Pertanyaan tidak valid, duplikat, atau bukan bagian form ini.'
    }
    ids.add(question.id.toLowerCase())
    if (question.archived_at === null) {
      if (!sections.get(question.section_id.toLowerCase())) return 'Pertanyaan aktif harus berada di bagian aktif.'
      if (++active > 80) return 'Maksimal 80 pertanyaan aktif.'
      if (question.type === 'file' && question.required && ++requiredFiles > MAX_FILES) {
        return `Maksimal ${MAX_FILES} pertanyaan lampiran wajib yang aktif.`
      }
    }
    const { options, type, system_key: key } = question
    const choice = type === 'multiple_choice' || type === 'dropdown' || type === 'checkboxes'
    if (!Array.isArray(options) || (choice ? options.length < 1 || options.length > 20 : options.length > 0)) {
      return 'Opsi pertanyaan tidak sesuai.'
    }
    const choices = new Set<string>()
    for (const option of options as unknown[]) {
      if (!nonblank(option, 1000) || choices.has(option.trim())) return 'Opsi pertanyaan kosong atau duplikat.'
      choices.add(option.trim())
    }
    if (key === null) continue
    const system = DEFAULT_SYSTEM_QUESTIONS.find(({ system_key }) => system_key === key)
    if (!system || systemKeys.has(system.system_key) || question.archived_at !== null || type !== system.type ||
      ((key === 'full_name' || key === 'email' || key === 'current_status') && !question.required)) {
      return 'Pertanyaan sistem harus aktif, unik, dan sesuai tipe serta aturan wajibnya.'
    }
    if (system.system_key === 'current_status' &&
      (options.length !== system.options.length || !system.options.every((status) => options.includes(status)))) {
      return 'Lima opsi Status Saat Ini harus dipertahankan.'
    }
    systemKeys.add(system.system_key)
  }
  if (systemKeys.size !== DEFAULT_SYSTEM_QUESTIONS.length) return 'Pertanyaan sistem tidak lengkap.'
}

export function validateFormDefinition(def: unknown): DefinitionResult {
  const issue = definitionIssue(def)
  return issue ? { ok: false, errors: [issue] } : { ok: true }
}

function fileMetadata(value: unknown, photo: boolean): VerifiedFile | undefined {
  if (!record(value) || Reflect.ownKeys(value).length !== 2 ||
    !Object.hasOwn(value, 'mime_type') || !Object.hasOwn(value, 'size_bytes')) return
  const { mime_type, size_bytes } = value
  if (mime_type !== 'image/jpeg' && mime_type !== 'image/png' && (photo || mime_type !== 'application/pdf')) return
  if (!integer(size_bytes, 1) || size_bytes > (photo ? 2 : 5) * MIB) return
  return { mime_type, size_bytes }
}

/** Files must be resolved and verified by the server before calling this function. */
export function validateSubmission(def: unknown, answers: unknown, files: unknown): SubmissionResult {
  if (!validateFormDefinition(def).ok) return { ok: false, fieldErrors: { _form: 'Definisi form tidak valid.' } }
  const form = def as RegistrationForm
  if (!form.is_open) return { ok: false, fieldErrors: { _form: 'Pendaftaran ditutup.' } }
  if (!record(answers) || !record(files)) return { ok: false, fieldErrors: { _form: 'Format kiriman tidak valid.' } }
  const active = form.questions.filter((q) => q.archived_at === null)
  const fileKeys = Reflect.ownKeys(files)
  if (fileKeys.length > MAX_FILES || fileKeys.some((id) => !active.some((q) => q.id === id && q.type === 'file'))) {
    return { ok: false, fieldErrors: { _form: 'Jumlah atau pertanyaan lampiran tidak valid.' } }
  }
  const fieldErrors: Record<string, string> = {}
  const normalized: Extract<SubmissionResult, { ok: true }>['normalized'] = {
    email_normalized: '', answers: {}, files: {},
  }
  let totalBytes = 0
  for (const { id, type, required, options, system_key } of active) {
    const raw = Object.hasOwn(answers, id) ? answers[id] : undefined
    if (type === 'file') {
      if (raw != null && raw !== '') {
        fieldErrors[id] = 'Lampiran tidak boleh dikirim sebagai jawaban teks.'
      } else if (Object.hasOwn(files, id)) {
        const file = fileMetadata(files[id], system_key === 'pas_foto')
        if (!file) fieldErrors[id] = 'Jenis atau ukuran lampiran tidak valid.'
        else {
          normalized.files[id] = file
          totalBytes += file.size_bytes
        }
      } else if (required) fieldErrors[id] = 'Lampiran wajib diunggah.'
      continue
    }
    const maxLength = type === 'paragraph' ? 5000 : 1000
    if (raw == null || (text(raw, maxLength) && raw.trim() === '') ||
      (type === 'checkboxes' && Array.isArray(raw) && raw.length === 0)) {
      if (required) fieldErrors[id] = 'Jawaban wajib diisi.'
      continue
    }
    const findChoice = (value: unknown) => nonblank(value, 1000)
      ? options.find((option) => option.trim() === value.trim())
      : undefined
    if (type === 'checkboxes') {
      const selected = Array.isArray(raw) && raw.length <= options.length ? Array.from(raw, findChoice) : []
      if (!selected.length || !selected.every((option): option is string => option !== undefined) ||
        new Set(selected).size !== selected.length) fieldErrors[id] = 'Pilih opsi yang tersedia tanpa duplikat.'
      else normalized.answers[id] = selected
      continue
    }
    if (!text(raw, maxLength)) {
      fieldErrors[id] = 'Jenis atau panjang jawaban tidak valid.'
      continue
    }
    let value = raw.trim()
    if (type === 'email') {
      value = value.toLowerCase()
      if (value.length > 254 || value.indexOf('@') > 64 || !EMAIL.test(value)) fieldErrors[id] = 'Email tidak valid.'
      else if (system_key === 'email') normalized.email_normalized = value
    } else if (type === 'phone' && !WHATSAPP.test(value)) {
      fieldErrors[id] = 'Nomor WhatsApp tidak valid.'
    } else if (type === 'date' && !isoDate(value)) {
      fieldErrors[id] = 'Tanggal tidak valid.'
    } else if (type === 'multiple_choice' || type === 'dropdown') {
      const option = findChoice(value)
      if (option === undefined) fieldErrors[id] = 'Pilih opsi yang tersedia.'
      else value = option
    }
    if (!Object.hasOwn(fieldErrors, id)) normalized.answers[id] = value
  }
  if (totalBytes > 20 * MIB) fieldErrors._form = 'Total lampiran maksimal 20 MiB.'
  return Object.keys(fieldErrors).length ? { ok: false, fieldErrors } : { ok: true, normalized }
}

export function sanitizeSpreadsheetCell(v: string): string {
  return /^[\s\p{Cc}\p{Cf}]*[=+\-@]/u.test(v) ? `'${v}` : v
}
