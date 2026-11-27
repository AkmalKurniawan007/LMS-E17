"use client"

import * as React from "react"
import { AlertTriangle, CheckCircle2, Loader2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { generateQuizDraftAction } from "@/app/actions/learning-assistant-actions"
import type { LearningAssistantScope } from "@/lib/assistant/learning-assistant.server"
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  LANGUAGE_LABEL,
  MAX_GENERATED_QUESTIONS,
  MAX_SELECTED_MATERIALS,
  type DifficultyMix,
  type QuizLanguage,
} from "@/lib/assistant/learning-quiz"
import { ScopeSelect, inputClass, labelClass, selectClass, useScopeSelection } from "./ScopeSelect"

function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/** Komposisi bawaan: ±30% mudah, ±50% sedang, sisanya sulit. */
function defaultMix(count: number): DifficultyMix {
  const easy = Math.round(count * 0.3)
  const hard = Math.max(0, Math.round(count * 0.2))
  return { easy, medium: Math.max(0, count - easy - hard), hard }
}

export function QuizDraftForm({
  scope,
  onCreated,
  onGoToSources,
}: {
  scope: LearningAssistantScope
  onCreated: (draftId: string) => void
  onGoToSources: () => void
}) {
  const selection = useScopeSelection(scope)
  const [materialIds, setMaterialIds] = React.useState<string[]>([])
  const [objectives, setObjectives] = React.useState("")
  const [count, setCount] = React.useState(5)
  const [mix, setMix] = React.useState<DifficultyMix>(defaultMix(5))
  const [language, setLanguage] = React.useState<QuizLanguage>("id")
  const [title, setTitle] = React.useState("")
  const [passingGrade, setPassingGrade] = React.useState(70)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [pending, startTransition] = React.useTransition()
  // Kunci tetap selama satu pengiriman (klik ganda → run yang sama); diganti setelah ada hasil.
  const keyRef = React.useRef<string>("")

  const materials = selection.session?.materials ?? []
  const mixTotal = mix.easy + mix.medium + mix.hard
  const notIndexed = materials.filter(m => materialIds.includes(m.id) && m.indexedChunks === 0)

  const chooseSession = (id: string) => {
    selection.setSessionId(id)
    setMaterialIds([])
  }

  const toggleMaterial = (id: string) => {
    setMaterialIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : prev.length >= MAX_SELECTED_MATERIALS ? prev : [...prev, id],
    )
  }

  const changeCount = (value: number) => {
    const n = Math.min(MAX_GENERATED_QUESTIONS, Math.max(1, Math.floor(value || 1)))
    setCount(n)
    setMix(defaultMix(n))
  }

  const canSubmit =
    !pending
    && scope.aiConfigured
    && Boolean(selection.sessionId)
    && materialIds.length > 0
    && notIndexed.length === 0
    && objectives.trim().length >= 10
    && mixTotal === count

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    setError(null)
    setNotice(null)
    if (!keyRef.current) keyRef.current = newKey()
    const idempotencyKey = keyRef.current
    startTransition(async () => {
      const r = await generateQuizDraftAction({
        idempotencyKey,
        sessionId: selection.sessionId,
        materialIds,
        objectives,
        questionCount: count,
        language,
        difficulty: mix,
        title: title.trim() || undefined,
        passingGrade,
      })
      keyRef.current = ""
      if (!r.ok) {
        setError(r.error)
        return
      }
      if (r.data.status === "processing" || !r.data.draftId) {
        setNotice("Permintaan yang sama masih diproses. Buka tab Tinjau Draf sebentar lagi.")
        return
      }
      setNotice(
        r.data.difficultyMismatch
          ? "Draf dibuat, tetapi komposisi kesulitan dari model tidak persis sama dengan permintaan. Periksa saat meninjau."
          : "Draf kuis dibuat dan menunggu tinjauan.",
      )
      onCreated(r.data.draftId)
    })
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <ScopeSelect scope={scope} selection={{ ...selection, setSessionId: chooseSession }} disabled={pending} />

      <fieldset disabled={pending}>
        <legend className={labelClass}>Materi sumber (maks. {MAX_SELECTED_MATERIALS})</legend>
        {!selection.session ? (
          <p className="text-sm text-slate-500">Pilih sesi untuk melihat materinya.</p>
        ) : materials.length === 0 ? (
          <p className="text-sm text-slate-500">Sesi ini belum punya materi.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {materials.map(m => {
              const checked = materialIds.includes(m.id)
              const indexed = m.indexedChunks > 0
              return (
                <li key={m.id}>
                  <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${checked ? "border-e17-navy bg-slate-50" : "border-slate-200"}`}>
                    <input type="checkbox" className="mt-1" checked={checked} onChange={() => toggleMaterial(m.id)} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-slate-800">{m.title}</span>
                      <span className={`text-xs ${indexed ? "text-emerald-700" : "text-amber-700"}`}>
                        {indexed
                          ? `Terindeks · revisi ${m.revision} · ${m.indexedChunks} cuplikan`
                          : m.indexedRevision
                            ? `Indeks usang (revisi ${m.indexedRevision}, materi kini revisi ${m.revision})`
                            : "Belum diindeks"}
                      </span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
        {notIndexed.length > 0 && (
          <p className="mt-2 flex items-center gap-2 text-xs text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5" /> Materi terpilih belum diindeks untuk revisi terkini.
            <button type="button" onClick={onGoToSources} className="font-semibold underline">Indeks di tab Sumber</button>
          </p>
        )}
      </fieldset>

      <div>
        <label className={labelClass} htmlFor="quiz-objectives">Tujuan pembelajaran</label>
        <textarea
          id="quiz-objectives"
          className={`${inputClass} min-h-24`}
          value={objectives}
          maxLength={1500}
          disabled={pending}
          onChange={e => setObjectives(e.target.value)}
          placeholder="Contoh: Siswa mampu menjelaskan perbedaan HTTP GET dan POST serta memilih metode yang tepat."
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <label className={labelClass} htmlFor="quiz-count">Jumlah soal</label>
          <input id="quiz-count" type="number" min={1} max={MAX_GENERATED_QUESTIONS} className={inputClass} value={count} disabled={pending} onChange={e => changeCount(Number(e.target.value))} />
        </div>
        <div>
          <label className={labelClass} htmlFor="quiz-language">Bahasa</label>
          <select id="quiz-language" className={selectClass} value={language} disabled={pending} onChange={e => setLanguage(e.target.value === "en" ? "en" : "id")}>
            {(Object.keys(LANGUAGE_LABEL) as QuizLanguage[]).map(l => <option key={l} value={l}>{LANGUAGE_LABEL[l]}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="quiz-pass">Nilai lulus</label>
          <input id="quiz-pass" type="number" min={0} max={100} className={inputClass} value={passingGrade} disabled={pending} onChange={e => setPassingGrade(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
        </div>
        <div>
          <label className={labelClass} htmlFor="quiz-title">Judul (opsional)</label>
          <input id="quiz-title" className={inputClass} value={title} maxLength={200} disabled={pending} onChange={e => setTitle(e.target.value)} />
        </div>
      </div>

      <fieldset disabled={pending}>
        <legend className={labelClass}>Komposisi kesulitan (total harus {count})</legend>
        <div className="grid grid-cols-3 gap-3">
          {DIFFICULTIES.map(d => (
            <label key={d} className="text-sm text-slate-700">
              <span className="mb-1 block text-xs text-slate-500">{DIFFICULTY_LABEL[d]}</span>
              <input
                type="number"
                min={0}
                max={count}
                className={inputClass}
                value={mix[d]}
                onChange={e => setMix(prev => ({ ...prev, [d]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))}
              />
            </label>
          ))}
        </div>
        {mixTotal !== count && <p className="mt-1 text-xs text-red-600">Total komposisi {mixTotal}, harus {count}.</p>}
      </fieldset>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</div>}
      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">Hasil disimpan sebagai draf privat revisi 1. Siswa tidak melihatnya sampai diterbitkan.</p>
        <Button type="submit" variant="orange" disabled={!canSubmit}>
          {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
          {pending ? "Menyusun soal…" : "Buat draf kuis"}
        </Button>
      </div>
    </form>
  )
}
