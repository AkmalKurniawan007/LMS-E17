'use client'

import { useRef, useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { exportResponses, getResponse, listResponses, setResponseStatus } from './actions'

type List = Awaited<ReturnType<typeof listResponses>>
type Detail = Extract<Awaited<ReturnType<typeof getResponse>>, { ok: true }>
const STATUS_LABEL = { baru: 'Baru', diterima: 'Diterima', ditolak: 'Ditolak', didaftarkan: 'Didaftarkan' }
const DATE_FORMAT = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
const SELECT_STYLE = 'min-h-11 rounded-md border border-slate-300 bg-white px-3 text-sm focus-visible:ring-2 focus-visible:ring-e17-navy'
const CELL_STYLE = 'px-3 py-2 align-middle'

function download(url: string, filename?: string) {
  const link = document.createElement('a')
  link.href = url
  link.rel = 'noreferrer'
  link.referrerPolicy = 'no-referrer'
  if (filename) link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
}

function focusDetail(element: HTMLElement | null) {
  element?.focus()
}

export function ResponseList({ formId, initial }: { formId: string; initial: Extract<List, { ok: true }> }) {
  const [list, setList] = useState<List>(initial)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [filters, setFilters] = useState({ q: '', status: '' })
  const [selection, setSelection] = useState<string[]>([])
  const [targetStatus, setTargetStatus] = useState('diterima')
  const [detail, setDetail] = useState<Detail | null>(null)
  const [notice, setNotice] = useState<{ error?: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const detailTrigger = useRef<HTMLButtonElement>(null)

  function run(operation: () => Promise<unknown>) {
    setNotice(null)
    startTransition(async () => {
      try {
        await operation()
      } catch {
        setNotice({ error: true, text: 'Permintaan tidak berhasil. Silakan coba lagi.' })
      }
    })
  }

  async function load(nextFilters: typeof filters, page = 1) {
    const result = await listResponses(formId, { ...nextFilters, page })
    setFilters(nextFilters)
    setList(result)
    setSelection([])
    setDetail(null)
    return result
  }

  function showDetail(id: string, button: HTMLButtonElement) {
    run(async () => {
      const result = await getResponse(formId, id)
      if (!result.ok) return setNotice({ error: true, text: result.error })
      detailTrigger.current = button
      setDetail(result)
    })
  }

  function updateStatus() {
    run(async () => {
      const result = await setResponseStatus(formId, selection, targetStatus)
      if (!result.ok) return setNotice({ error: true, text: result.error })
      setNotice({ text: `Status ${result.updated} jawaban diubah.` })
      await load(filters)
    })
  }

  function downloadExcel() {
    run(async () => {
      const result = await exportResponses(formId, filters)
      if (!result.ok) return setNotice({ error: true, text: result.error })
      const bytes = Uint8Array.from(atob(result.base64), (char) => char.charCodeAt(0))
      const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      download(url, result.filename)
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setNotice({ text: 'Unduhan Excel dimulai.' })
    })
  }

  return (
    <div className="space-y-5">
      <form onSubmit={(event) => {
        event.preventDefault()
        run(async () => {
          const result = await load({ q, status })
          if (result.ok) setNotice({ text: `Hasil pencarian dan filter: ${result.total} jawaban.` })
        })
      }}>
        <fieldset disabled={pending} className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <legend className="px-1 font-semibold text-e17-dark">Cari dan filter</legend>
          <label className="grid flex-1 gap-1 text-sm font-medium sm:min-w-52">
            Nama, email, atau WhatsApp
            <Input className="h-11" type="search" value={q} maxLength={120} onChange={(event) => setQ(event.target.value)} autoComplete="off" />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Status jawaban
            <select className={SELECT_STYLE} value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">Semua status</option>
              {Object.entries(STATUS_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <Button type="submit" className="min-h-11">Terapkan</Button>
          <p className="basis-full text-sm text-slate-600">
            Pencarian dan ekspor memeriksa maksimal 200 jawaban sesuai filter status. Ekspor dibatasi sekitar 4 juta karakter teks dan 4 MB data saat dikirim.
          </p>
        </fieldset>
      </form>

      <p role="status" className="text-sm text-slate-700">
        {pending ? 'Memproses permintaan…' : !notice?.error ? notice?.text : null}
      </p>
      {notice?.error && <p role="alert" className="rounded-md bg-red-50 p-3 text-red-800">{notice.text}</p>}
      {!list.ok ? <p role="alert" className="rounded-md bg-red-50 p-3 text-red-800">{list.error}</p> : (
        <section aria-labelledby="daftar-jawaban" aria-busy={pending} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="daftar-jawaban" className="font-semibold text-e17-dark">{list.total} jawaban</h2>
            <Button variant="outline" className="min-h-11" disabled={pending || list.total === 0} onClick={downloadExcel}>
              Ekspor hasil filter (Excel)
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm font-medium">
              Status baru untuk pilihan
              <select className={SELECT_STYLE} value={targetStatus} disabled={pending} onChange={(event) => setTargetStatus(event.target.value)}>
                <option value="diterima">Diterima</option>
                <option value="ditolak">Ditolak</option>
                <option value="baru">Baru</option>
              </select>
            </label>
            <Button variant="orange" className="min-h-11" disabled={pending || selection.length === 0} onClick={updateStatus}>
              Ubah status ({selection.length} dipilih)
            </Button>
          </div>
          <p className="text-sm text-slate-600">Pilihan hanya berlaku di halaman ini. Status Didaftarkan tidak dapat diubah.</p>
          {list.rows.length === 0 ? <p className="rounded-lg border border-slate-200 bg-white p-4 text-slate-700">Tidak ada jawaban di halaman ini.</p> : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white" tabIndex={0} role="region" aria-label="Tabel jawaban pendaftaran">
              <table className="w-full text-left text-sm text-slate-800">
                <thead className="bg-slate-100">
                  <tr>{['Pilih', 'Nama', 'Email', 'WhatsApp', 'Status', 'Waktu kirim (WIB)', 'Detail'].map((label) => (
                    <th key={label} scope="col" className={CELL_STYLE}>{label}</th>
                  ))}</tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {list.rows.map((row) => (
                    <tr key={row.id}>
                      <td className={CELL_STYLE}>
                        {row.status === 'didaftarkan' ? '—' : (
                          <label className="grid min-h-11 min-w-11 place-items-center">
                            <span className="sr-only">Pilih jawaban {row.name} ({row.email})</span>
                            <input type="checkbox" className="size-4 accent-e17-navy" disabled={pending} checked={selection.includes(row.id)}
                              onChange={(event) => {
                                const checked = event.currentTarget.checked
                                setSelection((previous) => checked ? [...previous, row.id] : previous.filter((id) => id !== row.id))
                              }} />
                          </label>
                        )}
                      </td>
                      <th scope="row" className={`${CELL_STYLE} min-w-28 wrap-anywhere`}>{row.name || '—'}</th>
                      <td className={`${CELL_STYLE} wrap-anywhere`}>{row.email || '—'}</td>
                      <td className={CELL_STYLE}>{row.phone || '—'}</td>
                      <td className={CELL_STYLE}>{STATUS_LABEL[row.status]}</td>
                      <td className={CELL_STYLE}>{DATE_FORMAT.format(new Date(row.submittedAt))}</td>
                      <td className={CELL_STYLE}>
                        <Button variant="outline" className="min-h-11" disabled={pending} aria-label={`Lihat detail ${row.name} (${row.email})`}
                          onClick={(event) => showDetail(row.id, event.currentTarget)}>
                          Lihat detail
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <nav aria-label="Halaman jawaban" className="flex flex-wrap items-center gap-3 text-sm">
            <Button variant="outline" className="min-h-11" disabled={pending || list.page <= 1}
              onClick={() => run(() => load(filters, list.page - 1))}>Sebelumnya</Button>
            <span aria-live="polite">Halaman {list.page} dari {Math.max(1, Math.ceil(list.total / list.pageSize))}</span>
            <Button variant="outline" className="min-h-11" disabled={pending || list.page * list.pageSize >= list.total}
              onClick={() => run(() => load(filters, list.page + 1))}>Berikutnya</Button>
          </nav>
        </section>
      )}

      {detail && (
        <section key={detail.id} aria-labelledby="detail-jawaban" tabIndex={-1} ref={focusDetail}
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 focus-visible:ring-2 focus-visible:ring-e17-navy">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 wrap-anywhere">
              <h2 id="detail-jawaban" className="text-lg font-bold text-e17-dark">Detail jawaban: {detail.name}</h2>
              <p className="text-sm text-slate-600">Versi form {detail.definitionVersion} · {STATUS_LABEL[detail.status]}</p>
            </div>
            <Button variant="outline" className="min-h-11" disabled={pending} onClick={() => { setDetail(null); detailTrigger.current?.focus() }}>Tutup detail</Button>
          </div>
          {detail.sections.map((section) => (
            <div key={section.id} className="space-y-2 border-t border-slate-200 pt-3">
              <h3 className="font-semibold wrap-anywhere">{section.title}</h3>
              <dl className="space-y-3">
                {section.fields.map((field) => (
                  <div key={field.id} className="wrap-anywhere">
                    <dt className="text-sm font-medium text-slate-700">{field.label}</dt>
                    <dd className="whitespace-pre-wrap">
                      {field.fileId ? (
                        <a rel="noreferrer" download aria-label={`Unduh lampiran: ${field.label}`}
                          href={`/api/admin/registration-forms/${formId}/responses/${detail.id}/files/${field.fileId}`}
                          className="inline-flex min-h-11 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-e17-dark hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-e17-navy">
                          Unduh lampiran
                        </a>
                      ) : field.value ?? '—'}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
