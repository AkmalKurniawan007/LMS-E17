'use client'

import { useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { validateFormDefinition, type FormQuestion, type QuestionType, type RegistrationForm } from '@/lib/registration-form'

type Props = {
  definition: RegistrationForm
  headerImageUrl: string | null
  saveFormAction: (definition: RegistrationForm) => Promise<{ ok: true; definition: RegistrationForm } | { ok: false; error: string }>
  uploadHeaderImageAction: (formId: string, formData: FormData) => Promise<{ ok: true; path: string; previewUrl: string } | { ok: false; error: string }>
}

const types: Record<QuestionType, string> = {
  short_text: 'Jawaban singkat', paragraph: 'Paragraf', multiple_choice: 'Pilihan ganda',
  dropdown: 'Dropdown', checkboxes: 'Kotak centang', date: 'Tanggal', phone: 'WhatsApp', email: 'Email', file: 'Unggah file',
}
const control = 'min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-e17-secondary disabled:opacity-60'
const card = 'min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5'
const field = 'block min-w-0 space-y-1 text-sm font-medium text-slate-700'
const hint = 'text-sm text-slate-600'
const headerMaxBytes = 2 * 1024 * 1024
const shortTextMax = 200

const isChoice = (type: QuestionType) => type === 'multiple_choice' || type === 'dropdown' || type === 'checkboxes'

function activeDraft(definition: RegistrationForm): RegistrationForm {
  // Omit archived and removed IDs: Save lets the server archive formerly persisted rows.
  const sections = definition.sections.filter(s => s.archived_at === null).sort((a, b) => a.position - b.position)
  const questions = definition.questions.filter(q => q.archived_at === null && sections.some(s => s.id === q.section_id))
    .sort((a, b) => a.position - b.position)
  return { ...definition, sections, questions }
}

function move<T extends { id: string }>(items: T[], id: string, neighbor?: string) {
  const item = items.find(row => row.id === id)
  const other = items.find(row => row.id === neighbor)
  return item && other ? items.map(row => row === item ? other : row === other ? item : row) : items
}

function OrderButtons({ name, up, down, reorder }: { name: string; up?: string; down?: string; reorder: (id: string) => void }) {
  return <>
    <Button type="button" variant="outline" className="min-h-11" aria-label={`Naikkan ${name}`} disabled={!up} onClick={() => up && reorder(up)}>Naik</Button>
    <Button type="button" variant="outline" className="min-h-11" aria-label={`Turunkan ${name}`} disabled={!down} onClick={() => down && reorder(down)}>Turun</Button>
  </>
}

function HeaderImage({ url }: { url: string }) {
  // The server provides this short-lived URL; don't send it through the image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="Gambar header form" referrerPolicy="no-referrer" className="aspect-[4/1] w-full rounded-md object-cover" />
}

function PreviewQuestion({ question }: { question: FormQuestion }) {
  const name = <>{question.label}{question.required && <span className="text-sm font-normal"> (Wajib)</span>}</>
  const help = question.help_text && <span className={`${hint} block whitespace-pre-wrap break-words`}>{question.help_text}</span>
  if (question.type === 'multiple_choice' || question.type === 'checkboxes') {
    return <fieldset className="min-w-0 space-y-2">
      <legend className="break-words font-medium">{name}</legend>
      {help}
      {question.options.filter(option => option.trim()).map((option, index) => (
        <label key={index} className="flex items-start gap-2 break-all text-sm">
          <input disabled className="mt-0.5" type={question.type === 'checkboxes' ? 'checkbox' : 'radio'} /> {option}
        </label>
      ))}
    </fieldset>
  }
  const type = question.type === 'phone' ? 'tel' : question.type === 'short_text' ? 'text' : question.type
  return <label className={field}>
    <span className="break-words">{name}</span>
    {help}
    {question.type === 'dropdown' ? <select className={control} disabled>
      <option>Pilih jawaban</option>
      {question.options.filter(option => option.trim()).map((option, index) => <option key={index}>{option}</option>)}
    </select> : question.type === 'paragraph' ? <textarea disabled className={control} rows={2} /> : <Input disabled type={type} />}
    {question.type === 'file' && <span className={hint}>
      {question.system_key === 'pas_foto' ? 'JPG atau PNG, maksimal 2 MB.' : 'PDF, JPG, atau PNG, maksimal 5 MB.'}
    </span>}
  </label>
}

export default function RegistrationFormBuilder({ definition, headerImageUrl, saveFormAction, uploadHeaderImageAction }: Props) {
  const [draft, setDraft] = useState(() => activeDraft(definition))
  const [uploaded, setUploaded] = useState<{ path: string; previewUrl: string } | null>(null)
  const [preview, setPreview] = useState(false)
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null)
  const [fieldError, setFieldError] = useState<{ target: string; text: string } | null>(null)
  const focusTarget = useRef<string | null>(null)
  const errorId = useId()
  const [pending, startTransition] = useTransition()
  const imageUrl = !draft.header_image_path ? null
    : draft.header_image_path === definition.header_image_path && headerImageUrl ? headerImageUrl
    : draft.header_image_path === uploaded?.path ? uploaded.previewUrl : null

  function focusOnCommit(target: string) {
    return (control: HTMLElement | null) => {
      if (control && focusTarget.current === target) {
        focusTarget.current = null
        control.focus()
      }
    }
  }

  function togglePreview() {
    focusTarget.current = 'preview-toggle'
    setPreview(value => !value)
  }

  function showFieldError(target: string, text: string) {
    focusTarget.current = target
    setFieldError({ target, text })
  }

  function change(patch: Partial<RegistrationForm>) {
    setDraft(current => ({ ...current, ...patch }))
    setFieldError(null)
    setFeedback(current => current?.error ? current : null)
  }

  function updateQuestion(id: string, patch: Partial<FormQuestion>) {
    change({ questions: draft.questions.map(q => q.id === id ? { ...q, ...patch } : q) })
  }

  function addQuestion(sectionId: string) {
    change({ questions: [...draft.questions, {
      id: crypto.randomUUID(), section_id: sectionId, position: 0, type: 'short_text', label: 'Pertanyaan baru',
      help_text: null, required: false, options: [], system_key: null, archived_at: null,
    }] })
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || preview) return
    const next = {
      ...draft, title: draft.title.trim(), slug: draft.slug.trim(),
      sections: draft.sections.map((s, position) => ({ ...s, title: s.title.trim(), position })),
      questions: draft.sections.flatMap(s => draft.questions.filter(q => q.section_id === s.id)
        .map((q, position) => ({ ...q, label: q.label.trim(), position, options: q.options.map(o => o.trim()).filter(Boolean) }))),
    }
    setFeedback(null)
    setFieldError(null)
    if (!/^[a-z0-9-]{3,60}$/.test(next.slug)) {
      showFieldError('slug', 'Slug tautan harus 3–60 karakter: huruf kecil, angka, atau tanda hubung.')
      return
    }
    const longOption = next.questions.find(q => q.options.some(option => [...option].length > shortTextMax))
    if (longOption) {
      showFieldError(`options:${longOption.id}`, `Setiap opsi pilihan maksimal ${shortTextMax} karakter.`)
      return
    }
    const validation = validateFormDefinition(next)
    if (!validation.ok) {
      setFeedback({ error: true, text: validation.errors[0] })
      return
    }
    startTransition(async () => {
      try {
        const result = await saveFormAction(next)
        if (!result.ok) {
          setFeedback({ error: true, text: result.error })
          return
        }
        setDraft(activeDraft(result.definition))
        setFeedback({ error: false, text: 'Perubahan tersimpan.' })
      } catch {
        setFeedback({ error: true, text: 'Simpan gagal. Perubahan masih ada di editor.' })
      }
    })
  }

  function upload(file?: File) {
    if (!file || pending) return
    if (!['image/jpeg', 'image/png'].includes(file.type) || !file.size || file.size > headerMaxBytes) {
      setFeedback({ error: true, text: 'Pilih gambar JPG atau PNG dengan ukuran maksimal 2 MB.' })
      return
    }
    const body = new FormData()
    body.set('file', file)
    setFeedback(null)
    startTransition(async () => {
      try {
        const result = await uploadHeaderImageAction(draft.id, body)
        if (!result.ok) {
          setFeedback({ error: true, text: result.error })
          return
        }
        setUploaded(result)
        change({ header_image_path: result.path })
        setFeedback({ error: false, text: 'Gambar sudah diunggah. Simpan untuk menerapkannya pada form.' })
      } catch {
        setFeedback({ error: true, text: 'Unggah gambar gagal. Coba lagi.' })
      }
    })
  }

  if (preview) return <section className="mx-auto max-w-3xl space-y-4 text-slate-900" aria-label="Pratinjau form">
    <Button type="button" variant="outline" className="min-h-11" ref={focusOnCommit('preview-toggle')} onClick={togglePreview}>Kembali ke editor</Button>
    <p className={hint}>Pratinjau perubahan saat ini. Jawaban dan file tidak dapat dikirim dari sini.</p>
    <div className={`${card} border-t-4`} style={{ borderTopColor: draft.theme_color }}>
      {imageUrl && <HeaderImage url={imageUrl} />}
      <h2 className="break-words text-2xl font-bold">{draft.title || 'Tanpa judul'}</h2>
      {draft.description && <p className="whitespace-pre-wrap break-words">{draft.description}</p>}
    </div>
    {draft.sections.map(section => <section key={section.id} className="space-y-3">
      <div className={card}>
        <h3 className="break-words text-lg font-semibold">{section.title}</h3>
        {section.description && <p className="whitespace-pre-wrap break-words">{section.description}</p>}
      </div>
      {draft.questions.filter(q => q.section_id === section.id).map(q => <div key={q.id} className={card}><PreviewQuestion question={q} /></div>)}
    </section>)}
  </section>

  return <form onSubmit={save} className="space-y-4 text-slate-900" aria-label="Editor form pendaftaran">
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant="orange" className="min-h-11" disabled={pending}>Simpan perubahan</Button>
      <Button type="button" variant="outline" className="min-h-11" disabled={pending} ref={focusOnCommit('preview-toggle')} onClick={togglePreview}>Pratinjau</Button>
    </div>
    {pending && <p role="status" className={hint}>Sedang memproses perubahan…</p>}
    {feedback && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-sm text-red-700' : hint}>{feedback.text}</p>}
    <fieldset disabled={pending} className="min-w-0 space-y-4">
      <section className={card} aria-labelledby="registration-form-settings">
        <h2 id="registration-form-settings" className="text-lg font-semibold">Pengaturan form</h2>
        <label className={field}>Judul form<Input className="min-h-11" required maxLength={shortTextMax} value={draft.title} onChange={e => change({ title: e.currentTarget.value })} /></label>
        <label className={field}>Deskripsi form<textarea className={control} rows={3} maxLength={5000} value={draft.description ?? ''} onChange={e => change({ description: e.currentTarget.value || null })} /></label>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="min-w-0 space-y-1">
            <label className={field}>Slug tautan<Input className="min-h-11" ref={focusOnCommit('slug')} aria-required="true" maxLength={60} autoCapitalize="none" spellCheck={false}
              aria-invalid={fieldError?.target === 'slug' || undefined} aria-describedby={fieldError?.target === 'slug' ? `registration-slug-hint ${errorId}` : 'registration-slug-hint'}
              value={draft.slug} onChange={e => change({ slug: e.currentTarget.value })} /></label>
            <p id="registration-slug-hint" className={`${hint} break-words`}>/daftar/{draft.slug || 'nama-form'}<br />3–60 huruf kecil, angka, atau tanda hubung.</p>
            {fieldError?.target === 'slug' && <p id={errorId} role="alert" className="text-sm text-red-700">{fieldError.text}</p>}
          </div>
          <label className={field}>Warna tema<Input className="min-h-11" type="color" value={draft.theme_color} onChange={e => change({ theme_color: e.currentTarget.value })} /></label>
          <label className={field}>Status pendaftaran<select className={control} value={draft.is_open ? 'open' : 'closed'} onChange={e => change({ is_open: e.currentTarget.value === 'open' })}>
            <option value="closed">Tutup</option><option value="open">Buka</option>
          </select></label>
        </div>
        <div className="space-y-2">
          {imageUrl && <HeaderImage url={imageUrl} />}
          <label className={field}>Gambar header<Input className="min-h-11" type="file" accept="image/jpeg,image/png" aria-describedby="registration-header-hint" onChange={e => {
            upload(e.currentTarget.files?.[0])
            e.currentTarget.value = ''
          }} /></label>
          <p id="registration-header-hint" className={hint}>JPG atau PNG, maksimal 2 MB. Gambar baru digunakan setelah perubahan disimpan.</p>
          {draft.header_image_path && <Button type="button" variant="outline" className="min-h-11" onClick={() => change({ header_image_path: null })}>Lepas gambar header</Button>}
        </div>
      </section>
      <p className={hint}>Bagian dan pertanyaan yang dihapus di sini tidak akan tampil setelah disimpan. Riwayat jawaban tetap tersimpan.</p>
      {draft.sections.map((section, index) => {
        const questions = draft.questions.filter(q => q.section_id === section.id)
        const hasSystem = questions.some(q => q.system_key !== null)
        const updateSection = (patch: Partial<typeof section>) => change({ sections: draft.sections.map(s => s.id === section.id ? { ...s, ...patch } : s) })
        return <fieldset key={section.id} className={card}>
          <legend className="px-1 font-semibold">Bagian {index + 1}</legend>
          <label className={field}>Judul bagian<Input className="min-h-11" required maxLength={shortTextMax} value={section.title} onChange={e => updateSection({ title: e.currentTarget.value })} /></label>
          <label className={field}>Deskripsi bagian<textarea className={control} rows={2} maxLength={5000} value={section.description ?? ''} onChange={e => updateSection({ description: e.currentTarget.value || null })} /></label>
          <div className="flex flex-wrap gap-2">
            <OrderButtons name={`bagian ${section.title}`} up={draft.sections[index - 1]?.id} down={draft.sections[index + 1]?.id} reorder={id => change({ sections: move(draft.sections, section.id, id) })} />
            <Button type="button" variant="outline" className="min-h-11" aria-label={`Hapus bagian ${section.title}`} disabled={hasSystem || draft.sections.length === 1} onClick={() => change({
              sections: draft.sections.filter(s => s.id !== section.id), questions: draft.questions.filter(q => q.section_id !== section.id),
            })}>Hapus bagian</Button>
          </div>
          {hasSystem && <p className={hint}>Untuk menghapus bagian ini, pindahkan semua pertanyaan bawaan ke bagian lain dulu.</p>}
          {questions.map((q, number) => {
            const lockedType = q.system_key !== null
            const lockedRequired = q.system_key === 'full_name' || q.system_key === 'email' || q.system_key === 'current_status'
            const optionError = fieldError?.target === `options:${q.id}` ? fieldError.text : null
            return <fieldset key={q.id} className={card}>
              <legend className="px-1 text-sm font-semibold">Pertanyaan {number + 1}{lockedType ? ' · Bawaan' : ''}</legend>
              <label className={field}>Label pertanyaan<Input className="min-h-11" aria-label={`Label pertanyaan ${q.label}`} required maxLength={shortTextMax} value={q.label} onChange={e => updateQuestion(q.id, { label: e.currentTarget.value })} /></label>
              <label className={field}>Keterangan<textarea className={control} aria-label={`Keterangan pertanyaan ${q.label}`} rows={2} maxLength={1000} value={q.help_text ?? ''} onChange={e => updateQuestion(q.id, { help_text: e.currentTarget.value || null })} /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className={field}>Jenis<select className={control} aria-label={`Jenis pertanyaan ${q.label}`} disabled={lockedType} value={q.type} onChange={e => {
                  const type = e.currentTarget.value as QuestionType
                  updateQuestion(q.id, { type, options: isChoice(type) ? q.options : [] })
                }}>
                  {Object.entries(types).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select></label>
                <label className={field}>Pindah ke bagian<select className={control} aria-label={`Pindah ke bagian: ${q.label}`} disabled={draft.sections.length < 2} value={q.section_id} ref={focusOnCommit(`move:${q.id}`)} onChange={e => {
                  focusTarget.current = `move:${q.id}`
                  change({ questions: [...draft.questions.filter(item => item.id !== q.id), { ...q, section_id: e.currentTarget.value }] })
                }}>
                  {draft.sections.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}
                </select></label>
              </div>
              {isChoice(q.type) && (q.system_key === 'current_status' ? <p className={`${hint} break-words`}>Opsi tetap: {q.options.join(', ')}.</p>
                : <div className="space-y-1">
                  <label className={field}>Opsi (satu per baris)<textarea className={control} aria-label={`Opsi pertanyaan ${q.label}`} ref={focusOnCommit(`options:${q.id}`)}
                    aria-invalid={optionError ? true : undefined} aria-describedby={optionError ? errorId : undefined}
                    rows={3} value={q.options.join('\n')} onChange={e => updateQuestion(q.id, { options: e.currentTarget.value.split('\n') })} /></label>
                  {optionError && <p id={errorId} role="alert" className="text-sm text-red-700">{optionError}</p>}
                </div>)}
              <label className="flex min-h-11 w-fit items-center gap-2 text-sm font-medium">
                <input type="checkbox" aria-label={`Wajib diisi: ${q.label}`} disabled={lockedRequired} checked={q.required} onChange={e => updateQuestion(q.id, { required: e.currentTarget.checked })} /> Wajib diisi
              </label>
              <div className="flex flex-wrap gap-2">
                <OrderButtons name={`pertanyaan ${q.label}`} up={questions[number - 1]?.id} down={questions[number + 1]?.id} reorder={id => change({ questions: move(draft.questions, q.id, id) })} />
                <Button type="button" variant="outline" className="min-h-11" aria-label={`Hapus pertanyaan ${q.label}`} disabled={lockedType} onClick={() => change({ questions: draft.questions.filter(item => item.id !== q.id) })}>Hapus pertanyaan</Button>
              </div>
            </fieldset>
          })}
          <Button type="button" variant="outline" className="min-h-11" aria-label={`Tambah pertanyaan di ${section.title}`} disabled={draft.questions.length >= 80} onClick={() => addQuestion(section.id)}>Tambah pertanyaan</Button>
        </fieldset>
      })}
      <Button type="button" variant="outline" className="min-h-11" disabled={draft.sections.length >= 20} onClick={() => change({ sections: [...draft.sections, {
        id: crypto.randomUUID(), position: 0, title: 'Bagian baru', description: null, archived_at: null,
      }] })}>Tambah bagian</Button>
    </fieldset>
  </form>
}
