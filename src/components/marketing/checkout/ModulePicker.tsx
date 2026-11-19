"use client"

import * as React from "react"
import {
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Video,
  AlertCircle,
  FileText,
} from "lucide-react"
import type { SafePublicModuleDTO } from "@/lib/module-commerce"

export interface ModulePickerProps {
  modules: SafePublicModuleDTO[]
  selectedModuleIds: string[]
  onChangeSelectedModuleIds: (moduleIds: string[]) => void
  ownedModuleIds?: string[]
  isLoading?: boolean
  error?: string | null
  className?: string
  hideFooter?: boolean
}

const formatPrice = (n: number): string =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n)

export function ModulePicker({
  modules,
  selectedModuleIds,
  onChangeSelectedModuleIds,
  ownedModuleIds = [],
  isLoading = false,
  error = null,
  className = "",
  hideFooter = false,
}: ModulePickerProps) {
  const [expandedPreviewModuleIds, setExpandedPreviewModuleIds] = React.useState<Record<string, boolean>>({})

  // Normalize owned IDs for reliable lookup
  const ownedSet = React.useMemo(() => {
    return new Set(ownedModuleIds.map((id) => id.toLowerCase()))
  }, [ownedModuleIds])

  // Filter available modules: published only
  const availableModules = React.useMemo(() => {
    return (modules || [])
      .filter((m) => m.is_published)
      .sort((a, b) => a.sort_order - b.sort_order)
  }, [modules])

  // Selectable modules are available modules that user does NOT yet own
  const selectableModules = React.useMemo(() => {
    return availableModules.filter((m) => !ownedSet.has(m.id.toLowerCase()))
  }, [availableModules, ownedSet])

  // Calculate live dynamic sum
  const dynamicTotalIdr = React.useMemo(() => {
    const selectedSet = new Set(selectedModuleIds.map((id) => id.toLowerCase()))
    return availableModules
      .filter((m) => selectedSet.has(m.id.toLowerCase()))
      .reduce((sum, m) => sum + m.price_idr, 0)
  }, [availableModules, selectedModuleIds])

  const isAllSelected =
    selectableModules.length > 0 &&
    selectableModules.every((m) => selectedModuleIds.includes(m.id))

  const handleToggleModule = (moduleId: string) => {
    if (ownedSet.has(moduleId.toLowerCase())) return

    if (selectedModuleIds.includes(moduleId)) {
      onChangeSelectedModuleIds(selectedModuleIds.filter((id) => id !== moduleId))
    } else {
      onChangeSelectedModuleIds([...selectedModuleIds, moduleId])
    }
  }

  const handleSelectAll = () => {
    onChangeSelectedModuleIds(selectableModules.map((m) => m.id))
  }

  const handleClearAll = () => {
    onChangeSelectedModuleIds([])
  }

  const togglePreview = (moduleId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setExpandedPreviewModuleIds((prev) => ({
      ...prev,
      [moduleId]: !prev[moduleId],
    }))
  }

  if (isLoading) {
    return (
      <div className={`p-8 rounded-2xl border border-slate-200 bg-white text-center ${className}`}>
        <div className="w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-xs text-slate-500 font-medium">Memuat katalog modul kurikulum...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className={`p-5 rounded-2xl border border-rose-200 bg-rose-50 text-rose-800 ${className}`}>
        <div className="flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-xs">
            <p className="font-bold">Gagal memuat modul</p>
            <p className="mt-0.5 text-rose-700">{error}</p>
          </div>
        </div>
      </div>
    )
  }

  if (availableModules.length === 0) {
    return (
      <div className={`p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center ${className}`}>
        <Layers className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <p className="text-sm font-bold text-slate-700">Modul Belum Tersedia</p>
        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
          Program ini belum memiliki modul pecahan yang tersedia untuk pembelajaran mandiri.
        </p>
      </div>
    )
  }

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Header with Quick Action Buttons */}
      <div className="bg-gradient-to-r from-orange-50/80 via-amber-50/50 to-white rounded-2xl border border-orange-200/80 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-orange-500 text-white flex items-center justify-center font-bold text-xs shadow-sm">
                <Layers className="w-4 h-4" />
              </span>
              <h3 className="font-bold text-slate-900 text-base">
                Pilih Modul Materi (Self Paced)
              </h3>
            </div>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Beli modul yang Anda butuhkan saja. Centang modul di bawah untuk menghitung total biaya secara transparan.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            {isAllSelected ? (
              <button
                type="button"
                onClick={handleClearAll}
                className="text-xs font-semibold text-slate-700 hover:text-slate-900 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                Hapus Semua
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSelectAll}
                className="text-xs font-semibold text-orange-700 hover:text-orange-900 px-3 py-1.5 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 transition-colors"
              >
                Pilih Semua ({selectableModules.length})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Modules Checklist */}
      <div className="space-y-3">
        {availableModules.map((mod, idx) => {
          const isOwned = ownedSet.has(mod.id.toLowerCase())
          const isSelected = selectedModuleIds.includes(mod.id)
          const isPreviewOpen = !!expandedPreviewModuleIds[mod.id]
          const lessonCount = mod.lessons?.length || 0
          const inputId = `module-check-${mod.id}`

          return (
            <div
              key={mod.id}
              className={`rounded-2xl border transition-all overflow-hidden ${
                isOwned
                  ? "border-slate-200 bg-slate-50/80 cursor-not-allowed opacity-80"
                  : isSelected
                  ? "border-orange-500 bg-orange-50/20 ring-1 ring-orange-500 shadow-sm"
                  : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/40"
              }`}
            >
              <div className="p-4 sm:p-5 flex items-start gap-3.5">
                {/* Accessible Native Checkbox */}
                <div className="pt-1 shrink-0">
                  <input
                    type="checkbox"
                    id={inputId}
                    checked={isOwned || isSelected}
                    disabled={isOwned}
                    onChange={() => handleToggleModule(mod.id)}
                    className="w-5 h-5 rounded border-slate-300 text-orange-600 focus:ring-orange-500 cursor-pointer disabled:cursor-not-allowed"
                    aria-label={`Pilih modul: ${mod.title}`}
                  />
                </div>

                {/* Module Details */}
                <div className="flex-1 min-w-0">
                  <label htmlFor={inputId} className="cursor-pointer block">
                    <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-bold text-orange-700 bg-orange-100/80 px-2.5 py-0.5 rounded-full">
                            Modul {idx + 1}
                          </span>
                          <h4 className="font-bold text-slate-900 text-sm sm:text-base">
                            {mod.title}
                          </h4>
                          {isOwned && (
                            <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <Check className="w-3 h-3" /> Sudah Dimiliki
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Price */}
                      <div className="text-left sm:text-right shrink-0 mt-1 sm:mt-0">
                        <span className="font-extrabold text-slate-900 text-base sm:text-lg font-mono">
                          {formatPrice(mod.price_idr)}
                        </span>
                      </div>
                    </div>

                    {mod.description && (
                      <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                        {mod.description}
                      </p>
                    )}
                  </label>

                  {/* Lesson Count & Syllabus Toggle */}
                  <div className="flex items-center gap-4 mt-3 pt-3 border-t border-slate-100">
                    <span className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
                      <Video className="w-3.5 h-3.5 text-slate-400" />
                      {lessonCount} pelajaran video
                    </span>

                    {lessonCount > 0 && (
                      <button
                        type="button"
                        onClick={(e) => togglePreview(mod.id, e)}
                        className="text-xs font-semibold text-orange-600 hover:text-orange-700 flex items-center gap-1 transition-colors"
                        aria-expanded={isPreviewOpen}
                      >
                        {isPreviewOpen ? "Tutup Silabus" : "Lihat Silabus & Deskripsi"}
                        {isPreviewOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Lesson Syllabus Details Accordion */}
              {isPreviewOpen && lessonCount > 0 && (
                <div className="bg-slate-50/90 border-t border-slate-100 px-4 sm:px-6 py-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <FileText className="w-3.5 h-3.5" />
                    Silabus Pelajaran ({lessonCount} Materi):
                  </div>
                  <div className="divide-y divide-slate-200/60 rounded-xl bg-white border border-slate-200/80 p-2 sm:p-3">
                    {mod.lessons.map((les, lesIdx) => (
                      <div
                        key={les.id}
                        className="py-2.5 px-2 first:pt-1 last:pb-1 text-xs text-slate-800"
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                            {lesIdx + 1}
                          </span>
                          <div className="flex-1 min-w-0">
                            <span className="font-semibold text-slate-900 block">
                              {les.title}
                            </span>
                            {les.description && (
                              <p className="text-slate-500 text-[11px] mt-0.5 leading-relaxed">
                                {les.description}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Dynamic Summary Footer (optional if standalone page has dedicated summary) */}
      {!hideFooter && (
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-300 font-medium">
                Subtotal Modul Terpilih:
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/40 text-xs font-bold">
                {selectedModuleIds.length} dari {selectableModules.length} Modul
              </span>
            </div>
            {selectedModuleIds.length === 0 ? (
              <p className="text-xs text-amber-300 mt-1 flex items-center gap-1 font-semibold">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                Pilih minimal 1 modul untuk melanjutkan
              </p>
            ) : (
              <p className="text-[11px] text-slate-400 mt-0.5">
                Harga dihitung otomatis dari modul yang Anda centang
              </p>
            )}
          </div>

          <div className="text-left sm:text-right shrink-0">
            <span className="text-xs text-slate-400 block sm:hidden">Total:</span>
            <span className="text-xl sm:text-2xl font-extrabold text-orange-400 font-mono">
              {formatPrice(dynamicTotalIdr)}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
