'use client'

import { startTransition, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { clearSessionActivity } from '@/app/actions/session-actions'
import { SESSION_STORAGE_KEY } from '@/lib/session-idle'
import { createClient } from '@/utils/supabase/client'
import type { DocumentKind } from '@/lib/bootcamp-documents.server'
import { confirmDocumentUpload, prepareDocumentUpload, readDocumentUploadStatus, saveBirthDate } from './actions'

const documents = [
  { kind: 'pas_foto', title: 'Pas Foto', formats: 'JPG atau PNG, maksimal 2 MB.', accept: 'image/jpeg,image/png' },
  { kind: 'ijazah', title: 'Ijazah Terakhir', formats: 'PDF, JPG, atau PNG, maksimal 5 MB.', accept: 'application/pdf,image/jpeg,image/png' },
] as const

const MIN_BIRTH_DATE = '1900-01-01'

export default function UploadDocuments({ initialMissing, initialBirthDateMissing }: { initialMissing: DocumentKind[] | null; initialBirthDateMissing: boolean }) {
  const [missing, setMissing] = useState(initialMissing)
  const [birthMissing, setBirthMissing] = useState(initialBirthDateMissing)
  const [birthDate, setBirthDate] = useState('')
  const [birthError, setBirthError] = useState('')
  const [savingBirth, setSavingBirth] = useState(false)
  const [active, setActive] = useState<DocumentKind | null>(null)
  const [progress, setProgress] = useState('')
  const [errors, setErrors] = useState<Partial<Record<DocumentKind, string>>>({})
  const [pending, setPending] = useState<Partial<Record<DocumentKind, string>>>({})
  const [checkingStatus, setCheckingStatus] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const busy = !!active || loggingOut || checkingStatus || savingBirth
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())

  function setError(kind: DocumentKind, message: string) {
    setErrors(current => ({ ...current, [kind]: message }))
  }

  function remember(kind: DocumentKind, path?: string) {
    setPending(current => ({ ...current, [kind]: path }))
  }

  async function recheckStatus() {
    try {
      const latest = await readDocumentUploadStatus()
      if (latest) setMissing(latest)
      return latest
    } catch {
      return null
    }
  }

  async function confirm(kind: DocumentKind, path: string) {
    setProgress('Memeriksa file…')
    try {
      const result = await confirmDocumentUpload(kind, path)
      if (result.ok) {
        remember(kind)
        setMissing(result.missing)
        return
      }
      if (result.reason === 'invalid') {
        remember(kind)
        setError(kind, result.error)
        return
      }
    } catch {
      // The server may have saved the document even though the reply never arrived.
    }
    setProgress('Memeriksa status unggahan…')
    const latest = await recheckStatus()
    if (latest && !latest.includes(kind)) remember(kind)
    else setError(kind, 'Status belum bisa dipastikan. Coba konfirmasi lagi tanpa mengunggah ulang.')
  }

  async function runUpload(kind: DocumentKind, file: File | null, path?: string) {
    setActive(kind)
    setError(kind, '')
    try {
      if (path) { await confirm(kind, path); return }
      if (!file) return
      setProgress('Menyiapkan unggahan…')
      const grant = await prepareDocumentUpload(kind, file.type, file.size)
      if (!grant.ok) { setError(kind, grant.error); return }
      setProgress('Mengunggah file…')
      const { error } = await createClient().storage.from('participant-documents')
        .uploadToSignedUrl(grant.path, grant.token, file, { contentType: file.type })
      if (error) { setError(kind, 'File gagal diunggah. Silakan coba lagi.'); return }
      remember(kind, grant.path)
      await confirm(kind, grant.path)
    } catch {
      setError(kind, 'Dokumen belum bisa diproses. Silakan coba lagi.')
    } finally {
      setActive(null)
      setProgress('')
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, kind: DocumentKind) {
    event.preventDefault()
    if (busy || pending[kind]) return
    const file = new FormData(event.currentTarget).get('document')
    if (!(file instanceof File) || !file.size) {
      setError(kind, 'Pilih file yang tidak kosong.')
      return
    }
    startTransition(() => runUpload(kind, file))
  }

  async function submitBirthDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setSavingBirth(true)
    setBirthError('')
    try {
      const result = await saveBirthDate(birthDate)
      if (result.ok) setBirthMissing(false)
      else setBirthError(result.error)
    } catch {
      setBirthError('Tanggal lahir belum bisa disimpan. Silakan coba lagi.')
    } finally {
      setSavingBirth(false)
    }
  }

  async function logout() {
    setLoggingOut(true)
    setLogoutError('')
    try {
      await clearSessionActivity()
      const { error } = await createClient().auth.signOut()
      if (error) throw error
      window.localStorage.removeItem(SESSION_STORAGE_KEY)
      window.location.replace('/login')
    } catch {
      setLogoutError('Belum bisa keluar. Silakan coba lagi.')
      setLoggingOut(false)
    }
  }

  return (
    <>
      {missing === null ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p role="status" className="text-slate-700">
            {checkingStatus ? 'Memeriksa status dokumen…' : 'Status dokumen belum bisa diperiksa.'}
          </p>
          <Button type="button" variant="outline" className="mt-3 min-h-11" disabled={busy}
            onClick={() => startTransition(async () => {
              setCheckingStatus(true)
              await recheckStatus()
              setCheckingStatus(false)
            })}>Periksa Status</Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {documents.map(({ kind, title, formats, accept }) => {
            const required = missing.includes(kind)
            const path = pending[kind]
            const errorId = errors[kind] ? `${kind}-error` : undefined
            return (
              <section key={kind} aria-labelledby={`${kind}-title`} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 id={`${kind}-title`} className="text-lg font-semibold text-e17-navy">{title}</h2>
                <p id={`${kind}-help`} className="text-sm text-slate-700">{formats}</p>
                <div className="flex items-center gap-2">
                  {active === kind && <Loader2 aria-hidden="true" className="size-4 shrink-0 text-e17-navy motion-safe:animate-spin" />}
                  <p role="status" className={required ? 'text-sm text-slate-700' : 'text-sm font-medium text-emerald-700'}>
                    {active === kind ? progress : !required ? '✓ Sudah diunggah' : path ? 'Status unggahan belum pasti' : 'Belum diunggah'}
                  </p>
                </div>
                {required && (path ? (
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy} aria-describedby={errorId}
                    onClick={() => startTransition(() => runUpload(kind, null, path))}>Coba Konfirmasi Lagi</Button>
                ) : (
                  <form onSubmit={event => submit(event, kind)} className="space-y-3">
                    <label htmlFor={kind} className="block text-sm font-medium text-slate-900">Pilih file {title}</label>
                    <input id={kind} name="document" type="file" accept={accept} required disabled={busy}
                      aria-invalid={!!errorId} aria-describedby={errorId ? `${kind}-help ${errorId}` : `${kind}-help`}
                      onChange={() => setError(kind, '')}
                      className="block min-h-11 w-full max-w-full rounded-md border border-slate-300 text-sm text-slate-900 file:mr-2 file:min-h-11 file:border-0 file:bg-slate-100 file:px-3 file:text-slate-900 focus-visible:ring-2 focus-visible:ring-e17-navy" />
                    <Button type="submit" variant="orange" className="min-h-11" disabled={busy}>Unggah {title}</Button>
                  </form>
                ))}
                {required && errorId && <p id={errorId} role="alert" className="text-sm text-red-700">{errors[kind]}</p>}
              </section>
            )
          })}
        </div>
      )}
      {initialBirthDateMissing && (
        <section aria-labelledby="birth-date-title" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 id="birth-date-title" className="text-lg font-semibold text-e17-navy">Tanggal Lahir</h2>
          {birthMissing ? (
            <form id="birth-date-form" onSubmit={submitBirthDate} className="space-y-3">
              <label htmlFor="birth-date" className="block text-sm font-medium text-slate-900">Tanggal Lahir</label>
              <input id="birth-date" type="date" required min={MIN_BIRTH_DATE} max={today} value={birthDate} disabled={busy}
                aria-invalid={!!birthError} aria-describedby={birthError ? 'birth-date-error' : undefined}
                onChange={event => { setBirthDate(event.target.value); setBirthError('') }}
                className="block min-h-11 w-full max-w-xs rounded-md border border-slate-300 px-3 text-sm text-slate-900 focus-visible:ring-2 focus-visible:ring-e17-navy" />
              <div className="flex items-center gap-2">
                {savingBirth && <Loader2 aria-hidden="true" className="size-4 shrink-0 text-e17-navy motion-safe:animate-spin" />}
                <p role="status" className="text-sm text-slate-700">{savingBirth ? 'Menyimpan…' : 'Belum diisi'}</p>
              </div>
              <Button type="submit" variant="orange" className="min-h-11" disabled={busy}>Simpan</Button>
              {birthError && <p id="birth-date-error" role="alert" className="text-sm text-red-700">{birthError}</p>}
            </form>
          ) : <p role="status" className="text-sm font-medium text-emerald-700">✓ Sudah disimpan</p>}
        </section>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {missing?.length === 0 && !birthMissing && (
          <Button asChild variant="orange" className="min-h-11">
            {/* A full navigation bypasses any earlier prefetched redirect. */}
            <a href="/siswa">Lanjut ke Dashboard</a>
          </Button>
        )}
        <Button type="button" variant="outline" className="min-h-11" disabled={busy}
          onClick={() => startTransition(logout)}>{loggingOut ? 'Sedang keluar…' : 'Keluar'}</Button>
        {logoutError && <p role="alert" className="text-sm text-red-700">{logoutError}</p>}
      </div>
    </>
  )
}
