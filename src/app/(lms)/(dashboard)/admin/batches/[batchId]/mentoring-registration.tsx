"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { createClient } from "@/utils/supabase/client"

const readinessMessages = {
  batch_ineligible: "Hanya batch akan datang atau berjalan yang bisa dibuka.",
  invalid_batch_dates: "Lengkapi rentang tanggal batch yang valid.",
  invalid_timezone: "Zona waktu batch harus WIB, WITA, atau WIT.",
  program_not_mapped: "Program batch belum terhubung ke program Marketing.",
  mentor_required: "Tetapkan mentor yang valid di Pengaturan Batch.",
  session_count: "Jadwalkan tepat empat sesi online di tab Jadwal Sesi.",
  invalid_schedule: "Periksa tanggal, jam, dan urutan sesi. Semua sesi harus berada dalam rentang batch dan tidak bertumpang tindih.",
  invalid_meeting_link: "Keempat sesi harus memiliki tautan meeting HTTPS yang disetujui.",
  cutoff_passed: "Pendaftaran otomatis berhenti mulai pukul 00.00 pada tanggal mulai batch (zona waktu batch), atau lebih awal jika sesi sudah dimulai.",
  capacity_below_active: "Kapasitas tidak boleh kurang dari jumlah peserta aktif.",
} as const

const invalidCapacity = "Kapasitas harus berupa bilangan bulat positif (maksimal 2.147.483.647)."
const unavailable = "Pengaturan pendaftaran mentoring tidak tersedia. Periksa ulang sebelum mencoba lagi."
const isCapacity = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2_147_483_647
const isReadinessError = (value: unknown): value is keyof typeof readinessMessages =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(readinessMessages, value)

type Registration = {
  capacity: number | null
  configured_open: boolean
  effective_open: boolean
  readiness: "ready" | keyof typeof readinessMessages
}

type View = {
  batchId: string
  registration: Registration | null
  capacity: string
  busy?: boolean
  error?: string
  capacityError?: boolean
  success?: string
}

type Scope = { batchId: string; busy: boolean }

function registrationFrom(value: Record<string, unknown> | null): Registration | null {
  if (value?.code !== "ok") return null
  const { capacity, configured_open, effective_open, readiness } = value
  if ((capacity !== null && !isCapacity(capacity)) || typeof configured_open !== "boolean" ||
      typeof effective_open !== "boolean" || (readiness !== "ready" && !isReadinessError(readiness)) ||
      (configured_open && capacity === null) || effective_open !== (configured_open && readiness === "ready")) return null
  return { capacity, configured_open, effective_open, readiness }
}

async function request(batchId: string, change?: { open: boolean; capacity: number | null }) {
  try {
    const db = createClient()
    const { data, error } = change
      ? await db.rpc("set_mentoring_batch_registration_v1", { p_batch_id: batchId, p_open: change.open, p_capacity: change.capacity })
      : await db.rpc("get_mentoring_batch_registration_v1", { p_batch_id: batchId })
    return !error && data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null
  } catch {
    return null
  }
}

export default function MentoringRegistration({ batchId }: { batchId: string }) {
  const id = React.useId()
  const scopeRef = React.useRef<Scope | null>(null)
  const [view, setView] = React.useState<View | null>(null)
  const current = view?.batchId === batchId ? view : null
  const registration = current?.registration
  const busy = current?.busy ?? !current

  const refresh = React.useCallback(async (scope: Scope) => {
    scope.busy = true
    const data = await request(scope.batchId)
    if (scopeRef.current !== scope) return
    scope.busy = false
    const registration = registrationFrom(data)
    setView({ batchId: scope.batchId, registration, capacity: registration?.capacity?.toString() ?? "",
      error: registration ? undefined : unavailable })
  }, [])

  React.useEffect(() => {
    const scope = { batchId, busy: true }
    scopeRef.current = scope
    void refresh(scope)
    return () => { scopeRef.current = null }
  }, [batchId, refresh])

  async function save(open: boolean) {
    const scope = scopeRef.current
    if (!scope || scope.batchId !== batchId || scope.busy || !current?.registration) return
    const capacity = open ? Number(current.capacity) : null
    if (open && !isCapacity(capacity)) {
      setView({ ...current, error: invalidCapacity, capacityError: true, success: undefined })
      return
    }
    scope.busy = true
    setView({ ...current, busy: true, error: undefined, capacityError: false, success: undefined })
    const data = await request(batchId, { open, capacity })
    if (scopeRef.current !== scope) return
    scope.busy = false
    const saved = registrationFrom(data)
    if (saved && saved.configured_open === open && (!open || saved.capacity === capacity)) {
      const accepted = !open || saved.effective_open
      setView({ batchId, registration: saved, capacity: saved.capacity?.toString() ?? "",
        success: accepted ? `Pendaftaran berhasil ${open ? "dibuka" : "ditutup"}.` : undefined,
        error: !accepted && saved.readiness !== "ready" ? readinessMessages[saved.readiness] : undefined })
    } else if (data?.code === "invalid_capacity" || isReadinessError(data?.code)) {
      const code = data.code
      setView({ ...current, error: code === "invalid_capacity" ? invalidCapacity : readinessMessages[code],
        capacityError: code === "invalid_capacity" || code === "capacity_below_active", success: undefined })
    } else {
      setView({ batchId, registration: null, capacity: "", error: unavailable })
    }
  }

  function retry() {
    const scope = scopeRef.current
    if (!scope || scope.batchId !== batchId || scope.busy) return
    setView({ batchId, registration: null, capacity: "", busy: true })
    return refresh(scope)
  }

  const status = busy ? "Memeriksa pengaturan…" : !registration ? "Tidak tersedia" : registration.effective_open
    ? "Terbuka" : registration.configured_open ? "Tidak menerima pendaftaran" : registration.capacity === null ? "Belum diatur" : "Ditutup"

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
      <div>
        <h2 id={`${id}-title`} className="text-lg font-bold text-e17-dark">Pendaftaran mentoring</h2>
        <p className="text-sm text-slate-600">Saat dibuka, pembeli Paket 2/3 yang sudah lunas dan menunggu ditempatkan otomatis sesuai urutan pembayaran sampai kapasitas penuh.</p>
      </div>
      <div role="status" className="text-sm text-slate-700">
        <p className="font-semibold">Status: {status}</p>
        {registration && registration.readiness !== "ready" && <p>{readinessMessages[registration.readiness]}</p>}
        {current?.success && <p>{current.success}</p>}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label htmlFor={`${id}-capacity`} className="block text-sm font-semibold text-slate-700">Kapasitas peserta</label>
          <Input id={`${id}-capacity`} type="number" min={1} max={2_147_483_647} step={1} className="h-11 w-40"
            value={current?.capacity ?? ""} disabled={busy || !registration || registration.configured_open}
            aria-invalid={current?.capacityError || undefined} aria-describedby={current?.capacityError ? `${id}-error` : undefined}
            onChange={e => current && setView({ ...current, capacity: e.target.value, error: undefined, capacityError: false, success: undefined })} />
        </div>
        <Button type="button" variant="orange" className="min-h-11" disabled={busy || !registration || registration.configured_open}
          onClick={() => save(true)}>Buka Pendaftaran</Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={busy || !registration?.configured_open}
          onClick={() => save(false)}>Tutup Pendaftaran</Button>
        <Button type="button" variant="ghost" className="min-h-11" disabled={busy} onClick={retry}>Periksa Ulang</Button>
      </div>
      {current?.error && <p id={`${id}-error`} role="alert" className="text-sm text-red-700">{current.error}</p>}
    </section>
  )
}
