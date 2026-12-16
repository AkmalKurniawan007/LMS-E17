"use client"

import * as React from "react"
import { use } from "react"
import Link from "next/link"
import { ArrowLeft, Users, Calendar, Settings, FileUp, Plus, Edit, Loader2, Save, Award, Trash2, GripVertical, AlertCircle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import CertificateManager from "./certificate-manager"
import MentoringRegistration from "./mentoring-registration"
import { adminMeetingLinkUpdate, formatSessionDate, sessionDateToStorage, sessionDateToken } from "./session-schedule"
import { SessionLocation, SessionLocationFields } from "@/components/SessionLocation"
import { buildLocationPayload } from "@/lib/session-location"
import { Input } from "@/components/ui/input"
import { createClient } from "@/utils/supabase/client"
import { BATCH_KIND_LABELS, batchKindLabel, isBatchKind } from "@/lib/batch-kind"
import DatePicker from "react-datepicker"
import "react-datepicker/dist/react-datepicker.css"
import { id } from "date-fns/locale"
import { TIER_LABELS, ENROLLMENT_TIERS, isEnrollmentTier, type EnrollmentTier } from "@/lib/access-tier"
import { updateStudentTier } from "../tier-actions"
import { normalizeEnrollmentStatus } from "@/lib/enrollment-status"

// placement-lock-message:start
// Enrollments created by a package purchase are locked by the database guard (no unlock in this phase).
function placementLockedMessage(error: { message?: string } | null | undefined, fallback: string): string {
  const message = error?.message
  return typeof message === 'string' && /exact canonical placement authorization|placement cannot overwrite|immutable canonical placement|bound to canonical order|canonical checkout orders require explicit/i.test(message)
    ? 'Peserta ini terdaftar dari pembelian paket; perubahan status belum didukung.' : fallback
}
// placement-lock-message:end

export default function AdminBatchDetailPage({
  params,
}: {
  params: Promise<{ batchId: string }>
}) {
  const { batchId } = use(params)
  const supabase = createClient()
  const [activeTab, setActiveTab] = React.useState<"students" | "sessions" | "settings" | "certificates">("students")

  const [batchData, setBatchData] = React.useState<any>(null)
  const [batchKind, setBatchKind] = React.useState("")
  const [isSavingKind, setIsSavingKind] = React.useState(false)
  const [students, setStudents] = React.useState<any[]>([])
  const [sessions, setSessions] = React.useState<any[]>([])
  const [mentors, setMentors] = React.useState<any[]>([])
  const [resetBlocked, setResetBlocked] = React.useState(true)
  const [isLoading, setIsLoading] = React.useState(true)
  const [isSaving, setIsSaving] = React.useState(false)
  
  const [isAddManualOpen, setIsAddManualOpen] = React.useState(false)
  const [availableStudents, setAvailableStudents] = React.useState<any[]>([])
  const [selectedStudentIds, setSelectedStudentIds] = React.useState<string[]>([])
  const [selectedManualTier, setSelectedManualTier] = React.useState<EnrollmentTier | ''>('')
  const [searchQuery, setSearchQuery] = React.useState("")
  
  const [editingSessionId, setEditingSessionId] = React.useState<string | null>(null)
  const [sessionForm, setSessionForm] = React.useState({
    scheduledDate: "",
    start_time: "",
    end_time: "",
    session_type: "offline",
    meeting_link: "",
    location_type: "",
    location_name: "",
    location_maps_url: ""
  })

  const [editForm, setEditForm] = React.useState({
    name: "",
    start_date: "",
    end_date: "",
    mentor_id: ""
  })

  // State untuk Filter Tier & Ubah Tier (T6)
  const [tierFilter, setTierFilter] = React.useState<string>("all")
  const [isTierModalOpen, setIsTierModalOpen] = React.useState(false)
  const [studentToChangeTier, setStudentToChangeTier] = React.useState<any>(null)
  const [selectedTier, setSelectedTier] = React.useState<EnrollmentTier | ''>('')
  const [isUpdatingTier, setIsUpdatingTier] = React.useState(false)

  React.useEffect(() => {
    fetchData()
  }, [batchId])

  // Fail closed: any child row or any query error counts as "has data".
  const sessionsHaveChildren = async (ids: string[]) => {
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      const results = await Promise.all(['materials', 'tasks', 'quizzes', 'attendances', 'attendance_tokens', 'session_unlocks'].map(
        table => supabase.from(table).select('id').in('session_id', chunk).limit(1)
      ))
      if (results.some(({ data, error }) => error || !data || data.length > 0)) return true
    }
    return false
  }

  const fetchData = async () => {
    setIsLoading(true)
    
    // Query independen dijalankan bersamaan
    const [{ data: batch }, { data: enrolls }, { data: sessData }, { data: mentorsList }] = await Promise.all([
    supabase
      .from('batches')
      .select(`
        id, name, batch_kind, start_date, end_date, program_id, certificate_template_url,
        programs ( name ),
        batch_mentors ( mentor_id, users ( full_name ) )
      `)
      .eq('id', batchId)
      .single(),
    supabase
      .from('enrollments')
      .select(`
        id, created_at, status, tier,
        users ( id, full_name, email )
      `)
      .eq('batch_id', batchId)
      .order('created_at', { ascending: false }),
    supabase
      .from('sessions')
      .select('*')
      .eq('batch_id', batchId)
      .order('order_number', { ascending: true }),
    supabase
      .from('users')
      .select('id, full_name')
      .eq('role', 'mentor'),
    ])

    if (batch) {
      let status = "Akan Datang"
      const today = new Date().toISOString().split('T')[0]
      if (batch.start_date <= today && (!batch.end_date || batch.end_date >= today)) {
        status = "Berjalan"
      } else if (batch.end_date && batch.end_date < today) {
        status = "Selesai"
      }

      setBatchData({
        ...batch,
        program: (batch.programs as any)?.name || "-",
        mentor: (batch.batch_mentors as any)?.[0]?.users?.full_name || "Belum Ada",
        status
      })
      setBatchKind(batch.batch_kind ?? "")
      setEditForm({
        name: batch.name,
        start_date: batch.start_date,
        end_date: batch.end_date || "",
        mentor_id: (batch.batch_mentors as any)?.[0]?.mentor_id || ""
      })
    }

    // Students (T6: include tier)
    if (enrolls) {
      setStudents(enrolls.map((enr: any) => ({
        id: enr.id,
        user_id: enr.users?.id,
        name: enr.users?.full_name || "Siswa",
        email: enr.users?.email || "-",
        phone: "-",
        status: enr.status,
        tier: isEnrollmentTier(enr.tier) ? enr.tier : null,
        joinedAt: new Date(enr.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
      })))
    }

    if (mentorsList) setMentors(mentorsList)
    if (sessData) {
      setSessions(sessData)
      setResetBlocked(await sessionsHaveChildren(sessData.map((s: any) => s.id)))
    }

    setIsLoading(false)
  }

  const handleSaveKind = async () => {
    if (batchData.id !== batchId || (batchKind !== "" && !isBatchKind(batchKind))) {
      alert("Gagal menyimpan jenis batch. Periksa kembali pilihan Anda.")
      return
    }
    const batch_kind = batchKind || null
    setIsSavingKind(true)
    try {
      const { data, error } = await supabase.from('batches')
        .update({ batch_kind })
        .eq('id', batchId)
        .select('id,batch_kind')
        .maybeSingle()
      if (error || !data || data.id !== batchId || data.batch_kind !== batch_kind) {
        alert("Gagal menyimpan jenis batch. Silakan muat ulang halaman.")
        return
      }
      setBatchData({ ...batchData, batch_kind })
      alert("Jenis batch berhasil disimpan.")
    } catch {
      alert("Gagal menyimpan jenis batch. Silakan muat ulang halaman.")
    } finally {
      setIsSavingKind(false)
    }
  }

  const handleUpdateBatch = async () => {
    setIsSaving(true)
    const { error } = await supabase
      .from('batches')
      .update({
        name: editForm.name,
        start_date: editForm.start_date,
        end_date: editForm.end_date || null
      })
      .eq('id', batchId)

    if (error) {
      alert("Gagal update batch: " + error.message)
    } else {
      if (editForm.mentor_id) {
        await supabase.from('batch_mentors').delete().eq('batch_id', batchId)
        await supabase.from('batch_mentors').insert({
          batch_id: batchId,
          mentor_id: editForm.mentor_id
        })
      }
      alert("Pengaturan batch berhasil disimpan!")
      fetchData()
    }
    setIsSaving(false)
  }

  const handleUpdateSession = async (sessionId: string, previousMeetingLink: string | null) => {
    const loc = buildLocationPayload(sessionForm.session_type, sessionForm)
    if (!loc.ok) { alert(loc.error); return }
    setIsSaving(true)
    const { error } = await supabase
      .from('sessions')
      .update({
        scheduled_at: sessionDateToStorage(sessionForm.scheduledDate),
        start_time: sessionForm.start_time || null,
        end_time: sessionForm.end_time || null,
        session_type: sessionForm.session_type,
        ...loc.payload,
        ...adminMeetingLinkUpdate(previousMeetingLink, sessionForm.meeting_link)
      })
      .eq('id', sessionId)
      
    if (error) {
      alert("Gagal memperbarui sesi: " + error.message)
    } else {
      setEditingSessionId(null)
      fetchData()
    }
    setIsSaving(false)
  }

  const handleApproveLink = async (sessionId: string, status: string) => {
    const { error } = await supabase
      .from('sessions')
      .update({ meeting_link_status: status })
      .eq('id', sessionId)
      
    if (error) alert("Gagal update status: " + error.message)
    else fetchData()
  }

  const handleGenerateSessions = async () => {
    if (!confirm("Generate sesi berdasarkan kurikulum program?")) return
    setIsSaving(true)
    
    // 1. Fetch program sessions
    const { data: progSess } = await supabase
      .from('program_sessions')
      .select('*')
      .eq('program_id', batchData?.program_id || null)
      .order('order_number', { ascending: true })
      
    if (!progSess || progSess.length === 0) {
      alert("Program ini belum memiliki sesi kurikulum (program_sessions kosong).")
      setIsSaving(false)
      return
    }

    // 2. Fetch associated videos from marketing curriculum or program template
    let videoMap = new Map<number, string>()
    try {
      progSess.forEach((ps: any) => {
        if (ps.video_url) videoMap.set(ps.order_number, ps.video_url)
      })
      const { data: mp } = await supabase
        .from('marketing_programs')
        .select('id')
        .eq('lms_program_id', batchData?.program_id || null)
        .maybeSingle()

      if (mp) {
        const { data: mCurrs } = await supabase
          .from('marketing_program_curriculum')
          .select('sort_order, video_url')
          .eq('program_id', mp.id)
          .not('video_url', 'is', null)

        mCurrs?.forEach((c: any) => {
          if (c.video_url && !videoMap.has(c.sort_order)) {
            videoMap.set(c.sort_order, c.video_url)
          }
        })
      }
    } catch (vidErr) {
      console.warn("Video mapping lookup warning:", vidErr)
    }

    // 3. Insert into sessions
    const newSessions = progSess.map(ps => ({
      batch_id: batchId,
      order_number: ps.order_number,
      title: ps.title,
      description: ps.description,
      format: ps.format
    }))

    const { data: insertedSessions, error } = await supabase.from('sessions').insert(newSessions).select('id, order_number, title')
    if (error) {
      alert("Gagal generate sesi: " + error.message)
    } else {
      // 4. Auto-populate materials from curriculum videos if available
      if (insertedSessions && insertedSessions.length > 0 && videoMap.size > 0) {
        try {
          const autoMaterials = insertedSessions
            .filter(s => videoMap.has(s.order_number))
            .map(s => ({
              session_id: s.id,
              title: `Video Pembelajaran: ${s.title}`,
              type: 'video',
              content_url: videoMap.get(s.order_number)!,
              order_number: 1
            }))

          if (autoMaterials.length > 0) {
            await supabase.from('materials').insert(autoMaterials)
          }
        } catch (matErr) {
          console.warn("Auto-insert materials warning:", matErr)
        }
      }
      fetchData()
    }
    setIsSaving(false)
  }

  const handleResetSessions = async () => {
    if (resetBlocked) return
    const typed = window.prompt(`Jadwal, lokasi, dan link meeting semua sesi saat ini akan diganti dengan kurikulum program. Ketik nama batch persis ("${batchData?.name}") untuk melanjutkan:`)
    if (typed === null || typed.trim() !== batchData?.name) return
    setIsSaving(true)

    // Cek ulang tepat sebelum hapus (data di layar bisa sudah usang)
    if (await sessionsHaveChildren(sessions.map((s: any) => s.id))) {
      alert("Reset dibatalkan: batch sudah berisi materi/tugas/quiz/absensi. Tidak ada data yang dihapus.")
      await fetchData()
      setIsSaving(false)
      return
    }

    // 1. Hapus semua sesi saat ini
    const { error: deleteErr } = await supabase.from('sessions').delete().eq('batch_id', batchId)
    if (deleteErr) {
       alert(deleteErr.code === '23503' || /foreign key/i.test(deleteErr.message || '')
         ? "Reset dibatalkan: batch sudah berisi materi/tugas/quiz/absensi. Tidak ada data yang dihapus."
         : "Gagal mereset sesi. Silakan coba lagi.")
       await fetchData()
       setIsSaving(false)
       return
    }

    // 2. Fetch program sessions
    const { data: progSess } = await supabase
      .from('program_sessions')
      .select('*')
      .eq('program_id', batchData?.program_id || null)
      .order('order_number', { ascending: true })
      
    if (!progSess || progSess.length === 0) {
      alert("Program ini belum memiliki sesi kurikulum. Sesi lama telah terhapus.")
      fetchData()
      setIsSaving(false)
      return
    }

    // 3. Fetch associated videos
    let videoMap = new Map<number, string>()
    try {
      progSess.forEach((ps: any) => {
        if (ps.video_url) videoMap.set(ps.order_number, ps.video_url)
      })
      const { data: mp } = await supabase
        .from('marketing_programs')
        .select('id')
        .eq('lms_program_id', batchData?.program_id || null)
        .maybeSingle()

      if (mp) {
        const { data: mCurrs } = await supabase
          .from('marketing_program_curriculum')
          .select('sort_order, video_url')
          .eq('program_id', mp.id)
          .not('video_url', 'is', null)

        mCurrs?.forEach((c: any) => {
          if (c.video_url && !videoMap.has(c.sort_order)) {
            videoMap.set(c.sort_order, c.video_url)
          }
        })
      }
    } catch (vidErr) {
      console.warn("Video mapping lookup warning:", vidErr)
    }

    // 4. Insert into sessions
    const newSessions = progSess.map(ps => ({
      batch_id: batchId,
      order_number: ps.order_number,
      title: ps.title,
      description: ps.description,
      format: ps.format
    }))

    const { data: insertedSessions, error } = await supabase.from('sessions').insert(newSessions).select('id, order_number, title')
    if (error) {
      alert("Gagal generate sesi baru: " + error.message)
    } else {
      // 5. Auto-populate materials
      if (insertedSessions && insertedSessions.length > 0 && videoMap.size > 0) {
        try {
          const autoMaterials = insertedSessions
            .filter(s => videoMap.has(s.order_number))
            .map(s => ({
              session_id: s.id,
              title: `Video Pembelajaran: ${s.title}`,
              type: 'video',
              content_url: videoMap.get(s.order_number)!,
              order_number: 1
            }))

          if (autoMaterials.length > 0) {
            await supabase.from('materials').insert(autoMaterials)
          }
        } catch (matErr) {
          console.warn("Auto-insert materials warning:", matErr)
        }
      }
      alert("Sesi berhasil di-reset dan disinkronkan dengan Program beserta video materi.")
      fetchData()
    }
    setIsSaving(false)
  }

  const handleRemoveStudent = async (enrollId: string, studentName: string) => {
    if (!confirm(`Keluarkan ${studentName} dari batch ini?`)) return
    const { error } = await supabase
      .from('enrollments')
      .update({ status: 'mengundurkan_diri' })
      .eq('id', enrollId)
      
    if (error) alert(placementLockedMessage(error, "Gagal mengeluarkan siswa: " + error.message))
    else {
      alert("Siswa berhasil dikeluarkan.")
      fetchData()
    }
  }

  const handleOpenAddManual = async () => {
    setIsAddManualOpen(true)
    setSelectedManualTier('')
    setSelectedStudentIds([])
    setSearchQuery("")
    const { data: allSiswa } = await supabase
      .from('users')
      .select('id, full_name, email')
      .eq('role', 'siswa')
      
    if (allSiswa) {
      const enrolledIds = students.map(s => s.user_id)
      setAvailableStudents(allSiswa.filter(s => !enrolledIds.includes(s.id)))
    }
  }

  const handleAddManualSubmit = async () => {
    if (selectedStudentIds.length === 0) return alert("Pilih minimal satu siswa terlebih dahulu")
    if (!isEnrollmentTier(selectedManualTier)) return alert("Pilih paket kelas terlebih dahulu")
    setIsSaving(true)

    const enrollmentsToInsert = selectedStudentIds.map(id => ({
        user_id: id,
        batch_id: batchId,
        status: 'aktif',
        tier: selectedManualTier,
        enrollment_source: 'manual_admin'
    }))
    
    const { error } = await supabase
      .from('enrollments')
      .insert(enrollmentsToInsert)
      
    if (error) {
      alert("Gagal menambahkan siswa: " + error.message)
    } else {
      alert(`${selectedStudentIds.length} siswa berhasil ditambahkan ke batch!`)
      setIsAddManualOpen(false)
      setSelectedStudentIds([])
      setSearchQuery("")
      fetchData()
    }
    setIsSaving(false)
  }

  const handleOpenTierModal = (student: any) => {
    setStudentToChangeTier(student)
    const current = isEnrollmentTier(student.tier) ? student.tier : ''
    setSelectedTier(current)
    setIsTierModalOpen(true)
  }

  const handleConfirmTierChange = async () => {
    if (!studentToChangeTier) return
    if (!isEnrollmentTier(selectedTier)) return alert("Pilih tier enrollment secara eksplisit")
    setIsUpdatingTier(true)
    try {
      const res = await updateStudentTier(studentToChangeTier.id, selectedTier)
      if (!res.success) {
        alert(res.error || 'Gagal mengubah tier siswa')
      } else {
        alert(`Tier siswa ${studentToChangeTier.name} berhasil diubah ke ${TIER_LABELS[selectedTier] || selectedTier}.`)
        setIsTierModalOpen(false)
        setStudentToChangeTier(null)
        await fetchData()
      }
    } catch (err: any) {
      alert('Terjadi kesalahan: ' + err.message)
    } finally {
      setIsUpdatingTier(false)
    }
  }

  const filteredStudents = React.useMemo(() => {
    if (tierFilter === "all") return students
    if (tierFilter === "unverified") return students.filter(s => !isEnrollmentTier(s.tier))
    return students.filter(s => s.tier === tierFilter)
  }, [students, tierFilter])

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-32">
        <Loader2 className="h-8 w-8 animate-spin text-e17-navy mb-4" />
        <p className="text-slate-500 font-medium">Memuat data batch...</p>
      </div>
    )
  }

  if (!batchData) {
    return (
      <div className="flex flex-col items-center justify-center py-32">
        <h2 className="text-xl font-bold text-slate-700">Batch Tidak Ditemukan</h2>
        <Link href="/admin/batches" className="text-e17-navy hover:underline mt-2">Kembali ke daftar batch</Link>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-8">
      {/* Header */}
      <div className="flex items-center space-x-4 border-b border-slate-200 pb-5">
        <Link href="/admin/batches">
          <Button variant="ghost" size="icon" className="shrink-0 bg-white border border-slate-200 hover:bg-slate-50">
            <ArrowLeft className="h-4 w-4 text-slate-700" />
          </Button>
        </Link>
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-bold tracking-tight text-e17-dark">{batchData.name}</h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              {batchData.status}
            </span>
          </div>
          <p className="text-sm text-slate-500">Program: {batchData.program} • Mentor: {batchData.mentor}</p>
        </div>
      </div>

      <MentoringRegistration key={batchId} batchId={batchId} />

      {/* Tabs */}
      <div className="border-b border-slate-200">
        <nav className="-mb-px flex space-x-8" aria-label="Tabs">
          <button
            onClick={() => setActiveTab("students")}
            className={`whitespace-nowrap flex items-center py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === "students"
                ? "border-e17-navy text-e17-navy font-bold"
                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
            }`}
          >
            <Users className={`mr-2 h-5 w-5 ${activeTab === "students" ? "text-e17-navy" : ""}`} />
            Siswa Terdaftar ({students.length})
          </button>
          <button
            onClick={() => setActiveTab("sessions")}
            className={`whitespace-nowrap flex items-center py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === "sessions"
                ? "border-e17-navy text-e17-navy font-bold"
                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
            }`}
          >
            <Calendar className={`mr-2 h-5 w-5 ${activeTab === "sessions" ? "text-e17-navy" : ""}`} />
            Jadwal Sesi
          </button>
          <button
            onClick={() => setActiveTab("settings")}
            className={`whitespace-nowrap flex items-center py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === "settings"
                ? "border-e17-navy text-e17-navy font-bold"
                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
            }`}
          >
            <Settings className={`mr-2 h-5 w-5 ${activeTab === "settings" ? "text-e17-navy" : ""}`} />
            Pengaturan Batch
          </button>
          <button
            onClick={() => setActiveTab("certificates")}
            className={`whitespace-nowrap flex items-center py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
              activeTab === "certificates"
                ? "border-e17-navy text-e17-navy font-bold"
                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
            }`}
          >
            <Award className={`mr-2 h-5 w-5 ${activeTab === "certificates" ? "text-e17-navy" : ""}`} />
            Sertifikat
          </button>
        </nav>
      </div>

      <div className="card-clean overflow-hidden">
        
        {/* TAB 1: STUDENTS */}
        {activeTab === "students" && (
          <div className="p-0">
             <div className="p-6 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-e17-dark">Daftar Siswa</h2>
                <p className="text-sm text-slate-500">Kelola siswa dan tier paket belajar pada batch ini.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                {/* T6: Filter dropdown tier */}
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-600">Filter Tier:</span>
                  <select
                    value={tierFilter}
                    onChange={(e) => setTierFilter(e.target.value)}
                    className="h-9 text-xs rounded-lg border border-slate-200 bg-white px-3 py-1 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-e17-navy"
                  >
                    <option value="all">Semua ({students.length})</option>
                    <option value="unverified">Belum diverifikasi ({students.filter(s => !isEnrollmentTier(s.tier)).length})</option>
                    <option value="expert">Mentoring Plus ({students.filter(s => s.tier === 'expert').length})</option>
                    <option value="complete">Pro Bootcamp ({students.filter(s => s.tier === 'complete').length})</option>
                    <option value="bootcamp">Bootcamp ({students.filter(s => s.tier === 'bootcamp').length})</option>
                  </select>
                </div>

                <Link href="/admin/students/import">
                  <Button variant="outline" className="border-slate-200 bg-white text-slate-700 h-9 text-xs">
                    <FileUp className="h-4 w-4 mr-2" /> Import CSV
                  </Button>
                </Link>
                <Button variant="orange" className="font-bold shadow-sm h-9 text-xs" onClick={handleOpenAddManual}>
                  <Plus className="h-4 w-4 mr-2" /> Tambah Manual
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 bg-white uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-4 font-semibold">Nama Lengkap</th>
                    <th className="px-6 py-4 font-semibold">Email</th>
                    <th className="px-6 py-4 font-semibold">Tier Paket</th>
                    <th className="px-6 py-4 font-semibold">No. HP</th>
                    <th className="px-6 py-4 font-semibold">Tgl Daftar</th>
                    <th className="px-6 py-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-slate-500">
                        {students.length === 0 
                          ? "Belum ada siswa yang terdaftar di batch ini." 
                          : "Tidak ada siswa yang sesuai dengan filter tier yang dipilih."}
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((student) => (
                      <tr key={student.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-6 py-4">
                          <div className="font-bold text-e17-dark">{student.name}</div>
                          {normalizeEnrollmentStatus(student.status) === 'mengundurkan_diri' && (
                            <span className="text-[10px] font-bold text-red-500 uppercase">Mengundurkan Diri</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-slate-500">{student.email}</td>
                        {/* T6: Badge Tier */}
                        <td className="px-6 py-4">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            !isEnrollmentTier(student.tier)
                              ? 'bg-slate-100 text-slate-700 border border-slate-300'
                              : student.tier === 'expert'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : student.tier === 'complete'
                              ? 'bg-blue-50 text-blue-800 border border-blue-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}>
                            {isEnrollmentTier(student.tier) ? TIER_LABELS[student.tier as EnrollmentTier] : 'Belum diverifikasi'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-slate-500">{student.phone}</td>
                        <td className="px-6 py-4 text-slate-500">{student.joinedAt}</td>
                        {/* T6: Tombol Ubah Tier & Keluarkan */}
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button 
                              variant="outline" 
                              size="sm" 
                              className="h-8 text-xs font-semibold text-slate-700 border-slate-200 hover:bg-slate-100"
                              onClick={() => handleOpenTierModal(student)}
                              disabled={normalizeEnrollmentStatus(student.status) === 'mengundurkan_diri'}
                            >
                              {isEnrollmentTier(student.tier) ? 'Ubah Tier' : 'Verifikasi Tier'}
                            </Button>
                            <Button 
                              variant="ghost" 
                              size="sm" 
                              className="h-8 text-xs text-red-500 hover:bg-red-50 hover:text-red-600"
                              onClick={() => handleRemoveStudent(student.id, student.name)}
                              disabled={normalizeEnrollmentStatus(student.status) === 'mengundurkan_diri'}
                            >
                              Keluarkan
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Modal Tambah Manual */}
            {isAddManualOpen && (
              <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
                  <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                    <h3 className="font-bold text-lg text-e17-dark">Tambah Siswa Manual</h3>
                    <button onClick={() => setIsAddManualOpen(false)} className="text-slate-400 hover:text-slate-600">
                      X
                    </button>
                  </div>
                  <div className="p-6 space-y-4">
                    <div>
                      <label htmlFor="batch-manual-tier" className="block text-sm font-semibold text-slate-700 mb-2">Paket Kelas (wajib)</label>
                      <select id="batch-manual-tier" value={selectedManualTier} aria-describedby="batch-manual-tier-help"
                        onChange={e => { const tier = e.target.value; setSelectedManualTier(isEnrollmentTier(tier) ? tier : '') }}
                        className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
                        <option value="" disabled>-- Pilih paket kelas --</option>
                        {ENROLLMENT_TIERS.map(tier => <option key={tier} value={tier}>{TIER_LABELS[tier]}</option>)}
                      </select>
                      <p id="batch-manual-tier-help" className="text-xs text-slate-500 mt-1">Berlaku untuk semua siswa yang dipilih. Pembeli Paket 2/3 yang sudah lunas ditempatkan otomatis saat batch yang sesuai menerima pendaftaran, bukan melalui menu ini.</p>
                    </div>
                    <div>
                      <div className="flex justify-between items-center mb-2">
                        <label className="block text-sm font-semibold text-slate-700">Pilih Siswa</label>
                        <span className="text-xs font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full">{selectedStudentIds.length} terpilih</span>
                      </div>
                      
                      <div className="mb-3">
                        <Input 
                          placeholder="Cari nama atau email..." 
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          className="h-9 text-sm"
                        />
                      </div>
                      
                      <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50/50">
                        {availableStudents
                          .filter(s => s.full_name.toLowerCase().includes(searchQuery.toLowerCase()) || s.email.toLowerCase().includes(searchQuery.toLowerCase()))
                          .map(s => (
                          <label key={s.id} className="flex items-center space-x-3 p-2 hover:bg-slate-100 rounded-md cursor-pointer border border-transparent hover:border-slate-200 transition-colors">
                            <input 
                              type="checkbox"
                              checked={selectedStudentIds.includes(s.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedStudentIds([...selectedStudentIds, s.id])
                                } else {
                                  setSelectedStudentIds(selectedStudentIds.filter(id => id !== s.id))
                                }
                              }}
                              className="h-4 w-4 rounded border-slate-300 text-e17-navy focus:ring-e17-navy"
                            />
                            <div>
                               <span className="block text-sm font-semibold text-slate-800">{s.full_name}</span>
                               <span className="block text-xs text-slate-500">{s.email}</span>
                            </div>
                          </label>
                        ))}
                        {availableStudents.length === 0 && (
                          <p className="text-xs text-rose-500 p-2 text-center font-medium">Tidak ada siswa yang tersedia (Semua siswa sudah masuk batch ini).</p>
                        )}
                        {availableStudents.length > 0 && availableStudents.filter(s => s.full_name.toLowerCase().includes(searchQuery.toLowerCase()) || s.email.toLowerCase().includes(searchQuery.toLowerCase())).length === 0 && (
                          <p className="text-xs text-slate-500 p-2 text-center font-medium">Tidak ada siswa yang cocok dengan pencarian.</p>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="p-6 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setIsAddManualOpen(false)}>Batal</Button>
                    <Button className="bg-e17-navy hover:bg-slate-800 text-white" onClick={handleAddManualSubmit} disabled={isSaving || selectedStudentIds.length === 0 || !isEnrollmentTier(selectedManualTier)}>
                      {isSaving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                      Tambahkan
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* T6: Modal Dialog Konfirmasi Ubah Tier */}
            {isTierModalOpen && studentToChangeTier && (
              <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
                  <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                    <div>
                      <h3 className="font-bold text-lg text-e17-dark">Ubah Tier Siswa</h3>
                      <p className="text-xs text-slate-500 mt-0.5">{studentToChangeTier.name} ({studentToChangeTier.email})</p>
                    </div>
                    <button 
                      onClick={() => { setIsTierModalOpen(false); setStudentToChangeTier(null); }} 
                      className="text-slate-400 hover:text-slate-600 font-bold"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="p-6 space-y-5">
                    {/* Visual Perubahan Tier Lama -> Baru */}
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 flex items-center justify-between">
                      <div className="text-center flex-1">
                        <span className="text-[11px] font-semibold text-slate-400 block mb-1">Tier Saat Ini</span>
                        <span className="inline-block px-2.5 py-1 rounded-md text-xs font-bold bg-slate-200 text-slate-800">
                          {isEnrollmentTier(studentToChangeTier.tier) ? TIER_LABELS[studentToChangeTier.tier as EnrollmentTier] : 'Belum diverifikasi'}
                        </span>
                      </div>
                      <div className="px-2 text-slate-400 font-black">→</div>
                      <div className="text-center flex-1">
                        <span className="text-[11px] font-semibold text-slate-400 block mb-1">Tier Baru</span>
                        <span className="inline-block px-2.5 py-1 rounded-md text-xs font-bold bg-e17-navy text-white">
                          {isEnrollmentTier(selectedTier) ? TIER_LABELS[selectedTier] : 'Pilih tier'}
                        </span>
                      </div>
                    </div>

                    {/* Radio Options */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                        Pilih Tier Tujuan
                      </label>
                      <div className="space-y-2">
                        {[
                          { value: 'expert' as const, label: TIER_LABELS.expert, desc: 'Akses materi video & live class' },
                          { value: 'complete' as const, label: TIER_LABELS.complete, desc: 'Akses video, live class, dan sertifikasi BNSP' },
                          { value: 'bootcamp' as const, label: TIER_LABELS.bootcamp, desc: 'Akses penuh seluruh fasilitas bootcamp' },
                        ].map((opt) => (
                          <label
                            key={opt.value}
                            className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                              selectedTier === opt.value
                                ? 'border-e17-navy bg-slate-50 ring-1 ring-e17-navy'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <input
                              type="radio"
                              name="targetTier"
                              value={opt.value}
                              checked={selectedTier === opt.value}
                              onChange={() => setSelectedTier(opt.value)}
                              className="mt-0.5 h-4 w-4 text-e17-navy focus:ring-e17-navy border-slate-300"
                            />
                            <div className="flex-1">
                              <span className="block text-sm font-bold text-slate-800">{opt.label}</span>
                              <span className="block text-xs text-slate-500">{opt.desc}</span>
                            </div>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Disclaimer Audit */}
                    <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-lg text-xs text-amber-900 leading-relaxed">
                      <strong>Catatan:</strong> Perubahan ini akan dicatat ke dalam audit logs. Riwayat nilai, absensi, dan progres kuis/tugas siswa tidak akan diubah atau dihapus.
                    </div>
                  </div>

                  <div className="p-6 border-t border-slate-100 bg-slate-50 flex justify-end gap-2">
                    <Button 
                      variant="outline" 
                      onClick={() => { setIsTierModalOpen(false); setStudentToChangeTier(null); }}
                      disabled={isUpdatingTier}
                    >
                      Batal
                    </Button>
                    <Button 
                      className="bg-e17-navy hover:bg-slate-800 text-white font-bold" 
                      onClick={handleConfirmTierChange} 
                      disabled={isUpdatingTier || !isEnrollmentTier(selectedTier) || selectedTier === studentToChangeTier.tier}
                    >
                      {isUpdatingTier && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                      Simpan Perubahan
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: SESSIONS */}
        {activeTab === "sessions" && (
          <div className="p-0">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-e17-dark">Jadwal Sesi</h2>
                <p className="text-sm text-slate-500">Sesi yang akan dipelajari dalam batch ini. Biasanya di-copy dari program.</p>
              </div>
              {sessions.length > 0 && (
                <Button 
                   variant="outline" 
                   onClick={handleResetSessions}
                   disabled={isSaving || resetBlocked}
                   className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                >
                   {isSaving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
                   Reset & Sinkronkan
                </Button>
              )}
              {sessions.length > 0 && resetBlocked && (
                <p className="text-xs text-slate-500">Reset tidak tersedia karena batch sudah berisi materi/tugas/quiz/absensi.</p>
              )}
            </div>
            <div className="p-6 space-y-3 bg-slate-50 min-h-[300px]">
              {sessions.length === 0 ? (
                <div className="text-center py-12">
                  <Calendar className="h-12 w-12 text-slate-300 mx-auto mb-3" />
                  <h3 className="text-lg font-bold text-slate-700">Belum Ada Sesi</h3>
                  <p className="text-sm text-slate-500 mb-4">Sesi belum digenerate untuk batch ini.</p>
                  <Button onClick={handleGenerateSessions} disabled={isSaving} className="bg-e17-navy hover:bg-slate-800 text-white font-bold">
                    {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Calendar className="h-4 w-4 mr-2" />}
                    Generate Sesi dari Program
                  </Button>
                </div>
              ) : (
                sessions.map((session, idx) => (
                  <div key={session.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex gap-4">
                    <div className="flex-shrink-0 w-12 h-12 bg-slate-100 rounded-lg flex items-center justify-center font-bold text-slate-400">
                      {idx + 1}
                    </div>
                    <div className="flex-1">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="font-bold text-slate-800">{session.title}</h4>
                          <p className="text-sm text-slate-500 mb-2">{session.description || "Tidak ada deskripsi"}</p>
                        </div>
                        {editingSessionId !== session.id && (
                          <div className="flex gap-2">
                            <Link href={`/admin/batches/${batchId}/sessions/${session.id}`}>
                              <Button variant="outline" size="sm" className="h-8">
                                Kelola Detail
                              </Button>
                            </Link>
                            <Button variant="ghost" size="sm" onClick={() => {
                               setEditingSessionId(session.id);
                               setSessionForm({
                                 scheduledDate: sessionDateToken(session.scheduled_at),
                                 start_time: session.start_time || "",
                                 end_time: session.end_time || "",
                                 session_type: session.session_type || 'offline',
                                 meeting_link: session.meeting_link || "",
                                 location_type: session.location_type || "",
                                 location_name: session.location_name || "",
                                 location_maps_url: session.location_maps_url || ""
                               })
                            }}>
                               <Edit className="h-4 w-4 text-slate-500" />
                            </Button>
                          </div>
                        )}
                      </div>

                      {editingSessionId === session.id ? (
                        <div className="bg-slate-50 p-4 rounded-lg mt-2 border border-slate-200 space-y-4">
                           <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                             <div className="lg:col-span-2 relative">
                               <label className="text-xs font-semibold text-slate-600 block mb-1">Tanggal Sesi</label>
                               <div className="custom-datepicker-wrapper">
                                 <DatePicker
                                   selected={sessionForm.scheduledDate ? new Date(`${sessionForm.scheduledDate}T00:00:00`) : null}
                                   onChange={(date: Date | null) => {
                                     // DatePicker uses the browser's local calendar; keep its day, not its instant.
                                     const scheduledDate = date ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : ""
                                     setSessionForm({ ...sessionForm, scheduledDate })
                                   }}
                                   dateFormat="dd MMMM yyyy"
                                   locale={id}
                                   placeholderText="Pilih Tanggal Sesi"
                                   className="flex h-8 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-slate-950"
                                   wrapperClassName="w-full"
                                   showPopperArrow={false}
                                 />
                               </div>
                             </div>
                             <div>
                               <label className="text-xs font-semibold text-slate-600 block mb-1">Jam Mulai</label>
                               <Input type="time" value={sessionForm.start_time} onChange={(e) => setSessionForm({...sessionForm, start_time: e.target.value})} className="h-8 text-sm" />
                             </div>
                             <div>
                               <label className="text-xs font-semibold text-slate-600 block mb-1">Jam Selesai</label>
                               <Input type="time" value={sessionForm.end_time} onChange={(e) => setSessionForm({...sessionForm, end_time: e.target.value})} className="h-8 text-sm" />
                             </div>
                             <div className="sm:col-span-2 lg:col-span-4">
                               <label className="text-xs font-semibold text-slate-600 block mb-1">Tipe Sesi</label>
                               <select className="w-full border-slate-300 rounded-md text-sm h-8 px-2" value={sessionForm.session_type} onChange={(e) => setSessionForm({...sessionForm, session_type: e.target.value})}>
                                 <option value="offline">Tatap Muka (Offline)</option>
                                 <option value="online">Daring (Online)</option>
                               </select>
                             </div>
                           </div>
                           {sessionForm.session_type === 'offline' && (
                             <SessionLocationFields form={sessionForm} onChange={setSessionForm} />
                           )}
                           {sessionForm.session_type === 'online' && (
                             <div>
                               <label className="text-xs font-semibold text-slate-600 block mb-1">Link Pertemuan (Zoom/Meet)</label>
                               <Input value={sessionForm.meeting_link} onChange={(e) => setSessionForm({...sessionForm, meeting_link: e.target.value})} placeholder="https://..." className="h-8 text-sm" />
                               <p className="text-[10px] text-slate-500 mt-1">Kosongkan jika mentor yang akan menyediakan link ini.</p>
                             </div>
                           )}
                           <div className="flex gap-2 justify-end mt-2">
                             <Button variant="outline" size="sm" onClick={() => setEditingSessionId(null)}>Batal</Button>
                             <Button size="sm" onClick={() => handleUpdateSession(session.id, session.meeting_link)} disabled={isSaving}>{isSaving ? 'Menyimpan...' : 'Simpan'}</Button>
                           </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2 mt-1">
                          {/* Badge Status */}
                          {session.status === 'ongoing' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-green-100 text-green-700 uppercase">
                              <span className="w-1.5 h-1.5 rounded-full bg-green-500 mr-1.5 animate-pulse"></span>
                              Sedang Berjalan
                            </span>
                          ) : session.status === 'completed' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700 uppercase">
                              Selesai
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700 uppercase">
                              Belum Mulai
                            </span>
                          )}

                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600">
                            {formatSessionDate(session.scheduled_at, { dateStyle: 'medium' }) || 'Belum Dijadwalkan'}
                            {(session.start_time || session.end_time) && ` • ${session.start_time || '??:??'} - ${session.end_time || '??:??'}`}
                          </span>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium ${session.session_type === 'online' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'}`}>
                            {session.session_type === 'online' ? 'Online' : 'Offline'}
                          </span>
                          {session.session_type === 'offline' && <div className="w-full"><SessionLocation session={session} /></div>}
                          
                          {session.session_type === 'online' && session.meeting_link_status === 'pending' && session.meeting_link_provider === 'mentor' && (
                            <div className="w-full bg-amber-50 p-3 rounded-lg border border-amber-200 mt-2 flex justify-between items-center">
                              <div>
                                <p className="text-xs font-bold text-amber-800">Mentor Mengajukan Link Meeting</p>
                                <a href={session.meeting_link} target="_blank" rel="noreferrer" className="text-xs text-amber-600 hover:underline">{session.meeting_link}</a>
                              </div>
                              <div className="flex gap-2">
                                <Button size="sm" variant="outline" className="h-7 text-xs border-amber-200 text-amber-700 hover:bg-amber-100" onClick={() => handleApproveLink(session.id, 'rejected')}>Tolak</Button>
                                <Button size="sm" className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white" onClick={() => handleApproveLink(session.id, 'approved')}>Setujui</Button>
                              </div>
                            </div>
                          )}
                          
                          {session.session_type === 'online' && session.meeting_link_status === 'approved' && session.meeting_link && (
                             <a href={session.meeting_link} target="_blank" rel="noreferrer" className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-600 hover:underline border border-blue-200">
                               Link Meeting (Disetujui)
                             </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 3: SETTINGS */}
        {activeTab === "settings" && (
          <div className="p-0">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50">
              <h2 className="text-lg font-bold text-e17-dark">Pengaturan Batch</h2>
              <p className="text-sm text-slate-500">Ubah informasi dasar batch dan penugasan mentor.</p>
            </div>
            <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="space-y-2 sm:w-64">
                <label htmlFor="batch-kind" className="text-sm font-semibold text-slate-700">Jenis Batch</label>
                <select
                  id="batch-kind"
                  className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy"
                  value={batchKind}
                  onChange={e => setBatchKind(e.target.value)}
                  disabled={isSaving || isSavingKind}
                >
                  <option value="">{batchKindLabel(null)}</option>
                  {Object.entries(BATCH_KIND_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <Button type="button" variant="orange" onClick={handleSaveKind} disabled={isSaving || isSavingKind || batchKind === (batchData.batch_kind ?? "")}>
                {isSavingKind ? "Menyimpan..." : "Simpan Jenis Batch"}
              </Button>
            </div>
            <div className="p-6 max-w-2xl space-y-6">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-slate-700">Nama Batch</label>
                <Input 
                  value={editForm.name} 
                  onChange={(e) => setEditForm({...editForm, name: e.target.value})} 
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-700">Tanggal Mulai</label>
                  <Input 
                    type="date"
                    value={editForm.start_date} 
                    onChange={(e) => setEditForm({...editForm, start_date: e.target.value})} 
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-700">Tanggal Selesai</label>
                  <Input 
                    type="date"
                    value={editForm.end_date} 
                    onChange={(e) => setEditForm({...editForm, end_date: e.target.value})} 
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-slate-700">Mentor Utama</label>
                <select 
                  className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy"
                  value={editForm.mentor_id}
                  onChange={(e) => setEditForm({...editForm, mentor_id: e.target.value})}
                >
                  <option value="">-- Pilih Mentor --</option>
                  {mentors.map(m => (
                    <option key={m.id} value={m.id}>{m.full_name}</option>
                  ))}
                </select>
              </div>
              
              <div className="pt-4 border-t border-slate-100 flex justify-end">
                <Button variant="orange" className="font-bold shadow-sm" onClick={handleUpdateBatch} disabled={isSaving || isSavingKind}>
                  {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  Simpan Perubahan
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CERTIFICATES */}
        {activeTab === "certificates" && (
          <div className="p-0">
             <CertificateManager 
               batchId={batchId} 
               initialTemplateUrl={batchData.certificate_template_url || null}
               students={students}
             />
          </div>
        )}

      </div>
    </div>
  )
}
