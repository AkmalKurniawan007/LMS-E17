'use server'

import type { SupabaseClient } from '@supabase/supabase-js'
import * as XLSX from 'xlsx'
import { sanitizeSpreadsheetCell, type QuestionType, type SystemKey } from '@/lib/registration-form'
import { isStrictUuid, verifyAdminSensitiveRead, type SensitiveAuthSuccess } from '@/lib/sensitive-read-auth.server'
import { createAdminClient } from '@/utils/supabase/admin'

type Status = 'baru' | 'diterima' | 'ditolak' | 'didaftarkan'
type Snapshot = {
  id: string
  definition_version: number
  sections: { id: string; title: string }[]
  questions: { id: string; section_id: string; label: string; type: QuestionType; system_key: SystemKey | null }[]
}
type ResponseRow = {
  id: string
  form_id: string
  status: Status
  submitted_at: string
  answers: Record<string, string | string[]>
  definition_snapshot: Snapshot
}

const PAGE_SIZE = 25
// shortcut: exact snapshot search and Excel only over 200 candidates; add indexed snapshot search before raising this limit.
const MAX_CANDIDATES = 200
const SCAN_BATCH_SIZE = 20
const MAX_EXPORT_TEXT = 4_000_000
const MAX_EXPORT_BASE64_BYTES = 4_000_000 // Leave room for the Next.js response wrapper.
const RESPONSE_COLUMNS = 'id,form_id,status,submitted_at,answers,definition_snapshot'
const MUTABLE_STATUSES = ['baru', 'diterima', 'ditolak']
const fail = (error: string) => ({ ok: false as const, error })
const missing = () => fail('Form, jawaban, atau lampiran tidak ditemukan.')
const invalid = () => fail('Data permintaan tidak valid.')

async function withAdmin<T>(operation: (auth: SensitiveAuthSuccess) => Promise<T>) {
  try {
    const auth = await verifyAdminSensitiveRead()
    if (!auth.ok || auth.role !== 'admin') return fail('Hanya Admin yang dapat mengakses jawaban.')
    return await operation(auth)
  } catch {
    return fail('Permintaan tidak berhasil. Silakan coba lagi.')
  }
}

function parseFilters(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const { status = '', q = '', page = 1 } = input as Record<string, unknown>
  if (typeof status !== 'string' || (status !== '' && status !== 'didaftarkan' && !MUTABLE_STATUSES.includes(status)) ||
    typeof q !== 'string' || q.length > 120 || typeof page !== 'number' ||
    !Number.isInteger(page) || page < 1 || page > Math.floor(2_147_483_647 / PAGE_SIZE)) return null
  return { status: status as Status | '', q: q.trim(), page }
}

function summarize(row: ResponseRow) {
  const systemValue = (key: SystemKey) => {
    const question = row.definition_snapshot.questions.find((item) => item.system_key === key)
    const value = question && row.answers[question.id]
    return typeof value === 'string' ? value : ''
  }
  return { id: row.id, name: systemValue('full_name'), email: systemValue('email'), phone: systemValue('phone'),
    status: row.status, submittedAt: row.submitted_at }
}

function matches({ name, email, phone }: ReturnType<typeof summarize>, query: string) {
  return [name, email, phone].some((text) => text.toLowerCase().includes(query))
}

function textAnswer(row: ResponseRow, question: Snapshot['questions'][number]) {
  if (question.type === 'file') return null
  const value = row.answers[question.id]
  return typeof value === 'string' ? value : Array.isArray(value) ? value.join('; ') : null
}

async function readForm(client: SupabaseClient, formId: string) {
  const { data, error } = await client.from('registration_forms').select('id,title').eq('id', formId).maybeSingle()
  return !error && data?.id === formId && typeof data.title === 'string' ? { title: data.title as string } : null
}

function scopedQuery(client: SupabaseClient, formId: string, status: Status | '', columns: string, head = false) {
  const query = client.from('registration_responses').select(columns, { count: 'exact', head }).eq('form_id', formId)
  return status ? query.eq('status', status) : query
}

function inScope(row: ResponseRow, formId: string, status: Status | '') {
  return row.form_id === formId && row.definition_snapshot.id === formId && (!status || row.status === status)
}

async function scanResponses(client: SupabaseClient, formId: string, status: Status | '',
  visit: (row: ResponseRow) => ReturnType<typeof fail> | void) {
  const { count: total, error: countError } = await scopedQuery(client, formId, status, 'id', true)
  if (countError || total === null) return fail('Jumlah jawaban tidak dapat dimuat.')
  if (total > MAX_CANDIDATES) {
    return fail('Pencarian dan ekspor dibatasi 200 jawaban per status atau semua status. Persempit filter status.')
  }
  if (total === 0) return

  // Freeze the ordered IDs first so changes to the list cannot shift an offset between wide reads.
  const { data: cohort, count, error } = await scopedQuery(client, formId, status, 'id')
    .order('submitted_at', { ascending: false }).order('id', { ascending: false }).limit(MAX_CANDIDATES)
  const ids: unknown[] = (cohort as { id: unknown }[] | null)?.map((row) => row.id) ?? []
  const incomplete = () => fail('Jawaban tidak dapat dimuat secara lengkap. Silakan coba lagi.')
  if (error || count !== total || ids.length !== total || !ids.every(isStrictUuid) || new Set(ids).size !== total) return incomplete()

  for (let start = 0; start < ids.length; start += SCAN_BATCH_SIZE) {
    const batch = ids.slice(start, start + SCAN_BATCH_SIZE)
    const { data, count, error } = await scopedQuery(client, formId, status, RESPONSE_COLUMNS).in('id', batch)
      .order('submitted_at', { ascending: false }).order('id', { ascending: false }).limit(batch.length)
      .overrideTypes<ResponseRow[], { merge: false }>()
    if (error || count !== batch.length || !data || data.length !== batch.length ||
      data.some((row, index) => row.id !== batch[index] || !inScope(row, formId, status))) return incomplete()
    for (const row of data) {
      const failure = visit(row)
      if (failure) return failure
    }
  }
}

async function readResponse(client: SupabaseClient, formId: string, responseId: string) {
  const { data, error } = await client.from('registration_responses').select(RESPONSE_COLUMNS)
    .eq('form_id', formId).eq('id', responseId).maybeSingle().overrideTypes<ResponseRow, { merge: false }>()
  return !error && data?.id === responseId && data.form_id === formId && data.definition_snapshot.id === formId ? data : null
}

export async function listResponses(formId: unknown, filters: unknown = {}) {
  return withAdmin(async ({ sessionClient }) => {
    const parsed = parseFilters(filters)
    if (!isStrictUuid(formId) || !parsed) return invalid()
    const id = formId.toLowerCase()
    const form = await readForm(sessionClient, id)
    if (!form) return missing()
    const { page, status } = parsed
    const offset = (page - 1) * PAGE_SIZE
    const result = { ok: true as const, title: form.title, page, pageSize: PAGE_SIZE }
    if (parsed.q) {
      const rows: ReturnType<typeof summarize>[] = []
      const query = parsed.q.toLowerCase()
      let total = 0
      const failure = await scanResponses(sessionClient, id, status, (row) => {
        const summary = summarize(row)
        if (matches(summary, query)) {
          if (total >= offset && rows.length < PAGE_SIZE) rows.push(summary)
          total++
        }
      })
      return failure ?? { ...result, total, rows }
    }
    const { data, count, error } = await scopedQuery(sessionClient, id, status, RESPONSE_COLUMNS)
      .order('submitted_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + PAGE_SIZE - 1)
      .overrideTypes<ResponseRow[], { merge: false }>()
    if (error || count === null || !data || data.length !== Math.min(PAGE_SIZE, Math.max(count - offset, 0)) ||
      data.some((row) => !inScope(row, id, status))) return fail('Jawaban tidak dapat dimuat secara lengkap.')
    return { ...result, total: count, rows: data.map(summarize) }
  })
}

export async function getResponse(formId: unknown, responseId: unknown) {
  return withAdmin(async ({ sessionClient }) => {
    if (!isStrictUuid(formId) || !isStrictUuid(responseId)) return invalid()
    const row = await readResponse(sessionClient, formId.toLowerCase(), responseId.toLowerCase())
    if (!row) return missing()
    const { data: files, error } = await sessionClient.from('registration_response_files').select('id,question_id')
      .eq('form_id', row.form_id).eq('response_id', row.id)
    if (error || !files) return fail('Lampiran tidak dapat dimuat.')
    const sections = row.definition_snapshot.sections.map((section) => ({
      id: section.id, title: section.title,
      fields: row.definition_snapshot.questions.filter((question) => question.section_id === section.id).map((question) => ({
        id: question.id, label: question.label, type: question.type, value: textAnswer(row, question),
        fileId: question.type === 'file' ? (files.find((file) => file.question_id === question.id)?.id as string | undefined) ?? null : null,
      })),
    }))
    return { ok: true as const, ...summarize(row), definitionVersion: row.definition_snapshot.definition_version, sections }
  })
}

export async function setResponseStatus(formId: unknown, ids: unknown, status: unknown) {
  return withAdmin(async ({ sessionClient, userId }) => {
    if (!isStrictUuid(formId) || !Array.isArray(ids) || ids.length < 1 || ids.length > 100 ||
      typeof status !== 'string' || !MUTABLE_STATUSES.includes(status)) return invalid()
    const input: unknown[] = Array.from(ids)
    if (!input.every(isStrictUuid)) return invalid()
    const responseIds = input.map((id) => id.toLowerCase())
    if (new Set(responseIds).size !== responseIds.length) return invalid()
    const scopedFormId = formId.toLowerCase()
    const { data: rows, error } = await sessionClient.from('registration_responses').select('id,form_id,status')
      .eq('form_id', scopedFormId).in('id', responseIds)
    if (error || !rows || rows.length !== responseIds.length || responseIds.some((id) =>
      !rows.some((row) => row.id === id && row.form_id === scopedFormId && MUTABLE_STATUSES.includes(row.status)))) {
      return fail('Pilihan berisi jawaban yang tidak ditemukan atau tidak dapat diubah.')
    }
    const updated = await createAdminClient().rpc('set_registration_response_status_v1', {
      p_actor_id: userId, p_form_id: scopedFormId, p_response_ids: responseIds, p_status: status,
    })
    if (updated.error || updated.data !== responseIds.length) return fail('Status jawaban tidak dapat diubah.')
    return { ok: true as const, updated: updated.data as number }
  })
}

export async function exportResponses(formId: unknown, filters: unknown = {}) {
  return withAdmin(async ({ sessionClient }) => {
    const parsed = parseFilters(filters)
    if (!isStrictUuid(formId) || !parsed) return invalid()
    const id = formId.toLowerCase()
    if (!await readForm(sessionClient, id)) return missing()
    const summary = [['No.', 'Nama', 'Email', 'WhatsApp', 'Status', 'Waktu kirim (ISO)']]
    const details = [['No.', 'Versi form', 'Pertanyaan', 'Jawaban']]
    let textLength = 0
    const query = parsed.q.toLowerCase()
    const sizeError = () => fail('Teks ekspor terlalu besar. Persempit filter sebelum ekspor.')
    const failure = await scanResponses(sessionClient, id, parsed.status, (row) => {
      const overview = summarize(row)
      if (query && !matches(overview, query)) return
      const n = String(summary.length)
      const { name, email, phone, status, submittedAt } = overview
      textLength += name.length + email.length + phone.length
      if (textLength > MAX_EXPORT_TEXT) return sizeError()
      summary.push([n, name, email, phone, status, submittedAt])
      for (const question of row.definition_snapshot.questions) {
        const value = textAnswer(row, question)
        if (value === null) continue
        textLength += question.label.length + value.length
        if (textLength > MAX_EXPORT_TEXT) return sizeError()
        details.push([n, String(row.definition_snapshot.definition_version), question.label, value])
      }
    })
    if (failure) return failure
    const book = XLSX.utils.book_new()
    for (const [name, rows] of [['Ringkasan', summary], ['Jawaban Teks', details]] as const) {
      const sheet = XLSX.utils.aoa_to_sheet(rows.map((row) => row.map(sanitizeSpreadsheetCell)))
      XLSX.utils.book_append_sheet(book, sheet, name)
    }
    const base64: string = XLSX.write(book, { bookType: 'xlsx', type: 'base64', compression: true })
    if (base64.length > MAX_EXPORT_BASE64_BYTES) return fail('Data unduhan Excel melebihi batas 4 MB. Persempit filter sebelum ekspor.')
    return { ok: true as const, filename: 'jawaban-pendaftaran.xlsx', base64 }
  })
}
