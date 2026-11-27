"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangle, ArrowLeft, Bot, ClipboardCheck, Database, FileQuestion, MessageSquareText } from "lucide-react"
import { cn } from "@/lib/utils"
import { getLearningScopeAction } from "@/app/actions/learning-assistant-actions"
import type {
  GuideDocumentSummary,
  LearningAssistantScope,
  QuizDraftSummary,
} from "@/lib/assistant/learning-assistant.server"
import { GuideQaPanel } from "./GuideQaPanel"
import { QuizDraftForm } from "./QuizDraftForm"
import { QuizDraftReview } from "./QuizDraftReview"
import { SourceIndexPanel } from "./SourceIndexPanel"

type Tab = "guide" | "generate" | "review" | "sources"

const TABS: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "guide", label: "Tanya Panduan", icon: MessageSquareText },
  { id: "generate", label: "Buat Draf Kuis", icon: FileQuestion },
  { id: "review", label: "Tinjau Draf", icon: ClipboardCheck },
  { id: "sources", label: "Sumber", icon: Database },
]

export function LearningAssistantWorkspace({
  initialScope,
  initialDrafts,
  initialGuides,
  basePath,
}: {
  initialScope: LearningAssistantScope
  initialDrafts: QuizDraftSummary[]
  initialGuides: GuideDocumentSummary[] | null
  basePath: string
}) {
  const [tab, setTab] = React.useState<Tab>("guide")
  const [scope, setScope] = React.useState(initialScope)
  const [selectedDraftId, setSelectedDraftId] = React.useState<string | null>(initialDrafts[0]?.draftId ?? null)
  const [draftsVersion, setDraftsVersion] = React.useState(0)

  const refreshScope = React.useCallback(async () => {
    const r = await getLearningScopeAction()
    if (r.ok) setScope(r.data)
  }, [])

  const openDraft = React.useCallback((draftId: string) => {
    setSelectedDraftId(draftId)
    setDraftsVersion(v => v + 1)
    setTab("review")
  }, [])

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <Link href={basePath} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Asisten AI
          </Link>
          <div className="flex items-center gap-2 mb-1">
            <Bot className="h-6 w-6 text-amber-500" />
            <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Asisten Pembelajaran</h1>
          </div>
          <p className="text-sm text-slate-500">
            {scope.role === "admin"
              ? "Admin konten: semua batch. Keluaran AI selalu draf yang wajib ditinjau sebelum terbit."
              : "Mentor: hanya batch yang ditugaskan kepada Anda. Keluaran AI selalu draf yang wajib Anda tinjau."}
          </p>
        </div>
      </div>

      {!scope.aiConfigured && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Model AI belum dikonfigurasi di server. Pengindeksan teks tetap bisa dipakai (tanpa embedding), tetapi Tanya Panduan dan
            pembuatan draf kuis baru aktif setelah GEMINI_API_KEY, ASSISTANT_LLM_MODEL, dan ASSISTANT_EMBEDDING_MODEL diisi.
          </p>
        </div>
      )}

      <div role="tablist" aria-label="Fitur Asisten Pembelajaran" className="flex flex-wrap gap-2">
        {TABS.map(t => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition",
                active ? "border-e17-navy bg-e17-navy text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          )
        })}
      </div>

      {scope.batches.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          {scope.role === "mentor"
            ? "Anda belum ditugaskan pada batch mana pun. Hubungi admin agar ditambahkan sebagai mentor batch."
            : "Belum ada batch."}
        </div>
      )}

      <div role="tabpanel">
        {tab === "guide" && <GuideQaPanel scope={scope} />}
        {tab === "generate" && <QuizDraftForm scope={scope} onCreated={openDraft} onGoToSources={() => setTab("sources")} />}
        {tab === "review" && (
          <QuizDraftReview
            key={draftsVersion}
            initialDrafts={draftsVersion === 0 ? initialDrafts : null}
            selectedDraftId={selectedDraftId}
            onSelect={setSelectedDraftId}
          />
        )}
        {tab === "sources" && <SourceIndexPanel scope={scope} initialGuides={initialGuides} onIndexed={refreshScope} />}
      </div>
    </div>
  )
}
