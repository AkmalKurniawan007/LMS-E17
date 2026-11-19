'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import {
  Globe,
  Lock,
  Eye,
  EyeOff,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/utils/supabase/client'
import {
  getMyPortfolioPublicationStatusAction,
  setMyPortfolioPublicationOptInAction,
} from '@/app/actions/portfolio-publication-actions'
import {
  isStrictUuid,
  type OwnerPortfolioPublicationStatusDTO,
} from '@/lib/portfolio-publication'

interface PublicationConsentSettingsProps {
  className?: string
}

export default function PublicationConsentSettings({
  className = '',
}: PublicationConsentSettingsProps) {
  // Actual initial pending state — never default true or false before reading
  const [status, setStatus] = useState<'pending' | 'loaded' | 'unavailable' | 'unauthenticated'>('pending')
  const [data, setData] = useState<OwnerPortfolioPublicationStatusDTO | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error' | 'warning' | 'info'
    text: string
  } | null>(null)

  // Synchronous generation refs and lifecycle state guards for cancel/switch defense
  const isMountedRef = useRef(true)
  const lifecycleGenRef = useRef(0)
  const authEventGenRef = useRef(0)
  const authEpochRef = useRef(0)
  const activeAccountRef = useRef<string | null>(null)
  const readGenRef = useRef(0)
  const opCounterRef = useRef(0)
  const currentWriteLockRef = useRef<{ opId: number; accountId: string; authEpoch: number } | null>(null)
  const pendingVerificationObligationRef = useRef(false)

  const supabase = createClient()

  // Read status with generation invalidation and fresh browser identity check
  const fetchStatus = useCallback(async (opts?: { isPostWriteRefresh?: boolean; isManual?: boolean }) => {
    if (!isMountedRef.current) return

    // Prevent background reads during active mutation on the SAME account & session,
    // but NEVER block an explicitly owned post-write refresh or a different account
    const currentLock = currentWriteLockRef.current
    const isCurrentAccountWriting =
      currentLock !== null &&
      currentLock.accountId === activeAccountRef.current &&
      currentLock.authEpoch === authEpochRef.current

    if (isCurrentAccountWriting && !opts?.isPostWriteRefresh) {
      pendingVerificationObligationRef.current = true
      return
    }

    const readGen = ++readGenRef.current
    if (opts?.isManual) {
      setIsRefreshing(true)
    } else if (!opts?.isPostWriteRefresh) {
      setStatus('pending')
    }

    let reqAuthEpoch = authEpochRef.current
    const reqAuthGen = authEventGenRef.current

    try {
      // 1. Fresh browser session check
      const { data: authData, error: authError } = await supabase.auth.getUser()

      // Guard immediately after await: discard if unmounted, session changed, or generation bumped
      if (
        !isMountedRef.current ||
        authEpochRef.current !== reqAuthEpoch ||
        authEventGenRef.current !== reqAuthGen ||
        readGenRef.current !== readGen
      ) {
        return
      }

      const rawId = authData?.user?.id
      if (
        authError !== null ||
        typeof rawId !== 'string' ||
        !isStrictUuid(rawId)
      ) {
        ++authEpochRef.current // invalidate write epoch on unauthenticated/invalid auth
        activeAccountRef.current = null
        currentWriteLockRef.current = null
        setData(null)
        setStatus('unauthenticated')
        setActionMessage(null)
        setIsSubmitting(false)
        return
      }

      const currentBrowserId = rawId

      // Detect account switch during read (even manual read!)
      const isAccountSwitch = activeAccountRef.current !== null && currentBrowserId !== activeAccountRef.current
      if (isAccountSwitch) {
        ++authEpochRef.current // invalidate write epoch and block old account handlers
        reqAuthEpoch = authEpochRef.current // this read now belongs to the freshly verified account
        currentWriteLockRef.current = null
        setData(null) // clear old account DTO immediately!
        setStatus('pending') // set status to pending!
        setActionMessage(null)
        setIsSubmitting(false)
      }
      activeAccountRef.current = currentBrowserId

      // 2. Fetch via Server Action passing current expected ID assertion
      const result = await getMyPortfolioPublicationStatusAction(currentBrowserId)

      // Guard against stale response from delayed read or switched account
      if (
        !isMountedRef.current ||
        authEpochRef.current !== reqAuthEpoch ||
        authEventGenRef.current !== reqAuthGen ||
        readGenRef.current !== readGen ||
        activeAccountRef.current !== currentBrowserId
      ) {
        return
      }

      pendingVerificationObligationRef.current = false

      if (result.state === 'unauthenticated') {
        ++authEpochRef.current
        activeAccountRef.current = null
        currentWriteLockRef.current = null
        setData(null)
        setStatus('unauthenticated')
      } else if (result.state === 'unavailable') {
        setData(null)
        setStatus('unavailable')
      } else if (result.state === 'success') {
        // Enforce returned caller identity matches browser identity
        if (result.data.userId !== currentBrowserId) {
          setData(null)
          setStatus('unavailable')
          return
        }
        setData(result.data)
        setStatus('loaded')
      }
    } catch {
      if (
        !isMountedRef.current ||
        authEpochRef.current !== reqAuthEpoch ||
        authEventGenRef.current !== reqAuthGen ||
        readGenRef.current !== readGen
      ) {
        return
      }
      ++authEpochRef.current
      activeAccountRef.current = null // no verified account on read error
      currentWriteLockRef.current = null
      setData(null)
      setStatus('unavailable')
      setIsSubmitting(false)
    } finally {
      if (isMountedRef.current && readGenRef.current === readGen) {
        setIsRefreshing(false)
      }
    }
  }, [supabase])

  // Auth state change subscription with synchronous invalidation
  useEffect(() => {
    isMountedRef.current = true
    const currentInstanceGen = ++lifecycleGenRef.current
    readGenRef.current++

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Guard against callbacks queued after unmount or superseded instance
      if (!isMountedRef.current || lifecycleGenRef.current !== currentInstanceGen) return

      const authGen = ++authEventGenRef.current
      readGenRef.current++
      setActionMessage(null)

      const rawUserId = session?.user?.id
      const hasValidUuid = typeof rawUserId === 'string' && isStrictUuid(rawUserId)

      // On SIGNED_OUT or invalid session:
      if (event === 'SIGNED_OUT' || !hasValidUuid) {
        ++authEpochRef.current
        activeAccountRef.current = null
        setData(null)
        setStatus('unauthenticated')
        setIsRefreshing(false)
        setIsSubmitting(false)
        currentWriteLockRef.current = null
        pendingVerificationObligationRef.current = false
        // Do NOT schedule verification on signout or invalid session!
        return
      }

      const nextUserId = rawUserId
      const isAccountSwitch = nextUserId !== activeAccountRef.current

      // On account change:
      if (isAccountSwitch) {
        ++authEpochRef.current
        activeAccountRef.current = nextUserId
        setData(null)
        setStatus('pending')
        setIsRefreshing(false)
        setIsSubmitting(false)
        currentWriteLockRef.current = null
        pendingVerificationObligationRef.current = false
      }

      // Same-account TOKEN_REFRESHED: clear stale loaded data and verify fresh
      if (event === 'TOKEN_REFRESHED') {
        setData(null)
        setStatus('pending')
        setIsRefreshing(false)
        pendingVerificationObligationRef.current = true
      }

      const currentAuthEpoch = authEpochRef.current
      // Schedule verification outside callback with epoch and instance check
      setTimeout(() => {
        if (
          isMountedRef.current &&
          lifecycleGenRef.current === currentInstanceGen &&
          authEventGenRef.current === authGen &&
          authEpochRef.current === currentAuthEpoch &&
          activeAccountRef.current === nextUserId
        ) {
          fetchStatus()
        }
      }, 0)
    })

    // Initial mount fetch
    fetchStatus()

    return () => {
      isMountedRef.current = false
      lifecycleGenRef.current++
      authEventGenRef.current++
      readGenRef.current++
      subscription.unsubscribe()
    }
  }, [fetchStatus, supabase])

  // Mutation handler: opt-in or withdraw
  const handleToggleOptIn = async (targetOptIn: boolean, renderedUserId?: string) => {
    // 1. Action initiation binds to rendered account DTO
    if (!renderedUserId || !isStrictUuid(renderedUserId)) {
      setActionMessage({
        type: 'error',
        text: 'Data portofolio tidak valid. Segarkan status untuk memeriksa data terkini.',
      })
      return
    }

    // 2. Reject stale handler if rendered account does not match activeAccountRef
    if (renderedUserId !== activeAccountRef.current) {
      setActionMessage({
        type: 'error',
        text: 'Akun telah beralih. Operasi dibatalkan demi keamanan.',
      })
      return
    }

    const expectedId = renderedUserId
    const expectedAuthEpoch = authEpochRef.current

    // 3. Per-account write lock: prevent duplicate submission for this account
    if (
      currentWriteLockRef.current !== null &&
      currentWriteLockRef.current.accountId === expectedId
    ) {
      return
    }

    const opId = ++opCounterRef.current
    currentWriteLockRef.current = { opId, accountId: expectedId, authEpoch: expectedAuthEpoch }
    setIsSubmitting(true)
    readGenRef.current++ // Invalidate any pending pre-write read requests
    setActionMessage(null)

    try {
      // Fresh browser identity check before dispatching mutation
      const { data: authData, error: authError } = await supabase.auth.getUser()

      const rawId = authData?.user?.id
      // Verify lifecycle, session epoch, and caller identity BEFORE dispatching action
      const isAuthValid =
        isMountedRef.current &&
        authEpochRef.current === expectedAuthEpoch &&
        activeAccountRef.current === expectedId &&
        authError === null &&
        typeof rawId === 'string' &&
        isStrictUuid(rawId) &&
        rawId === expectedId

      if (!isAuthValid) {
        // Canceled before dispatch: release lock immediately owner-guarded
        if (currentWriteLockRef.current?.opId === opId) {
          currentWriteLockRef.current = null
        }
        if (
          isMountedRef.current &&
          activeAccountRef.current === expectedId &&
          authEpochRef.current === expectedAuthEpoch
        ) {
          setIsSubmitting(false)
          setActionMessage({
            type: 'error',
            text: 'Akun telah berubah atau sesi kedaluwarsa. Operasi dibatalkan demi keamanan.',
          })
          if (pendingVerificationObligationRef.current) {
            pendingVerificationObligationRef.current = false
            fetchStatus({ isPostWriteRefresh: true })
          }
        }
        return
      }

      const res = await setMyPortfolioPublicationOptInAction(targetOptIn, expectedId)

      // Guard against stale write completion from switched account or unmount
      if (
        !isMountedRef.current ||
        authEpochRef.current !== expectedAuthEpoch ||
        activeAccountRef.current !== expectedId
      ) {
        return
      }

      if (!res.success) {
        // Block further opt-in and invalidate DTO when outcome is uncertain
        if (res.code === 'UNCERTAIN') {
          setData(null)
          setStatus('unavailable')
          setActionMessage({
            type: 'warning',
            text: `${res.error} Harap segarkan status untuk memeriksa kondisi portofolio sebelum mencoba kembali.`,
          })
        } else {
          setActionMessage({
            type: 'error',
            text: res.error,
          })
        }
        return
      }

      // Valid receipt returned — show receipt message then refresh status
      setActionMessage({
        type: 'success',
        text: targetOptIn
          ? 'Tanda terima persetujuan publikasi portofolio berhasil dicatat.'
          : 'Tanda terima penarikan persetujuan publikasi berhasil dicatat.',
      })

      // Owned post-write refresh:
      try {
        await fetchStatus({ isPostWriteRefresh: true })
      } catch {
        // Post-write refresh failure must NOT claim mutation failed
      }
    } catch {
      if (
        isMountedRef.current &&
        authEpochRef.current === expectedAuthEpoch &&
        activeAccountRef.current === expectedId
      ) {
        setData(null)
        setStatus('unavailable')
        setActionMessage({
          type: 'error',
          text: 'Terjadi gangguan komunikasi jaringan saat memproses perubahan. Segarkan status untuk memeriksa data terkini.',
        })
      }
    } finally {
      if (currentWriteLockRef.current?.opId === opId) {
        currentWriteLockRef.current = null
      }
      if (
        isMountedRef.current &&
        authEpochRef.current === expectedAuthEpoch &&
        activeAccountRef.current === expectedId
      ) {
        setIsSubmitting(false)
        if (pendingVerificationObligationRef.current) {
          pendingVerificationObligationRef.current = false
          fetchStatus({ isPostWriteRefresh: true })
        }
      }
    }
  }

  // Emergency / Privacy Recovery Withdrawal when status read is unavailable
  const handleEmergencyWithdraw = async () => {
    // Capture expectedId and expectedAuthEpoch synchronously before await
    const expectedId = activeAccountRef.current
    const expectedAuthEpoch = authEpochRef.current

    if (!expectedId || !isStrictUuid(expectedId)) {
      setActionMessage({
        type: 'error',
        text: 'Identitas akun belum terverifikasi. Segarkan status akun Anda sebelum melakukan penarikan darurat.',
      })
      return
    }

    if (
      currentWriteLockRef.current !== null &&
      currentWriteLockRef.current.accountId === expectedId
    ) {
      return
    }

    const opId = ++opCounterRef.current
    currentWriteLockRef.current = { opId, accountId: expectedId, authEpoch: expectedAuthEpoch }
    setIsSubmitting(true)
    readGenRef.current++ // Invalidate any pending read requests
    setActionMessage(null)

    try {
      const { data: authData, error: authError } = await supabase.auth.getUser()

      const rawId = authData?.user?.id
      const isAuthValid =
        isMountedRef.current &&
        authEpochRef.current === expectedAuthEpoch &&
        activeAccountRef.current === expectedId &&
        authError === null &&
        typeof rawId === 'string' &&
        isStrictUuid(rawId) &&
        rawId === expectedId

      if (!isAuthValid) {
        if (currentWriteLockRef.current?.opId === opId) {
          currentWriteLockRef.current = null
        }
        if (
          isMountedRef.current &&
          activeAccountRef.current === expectedId &&
          authEpochRef.current === expectedAuthEpoch
        ) {
          setIsSubmitting(false)
          setActionMessage({
            type: 'error',
            text: 'Akun telah berubah atau sesi tidak valid. Penarikan darurat dibatalkan demi keamanan.',
          })
          if (pendingVerificationObligationRef.current) {
            pendingVerificationObligationRef.current = false
            fetchStatus({ isPostWriteRefresh: true })
          }
        }
        return
      }

      const res = await setMyPortfolioPublicationOptInAction(false, expectedId)

      if (
        !isMountedRef.current ||
        authEpochRef.current !== expectedAuthEpoch ||
        activeAccountRef.current !== expectedId
      ) {
        return
      }

      if (res.success) {
        setActionMessage({
          type: 'success',
          text: 'Tanda terima penarikan persetujuan darurat berhasil dicatat.',
        })
        try {
          await fetchStatus({ isPostWriteRefresh: true })
        } catch {}
      } else {
        setActionMessage({
          type: 'error',
          text: `${res.error} Harap segarkan status portofolio Anda.`,
        })
      }
    } catch {
      if (
        isMountedRef.current &&
        authEpochRef.current === expectedAuthEpoch &&
        activeAccountRef.current === expectedId
      ) {
        setActionMessage({
          type: 'error',
          text: 'Gagal memproses penarikan darurat. Segarkan status untuk memeriksa kondisi portofolio terkini.',
        })
      }
    } finally {
      if (currentWriteLockRef.current?.opId === opId) {
        currentWriteLockRef.current = null
      }
      if (
        isMountedRef.current &&
        authEpochRef.current === expectedAuthEpoch &&
        activeAccountRef.current === expectedId
      ) {
        setIsSubmitting(false)
        if (pendingVerificationObligationRef.current) {
          pendingVerificationObligationRef.current = false
          fetchStatus({ isPostWriteRefresh: true })
        }
      }
    }
  }

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Action Notice Banner */}
      {actionMessage && (
        <div
          className={`flex items-start gap-3 p-4 rounded-xl border text-sm ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : actionMessage.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {actionMessage.type === 'success' ? (
            <CheckCircle className="w-5 h-5 shrink-0 text-emerald-600 mt-0.5" />
          ) : actionMessage.type === 'warning' ? (
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0 text-red-600 mt-0.5" />
          )}
          <div className="flex-1">
            <p className="font-medium leading-relaxed">{actionMessage.text}</p>
          </div>
        </div>
      )}

      {/* Loading / Pending State */}
      {status === 'pending' && (
        <div className="flex flex-col items-center justify-center p-12 bg-white rounded-2xl border border-slate-200 text-center space-y-3">
          <div className="animate-spin rounded-full h-8 w-8 border-2 border-slate-300 border-t-e17-navy" />
          <p className="text-sm font-medium text-slate-600">Memeriksa status publikasi portofolio...</p>
        </div>
      )}

      {/* Unauthenticated State */}
      {status === 'unauthenticated' && (
        <div className="p-8 bg-amber-50 border border-amber-200 rounded-2xl text-center space-y-4">
          <Lock className="w-10 h-10 text-amber-600 mx-auto" />
          <div>
            <h3 className="text-base font-bold text-amber-900">Sesi Autentikasi Diperlukan</h3>
            <p className="text-xs text-amber-800 mt-1 max-w-md mx-auto">
              Silakan masuk ke akun Anda terlebih dahulu untuk melihat dan mengelola persetujuan publikasi portofolio.
            </p>
          </div>
        </div>
      )}

      {/* Unavailable / System Error State */}
      {status === 'unavailable' && (
        <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Status Portofolio Tidak Tersedia</h3>
              <p className="text-xs text-slate-600 mt-1">
                Terjadi kendala sistem saat membaca pengaturan portofolio Anda. Coba segarkan halaman atau gunakan penarikan darurat demi kepastian privasi Anda.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchStatus({ isManual: true })}
              disabled={isRefreshing || isSubmitting}
              className="bg-white border-slate-300 text-slate-700 font-semibold"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
              Segarkan Status
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleEmergencyWithdraw}
              disabled={isSubmitting || !activeAccountRef.current}
              className="bg-white border-red-200 text-red-700 hover:bg-red-50 font-semibold"
            >
              <EyeOff className="w-3.5 h-3.5 mr-2" />
              Tarik Persetujuan (Opt-Out Darurat)
            </Button>
          </div>
        </div>
      )}

      {/* Loaded State */}
      {status === 'loaded' && data && (
        <div className="space-y-6">
          {/* Admin Moderation Suspension Banner */}
          {!data.moderationAllowed && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <h4 className="text-sm font-bold text-amber-900">Moderasi Portofolio Ditangguhkan</h4>
                <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                  Moderasi portofolio ditangguhkan oleh Administrator. Pembaca publik menolak akses dan menampilkan status privat. Anda tetap berhak menarik persetujuan kapan saja.
                </p>
              </div>
            </div>
          )}

          {/* Primary Publication Consent Status Card */}
          <div className="p-6 bg-white border border-slate-200 rounded-2xl space-y-6">
            <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between pb-6 border-b border-slate-100">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                      !data.moderationAllowed
                        ? 'bg-amber-100 text-amber-800'
                        : data.ownerOptIn
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {!data.moderationAllowed ? (
                      <>
                        <Lock className="w-3.5 h-3.5" />
                        Penangguhan Moderasi Admin (Privat)
                      </>
                    ) : data.ownerOptIn ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Persetujuan Aktif (Tercatat)
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Persetujuan Nonaktif (Privat)
                      </>
                    )}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 pt-1">
                  {!data.moderationAllowed
                    ? 'Moderasi Portofolio Ditangguhkan'
                    : data.ownerOptIn
                    ? data.username
                      ? 'Persetujuan Publikasi Tercatat Aktif'
                      : 'Persetujuan Tercatat (Username Belum Diatur)'
                    : 'Persetujuan Publikasi Belum Aktif'}
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed max-w-xl">
                  {!data.moderationAllowed
                    ? 'Moderasi portofolio ditangguhkan oleh Administrator. Pengaktifan opt-in baru diblokir sampai suspensi dicabut.'
                    : data.ownerOptIn
                    ? data.username
                      ? 'Persetujuan publikasi aktif tercatat. Gerbang pembaca publik memeriksa moderasi admin dan kelayakan profil sebelum menampilkan halaman.'
                      : 'Persetujuan publikasi tercatat aktif, namun username akun belum diatur sehingga halaman portofolio belum dapat diakses publik.'
                    : 'Portofolio berstatus privat. Pembaca publik menolak akses dan menampilkan status tidak ditemukan.'}
                </p>
              </div>

              {/* Dedicated Submit / Toggle Action */}
              <div className="shrink-0 flex items-center gap-3">
                {data.ownerOptIn ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleToggleOptIn(false, data.userId)}
                    disabled={isSubmitting}
                    className="border-red-200 text-red-700 hover:bg-red-50 font-bold"
                  >
                    <EyeOff className="w-4 h-4 mr-2" />
                    {isSubmitting ? 'Memproses...' : 'Tarik Persetujuan Publikasi'}
                  </Button>
                ) : (
                  <Button
                    variant="orange"
                    size="sm"
                    onClick={() => handleToggleOptIn(true, data.userId)}
                    disabled={isSubmitting || !data.moderationAllowed}
                    className="font-bold shadow-sm"
                    title={!data.moderationAllowed ? 'Tidak dapat mengaktifkan saat ditangguhkan oleh admin' : undefined}
                  >
                    <Eye className="w-4 h-4 mr-2" />
                    {isSubmitting ? 'Memproses...' : 'Aktifkan Publikasi Portofolio'}
                  </Button>
                )}

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => fetchStatus({ isManual: true })}
                  disabled={isRefreshing || isSubmitting}
                  className="text-slate-500 hover:text-slate-800"
                  title="Segarkan status dari basis data"
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                </Button>
              </div>
            </div>

            {/* Readonly Canonical Portfolio URL */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
                <Globe className="w-4 h-4 text-e17-navy" /> Tautan URL Portofolio Publik
              </label>
              {data.username ? (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-700 overflow-x-auto select-all">
                    /portfolio/{encodeURIComponent(data.username)}
                  </div>
                  {data.ownerOptIn && data.moderationAllowed && (
                    <Link
                      href={`/portfolio/${encodeURIComponent(data.username)}`}
                      prefetch={false}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Buka Portofolio
                    </Link>
                  )}
                </div>
              ) : (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
                  Username portofolio belum diatur pada akun Anda. Portofolio publik memerlukan username yang valid.
                </div>
              )}
              <p className="text-[11px] text-slate-500">
                Tautan publik ditentukan secara otomatis dari username akun Anda dan diperiksa kelayakannya pada saat permintaan dibuka.
              </p>
            </div>
          </div>

          {/* Explicit Opt-In Disclosure & Privacy Guarantee Card */}
          <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Ketentuan Gerbang Pembaca Publik Portofolio
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
                <p className="font-bold text-emerald-800 uppercase tracking-wider text-[10px]">
                  HANYA DATA BERIKUT YANG DIKUERI & DITAMPILKAN OLEH PEMBACA PUBLIK:
                </p>
                <ul className="space-y-1.5 text-slate-700 list-disc list-inside">
                  <li>Nama Lengkap siswa</li>
                  <li>Headline / Tagline profesional (jika diisi)</li>
                  <li>Bio Singkat profil (jika diisi)</li>
                  <li>Daftar Sertifikat Berstatus Tercatat Valid (Nomor, Program, Batch, Tanggal Terbit)</li>
                </ul>
              </div>

              <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
                <p className="font-bold text-red-800 uppercase tracking-wider text-[10px]">
                  DATA YANG TIDAK PERNAH DIKUERI ATAU DIBUKA OLEH PEMBACA PUBLIK:
                </p>
                <ul className="space-y-1.5 text-slate-700 list-disc list-inside">
                  <li>Kontak pribadi (email, nomor WhatsApp, domisili, tanggal lahir, institusi)</li>
                  <li>Foto profil / avatar pengguna</li>
                  <li>Nilai akhir, kuis, tugas, dan detail LMS internal</li>
                  <li>Riwayat kehadiran dan absensi kelas</li>
                </ul>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Catatan: Memberikan persetujuan publikasi tidak menjamin halaman portofolio langsung tersedia jika profil belum lengkap atau data sertifikat belum memenuhi syarat keamanan. Gerbang pembaca publik mengevaluasi kelayakan data secara ketat pada setiap permintaan.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
