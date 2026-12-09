'use client'

import { useState, useTransition, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BOOTCAMP_IMPORT_COLUMNS, MAX_BOOTCAMP_IMPORT_ROWS, parseBootcampRows } from '@/lib/bootcamp-import'
import { ENROLLMENT_STATUS_LABELS } from '@/lib/enrollment-status'
import { importBootcampParticipants, listPendingBootcampInvites, resendBootcampInvite } from './actions'

type Preview = ReturnType<typeof parseBootcampRows>
type CompletedImport = Extract<Awaited<ReturnType<typeof importBootcampParticipants>>, { ok: true }>
type PendingInvite = Extract<Awaited<ReturnType<typeof listPendingBootcampInvites>>, { ok: true }>['participants'][number]

const columnLabels = ['Email', 'Nama Lengkap', 'WhatsApp', 'Domisili', 'Status Saat Ini', 'Instansi']
const profileLabels = { full_name: 'Nama Lengkap', phone: 'WhatsApp', domicile: 'Domisili', institution: 'Instansi', current_status: 'Status Saat Ini' }
const outcomes = { enrolled: 'Terdaftar', already_enrolled: 'Sudah terdaftar', staff_skipped: 'Dilewati', error: 'Gagal' }
const heading = 'bg-slate-50 text-left text-slate-700 [&>th]:px-4 [&>th]:py-3'
const cells = 'border-t border-slate-200 align-top [&>td]:px-4 [&>td]:py-3'

export function BootcampImportForm({ batches }: { batches: { id: string; name: string }[] }) {
  const [fileName, setFileName] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [batchId, setBatchId] = useState('')
  const [result, setResult] = useState<CompletedImport | null>(null)
  const [invites, setInvites] = useState<PendingInvite[] | null>(null)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, startTransition] = useTransition()

  function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setFileName(file.name)
    setPreview(null)
    setResult(null)
    setError('')
    setNotice('')
    setProgress('Membaca file…')
    startTransition(async () => {
      try {
        const xlsx = await import('xlsx')
        const extension = file.name.split('.').pop()?.toLowerCase()
        if (extension !== 'csv' && extension !== 'xlsx') {
          setError('Pilih file dengan format CSV atau XLSX.')
          return
        }
        // Jangan ubah nol awal atau tanda + pada nomor WhatsApp di CSV.
        const book = extension === 'csv'
          ? xlsx.read(await file.text(), { type: 'string', raw: true })
          : xlsx.read(await file.arrayBuffer(), { type: 'array' })
        const sheet = book.Sheets[book.SheetNames[0]]
        const parsed = parseBootcampRows(sheet ? xlsx.utils.sheet_to_json(sheet, { defval: '' }) : [])
        setPreview(parsed)
        if (!parsed.rows.length && !parsed.errors.length) setError('File tidak berisi data peserta.')
      } catch {
        setError('File tidak dapat dibaca. Periksa isinya atau gunakan template CSV.')
      }
    })
  }

  function processImport() {
    if (pending || !preview?.rows.length || !batchId || result) return
    setError('')
    setNotice('')
    setInvites(null)
    setProgress(`0 dari ${preview.rows.length} baris dikonfirmasi.`)
    startTransition(async () => {
      let summary: CompletedImport = { ok: true, results: [], validationErrors: [] }
      setResult(summary)
      try {
        for (let index = 0; index < preview.rows.length; index += 10) {
          const chunk = preview.rows.slice(index, index + 10)
          const outcome = await importBootcampParticipants(chunk, batchId, chunk.map((row) => row.row))
          summary = { ok: true, results: [...summary.results, ...(outcome.ok ? outcome.results : [])],
            validationErrors: [...summary.validationErrors, ...(outcome.validationErrors ?? [])],
            auditWarning: outcome.ok ? outcome.auditWarning : undefined }
          setResult(summary)
          if (!outcome.ok) {
            return setError(`Impor berhenti pada baris ${chunk[0].row}. ${outcome.message} Potongan berikutnya belum diproses.`)
          }
          const confirmed = Math.min(index + chunk.length, preview.rows.length)
          setProgress(`${confirmed} dari ${preview.rows.length} baris telah diproses.`)
          if (outcome.auditWarning) return setError(`Impor berhenti setelah ${confirmed} baris. Potongan berikutnya belum diproses.`)
        }
        setNotice(`Impor selesai. ${summary.results.filter((row) => row.outcome === 'enrolled').length} peserta berhasil didaftarkan.`)
      } catch {
        setError('Hasil potongan terakhir belum dapat dikonfirmasi. Potongan berikutnya belum diproses. Periksa daftar peserta dan audit sebelum mengulang.')
      }
    })
  }

  function checkInvites() {
    if (!batchId || pending) return
    setError('')
    setNotice('')
    setProgress('Memeriksa undangan yang belum terkirim…')
    setInvites(null)
    startTransition(async () => {
      const found: PendingInvite[] = []
      let offset: number | null = 0
      try {
        while (offset !== null) {
          const response = await listPendingBootcampInvites(batchId, offset)
          if (!response.ok) return setError(response.message)
          found.push(...response.participants)
          offset = response.nextOffset
        }
        setInvites(found)
        setNotice('Pemeriksaan undangan selesai.')
      } catch {
        setError('Daftar undangan Bootcamp belum dapat diperiksa.')
      }
    })
  }

  function resend(email: string, send: PendingInvite['resend']) {
    if (pending) return
    setError('')
    setNotice('')
    setProgress('Mengirim ulang email…')
    startTransition(async () => {
      try {
        const response = await send()
        if (!response.ok) return setError(response.message)
        setInvites((previous) => previous?.filter((invite) => invite.email !== email) ?? null)
        setResult((previous) => previous && { ...previous, results: previous.results.map((row) =>
          row.email === email && row.resendUserId ? { ...row, resendUserId: undefined, message: response.message } : row,
        ) })
        setNotice(response.message)
      } catch {
        setError('Status pengiriman email belum dapat dikonfirmasi. Coba lagi nanti.')
      }
    })
  }

  const previewRows = new Map(preview?.rows.map((row) => [row.row, row]))
  const rowErrors = new Map<number, string[]>()
  for (const problem of preview?.errors ?? []) {
    rowErrors.set(problem.row, [...(rowErrors.get(problem.row) ?? []), problem.message])
  }
  const rowNumbers = [...new Set([...previewRows.keys(), ...rowErrors.keys()])].filter((row) => row > 0).sort((a, b) => a - b)

  return (
    <div className="space-y-6">
      <section className="card-clean space-y-4 p-5">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Peserta yang baru didaftarkan selalu mendapat tier <strong>bootcamp</strong>. Peserta dengan akun baru akan menerima email <strong>Buat Kata Sandi</strong>. Akun lama memakai kata sandinya sendiri.
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="bootcamp-file" className="block text-sm font-semibold text-slate-700">File peserta (CSV atau XLSX)</label>
            <Input id="bootcamp-file" type="file" accept=".csv,.xlsx" className="h-11 py-2" disabled={pending} onChange={readFile} aria-describedby="bootcamp-file-hint" />
            <p id="bootcamp-file-hint" className="text-sm text-slate-600">
              Maksimal {MAX_BOOTCAMP_IMPORT_ROWS} baris. Untuk Excel, hanya lembar pertama yang dibaca. Template hanya berisi nama kolom.
            </p>
            <p className="break-words text-sm text-slate-600">Contoh fiktif (jangan diimpor): peserta.contoh@example.invalid, Peserta Contoh, 08000000000, Kota Contoh, Umum, Instansi Contoh.</p>
            {fileName && <p className="break-all text-sm font-medium text-slate-700">File dipilih: {fileName}</p>}
          </div>
          <div className="space-y-2">
            <label htmlFor="bootcamp-batch" className="block text-sm font-semibold text-slate-700">Batch tujuan</label>
            <select id="bootcamp-batch" value={batchId} onChange={(event) => { setBatchId(event.target.value); setInvites(null); setError(''); setNotice('') }} disabled={pending || !!result || !batches.length}
              className="h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-e17-navy disabled:opacity-50">
              <option value="">{batches.length ? 'Pilih batch' : 'Tidak ada batch tersedia'}</option>
              {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="orange" className="h-11" disabled={pending || !preview?.rows.length || !batchId || !!result} onClick={processImport}>
            Proses Impor
          </Button>
          <Button type="button" variant="outline" className="h-11" disabled={pending || !batchId} onClick={checkInvites}>
            Cek Undangan Belum Terkirim
          </Button>
        </div>
        <div role="status" className="text-sm text-slate-700">{pending ? progress : notice}</div>
        {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
      </section>

      {invites && (
        <section className="card-clean space-y-2 p-5">
          <h2 className="text-lg font-bold text-e17-dark">Undangan Belum Terkirim</h2>
          {!invites.length && <p className="text-sm text-slate-600">Tidak ada undangan tertunda untuk batch ini.</p>}
          <ul className="divide-y divide-slate-200 text-sm">
            {invites.map((invite) => <li key={invite.email} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <p className="break-all text-slate-700">{invite.name ? `${invite.name} · ` : ''}{invite.email}</p>
              <Button type="button" variant="outline" className="h-11" disabled={pending}
                aria-label={`Kirim ulang email buat kata sandi ke ${invite.email}`} onClick={() => resend(invite.email, invite.resend)}>
                Kirim Ulang Email
              </Button>
            </li>)}
          </ul>
        </section>
      )}

      {preview && !result && (
        <section className="card-clean overflow-hidden">
          <div className="space-y-1 p-5">
            <h2 id="bootcamp-preview" className="text-lg font-bold text-e17-dark">Pratinjau Peserta</h2>
            <p className="text-sm text-slate-600">{preview.rows.length} baris valid. Baris tidak valid tidak akan diproses.</p>
            {rowErrors.get(0)?.map((message) => <p key={message} className="text-sm text-red-700">{message}</p>)}
          </div>
          {rowNumbers.length > 0 && (
            <div className="max-h-96 overflow-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-e17-navy" tabIndex={0} role="region" aria-labelledby="bootcamp-preview">
              <table className="w-full text-sm text-slate-900" aria-labelledby="bootcamp-preview">
                <thead><tr className={heading}>
                  <th scope="col">Baris</th>{columnLabels.map((name) => <th key={name} scope="col">{name}</th>)}<th scope="col">Validasi</th>
                </tr></thead>
                <tbody>{rowNumbers.map((number) => {
                  const row = previewRows.get(number)
                  return <tr key={number} className={cells}>
                    <td>{number}</td>
                    {row ? <>
                      {BOOTCAMP_IMPORT_COLUMNS.map((field) => <td key={field} className="break-words">{row[field] || '—'}</td>)}
                      <td className="font-medium text-emerald-700">Valid</td>
                    </> : <td colSpan={7} className="text-red-700">{rowErrors.get(number)?.join(' · ')}</td>}
                  </tr>
                })}</tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {result && (
        <section className="card-clean overflow-hidden">
          <div className="space-y-1 p-5">
            <h2 id="bootcamp-result" className="text-lg font-bold text-e17-dark">Hasil Impor</h2>
            {rowErrors.size > 0 && <>
              <p className="text-sm text-slate-600">Baris yang ditolak saat pratinjau tidak dikirim dan tidak masuk audit server.</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-red-700">
                {[...rowErrors].map(([row, issues]) => <li key={row}>{row ? `Baris ${row}: ` : ''}{issues.join(' · ')}</li>)}
              </ul>
            </>}
            {result.auditWarning && <p role="alert" className="text-sm text-amber-800">{result.auditWarning}</p>}
            {result.validationErrors.map((entry, index) => <p key={index} className="text-sm text-red-700">
              Ditolak server: {entry.row ? `baris ${entry.row} — ` : ''}{entry.message}
            </p>)}
          </div>
          <div className="max-h-96 overflow-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-e17-navy" tabIndex={0} role="region" aria-labelledby="bootcamp-result">
            <table className="w-full text-left text-sm text-slate-900" aria-labelledby="bootcamp-result">
              <thead><tr className={heading}>
                <th scope="col">Baris</th><th scope="col">Email</th><th scope="col">Hasil</th><th scope="col">Keterangan</th>
              </tr></thead>
              <tbody>{result.results.map((row) => <tr key={row.row} className={cells}>
                <td>{row.row}</td>
                <td className="break-all">{row.email}</td>
                <td className="font-medium">{outcomes[row.outcome]}</td>
                <td className="space-y-1">
                  <p>{row.message}</p>
                  {row.outcome === 'already_enrolled' && <p>Tier: {row.existingTier ?? '—'} · Status: {row.existingStatus ? ENROLLMENT_STATUS_LABELS[row.existingStatus] : '—'}</p>}
                  {!!row.profileConflicts?.length && <p>Data lama dipertahankan: {row.profileConflicts.map((field) => profileLabels[field]).join(', ')}.</p>}
                  {row.resendUserId && <Button type="button" variant="outline" className="h-11" disabled={pending}
                    aria-label={`Kirim ulang email buat kata sandi ke ${row.email}`} onClick={() => { if (row.resendUserId) resend(row.email, resendBootcampInvite.bind(null, row.resendUserId)) }}>
                    Kirim Ulang Email
                  </Button>}
                </td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
