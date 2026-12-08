'use client'

import { useActionState, useState, type ComponentProps } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createForm, saveForm } from '../actions'
import RegistrationFormBuilder from './builder'

type BuilderProps = ComponentProps<typeof RegistrationFormBuilder>

const uploadHeaderImage: BuilderProps['uploadHeaderImageAction'] = async (formId, formData) => {
  const file = formData.get('file')
  const failure = { ok: false as const, error: 'Unggah gambar gagal. Silakan coba lagi.' }
  if (!(file instanceof File)) return failure
  try {
    const response = await fetch(`/api/admin/registration-forms/${encodeURIComponent(formId)}/header`, {
      method: 'POST', body: file, headers: { 'Content-Type': file.type }, mode: 'same-origin',
      credentials: 'same-origin', redirect: 'error', cache: 'no-store',
    })
    const result = await response.json()
    if (response.ok && result?.ok === true && typeof result.path === 'string' && typeof result.previewUrl === 'string') {
      return { ok: true, path: result.path, previewUrl: result.previewUrl }
    }
    if (!response.ok && result?.ok === false && typeof result.error === 'string') return { ok: false, error: result.error }
  } catch {
    // The route or session can expire without returning JSON.
  }
  return failure
}

export default function EditorClient(props: Pick<BuilderProps, 'definition' | 'headerImageUrl'>) {
  return <RegistrationFormBuilder {...props} saveFormAction={saveForm} uploadHeaderImageAction={uploadHeaderImage} />
}

export function CreateRegistrationForm() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [error, submit, pending] = useActionState(async (_: string, data: FormData) => {
    try {
      const result = await createForm(data.get('title'))
      if (!result.ok) return result.error
      router.push(`/admin/forms/${result.id}`)
      setTitle('')
      return ''
    } catch {
      return 'Form baru tidak dapat dibuat. Silakan coba lagi.'
    }
  }, '')

  return <form action={submit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
    <h2 className="font-semibold text-e17-dark">Buat form baru</h2>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <label className="min-w-0 flex-1 space-y-1 text-sm font-medium text-slate-700">
        <span>Judul form</span>
        <Input name="title" className="min-h-11" maxLength={200} required value={title} disabled={pending}
          aria-describedby="registration-create-hint" onChange={event => setTitle(event.target.value)} />
      </label>
      <Button type="submit" className="min-h-11" disabled={pending}>{pending ? 'Membuat…' : 'Buat form'}</Button>
    </div>
    <p id="registration-create-hint" className="text-sm text-slate-600">Form baru masih tutup dan sudah berisi 8 pertanyaan bawaan.</p>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
  </form>
}

export function CopyRegistrationLink({ path }: { path: string }) {
  const [status, setStatus] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href)
      setStatus('Tautan disalin.')
    } catch {
      setStatus('Salin secara manual dari kolom tautan.')
    }
  }
  return <div className="min-w-0 space-y-1">
    <div className="flex flex-col items-start gap-2 sm:flex-row">
      <Input readOnly value={path} aria-label="Tautan publik" className="min-h-11 min-w-0 sm:max-w-xs"
        onFocus={event => event.currentTarget.select()} />
      <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={copy}>Salin tautan</Button>
    </div>
    <p role="status" className="text-sm text-slate-600">{status}</p>
  </div>
}
