"use client"

import * as React from "react"
import { Trophy, ChevronDown, User, Award, CheckCircle2, Loader2, AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  finalizeBatchGraduation,
  getBatchGradeReport,
  getGradeBatchOptions,
  type GradeBatchOption,
} from "./actions"
import {
  formatScore,
  graduationLabel,
  rankGradeRows,
  type BatchGradeReport,
  type GradeRow,
} from "@/lib/grade-report"

function statusClass(row: GradeRow): string {
  if (row.status === 'lulus') return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  if (row.status === 'tidak_lulus') return 'bg-red-50 text-red-700 border-red-200'
  if (row.status === 'aktif' && row.eligible) return 'bg-blue-50 text-blue-700 border-blue-200'
  return 'bg-slate-50 text-slate-600 border-slate-200'
}

export default function AdminGradesPage() {
  const [batches, setBatches] = React.useState<GradeBatchOption[]>([])
  const [selectedBatchId, setSelectedBatchId] = React.useState<string>("")
  const [report, setReport] = React.useState<BatchGradeReport | null>(null)
  const [isLoading, setIsLoading] = React.useState(true)
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const [isFinalizing, setIsFinalizing] = React.useState(false)

  React.useEffect(() => {
    let active = true
    getGradeBatchOptions().then(({ data, error }) => {
      if (!active) return
      setBatches(data)
      if (error) setErrorMessage(error)
      if (data.length > 0) setSelectedBatchId(data[0].id)
      else setIsLoading(false)
    })
    return () => { active = false }
  }, [])

  const loadReport = React.useCallback(async (batchId: string) => {
    setIsLoading(true)
    setErrorMessage(null)
    const { data, error } = await getBatchGradeReport(batchId)
    setReport(data)
    if (error) setErrorMessage(error)
    setIsLoading(false)
  }, [])

  React.useEffect(() => {
    if (selectedBatchId) {
      setNotice(null)
      loadReport(selectedBatchId)
    } else {
      setReport(null)
    }
  }, [selectedBatchId, loadReport])

  const students = React.useMemo(() => rankGradeRows(report?.rows ?? []), [report])
  const top3 = students.slice(0, 3)
  const settings = report?.settings
  const pendingActive = students.filter(s => s.status === 'aktif')
  const eligibleCount = students.filter(s => s.eligible && (s.status === 'aktif' || s.status === 'tidak_lulus')).length

  const handleFinalize = async () => {
    if (!selectedBatchId || !settings) return
    const failCount = pendingActive.filter(s => !s.eligible).length
    const ok = confirm(
      `Tetapkan kelulusan batch ini?\n\n` +
      `- ${eligibleCount} siswa memenuhi syarat (nilai akhir >= ${settings.passingGrade} dan presensi >= ${settings.minAttendance}%) akan berstatus LULUS.\n` +
      `- ${failCount} siswa aktif yang belum memenuhi syarat akan berstatus TIDAK LULUS.\n\n` +
      `Siswa tidak lulus akan dievaluasi ulang bila penetapan dijalankan lagi.`
    )
    if (!ok) return
    setIsFinalizing(true)
    setNotice(null)
    const { data, error } = await finalizeBatchGraduation(selectedBatchId, true)
    setIsFinalizing(false)
    if (error || !data) {
      setErrorMessage(error || 'Penetapan kelulusan gagal.')
      return
    }
    setNotice(`Penetapan selesai: ${data.passed} lulus, ${data.failed} tidak lulus, ${data.unchanged} tidak berubah.`)
    loadReport(selectedBatchId)
  }

  const podium = (row: GradeRow | undefined, rank: 1 | 2 | 3) => {
    if (!row) return null
    const big = rank === 1
    const ring = rank === 1 ? 'bg-amber-400' : rank === 2 ? 'bg-slate-300' : 'bg-amber-700'
    const order = rank === 1 ? 'order-1 md:order-2 transform md:-translate-y-8' : rank === 2 ? 'order-2 md:order-1' : 'order-3'
    return (
      <div className={`flex flex-col items-center w-full md:w-1/3 ${order}`}>
        <div className="relative mb-4">
          <div className={`${big ? 'w-24 h-24' : 'w-16 h-16'} rounded-full ${ring} flex items-center justify-center border-4 border-slate-800 overflow-hidden`}>
            {row.avatarUrl ? (
              <img src={row.avatarUrl} alt={row.name} className="h-full w-full object-cover" />
            ) : big ? (
              <Award className="w-12 h-12 text-amber-900" />
            ) : (
              <User className="w-8 h-8 text-slate-700" />
            )}
          </div>
          <div className={`absolute -bottom-3 left-1/2 -translate-x-1/2 ${ring} text-slate-900 text-xs font-black px-2 py-0.5 rounded-full border-2 border-slate-800`}>#{rank}</div>
        </div>
        <h3 className={`${big ? 'text-amber-400 text-xl' : 'text-white text-lg'} font-bold text-center leading-tight mb-1`}>{row.name}</h3>
        <div className="bg-slate-800/60 rounded-lg px-4 py-2 mt-3 text-center border border-slate-700/50 w-full">
          <p className="text-slate-400 text-[10px] uppercase font-bold tracking-wider mb-0.5">Nilai Akhir</p>
          <p className={`${big ? 'text-4xl text-amber-400' : 'text-2xl text-white'} font-black`}>{formatScore(row.finalGrade)}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between border-b border-slate-200 pb-5 gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Nilai & Kelulusan Kelas</h1>
          <p className="text-sm text-slate-500 mt-1">Nilai dihitung otomatis di database dari kuis, tugas, proyek akhir, dan presensi.</p>
        </div>
        <div className="flex items-center space-x-3">
          <label className="text-sm font-semibold text-slate-600">Pilih Batch:</label>
          <div className="relative">
            <select
              value={selectedBatchId}
              onChange={(e) => setSelectedBatchId(e.target.value)}
              className="appearance-none bg-white border border-slate-300 rounded-lg pl-4 pr-10 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-e17-navy cursor-pointer shadow-sm"
            >
              {batches.length === 0 && <option value="">Tidak ada batch</option>}
              {batches.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 pointer-events-none" />
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="flex items-start gap-2 p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {errorMessage}
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 p-4 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-700">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> {notice}
        </div>
      )}

      {settings && report && (
        <div className="card-clean p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="text-sm text-slate-600 space-y-1">
            <p>
              <strong>Rumus nilai akhir:</strong> Presensi {settings.weightAttendance}% + Tugas & Kuis {settings.weightTaskQuiz}% + Proyek Akhir {settings.weightProject}%
              {' '}(Tugas & Kuis = Kuis {report.batch.quizWeight} : Tugas {report.batch.taskWeight}).
            </p>
            <p>
              <strong>Syarat lulus:</strong> nilai akhir minimal {settings.passingGrade} dan presensi minimal {settings.minAttendance}%.
              {' '}Kuis/tugas BNSP tidak dihitung; yang belum dikerjakan bernilai 0.
            </p>
          </div>
          <Button
            onClick={handleFinalize}
            disabled={isFinalizing || isLoading || students.length === 0}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0"
          >
            {isFinalizing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
            Tetapkan Kelulusan
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="py-20 text-center text-slate-500 animate-pulse">Memuat data nilai...</div>
      ) : students.length === 0 ? (
        <div className="py-20 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300">
          Belum ada siswa yang terdaftar di batch ini.
        </div>
      ) : (
        <>
          <div className="bg-slate-900 rounded-2xl p-8 relative overflow-hidden shadow-xl mb-8">
            <div className="absolute top-0 right-0 p-12 opacity-5 pointer-events-none">
              <Trophy className="w-64 h-64 text-white" />
            </div>
            <div className="text-center mb-8">
              <h2 className="text-2xl font-black text-white tracking-wide flex items-center justify-center">
                <Trophy className="w-6 h-6 mr-3 text-amber-400" /> TOP 3 PERINGKAT TERBAIK
              </h2>
              <p className="text-blue-200 mt-2 text-sm">Berdasarkan nilai akhir di database</p>
            </div>
            <div className="flex flex-col md:flex-row justify-center items-end gap-6 md:gap-12 relative z-10 max-w-4xl mx-auto mt-12 md:mt-16">
              {podium(top3[1], 2)}
              {podium(top3[0], 1)}
              {podium(top3[2], 3)}
            </div>
          </div>

          <div className="card-clean overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center">
              <h3 className="font-bold text-e17-dark">Semua Nilai Siswa</h3>
              <div className="text-xs text-slate-500 font-medium">Nilai diinput mentor; status lulus ditetapkan admin sesuai syarat.</div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-[11px] text-slate-500 bg-white border-b border-slate-200 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-4 font-bold">Peringkat</th>
                    <th className="px-4 py-4 font-bold">Nama Siswa</th>
                    <th className="px-4 py-4 font-bold text-center">Kehadiran</th>
                    <th className="px-4 py-4 font-bold text-center">Kuis</th>
                    <th className="px-4 py-4 font-bold text-center">Tugas</th>
                    <th className="px-4 py-4 font-bold text-center">Proyek Akhir</th>
                    <th className="px-4 py-4 font-bold text-center bg-blue-50/50">Nilai Akhir</th>
                    <th className="px-4 py-4 font-bold">Status Kelulusan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((student, idx) => (
                    <tr key={student.enrollmentId} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3">
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                          idx === 0 ? 'bg-amber-100 text-amber-700' :
                          idx === 1 ? 'bg-slate-200 text-slate-700' :
                          idx === 2 ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {idx + 1}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                            {student.avatarUrl ? (
                              <img src={student.avatarUrl} alt={student.name} className="h-full w-full object-cover" />
                            ) : (
                              <User className="w-4 h-4 text-slate-500" />
                            )}
                          </div>
                          <div>
                            <div className="font-bold text-slate-800">{student.name}</div>
                            <div className="text-xs text-slate-500">{student.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center font-medium text-slate-600">
                        {student.attendance === null ? '-' : `${formatScore(student.attendance)}%`}
                      </td>
                      <td className="px-4 py-3 text-center font-medium text-slate-600">{formatScore(student.quiz)}</td>
                      <td className="px-4 py-3 text-center font-medium text-slate-600">{formatScore(student.task)}</td>
                      <td className="px-4 py-3 text-center font-medium text-slate-600">{formatScore(student.finalProject)}</td>
                      <td className="px-4 py-3 text-center bg-blue-50/30">
                        <span className="font-black text-e17-navy text-lg">{formatScore(student.finalGrade)}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block text-xs font-bold px-2 py-1 rounded border ${statusClass(student)}`}>
                          {graduationLabel(student)}
                        </span>
                        {student.certificateNumber && (
                          <div className="text-[10px] text-slate-400 font-mono mt-1">
                            {student.certificateNumber}{student.certificateStatus === 'revoked' ? ' (dicabut)' : ''}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
