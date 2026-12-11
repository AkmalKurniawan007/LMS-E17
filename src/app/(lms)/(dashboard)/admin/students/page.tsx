"use client"

import * as React from "react"
import Link from "next/link"
import { Plus, Search, Filter, FileUp, X, AlertTriangle, CheckCircle, Loader2, Mail, UserCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { createClient } from "@/utils/supabase/client"
import { AddStudentSlideover } from "@/components/admin/AddStudentSlideover"
import { StudentDetailSlideover } from "@/components/admin/StudentDetailSlideover"
import { Pagination } from "@/components/ui/pagination"
import { resendActivationEmail } from "./actions"
import { PortfolioModerationDialog } from "@/components/admin/PortfolioModerationDialog"
import { isStrictUuid } from "@/lib/portfolio-moderation"
import { normalizeEnrollmentStatus } from "@/lib/enrollment-status"
import { buildExportRows, currentJakartaMonth, pickValue, type ParticipantDocs, type PrivateProfile } from "@/lib/admin-student-export"

// placement-lock-message:start
// Enrollments created by a package purchase are locked by the database guard (no unlock in this phase).
function placementLockedMessage(error: { message?: string } | null | undefined, fallback: string): string {
  const message = error?.message
  return typeof message === 'string' && /exact canonical placement authorization|placement cannot overwrite|immutable canonical placement|bound to canonical order|canonical checkout orders require explicit/i.test(message)
    ? 'Peserta ini terdaftar dari pembelian paket; perubahan status belum didukung.' : fallback
}
// placement-lock-message:end

type EnrollmentStatus = "Aktif" | "Lulus" | "Tidak Lulus" | "Mengundurkan Diri"
const studentGroups = [["bootcamp", "Bootcamp"], ["course", "Course"], ["manual", "Data Manual/Lama"]] as const
type StudentGroup = (typeof studentGroups)[number][0]

interface Student {
  id: string
  group: StudentGroup
  userId: string
  name: string
  email: string
  phone: string
  batch: string
  status: EnrollmentStatus
  joinedAt: string
  createdAt: string
  domicile?: string
  birth_date?: string
  institution?: string
  avatar_url?: string
}

interface PendingChange {
  student: Student
  newStatus: EnrollmentStatus
}

export default function AdminStudentsPage() {
  const [students, setStudents] = React.useState<Student[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [group, setGroup] = React.useState<StudentGroup>("bootcamp")
  const supabase = createClient()
  const [privateProfiles, setPrivateProfiles] = React.useState<Record<string, PrivateProfile>>({})
  const [privateDocs, setPrivateDocs] = React.useState<Record<string, ParticipantDocs>>({})
  const [privateFailed, setPrivateFailed] = React.useState(false)
  const [exportMonth, setExportMonth] = React.useState(() => currentJakartaMonth())
  const [isExporting, setIsExporting] = React.useState(false)
  const [exportMsg, setExportMsg] = React.useState<string | null>(null)

  const [isAddSlideoverOpen, setIsAddSlideoverOpen] = React.useState(false)
  const [selectedStudent, setSelectedStudent] = React.useState<Student | null>(null)

  // Portfolio Moderation Target State
  const [portfolioModerationTarget, setPortfolioModerationTarget] = React.useState<{
    id: string
    userId: string
    name: string
    email?: string
  } | null>(null)
  const [batches, setBatches] = React.useState<{id: string, name: string}[]>([])
  const [isResending, setIsResending] = React.useState<string | null>(null)

  const [searchQuery, setSearchQuery] = React.useState("")
  const [batchFilter, setBatchFilter] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState("")
  const [currentPage, setCurrentPage] = React.useState(1)
  const itemsPerPage = 10

  const groupStudents = React.useMemo(() => students.filter(s => s.group === group), [students, group])

  const filteredStudents = React.useMemo(() => {
    return groupStudents.filter(s => {
      const matchSearch = s.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          s.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          s.batch.toLowerCase().includes(searchQuery.toLowerCase())
      const matchBatch = batchFilter ? s.batch === batchFilter : true
      const matchStatus = statusFilter ? s.status === statusFilter : true
      return matchSearch && matchBatch && matchStatus
    })
  }, [groupStudents, searchQuery, batchFilter, statusFilter])

  const selectGroup = (nextGroup: StudentGroup) => {
    if (nextGroup === group) return
    setGroup(nextGroup)
    setBatchFilter("")
    setCurrentPage(1)
  }

  React.useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, batchFilter, statusFilter])

  const paginatedStudents = React.useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage
    return filteredStudents.slice(startIndex, startIndex + itemsPerPage)
  }, [filteredStudents, currentPage, itemsPerPage])

  React.useEffect(() => {
    fetchStudents()
    fetchBatches()
  }, [])

  const fetchBatches = async () => {
    const { data } = await supabase.from('batches').select('id, name').order('created_at', { ascending: false })
    if (data) setBatches(data)
  }

  const fetchStudents = async () => {
    setIsLoading(true)
    setLoadFailed(false)
    try {
      const { data, error } = await supabase
        .from('enrollments')
        .select(`
          id,
          status,
          created_at,
          checkout_order_id,
          users!inner ( id, full_name, email, phone, domicile, birth_date, institution, avatar_url ),
          batches!inner ( name ),
          bootcamp_document_requirements ( enrollment_id )
        `)
        .order('created_at', { ascending: false })

      if (error) throw error
      const formatted: Student[] = data.map((item: any) => ({
        id: item.id,
        group: item.checkout_order_id ? "course" : item.bootcamp_document_requirements?.enrollment_id === item.id ? "bootcamp" : "manual",
        userId: item.users?.id || "",
        name: item.users.full_name,
        email: item.users.email,
        phone: item.users.phone || "-", 
        domicile: item.users.domicile,
        birth_date: item.users.birth_date,
        institution: item.users.institution,
        avatar_url: item.users.avatar_url,
        batch: item.batches.name,
        status: capitalizeStatus(item.status),
        createdAt: item.created_at,
        joinedAt: new Date(item.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
      }))
      setStudents(formatted)
      await fetchPrivate(Array.from(new Set(formatted.map(s => s.userId).filter(Boolean))))
    } catch {
      setLoadFailed(true)
    } finally {
      setIsLoading(false)
    }
  }

  const fetchPrivate = async (ids: string[]) => {
    setPrivateFailed(false)
    try {
      const profiles: Record<string, PrivateProfile> = {}
      const docs: Record<string, ParticipantDocs> = {}
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200)
        const p = await supabase.from('bootcamp_participant_profiles').select('user_id, phone, domicile, institution, current_status').in('user_id', chunk)
        if (p.error) throw p.error
        for (const r of p.data || []) profiles[r.user_id] = r
        const d = await supabase.from('participant_documents').select('user_id, kind, uploaded_at').in('user_id', chunk)
        if (d.error) throw d.error
        for (const r of d.data || []) if (r.kind === 'pas_foto' || r.kind === 'ijazah') (docs[r.user_id] ||= {})[r.kind as 'pas_foto' | 'ijazah'] = r.uploaded_at
      }
      setPrivateProfiles(profiles)
      setPrivateDocs(docs)
    } catch {
      setPrivateFailed(true)
    }
  }

  const handleExport = async () => {
    setExportMsg(null)
    const { headers, rows } = buildExportRows(groupStudents, privateProfiles, privateDocs, group, exportMonth)
    if (rows.length === 0) { setExportMsg("Tidak ada data pada bulan ini"); return }
    setIsExporting(true)
    try {
      const XLSX = await import("xlsx")
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...rows]), "Siswa")
      XLSX.writeFile(wb, `siswa-${group}-${exportMonth}.xlsx`)
    } catch {
      setExportMsg("Gagal membuat file Excel.")
    } finally {
      setIsExporting(false)
    }
  }

  const capitalizeStatus = (status: string): EnrollmentStatus => {
    const value = normalizeEnrollmentStatus(status)
    if (value === 'lulus') return 'Lulus'
    if (value === 'tidak_lulus') return 'Tidak Lulus'
    if (value === 'mengundurkan_diri') return 'Mengundurkan Diri'
    return 'Aktif'
  }

  const [pendingChange, setPendingChange] = React.useState<PendingChange | null>(null)
  const [reason, setReason]               = React.useState("")
  const [reasonError, setReasonError]     = React.useState(false)
  const [successMsg, setSuccessMsg]       = React.useState<string | null>(null)

  const allStatuses: EnrollmentStatus[] = ["Aktif", "Lulus", "Tidak Lulus", "Mengundurkan Diri"]

  const statusConfig: Record<EnrollmentStatus, { bg: string; text: string; border: string }> = {
    "Aktif":             { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
    "Lulus":             { bg: "bg-blue-50",    text: "text-blue-700",    border: "border-blue-200"    },
    "Tidak Lulus":       { bg: "bg-red-50",     text: "text-red-700",     border: "border-red-200"     },
    "Mengundurkan Diri": { bg: "bg-slate-100",  text: "text-slate-600",   border: "border-slate-300"   },
  }

  const getStatusBadge = (status: EnrollmentStatus) => {
    const cfg = statusConfig[status]
    return (
      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${cfg.bg} ${cfg.text} border ${cfg.border}`}>
        {status}
      </span>
    )
  }

  const handleStatusSelect = (student: Student, newStatus: string) => {
    if (newStatus === student.status) return
    setPendingChange({ student, newStatus: newStatus as EnrollmentStatus })
    setReason("")
    setReasonError(false)
  }

  const handleResendEmail = async (email: string) => {
    if (!confirm(`Kirim email atur kata sandi ke ${email}?`)) return
    setIsResending(email)
    const result = await resendActivationEmail(email)
    
    if (result.success) {
      setSuccessMsg(result.message)
      setTimeout(() => setSuccessMsg(null), 4000)
    } else {
      alert("Gagal mengirim email: " + result.message)
    }
    setIsResending(null)
  }

  const handleConfirm = async () => {
    if (!reason.trim()) { setReasonError(true); return }
    if (!pendingChange) return
    
    // Update to database
    // Label tampilan -> nilai enum kanonik ('Tidak Lulus' -> 'tidak_lulus').
    const dbStatus = normalizeEnrollmentStatus(pendingChange.newStatus)
    if (!dbStatus) return
    const { error } = await supabase
      .from('enrollments')
      .update({ status: dbStatus, status_reason: reason })
      .eq('id', pendingChange.student.id)

    if (error) {
      alert(placementLockedMessage(error, "Gagal merubah status: " + error.message))
      return
    }

    setStudents(prev => prev.map(s => s.id === pendingChange.student.id ? { ...s, status: pendingChange.newStatus } : s))
    const msg = `Status ${pendingChange.student.name} diubah menjadi "${pendingChange.newStatus}".`
    setPendingChange(null)
    setReason("")
    setSuccessMsg(msg)
    setTimeout(() => setSuccessMsg(null), 4000)
  }

  const handleCancel = () => { setPendingChange(null); setReason(""); setReasonError(false) }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Manajemen Siswa</h1>
          <p className="text-sm text-slate-500 mt-1">Kelola data peserta pelatihan di seluruh program.</p>
        </div>
        {group !== "course" && (
          <div className="mt-4 md:mt-0 flex flex-wrap gap-2">
            {group === "bootcamp" ? (
              <Button asChild variant="outline">
                <Link href="/admin/students/import-bootcamp">Impor Peserta Bootcamp</Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="outline" className="border-slate-200 bg-white text-slate-700">
                  <Link href="/admin/students/import"><FileUp className="mr-2 h-4 w-4" /> Import CSV</Link>
                </Button>
                <Button variant="orange" className="font-bold shadow-sm" onClick={() => setIsAddSlideoverOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" /> Tambah Manual
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      <div role="group" aria-label="Kelompok siswa" className="flex flex-wrap items-center gap-2">
        {studentGroups.map(([value, label]) => (
          <Button
            key={value}
            type="button"
            aria-pressed={group === value}
            variant={group === value ? "default" : "outline"}
            className={value === "manual" ? "ml-auto h-11" : "h-11"}
            onClick={() => selectGroup(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      {/* Success Toast */}
      {successMsg && (
        <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg animate-in fade-in slide-in-from-top-2 duration-300">
          <CheckCircle className="h-4 w-4 shrink-0" />
          <p className="text-sm font-medium">{successMsg}</p>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-4 items-center justify-between card-clean p-4">
        <div className="relative w-full sm:w-96">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search className="h-4 w-4 text-slate-400" />
          </div>
          <Input 
            type="text" 
            placeholder="Cari nama, email, atau batch..." 
            className="pl-10 w-full" 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="flex items-center space-x-2 w-full sm:w-auto">
          <select 
            className="flex h-10 items-center justify-between rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy cursor-pointer hover:border-slate-400 text-e17-dark"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
          >
            <option value="">Semua Batch</option>
            {batches.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}
          </select>
          <select 
            className="flex h-10 items-center justify-between rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy cursor-pointer hover:border-slate-400 text-e17-dark"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Semua Status</option>
            {allStatuses.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 card-clean p-4">
        <div>
          <label htmlFor="export-month" className="block text-sm font-medium text-slate-700 mb-1">Bulan export</label>
          <Input id="export-month" type="month" aria-label="Bulan export" value={exportMonth} onChange={(e) => { setExportMonth(e.target.value); setExportMsg(null) }} />
        </div>
        <Button type="button" variant="outline" disabled={isLoading || loadFailed || privateFailed || isExporting || !exportMonth} onClick={handleExport}>Export Excel</Button>
        <p className="text-xs text-slate-500">Mengekspor semua peserta di kelompok ini yang mendaftar pada bulan terpilih; pencarian, batch, dan status tidak memengaruhi.</p>
        {privateFailed && <p role="status" className="w-full text-sm text-amber-700">Export dinonaktifkan karena biodata Bootcamp belum bisa dimuat. Muat ulang halaman.</p>}
        {exportMsg && <p role="status" className="w-full text-sm text-slate-700">{exportMsg}</p>}
      </div>

      {/* Data Table */}
      <div className="card-clean overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 bg-slate-50 uppercase border-b border-slate-200">
              <tr>
                <th className="px-6 py-4 font-semibold">Nama & Email</th>
                <th className="px-6 py-4 font-semibold">No. Telepon</th>
                <th className="px-6 py-4 font-semibold">Batch</th>
                <th className="px-6 py-4 font-semibold">Status Enrollment</th>
                <th className="px-6 py-4 font-semibold">Tgl Daftar</th>
                <th className="px-6 py-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-slate-500">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2 text-e17-navy" />
                    Memuat data siswa...
                  </td>
                </tr>
              ) : loadFailed ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-red-700">
                    <p role="alert">Gagal memuat data siswa. Muat ulang halaman untuk mencoba lagi.</p>
                  </td>
                </tr>
              ) : filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-slate-500">
                    {groupStudents.length === 0 ? "Belum ada siswa di kelompok ini." : "Tidak ada siswa yang sesuai dengan filter pencarian."}
                  </td>
                </tr>
              ) : (
                paginatedStudents.map((student) => (
                  <tr key={student.id} className="hover:bg-slate-50 transition-colors group cursor-pointer" onClick={() => setSelectedStudent(student)}>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 bg-slate-100 rounded-full flex items-center justify-center shrink-0 overflow-hidden">
                          {student.avatar_url ? (
                            <img src={student.avatar_url} alt={student.name} className="h-full w-full object-cover" />
                          ) : (
                            <UserCircle className="h-5 w-5 text-slate-400" />
                          )}
                        </div>
                        <div>
                          <div className="font-bold text-e17-dark group-hover:text-blue-600 transition-colors">{student.name}</div>
                          <div className="text-slate-500 text-xs">{student.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-slate-600">{student.phone}</td>
                    <td className="px-6 py-4 text-slate-600">{student.batch}</td>
                    <td className="px-6 py-4">{getStatusBadge(student.status)}</td>
                    <td className="px-6 py-4 text-slate-500">{student.joinedAt}</td>
                    <td className="px-6 py-4 text-right">
                        <div onClick={e => e.stopPropagation()}>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-8 w-8 text-slate-500 hover:text-e17-navy hover:bg-slate-100 mr-2" 
                            title="Kirim Email Atur Kata Sandi"
                            onClick={() => handleResendEmail(student.email)}
                            disabled={isResending === student.email}
                          >
                            {isResending === student.email ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-8 w-8 text-slate-500 hover:text-blue-600 hover:bg-blue-50 mr-2" 
                            title="Kelola Portofolio Publik"
                            onClick={() => {
                              if (student.userId && isStrictUuid(student.userId)) {
                                setPortfolioModerationTarget({
                                  id: student.id,
                                  userId: student.userId,
                                  name: student.name,
                                  email: student.email,
                                })
                              } else {
                                alert("Identitas akun siswa tidak valid untuk moderasi portofolio.")
                              }
                            }}
                          >
                            <UserCircle className="h-4 w-4" />
                          </Button>
                          <select
                            value={student.status}
                            onChange={(e) => handleStatusSelect(student, e.target.value)}
                            className="h-8 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-e17-navy cursor-pointer hover:border-slate-400"
                          >
                            {allStatuses.map(s => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {!isLoading && !loadFailed && filteredStudents.length > 0 && (
          <Pagination
            currentPage={currentPage}
            totalPages={Math.ceil(filteredStudents.length / itemsPerPage)}
            onPageChange={setCurrentPage}
            totalItems={filteredStudents.length}
            itemsPerPage={itemsPerPage}
          />
        )}
      </div>

      {/* ── Modal Konfirmasi Ubah Status (FR-30) ── */}
      {pendingChange && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md animate-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 bg-amber-100 rounded-full flex items-center justify-center">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                </div>
                <div>
                  <h3 className="font-bold text-e17-dark text-base">Konfirmasi Perubahan Status</h3>
                  <p className="text-xs text-slate-500">Tindakan ini akan tercatat dalam audit log sistem.</p>
                </div>
              </div>
              <button onClick={handleCancel} className="text-slate-400 hover:text-slate-600 transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-500 font-medium">Siswa</span>
                  <span className="font-bold text-e17-dark">{pendingChange.student.name}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-500 font-medium">Batch</span>
                  <span className="text-slate-700">{pendingChange.student.batch}</span>
                </div>
                <div className="flex items-center justify-between text-sm pt-2 border-t border-slate-200">
                  <span className="text-slate-500 font-medium">Dari Status</span>
                  {getStatusBadge(pendingChange.student.status)}
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-500 font-medium">Ke Status Baru</span>
                  {getStatusBadge(pendingChange.newStatus)}
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  Alasan / Keterangan <span className="text-red-500">*</span>
                  <span className="text-xs font-normal text-slate-400 ml-1">(wajib untuk keperluan audit)</span>
                </label>
                <textarea
                  rows={3}
                  value={reason}
                  onChange={(e) => { setReason(e.target.value); setReasonError(false) }}
                  placeholder={
                    pendingChange.newStatus === "Mengundurkan Diri"
                      ? "Contoh: Siswa mengundurkan diri karena alasan pribadi (konfirmasi via email tgl 1 Sep 2026)."
                      : "Jelaskan alasan perubahan status ini..."
                  }
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm resize-none focus:outline-none focus:ring-2 transition-colors ${
                    reasonError ? "border-red-400 focus:ring-red-400 bg-red-50" : "border-slate-300 focus:ring-e17-navy"
                  }`}
                />
                {reasonError && (
                  <p className="text-xs text-red-600 mt-1 font-medium">Alasan wajib diisi sebelum mengkonfirmasi perubahan.</p>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex gap-3 px-6 pb-6">
              <Button variant="outline" className="flex-1 border-slate-300 text-slate-700" onClick={handleCancel}>
                Batal
              </Button>
              <Button variant="orange" className="flex-1 font-bold shadow-sm" onClick={handleConfirm}>
                Konfirmasi Perubahan
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Kelola Portofolio ── */}
      <PortfolioModerationDialog
        isOpen={portfolioModerationTarget !== null}
        onClose={() => setPortfolioModerationTarget(null)}
        student={portfolioModerationTarget}
      />

      {/* Slideover Tambah Manual Siswa */}
      <AddStudentSlideover 
        isOpen={isAddSlideoverOpen}
        onClose={() => setIsAddSlideoverOpen(false)}
        batches={batches}
        onSuccess={() => {
          setSuccessMsg("Siswa berhasil ditambahkan dan didaftarkan ke kelas!")
          setTimeout(() => setSuccessMsg(null), 4000)
          fetchStudents()
        }}
      />

      {/* Slideover Detail Siswa */}
      <StudentDetailSlideover
        isOpen={selectedStudent !== null}
        onClose={() => setSelectedStudent(null)}
        student={selectedStudent && {
          ...selectedStudent,
          phone: pickValue(privateProfiles[selectedStudent.userId]?.phone, selectedStudent.phone),
          domicile: pickValue(privateProfiles[selectedStudent.userId]?.domicile, selectedStudent.domicile),
          institution: pickValue(privateProfiles[selectedStudent.userId]?.institution, selectedStudent.institution),
        }}
        currentStatus={pickValue(privateProfiles[selectedStudent?.userId ?? ""]?.current_status)}
        documents={selectedStudent?.group === "bootcamp" && !privateFailed ? privateDocs[selectedStudent.userId] ?? {} : null}
        privateFailed={privateFailed}
        onResendEmail={(email) => handleResendEmail(email)}
        onManagePortfolio={(studentObj) => {
          if (!studentObj || typeof studentObj.id !== 'string' || !studentObj.id) {
            alert("Identitas pendaftaran siswa tidak valid.")
            return
          }
          const matches = students.filter((s) => s.id === studentObj.id)
          if (matches.length !== 1) {
            alert("Identitas pendaftaran siswa tidak ditemukan atau ambigu untuk moderasi portofolio.")
            return
          }
          const matched = matches[0]
          if (!matched.userId || !isStrictUuid(matched.userId)) {
            alert("Identitas akun siswa tidak valid atau tidak ditemukan untuk moderasi portofolio.")
            return
          }
          setPortfolioModerationTarget({
            id: matched.id,
            userId: matched.userId,
            name: matched.name,
            email: matched.email,
          })
        }}
        isResending={isResending === selectedStudent?.email}
      />
    </div>
  )
}

