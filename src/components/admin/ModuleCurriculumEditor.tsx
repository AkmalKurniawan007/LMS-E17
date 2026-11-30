"use client"

import * as React from "react"
import {
  BookOpen,
  Video,
  Plus,
  Edit2,
  Trash2,
  Archive,
  ChevronDown,
  ChevronUp,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Layers,
  Sparkles,
  Info,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  getProgramModulesForAdminAction,
  createCourseModuleAction,
  updateCourseModuleAction,
  archiveCourseModuleAction,
  createCourseModuleLessonAction,
  updateCourseModuleLessonAction,
  archiveCourseModuleLessonAction,
  type AdminModuleWithLessons,
  type CurriculumModulePlacement,
} from "@/app/(lms)/(dashboard)/admin/marketing/module-actions"

interface ModuleCurriculumEditorProps {
  programId: string
  programTitle?: string
  active?: boolean
  moduleRevision?: number
  moduleEpoch?: React.RefObject<number>
  onModulesChanged?: () => void
}

const formatPrice = (n: number): string =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n)

export function ModuleCurriculumEditor({ programId, programTitle, active = true, moduleRevision = 0, moduleEpoch, onModulesChanged }: ModuleCurriculumEditorProps) {
  const [modules, setModules] = React.useState<AdminModuleWithLessons[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [expandedModules, setExpandedModules] = React.useState<Record<string, boolean>>({})
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; message: string } | null>(null)

  // Module creation state
  const [isAddingModule, setIsAddingModule] = React.useState(false)
  const [newModuleTitle, setNewModuleTitle] = React.useState("")
  const [newModuleDesc, setNewModuleDesc] = React.useState("")
  const [newModulePrice, setNewModulePrice] = React.useState<number>(150000)
  const [newModuleSort, setNewModuleSort] = React.useState<number>(1)
  const [newModulePublished, setNewModulePublished] = React.useState(true)
  const [isSubmittingModule, setIsSubmittingModule] = React.useState(false)

  // Module editing state
  const [editingModuleId, setEditingModuleId] = React.useState<string | null>(null)
  const [editModuleTitle, setEditModuleTitle] = React.useState("")
  const [editModuleDesc, setEditModuleDesc] = React.useState("")
  const [editModulePrice, setEditModulePrice] = React.useState<number>(0)
  const [editModuleSort, setEditModuleSort] = React.useState<number>(0)
  const [editModulePublished, setEditModulePublished] = React.useState(true)
  const [isUpdatingModule, setIsUpdatingModule] = React.useState(false)

  // Lesson creation state
  const [addingLessonModuleId, setAddingLessonModuleId] = React.useState<string | null>(null)
  const [newLessonTitle, setNewLessonTitle] = React.useState("")
  const [newLessonDesc, setNewLessonDesc] = React.useState("")
  const [newLessonVideoUrl, setNewLessonVideoUrl] = React.useState("")
  const [newLessonSort, setNewLessonSort] = React.useState<number>(1)
  const [newLessonPublished, setNewLessonPublished] = React.useState(true)
  const [isSubmittingLesson, setIsSubmittingLesson] = React.useState(false)

  // Lesson editing state
  const [editingLessonId, setEditingLessonId] = React.useState<string | null>(null)
  const [editingLinked, setEditingLinked] = React.useState<CurriculumModulePlacement | null>(null)
  const [editLessonTitle, setEditLessonTitle] = React.useState("")
  const [editLessonDesc, setEditLessonDesc] = React.useState("")
  const [editLessonVideoUrl, setEditLessonVideoUrl] = React.useState("")
  const [editLessonSort, setEditLessonSort] = React.useState<number>(0)
  const [editLessonPublished, setEditLessonPublished] = React.useState(true)
  const [isUpdatingLesson, setIsUpdatingLesson] = React.useState(false)

  // Bulk publish state
  const [bulkPublishingModuleId, setBulkPublishingModuleId] = React.useState<string | null>(null)
  const [bulkPublishResult, setBulkPublishResult] = React.useState<{ moduleId: string; failures: { title: string; error: string }[] } | null>(null)

  const showFeedback = (type: "success" | "error", message: string) => {
    setFeedback({ type, message })
    setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev))
    }, 4000)
  }

  const loadVersion = React.useRef(0)
  const loadModules = React.useCallback(async () => {
    const version = ++loadVersion.current
    const epoch = moduleEpoch?.current
    const isCurrent = () => version === loadVersion.current && epoch === moduleEpoch?.current
    setIsLoading(true)
    try {
      const res = await getProgramModulesForAdminAction(programId)
      if (!isCurrent()) return
      if (res.success) {
        setModules(res.data)
        // Automatically expand modules that have lessons
        setExpandedModules((prev) => {
          const next = { ...prev }
          for (const m of res.data) {
            if (next[m.id] === undefined) {
              next[m.id] = true
            }
          }
          return next
        })
      } else {
        showFeedback("error", res.error || "Gagal memuat modul")
      }
    } catch (err: any) {
      if (isCurrent()) showFeedback("error", err.message || "Kesalahan saat memuat data")
    } finally {
      if (isCurrent()) setIsLoading(false)
    }
  }, [programId, moduleEpoch])

  React.useEffect(() => {
    if (active) void loadModules()
  }, [active, loadModules, moduleRevision])

  const refreshAfterWrite = () => onModulesChanged ? onModulesChanged() : loadModules()
  const staleLinkedEdit = editingLessonId !== null && editingLinked !== null && !modules.some(mod =>
    mod.id === editingLinked.module_id && mod.lessons.some(lesson => lesson.id === editingLinked.id &&
      Boolean(lesson.curriculum_source_id) && lesson.updated_at === editingLinked.updated_at && lesson.is_published === editingLinked.is_published))

  const toggleModuleExpand = (moduleId: string) => {
    setExpandedModules((prev) => ({ ...prev, [moduleId]: !prev[moduleId] }))
  }

  // Handle module creation
  const handleCreateModule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newModuleTitle.trim()) {
      showFeedback("error", "Judul modul tidak boleh kosong")
      return
    }
    if (!newModulePrice || newModulePrice < 1) {
      showFeedback("error", "Harga modul harus lebih besar dari 0 IDR")
      return
    }

    setIsSubmittingModule(true)
    try {
      const res = await createCourseModuleAction({
        programId,
        title: newModuleTitle.trim(),
        description: newModuleDesc.trim() || null,
        priceIdr: Math.round(newModulePrice),
        sortOrder: Math.round(newModuleSort) || 0,
        isPublished: newModulePublished,
      })

      if (res.success) {
        showFeedback("success", `Modul "${res.data.title}" berhasil dibuat!`)
        setNewModuleTitle("")
        setNewModuleDesc("")
        setNewModulePrice(150000)
        setNewModuleSort(modules.length + 2)
        setNewModulePublished(true)
        setIsAddingModule(false)
        await refreshAfterWrite()
      } else {
        showFeedback("error", res.error || "Gagal membuat modul")
      }
    } catch (err: any) {
      showFeedback("error", err.message || "Kesalahan server saat membuat modul")
    } finally {
      setIsSubmittingModule(false)
    }
  }

  // Start editing module
  const startEditingModule = (mod: AdminModuleWithLessons) => {
    setEditingModuleId(mod.id)
    setEditModuleTitle(mod.title)
    setEditModuleDesc(mod.description || "")
    setEditModulePrice(mod.price_idr)
    setEditModuleSort(mod.sort_order)
    setEditModulePublished(mod.is_published)
  }

  // Save module edit
  const handleUpdateModule = async (moduleId: string) => {
    if (!editModuleTitle.trim()) {
      showFeedback("error", "Judul modul tidak boleh kosong")
      return
    }
    if (!editModulePrice || editModulePrice < 1) {
      showFeedback("error", "Harga modul harus lebih besar dari 0 IDR")
      return
    }

    setIsUpdatingModule(true)
    try {
      const res = await updateCourseModuleAction({
        moduleId,
        programId,
        title: editModuleTitle.trim(),
        description: editModuleDesc.trim() || null,
        priceIdr: Math.round(editModulePrice),
        sortOrder: Math.round(editModuleSort) || 0,
        isPublished: editModulePublished,
      })

      if (res.success) {
        showFeedback("success", `Modul "${res.data.title}" berhasil diperbarui!`)
        setEditingModuleId(null)
        await refreshAfterWrite()
      } else {
        showFeedback("error", res.error || "Gagal memperbarui modul")
      }
    } catch (err: any) {
      showFeedback("error", err.message || "Kesalahan server saat memperbarui modul")
    } finally {
      setIsUpdatingModule(false)
    }
  }

  // Archive module (soft delete)
  const handleArchiveModule = async (moduleId: string, title: string) => {
    if (!window.confirm(`Arsipkan modul "${title}"? Modul tidak akan tampil di katalog checkout modular.`)) {
      return
    }

    try {
      const res = await archiveCourseModuleAction(moduleId, programId)
      if (res.success) {
        showFeedback("success", `Modul "${title}" berhasil diarsipkan`)
        await refreshAfterWrite()
      } else {
        showFeedback("error", res.error || "Gagal mengarsipkan modul")
      }
    } catch (err: any) {
      showFeedback("error", err.message || "Kesalahan server")
    }
  }

  // Handle lesson creation
  const handleCreateLesson = async (moduleId: string) => {
    if (!newLessonTitle.trim()) {
      showFeedback("error", "Judul video pelajaran tidak boleh kosong")
      return
    }

    setIsSubmittingLesson(true)
    try {
      const res = await createCourseModuleLessonAction({
        programId,
        moduleId,
        title: newLessonTitle.trim(),
        description: newLessonDesc.trim() || null,
        videoUrl: newLessonVideoUrl.trim() || null,
        sortOrder: Math.round(newLessonSort) || 0,
        isPublished: newLessonPublished,
      })

      if (res.success) {
        showFeedback("success", `Video "${res.data.title}" berhasil ditambahkan!`)
        setNewLessonTitle("")
        setNewLessonDesc("")
        setNewLessonVideoUrl("")
        setNewLessonSort(1)
        setNewLessonPublished(true)
        setAddingLessonModuleId(null)
        await refreshAfterWrite()
      } else {
        showFeedback("error", res.error || "Gagal menambahkan pelajaran")
      }
    } catch (err: any) {
      showFeedback("error", err.message || "Kesalahan server saat membuat pelajaran")
    } finally {
      setIsSubmittingLesson(false)
    }
  }

  // Start editing lesson
  const startEditingLesson = (lesson: AdminModuleWithLessons['lessons'][number]) => {
    setEditingLessonId(lesson.id)
    setEditingLinked(lesson.curriculum_source_id ? {
      id: lesson.id, module_id: lesson.module_id, updated_at: lesson.updated_at, is_published: lesson.is_published,
    } : null)
    setEditLessonTitle(lesson.title)
    setEditLessonDesc(lesson.description || "")
    setEditLessonVideoUrl(lesson.video_url || "")
    setEditLessonSort(lesson.sort_order)
    setEditLessonPublished(lesson.is_published)
  }

  // Save lesson edit
  const handleUpdateLesson = async (lessonId: string, moduleId: string, linked: boolean) => {
    if (linked && (!editingLinked || staleLinkedEdit || editingLinked.id !== lessonId || editingLinked.module_id !== moduleId)) return
    if (!editLessonTitle.trim()) {
      showFeedback("error", "Judul video pelajaran tidak boleh kosong")
      return
    }

    setIsUpdatingLesson(true)
    try {
      const res = await updateCourseModuleLessonAction({
        lessonId,
        moduleId,
        programId,
        title: editLessonTitle.trim(),
        description: editLessonDesc.trim() || null,
        videoUrl: linked ? null : editLessonVideoUrl.trim() || null,
        ...(linked && editingLinked ? { expectedLinked: { updated_at: editingLinked.updated_at, is_published: editingLinked.is_published } } : {}),
        sortOrder: Math.round(editLessonSort) || 0,
        isPublished: editLessonPublished,
      })

      if (res.success) {
        showFeedback("success", `Video "${res.data.title}" berhasil diperbarui!`)
        setEditingLessonId(null)
        await refreshAfterWrite()
      } else {
        showFeedback("error", res.error || "Gagal memperbarui pelajaran")
        if (linked) await loadModules()
      }
    } catch (err: any) {
      showFeedback("error", err.message || "Kesalahan server saat memperbarui pelajaran")
    } finally {
      setIsUpdatingLesson(false)
    }
  }

  // Publish every draft lesson of a published module, one at a time
  const handlePublishAllLessons = async (mod: AdminModuleWithLessons) => {
    if (bulkPublishingModuleId || !mod.is_published) return
    const drafts = mod.lessons.filter((les) => !les.is_published)
    if (drafts.length === 0) return
    if (!window.confirm(`Terbitkan ${drafts.length} video draf pada modul "${mod.title}"? Pembeli modul ini akan langsung dapat melihat video tersebut.`)) {
      return
    }

    setBulkPublishingModuleId(mod.id)
    setBulkPublishResult(null)
    const failures: { title: string; error: string }[] = []
    let succeeded = 0
    try {
      for (const les of drafts) {
        try {
          const linked = Boolean(les.curriculum_source_id)
          const res = await updateCourseModuleLessonAction({
            lessonId: les.id,
            moduleId: mod.id,
            programId,
            title: les.title,
            description: les.description || null,
            videoUrl: linked ? null : les.video_url || null,
            ...(linked ? { expectedLinked: { updated_at: les.updated_at, is_published: les.is_published } } : {}),
            sortOrder: les.sort_order,
            isPublished: true,
          })
          if (res.success) succeeded++
          else failures.push({ title: les.title, error: res.error || "Gagal menerbitkan video" })
        } catch (err: any) {
          failures.push({ title: les.title, error: err?.message || "Kesalahan server" })
        }
      }
      if (failures.length === 0) {
        showFeedback("success", `Semua video (${succeeded}) pada modul "${mod.title}" berhasil diterbitkan!`)
      } else {
        setBulkPublishResult({ moduleId: mod.id, failures })
      }
      if (succeeded > 0) await refreshAfterWrite()
    } finally {
      setBulkPublishingModuleId(null)
    }
  }

  // Archive lesson (soft delete)
  const handleArchiveLesson = async (lessonId: string, moduleId: string, title: string) => {
    if (!window.confirm(`Arsipkan video pelajaran "${title}"?`)) {
      return
    }

    try {
      const res = await archiveCourseModuleLessonAction(lessonId, moduleId, programId)
      if (res.success) {
        showFeedback("success", `Video "${title}" berhasil diarsipkan`)
        await refreshAfterWrite()
      } else {
        showFeedback("error", res.error || "Gagal mengarsipkan pelajaran")
      }
    } catch (err: any) {
      showFeedback("error", err.message || "Kesalahan server")
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Explanatory Banner */}
      <div className="bg-gradient-to-r from-sky-50 via-blue-50 to-indigo-50 border border-sky-200 rounded-xl p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
            <Layers className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-slate-900 text-base">
                Manajemen Modul & Video Kursus (Paket 1: Self Paced)
              </h3>
              <span className="px-2 py-0.5 bg-sky-100 text-sky-800 text-[11px] font-bold rounded-full">
                Modular Commerce
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
              Atur modul materi mandiri dan video pelajaran di sini. Pembeli Paket 1 (Self Paced) dapat memilih
              modul secara bebas di checkout dan total biaya akan dijumlahkan secara dinamis berdasarkan harga
              masing-masing modul yang aktif.
            </p>
          </div>
        </div>
      </div>

      {/* Global Action Feedback Alert */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2 text-sm transition-all ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          )}
          <span className="flex-1 font-medium">{feedback.message}</span>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs text-slate-400 hover:text-slate-600 px-1 py-0.5"
          >
            ✕
          </button>
        </div>
      )}

      {staleLinkedEdit && <p role="alert" className="text-sm text-rose-700">Data video Kurikulum telah berubah. Buka ulang formulir edit.</p>}

      {/* Control bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Daftar Modul ({modules.length})
          </span>
          {modules.length > 0 && (
            <span className="text-xs text-slate-400">
              • Total video: {modules.reduce((sum, m) => sum + (m.lessons?.length || 0), 0)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!isAddingModule && (
            <Button
              onClick={() => {
                setNewModuleSort(modules.length + 1)
                setIsAddingModule(true)
              }}
              size="sm"
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs h-8 px-3 font-semibold shadow-sm"
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Tambah Modul Baru
            </Button>
          )}
        </div>
      </div>

      {/* New Module Form */}
      {isAddingModule && (
        <form
          onSubmit={handleCreateModule}
          className="bg-slate-50 border-2 border-dashed border-blue-300 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-600" /> Tambah Modul Baru
            </h4>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsAddingModule(false)}
              className="h-7 text-xs text-slate-500 hover:text-slate-700"
            >
              Batal
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <label className="text-xs font-bold text-slate-600 block mb-1">
                Judul Modul <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={newModuleTitle}
                onChange={(e) => setNewModuleTitle(e.target.value)}
                placeholder="Contoh: Modul 1 - Fundamental UI/UX Design"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="md:col-span-3">
              <label className="text-xs font-bold text-slate-600 block mb-1">
                Harga IDR <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                required
                min={1}
                step={1}
                value={newModulePrice}
                onChange={(e) => setNewModulePrice(Math.max(1, parseInt(e.target.value) || 0))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="text-[11px] text-slate-500 mt-0.5 block">
                {formatPrice(newModulePrice || 0)}
              </span>
            </div>
            <div className="md:col-span-3">
              <label className="text-xs font-bold text-slate-600 block mb-1">Urutan Tampil</label>
              <input
                type="number"
                min={0}
                value={newModuleSort}
                onChange={(e) => setNewModuleSort(parseInt(e.target.value) || 0)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">Deskripsi Singkat Modul</label>
            <textarea
              rows={2}
              value={newModuleDesc}
              onChange={(e) => setNewModuleDesc(e.target.value)}
              placeholder="Jelaskan kompetensi atau materi yang dipelajari dalam modul ini..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={newModulePublished}
                onChange={(e) => setNewModulePublished(e.target.checked)}
                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
              />
              Publikasikan langsung (dapat dibeli di checkout)
            </label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsAddingModule(false)}
                className="h-8 text-xs text-slate-600"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingModule}
                size="sm"
                className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs px-4 font-semibold shadow-sm"
              >
                {isSubmittingModule ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 mr-1.5" />}
                Simpan Modul
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="py-12 flex flex-col items-center justify-center text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600 mb-2" />
          <p className="text-xs">Memuat modul & materi kurikulum...</p>
        </div>
      )}

      {/* Empty state */}
      {!isLoading && modules.length === 0 && !isAddingModule && (
        <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center bg-slate-50/50">
          <Layers className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <h4 className="font-semibold text-slate-700 text-sm">Belum Ada Modul Modular</h4>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            Buat modul pertama untuk mengaktifkan pilihan modular pada Paket 1 (Self Paced).
          </p>
          <Button
            onClick={() => {
              setNewModuleSort(1)
              setIsAddingModule(true)
            }}
            size="sm"
            className="mt-4 bg-blue-600 hover:bg-blue-700 text-white text-xs h-8 px-3 font-semibold"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Tambah Modul Sekarang
          </Button>
        </div>
      )}

      {/* Modules List Accordion */}
      {!isLoading && modules.length > 0 && (
        <div className="space-y-4">
          {modules.map((mod, modIdx) => {
            const isExpanded = !!expandedModules[mod.id]
            const isEditingThisMod = editingModuleId === mod.id
            const lessonCount = mod.lessons?.length || 0

            return (
              <div
                key={mod.id}
                className={`border rounded-xl bg-white shadow-sm transition-all overflow-hidden ${
                  mod.is_published ? "border-slate-200" : "border-amber-200 bg-amber-50/20"
                }`}
              >
                {/* Module Header Bar */}
                <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/60 border-b border-slate-100">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      {modIdx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-slate-900 text-sm sm:text-base leading-snug">
                          {mod.title}
                        </h4>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-full uppercase tracking-wider ${
                            mod.is_published
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {mod.is_published ? "Dipublikasikan" : "Draft / Nonaktif"}
                        </span>
                        <span className="text-xs font-semibold px-2 py-0.5 bg-slate-200 text-slate-700 rounded-md">
                          Urutan: {mod.sort_order}
                        </span>
                      </div>
                      {mod.description && (
                        <p className="text-xs text-slate-600 mt-1 line-clamp-2">{mod.description}</p>
                      )}
                    </div>
                  </div>

                  {/* Price & Action Buttons */}
                  <div className="flex items-center justify-between md:justify-end gap-3 pt-2 md:pt-0 border-t md:border-t-0 border-slate-200/60 shrink-0">
                    <div className="text-right">
                      <div className="font-extrabold text-blue-700 text-sm sm:text-base font-mono">
                        {formatPrice(mod.price_idr)}
                      </div>
                      <div className="text-[11px] text-slate-500 font-medium">
                        {lessonCount} video materi
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => (isEditingThisMod ? setEditingModuleId(null) : startEditingModule(mod))}
                        className="h-8 w-8 p-0 text-slate-500 hover:text-blue-600 hover:bg-blue-50"
                        title="Edit Modul"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleArchiveModule(mod.id, mod.title)}
                        className="h-8 w-8 p-0 text-slate-400 hover:text-amber-600 hover:bg-amber-50"
                        title="Arsipkan Modul (Soft delete)"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleModuleExpand(mod.id)}
                        className="h-8 w-8 p-0 text-slate-500 hover:text-slate-800"
                        title={isExpanded ? "Tutup Materi" : "Lihat Materi"}
                      >
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Inline Module Editor (if editing) */}
                {isEditingThisMod && (
                  <div className="p-4 sm:p-5 bg-blue-50/50 border-b border-blue-200 space-y-3">
                    <h5 className="text-xs font-bold text-blue-900 uppercase tracking-wider">
                      Edit Modul: {mod.title}
                    </h5>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                      <div className="md:col-span-6">
                        <label className="text-xs font-bold text-slate-600 block mb-1">Judul Modul</label>
                        <input
                          type="text"
                          value={editModuleTitle}
                          onChange={(e) => setEditModuleTitle(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                      <div className="md:col-span-3">
                        <label className="text-xs font-bold text-slate-600 block mb-1">Harga IDR</label>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={editModulePrice}
                          onChange={(e) => setEditModulePrice(Math.max(1, parseInt(e.target.value) || 0))}
                          className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                        />
                        <span className="text-[11px] text-slate-500 mt-0.5 block">
                          {formatPrice(editModulePrice || 0)}
                        </span>
                      </div>
                      <div className="md:col-span-3">
                        <label className="text-xs font-bold text-slate-600 block mb-1">Urutan</label>
                        <input
                          type="number"
                          min={0}
                          value={editModuleSort}
                          onChange={(e) => setEditModuleSort(parseInt(e.target.value) || 0)}
                          className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-600 block mb-1">Deskripsi</label>
                      <textarea
                        rows={2}
                        value={editModuleDesc}
                        onChange={(e) => setEditModuleDesc(e.target.value)}
                        className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={editModulePublished}
                          onChange={(e) => setEditModulePublished(e.target.checked)}
                          className="w-4 h-4 rounded text-blue-600 border-slate-300"
                        />
                        Status Publikasi (Bisa dibeli)
                      </label>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditingModuleId(null)}
                          className="h-8 text-xs text-slate-600"
                        >
                          Batal
                        </Button>
                        <Button
                          onClick={() => handleUpdateModule(mod.id)}
                          disabled={isUpdatingModule}
                          size="sm"
                          className="bg-blue-600 hover:bg-blue-700 text-white h-8 text-xs px-4 font-semibold"
                        >
                          {isUpdatingModule ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                          Simpan Perubahan
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Lessons Section (Accordion Body) */}
                {isExpanded && (
                  <div className="p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Video className="w-3.5 h-3.5 text-blue-600" />
                        Video Pelajaran ({lessonCount})
                      </h5>
                      <div className="flex items-center gap-1">
                      {mod.is_published && mod.lessons.some((les) => !les.is_published) && (
                        <Button
                          onClick={() => handlePublishAllLessons(mod)}
                          disabled={bulkPublishingModuleId === mod.id}
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                        >
                          {bulkPublishingModuleId === mod.id ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
                          {`Terbitkan semua video (${mod.lessons.filter((les) => !les.is_published).length})`}
                        </Button>
                      )}
                      {addingLessonModuleId !== mod.id && (
                        <Button
                          onClick={() => {
                            setNewLessonSort(lessonCount + 1)
                            setAddingLessonModuleId(mod.id)
                          }}
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs font-semibold text-blue-700 hover:bg-blue-50 hover:text-blue-800"
                        >
                          <Plus className="w-3 h-3 mr-1" />
                          Tambah Video
                        </Button>
                      )}
                      </div>
                    </div>

                    {bulkPublishResult?.moduleId === mod.id && (
                      <div role="alert" className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800 space-y-1">
                        <p className="font-semibold">Sebagian video gagal diterbitkan:</p>
                        <ul className="list-disc pl-4">
                          {bulkPublishResult.failures.map((f, i) => (
                            <li key={i}>{f.title}: {f.error}</li>
                          ))}
                        </ul>
                        <button
                          type="button"
                          onClick={() => { setBulkPublishResult(null); void loadModules() }}
                          className="underline font-semibold"
                        >
                          Muat ulang modul
                        </button>
                      </div>
                    )}

                    {/* Add Lesson Form */}
                    {addingLessonModuleId === mod.id && (
                      <div className="bg-slate-50 border border-blue-200 rounded-lg p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-blue-900">
                            Tambah Video Baru ke {mod.title}
                          </span>
                          <button
                            onClick={() => setAddingLessonModuleId(null)}
                            className="text-xs text-slate-400 hover:text-slate-600"
                          >
                            ✕
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                          <div className="sm:col-span-8">
                            <label className="text-xs font-semibold text-slate-600 block mb-1">
                              Judul Video Materi <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={newLessonTitle}
                              onChange={(e) => setNewLessonTitle(e.target.value)}
                              placeholder="Contoh: 01. Pengantar Design Thinking"
                              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="text-xs font-semibold text-slate-600 block mb-1">
                              Urutan Video
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={newLessonSort}
                              onChange={(e) => setNewLessonSort(parseInt(e.target.value) || 0)}
                              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-slate-600 block mb-1">
                            URL Video Materi (YouTube / Vimeo / Cloudflare Stream)
                          </label>
                          <input
                            type="url"
                            value={newLessonVideoUrl}
                            onChange={(e) => setNewLessonVideoUrl(e.target.value)}
                            placeholder="https://..."
                            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                          />
                          <span className="text-[11px] text-slate-400 mt-0.5 block">
                            URL ini terlindungi aman dan hanya dapat diakses pembeli yang telah memiliki hak modul ini.
                          </span>
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-slate-600 block mb-1">
                            Deskripsi Singkat / Catatan Sesi
                          </label>
                          <textarea
                            rows={2}
                            value={newLessonDesc}
                            onChange={(e) => setNewLessonDesc(e.target.value)}
                            placeholder="Poin-poin bahasan dalam video ini..."
                            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>

                        <div className="flex items-center justify-between pt-1">
                          <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={newLessonPublished}
                              onChange={(e) => setNewLessonPublished(e.target.checked)}
                              className="w-3.5 h-3.5 rounded text-blue-600 border-slate-300"
                            />
                            Publikasikan video
                          </label>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setAddingLessonModuleId(null)}
                              className="h-7 text-xs text-slate-600"
                            >
                              Batal
                            </Button>
                            <Button
                              type="button"
                              onClick={() => handleCreateLesson(mod.id)}
                              disabled={isSubmittingLesson}
                              size="sm"
                              className="bg-blue-600 hover:bg-blue-700 text-white h-7 text-xs px-3 font-semibold"
                            >
                              {isSubmittingLesson ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
                              Simpan Video
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Lessons list */}
                    {lessonCount === 0 && addingLessonModuleId !== mod.id ? (
                      <p className="text-xs text-slate-400 italic py-2">
                        Belum ada video pelajaran pada modul ini. Klik &quot;Tambah Video&quot; untuk menambahkan materi.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {mod.lessons.map((les, lesIdx) => {
                          const isLinked = Boolean(les.curriculum_source_id)
                          const canEdit = !isLinked || mod.is_published || !les.is_published
                          const isEditingThisLesson = editingLessonId === les.id

                          if (isEditingThisLesson && canEdit && !staleLinkedEdit) {
                            return (
                              <div
                                key={les.id}
                                className="bg-amber-50/50 border border-amber-300 rounded-lg p-3 space-y-3"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-amber-900">
                                    Edit Video: {les.title}
                                  </span>
                                  <button
                                    onClick={() => setEditingLessonId(null)}
                                    className="text-xs text-slate-400 hover:text-slate-600"
                                  >
                                    ✕
                                  </button>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                                  <div className="sm:col-span-8">
                                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                                      Judul Video
                                    </label>
                                    <input
                                      type="text"
                                      value={editLessonTitle}
                                      onChange={(e) => setEditLessonTitle(e.target.value)}
                                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                    />
                                  </div>
                                  <div className="sm:col-span-4">
                                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                                      Urutan
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      value={editLessonSort}
                                      onChange={(e) => setEditLessonSort(parseInt(e.target.value) || 0)}
                                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                                    />
                                  </div>
                                </div>
                                {isLinked ? (
                                  <p className="text-xs text-slate-600">Dari Kurikulum. Ubah Video Full atau penempatannya di tab Kurikulum.</p>
                                ) : (
                                  <div>
                                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                                      URL Video Materi
                                    </label>
                                    <input
                                      type="url"
                                      value={editLessonVideoUrl}
                                      onChange={(e) => setEditLessonVideoUrl(e.target.value)}
                                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                                    />
                                  </div>
                                )}
                                <div>
                                  <label className="text-xs font-semibold text-slate-600 block mb-1">
                                    Deskripsi
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={editLessonDesc}
                                    onChange={(e) => setEditLessonDesc(e.target.value)}
                                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                  />
                                </div>
                                <div className="flex items-center justify-between pt-1">
                                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                                    <input
                                      type="checkbox"
                                      checked={editLessonPublished}
                                      disabled={isLinked && (les.is_published || !mod.is_published)}
                                      onChange={(e) => setEditLessonPublished(e.target.checked)}
                                      className="w-3.5 h-3.5 rounded text-blue-600 border-slate-300"
                                    />
                                    {isLinked && !mod.is_published ? "Terbitkan modul terlebih dahulu" : "Publikasikan"}
                                  </label>
                                  <div className="flex items-center gap-2">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setEditingLessonId(null)}
                                      className="h-7 text-xs text-slate-600"
                                    >
                                      Batal
                                    </Button>
                                    <Button
                                      onClick={() => handleUpdateLesson(les.id, mod.id, isLinked)}
                                      disabled={isUpdatingLesson}
                                      size="sm"
                                      className="bg-blue-600 hover:bg-blue-700 text-white h-7 text-xs px-3 font-semibold"
                                    >
                                      {isUpdatingLesson ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
                                      Simpan
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            )
                          }

                          return (
                            <div
                              key={les.id}
                              className={`flex items-center justify-between gap-3 p-3 rounded-lg border text-xs transition-colors ${
                                les.is_published
                                  ? "bg-slate-50/70 border-slate-200"
                                  : "bg-amber-50/40 border-amber-200 opacity-70"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <span className="w-5 h-5 rounded bg-slate-200 text-slate-600 font-bold text-[10px] flex items-center justify-center shrink-0">
                                  {lesIdx + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-semibold text-slate-900 truncate">
                                      {les.title}
                                    </span>
                                    {!les.is_published && (
                                      <span className="px-1.5 py-0.2 bg-amber-100 text-amber-800 text-[9px] font-bold rounded">
                                        Draft
                                      </span>
                                    )}
                                    {isLinked && <span className="rounded bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-800">Dari Kurikulum</span>}
                                    {!isLinked && les.video_url && (
                                      <a
                                        href={les.video_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[10px] text-blue-600 hover:underline flex items-center gap-0.5"
                                        title="Buka link video"
                                      >
                                        <ExternalLink className="w-2.5 h-2.5" />
                                        URL Video
                                      </a>
                                    )}
                                  </div>
                                  {isLinked && <p className="mt-0.5 text-slate-600">Pindahkan atau lepaskan video di tab Kurikulum.{!canEdit && " Terbitkan modul untuk mengedit detail video."}</p>}
                                  {les.description && (
                                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                      {les.description}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {canEdit && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => startEditingLesson(les)}
                                    disabled={bulkPublishingModuleId === mod.id}
                                    className="h-7 w-7 p-0 text-slate-400 hover:text-blue-600"
                                    title="Edit Video"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </Button>
                                )}
                                {!isLinked && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleArchiveLesson(les.id, mod.id, les.title)}
                                    className="h-7 w-7 p-0 text-slate-400 hover:text-amber-600"
                                    title="Arsipkan Video"
                                  >
                                    <Archive className="w-3 h-3" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
