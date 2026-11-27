"use client"

import * as React from "react"
import type { LearningAssistantScope, ScopeBatch, ScopeSession } from "@/lib/assistant/learning-assistant.server"

export const selectClass =
  "h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-xs focus:outline-none focus:ring-2 focus:ring-e17-navy disabled:bg-slate-50"
export const inputClass =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 shadow-xs focus:outline-none focus:ring-2 focus:ring-e17-navy disabled:bg-slate-50"
export const labelClass = "mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500"

/** Pilihan batch → sesi dari ruang lingkup yang sudah disaring server. */
export function useScopeSelection(scope: LearningAssistantScope) {
  const [batchId, setBatchId] = React.useState<string>("")
  const [sessionId, setSessionId] = React.useState<string>("")
  const batch: ScopeBatch | undefined = scope.batches.find(b => b.id === batchId)
  const session: ScopeSession | undefined = batch?.sessions.find(s => s.id === sessionId)
  const chooseBatch = (id: string) => {
    setBatchId(id)
    setSessionId("")
  }
  const chooseSession = (id: string) => setSessionId(id)
  return { batchId, sessionId, batch, session, chooseBatch, setSessionId: chooseSession }
}

export function ScopeSelect({
  scope,
  selection,
  batchLabel = "Batch",
  sessionLabel = "Sesi",
  optional = false,
  disabled = false,
}: {
  scope: LearningAssistantScope
  selection: ReturnType<typeof useScopeSelection>
  batchLabel?: string
  sessionLabel?: string
  optional?: boolean
  disabled?: boolean
}) {
  const id = React.useId()
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className={labelClass} htmlFor={`${id}-batch`}>{batchLabel}</label>
        <select
          id={`${id}-batch`}
          className={selectClass}
          value={selection.batchId}
          disabled={disabled}
          onChange={e => selection.chooseBatch(e.target.value)}
        >
          <option value="">{optional ? "Semua (hanya panduan)" : "Pilih batch"}</option>
          {scope.batches.map(b => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelClass} htmlFor={`${id}-session`}>{sessionLabel}</label>
        <select
          id={`${id}-session`}
          className={selectClass}
          value={selection.sessionId}
          disabled={disabled || !selection.batch}
          onChange={e => selection.setSessionId(e.target.value)}
        >
          <option value="">{optional ? "Semua sesi batch" : "Pilih sesi"}</option>
          {(selection.batch?.sessions ?? []).map(s => (
            <option key={s.id} value={s.id}>
              {s.orderNumber ? `${s.orderNumber}. ` : ""}{s.title}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
