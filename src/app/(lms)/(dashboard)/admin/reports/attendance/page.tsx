"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Check, X, Minus, Download, Filter, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { AttendanceRecap } from "@/lib/attendance-recap"
import { getAttendanceBatchOptions, getAttendanceRecap, type AttendanceBatchOption } from "./actions"

const MIN_ATTENDANCE = 80

export default function AdminAttendanceRecapPage() {
  const [batches, setBatches] = React.useState<AttendanceBatchOption[]>([])
  const [selectedBatch, setSelectedBatch] = React.useState("")
  const [recap, setRecap] = React.useState<AttendanceRecap | null>(null)
  const [isLoadingBatches, setIsLoadingBatches] = React.useState(true)
  const [isLoadingRecap, setIsLoadingRecap] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    getAttendanceBatchOptions().then(result => {
      if (cancelled) return
      setBatches(result.data)
      setError(result.error)
      if (result.data.length > 0) setSelectedBatch(result.data[0].id)
      setIsLoadingBatches(false)
    })
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => {
    if (!selectedBatch) return
    let cancelled = false
    setIsLoadingRecap(true)
    setRecap(null)
    getAttendanceRecap(selectedBatch).then(result => {
      if (cancelled) return
      setRecap(result.data)
      setError(result.error)
      setIsLoadingRecap(false)
    })
    return () => { cancelled = true }
  }, [selectedBatch])

  const batch = batches.find(b => b.id === selectedBatch) || null
  const programs = Array.from(new Set(batches.map(b => b.programName)))

  const handleExport = async () => {
    if (!recap || !batch) return
    const header = ["Nama Siswa", "Email", "Status", ...recap.sessions.map(s => `${s.label} ${s.title}`), "Hadir", "Sesi Berlangsung", "Kehadiran (%)"]
    const rows = recap.students.map(st => [
      st.name,
      st.email,
      st.statusLabel,
      ...st.cells.map(c => (c === "present" ? "Hadir" : c === "absent" ? "Tidak hadir" : "-")),
      st.attended,
      recap.heldCount,
      st.percentage ?? "",
    ])
    const XLSX = await import("xlsx")
    const sheet = XLSX.utils.aoa_to_sheet([header, ...rows])
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, "Rekap Presensi")
    const safeName = `${batch.programName}-${batch.name}`.replace(/[^a-z0-9-]+/gi, "_").slice(0, 60)
    XLSX.writeFile(book, `rekap-presensi-${safeName}.xlsx`)
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-8">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-5">
        <div className="flex items-center space-x-4">
          <Link href={`/admin/reports`}>
            <Button variant="ghost" size="icon" className="shrink-0 bg-white border border-slate-200 hover:bg-slate-50">
              <ArrowLeft className="h-4 w-4 text-slate-700" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Rekap Kehadiran Global</h1>
            <p className="text-sm text-slate-500 mt-1">Pantau matriks kehadiran siswa lintas angkatan.</p>
          </div>
        </div>
        <div className="flex space-x-2">
          <Button
            variant="outline"
            className="bg-white text-slate-700 border-slate-200"
            onClick={handleExport}
            disabled={!recap || recap.students.length === 0}
          >
            <Download className="mr-2 h-4 w-4" /> Ekspor ke Excel
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card-clean p-4 flex flex-col md:flex-row gap-4 items-center justify-between bg-slate-50 border-slate-200">
        <div className="flex items-center space-x-3 w-full md:w-auto">
          <Filter className="h-4 w-4 text-slate-400" />
          <span className="text-sm font-semibold text-slate-700">Batch:</span>
          <select
            className="h-9 min-w-[240px] rounded-md border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-e17-primary"
            value={selectedBatch}
            onChange={(e) => setSelectedBatch(e.target.value)}
            disabled={isLoadingBatches || batches.length === 0}
          >
            {batches.length === 0 && <option value="">{isLoadingBatches ? "Memuat batch..." : "Belum ada batch"}</option>}
            {programs.map(program => (
              <optgroup key={program} label={program}>
                {batches.filter(b => b.programName === program).map(b => (
                  <option key={b.id} value={b.id}>{b.name}{b.status ? ` (${b.status.replace(/_/g, " ")})` : ""}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        {recap && (
          <p className="text-xs text-slate-500">
            {recap.heldCount} dari {recap.sessions.length} sesi sudah berlangsung. Batas minimal kehadiran {MIN_ATTENDANCE}%.
          </p>
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700">{error}</div>
      )}

      <div className="card-clean overflow-hidden">
        <div className="p-6 border-b border-slate-100 bg-white flex justify-between items-center">
          <h2 className="text-lg font-bold text-e17-dark">
            Matriks Kehadiran{batch ? `: ${batch.programName} - ${batch.name}` : ""}
          </h2>
        </div>

        {isLoadingBatches || isLoadingRecap ? (
          <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
        ) : !recap ? (
          <p className="p-8 text-center text-sm text-slate-500">Pilih batch untuk melihat rekap presensi.</p>
        ) : recap.students.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">Belum ada siswa terdaftar di batch ini.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead className="text-xs text-slate-500 bg-slate-50 uppercase border-b border-slate-200">
                <tr>
                  <th className="px-6 py-4 font-bold border-r border-slate-100 min-w-[200px]">Nama Siswa</th>
                  {recap.sessions.map(s => (
                    <th key={s.id} className="px-3 py-4 font-bold text-center border-r border-slate-100 min-w-[60px]" title={s.title}>{s.label}</th>
                  ))}
                  <th className="px-6 py-4 font-bold text-center">Total (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {recap.students.map((student) => (
                  <tr key={student.enrollmentId} className="hover:bg-slate-50 transition-colors">
                    <td className="px-6 py-4 border-r border-slate-100">
                      <p className="font-bold text-e17-dark">{student.name}</p>
                      <p className="text-xs text-slate-500">{student.statusLabel}</p>
                    </td>
                    {student.cells.map((cell, i) => (
                      <td key={recap.sessions[i].id} className="px-3 py-4 text-center border-r border-slate-100">
                        <div className="flex justify-center">
                          {cell === "present" ? (
                            <Check className="h-4 w-4 text-emerald-500" aria-label="Hadir" />
                          ) : cell === "absent" ? (
                            <X className="h-4 w-4 text-red-500" aria-label="Tidak hadir" />
                          ) : (
                            <Minus className="h-4 w-4 text-slate-300" aria-label="Belum berlangsung" />
                          )}
                        </div>
                      </td>
                    ))}
                    <td className="px-6 py-4 text-center font-bold">
                      {student.percentage === null ? (
                        <span className="text-xs text-slate-400">-</span>
                      ) : (
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs border ${
                          student.percentage >= MIN_ATTENDANCE ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-red-50 text-red-700 border-red-200"
                        }`}>
                          {student.percentage.toFixed(1)}%
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
