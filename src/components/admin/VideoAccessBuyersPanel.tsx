"use client"

import * as React from "react"
import { Loader2, Edit2, AlertCircle, CheckCircle2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { getVideoAccessBuyers, setBuyerVideoAccess } from "@/app/(lms)/(dashboard)/admin/marketing/program-actions"
import { previewExpiry, type OverrideMode, type VideoAccessBuyer } from "@/lib/video-access-buyers"

const DATE = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" })
const fmt = (iso: string | null | undefined) => {
  if (iso === null) return "Selamanya"
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? DATE.format(d) : "-"
}
const MODE_LABEL: Record<OverrideMode, string> = {
  months_from_paid: "Bulan dihitung dari tanggal bayar",
  months_from_now: "Bulan dihitung dari hari ini (perpanjang)",
  forever: "Selamanya",
}

function BuyerEditor({ buyer, programId, onSaved, onCancel }: { buyer: VideoAccessBuyer; programId: string; onSaved: (msg: string) => void; onCancel: () => void }) {
  const [mode, setMode] = React.useState<OverrideMode>("months_from_now")
  const [months, setMonths] = React.useState(buyer.durationMonths ? String(buyer.durationMonths) : "")
  const [confirming, setConfirming] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const n = mode === "forever" ? null : Number(months)
  const valid = mode === "forever" || (months.trim() !== "" && Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 120)
  const preview = valid ? previewExpiry(mode, n, buyer.paidAt, new Date()) : undefined

  const save = async () => {
    setSaving(true)
    setError(null)
    let res: Awaited<ReturnType<typeof setBuyerVideoAccess>>
    try {
      res = await setBuyerVideoAccess({ programId, grantKind: buyer.grantKind, grantId: buyer.grantId, mode, months: n })
    } catch {
      res = { success: false, error: "Gagal menyimpan. Periksa koneksi lalu muat ulang daftar sebelum mencoba lagi." }
    } finally {
      setSaving(false)
    }
    if (!res.success) { setError(res.error); setConfirming(false); return }
    onSaved(`Akses ${buyer.name || buyer.email} sekarang: ${fmt(res.expiresAt)}.`)
  }

  return (
    <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/50 p-4 space-y-3">
      <fieldset className="space-y-2" disabled={saving}>
        <legend className="text-xs font-semibold text-slate-600 mb-1">Masa akses untuk {buyer.name || buyer.email}</legend>
        {(Object.keys(MODE_LABEL) as OverrideMode[]).map(m => (
          <label key={m} className="flex items-center gap-2 text-sm text-slate-700 min-h-[32px]">
            <input type="radio" name={`mode-${buyer.grantId}`} checked={mode === m} onChange={() => { setMode(m); setConfirming(false) }} />
            {MODE_LABEL[m]}
          </label>
        ))}
        {mode !== "forever" && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            Jumlah bulan (1-120)
            <input type="number" min={1} max={120} step={1} inputMode="numeric" value={months}
              onChange={e => { setMonths(e.target.value); setConfirming(false) }}
              className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm" aria-label="Jumlah bulan" />
          </label>
        )}
      </fieldset>
      <p className="text-xs text-slate-600" aria-live="polite">
        {valid ? `Akses akan berakhir: ${preview === undefined ? "-" : fmt(preview)}` : "Isi jumlah bulan 1-120."}
      </p>
      {error && <p role="alert" className="text-xs text-red-600 flex items-center gap-1"><AlertCircle className="w-3.5 h-3.5" />{error}</p>}
      {!confirming ? (
        <div className="flex gap-2">
          <Button size="sm" disabled={!valid} onClick={() => setConfirming(true)}>Simpan</Button>
          <Button size="sm" variant="outline" onClick={onCancel}>Batal</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 border border-amber-200 p-2 text-xs text-amber-900" role="alertdialog" aria-label="Konfirmasi perubahan akses">
          <span>Ubah akses {buyer.name || buyer.email} ({buyer.packageLabel}) dari <b>{fmt(buyer.expiresAt)}</b> menjadi <b>{preview === undefined ? "-" : fmt(preview)}</b>? Perubahan berlaku segera dan dicatat.</span>
          <Button size="sm" disabled={saving} onClick={save}>{saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Ya, simpan"}</Button>
          <Button size="sm" variant="outline" disabled={saving} onClick={() => setConfirming(false)}>Kembali</Button>
        </div>
      )}
    </div>
  )
}

export function VideoAccessBuyersPanel({ programId, active }: { programId: string; active: boolean }) {
  const [buyers, setBuyers] = React.useState<VideoAccessBuyer[] | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [editing, setEditing] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState("")

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getVideoAccessBuyers(programId)
      if (res.success) setBuyers(res.buyers); else { setBuyers(null); setError(res.error) }
    } catch {
      setBuyers(null); setError("Daftar pembeli belum dapat dimuat. Coba lagi.")
    } finally {
      setLoading(false)
    }
  }, [programId])

  React.useEffect(() => { if (active) void load() }, [active, load])

  const q = query.trim().toLowerCase()
  const shown = (buyers ?? []).filter(b => !q || b.name.toLowerCase().includes(q) || b.email.toLowerCase().includes(q))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <p className="text-xs text-slate-500">Pembeli yang memiliki hak video program ini. Default per paket diatur di tab Paket Harga; di sini Admin mengubah masa akses per pembeli.</p>
        <div className="flex items-center gap-2">
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari nama / email" aria-label="Cari pembeli" className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading} aria-label="Muat ulang"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /></Button>
        </div>
      </div>
      {notice && <p role="status" className="text-sm text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" />{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-600 flex items-center gap-1"><AlertCircle className="w-4 h-4" />{error}</p>}
      {loading && !buyers && <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>}
      {buyers && shown.length === 0 && <p className="text-sm text-slate-500 py-6 text-center">Belum ada pembeli dengan hak video untuk program ini.</p>}
      {shown.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                <th className="py-2 pr-3 font-semibold">Pembeli</th><th className="py-2 pr-3 font-semibold">Paket</th><th className="py-2 pr-3 font-semibold">Dibayar / diberikan</th>
                <th className="py-2 pr-3 font-semibold">Akses sampai</th><th className="py-2 pr-3 font-semibold">Status</th><th className="py-2 font-semibold"><span className="sr-only">Ubah</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map(b => {
                const key = `${b.grantKind}:${b.grantId}`
                return (
                  <React.Fragment key={key}>
                    <tr className="border-b border-slate-50 align-top">
                      <td className="py-2 pr-3"><div className="font-medium text-slate-800">{b.name || "-"}</div><div className="text-xs text-slate-500">{b.email}</div></td>
                      <td className="py-2 pr-3 whitespace-nowrap">{b.packageLabel}{b.moduleTitle && <div className="text-xs text-slate-500">{b.moduleTitle}</div>}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{fmt(b.paidAt)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{fmt(b.expiresAt)}</td>
                      <td className="py-2 pr-3"><span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${b.status === "Aktif" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{b.status}</span></td>
                      <td className="py-2 text-right">
                        <Button size="sm" variant="outline" onClick={() => { setNotice(null); setEditing(editing === key ? null : key) }} aria-expanded={editing === key}><Edit2 className="w-3.5 h-3.5 mr-1" />Ubah</Button>
                      </td>
                    </tr>
                    {editing === key && (
                      <tr><td colSpan={6}>
                        <BuyerEditor buyer={b} programId={programId} onCancel={() => setEditing(null)}
                          onSaved={msg => { setEditing(null); setNotice(msg); void load() }} />
                      </td></tr>
                    )}
                  </React.Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
