"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import { useRouter, Link } from "@/i18n/routing"
import {
  Layers,
  ShieldCheck,
  CheckCircle,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  Info,
} from "lucide-react"
import { ModulePicker } from "@/components/marketing/checkout/ModulePicker"
import type { SafePublicModuleDTO } from "@/lib/module-commerce"
import {
  parseModuleSelectionParam,
  formatModuleSelectionParam,
  validateModuleSelectionAgainstCatalog,
  calculateSelectedModulesTotal,
} from "@/lib/module-selection"

export interface ModularLandingClientProps {
  program: {
    id: string
    slug: string
    name: string
    short_name?: string | null
    description: string
    price?: number
    original_price?: number
  }
  modules: SafePublicModuleDTO[]
  userOwnedModuleIds?: string[]
  catalogError?: string | null
}

const formatPrice = (n: number): string =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n)

export function ModularLandingClient({
  program,
  modules,
  userOwnedModuleIds = [],
  catalogError = null,
}: ModularLandingClientProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const programIdentifier = program.slug || program.id

  // Map published modules
  const publishedModules = React.useMemo(() => {
    return (modules || []).filter((m) => m.is_published)
  }, [modules])

  // Initialize selection and URL error validation from query parameter
  const rawModulesQuery = searchParams.get("modules")
  const initialParsed = React.useMemo(() => {
    return parseModuleSelectionParam(rawModulesQuery)
  }, [rawModulesQuery])

  const initialValidation = React.useMemo(() => {
    if (initialParsed.error) {
      return { valid: false, selectedModules: [], error: initialParsed.error }
    }
    if (initialParsed.validIds.length === 0) {
      return { valid: true, selectedModules: [] }
    }
    return validateModuleSelectionAgainstCatalog(
      initialParsed.validIds,
      publishedModules,
      program.id
    )
  }, [initialParsed, publishedModules, program.id])

  const [selectedModuleIds, setSelectedModuleIds] = React.useState<string[]>(
    () => initialParsed.validIds
  )
  const [selectionError, setSelectionError] = React.useState<string | null>(
    () => initialParsed.error || initialValidation.error || null
  )
  const [prevQuery, setPrevQuery] = React.useState<string | null>(rawModulesQuery)

  // Synchronize state when query parameter changes (Adjust state during render per React pattern)
  if (rawModulesQuery !== prevQuery) {
    setPrevQuery(rawModulesQuery)
    const parsed = parseModuleSelectionParam(rawModulesQuery)
    if (parsed.error) {
      setSelectionError(parsed.error)
      setSelectedModuleIds(parsed.validIds)
    } else {
      const val = validateModuleSelectionAgainstCatalog(
        parsed.validIds,
        publishedModules,
        program.id
      )
      if (!val.valid) {
        setSelectionError(val.error || "Pilihan modul tidak valid")
        setSelectedModuleIds(parsed.validIds)
      } else {
        setSelectedModuleIds(parsed.validIds)
        setSelectionError(null)
      }
    }
  }

  // Synchronize URL search params if selection changes
  React.useEffect(() => {
    if (selectionError) return
    const currentInUrl = searchParams.get("modules") || ""
    const formatted = selectedModuleIds.length > 0 ? formatModuleSelectionParam(selectedModuleIds) : ""
    if (formatted !== currentInUrl) {
      const nextParams = new URLSearchParams(searchParams.toString())
      if (formatted) {
        nextParams.set("modules", formatted)
      } else {
        nextParams.delete("modules")
      }
      const qs = nextParams.toString()
      router.replace(qs ? `?${qs}` : "?", { scroll: false })
    }
  }, [selectedModuleIds, selectionError, searchParams, router])

  // Resolve current active selection against catalog
  const catalogValidation = React.useMemo(() => {
    if (selectionError) {
      return { valid: false, selectedModules: [], error: selectionError }
    }
    return validateModuleSelectionAgainstCatalog(
      selectedModuleIds,
      publishedModules,
      program.id
    )
  }, [selectedModuleIds, publishedModules, program.id, selectionError])

  const activeError = selectionError || catalogValidation.error || null
  const hasValidSelection =
    !activeError &&
    catalogValidation.valid &&
    selectedModuleIds.length > 0 &&
    catalogValidation.selectedModules.length > 0

  // Total safe IDR sum
  const dynamicTotalIdr = React.useMemo(() => {
    return calculateSelectedModulesTotal(catalogValidation.selectedModules)
  }, [catalogValidation.selectedModules])

  // Handle user toggle selection and synchronize to URL search params
  const handleSelectionChange = (newIds: string[]) => {
    if (newIds.length > 50) {
      setSelectionError("Pilihan modul melebihi batas maksimum (50 modul)")
      setSelectedModuleIds(newIds)
      return
    }

    const val = validateModuleSelectionAgainstCatalog(newIds, publishedModules, program.id)
    if (!val.valid) {
      setSelectionError(val.error || "Pilihan modul tidak valid")
      setSelectedModuleIds(newIds)
      return
    }

    setSelectionError(null)
    setSelectedModuleIds(newIds)

    const nextParams = new URLSearchParams(searchParams.toString())
    if (newIds.length > 0) {
      nextParams.set("modules", formatModuleSelectionParam(newIds))
    } else {
      nextParams.delete("modules")
    }
    const qs = nextParams.toString()
    router.replace(qs ? `?${qs}` : "?", { scroll: false })
  }

  // Navigate to checkout for order review
  const handleProceedToCheckout = () => {
    if (!hasValidSelection || activeError) return
    const formatted = formatModuleSelectionParam(selectedModuleIds)
    router.push(
      `/checkout?program=${encodeURIComponent(programIdentifier)}&tier=junior&modules=${encodeURIComponent(
        formatted
      )}`
    )
  }

  return (
    <div className="min-h-screen bg-[var(--color-paper)]">
      {/* Hero Section */}
      <section className="relative bg-gradient-to-b from-slate-950 via-slate-900 to-indigo-950 text-white pt-24 pb-16 lg:pt-32 lg:pb-24 overflow-hidden">
        {/* Subtle decorative background grids */}
        <div
          aria-hidden
          className="absolute inset-0 opacity-10 pointer-events-none"
          style={{
            backgroundImage: "radial-gradient(circle at 20% 40%, rgba(249, 115, 22, 0.4) 0%, transparent 60%)",
          }}
        />
        <div
          aria-hidden
          className="absolute -top-24 right-0 w-96 h-96 bg-orange-500/10 rounded-full blur-3xl pointer-events-none"
        />

        <div className="max-w-[1200px] mx-auto px-6 relative z-10">
          {/* Breadcrumbs */}
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-6 flex-wrap">
            <Link href="/" className="hover:text-white transition-colors flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" /> Beranda
            </Link>
            <span>/</span>
            <Link href={`/program/${encodeURIComponent(programIdentifier)}`} className="hover:text-white transition-colors">
              {program.short_name || program.name}
            </Link>
            <span>/</span>
            <span className="text-orange-400 font-semibold">Belajar Mandiri (Self Paced)</span>
          </div>

          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-orange-500/20 border border-orange-500/40 text-orange-300 font-bold text-xs uppercase tracking-wider mb-5">
              <Layers className="w-3.5 h-3.5 text-orange-400" />
              Paket 1: Belajar Mandiri (Self Paced)
            </div>

            <h1 className="font-display italic uppercase text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-[1.1] mb-5">
              PILIH MODUL SESUAI <br className="hidden sm:block" />
              <span className="text-orange-400">KEBUTUHAN BELAJAR ANDA</span>
            </h1>

            {/* Authoritative program description rendered */}
            <p className="text-slate-300 text-base sm:text-lg leading-relaxed font-medium mb-8">
              {program.description}
            </p>

            {/* Early landing notice: checkout preview available, final online payment not yet active */}
            <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs sm:text-sm leading-relaxed mb-8 flex items-start gap-3">
              <Info className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-amber-100">Informasi Pembelian Modul Mandiri:</p>
                <p className="mt-0.5 text-amber-200/90">
                  Pemilihan modul dan pratinjau checkout tersedia; pembayaran modul belum aktif secara daring. Anda dapat memilih modul untuk melihat rincian biaya sebelum mendaftar ke admin.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-white/10">
              <div className="flex items-start gap-2.5">
                <CheckCircle className="w-4 h-4 text-emerald-400 mt-1 shrink-0" />
                <span className="text-xs text-slate-300">Bayar hanya untuk modul yang Anda pilih</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle className="w-4 h-4 text-emerald-400 mt-1 shrink-0" />
                <span className="text-xs text-slate-300">Akses video materi pembelajaran mandiri</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle className="w-4 h-4 text-emerald-400 mt-1 shrink-0" />
                <span className="text-xs text-slate-300">Transparan tanpa biaya tersembunyi</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Layout */}
      <main className="max-w-[1200px] mx-auto px-6 py-12 lg:py-20 pb-32 lg:pb-24">
        {/* Catalog Error Banner */}
        {catalogError && (
          <div className="max-w-xl mx-auto p-6 rounded-2xl border border-rose-300 bg-rose-50 text-rose-900 mb-8 flex items-start gap-3">
            <AlertCircle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-bold text-sm">Gagal Memuat Katalog Modul</h2>
              <p className="text-xs text-rose-700 mt-1">{catalogError}</p>
            </div>
          </div>
        )}

        {/* Selection / URL Error Banner */}
        {activeError && (
          <div className="p-4 sm:p-5 rounded-2xl border-2 border-rose-300 bg-rose-50 text-rose-900 mb-8 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="font-bold text-sm">Pilihan Modul Tidak Valid</h3>
              <p className="text-xs text-rose-700 mt-0.5">{activeError}</p>
            </div>
          </div>
        )}

        {publishedModules.length === 0 && !catalogError ? (
          <div className="max-w-xl mx-auto p-10 rounded-3xl border border-dashed border-slate-300 bg-white text-center shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center mx-auto mb-4">
              <Layers className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 mb-2">Modul Belum Tersedia</h2>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              Program ini belum membuka pilihan modul pecahan untuk pembelian mandiri. Silakan cek kembali nanti atau lihat pilihan paket lengkap program.
            </p>
            <Link
              href={`/program/${encodeURIComponent(programIdentifier)}`}
              className="inline-flex items-center justify-center px-6 py-3 rounded-full bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm transition-colors"
            >
              Lihat Paket Program Lengkap
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left: Module Picker Cards */}
            <div className="lg:col-span-8 space-y-6">
              <div>
                <h2 className="font-display italic uppercase text-2xl font-black text-slate-900 tracking-tight">
                  Daftar Modul Kurikulum
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Centang modul di bawah. Anda dapat membuka silabus untuk melihat rincian topik pelajaran di setiap modul.
                </p>
              </div>

              <ModulePicker
                modules={publishedModules}
                selectedModuleIds={selectedModuleIds}
                onChangeSelectedModuleIds={handleSelectionChange}
                ownedModuleIds={userOwnedModuleIds}
                hideFooter={true}
              />
            </div>

            {/* Right: Desktop Sticky Order Summary Panel */}
            <div className="hidden lg:block lg:col-span-4">
              <div className="sticky top-28 rounded-3xl bg-slate-900 text-white p-6 shadow-xl border border-slate-800">
                <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-5">
                  <h3 className="font-bold text-base text-white">Ringkasan Pilihan</h3>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/30">
                    Self Paced
                  </span>
                </div>

                <div className="space-y-4 mb-6">
                  <div className="flex justify-between items-start text-xs">
                    <span className="text-slate-400">Program:</span>
                    <span className="text-slate-200 font-semibold text-right max-w-[65%] truncate">
                      {program.name}
                    </span>
                  </div>

                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-400">Modul Dipilih:</span>
                    <span className="font-bold text-orange-400">
                      {catalogValidation.selectedModules.length} dari {publishedModules.length} Modul
                    </span>
                  </div>

                  {/* Selected Modules Breakdown */}
                  {catalogValidation.selectedModules.length > 0 ? (
                    <div className="pt-3 border-t border-white/10 space-y-2 max-h-56 overflow-y-auto pr-1">
                      {catalogValidation.selectedModules.map((m, idx) => (
                        <div key={m.id} className="flex justify-between items-start text-xs text-slate-300 gap-2">
                          <span className="truncate flex-1">
                            {idx + 1}. {m.title}
                          </span>
                          <span className="font-mono text-slate-400 shrink-0 font-medium">
                            {formatPrice(m.price_idr)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                      <p className="font-semibold flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        Belum ada modul dipilih
                      </p>
                      <p className="text-[11px] text-amber-200/80 mt-1">
                        Centang minimal 1 modul di sebelah kiri untuk melanjutkan ke checkout.
                      </p>
                    </div>
                  )}
                </div>

                {/* Subtotal & Total */}
                <div className="border-t border-white/10 pt-4 mb-6">
                  <div className="flex justify-between items-end">
                    <div>
                      <span className="text-xs text-slate-400 block">Total Investasi</span>
                      <span className="text-xs text-slate-500">Dihitung dari modul terpilih</span>
                    </div>
                    <span className="text-2xl font-black text-white font-mono">
                      {formatPrice(dynamicTotalIdr)}
                    </span>
                  </div>
                </div>

                {/* CTA Button: Tinjau Ringkasan di Checkout (payment blocked notice) */}
                <button
                  type="button"
                  onClick={handleProceedToCheckout}
                  disabled={!hasValidSelection || !!activeError}
                  className="w-full py-4 px-6 rounded-2xl bg-orange-500 hover:bg-orange-600 disabled:bg-slate-800 disabled:text-slate-500 text-white font-extrabold text-sm transition-all shadow-lg hover:shadow-orange-500/20 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {activeError ? (
                    "Pilihan Modul Tidak Valid"
                  ) : selectedModuleIds.length === 0 ? (
                    "Pilih Minimal 1 Modul"
                  ) : (
                    <>
                      <span>Lanjut ke Checkout</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <p className="text-[11px] text-slate-400 text-center mt-4 flex items-center justify-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Pratinjau ringkasan pesanan sebelum konfirmasi admin
                </p>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Sticky Bottom CTA Bar */}
      {publishedModules.length > 0 && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-900/95 backdrop-blur-md text-white p-4 border-t border-slate-800 shadow-2xl">
          <div className="flex items-center justify-between gap-3 max-w-md mx-auto">
            <div>
              <span className="text-[11px] text-slate-400 block">
                {catalogValidation.selectedModules.length} Modul Dipilih
              </span>
              <span className="text-lg font-black text-orange-400 font-mono">
                {formatPrice(dynamicTotalIdr)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleProceedToCheckout}
              disabled={!hasValidSelection || !!activeError}
              className="py-3 px-5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-xs sm:text-sm transition-all disabled:cursor-not-allowed flex items-center gap-1.5 shrink-0"
            >
              <span>
                {activeError
                  ? "Pilihan Tidak Valid"
                  : selectedModuleIds.length === 0
                  ? "Pilih Modul"
                  : "Lanjut ke Checkout"}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
