"use client"

import * as React from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, UploadCloud, Link as LinkIcon, FileText, CheckCircle2, MessageSquare, Loader2, Clock as ClockIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createClient } from "@/utils/supabase/client"
import { taskSubmissionFileHref, taskSubmissionObjectPath } from "@/lib/private-file-links"
import { toast } from "sonner"
import { logAction } from "@/utils/logger-actions"
import { submitBnspTask } from "@/app/(lms)/(dashboard)/siswa/assignments/bnsp-actions"
import { Tier, hasCapability, isEnrollmentTier } from "@/lib/access-tier"
import { getOwnedClassEnrollment } from '@/lib/enrollment-authority-actions'

export default function ProjectSubmissionPage() {
  const params = useParams()
  const projectId = params.projectId as string
  const supabase = createClient()

  const [userTier, setUserTier] = React.useState<Tier | null>(null)
  const [isLoading, setIsLoading] = React.useState(true)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [notesInput, setNotesInput] = React.useState("")
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null)

  const [taskData, setTaskData] = React.useState<any>(null)
  const [submissionData, setSubmissionData] = React.useState<any>(null)
  const [sessionTitle, setSessionTitle] = React.useState("")

  const fetchGenRef = React.useRef(0)
  const verifiedAccess = React.useRef<{ userId: string; projectId: string; batchId: string } | null>(null)

  React.useEffect(() => {
    fetchData()
    return () => {
      // Invalidate current fetch on unmount / projectId change
      fetchGenRef.current++
    }
  }, [projectId])

  const fetchData = async () => {
    const currentGen = ++fetchGenRef.current

    // Reset seluruh state data proyek & hak istimewa segera saat fetch baru dimulai
    setIsLoading(true)
    setUserTier(null)
    setTaskData(null)
    setSubmissionData(null)
    setSessionTitle("")
    setNotesInput("")
    setSelectedFile(null)
    verifiedAccess.current = null

    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (currentGen !== fetchGenRef.current) return
    if (authError || !authData?.user) {
      if (currentGen === fetchGenRef.current) {
        setIsLoading(false)
      }
      return
    }

    const userId = authData.user.id

    // 1. Fetch metadata minimal task/session untuk mengetahui batch_id target
    const { data: taskMeta, error: taskMetaError } = await supabase
      .from('tasks')
      .select('id, is_bnsp, session_id, sessions(batch_id, title)')
      .eq('id', projectId)
      .single()

    if (currentGen !== fetchGenRef.current) return

    if (taskMetaError || !taskMeta) {
      toast.error("Gagal memuat proyek akhir.")
      setUserTier(null)
      setTaskData(null)
      setIsLoading(false)
      return
    }

    const batchId = (taskMeta.sessions as any)?.batch_id
    if (!batchId) {
      toast.error("Proyek ini tidak terhubung ke batch kelas yang valid.")
      setUserTier(null)
      setTaskData(null)
      setIsLoading(false)
      return
    }

    // 2. Verifikasi hak akses: kueri enrollment aktif milik user pada batch spesifik tersebut
    // Baris NULL, junior, atau batch lain DITOLAK sebelum mengambil detail deskripsi tugas
    const { data: enrollment, error: enrollError } = await getOwnedClassEnrollment(batchId)

    if (currentGen !== fetchGenRef.current) return

    if (enrollError || !enrollment || enrollment.user_id !== userId || !isEnrollmentTier(enrollment.tier)) {
      setUserTier(null)
      setTaskData(null)
      setSubmissionData(null)
      setIsLoading(false)
      return
    }

    const verifiedTier = enrollment.tier as Tier

    // 3. Hanya setelah otorisasi batch lolos, ambil detail lengkap tugas
    const { data: task, error: taskError } = await supabase
      .from('tasks')
      .select('*, sessions(title)')
      .eq('id', projectId)
      .single()

    if (currentGen !== fetchGenRef.current) return

    if (taskError || !task) {
      toast.error("Gagal memuat rincian tugas.")
      setUserTier(null)
      setTaskData(null)
      setIsLoading(false)
      return
    }

    // 4. Fetch Submission milik user
    const { data: submission } = await supabase
      .from('task_submissions')
      .select('*, manual_grades(score)')
      .eq('task_id', projectId)
      .eq('user_id', userId)
      .maybeSingle()

    if (currentGen !== fetchGenRef.current) return

    verifiedAccess.current = { userId, projectId, batchId }
    setUserTier(verifiedTier)
    setTaskData(task)
    setSessionTitle(task.sessions?.title || "")
    if (submission) {
      setSubmissionData(submission)
    }

    setIsLoading(false)
  }

  const handleSubmit = async () => {
    if (!notesInput.trim() && !selectedFile) {
      return toast.error("Silakan isi catatan atau unggah file proyek akhir Anda.")
    }

    // AUTHORITY CHECK SEBELUM STORAGE UPLOAD & SIDE EFFECTS:
    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (authError || !authData?.user) {
      return toast.error("Sesi telah berakhir. Silakan masuk kembali.")
    }

    const userId = authData.user.id

    const context = verifiedAccess.current
    if (!context || context.userId !== userId || context.projectId !== projectId ||
        !taskData || taskData.id !== projectId) {
      return toast.error("Data tugas proyek tidak valid atau tidak cocok.")
    }

    if (!userTier) {
      return toast.error("Akses ditolak: Pendaftaran Anda untuk batch ini tidak valid atau belum diverifikasi.")
    }

    const { data: currentEnrollment, error: currentEnrollmentError } = await getOwnedClassEnrollment(context.batchId)
    if (verifiedAccess.current !== context || currentEnrollmentError || currentEnrollment?.user_id !== userId ||
        !isEnrollmentTier(currentEnrollment?.tier) ||
        (taskData.is_bnsp && !hasCapability(currentEnrollment.tier, 'bnsp_exam'))) {
      return toast.error("Hak akses proyek pada batch ini tidak tersedia.")
    }

    setIsSubmitting(true)
    let storedFilePath = null

    try {
      if (selectedFile) {
        // Bucket privat: path wajib di folder milik siswa (dicek storage RLS)
        const fileName = taskSubmissionObjectPath(userId, projectId, selectedFile.name)
        
        const { error: uploadError } = await supabase.storage
          .from('task-submissions')
          .upload(fileName, selectedFile)

        if (uploadError) throw uploadError

        // Simpan path objek; tautan dibuka lewat server (signed URL)
        storedFilePath = fileName
      }

      let fileUrlToSave = notesInput.trim()
      if (storedFilePath && notesInput.trim()) {
        fileUrlToSave = JSON.stringify({ url: storedFilePath, text: notesInput.trim() })
      } else if (storedFilePath) {
        fileUrlToSave = storedFilePath
      }

      if (taskData.is_bnsp) {
        await submitBnspTask(projectId, fileUrlToSave, storedFilePath ? 'file_upload' : 'text')
      } else {
        const { error: dbError } = await supabase
          .from('task_submissions')
          .insert({
            task_id: projectId,
            user_id: userId,
            file_url: fileUrlToSave,
            submission_type: storedFilePath ? 'file_upload' : 'text'
          })

        if (dbError) throw dbError
      }

      await logAction('siswa', 'Pengumpulan Proyek Akhir', `Mengumpulkan proyek akhir (Task ID: ${projectId})`, { user_id: userId, target_id: projectId })
      toast.success("Proyek Akhir berhasil dikumpulkan!")
      fetchData()
    } catch (error: any) {
      toast.error("Gagal mengumpulkan: " + error.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isLoading) {
    return <div className="flex justify-center py-32"><Loader2 className="w-8 h-8 animate-spin text-e17-navy" /></div>
  }

  if (!userTier || !taskData || taskData.id !== projectId) {
    return (
      <div className="max-w-3xl mx-auto py-24 text-center">
        <h2 className="text-xl font-bold text-slate-800 mb-2">Akses Proyek Belum Tersedia</h2>
        <p className="text-slate-500 mb-6">
          Anda tidak terdaftar dalam batch proyek ini atau pendaftaran Anda sedang menunggu verifikasi oleh tim admin.
        </p>
        <Link href="/siswa/projects">
          <Button variant="outline">Kembali ke Daftar Proyek</Button>
        </Link>
      </div>
    )
  }

  const isSubmitted = !!submissionData
  const isPastDeadline = taskData.deadline ? new Date() > new Date(taskData.deadline) : false
  const score = submissionData?.manual_grades ? (Array.isArray(submissionData.manual_grades) ? submissionData.manual_grades[0]?.score : submissionData.manual_grades.score) : null

  let parsedSubmissionFileUrl = submissionData?.file_url
  let parsedSubmissionText = null
  if (parsedSubmissionFileUrl?.startsWith('{"url"')) {
    try {
      const parsed = JSON.parse(parsedSubmissionFileUrl)
      parsedSubmissionFileUrl = parsed.url
      parsedSubmissionText = parsed.text
    } catch (e) {}
  }

  const displayedSubmissionText = submissionData?.submission_type === 'text' || submissionData?.submission_type === 'link'
    ? parsedSubmissionFileUrl : parsedSubmissionText

  const renderTextWithLinks = (text: string) => {
    if (!text) return "Tidak ada deskripsi.";
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    return text.split(urlRegex).map((part, i) => {
      if (part.match(urlRegex)) {
        return <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline break-all">{part}</a>;
      }
      return part;
    });
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-8">
      {/* Header */}
      <div className="flex items-center space-x-3 mb-6">
        <Link href="/siswa/projects">
          <Button variant="ghost" size="icon" className="shrink-0">
            <ArrowLeft className="h-5 w-5" />
          </Button>
        </Link>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">Pengumpulan Proyek Akhir</h1>
          <p className="text-xs text-gray-500">{sessionTitle || "Sesi Pembelajaran"}</p>
        </div>
      </div>

      {/* Main Form/Detail Card */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm space-y-6">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <h2 className="text-xl font-bold text-gray-900">{taskData.title}</h2>
            {taskData.is_bnsp && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300">
                Sertifikasi BNSP
              </span>
            )}
            {isPastDeadline && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800">
                Lewat Batas Waktu
              </span>
            )}
          </div>
          <p className="text-sm text-gray-600 whitespace-pre-wrap leading-relaxed bg-gray-50 p-4 rounded-lg border border-gray-100">
            {renderTextWithLinks(taskData.description)}
          </p>
          <p className="text-sm text-gray-500 mt-3">
            Batas Waktu: {taskData.deadline ? new Date(taskData.deadline).toLocaleString('id-ID') : 'Tidak ada'}
          </p>
          {taskData.pdf_url && (
            <a href={taskData.pdf_url} target="_blank" rel="noreferrer" className="inline-flex items-center mt-3 text-sm font-bold text-e17-navy">
              <FileText className="w-4 h-4 mr-2" /> Lihat Lampiran Soal
            </a>
          )}
        </div>

        {/* Action Panel */}
        <div className="border-t border-gray-100 pt-6">
          {!isSubmitted ? (
            isPastDeadline ? (
              <div className="p-6 bg-rose-50 border border-rose-200 rounded-lg text-center">
                <h4 className="font-bold text-rose-700 mb-2">Waktu Pengumpulan Habis</h4>
                <p className="text-sm text-rose-600">Anda sudah tidak bisa mengumpulkan proyek akhir ini karena melewati batas waktu.</p>
              </div>
            ) : (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Kirim Tugas Anda</h3>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Tautan Proyek / Catatan Tambahan (Opsional)
                  </label>
                  <textarea
                    placeholder="Ketik jawaban Anda atau tautan (Google Drive / GitHub) di sini..."
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    rows={4}
                    disabled={isSubmitting}
                    className="w-full rounded-md border border-gray-300 p-3 text-sm"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">
                    Pastikan tautan yang Anda berikan bersifat publik atau dapat diakses oleh mentor.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Unggah Berkas Proyek (Opsional)
                  </label>
                  <div className="flex items-center gap-3">
                    <label className="flex-1 border-2 border-dashed border-gray-200 rounded-lg p-4 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-gray-50 transition-colors">
                      <UploadCloud className="h-6 w-6 text-gray-400 mb-1" />
                      <span className="text-xs text-gray-600 font-medium">
                        {selectedFile ? selectedFile.name : "Pilih berkas untuk diunggah (ZIP, PDF, DOCX, dll)"}
                      </span>
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => setSelectedFile(e.target.files ? e.target.files[0] : null)}
                        disabled={isSubmitting}
                      />
                    </label>
                    {selectedFile && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-red-500 hover:text-red-700 hover:bg-red-50 text-xs"
                        onClick={() => setSelectedFile(null)}
                      >
                        Hapus
                      </Button>
                    )}
                  </div>
                </div>

                {taskData.is_bnsp && (!userTier || !hasCapability(userTier, 'bnsp_exam')) ? (
                  <Button 
                    disabled={true} 
                    className="w-full bg-amber-100 text-amber-800 border border-amber-300 font-bold h-12 cursor-not-allowed mt-2"
                  >
                    Terkunci (Khusus Paket BNSP)
                  </Button>
                ) : (
                  <Button 
                    variant="orange" 
                    disabled={isSubmitting || (!notesInput.trim() && !selectedFile)} 
                    onClick={handleSubmit} 
                    className="w-full text-[#1A1A1A] font-bold h-12 hover:bg-yellow-500 mt-2"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                        Menyimpan...
                      </>
                    ) : 'Kirim Jawaban'}
                  </Button>
                )}
              </div>
            </div>
            )
          ) : (
            // Submitted State View
            <div className="space-y-4">
              <div className="flex items-center text-sm text-gray-500 mb-2">
                <ClockIcon className="mr-2 h-4 w-4" />
                Dikumpulkan pada: <span className="font-medium text-gray-900 ml-1">{new Date(submissionData.submitted_at || submissionData.created_at).toLocaleString('id-ID')}</span>
              </div>
              
              <div className="flex flex-col gap-3">
                {submissionData.submission_type === 'file_upload' && parsedSubmissionFileUrl && (
                  <div className="flex items-center p-4 border border-gray-200 rounded-lg bg-gray-50">
                    <LinkIcon className="h-5 w-5 text-gray-400 mr-3" />
                    <div className="min-w-0 flex-1">
                      <a href={taskSubmissionFileHref(submissionData.id)} target="_blank" rel="noreferrer" className="text-sm font-medium text-blue-600 truncate hover:underline block">
                        Lihat File yang Dikumpulkan
                      </a>
                    </div>
                  </div>
                )}
                
                {displayedSubmissionText && (
                  <div className="p-4 border border-gray-200 rounded-lg bg-gray-50">
                    <span className="text-xs font-semibold text-gray-500 block mb-1">Tautan / Catatan Siswa:</span>
                    <p className="text-sm text-gray-800 break-all whitespace-pre-wrap">{renderTextWithLinks(displayedSubmissionText)}</p>
                  </div>
                )}
              </div>

              {/* Status Kelulusan / Nilai */}
              <div className="mt-6 border-t border-gray-100 pt-6">
                <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg border border-gray-200">
                  <div className="flex items-center space-x-3">
                    <CheckCircle2 className="h-6 w-6 text-green-500" />
                    <div>
                      <h4 className="text-sm font-semibold text-gray-900">Tugas Telah Dikumpulkan</h4>
                      <p className="text-xs text-gray-500">Mentor akan segera memeriksa dan menilai tugas Anda.</p>
                    </div>
                  </div>
                  {score !== null && score !== undefined && (
                    <div className="text-right">
                      <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Nilai</span>
                      <span className="text-2xl font-black text-gray-900">{score}</span>
                    </div>
                  )}
                </div>

                {submissionData.feedback && (
                  <div className="mt-4 p-4 border border-blue-100 bg-blue-50/50 rounded-lg">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 mb-1">
                      <MessageSquare className="h-3.5 w-3.5" />
                      Feedback dari Mentor
                    </div>
                    <p className="text-sm text-blue-950 leading-relaxed whitespace-pre-wrap">
                      {submissionData.feedback}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
