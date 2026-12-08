'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { validateFormDefinition, type RegistrationForm } from '@/lib/registration-form'
import { isStrictUuid, verifyAdminSensitiveRead, type SensitiveAuthSuccess } from '@/lib/sensitive-read-auth.server'
import { createAdminClient } from '@/utils/supabase/admin'

const PAGE_SIZE = 30
const LIST_PATH = '/admin/forms'
const fail = (error: string) => ({ ok: false as const, error })
const invalid = () => fail('Definisi form tidak valid. Periksa pengaturan, bagian, dan pertanyaannya.')
const LOAD_ERROR = 'Form tidak dapat dimuat. Silakan coba lagi.'
const WRITE_ERROR = 'Form tidak dapat disimpan. Silakan coba lagi.'
const validShortText = (text: string) => !!text && [...text].length <= 200 && !/[\0\p{Cs}]/u.test(text)

async function withAdmin<T>(operation: (auth: SensitiveAuthSuccess) => Promise<T>, errorMessage: string) {
  try {
    const auth = await verifyAdminSensitiveRead()
    if (!auth.ok || auth.role !== 'admin') return fail('Hanya Admin yang dapat mengakses form pendaftaran.')
    return await operation(auth)
  } catch {
    return fail(errorMessage)
  }
}

function validHeaderPath(formId: string, path: string) {
  const [folder, filename, extra] = path.split('/')
  return folder === formId && extra === undefined && !!filename &&
    (filename.endsWith('.jpg') || filename.endsWith('.png')) && isStrictUuid(filename.slice(0, -4)) && filename === filename.toLowerCase()
}

export async function listForms(page: unknown = 1) {
  return withAdmin(async ({ sessionClient }) => {
    if (typeof page !== 'number' || !Number.isInteger(page) || page < 1 || page > Math.floor(2_147_483_647 / PAGE_SIZE)) {
      return fail('Nomor halaman tidak valid.')
    }
    const offset = (page - 1) * PAGE_SIZE
    const { data, count, error } = await sessionClient.from('registration_forms')
      .select('id,slug,title,is_open,registration_responses(count)', { count: 'exact' })
      .order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + PAGE_SIZE - 1)
    if (error || !data || count === null || data.length !== Math.min(PAGE_SIZE, Math.max(0, count - offset))) return fail(LOAD_ERROR)
    const forms = data.map(({ id, slug, title, is_open, registration_responses }) => ({
      id, slug, title, is_open, responseCount: registration_responses?.[0]?.count,
    }))
    if (forms.some(({ responseCount }) => !Number.isSafeInteger(responseCount) || responseCount < 0)) return fail(LOAD_ERROR)
    return { ok: true as const, forms, hasNext: offset + PAGE_SIZE < count }
  }, LOAD_ERROR)
}

export async function getForm(id: unknown) {
  return withAdmin(async ({ sessionClient }) => {
    if (!isStrictUuid(id)) return fail('Form tidak ditemukan.')
    const formId = id.toLowerCase()
    // One request = one snapshot. Questions only reference sections (form_id, section_id), so embed them there.
    const { data: row, error } = await sessionClient.from('registration_forms')
      .select(`id,slug,title,description,theme_color,header_image_path,is_open,definition_version,
        sections:registration_form_sections(id,position,title,description,archived_at,
          questions:registration_form_questions(id,section_id,position,type,label,help_text,required,options,system_key,archived_at))`)
      .eq('id', formId).is('sections.archived_at', null).is('sections.questions.archived_at', null)
      .maybeSingle().overrideTypes<Omit<RegistrationForm, 'sections' | 'questions'> & {
        sections: (RegistrationForm['sections'][number] & { questions: RegistrationForm['questions'] })[] }, { merge: false }>()
    if (error) return fail(LOAD_ERROR)
    if (!row || row.id !== formId) return fail('Form tidak ditemukan.')
    const { sections, ...form } = row
    const data: RegistrationForm = { ...form, sections: sections.map(({ id, position, title, description, archived_at }) => ({ id, position, title, description, archived_at })), questions: sections.flatMap((s) => s.questions) }
    if (!validateFormDefinition(data).ok) return fail(LOAD_ERROR)
    let headerImageUrl: string | null = null
    if (data.header_image_path && validHeaderPath(formId, data.header_image_path)) {
      // A broken preview must not block the editor.
      try {
        const signed = await createAdminClient().storage.from('registration-headers').createSignedUrl(data.header_image_path, 60)
        if (!signed.error) headerImageUrl = signed.data.signedUrl
      } catch { /* keep null */ }
    }
    return { ok: true as const, definition: data, headerImageUrl }
  }, LOAD_ERROR)
}

export async function createForm(input: unknown) {
  return withAdmin(async ({ userId }) => {
    const title = typeof input === 'string' ? input.trim() : ''
    if (!validShortText(title)) return fail('Judul wajib diisi dan maksimal 200 karakter.')
    const base = title.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-')
      .slice(0, 51).replace(/^-+|-+$/g, '')
    const slug = `${base || 'form'}-${randomUUID().slice(0, 8)}`
    const { data, error } = await createAdminClient().rpc('create_registration_form_v1', {
      p_actor_id: userId, p_slug: slug, p_title: title,
    })
    if (error || !isStrictUuid(data?.id)) return fail('Form baru tidak dapat dibuat. Silakan coba lagi.')
    revalidatePath(LIST_PATH)
    return { ok: true as const, id: data.id }
  }, 'Form baru tidak dapat dibuat. Silakan coba lagi.')
}

export async function saveForm(input: unknown) {
  return withAdmin(async ({ userId }) => {
    if (!validateFormDefinition(input).ok) return invalid()
    const { id, definition_version, slug, is_open, theme_color, header_image_path, description, title, sections, questions } = input as RegistrationForm
    const formId = id.toLowerCase()
    if ((header_image_path !== null && !validHeaderPath(formId, header_image_path)) ||
      sections.some(s => s.archived_at !== null || s.position > 10000 || !validShortText(s.title.trim())) ||
      questions.length > 80 || questions.some(q => q.archived_at !== null || q.position > 10000 || !validShortText(q.label.trim()) ||
        (q.help_text?.length ?? 0) > 1000 || q.options.some(o => !validShortText(o.trim()))) || !validShortText(title.trim())) return invalid()

    const payload = {
      slug, is_open, theme_color, header_image_path, title: title.trim(), description: description?.trim() ?? '',
      sections: sections.map(s => ({
        id: s.id.toLowerCase(), position: s.position, title: s.title.trim(), description: s.description?.trim() ?? '', archived_at: null,
      })),
      questions: questions.map(q => ({
        id: q.id.toLowerCase(), section_id: q.section_id.toLowerCase(), position: q.position, type: q.type, label: q.label.trim(),
        help_text: q.help_text?.trim() ?? '', required: q.required, options: q.options.map(o => o.trim()), system_key: q.system_key, archived_at: null,
      })),
    }
    const { data, error } = await createAdminClient().rpc('save_registration_form_v1', {
      p_actor_id: userId, p_form_id: formId, p_expected_version: definition_version, p_definition: payload,
    })
    if (error?.code === 'P0001' && error.message === 'stale_definition') {
      return fail('Form sudah diubah dari tempat lain. Perubahan Anda masih ada di editor. Salin perubahan yang diperlukan sebelum memuat ulang halaman.')
    }
    if (error?.code === '23505') return fail('Tautan atau identitas pertanyaan sudah digunakan. Periksa perubahan Anda.')
    if (error || data?.id !== formId || data.slug !== slug || data.is_open !== is_open || data.definition_version !== definition_version + 1) {
      return fail(WRITE_ERROR)
    }
    revalidatePath(LIST_PATH)
    return { ok: true as const, definition: { ...payload, id: formId, definition_version: data.definition_version } satisfies RegistrationForm }
  }, WRITE_ERROR)
}
