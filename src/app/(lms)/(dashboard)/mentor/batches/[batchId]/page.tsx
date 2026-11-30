"use client"

import * as React from "react"
import { ArrowLeft, ArrowRight, BookOpen, Users, FileText, CheckSquare, Plus, MoreVertical, Edit, Trash2, Calendar, Layout, Search, GripVertical, FileVideo, FileCode2, Link as LinkIcon, AlertCircle, Video, Award } from "lucide-react"
import Link from "next/link"
import { useParams } from "next/navigation"

import { createClient } from "@/utils/supabase/client"
import { MentoringPackageFilter, type PackageFilter } from '@/components/ui/mentoring-package-filter'
import { getMentorBatchStudents } from './actions'
import { deriveBatchStatus, formatSessionTimeRange, BATCH_STATUS_LABELS } from '@/lib/session-schedule-window'



export default function MentorBatchDetailPage() {
  const params = useParams()
  const batchId = params.batchId as string
  const supabase = createClient()
  
  const [activeTab, setActiveTab] = React.useState('siswa')
  const [materials, setMaterials] = React.useState<any[]>([])

  const [batchInfo, setBatchInfo] = React.useState<any>(null)
  const [roster, setRoster] = React.useState<{ batchId: string; students: NonNullable<Awaited<ReturnType<typeof getMentorBatchStudents>>> } | null>(null)
  const [packageFilter, setPackageFilter] = React.useState<PackageFilter>('all')
  const [studentQuery, setStudentQuery] = React.useState('')
  const students = roster?.batchId === batchId ? roster.students.filter(student =>
    (packageFilter === 'all' || student.package === packageFilter) && student.name.toLowerCase().includes(studentQuery.trim().toLowerCase())
  ) : []
  const [finalProjects, setFinalProjects] = React.useState<any[]>([])
  
  const [isAddingProject, setIsAddingProject] = React.useState(false)
  const [newProject, setNewProject] = React.useState({ title: "", description: "", deadline: "", is_bnsp: false })
  
  const [isLoading, setIsLoading] = React.useState(true)

  React.useEffect(() => {
    let current = true
    async function fetchData() {
      setIsLoading(true)
      setBatchInfo(null)
      setRoster(null)
      setMaterials([])
      setFinalProjects([])

      const students = await getMentorBatchStudents(batchId)
      if (!current) return
      if (!students) {
        setIsLoading(false)
        return
      }
      setRoster({ batchId, students })

      // Fetch batch info
      const { data: batchData } = await supabase
        .from('batches')
        .select(`
          id, name, start_date, end_date, status, timezone,
          programs ( name, description )
        `)
        .eq('id', batchId)
        .single()

      if (!current) return
      if (batchData) {
        const program = Array.isArray(batchData.programs) ? batchData.programs[0] : batchData.programs;
        setBatchInfo({
          id: batchData.id,
          name: batchData.name,
          program: program?.name || "Program Tanpa Nama",
          status: deriveBatchStatus(batchData) ?? "akan_datang",
          timezone: batchData.timezone ?? null,
          startDate: batchData.start_date,
          endDate: batchData.end_date,
          description: program?.description || "Deskripsi program belum tersedia."
        })
      }

      // Fetch sessions & materials
      const { data: sessionsData, error: sessionError } = await supabase
        .from('sessions')
        .select(`
          id, title, order_number, scheduled_at, start_time, end_time,
          materials ( id, title, type, order_number, content_url )
        `)
        .eq('batch_id', batchId)
        .order('order_number', { ascending: true })

      if (!current) return
      if (sessionError) {
        console.error("Error fetching sessions:", sessionError)
      }

      if (sessionsData) {
        const mappedMaterials = sessionsData.map((session, index) => {
          // sort materials by order_number
          const sortedMaterials = (session.materials || []).sort((a: any, b: any) => (a.order_number || 0) - (b.order_number || 0))
          
          return {
            id: session.id,
            title: session.title || `Sesi ${session.order_number || index + 1}`,
            order: session.order_number || index + 1,
            scheduledAt: session.scheduled_at,
            startTime: session.start_time,
            endTime: session.end_time,
            isExpanded: index === 0, // expand first session by default
            contents: sortedMaterials.map((mat: any) => ({
              id: mat.id,
              type: mat.type || 'document',
              title: mat.title || 'Materi',
              url: mat.content_url || '#'
            }))
          }
        })
        setMaterials(mappedMaterials)
      }

      // Fetch Final Projects (Tasks marked as is_final_project in this batch's sessions)
      // Since we can't easily join in one query without RPC sometimes, we fetch session IDs first
      const sessionIds = sessionsData ? sessionsData.map(s => s.id) : []
      if (sessionIds.length > 0) {
        const { data: projectsData } = await supabase
          .from('tasks')
          .select('*')
          .in('session_id', sessionIds)
          .eq('is_final_project', true)
        
        if (!current) return
        if (projectsData) {
          setFinalProjects(projectsData)
        }
      }

      setIsLoading(false)
    }

    if (batchId) {
      fetchData().catch(() => { if (current) setIsLoading(false) })
    }
    return () => { current = false }
  }, [batchId])

  const fetchFinalProjects = async () => {
    const { data: sessionsData } = await supabase.from('sessions').select('id').eq('batch_id', batchId)
    const sessionIds = sessionsData ? sessionsData.map(s => s.id) : []
    if (sessionIds.length > 0) {
      const { data: projectsData } = await supabase.from('tasks').select('*').in('session_id', sessionIds).eq('is_final_project', true)
      if (projectsData) setFinalProjects(projectsData)
    }
  }

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newProject.title || !newProject.deadline) return alert("Judul dan deadline wajib diisi")

    try {
      // Find or create a hidden session for final projects
      let { data: session, error: sessionErr } = await supabase.from('sessions').select('id').eq('batch_id', batchId).eq('title', 'Proyek Akhir [Sistem]').single()
      
      if (!session) {
        // Find max order_number and format from existing sessions to bypass constraints
        const { data: existingSessions } = await supabase.from('sessions').select('order_number, format').eq('batch_id', batchId).order('order_number', { ascending: false }).limit(1)
        const nextOrderNumber = existingSessions && existingSessions.length > 0 ? (existingSessions[0].order_number || 0) + 1 : 1
        const sessionFormat = existingSessions && existingSessions.length > 0 ? (existingSessions[0].format || 'online') : 'online'

        const { data: newSession, error: createSessionErr } = await supabase.from('sessions').insert({ 
          batch_id: batchId, 
          title: 'Proyek Akhir [Sistem]', 
          order_number: nextOrderNumber,
          format: sessionFormat
        }).select().single()
        if (createSessionErr) {
          console.error("Error creating session:", createSessionErr);
          throw new Error("Gagal membuat sesi sistem penampung proyek: " + createSessionErr.message)
        }
        session = newSession
      }

      if (session) {
        const { error } = await supabase.from('tasks').insert({
          session_id: session.id,
          title: newProject.title,
          description: newProject.description,
          deadline: new Date(newProject.deadline).toISOString(),
          order_number: 1,
          is_final_project: true,
          is_bnsp: newProject.is_bnsp || false
        })

        if (!error) {
          setNewProject({ title: "", description: "", deadline: "", is_bnsp: false })
          setIsAddingProject(false)
          fetchFinalProjects()
          alert("Berhasil menambahkan proyek akhir!")
        } else {
          console.error("Error inserting task:", error);
          throw new Error("Gagal menambahkan proyek: " + error.message)
        }
      }
    } catch (err: any) {
      alert(err.message || "Terjadi kesalahan saat menyimpan proyek.")
    }
  }

  const handleDeleteProject = async (taskId: string) => {
    if (!confirm("Hapus proyek akhir ini?")) return
    const { error } = await supabase.from('tasks').delete().eq('id', taskId)
    if (!error) {
      fetchFinalProjects()
    }
  }

  const tabs = [
    { id: 'siswa', label: 'Siswa & Catatan', icon: Users },
    { id: 'sesi', label: 'Sesi Pembelajaran', icon: Calendar },
    { id: 'proyek_akhir', label: 'Proyek Akhir', icon: Award },
    { id: 'pengumuman', label: 'Broadcast', icon: FileText },
  ]

  const minDateTime = batchInfo?.startDate ? new Date(batchInfo.startDate).toISOString().slice(0, 16) : undefined;
  const maxDateTime = batchInfo?.endDate ? new Date(batchInfo.endDate).toISOString().slice(0, 16) : undefined;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Breadcrumb & Header */}
      <div className="flex flex-col gap-4">
        <Link href="/mentor/batches" className="text-sm font-semibold text-slate-500 hover:text-e17-navy flex items-center w-fit">
          <ArrowLeft className="w-4 h-4 mr-1" /> Kembali ke Batch Saya
        </Link>
        {isLoading ? (
          <div className="h-16 flex items-center">
             <div className="animate-spin h-6 w-6 border-2 border-e17-navy border-t-transparent rounded-full mr-3"></div>
             <span className="text-slate-500 font-medium">Memuat data batch...</span>
          </div>
        ) : batchInfo ? (
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-black tracking-tight text-e17-dark">{batchInfo.name}</h1>
              <p className="text-sm font-medium text-slate-500 mt-1 flex items-center">
                {batchInfo.program} <span className="mx-2">•</span> 
                <span className={`text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700`}>
                  {BATCH_STATUS_LABELS[batchInfo.status as keyof typeof BATCH_STATUS_LABELS]}
                </span>
              </p>
            </div>
          </div>
        ) : (
          <div className="text-red-500 font-bold">Data batch tidak ditemukan.</div>
        )}
      </div>

      {roster?.batchId === batchId && batchInfo?.id === batchId && (<>
      {/* Tabs Navigation */}
      <div className="border-b border-slate-200">
        <nav className="flex space-x-8 overflow-x-auto" aria-label="Tabs">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`
                whitespace-nowrap py-4 px-1 border-b-2 font-bold text-sm flex items-center transition-colors
                ${activeTab === tab.id
                  ? 'border-e17-primary text-e17-navy'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }
              `}
            >
              <tab.icon className={`w-4 h-4 mr-2 ${activeTab === tab.id ? 'text-e17-primary' : 'text-slate-400'}`} />
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      <div className="min-h-[400px]">
        {/* TAB: SISWA */}
        {activeTab === 'siswa' && (
          <div className="card-clean animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-center gap-4">
              <div className="relative w-full sm:max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari nama siswa..."
                  aria-label="Cari nama siswa"
                  value={studentQuery}
                  onChange={event => setStudentQuery(event.target.value)}
                  className="pl-10 pr-4 py-2 w-full border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy/50"
                />
              </div>
              <MentoringPackageFilter value={packageFilter} onChange={setPackageFilter} />
              <button className="text-sm font-bold text-e17-navy bg-blue-50 hover:bg-blue-100 px-4 py-2 rounded-lg transition-colors">
                Unduh Rekap Nilai
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 bg-slate-50 border-b border-slate-100 uppercase">
                  <tr>
                    <th className="px-6 py-4 font-semibold">Nama Siswa</th>
                    <th className="px-6 py-4 font-semibold">Kontak</th>
                    <th className="px-6 py-4 font-semibold">Progres Belajar</th>
                    <th className="px-6 py-4 font-semibold text-center">Tugas Diselesaikan</th>
                    <th className="px-6 py-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                     <tr>
                        <td colSpan={5} className="text-center py-10 text-slate-500">Memuat data siswa...</td>
                     </tr>
                  ) : students.length === 0 ? (
                     <tr>
                        <td colSpan={5} className="text-center py-10 text-slate-500">Tidak ada siswa yang sesuai dengan filter.</td>
                     </tr>
                  ) : students.map(student => (
                    <tr key={student.enrollmentId} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center overflow-hidden shrink-0 text-slate-500 font-bold text-xs">
                            {student.avatar_url ? (
                              <img src={student.avatar_url} alt={student.name} className="h-full w-full object-cover" />
                            ) : (
                              student.name?.charAt(0)
                            )}
                          </div>
                          <div>
                            <span className="font-bold text-slate-800">{student.name}</span>
                            <p className="text-xs text-slate-500">{student.packageLabel || 'Paket belum terverifikasi'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-slate-500 text-xs">
                        <div>{student.email}</div>
                        <div>{student.phone || "-"}</div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <div className="w-24 bg-slate-200 rounded-full h-1.5">
                            <div className="bg-emerald-500 h-1.5 rounded-full" style={{ width: '0%' }}></div>
                          </div>
                          <span className="text-xs font-bold text-slate-600">0%</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className="font-bold text-slate-700">0</span> / 0
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button 
                            className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors" 
                            title="Catatan Pribadi"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button 
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" 
                            title="Beri Tugas Remedial"
                          >
                            <AlertCircle className="w-4 h-4" />
                          </button>
                          <button 
                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" 
                            title="Jadwal 1-on-1"
                          >
                            <Video className="w-4 h-4" />
                          </button>
                          <button className="text-e17-navy hover:bg-blue-50 px-2 py-1 ml-2 rounded text-xs font-bold transition-colors border border-slate-200 hover:border-blue-200">
                            Detail
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Modals Mock Info */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 bg-slate-50 border-t border-slate-100">
              <div className="flex items-start gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
                <div className="bg-amber-100 p-2 rounded-lg flex-shrink-0 text-amber-700"><Edit className="w-4 h-4"/></div>
                <div>
                  <h4 className="text-xs font-bold text-slate-800">Catatan Pribadi</h4>
                  <p className="text-[10px] text-slate-500 mt-0.5">Menyimpan catatan spesifik siswa (tersembunyi dari publik).</p>
                </div>
              </div>
              <div className="flex items-start gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
                <div className="bg-rose-100 p-2 rounded-lg flex-shrink-0 text-rose-700"><AlertCircle className="w-4 h-4"/></div>
                <div>
                  <h4 className="text-xs font-bold text-slate-800">Tugas Remedial</h4>
                  <p className="text-[10px] text-slate-500 mt-0.5">Kirim penugasan ulang otomatis bagi siswa berisiko.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
                <div className="bg-blue-100 p-2 rounded-lg flex-shrink-0 text-blue-700"><Video className="w-4 h-4"/></div>
                <div>
                  <h4 className="text-xs font-bold text-slate-800">Konsultasi 1-on-1</h4>
                  <p className="text-[10px] text-slate-500 mt-0.5">Jadwalkan sesi Zoom khusus untuk *mentoring* personal.</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: SESI & ABSENSI */}
        {activeTab === 'sesi' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-4">
            <div className="card-clean overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <h4 className="font-bold text-slate-700 text-sm">Daftar Sesi Pembelajaran</h4>
              </div>
              <div className="divide-y divide-slate-100 bg-white">
                {materials.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    <p className="text-sm font-medium">Belum ada sesi pada batch ini.</p>
                  </div>
                ) : materials.map((session, idx) => (
                  <div key={session.id} className="p-5 hover:bg-slate-50 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="h-10 w-10 rounded-lg bg-blue-50 text-blue-700 flex flex-col items-center justify-center shrink-0 border border-blue-100">
                        <span className="text-[10px] font-bold uppercase tracking-wider">Sesi</span>
                        <span className="text-sm font-black">{session.order}</span>
                      </div>
                      <div>
                        <h5 className="font-bold text-slate-800 text-base">{session.title}</h5>
                        <p className="text-xs text-slate-500 mt-1">
                          {session.contents.length} Materi/Tugas
                          {(() => {
                            const range = formatSessionTimeRange({ scheduled_at: session.scheduledAt, start_time: session.startTime, end_time: session.endTime }, batchInfo?.timezone)
                            return range ? ` • ${range}` : ' • Jadwal belum lengkap'
                          })()}
                        </p>
                      </div>
                    </div>
                    
                    <Link href={`/mentor/batches/${batchId}/sessions/${session.id}`}>
                      <button className="w-full md:w-auto bg-e17-navy hover:bg-blue-900 text-white px-5 py-2 rounded-lg text-sm font-bold transition-colors flex items-center justify-center">
                        Kelola Sesi <ArrowRight className="w-4 h-4 ml-2" />
                      </button>
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB: PROYEK AKHIR */}
        {activeTab === 'proyek_akhir' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="card-clean overflow-hidden p-6 mb-6">
              <div className="flex flex-col md:flex-row justify-between items-center gap-4 border-b border-slate-100 pb-4 mb-4">
                <div>
                  <h3 className="font-bold text-lg text-slate-800">Tugas Proyek Akhir</h3>
                  <p className="text-sm text-slate-500 mt-1">Kelola tugas kelulusan / portofolio akhir khusus untuk batch ini.</p>
                </div>
                <button 
                  onClick={() => setIsAddingProject(!isAddingProject)}
                  className="bg-e17-navy text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center hover:bg-blue-900 transition-colors"
                >
                  {isAddingProject ? "Batal" : <><Plus className="w-4 h-4 mr-2" /> Buat Proyek Akhir</>}
                </button>
              </div>

              {isAddingProject && (
                <form onSubmit={handleAddProject} className="bg-slate-50 border border-slate-200 rounded-xl p-5 mb-6 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Judul Proyek Akhir</label>
                      <input required value={newProject.title} onChange={e => setNewProject({...newProject, title: e.target.value})} type="text" className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm" placeholder="Contoh: Proyek Akhir E-Commerce"/>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Link Instruksi / PDF (Opsional)</label>
                      <input value={newProject.description} onChange={e => setNewProject({...newProject, description: e.target.value})} type="url" className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm" placeholder="https://..."/>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Batas Waktu (Deadline)</label>
                      <input required min={minDateTime} max={maxDateTime} value={newProject.deadline} onChange={e => setNewProject({...newProject, deadline: e.target.value})} type="datetime-local" className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-2 py-1">
                    <input 
                      type="checkbox" 
                      id="project_is_bnsp"
                      checked={newProject.is_bnsp}
                      onChange={e => setNewProject({...newProject, is_bnsp: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-e17-navy focus:ring-e17-navy"
                    />
                    <label htmlFor="project_is_bnsp" className="text-sm font-medium text-slate-700 cursor-pointer">
                      Tandai sebagai konten BNSP (hanya Paket 3 dan Bootcamp)
                    </label>
                  </div>
                  <button type="submit" className="bg-e17-primary hover:bg-yellow-400 text-e17-navy px-6 py-2 rounded-lg text-sm font-bold transition-colors">
                    Simpan Proyek
                  </button>
                </form>
              )}

              <div className="space-y-4">
                {finalProjects.length === 0 ? (
                  <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50">
                    <Award className="h-12 w-12 text-slate-300 mx-auto mb-3" />
                    <h3 className="text-lg font-bold text-slate-700">Belum Ada Proyek Akhir</h3>
                    <p className="text-sm text-slate-500 mb-4">Buat proyek akhir untuk menjadi syarat kelulusan kelas ini.</p>
                  </div>
                ) : finalProjects.map(project => (
                  <div key={project.id} className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 bg-white border border-slate-200 rounded-lg shadow-sm">
                    <div className="flex items-center gap-4">
                      <div className="p-3 rounded-lg bg-purple-50 text-purple-600 border border-purple-100">
                        <Award className="w-6 h-6"/>
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-slate-800 text-base">{project.title}</h4>
                          {project.is_bnsp && (
                            <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800 rounded uppercase">BNSP</span>
                          )}
                        </div>
                        <p className="text-xs text-purple-600 font-bold mt-1">Deadline: {new Date(project.deadline).toLocaleString('id-ID')}</p>
                      </div>
                    </div>
                    <div className="mt-3 sm:mt-0 flex gap-2 items-center">
                      {project.description && (
                        <a href={project.description} target="_blank" rel="noreferrer" className="px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-md hover:bg-slate-50 text-slate-600 flex items-center">
                          <LinkIcon className="w-3 h-3 mr-1" /> Instruksi
                        </a>
                      )}
                      <button onClick={() => handleDeleteProject(project.id)} className="p-2 text-rose-600 hover:bg-rose-50 rounded-md border border-transparent hover:border-rose-100 transition-colors">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        {/* TAB: PENGUMUMAN / BROADCAST */}
        {activeTab === 'pengumuman' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
             <div className="card-clean overflow-hidden">
               <div className="p-6 border-b border-slate-100 bg-slate-50 flex flex-col md:flex-row justify-between items-center gap-4">
                <div>
                  <h3 className="font-bold text-lg text-slate-800">Pengumuman Kelas (Broadcast)</h3>
                  <p className="text-sm text-slate-500 mt-1">Kirim pesan massal, pengingat tugas, atau info jadwal ke seluruh siswa di kelas ini.</p>
                </div>
              </div>
              <div className="p-6 bg-white space-y-4">
                <div>
                  <label className="text-sm font-bold text-slate-700 block mb-2">Judul Pengumuman</label>
                  <input type="text" placeholder="Contoh: Pengingat Batas Pengumpulan Proyek Akhir" className="w-full border border-slate-200 rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-e17-navy focus:ring-1 focus:ring-e17-navy"/>
                </div>
                <div>
                  <label className="text-sm font-bold text-slate-700 block mb-2">Isi Pesan</label>
                  <textarea rows={5} placeholder="Tuliskan pesan Anda di sini..." className="w-full border border-slate-200 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-e17-navy focus:ring-1 focus:ring-e17-navy resize-none"></textarea>
                </div>
                <div className="flex items-center gap-3 pt-2">
                  <button className="bg-e17-primary hover:bg-yellow-400 text-e17-navy px-6 py-2 rounded-lg text-sm font-bold transition-colors">
                    Kirim Sekarang
                  </button>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" defaultChecked className="w-4 h-4 text-e17-navy rounded border-slate-300 focus:ring-e17-navy"/>
                    <span className="text-sm text-slate-600 font-medium">Kirim ke Email Siswa</span>
                  </label>
                </div>
              </div>

              {/* Riwayat Broadcast */}
              <div className="bg-slate-50 p-6 border-t border-slate-100">
                <h4 className="font-bold text-slate-700 text-sm mb-4">Riwayat Pengumuman Terakhir</h4>
                <div className="space-y-3">
                  <div className="p-4 bg-white border border-slate-200 rounded-lg hover:border-e17-navy/50 transition-colors">
                    <div className="flex justify-between items-start mb-2">
                      <h5 className="font-bold text-e17-navy text-sm">Selamat Datang di Batch 3!</h5>
                      <span className="text-xs text-slate-400">12 Agt 2026, 09:00</span>
                    </div>
                    <p className="text-sm text-slate-600">Halo semua, perkenalkan saya Budi selaku mentor kalian...</p>
                  </div>
                </div>
              </div>
             </div>
          </div>
        )}
      </div>
      </>)}
    </div>
  )
}
