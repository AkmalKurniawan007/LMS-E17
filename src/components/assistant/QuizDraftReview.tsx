"use client"

import * as React from "react"
import { CheckCircle2, Loader2, Pencil, Quote, RefreshCw, Save, Send, Trash2, X, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  getQuizDraftAction,
  listQuizDraftsAction,
  publishQuizDraftAction,
  reviewQuizDraftAction,
  updateQuizDraftAction,
} from "@/app/actions/learning-assistant-actions"
import type { DraftSource, QuizDraftDetail, QuizDraftSummary } from "@/lib/assistant/learning-assistant.server"
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  DRAFT_STATUS_LABEL,
  MAX_SOURCES_PER_QUESTION,
  validateQuizDraftPayload,
  type DraftStatus,
  type OptionId,
  type QuizDraftQuestion,
} from "@/lib/assistant/learning-quiz"
import { inputClass, labelClass, selectClass } from "./ScopeSelect"

const STATUS_STYLE: Record<DraftStatus, string> = {
  needs_review: "bg-amber-100 text-amber-800",
  approved: "bg-sky-100 text-sky-800",
  rejected: "bg-red-100 text-red-700",
  published: "bg-emerald-100 text-emerald-800",
}

function StatusBadge({ status }: { status: DraftStatus }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", STATUS_STYLE[status])}>
      {DRAFT_STATUS_LABEL[status]}
    </span>
  )
}

function formatTime(iso: string) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
}

function SourceSnippet({ source, index }: { source: DraftSource | undefined; index: number }) {
  if (!source) return <li className="text-xs text-red-600">Sumber #{index + 1} tidak ditemukan.</li>
  return (
    <li className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-xs font-semibold text-slate-700">
        {source.title} <span className="font-normal text-slate-500">· revisi {source.version} · {source.locator}</span>
      </p>
      <blockquote className="mt-1 flex gap-2 text-xs leading-relaxed text-slate-600">
        <Quote className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
        <span className="whitespace-pre-wrap">{source.snippet}</span>
      </blockquote>
    </li>
  )
}

function QuestionView({ q, n, sources }: { q: QuizDraftQuestion; n: number; sources: Map<string, DraftSource> }) {
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-e17-dark">Soal {n}</p>
        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{DIFFICULTY_LABEL[q.difficulty]}</span>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{q.question_text}</p>
      <ul className="mt-3 space-y-1.5">
        {q.options.map(o => {
          const key = o.id === q.correct_answer
          return (
            <li key={o.id} className={cn("flex gap-2 rounded-lg border px-3 py-2 text-sm", key ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-slate-200 text-slate-700")}>
              <span className="font-bold">{o.id}.</span>
              <span className="flex-1">{o.text}</span>
              {key && <span className="text-[11px] font-bold uppercase text-emerald-700">Kunci</span>}
            </li>
          )
        })}
      </ul>
      <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
        <span className="font-semibold">Pembahasan: </span>
        <span className="whitespace-pre-wrap">{q.explanation}</span>
      </div>
      <div className="mt-3">
        <p className={labelClass}>Sumber pendukung</p>
        <ul className="space-y-2">
          {q.source_ids.map((sid, i) => <SourceSnippet key={sid} source={sources.get(sid)} index={i} />)}
        </ul>
      </div>
    </li>
  )
}

type EditorState = { title: string; passing_grade: number; questions: QuizDraftQuestion[] }

function QuestionEditor({
  q,
  n,
  sources,
  onChange,
  onRemove,
  canRemove,
}: {
  q: QuizDraftQuestion
  n: number
  sources: DraftSource[]
  onChange: (q: QuizDraftQuestion) => void
  onRemove: () => void
  canRemove: boolean
}) {
  const toggleSource = (sid: string) => {
    const has = q.source_ids.includes(sid)
    if (!has && q.source_ids.length >= MAX_SOURCES_PER_QUESTION) return
    onChange({ ...q, source_ids: has ? q.source_ids.filter(s => s !== sid) : [...q.source_ids, sid] })
  }
  return (
    <li className="space-y-3 rounded-xl border border-slate-300 bg-white p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-e17-dark">Soal {n}</p>
        <Button type="button" variant="ghost" size="sm" onClick={onRemove} disabled={!canRemove}>
          <Trash2 className="mr-1 h-3.5 w-3.5" /> Hapus soal
        </Button>
      </div>
      <textarea
        aria-label={`Teks soal ${n}`}
        className={`${inputClass} min-h-20`}
        value={q.question_text}
        maxLength={2000}
        onChange={e => onChange({ ...q, question_text: e.target.value })}
      />
      <div className="space-y-2">
        {q.options.map((o, k) => (
          <div key={o.id} className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-sm font-bold text-slate-700">
              <input
                type="radio"
                name={`key-${n}`}
                checked={q.correct_answer === o.id}
                onChange={() => onChange({ ...q, correct_answer: o.id as OptionId })}
                aria-label={`Jadikan ${o.id} kunci soal ${n}`}
              />
              {o.id}.
            </label>
            <input
              aria-label={`Opsi ${o.id} soal ${n}`}
              className={inputClass}
              value={o.text}
              maxLength={500}
              onChange={e => {
                const options = q.options.map((x, i) => (i === k ? { ...x, text: e.target.value } : x))
                onChange({ ...q, options })
              }}
            />
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
        <textarea
          aria-label={`Pembahasan soal ${n}`}
          className={`${inputClass} min-h-16`}
          value={q.explanation}
          maxLength={2000}
          onChange={e => onChange({ ...q, explanation: e.target.value })}
        />
        <select
          aria-label={`Kesulitan soal ${n}`}
          className={selectClass}
          value={q.difficulty}
          onChange={e => onChange({ ...q, difficulty: e.target.value as QuizDraftQuestion["difficulty"] })}
        >
          {DIFFICULTIES.map(d => <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>)}
        </select>
      </div>
      <fieldset>
        <legend className={labelClass}>Sumber pendukung (1–{MAX_SOURCES_PER_QUESTION}, dari snapshot run ini)</legend>
        <ul className="max-h-48 space-y-1 overflow-y-auto">
          {sources.map(s => (
            <li key={s.sourceId}>
              <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-700">
                <input type="checkbox" className="mt-0.5" checked={q.source_ids.includes(s.sourceId)} onChange={() => toggleSource(s.sourceId)} />
                <span><span className="font-semibold">{s.title}</span> · {s.locator} — {s.snippet.slice(0, 120)}{s.snippet.length > 120 ? "…" : ""}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    </li>
  )
}

export function QuizDraftReview({
  initialDrafts,
  selectedDraftId,
  onSelect,
}: {
  initialDrafts: QuizDraftSummary[] | null
  selectedDraftId: string | null
  onSelect: (draftId: string) => void
}) {
  const [drafts, setDrafts] = React.useState<QuizDraftSummary[]>(initialDrafts ?? [])
  const [statusFilter, setStatusFilter] = React.useState<string>("")
  const [detail, setDetail] = React.useState<QuizDraftDetail | null>(null)
  const [editor, setEditor] = React.useState<EditorState | null>(null)
  const [note, setNote] = React.useState("")
  const [message, setMessage] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const [loadingList, startList] = React.useTransition()
  const [loadingDetail, startDetail] = React.useTransition()
  const [busy, startBusy] = React.useTransition()

  const loadList = React.useCallback((status: string) => {
    startList(async () => {
      const r = await listQuizDraftsAction({ status: status || null })
      if (r.ok) setDrafts(r.data)
      else setMessage({ kind: "error", text: r.error })
    })
  }, [])

  const loadDetail = React.useCallback((draftId: string) => {
    startDetail(async () => {
      const r = await getQuizDraftAction(draftId)
      if (r.ok) {
        setDetail(r.data)
        setEditor(null)
      } else {
        setDetail(null)
        setMessage({ kind: "error", text: r.error })
      }
    })
  }, [])

  React.useEffect(() => {
    if (initialDrafts === null) loadList("")
  }, [initialDrafts, loadList])

  React.useEffect(() => {
    if (selectedDraftId) loadDetail(selectedDraftId)
  }, [selectedDraftId, loadDetail])

  const sourceMap = React.useMemo(() => new Map((detail?.sources ?? []).map(s => [s.sourceId, s])), [detail])
  const editorProblem = editor
    ? validateQuizDraftPayload({ ...editor }, new Set(detail?.sources.map(s => s.sourceId)))
    : null

  const afterMutation = (text: string) => {
    setMessage({ kind: "ok", text })
    if (detail) loadDetail(detail.draftId)
    loadList(statusFilter)
  }

  const run = (fn: () => Promise<{ ok: true; text: string } | { ok: false; error: string; code?: string }>) => {
    setMessage(null)
    startBusy(async () => {
      const r = await fn()
      if (r.ok) afterMutation(r.text)
      else {
        setMessage({ kind: "error", text: r.error })
        if (r.code === "conflict" && detail) loadDetail(detail.draftId)
      }
    })
  }

  const startEdit = () => {
    if (!detail) return
    const p = detail.payload
    setEditor({ title: p.title, passing_grade: p.passing_grade ?? 70, questions: structuredClone(p.questions) })
  }

  const saveEdit = () => {
    if (!detail || !editor || editorProblem) return
    const rev = detail.revision
    run(async () => {
      const r = await updateQuizDraftAction({ draftId: detail.draftId, expectedRevision: rev, edited: editor })
      return r.ok
        ? { ok: true, text: r.data.revision === rev ? "Tidak ada perubahan isi." : `Tersimpan sebagai revisi ${r.data.revision}. Persetujuan direset; tinjau ulang.` }
        : r
    })
  }

  const review = (decision: "approve" | "reject") => {
    if (!detail) return
    const rev = detail.revision
    run(async () => {
      const r = await reviewQuizDraftAction({ draftId: detail.draftId, expectedRevision: rev, decision, note: note.trim() || undefined })
      if (r.ok) setNote("")
      return r.ok ? { ok: true, text: decision === "approve" ? `Revisi ${rev} disetujui.` : `Revisi ${rev} ditolak.` } : r
    })
  }

  const publish = () => {
    if (!detail) return
    const rev = detail.revision
    run(async () => {
      const r = await publishQuizDraftAction({ draftId: detail.draftId, expectedRevision: rev })
      return r.ok
        ? { ok: true, text: r.data.alreadyPublished ? "Draf ini sudah terbit sebelumnya (kuis yang sama)." : `Revisi ${rev} terbit sebagai kuis di sesi LMS.` }
        : r
    })
  }

  const status = detail?.status
  const approvedCurrent = status === "approved" && detail?.approvedRevision === detail?.revision
  const disabled = busy || loadingDetail

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="space-y-3">
        <div className="flex items-center gap-2">
          <select
            aria-label="Saring status draf"
            className={selectClass}
            value={statusFilter}
            onChange={e => {
              setStatusFilter(e.target.value)
              loadList(e.target.value)
            }}
          >
            <option value="">Semua status</option>
            {(Object.keys(DRAFT_STATUS_LABEL) as DraftStatus[]).map(s => <option key={s} value={s}>{DRAFT_STATUS_LABEL[s]}</option>)}
          </select>
          <Button type="button" variant="outline" size="icon" aria-label="Muat ulang daftar draf" onClick={() => loadList(statusFilter)}>
            <RefreshCw className={cn("h-4 w-4", loadingList && "animate-spin")} />
          </Button>
        </div>
        {drafts.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
            {loadingList ? "Memuat…" : "Belum ada draf kuis."}
          </p>
        ) : (
          <ul className="space-y-2">
            {drafts.map(d => (
              <li key={d.draftId}>
                <button
                  type="button"
                  onClick={() => onSelect(d.draftId)}
                  className={cn(
                    "w-full rounded-xl border bg-white p-3 text-left transition hover:bg-slate-50",
                    d.draftId === selectedDraftId ? "border-e17-navy ring-1 ring-e17-navy" : "border-slate-200",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge status={d.status} />
                    <span className="text-[11px] font-semibold text-slate-500">Revisi {d.revision}</span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-sm font-semibold text-slate-800">{d.title}</p>
                  <p className="text-xs text-slate-500">{d.batchName} · {d.sessionTitle} · {d.questionCount} soal</p>
                  <p className="text-[11px] text-slate-400">{formatTime(d.updatedAt)}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="min-w-0 space-y-4">
        {message && (
          <div
            role={message.kind === "error" ? "alert" : "status"}
            className={cn("rounded-xl border p-3 text-sm", message.kind === "error" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-800")}
          >
            {message.text}
          </div>
        )}

        {!detail ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            {loadingDetail ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : "Pilih draf di daftar untuk meninjau."}
          </div>
        ) : (
          <>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={detail.status} />
                    <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">Revisi {detail.revision}</span>
                    {detail.approvedRevision !== null && (
                      <span className="text-[11px] font-semibold text-sky-700">Disetujui: revisi {detail.approvedRevision}</span>
                    )}
                  </div>
                  <h2 className="mt-2 text-lg font-bold text-e17-dark">{detail.payload.title}</h2>
                  <p className="text-xs text-slate-500">
                    {detail.batchName} · {detail.sessionTitle} · {detail.payload.questions.length} soal · nilai lulus {detail.payload.passing_grade ?? 70}
                  </p>
                  <p className="text-[11px] text-slate-400">Model {detail.modelVersion} · prompt {detail.promptVersion}</p>
                </div>
              </div>
              {detail.payload.objectives && (
                <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><span className="font-semibold">Tujuan: </span>{detail.payload.objectives}</p>
              )}

              {status !== "published" && !editor && (
                <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                  <input
                    aria-label="Catatan tinjauan (opsional)"
                    className={inputClass}
                    placeholder="Catatan tinjauan (opsional, tercatat di log audit)"
                    maxLength={500}
                    value={note}
                    disabled={disabled}
                    onChange={e => setNote(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={startEdit} disabled={disabled}>
                      <Pencil className="mr-2 h-4 w-4" /> Sunting
                    </Button>
                    <Button type="button" variant="outline" onClick={() => review("reject")} disabled={disabled || status === "rejected"}>
                      <XCircle className="mr-2 h-4 w-4" /> Tolak
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => review("approve")} disabled={disabled || approvedCurrent}>
                      <CheckCircle2 className="mr-2 h-4 w-4" /> Setujui Revisi {detail.revision}
                    </Button>
                    <Button type="button" variant="orange" onClick={publish} disabled={disabled || !approvedCurrent}>
                      {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Terbitkan ke LMS
                    </Button>
                  </div>
                  {!approvedCurrent && (
                    <p className="text-xs text-slate-500">Terbitkan aktif setelah revisi {detail.revision} disetujui. Setiap suntingan mereset persetujuan.</p>
                  )}
                </div>
              )}
              {status === "published" && (
                <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
                  Revisi {detail.revision} sudah terbit ke LMS. Draf terbit bersifat final dan tidak dapat disunting.
                </p>
              )}
            </div>

            {editor ? (
              <div className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/40 p-5">
                <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
                  <div>
                    <label className={labelClass} htmlFor="edit-title">Judul kuis</label>
                    <input id="edit-title" className={inputClass} value={editor.title} maxLength={200} onChange={e => setEditor({ ...editor, title: e.target.value })} />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="edit-pass">Nilai lulus</label>
                    <input
                      id="edit-pass"
                      type="number"
                      min={0}
                      max={100}
                      className={inputClass}
                      value={editor.passing_grade}
                      onChange={e => setEditor({ ...editor, passing_grade: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })}
                    />
                  </div>
                </div>
                <ol className="space-y-3">
                  {editor.questions.map((q, i) => (
                    <QuestionEditor
                      key={i}
                      q={q}
                      n={i + 1}
                      sources={detail.sources}
                      canRemove={editor.questions.length > 1}
                      onRemove={() => setEditor({ ...editor, questions: editor.questions.filter((_, j) => j !== i) })}
                      onChange={nq => setEditor({ ...editor, questions: editor.questions.map((x, j) => (j === i ? nq : x)) })}
                    />
                  ))}
                </ol>
                {editorProblem && <p className="text-sm text-red-600" role="alert">{editorProblem}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={saveEdit} disabled={busy || Boolean(editorProblem)}>
                    {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Simpan sebagai revisi {detail.revision + 1}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setEditor(null)} disabled={busy}>
                    <X className="mr-2 h-4 w-4" /> Batal
                  </Button>
                </div>
              </div>
            ) : (
              <ol className="space-y-3">
                {detail.payload.questions.map((q, i) => (
                  <QuestionView key={i} q={q} n={i + 1} sources={sourceMap} />
                ))}
              </ol>
            )}
          </>
        )}
      </section>
    </div>
  )
}
