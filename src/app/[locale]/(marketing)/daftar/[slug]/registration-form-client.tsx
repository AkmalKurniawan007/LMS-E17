'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { validateSubmission, type FormQuestion, type RegistrationForm } from '@/lib/registration-form'
import { createClient } from '@/utils/supabase/client'

type Answers = Record<string, string | string[]>
type Failure = { ok: false; error: string }
type Props = {
  definition: RegistrationForm
  headerImageUrl: string | null
  startSubmissionAction: (slug: string, version: number) => Promise<{ ok: true; draftToken: string } | Failure>
  prepareUploadAction: (slug: string, draftToken: string, questionId: string, mime: string, size: number) =>
    Promise<{ ok: true; uploadId: string; path: string; token: string } | Failure>
  submitRegistrationAction: (slug: string, version: number, draftToken: string, answers: Answers, uploadIds: string[]) =>
    Promise<{ ok: true } | (Failure & { fieldErrors?: Record<string, string> })>
}

const card = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6'
const control = 'min-h-11 w-full rounded-md border border-slate-500 bg-white px-3 py-2 text-base text-e17-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-e17-navy'
const button = 'min-h-11 cursor-pointer motion-reduce:transition-none motion-reduce:active:scale-100'
const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position
const firstControl = (q: FormQuestion) => q.type === 'checkboxes' || q.type === 'multiple_choice' ? `${q.id}-0` : q.id
const uploadFailure = 'Gagal mengunggah lampiran. Coba kirim lagi.'

export default function RegistrationFormClient({
  definition, headerImageUrl, startSubmissionAction, prepareUploadAction, submitRegistrationAction,
}: Props) {
  const [sectionIndex, setSectionIndex] = useState(0)
  const [answers, setAnswers] = useState<Answers>({})
  const [files, setFiles] = useState<Record<string, File>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [previews, setPreviews] = useState<Record<string, { file: File; url: string }>>({})
  const [focus, setFocus] = useState<{ id: string } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const locked = useRef(false)
  const uiId = useId()
  const summaryId = `${uiId}-errors`
  const headingId = `${uiId}-section`
  const thanksId = `${uiId}-thanks`
  const progressId = `${uiId}-progress`
  const sections = definition.sections.toSorted(byPosition)
  const questionsBySection = sections.map(({ id }) => definition.questions.filter(q => q.section_id === id).toSorted(byPosition))
  const section = sections[sectionIndex]
  const sectionId = section?.id
  const questions = questionsBySection[sectionIndex] ?? []
  const final = sectionIndex === sections.length - 1

  useEffect(() => {
    const next: typeof previews = {}
    for (const q of definition.questions) {
      const file = files[q.id]
      if (q.section_id === sectionId && q.type === 'file' && file &&
        (file.type === 'image/png' || file.type === 'image/jpeg') &&
        file.size > 0 && file.size <= (q.system_key === 'pas_foto' ? 2 : 5) * 1024 ** 2) {
        next[q.id] = { file, url: URL.createObjectURL(file) }
      }
    }
    setPreviews(next)
    return () => { for (const { url } of Object.values(next)) URL.revokeObjectURL(url) }
  }, [definition.questions, files, sectionId])

  useEffect(() => {
    if (!status && focus) root.current?.querySelector<HTMLElement>(`[id="${focus.id}"]`)?.focus()
  }, [focus, status])

  function goTo(index: number) {
    setSectionIndex(index)
    const first = questionsBySection[index][0]
    setFocus({ id: first ? firstControl(first) : headingId })
  }

  function showErrors(next: Record<string, string>, message?: string) {
    const scoped = Object.fromEntries(questionsBySection.flat().filter(q => Object.hasOwn(next, q.id)).map(q => [q.id, next[q.id]]))
    const general = next._form || message
    setErrors(general ? { ...scoped, _form: general } : scoped)
    const index = questionsBySection.findIndex(group => group.some(q => Object.hasOwn(scoped, q.id)))
    if (index < 0) {
      setFocus({ id: summaryId })
      return
    }
    setSectionIndex(index)
    setFocus({ id: firstControl(questionsBySection[index].find(q => Object.hasOwn(scoped, q.id))!) })
  }

  function clearError(id: string) {
    setErrors(previous => {
      const next = { ...previous }
      delete next[id]
      delete next._form
      return next
    })
  }

  function changeAnswer(id: string, value: string | string[]) {
    setAnswers(previous => ({ ...previous, [id]: value }))
    clearError(id)
  }

  function selectFile(id: string, file?: File) {
    setFiles(previous => {
      const next = { ...previous }
      if (file) next[id] = file
      else delete next[id]
      return next
    })
    clearError(id)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || sent) return
    // Local metadata is only a preview check; the server verifies the uploaded bytes.
    const metadata = Object.fromEntries(Object.entries(files).map(([id, file]) => [id, { mime_type: file.type, size_bytes: file.size }]))
    const validation = validateSubmission(definition, answers, metadata)
    if (!validation.ok) {
      const next = final ? validation.fieldErrors : Object.fromEntries(Object.entries(validation.fieldErrors)
        .filter(([id]) => id === '_form' || questions.some(q => q.id === id)))
      if (Object.keys(next).length) {
        showErrors(next)
        return
      }
    }
    setErrors({})
    if (!final) {
      goTo(sectionIndex + 1)
      return
    }
    if (!validation.ok) return

    locked.current = true
    let uploadingQuestion: string | undefined
    const { slug, definition_version: version } = definition
    try {
      // Start a new draft on each attempt; never resume or overwrite a previous upload grant.
      setStatus('Menyiapkan kiriman…')
      const draft = await startSubmissionAction(slug, version)
      if (!draft.ok) return showErrors({}, draft.error)
      const uploadIds: string[] = []
      const attachments = Object.entries(validation.normalized.files)
      const storage = attachments.length ? createClient().storage.from('registration-files') : null
      for (const [questionId, { mime_type, size_bytes }] of attachments) {
        uploadingQuestion = questionId
        setStatus(`Mengunggah ${uploadIds.length + 1} dari ${attachments.length} lampiran…`)
        const grant = await prepareUploadAction(slug, draft.draftToken, questionId, mime_type, size_bytes)
        if (!grant.ok) return showErrors({ [questionId]: grant.error })
        const { error } = await storage!.uploadToSignedUrl(grant.path, grant.token, files[questionId])
        if (error) return showErrors({ [questionId]: uploadFailure })
        uploadIds.push(grant.uploadId)
      }
      uploadingQuestion = undefined
      setStatus('Mengirim jawaban…')
      const result = await submitRegistrationAction(slug, version, draft.draftToken, validation.normalized.answers, uploadIds)
      if (!result.ok) return showErrors(result.fieldErrors ?? {}, result.error)
      setAnswers({})
      setFiles({})
      setSent(true)
      setFocus({ id: thanksId })
    } catch {
      if (uploadingQuestion) showErrors({ [uploadingQuestion]: uploadFailure })
      else showErrors({}, 'Kiriman belum dapat dipastikan. Coba lagi.')
    } finally {
      locked.current = false
      setStatus(null)
    }
  }

  function renderQuestion(q: FormQuestion) {
    const { id, type, label, required, help_text: help } = q
    const error = errors[id]
    const file = files[id]
    const photo = q.system_key === 'pas_foto'
    const multiline = type === 'paragraph'
    const group = type === 'multiple_choice' || type === 'checkboxes'
    const caption = <>{label}{required && <span className="text-sm font-normal"> (wajib)</span>}</>
    const describedBy = [help && `${id}-help`, type === 'file' && `${id}-file`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
    const feedback = { 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined }
    const activeValue = answers[id]
    const value = typeof activeValue === 'string' ? activeValue : ''
    const selected = Array.isArray(activeValue) ? activeValue : []
    const helpText = help && <p id={`${id}-help`} className="whitespace-pre-wrap text-sm text-slate-700">{help}</p>
    const errorText = error && <p id={`${id}-error`} className="text-sm font-medium text-red-800">{error}</p>
    if (group) return (
      <div key={id} className={card}>
        <fieldset className="min-w-0 space-y-2">
          <legend className="font-semibold">{caption}</legend>
          {helpText}
          {q.options.map((option, i) => (
            <label key={option} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-slate-50">
              <input id={`${id}-${i}`} type={type === 'checkboxes' ? 'checkbox' : 'radio'} name={id}
                className="size-5 shrink-0 accent-e17-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-e17-navy"
                checked={type === 'checkboxes' ? selected.includes(option) : value === option}
                required={type === 'multiple_choice' && required} {...feedback}
                onChange={event => changeAnswer(id, type === 'checkboxes'
                  ? event.currentTarget.checked ? [...selected, option] : selected.filter(item => item !== option)
                  : option)} />
              <span className="min-w-0">{option}</span>
            </label>
          ))}
          {errorText}
        </fieldset>
      </div>
    )
    const inputProps = { id, required, value, ...feedback }
    return (
      <div key={id} className={`${card} space-y-2`}>
        <label htmlFor={id} className="block font-semibold">{caption}</label>
        {helpText}
        {type === 'file' ? (
          <>
            <p id={`${id}-file`} className="text-sm text-slate-700" aria-live="polite">
              {photo ? 'JPG atau PNG, maks. 2 MiB.' : 'PDF, JPG, atau PNG, maks. 5 MiB.'}
              {file && <> Dipilih: <b className="break-all">{file.name}</b>. File diunggah saat form dikirim.</>}
            </p>
            <Input id={id} type="file" accept={photo ? 'image/jpeg,image/png' : 'application/pdf,image/jpeg,image/png'}
              aria-required={required} {...feedback} className={`${control} h-auto cursor-pointer file:mr-2 file:font-semibold`}
              onChange={event => {
                const input = event.currentTarget
                const picked = input.files?.[0]
                if (picked) selectFile(id, picked)
                input.value = ''
              }} />
            {/* eslint-disable-next-line @next/next/no-img-element -- Preview is a browser-only blob URL. */}
            {file && previews[id]?.file === file && <img src={previews[id].url} alt="Pratinjau file terpilih" className="max-h-36 max-w-full rounded-md object-contain" />}
            {file && <Button type="button" variant="outline" className={button} onClick={() => {
              selectFile(id)
              setFocus({ id })
            }}>Hapus file</Button>}
          </>
        ) : multiline ? (
          <textarea {...inputProps} maxLength={5000} rows={4} className={control}
            onChange={event => changeAnswer(id, event.currentTarget.value)} />
        ) : type === 'dropdown' ? (
          <select {...inputProps} className={control} onChange={event => changeAnswer(id, event.currentTarget.value)}>
            <option value="">Pilih jawaban</option>
            {q.options.map(option => <option key={option} value={option}>{option}</option>)}
          </select>
        ) : (
          <Input {...inputProps} type={type === 'phone' ? 'tel' : type === 'short_text' ? 'text' : type}
            maxLength={type === 'email' ? 254 : type === 'phone' ? 16 : type === 'date' ? undefined : 1000}
            autoComplete={q.system_key === 'full_name' ? 'name' : type === 'email' ? 'email' : type === 'phone' ? 'tel' : undefined}
            className={control} onChange={event => changeAnswer(id, event.currentTarget.value)} />
        )}
        {errorText}
      </div>
    )
  }

  return (
    <div ref={root} className="mx-auto max-w-2xl wrap-break-word px-4 py-8 text-e17-navy sm:py-12">
      {sent ? (
        <div className={card}>
          <h1 id={thanksId} tabIndex={-1} className="text-2xl font-bold">Terima kasih!</h1>
          <p className="mt-2 text-slate-700">Pengisian form pendaftaran telah selesai.</p>
        </div>
      ) : !definition.is_open || !section ? (
        <h1 className={card}>Pendaftaran ditutup.</h1>
      ) : (
        <>
          <header className="overflow-hidden rounded-xl border border-slate-200 border-t-[6px] bg-white" style={{ borderTopColor: definition.theme_color }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Header is served by the trusted local route. */}
            {headerImageUrl && <img src={headerImageUrl} alt="" className="aspect-[4/1] w-full object-cover" />}
            <div className="space-y-2 p-4 sm:p-6">
              <h1 className="text-2xl font-bold sm:text-3xl">{definition.title}</h1>
              {definition.description && <p className="whitespace-pre-wrap text-slate-700">{definition.description}</p>}
            </div>
          </header>
          <form noValidate method="post" onSubmit={handleSubmit} className="mt-4 space-y-4">
            {Object.keys(errors).length > 0 && (errors._form || questions.some(q => errors[q.id])) && (
              <p id={summaryId} role="alert" tabIndex={-1} className="rounded-md bg-red-50 p-3 font-medium text-red-800">
                {errors._form || 'Periksa pertanyaan yang ditandai di bagian ini.'}
              </p>
            )}
            <div className={card}>
              <p id={progressId} className="text-sm font-medium text-slate-700">Bagian {sectionIndex + 1} dari {sections.length}</p>
              <progress value={sectionIndex + 1} max={sections.length} aria-labelledby={progressId} className="h-2 w-full accent-e17-navy" />
              <h2 id={headingId} tabIndex={-1} className="mt-2 text-xl font-semibold">{section.title}</h2>
              {section.description && <p className="mt-1 whitespace-pre-wrap text-slate-700">{section.description}</p>}
              {questions.some(q => q.type === 'file') && <p className="mt-2 text-sm text-slate-700">Maks. 8 file dan 20 MiB untuk semua bagian.</p>}
            </div>
            <fieldset disabled={!!status} aria-labelledby={headingId} className="min-w-0 space-y-4">
              {questions.map(renderQuestion)}
              <div className="flex flex-wrap justify-between gap-3">
                {sectionIndex > 0 && <Button type="button" variant="outline" className={button} onClick={() => goTo(sectionIndex - 1)}>Kembali</Button>}
                <Button type="submit" disabled={!!status} className={`${button} ml-auto`}>{final ? 'Kirim pendaftaran' : 'Lanjut'}</Button>
              </div>
            </fieldset>
            <p role="status" className="text-sm text-slate-700">{status}</p>
          </form>
        </>
      )}
    </div>
  )
}
