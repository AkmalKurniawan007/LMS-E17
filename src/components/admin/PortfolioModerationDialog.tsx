'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import {
  X,
  ShieldAlert,
  ShieldCheck,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  RefreshCw,
  Loader2,
  ExternalLink,
  Lock,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/utils/supabase/client'
import {
  getAdminPortfolioTargetStatusAction,
  setAdminPortfolioSuspensionAction,
} from '@/app/(lms)/(dashboard)/admin/students/portfolio-actions'
import {
  isStrictUuid,
  type AdminPortfolioTargetDTO,
} from '@/lib/portfolio-moderation'

export interface PortfolioModerationDialogProps {
  isOpen: boolean
  onClose: () => void
  student: {
    id: string      // enrollment id
    userId: string  // user id (canonical UUID from users.id)
    name: string
    email?: string
  } | null
}

export function PortfolioModerationDialog({
  isOpen,
  onClose,
  student,
}: PortfolioModerationDialogProps) {
  const [status, setStatus] = useState<
    'pending' | 'loaded' | 'not_found' | 'unavailable' | 'unauthenticated' | 'unauthorized'
  >('pending')
  const [data, setData] = useState<AdminPortfolioTargetDTO | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isUncertain, setIsUncertain] = useState(false)
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error' | 'warning' | 'info'
    text: string
  } | null>(null)

  // Lifecycle, session epoch, and lock guards
  const isMountedRef = useRef(true)
  const lifecycleGenRef = useRef(0)
  const authEventGenRef = useRef(0)
  const authEpochRef = useRef(0)
  const activeAdminRef = useRef<string | null>(null)
  const activeTargetRef = useRef<string | null>(null)
  const currentDtoRef = useRef<AdminPortfolioTargetDTO | null>(null)
  const readGenRef = useRef(0)
  const opCounterRef = useRef(0)
  const isUncertainRef = useRef(false)
  const currentWriteLockRef = useRef<{
    opId: number
    adminId: string
    targetId: string
    authEpoch: number
  } | null>(null)

  const supabase = createClient()
  const targetUserId = student?.userId

  // Read target portfolio moderation and consent status
  const fetchStatus = useCallback(
    async (
      targetId: string,
      opts?: { isPostWriteRefresh?: boolean; isManual?: boolean }
    ) => {
      if (!isMountedRef.current || !isOpen) return

      const readGen = ++readGenRef.current
      if (opts?.isManual) {
        setIsRefreshing(true)
      } else if (!opts?.isPostWriteRefresh) {
        setStatus('pending')
      }

      let reqAuthEpoch = authEpochRef.current
      const reqAuthGen = authEventGenRef.current
      const reqLifecycleGen = lifecycleGenRef.current

      try {
        const { data: authData, error: authError } = await supabase.auth.getUser()

        // Guard against unmount, closed dialog, or superseded read
        if (
          !isMountedRef.current ||
          !isOpen ||
          lifecycleGenRef.current !== reqLifecycleGen ||
          authEpochRef.current !== reqAuthEpoch ||
          authEventGenRef.current !== reqAuthGen ||
          readGenRef.current !== readGen ||
          activeTargetRef.current !== targetId
        ) {
          return
        }

        const rawAdminId = authData?.user?.id
        if (
          authError !== null ||
          typeof rawAdminId !== 'string' ||
          !isStrictUuid(rawAdminId)
        ) {
          ++authEpochRef.current
          activeAdminRef.current = null
          currentWriteLockRef.current = null
          currentDtoRef.current = null
          setData(null)
          setStatus('unauthenticated')
          setActionMessage(null)
          setIsSubmitting(false)
          return
        }

        const currentBrowserAdminId = rawAdminId

        // Silent admin switch detection during read
        const isAdminSwitch =
          activeAdminRef.current !== null && currentBrowserAdminId !== activeAdminRef.current
        if (isAdminSwitch) {
          ++authEpochRef.current
          reqAuthEpoch = authEpochRef.current
          currentWriteLockRef.current = null
          currentDtoRef.current = null
          setData(null)
          setStatus('pending')
          setActionMessage(null)
          setIsSubmitting(false)
        }
        activeAdminRef.current = currentBrowserAdminId

        const result = await getAdminPortfolioTargetStatusAction(
          targetId,
          currentBrowserAdminId
        )

        if (
          !isMountedRef.current ||
          !isOpen ||
          lifecycleGenRef.current !== reqLifecycleGen ||
          authEpochRef.current !== reqAuthEpoch ||
          authEventGenRef.current !== reqAuthGen ||
          readGenRef.current !== readGen ||
          activeTargetRef.current !== targetId ||
          activeAdminRef.current !== currentBrowserAdminId
        ) {
          return
        }

        if (result.state === 'unauthenticated') {
          ++authEpochRef.current
          activeAdminRef.current = null
          currentWriteLockRef.current = null
          currentDtoRef.current = null
          setData(null)
          setStatus('unauthenticated')
        } else if (result.state === 'unauthorized') {
          currentDtoRef.current = null
          setData(null)
          setStatus('unauthorized')
        } else if (result.state === 'not_found') {
          currentDtoRef.current = null
          setData(null)
          setStatus('not_found')
        } else if (result.state === 'unavailable') {
          currentDtoRef.current = null
          setData(null)
          setStatus('unavailable')
        } else if (result.state === 'success') {
          if (
            result.data.userId !== targetId ||
            result.data.actorId !== currentBrowserAdminId
          ) {
            currentDtoRef.current = null
            setData(null)
            setStatus('unavailable')
            return
          }
          currentDtoRef.current = result.data
          setData(result.data)
          setStatus('loaded')
          isUncertainRef.current = false
          setIsUncertain(false) // Successful read clears uncertainty
        }
      } catch {
        if (
          !isMountedRef.current ||
          !isOpen ||
          lifecycleGenRef.current !== reqLifecycleGen ||
          authEpochRef.current !== reqAuthEpoch ||
          authEventGenRef.current !== reqAuthGen ||
          readGenRef.current !== readGen ||
          activeTargetRef.current !== targetId
        ) {
          return
        }
        currentDtoRef.current = null
        setData(null)
        setStatus('unavailable')
        setIsSubmitting(false)
      } finally {
        if (isMountedRef.current && readGenRef.current === readGen) {
          setIsRefreshing(false)
        }
      }
    },
    [isOpen, supabase]
  )

  // Manage target student changes and dialog open/close lifecycle
  useEffect(() => {
    isMountedRef.current = true
    const currentInstanceGen = ++lifecycleGenRef.current

    if (!isOpen || !targetUserId || !isStrictUuid(targetUserId)) {
      ++readGenRef.current
      ++authEpochRef.current
      activeTargetRef.current = null
      currentWriteLockRef.current = null
      currentDtoRef.current = null
      isUncertainRef.current = false
      setData(null)
      setActionMessage(null)
      setIsSubmitting(false)
      setIsRefreshing(false)
      setIsUncertain(false)
      if (isOpen && targetUserId && !isStrictUuid(targetUserId)) {
        setStatus('unavailable')
      }
      return () => {
        isMountedRef.current = false
        lifecycleGenRef.current++
        authEpochRef.current++
        readGenRef.current++
      }
    }

    // New target or opened dialog: reset state synchronously and bump auth epoch
    ++readGenRef.current
    ++authEpochRef.current
    currentWriteLockRef.current = null
    activeTargetRef.current = targetUserId
    currentDtoRef.current = null
    isUncertainRef.current = false
    setData(null)
    setActionMessage(null)
    setIsSubmitting(false)
    setIsRefreshing(false)
    setIsUncertain(false)
    setStatus('pending')

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMountedRef.current || lifecycleGenRef.current !== currentInstanceGen) return

      ++authEventGenRef.current
      ++authEpochRef.current
      readGenRef.current++
      setActionMessage(null)
      setIsSubmitting(false)
      setIsRefreshing(false)
      currentDtoRef.current = null
      setData(null)

      const rawAdminId = session?.user?.id
      const hasValidUuid = typeof rawAdminId === 'string' && isStrictUuid(rawAdminId)

      if (event === 'SIGNED_OUT' || !hasValidUuid) {
        activeAdminRef.current = null
        currentWriteLockRef.current = null
        setStatus('unauthenticated')
      } else {
        const nextAdminId = rawAdminId
        const isAdminSwitch = activeAdminRef.current !== null && nextAdminId !== activeAdminRef.current
        if (isAdminSwitch) {
          activeAdminRef.current = nextAdminId
          currentWriteLockRef.current = null
          setStatus('pending')
        } else {
          // Same-account TOKEN_REFRESHED: preserve active wire write lock in flight, set pending, require refresh
          activeAdminRef.current = nextAdminId
          setStatus('pending')
        }
      }
    })

    fetchStatus(targetUserId)

    return () => {
      isMountedRef.current = false
      lifecycleGenRef.current++
      authEpochRef.current++
      readGenRef.current++
      currentWriteLockRef.current = null
      currentDtoRef.current = null
      subscription.unsubscribe()
    }
  }, [fetchStatus, isOpen, supabase, targetUserId])

  // Explicit mutation handler: Suspend or Resume
  const handleSetSuspension = async (
    targetSuspended: boolean,
    renderedDTO: AdminPortfolioTargetDTO
  ) => {
    const opLifecycleGen = lifecycleGenRef.current

    // Synchronous unmount / closed dialog check before starting
    if (!isMountedRef.current || !isOpen) return

    // 1. Authoritative DTO reference check: ensures stale closures from prior reads/token refreshes cannot resurrect
    if (
      !currentDtoRef.current ||
      currentDtoRef.current !== renderedDTO ||
      currentDtoRef.current.userId !== renderedDTO.userId ||
      currentDtoRef.current.actorId !== renderedDTO.actorId ||
      currentDtoRef.current.moderationState !== renderedDTO.moderationState
    ) {
      setActionMessage({
        type: 'error',
        text: 'Data portofolio telah kedaluwarsa atau tidak valid. Segarkan status untuk memeriksa data terkini.',
      })
      return
    }

    // Synchronous check against active admin and target refs
    if (
      renderedDTO.userId !== activeTargetRef.current ||
      renderedDTO.actorId !== activeAdminRef.current
    ) {
      setActionMessage({
        type: 'error',
        text: 'Identitas sesi admin atau target pengguna telah beralih. Operasi dibatalkan demi keamanan.',
      })
      return
    }

    // 2. Synchronous check against isUncertainRef: blocks stale closures from sending writes after UNCERTAIN
    if (isUncertainRef.current || isUncertain) {
      setActionMessage({
        type: 'warning',
        text: 'Operasi dinonaktifkan karena status belum dipastikan. Harap segarkan status terlebih dahulu.',
      })
      return
    }

    const expectedAdminId = renderedDTO.actorId
    const expectedTargetId = renderedDTO.userId
    const expectedAuthEpoch = authEpochRef.current

    // 3. Per-operation write lock to suppress concurrent clicks
    if (
      currentWriteLockRef.current !== null &&
      currentWriteLockRef.current.adminId === expectedAdminId &&
      currentWriteLockRef.current.targetId === expectedTargetId
    ) {
      return
    }

    const opId = ++opCounterRef.current
    currentWriteLockRef.current = {
      opId,
      adminId: expectedAdminId,
      targetId: expectedTargetId,
      authEpoch: expectedAuthEpoch,
    }
    setIsSubmitting(true)
    readGenRef.current++ // Invalidate any pending pre-write read requests
    setActionMessage(null)

    try {
      // Fresh browser identity check before dispatching mutation
      const { data: authData, error: authError } = await supabase.auth.getUser()

      // Guard immediately after preflight await against unmount, closed dialog, or superseded generation
      if (
        !isMountedRef.current ||
        !isOpen ||
        lifecycleGenRef.current !== opLifecycleGen ||
        authEpochRef.current !== expectedAuthEpoch ||
        activeAdminRef.current !== expectedAdminId ||
        activeTargetRef.current !== expectedTargetId
      ) {
        if (currentWriteLockRef.current?.opId === opId) {
          currentWriteLockRef.current = null
        }
        return
      }

      const rawAdminId = authData?.user?.id
      const isAuthValid =
        authError === null &&
        typeof rawAdminId === 'string' &&
        isStrictUuid(rawAdminId) &&
        rawAdminId === expectedAdminId

      if (!isAuthValid) {
        if (currentWriteLockRef.current?.opId === opId) {
          currentWriteLockRef.current = null
        }
        // Invalidate immediately on silent switch or invalid session: do not leave old private data under B
        ++authEpochRef.current
        readGenRef.current++
        activeAdminRef.current = typeof rawAdminId === 'string' && isStrictUuid(rawAdminId) ? rawAdminId : null
        currentDtoRef.current = null
        setData(null)
        setStatus(authError !== null || !isStrictUuid(rawAdminId) ? 'unauthenticated' : 'pending')
        setIsSubmitting(false)
        setActionMessage({
          type: 'error',
          text: 'Sesi admin telah berubah atau tidak valid. Operasi dibatalkan demi keamanan.',
        })
        return
      }

      const res = await setAdminPortfolioSuspensionAction(
        expectedTargetId,
        targetSuspended,
        expectedAdminId
      )

      // Guard for wire settlement: must still be same instance, open, same actor, and same target
      const isSameActorAndTarget =
        isMountedRef.current &&
        isOpen &&
        lifecycleGenRef.current === opLifecycleGen &&
        activeAdminRef.current === expectedAdminId &&
        activeTargetRef.current === expectedTargetId

      if (!isSameActorAndTarget) {
        return
      }

      const isStaleEpoch = authEpochRef.current !== expectedAuthEpoch

      if (!res.success) {
        if (res.code === 'UNCERTAIN' || isStaleEpoch) {
          isUncertainRef.current = true
          setIsUncertain(true)
          currentDtoRef.current = null
          setData(null)
          ++readGenRef.current
          setStatus('unavailable')
          setActionMessage({
            type: 'warning',
            text: `${res.error} Harap segarkan status untuk memeriksa kondisi portofolio terkini.`,
          })
        } else {
          currentDtoRef.current = null
          setData(null)
          ++readGenRef.current
          setStatus('unavailable')
          setActionMessage({
            type: 'error',
            text: res.error,
          })
        }
        return
      }

      // Valid receipt returned!
      if (isStaleEpoch) {
        // Same-account token refresh occurred during in-flight write:
        // Invalidate pre-settlement DTO and require fresh read
        isUncertainRef.current = false
        setIsUncertain(false)
        currentDtoRef.current = null
        setData(null)
        ++readGenRef.current
        setStatus('pending')
        setActionMessage({
          type: 'success',
          text: targetSuspended
            ? 'Portofolio siswa berhasil ditangguhkan oleh admin.'
            : 'Penangguhan portofolio siswa berhasil dicabut (moderasi diizinkan).',
        })
        try {
          await fetchStatus(expectedTargetId, { isPostWriteRefresh: true })
        } catch {
          // Post-write refresh failure must not claim mutation failed
        }
        return
      }

      // Normal path (same epoch):
      setActionMessage({
        type: 'success',
        text: targetSuspended
          ? 'Portofolio siswa berhasil ditangguhkan oleh admin.'
          : 'Penangguhan portofolio siswa berhasil dicabut (moderasi diizinkan).',
      })

      // Owned post-write refresh
      try {
        await fetchStatus(expectedTargetId, { isPostWriteRefresh: true })
      } catch {
        // Post-write refresh failure must not claim mutation failed
      }
    } catch {
      if (
        isMountedRef.current &&
        isOpen &&
        lifecycleGenRef.current === opLifecycleGen &&
        activeAdminRef.current === expectedAdminId &&
        activeTargetRef.current === expectedTargetId
      ) {
        isUncertainRef.current = true
        setIsUncertain(true)
        currentDtoRef.current = null
        setData(null)
        ++readGenRef.current
        setStatus('unavailable')
        setActionMessage({
          type: 'warning',
          text: 'Terjadi gangguan komunikasi jaringan saat memproses moderasi. Segarkan status untuk memeriksa kondisi portofolio sebelum mencoba kembali.',
        })
      }
    } finally {
      if (currentWriteLockRef.current?.opId === opId) {
        currentWriteLockRef.current = null
      }
      if (
        isMountedRef.current &&
        isOpen &&
        lifecycleGenRef.current === opLifecycleGen &&
        activeAdminRef.current === expectedAdminId &&
        activeTargetRef.current === expectedTargetId
      ) {
        setIsSubmitting(false)
      }
    }
  }

  if (!isOpen) return null

  const isWirePending =
    isSubmitting ||
    (currentWriteLockRef.current !== null &&
      currentWriteLockRef.current.adminId === activeAdminRef.current &&
      currentWriteLockRef.current.targetId === targetUserId)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 bg-blue-100 rounded-full flex items-center justify-center">
              <ShieldAlert className="h-5 w-5 text-blue-600" />
            </div>
            <div>
              <h3 className="font-bold text-e17-dark text-base">Moderasi Portofolio Publik</h3>
              <p className="text-xs text-slate-500">
                {student ? `${student.name}${student.email ? ` (${student.email})` : ''}` : 'Siswa'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 transition-colors p-1 rounded-md"
            aria-label="Tutup"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Action Message / Toast Notification (rendered across all states so warnings/errors remain visible) */}
          {actionMessage && (
            <div
              className={`p-3 rounded-lg text-xs font-medium flex items-start gap-2 ${
                actionMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : actionMessage.type === 'error'
                  ? 'bg-red-50 text-red-800 border border-red-200'
                  : actionMessage.type === 'warning'
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : 'bg-blue-50 text-blue-800 border border-blue-200'
              }`}
            >
              {actionMessage.type === 'success' ? (
                <CheckCircle className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              ) : actionMessage.type === 'warning' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              )}
              <span>{actionMessage.text}</span>
            </div>
          )}

          {/* Uncertain Warning Banner (rendered across all states so it remains visible when status is unavailable) */}
          {isUncertain && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Status Moderasi Belum Dipastikan</p>
                <p className="mt-0.5">
                  Hasil pembaruan sebelumnya tidak dapat dipastikan. Tombol moderasi dinonaktifkan demi integritas data. Harap segarkan status sebelum mencoba kembali.
                </p>
              </div>
            </div>
          )}

          {/* Invalid Target UUID Guard */}
          {(!targetUserId || !isStrictUuid(targetUserId)) && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-center space-y-2">
              <AlertCircle className="h-6 w-6 text-red-600 mx-auto" />
              <p className="text-sm font-semibold text-red-800">
                Identitas pengguna siswa tidak valid.
              </p>
              <p className="text-xs text-red-600">
                Data pengguna tidak memiliki ID UUID yang sah untuk moderasi portofolio.
              </p>
            </div>
          )}

          {/* Pending State */}
          {targetUserId && isStrictUuid(targetUserId) && status === 'pending' && (
            <div className="p-8 text-center space-y-3">
              <Loader2 className="h-7 w-7 text-blue-600 animate-spin mx-auto" />
              <p className="text-sm text-slate-600 font-medium">
                Memuat status moderasi portofolio...
              </p>
            </div>
          )}

          {/* Unauthenticated State */}
          {status === 'unauthenticated' && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-amber-800 font-semibold text-sm">
                <AlertCircle className="h-4 w-4" />
                Sesi Admin Tidak Aktif
              </div>
              <p className="text-xs text-amber-700">
                Sesi login admin Anda tidak aktif atau telah kedaluwarsa. Silakan masuk kembali ke sistem.
              </p>
            </div>
          )}

          {/* Unauthorized State */}
          {status === 'unauthorized' && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-red-800 font-semibold text-sm">
                <AlertTriangle className="h-4 w-4" />
                Akses Ditolak
              </div>
              <p className="text-xs text-red-700">
                Hanya pengguna dengan peran admin basis data yang memiliki kewenangan memoderasi portofolio siswa.
              </p>
            </div>
          )}

          {/* Not Found State */}
          {status === 'not_found' && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-center">
              <AlertCircle className="h-6 w-6 text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                Data pengguna tidak ditemukan dalam sistem.
              </p>
            </div>
          )}

          {/* Unavailable State */}
          {status === 'unavailable' && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-3">
              <div className="flex items-center gap-2 text-red-800 font-semibold text-sm">
                <AlertTriangle className="h-4 w-4" />
                Informasi Portofolio Tidak Tersedia
              </div>
              <p className="text-xs text-red-700">
                Terjadi kendala saat memuat status moderasi portofolio pengguna ini.
              </p>
            </div>
          )}

          {/* Loaded Content */}
          {status === 'loaded' && data && (
            <>
              {/* Card 1: Admin Moderation Status */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Status Moderasi Admin
                  </span>
                  {data.moderationState === 'allowed' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
                      <ShieldCheck className="h-3 w-3" />
                      Diizinkan
                    </span>
                  )}
                  {data.moderationState === 'suspended' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 border border-red-300">
                      <ShieldAlert className="h-3 w-3" />
                      Ditangguhkan
                    </span>
                  )}
                  {data.moderationState === 'legacy_blocked' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                      <AlertTriangle className="h-3 w-3" />
                      Belum Dimoderasi (Legacy)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  {data.moderationState === 'allowed' &&
                    'Moderasi admin mengizinkan publikasi portofolio pengguna ini.'}
                  {data.moderationState === 'suspended' &&
                    'Portofolio ditangguhkan oleh admin. Halaman publik portofolio mencatat status penangguhan dan dibatasi sesuai kebijakan cache.'}
                  {data.moderationState === 'legacy_blocked' &&
                    'Status moderasi belum ditentukan (bernilai null legacy). Perlu tindakan izin eksplisit dari admin.'}
                </p>
              </div>

              {/* Card 2: Owner Consent Status (Read-Only) */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Persetujuan Pemilik (Siswa)
                  </span>
                  {data.ownerOptIn ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-300">
                      <CheckCircle className="h-3 w-3" />
                      Persetujuan Aktif
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300">
                      <Lock className="h-3 w-3" />
                      Belum Disetujui / Ditarik
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  {data.ownerOptIn
                    ? 'Siswa telah secara eksplisit menyetujui publikasi portofolio miliknya.'
                    : 'Siswa belum memberikan persetujuan atau telah menarik persetujuan publikasinya.'}
                </p>
                <div className="pt-2 border-t border-slate-200/80 text-[11px] text-slate-500 leading-relaxed">
                  <b>Kebijakan Privasi:</b> Admin tidak dapat membuat, mengubah, atau memaksakan persetujuan atas nama siswa. Jika penangguhan dicabut (&ldquo;Izinkan Kembali&rdquo;), portofolio hanya akan tampil di publik apabila siswa sendiri telah memberikan persetujuan aktif.
                </div>
              </div>

              {/* Card 3: Canonical Link (Read-Only) */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Tautan Portofolio Publik
                </span>
                {data.username ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-200 text-sm">
                      <span className="font-mono text-xs text-slate-700 truncate">
                        /portfolio/{encodeURIComponent(data.username)}
                      </span>
                      <Link
                        href={`/portfolio/${encodeURIComponent(data.username)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        prefetch={false}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 shrink-0 ml-2"
                      >
                        Buka <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Tautan kanonikal read-only. Ketersediaan tampilan bergantung pada moderasi admin dan persetujuan pemilik tanpa jaminan ketersediaan instan atau pembatalan cache seketika.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic">
                    Siswa belum mengatur username kanonikal portofolio.
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col sm:flex-row gap-2.5 p-6 border-t border-slate-100 bg-slate-50/50 shrink-0">
          <Button
            variant="outline"
            className="border-slate-300 text-slate-700 sm:w-auto"
            onClick={onClose}
          >
            Tutup
          </Button>

          {/* Recovery and refresh control always accessible regardless of state */}
          <Button
            variant="outline"
            className="border-slate-200 text-slate-600 hover:bg-slate-100 sm:w-auto"
            onClick={() => targetUserId && fetchStatus(targetUserId, { isManual: true })}
            disabled={isRefreshing || !targetUserId}
          >
            {isRefreshing ? (
              <Loader2 className="h-4 w-4 mr-1 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4 mr-1" />
            )}
            Segarkan
          </Button>

          {status === 'loaded' && data && (
            <>
              {data.moderationState === 'legacy_blocked' && (
                <>
                  <Button
                    variant="default"
                    className="bg-red-600 text-white hover:bg-red-700 font-bold shadow-sm"
                    onClick={() => handleSetSuspension(true, data)}
                    disabled={isWirePending || isUncertain}
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 mr-1.5" />
                    )}
                    Tangguhkan Portofolio
                  </Button>
                  <Button
                    variant="orange"
                    className="font-bold shadow-sm flex-1"
                    onClick={() => handleSetSuspension(false, data)}
                    disabled={isWirePending || isUncertain}
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 mr-1.5" />
                    )}
                    Izinkan Portofolio
                  </Button>
                </>
              )}

              {data.moderationState === 'suspended' && (
                <Button
                  variant="orange"
                  className="font-bold shadow-sm flex-1"
                  onClick={() => handleSetSuspension(false, data)}
                  disabled={isWirePending || isUncertain}
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 mr-1.5" />
                  )}
                  Izinkan Kembali Portofolio
                </Button>
              )}

              {data.moderationState === 'allowed' && (
                <Button
                  variant="default"
                  className="bg-red-600 text-white hover:bg-red-700 font-bold shadow-sm flex-1"
                  onClick={() => handleSetSuspension(true, data)}
                  disabled={isWirePending || isUncertain}
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 mr-1.5" />
                  )}
                  Tangguhkan Portofolio
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
