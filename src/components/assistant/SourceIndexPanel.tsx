"use client"

import * as React from "react"
import { CheckCircle2, Database, FileText, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  indexGuideDocumentAction,
  indexMaterialTextAction,
  listGuideDocumentsAction,
  markGuideReviewedAction,
} from "@/app/actions/learning-assistant-actions"
import type { GuideDocumentSummary, LearningAssistantScope } from "@/lib/assistant/learning-assistant.server"
import { ScopeSelect, inputClass, labelClass, selectClass, useScopeSelection } from "./ScopeSelect"

const MAX_TEXT = 200_000

type Msg = { kind: "ok" | "error"; text: string } | null

function Message({ msg }: { msg: Msg }) {
  if (!msg) return null
  return (
    <div
      role={msg.kind === "error" ? "alert" : "status"}
      className={cn("rounded-xl border p-3 text-sm", msg.kind === "error" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-800")}
    >
      {msg.text}
    </div>
  )
}

function MaterialIndexForm({ scope, onIndexed }: { scope: LearningAssistantScope; onIndexed: () => Promise<void> }) {
  const selection = useScopeSelection(scope)
  const [materialId, setMaterialId] = React.useState("")
  const [text, setText] = React.useState("")
  const [msg, setMsg] = React.useState<Msg>(null)
  const [pending, startTransition] = React.useTransition()
  const materials = selection.session?.materials ?? []
  const material = materials.find(m => m.id === materialId)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!materialId || !text.trim() || pending) return
    setMsg(null)
    startTransition(async () => {
      const r = await indexMaterialTextAction({ materialId, text })
      if (!r.ok) {
        setMsg({ kind: "error", text: r.error })
        return
      }
      setMsg({
        kind: "ok",
        text: `Terindeks: ${r.data.chunkCount} cuplikan untuk revisi ${r.data.revision}${r.data.embeddingModel ? ` (embedding ${r.data.embeddingModel})` : " (tanpa embedding, pencarian leksikal saja)"}.`,
      })
      setText("")
      await onIndexed()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-bold text-e17-dark">
        <Database className="h-4 w-4" /> Indeks teks materi sesi
      </div>
      <p className="text-xs text-slate-500">
        Tempel teks materi yang sudah dikurasi (misalnya isi slide atau modul). Cuplikan terikat pada revisi materi saat ini; bila
        materi diubah, indeks lama otomatis tidak dipakai sampai diindeks ulang.
      </p>
      <ScopeSelect
        scope={scope}
        selection={{ ...selection, setSessionId: id => { selection.setSessionId(id); setMaterialId("") } }}
        disabled={pending}
      />
      <div>
        <label className={labelClass} htmlFor="index-material">Materi</label>
        <select id="index-material" className={selectClass} value={materialId} disabled={pending || !selection.session} onChange={e => setMaterialId(e.target.value)}>
          <option value="">Pilih materi</option>
          {materials.map(m => (
            <option key={m.id} value={m.id}>
              {m.title} — {m.indexedChunks > 0 ? `terindeks (${m.indexedChunks})` : "belum diindeks"}
            </option>
          ))}
        </select>
        {material && (
          <p className="mt-1 text-xs text-slate-500">
            Revisi materi {material.revision}
            {material.indexedRevision !== null && material.indexedRevision !== material.revision && ` · indeks terakhir untuk revisi ${material.indexedRevision}`}
          </p>
        )}
      </div>
      <div>
        <label className={labelClass} htmlFor="index-text">Teks materi</label>
        <textarea
          id="index-text"
          className={`${inputClass} min-h-48 font-mono text-xs`}
          value={text}
          maxLength={MAX_TEXT}
          disabled={pending}
          onChange={e => setText(e.target.value)}
          placeholder={"# Judul bagian\nIsi materi…\n\nGunakan judul Markdown (#) agar locator sitasi lebih jelas."}
        />
        <p className="mt-1 text-right text-[11px] text-slate-400">{text.length.toLocaleString("id-ID")}/{MAX_TEXT.toLocaleString("id-ID")}</p>
      </div>
      <Message msg={msg} />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || !materialId || !text.trim()}>
          {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Indeks materi
        </Button>
      </div>
    </form>
  )
}

const GUIDE_STATUS: Record<GuideDocumentSummary["reviewStatus"], { label: string; cls: string }> = {
  draft: { label: "Draf", cls: "bg-amber-100 text-amber-800" },
  reviewed: { label: "Ditinjau", cls: "bg-emerald-100 text-emerald-800" },
  retired: { label: "Pensiun", cls: "bg-slate-200 text-slate-600" },
}

function GuideManager({ initialGuides }: { initialGuides: GuideDocumentSummary[] }) {
  const [guides, setGuides] = React.useState(initialGuides)
  const [form, setForm] = React.useState({ logicalKey: "", version: "1.0", title: "", text: "", allowMentor: true })
  const [msg, setMsg] = React.useState<Msg>(null)
  const [pending, startTransition] = React.useTransition()

  const reload = async () => {
    const r = await listGuideDocumentsAction()
    if (r.ok) setGuides(r.data)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (pending) return
    setMsg(null)
    startTransition(async () => {
      const r = await indexGuideDocumentAction(form)
      if (!r.ok) {
        setMsg({ kind: "error", text: r.error })
        return
      }
      setMsg({ kind: "ok", text: `Panduan tersimpan sebagai draf (${r.data.chunkCount} cuplikan). Tandai "Ditinjau" agar dapat dipakai asisten.` })
      setForm(f => ({ ...f, text: "" }))
      await reload()
    })
  }

  const markReviewed = (documentId: string) => {
    setMsg(null)
    startTransition(async () => {
      const r = await markGuideReviewedAction(documentId)
      setMsg(r.ok ? { kind: "ok", text: "Panduan ditandai ditinjau dan kini dapat diambil asisten." } : { kind: "error", text: r.error })
      await reload()
    })
  }

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2 text-sm font-bold text-e17-dark">
        <FileText className="h-4 w-4" /> Dokumen panduan (admin)
      </div>
      {guides.length === 0 ? (
        <p className="text-sm text-slate-500">Belum ada dokumen panduan.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {guides.map(g => (
            <li key={g.documentId} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800">{g.title}</p>
                <p className="text-xs text-slate-500">
                  {g.logicalKey} · versi {g.version} · {g.chunkCount} cuplikan · {g.permissions.includes("mentor:learning") ? "admin + mentor" : "admin saja"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", GUIDE_STATUS[g.reviewStatus].cls)}>{GUIDE_STATUS[g.reviewStatus].label}</span>
                {g.reviewStatus === "draft" && (
                  <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => markReviewed(g.documentId)}>
                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Tandai ditinjau
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="space-y-3 border-t border-slate-100 pt-4">
        <p className="text-xs text-slate-500">
          Tambah versi panduan baru dari teks terkurasi. Versi yang sudah ditinjau tidak dapat ditimpa; buat versi baru.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className={labelClass} htmlFor="guide-key">Kunci</label>
            <input id="guide-key" className={inputClass} value={form.logicalKey} disabled={pending} placeholder="panduan-mentor" onChange={e => setForm({ ...form, logicalKey: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} htmlFor="guide-version">Versi</label>
            <input id="guide-version" className={inputClass} value={form.version} disabled={pending} onChange={e => setForm({ ...form, version: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} htmlFor="guide-title">Judul</label>
            <input id="guide-title" className={inputClass} value={form.title} maxLength={200} disabled={pending} onChange={e => setForm({ ...form, title: e.target.value })} />
          </div>
        </div>
        <textarea
          aria-label="Teks panduan"
          className={`${inputClass} min-h-40 font-mono text-xs`}
          value={form.text}
          maxLength={MAX_TEXT}
          disabled={pending}
          onChange={e => setForm({ ...form, text: e.target.value })}
          placeholder={"# Bagian\nIsi panduan… Pisahkan halaman dengan karakter form feed bila ada."}
        />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={form.allowMentor} disabled={pending} onChange={e => setForm({ ...form, allowMentor: e.target.checked })} />
          Mentor boleh memakai panduan ini di Asisten Pembelajaran
        </label>
        <Message msg={msg} />
        <div className="flex justify-end">
          <Button type="submit" disabled={pending || !form.logicalKey.trim() || !form.title.trim() || !form.text.trim()}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Simpan panduan (draf)
          </Button>
        </div>
      </form>
    </div>
  )
}

export function SourceIndexPanel({
  scope,
  initialGuides,
  onIndexed,
}: {
  scope: LearningAssistantScope
  initialGuides: GuideDocumentSummary[] | null
  onIndexed: () => Promise<void>
}) {
  return (
    <div className={cn("grid gap-6", scope.role === "admin" && initialGuides && "xl:grid-cols-2")}>
      <MaterialIndexForm scope={scope} onIndexed={onIndexed} />
      {scope.role === "admin" && initialGuides && <GuideManager initialGuides={initialGuides} />}
    </div>
  )
}
