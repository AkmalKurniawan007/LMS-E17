"use client"

import * as React from "react"
import { AlertTriangle, BookOpen, Loader2, Quote, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { askGuideAction } from "@/app/actions/learning-assistant-actions"
import type { GuideAnswer, LearningAssistantScope } from "@/lib/assistant/learning-assistant.server"
import { ScopeSelect, inputClass, labelClass, useScopeSelection } from "./ScopeSelect"

/** Pisahkan jawaban menjadi teks + penanda sitasi [S#] yang bisa diklik. */
function AnswerText({ text, onCite }: { text: string; onCite: (label: string) => void }) {
  const parts = text.split(/(\[\s*S\s*\d{1,3}\s*\])/gi)
  return (
    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
      {parts.map((part, i) => {
        const m = /^\[\s*S\s*(\d{1,3})\s*\]$/i.exec(part)
        if (!m) return <React.Fragment key={i}>{part}</React.Fragment>
        const label = `S${Number(m[1])}`
        return (
          <button
            key={i}
            type="button"
            onClick={() => onCite(label)}
            className="mx-0.5 rounded bg-amber-100 px-1 text-xs font-bold text-amber-800 hover:bg-amber-200"
          >
            {label}
          </button>
        )
      })}
    </p>
  )
}

export function GuideQaPanel({ scope }: { scope: LearningAssistantScope }) {
  const selection = useScopeSelection(scope)
  const [question, setQuestion] = React.useState("")
  const [result, setResult] = React.useState<GuideAnswer | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [highlight, setHighlight] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()

  const ask = (e: React.FormEvent) => {
    e.preventDefault()
    if (pending) return
    setError(null)
    setHighlight(null)
    startTransition(async () => {
      const r = await askGuideAction({
        question,
        batchId: selection.batchId || null,
        sessionId: selection.sessionId || null,
      })
      if (r.ok) setResult(r.data)
      else {
        setResult(null)
        setError(r.error)
      }
    })
  }

  const cite = (label: string) => {
    setHighlight(label)
    document.getElementById(`citation-${label}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <div className="space-y-4">
        <form onSubmit={ask} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <ScopeSelect
            scope={scope}
            selection={selection}
            batchLabel="Batch (opsional)"
            sessionLabel="Sesi (opsional)"
            optional
            disabled={pending}
          />
          <p className="text-xs text-slate-500">
            Tanpa batch, asisten hanya memakai dokumen panduan yang sudah ditinjau. Pilih batch atau sesi untuk ikut memakai
            materi yang sudah diindeks.
          </p>
          <div>
            <label className={labelClass} htmlFor="guide-question">Pertanyaan</label>
            <textarea
              id="guide-question"
              className={`${inputClass} min-h-28`}
              value={question}
              maxLength={1000}
              disabled={pending}
              onChange={e => setQuestion(e.target.value)}
              placeholder="Contoh: Bagaimana prosedur penilaian tugas harian yang terlambat?"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-400">{question.trim().length}/1000</span>
            <Button type="submit" disabled={pending || question.trim().length < 3 || !scope.aiConfigured}>
              {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Tanyakan
            </Button>
          </div>
        </form>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">{error}</div>
        )}

        {result?.status === "abstained" && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5" role="status">
            <div className="flex items-center gap-2 font-semibold text-amber-800">
              <AlertTriangle className="h-4 w-4" /> Asisten tidak menjawab
            </div>
            <p className="mt-2 text-sm text-amber-800">{result.reason}</p>
            <p className="mt-2 text-xs text-amber-700">
              Asisten hanya menjawab bila ada bukti dari sumber berizin, agar tidak mengarang. Coba ubah pertanyaan, pilih
              batch/sesi lain, atau minta admin mengindeks panduan terkait.
            </p>
          </div>
        )}

        {result?.status === "answered" && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="mb-2 text-sm font-bold text-e17-dark">Jawaban</h3>
            <AnswerText text={result.answer} onCite={cite} />
            <p className="mt-3 text-[11px] text-slate-400">
              Model {result.modelVersion} · {result.consideredSources} sumber dipertimbangkan · {result.retrievalVersion}
            </p>
          </div>
        )}
      </div>

      <aside className="rounded-2xl border border-slate-200 bg-slate-50 p-5" aria-label="Sumber dan sitasi">
        <div className="mb-3 flex items-center gap-2 text-sm font-bold text-e17-dark">
          <BookOpen className="h-4 w-4" /> Sumber &amp; sitasi
        </div>
        {result?.status !== "answered" ? (
          <p className="text-sm text-slate-500">Sitasi akan tampil di sini setelah asisten menjawab.</p>
        ) : (
          <ol className="space-y-3">
            {result.citations.map(c => (
              <li
                key={c.label}
                id={`citation-${c.label}`}
                className={`rounded-xl border bg-white p-4 transition ${highlight === c.label ? "border-amber-400 ring-2 ring-amber-200" : "border-slate-200"}`}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800">{c.label}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                    {c.sourceKind === "guide" ? "Panduan" : "Materi"}
                  </span>
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-800">{c.title}</p>
                <p className="text-xs text-slate-500">Versi {c.version} · {c.locator}</p>
                <blockquote className="mt-2 flex gap-2 border-l-2 border-slate-200 pl-3 text-xs leading-relaxed text-slate-600">
                  <Quote className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                  <span className="whitespace-pre-wrap">{c.snippet}</span>
                </blockquote>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  )
}
