"use client"

import * as React from "react"
import {
  ShoppingCart, TrendingUp, Clock, CheckCircle2, XCircle, AlertCircle,
  Loader2, ChevronDown, Filter, Search, Edit2, Video, Key, Users, Layers
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { reconcileGatewayPaymentAsAdminAction } from '@/app/[locale]/(marketing)/checkout/actions'
import { MidtransAdminPanel } from '@/components/marketing/checkout/MidtransAdminPanel'
import { canonicalPaymentProvider, isCanonicalOrder as classifyCanonicalOrder, isGatewayPayment } from '@/lib/payments/checkout-routing'
import {
  getAllOrders,
  getOrderStats,
  updateOrderStatus,
  getPaymentProofUrl,
  getProgramBatches,
  confirmCheckoutOrder,
  type CheckoutOrder,
} from "../actions"
import {
  parseAndValidateExpiry,
  classifyConfirmationReceipt,
  UNKNOWN_CONFIRMATION_MESSAGE,
} from "@/lib/checkout-confirmation"

const formatPrice = (n: number) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n)

const STATUS_MAP: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  needs_review: { label: 'Perlu peninjauan', color: 'bg-amber-50 text-amber-800 border-amber-200', icon: <AlertCircle className="w-3.5 h-3.5" /> },
  expired: { label: 'Kedaluwarsa', color: 'bg-slate-50 text-slate-600 border-slate-200', icon: <Clock className="w-3.5 h-3.5" /> },
  pending:   { label: "Menunggu",       color: "bg-amber-50 text-amber-700 border-amber-200",   icon: <Clock className="w-3.5 h-3.5" /> },
  confirmed: { label: "Dikonfirmasi",   color: "bg-blue-50 text-blue-700 border-blue-200",      icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  paid:      { label: "Lunas",          color: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  rejected:  { label: "Ditolak",        color: "bg-rose-50 text-rose-700 border-rose-200",     icon: <XCircle className="w-3.5 h-3.5" /> },
  cancelled: { label: "Dibatalkan",     color: "bg-red-50 text-red-700 border-red-200",         icon: <XCircle className="w-3.5 h-3.5" /> },
  refunded:  { label: "Refund",         color: "bg-slate-50 text-slate-600 border-slate-200",   icon: <AlertCircle className="w-3.5 h-3.5" /> },
}

const TIER_BADGE: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  junior:    { label: "Self Paced",          color: "bg-sky-50 text-sky-700 border-sky-200",       icon: <Video className="w-3 h-3" /> },
  expert:    { label: "Mentoring Plus",      color: "bg-violet-50 text-violet-700 border-violet-200", icon: <Video className="w-3 h-3" /> },
  complete:  { label: "Pro Bootcamp (BNSP)", color: "bg-amber-50 text-amber-700 border-amber-200",  icon: <Users className="w-3 h-3" /> },
  bootcamp:  { label: "Pro Bootcamp (BNSP)", color: "bg-amber-50 text-amber-700 border-amber-200",  icon: <Users className="w-3 h-3" /> },
}

// ================================================================
// ORDER DETAIL + GRANT ACCESS MODAL
// ================================================================
function OrderModal({
  order,
  initialReviewWarning,
  initialInFlight,
  onSetReviewWarning,
  onSetInFlight,
  onClose,
  onRefresh,
}: {
  order: CheckoutOrder
  initialReviewWarning?: string
  initialInFlight?: boolean
  onSetReviewWarning?: (orderId: string, warning: string) => void
  onSetInFlight?: (orderId: string, inFlight: boolean) => void
  onClose: () => void
  onRefresh: () => Promise<void>
}) {
  const [status, setStatus] = React.useState(order.status)
  const [adminNotes, setAdminNotes] = React.useState(order.admin_notes ?? "")
  const [rejectedReason, setRejectedReason] = React.useState((order as any).rejected_reason ?? "")
  const [isSaving, setIsSaving] = React.useState(Boolean(initialInFlight))
  const [proofUrl, setProofUrl] = React.useState<string | null>(null)
  const [loadingProof, setLoadingProof] = React.useState(false)

  // Batches state
  const [batches, setBatches] = React.useState<{id: string, name: string}[]>([])
  const [selectedBatch, setSelectedBatch] = React.useState("")
  const [lmsProgramId, setLmsProgramId] = React.useState<string | null>(null)
  const [loadingBatches, setLoadingBatches] = React.useState(false)
  const [grantError, setGrantError] = React.useState<string | null>(null)

  const isCanonicalOrder = classifyCanonicalOrder(order)
  const isModularOrder = order.order_kind === "modular"
  const isVideoTier = !isCanonicalOrder && !isModularOrder && order.tier_type === "junior"
  const isMentoringOrBootcamp = !isCanonicalOrder && !isModularOrder && (order.tier_type === "expert" || order.tier_type === "bootcamp" || order.tier_type === "complete")
  const isBootcamp  = isMentoringOrBootcamp
  const tierMeta    = isModularOrder
    ? { label: order.tier_label || "Modular", color: "bg-teal-50 text-teal-700 border-teal-200", icon: <Layers className="w-3 h-3" /> }
    : (TIER_BADGE[order.tier_type] ?? TIER_BADGE.bootcamp)
  const isAlreadyGranted = (order as any).access_granted === true

  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!isSavingRef.current) onClose()
      }
    }
    document.addEventListener("keydown", handler)
    return () => document.removeEventListener("keydown", handler)
  }, [onClose])

  React.useEffect(() => {
    if (!isCanonicalOrder && order.payment_proof_url) {
      setLoadingProof(true)
      getPaymentProofUrl(order.payment_proof_url)
        .then(url => setProofUrl(url))
        .finally(() => setLoadingProof(false))
    }
  }, [order.payment_proof_url, isCanonicalOrder])

  React.useEffect(() => {
    if (isMentoringOrBootcamp) {
      setLoadingBatches(true)
      getProgramBatches(order.program_id).then(res => {
        if (res.success) {
          setLmsProgramId(res.lmsProgramId || null)
          setBatches(res.batches || [])
          if (res.batches && res.batches.length > 0) {
            setSelectedBatch(res.batches[0].id)
          }
        }
        setLoadingBatches(false)
      })
    }
  }, [isMentoringOrBootcamp, order.program_id])

  // Masa aktif akses video
  const getDefaultExpiryDate = (months: number) => {
    const d = new Date()
    d.setMonth(d.getMonth() + months)
    return d.toISOString().split("T")[0]
  }

  const initialVa = Array.isArray(order.video_access) && order.video_access.length > 0 ? order.video_access[0] : null
  const initialExpiry = initialVa ? (initialVa.expires_at ? initialVa.expires_at.split('T')[0] : '') : getDefaultExpiryDate(2)
  const initialMonths = initialVa ? (initialVa.expires_at ? -1 : 0) : 2

  const [expiryDate, setExpiryDate] = React.useState<string>(initialExpiry)
  const [selectedMonths, setSelectedMonths] = React.useState<number>(initialMonths)

  const isSavingRef = React.useRef(Boolean(initialInFlight))
  const isLockedRef = React.useRef(Boolean(initialReviewWarning))
  const [isRefreshing, setIsRefreshing] = React.useState(false)
  const [reviewWarning, setReviewWarning] = React.useState<string | null>(initialReviewWarning || null)
  const [isMutationLocked, setIsMutationLocked] = React.useState(Boolean(initialReviewWarning))

  const canonicalTarget = React.useRef<string | null>(null)
  React.useLayoutEffect(() => {
    canonicalTarget.current = order.id
    return () => { canonicalTarget.current = null }
  }, [order.id])
  async function handleCanonicalReconcile() {
    const target = order.id
    if (canonicalPaymentProvider(order) !== 'duitku' || canonicalTarget.current !== target || isSavingRef.current) return
    isSavingRef.current = true
    setIsSaving(true)
    onSetInFlight?.(target, true)
    try {
      const result = await reconcileGatewayPaymentAsAdminAction(target)
      if (canonicalTarget.current !== target) return
      let message = 'Status belum dapat dipastikan. Jangan mengubah status manual, menerbitkan manfaat, atau membuat tagihan kedua.'
      if (result?.success === true && isGatewayPayment(result.payment, target)) {
        message = result.payment.fulfillmentStatus === 'needs_review' ? 'Pembayaran atau manfaat memerlukan peninjauan. Tidak ada batch atau hak paket yang diterbitkan otomatis.'
          : result.payment.paymentStatus === 'paid' ? 'Pembayaran tercatat. Periksa hak item yang benar-benar diterbitkan; bukan bukti seluruh manfaat paket aktif.'
          : 'Status pembayaran belum terkonfirmasi lunas. Gunakan invoice yang sama; jangan meminta pembayaran ulang bila pembeli sudah membayar.'
      }
      setReviewWarning(message)
      onSetReviewWarning?.(target, message)
      await onRefresh()
    } catch {
      if (canonicalTarget.current === target) {
        const message = 'Hasil pemeriksaan belum dapat dipastikan. Jangan melakukan konfirmasi atau perubahan status manual.'
        setReviewWarning(message)
        onSetReviewWarning?.(target, message)
      }
    } finally {
      isSavingRef.current = false
      onSetInFlight?.(target, false)
      if (canonicalTarget.current === target) setIsSaving(false)
    }
  }

  const allowedOptions = React.useMemo(() => {
    if (order.status === 'pending') {
      return ['pending', 'confirmed', 'paid', 'rejected', 'cancelled']
    }
    if (order.status === 'confirmed' || order.status === 'paid') {
      return [order.status, 'rejected', 'cancelled']
    }
    return [order.status]
  }, [order.status])

  const handleSaveStatus = async () => {
    if (isSavingRef.current || isMutationLocked || isLockedRef.current) return

    if (status === order.status) {
      setGrantError("Silakan pilih status baru sebelum menyimpan.")
      return
    }

    if (status === 'pending' || status === 'refunded') {
      setGrantError("Perubahan ke status ini tidak didukung.")
      return
    }

    if (order.status !== 'pending' && (status === 'confirmed' || status === 'paid')) {
      setGrantError("Pesanan yang sudah diproses tidak dapat dikonfirmasi ulang.")
      return
    }

    if (status === 'confirmed' || status === 'paid') {
      if (!isModularOrder && isMentoringOrBootcamp && !selectedBatch) {
        setGrantError("Silakan pilih Batch LMS untuk paket Mentoring/Bootcamp.")
        return
      }
      const expiryCheck = parseAndValidateExpiry(expiryDate || null)
      if (!expiryCheck.valid) {
        setGrantError(expiryCheck.error)
        return
      }
    }

    isSavingRef.current = true
    setIsSaving(true)
    onSetInFlight?.(order.id, true)
    setGrantError(null)

    try {
      if (status === 'confirmed' || status === 'paid') {
        const rawRes = await confirmCheckoutOrder(
          order.id,
          !isModularOrder && isMentoringOrBootcamp ? selectedBatch : null,
          adminNotes,
          expiryDate || null,
          status as 'confirmed' | 'paid'
        )

        const classified = classifyConfirmationReceipt(
          rawRes,
          order.id,
          status as 'confirmed' | 'paid'
        )

        if (classified.kind === 'success') {
          // Synchronously lock ref BEFORE awaiting refresh
          isLockedRef.current = true
          setIsMutationLocked(true)

          if (classified.warning) {
            const msg = `Pembayaran sudah diproses. ${classified.warning}`
            setReviewWarning(msg)
            onSetReviewWarning?.(order.id, msg)
            return
          }

          try {
            await onRefresh()
            onClose()
            return
          } catch (refreshErr) {
            console.error("onRefresh failure after confirmation:", refreshErr)
            const msg = "Pembayaran sudah diproses; daftar gagal diperbarui. Silakan gunakan tombol refresh."
            setReviewWarning(msg)
            onSetReviewWarning?.(order.id, msg)
            return
          }
        }

        if (classified.kind === 'requires_review') {
          isLockedRef.current = true
          setIsMutationLocked(true)
          setReviewWarning(classified.message)
          onSetReviewWarning?.(order.id, classified.message)
          return
        }

        // classified.kind === 'not_started'
        setGrantError(classified.error)
        return
      } else {
        const res = await updateOrderStatus(
          order.id,
          status,
          adminNotes,
          status === 'rejected' ? rejectedReason : undefined,
          null
        )

        if (!res.success) {
          setGrantError(res.error || "Gagal mengubah status order")
          return
        }

        isLockedRef.current = true
        setIsMutationLocked(true)

        try {
          await onRefresh()
          onClose()
          return
        } catch (refreshErr) {
          console.error("onRefresh failure after order status update:", refreshErr)
          const msg = "Status pesanan telah diperbarui; daftar gagal dimuat ulang."
          setReviewWarning(msg)
          onSetReviewWarning?.(order.id, msg)
          return
        }
      }
    } catch (err) {
      console.error("handleSaveStatus unhandled exception:", err)
      setIsMutationLocked(true)
      isLockedRef.current = true
      setReviewWarning(UNKNOWN_CONFIRMATION_MESSAGE)
      onSetReviewWarning?.(order.id, UNKNOWN_CONFIRMATION_MESSAGE)
    } finally {
      setIsSaving(false)
      isSavingRef.current = false
      onSetInFlight?.(order.id, false)
    }
  }

  const handleManualRefresh = async () => {
    setIsRefreshing(true)
    try {
      await onRefresh()
    } catch (err) {
      console.error("Manual onRefresh error:", err)
    } finally {
      setIsRefreshing(false)
    }
  }


  if (isCanonicalOrder) return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => { if (!isSavingRef.current) onClose() }}>
      <section role="dialog" aria-label="Pesanan canonical" className="bg-white rounded-xl p-6 max-w-lg w-full space-y-4" onClick={e => e.stopPropagation()}>
        <h2 className="font-bold text-lg">Pesanan canonical — {canonicalPaymentProvider(order) === 'midtrans' ? 'Midtrans' : canonicalPaymentProvider(order) === 'duitku' ? 'Duitku' : 'Provider belum terverifikasi'}</h2>
        <p>{order.program_name} — {formatPrice(order.amount)}</p>
        <p>Status pesanan: {STATUS_MAP[order.status]?.label || order.status}</p>
        {canonicalPaymentProvider(order) === 'midtrans' && <MidtransAdminPanel key={order.id} orderId={order.id} />}
        <p className="text-sm">Pembayaran dan manfaat berbeda. Tidak tersedia konfirmasi pembayaran manual, unggah bukti, perubahan status manual, atau placement otomatis. Penempatan Midtrans hanya melalui pemilihan batch terpisah dengan otorisasi admin dan pemeriksaan hak terkini. Pemeriksaan tidak membuat invoice baru.</p>
        {reviewWarning && <p role="alert" className="bg-amber-50 text-amber-900 p-3 rounded">{reviewWarning}</p>}
        {canonicalPaymentProvider(order) === 'duitku' && <Button disabled={isSaving} onClick={handleCanonicalReconcile}>{isSaving ? 'Memeriksa…' : 'Periksa Pembayaran'}</Button>}
        <Button variant="outline" disabled={isSaving} onClick={onClose}>Tutup</Button>
      </section>
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => { if (!isSavingRef.current) onClose() }} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-slate-900 px-6 py-5 flex items-start justify-between shrink-0">
          <div>
            <p className="text-xs font-mono text-slate-400 mb-1">Order ID</p>
            <p className="text-white font-bold text-sm truncate max-w-[340px]">{order.id}</p>
          </div>
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${tierMeta.color} shrink-0 ml-3`}>
            {tierMeta.icon} {tierMeta.label}
          </span>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto grow">
          {/* Pemesan */}
          <div className="bg-slate-50 rounded-xl p-4">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">Pemesan</p>
            <p className="font-semibold text-slate-900">{order.users?.full_name ?? "Tidak diketahui"}</p>
            <p className="text-sm text-slate-500">{order.users?.email ?? "-"}</p>
          </div>

          {/* Program */}
          <div className="bg-slate-50 rounded-xl p-4">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">Detail Pembelian</p>
            <p className="font-bold text-slate-900">{order.program_name}</p>
            <p className="text-sm text-slate-600 mt-0.5">Paket: {order.tier_label}</p>
            <p className="text-sm text-slate-500 mt-0.5">Metode: {order.payment_method}</p>
            <p className="text-xl font-extrabold text-slate-900 mt-3">{formatPrice(order.amount)}</p>
          </div>

          {/* PAYMENT PROOF — if uploaded */}
          {order.payment_proof_url && (
            <div className="bg-blue-50 rounded-xl p-4 border border-blue-200">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">Bukti Pembayaran</p>
              {loadingProof ? (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                </div>
              ) : proofUrl ? (
                <div className="space-y-2">
                  <img src={proofUrl} alt="Bukti Pembayaran" className="w-full rounded-lg border border-slate-200" />
                  <p className="text-xs text-slate-500">
                    Diunggah: {(order as any).updated_at ? new Date((order as any).updated_at).toLocaleString('id-ID') : '-'}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-red-600">Gagal memuat bukti pembayaran.</p>
              )}
            </div>
          )}



          {/* LIVE MENTORING / BOOTCAMP BATCH SELECTION */}
          {isBootcamp && (status === 'confirmed' || status === 'paid') && (
            <div className="rounded-xl p-4 border-2 border-orange-200 bg-orange-50">
              <div className="flex items-center gap-2 mb-3">
                <Users className="w-4 h-4 text-orange-600" />
                <p className="text-sm font-bold text-slate-900">Alokasi Batch Kelas (Live Mentoring)</p>
              </div>
              
              {loadingBatches ? (
                <div className="flex items-center gap-2 text-sm text-slate-600">
                  <Loader2 className="w-4 h-4 animate-spin" /> Memuat data batch...
                </div>
              ) : !lmsProgramId ? (
                <div className="bg-red-50 text-red-600 border border-red-200 rounded p-3 text-sm font-medium">
                  Paket ini belum dipetakan ke program LMS (lms_program_id kosong). 
                  Harap edit marketing program ini terlebih dahulu.
                </div>
              ) : batches.length === 0 ? (
                <div className="bg-red-50 text-red-600 border border-red-200 rounded p-3 text-sm font-medium">
                  Belum ada Batch untuk program LMS ini. Silakan buat batch terlebih dahulu.
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wide">Pilih Batch LMS</label>
                  <div className="relative">
                    <select
                      value={selectedBatch}
                      onChange={(e) => setSelectedBatch(e.target.value)}
                      className="w-full appearance-none border border-slate-300 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                    >
                      {batches.map(b => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    Order akan dikonfirmasi dan user otomatis di-enroll ke batch ini.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Status Update */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wide mb-1.5">
              Ubah Status Order
            </label>
            <div className="relative">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                disabled={isMutationLocked}
                className="w-full appearance-none border border-slate-200 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                {allowedOptions.map((val) => {
                  const meta = STATUS_MAP[val]
                  return (
                    <option key={val} value={val}>
                      {meta?.label ?? val}
                    </option>
                  )
                })}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Masa Aktif Akses Video (Hanya jika Dikonfirmasi / Lunas) */}
          {(status === 'confirmed' || status === 'paid') && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                  Masa Aktif Akses Video
                </label>
                {expiryDate ? (
                  <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full">
                    Hingga: {new Date(expiryDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    Selamanya (Lifetime)
                  </span>
                )}
              </div>

              {/* Preset Buttons */}
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 6, 12].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setSelectedMonths(m);
                      setExpiryDate(getDefaultExpiryDate(m));
                    }}
                    className={`text-xs px-2.5 py-1.5 rounded-lg font-semibold transition-all border ${
                      selectedMonths === m && expiryDate === getDefaultExpiryDate(m)
                        ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {m} Bulan {m === 2 ? "(Default)" : ""}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMonths(0);
                    setExpiryDate("");
                  }}
                  className={`text-xs px-2.5 py-1.5 rounded-lg font-semibold transition-all border ${
                    expiryDate === ""
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Selamanya
                </button>
              </div>

              {/* Date Input */}
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Atur Tanggal Kedaluwarsa Tertentu:
                </label>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => {
                    setExpiryDate(e.target.value);
                    setSelectedMonths(-1);
                  }}
                  className="w-full text-xs font-medium border border-slate-200 rounded-lg p-2 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                />
              </div>
            </div>
          )}

          {/* Rejected Reason */}
          {status === 'rejected' && (
            <div>
              <label className="block text-xs font-semibold text-red-500 uppercase tracking-wide mb-1.5">
                Alasan Penolakan
              </label>
              <textarea
                value={rejectedReason}
                onChange={(e) => setRejectedReason(e.target.value)}
                rows={2}
                placeholder="Beritahu user mengapa order ditolak..."
                className="w-full px-3 py-2.5 rounded-lg border border-red-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500 resize-none bg-red-50/30"
              />
            </div>
          )}

          {/* Admin Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wide mb-1.5">
              Catatan Admin (Internal)
            </label>
            <textarea
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              rows={2}
              placeholder="Catatan internal (tidak terlihat oleh user)..."
              className="w-full px-3 py-2.5 rounded-lg border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20 resize-none"
            />
          </div>

          {reviewWarning && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 text-xs text-amber-900 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-amber-800">Perhatian: Hasil Konfirmasi Perlu Pemeriksaan</p>
                  <p className="mt-0.5 text-amber-700">{reviewWarning}</p>
                </div>
              </div>
              <div className="pt-2 flex items-center justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleManualRefresh}
                  disabled={isRefreshing}
                  className="text-xs bg-white text-amber-900 border-amber-300 hover:bg-amber-100"
                >
                  {isRefreshing ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                  Muat Ulang Data
                </Button>
              </div>
            </div>
          )}

          {grantError && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {grantError}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-100 px-6 py-4 flex justify-end gap-3 shrink-0">
          <Button variant="outline" size="sm" onClick={() => { if (!isSavingRef.current) onClose() }} disabled={isSaving}>
            {isMutationLocked ? "Tutup" : "Batal"}
          </Button>
          {!isMutationLocked && (
            <Button
              size="sm"
              onClick={handleSaveStatus}
              disabled={isSaving}
              className="bg-slate-900 hover:bg-slate-800 text-white"
            >
              {isSaving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Simpan Status
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

// ================================================================
// STAT CARD
// ================================================================
function StatCard({ label, value, icon, color }: {
  label: string; value: string | number; icon: React.ReactNode; color: string
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center gap-4">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${color}`}>{icon}</div>
      <div>
        <p className="text-2xl font-extrabold text-slate-900">{value}</p>
        <p className="text-xs text-slate-500 font-medium mt-0.5">{label}</p>
      </div>
    </div>
  )
}

// ================================================================
// MAIN PAGE
// ================================================================
export default function AdminOrdersPage() {
  const [orders, setOrders] = React.useState<CheckoutOrder[]>([])
  const [stats, setStats] = React.useState({ pending: 0, confirmed: 0, paid: 0, cancelled: 0, totalRevenue: 0 })
  const [unresolvedReviews, setUnresolvedReviews] = React.useState<Record<string, string>>({})
  const [inFlightOrders, setInFlightOrders] = React.useState<Record<string, boolean>>({})
  const [isLoading, setIsLoading] = React.useState(true)
  const [filterStatus, setFilterStatus] = React.useState("")
  const [filterTier, setFilterTier] = React.useState("")
  const [search, setSearch] = React.useState("")
  const [selectedOrder, setSelectedOrder] = React.useState<CheckoutOrder | null>(null)

  const loadData = React.useCallback(async () => {
    setIsLoading(true)
    const [ordersData, statsData] = await Promise.all([
      getAllOrders(filterStatus ? { status: filterStatus } : undefined),
      getOrderStats(),
    ])
    setOrders(ordersData)
    setStats(statsData)
    setIsLoading(false)
  }, [filterStatus])

  React.useEffect(() => { loadData() }, [loadData])

  const filteredOrders = orders.filter((o) => {
    const matchTier = !filterTier || o.tier_type === filterTier
    if (!matchTier) return false
    if (!search) return true
    const q = search.toLowerCase()
    return (
      o.program_name.toLowerCase().includes(q) ||
      o.users?.full_name?.toLowerCase().includes(q) ||
      o.users?.email?.toLowerCase().includes(q) ||
      o.id.toLowerCase().includes(q)
    )
  })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Order Pendaftaran</h1>
        <p className="text-slate-500 text-sm mt-1">
          Kelola order masuk. Konfirmasi pembayaran dan atur masa aktif akses video pembeli secara otomatis.
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard label="Menunggu" value={stats.pending} icon={<Clock className="w-5 h-5" />} color="bg-amber-50 text-amber-600" />
        <StatCard label="Dikonfirmasi" value={stats.confirmed} icon={<CheckCircle2 className="w-5 h-5" />} color="bg-blue-50 text-blue-600" />
        <StatCard label="Lunas" value={stats.paid} icon={<CheckCircle2 className="w-5 h-5" />} color="bg-emerald-50 text-emerald-600" />
        <StatCard label="Dibatalkan" value={stats.cancelled} icon={<XCircle className="w-5 h-5" />} color="bg-red-50 text-red-600" />
        <div className="col-span-2 lg:col-span-1 bg-slate-900 rounded-xl p-5 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-white/10 text-white">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <p className="text-lg font-extrabold text-white">{formatPrice(stats.totalRevenue)}</p>
            <p className="text-xs text-slate-400 font-medium mt-0.5">Total Pendapatan</p>
          </div>
        </div>
      </div>

      {/* Filter & Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Cari nama, email, program..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/20"
          />
        </div>
        <div className="relative">
          <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full sm:w-40 pl-9 pr-8 py-2.5 text-sm border border-slate-200 rounded-lg bg-white appearance-none focus:outline-none focus:ring-2 focus:ring-slate-900/20"
          >
            <option value="">Semua Status</option>
            {Object.entries(STATUS_MAP).map(([val, { label }]) => (
              <option key={val} value={val}>{label}</option>
            ))}
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
        </div>
        <div className="relative">
          <select
            value={filterTier}
            onChange={(e) => setFilterTier(e.target.value)}
            className="w-full sm:w-44 px-3 pr-8 py-2.5 text-sm border border-slate-200 rounded-lg bg-white appearance-none focus:outline-none focus:ring-2 focus:ring-slate-900/20"
          >
            <option value="">Semua Tier</option>
            <option value="junior">Self Paced</option>
            <option value="expert">Mentoring Plus</option>
            <option value="bootcamp">Pro Bootcamp</option>
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="text-center py-16">
            <ShoppingCart className="w-10 h-10 mx-auto mb-3 text-slate-300" />
            <p className="text-slate-500 text-sm font-medium">Belum ada order.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="text-left px-5 py-3.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Pemesan</th>
                  <th className="text-left px-5 py-3.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Program</th>
                  <th className="text-left px-5 py-3.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Tier</th>
                  <th className="text-left px-5 py-3.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Jumlah</th>
                  <th className="text-left px-5 py-3.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Status</th>
                  <th className="text-left px-5 py-3.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Akses</th>
                  <th className="text-left px-5 py-3.5 text-xs font-bold text-slate-500 uppercase tracking-wider">Tanggal</th>
                  <th className="px-5 py-3.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((order) => {
                  const statusMeta = STATUS_MAP[order.status] ?? STATUS_MAP.pending
                  const isModular = order.order_kind === "modular"
                  const tierMeta = isModular
                    ? { label: order.tier_label || "Modular", color: "bg-teal-50 text-teal-700 border-teal-200", icon: <Layers className="w-3 h-3" /> }
                    : (TIER_BADGE[order.tier_type] ?? TIER_BADGE.bootcamp)
                  const isVideoTier = order.tier_type === "junior" || order.tier_type === "expert"
                  const isGranted = order.status === "confirmed" || order.status === "paid" || (order as any).access_granted === true

                  return (
                    <tr key={order.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">{order.users?.full_name ?? "Tamu"}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{order.users?.email ?? "-"}</p>
                      </td>
                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-800">{order.program_name}</p>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${tierMeta.color}`}>
                          {tierMeta.icon} {tierMeta.label}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <span className="font-bold text-slate-900">{formatPrice(order.amount)}</span>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${statusMeta.color}`}>
                          {statusMeta.icon} {statusMeta.label}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        {isVideoTier ? (
                          isGranted ? (
                            <div className="flex flex-col items-start gap-0.5">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Aktif
                              </span>
                              {order.video_access?.[0]?.expires_at ? (
                                <span className="text-[11px] text-slate-500 font-medium">
                                  s.d {new Date(order.video_access[0].expires_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                                </span>
                              ) : order.video_access?.[0]?.expires_at === null ? (
                                <span className="text-[11px] text-emerald-600 font-medium">
                                  Selamanya
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600">
                              <Clock className="w-3.5 h-3.5" /> Belum
                            </span>
                          )
                        ) : (
                          <span className="text-xs text-slate-400">Via Batch</span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-slate-500 text-xs">
                        {new Date(order.created_at).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })}
                      </td>
                      <td className="px-5 py-4">
                        <button
                          onClick={() => setSelectedOrder(order)}
                          className="p-2 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                          title="Lihat & Edit"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      {selectedOrder && (
        <OrderModal
          key={selectedOrder.id}
          order={selectedOrder}
          initialReviewWarning={unresolvedReviews[selectedOrder.id]}
          initialInFlight={inFlightOrders[selectedOrder.id]}
          onSetReviewWarning={(orderId, warning) => {
            setUnresolvedReviews((prev) => ({ ...prev, [orderId]: warning }))
          }}
          onSetInFlight={(orderId, inFlight) => {
            setInFlightOrders((prev) => ({ ...prev, [orderId]: inFlight }))
          }}
          onClose={() => setSelectedOrder(null)}
          onRefresh={loadData}
        />
      )}
    </div>
  )
}
