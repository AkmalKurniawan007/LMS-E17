"use client"

import * as React from "react"
import { isAuthApiError, isAuthRetryableFetchError, isAuthSessionMissingError } from "@supabase/supabase-js"
import { Sidebar, type UserRole } from "@/components/layout/sidebar"
import { Topbar } from "@/components/layout/topbar"
import { usePathname } from "next/navigation"
import { sanitizeLmsAreaNextPath } from "@/lib/lms-auth-redirect"
import { createClient } from "@/utils/supabase/client"
import { APP_SETTINGS_DEFAULTS, lmsAccentStyle, parseAppSettings, type AppSettings } from '@/lib/app-settings'
import { Tier, isEnrollmentTier, getHighestValidEnrollmentTier, isEqualOrHigher } from "@/lib/access-tier"
import { checkAndSyncStudentRole } from "@/app/(lms)/actions"
import { getOwnedClassEnrollments } from '@/lib/enrollment-authority-actions'

type VerifiedOwner = { owner: string; role: UserRole; tier: Tier }
type VerifiedAccess = VerifiedOwner & { branding: AppSettings; name: string; avatar?: string; mountKey: number; classAssignmentTier: Tier }

type View = {
  path: string
  phase: 'checking' | 'ready' | 'retry' | 'redirecting'
  access: VerifiedAccess | null
}

// Verified access may be reused for same-owner navigation this long; every navigation still re-verifies in the background.
const ACCESS_REUSE_MS = 5 * 60 * 1000

const LOST_SESSION_CODES = [
  'bad_jwt', 'no_authorization', 'session_not_found', 'session_expired',
  'refresh_token_not_found', 'refresh_token_already_used', 'user_not_found', 'user_banned',
]

function isRetryableRead(status: number) {
  return status === 0 || status === 429 || status >= 500
}

// Only audited role-wide Admin pages can reuse local page state. Layout tier is not page entitlement proof.
function isRetainableAdminPath(path: string) {
  return path === '/admin/marketing/programs' || path === '/admin/batches' ||
    /^\/admin\/batches\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(path)
}

/**
 * Client layout ini BUKAN security boundary. Hak akses otorisatif tetap
 * ditegakkan di server (requireCapability, Server Actions, API routes, RLS).
 */
export default function LmsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const supabase = createClient()
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false)
  const [sessionRevision, setSessionRevision] = React.useState(0)
  const [view, setView] = React.useState<View>({ path: pathname, phase: 'checking', access: null })
  const [hasChecked, setHasChecked] = React.useState(false)
  const authGeneration = React.useRef(0)
  const lastVerified = React.useRef<VerifiedOwner | null>(null)
  const committedView = React.useRef<View | null>(null)
  const verifiedCache = React.useRef<{ access: VerifiedAccess; at: number } | null>(null)
  const authSignal = React.useRef<{ owner?: string; staleOwner?: string; signedOut: boolean }>({ signedOut: false })
  const redirecting = React.useRef(false)

  // Gate route changes at render, before effects or a late read can show a new page.
  const current = view.path === pathname ? view : null
  if (!current) {
    const cached = verifiedCache.current
    const reuse = cached && !redirecting.current && Date.now() - cached.at <= ACCESS_REUSE_MS ? cached.access : null
    setView({ path: pathname, phase: reuse ? 'ready' : 'checking', access: reuse })
  }
  React.useLayoutEffect(() => {
    return () => { authGeneration.current++ }
  }, [pathname])
  React.useLayoutEffect(() => {
    committedView.current = current
  }, [current])

  React.useEffect(() => {
    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || redirecting.current) return
      // Supabase can emit SIGNED_IN again on tab focus; the event never grants access.
      const mounted = committedView.current
      const duplicateEvent = event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED'
      const owner = duplicateEvent && session?.user?.id?.trim() ? session.user.id : undefined
      const prior = authSignal.current
      const knownOwner = lastVerified.current?.owner ?? prior.owner
      // An old owner's duplicate can arrive after logout or an account-switch event, before React renders.
      const staleOwner = prior.staleOwner ?? (owner && owner !== knownOwner ? knownOwner : undefined)
      const signedOut = prior.signedOut || event === 'SIGNED_OUT'
      authSignal.current = { owner: owner && owner !== staleOwner ? owner : prior.owner, staleOwner, signedOut }
      const retain = !signedOut && !staleOwner && mounted?.access?.role === 'Super Admin' &&
        owner === mounted.access.owner && isRetainableAdminPath(mounted.path) ? mounted.access : null
      verifiedCache.current = null
      if (!retain) committedView.current = null
      authGeneration.current++
      setView(prev => ({ path: prev.path, phase: 'checking', access: prev.path === mounted?.path ? retain : null }))
      setSessionRevision(prev => prev + 1)
    })
    return () => authSub?.subscription?.unsubscribe?.()
  }, [supabase])

  React.useEffect(() => {
    let isCancelled = false
    const generation = ++authGeneration.current
    const isCurrent = () => !isCancelled && generation === authGeneration.current
    const previous = lastVerified.current
    const { owner: signaledOwner, signedOut } = authSignal.current
    const mounted = committedView.current
    const retained = mounted?.path === pathname ? mounted.access : null
    // Navigation reused verified access: verify quietly, never flip a shown page to retry UI on transient errors.
    const background = mounted?.path === pathname && mounted.phase === 'ready'

    const safeNext = sanitizeLmsAreaNextPath(pathname)
    const loginTarget = safeNext ? `/login?${new URLSearchParams({ next: safeNext })}` : '/login'
    const redirect = (target: string) => {
      redirecting.current = true
      lastVerified.current = null
      verifiedCache.current = null
      setView({ path: pathname, phase: 'redirecting', access: null })
      window.location.href = target
    }
    const retry = (keepMounted: boolean, transient = false) => {
      if (background && transient) return
      // A non-transient failure must not let the next navigation reuse the old verification.
      if (!transient) verifiedCache.current = null
      if (!keepMounted) committedView.current = null
      setView({ path: pathname, phase: 'retry', access: keepMounted ? retained : null })
      setHasChecked(true)
    }
    const handleAuthFailure = (error: unknown) => {
      if (signedOut || isAuthSessionMissingError(error) ||
          (isAuthApiError(error) && error.code && LOST_SESSION_CODES.includes(error.code))) {
        redirect(loginTarget)
      } else {
        retry(isAuthRetryableFetchError(error), isAuthRetryableFetchError(error))
      }
    }

    const fetchUser = async () => {
      let authResult: Awaited<ReturnType<typeof supabase.auth.getUser>>
      try {
        authResult = await supabase.auth.getUser()
      } catch (error) {
        if (isCurrent()) handleAuthFailure(error)
        return
      }
      if (!isCurrent()) return
      const { data: authData, error: authError } = authResult
      const user = authData?.user
      if (signedOut || authError || !user?.id?.trim()) {
        handleAuthFailure(authError)
        return
      }
      if (previous && user.id !== previous.owner) {
        redirect(loginTarget)
        return
      }
      // A conflicting event never grants access or proves logout.
      if (signaledOwner && user.id !== signaledOwner) {
        retry(false)
        return
      }

      try {
        const [{ data: userData, error: userError, status: userStatus }, branding] = await Promise.all([
          supabase.from('users').select('full_name, avatar_url, role').eq('id', user.id).single(),
          retained?.branding ?? supabase.from('global_settings')
            .select('data->institutionName, data->contactEmail, data->logoUrl, data->accentColor')
            .eq('id', 1).maybeSingle()
            .then(({ data, error }) => error ? APP_SETTINGS_DEFAULTS : parseAppSettings(data), () => APP_SETTINGS_DEFAULTS),
        ])

        if (!isCurrent()) return
        if (userError || !userData) {
          console.error('[LmsLayout] Gagal memuat profil pengguna:', userError)
          if (userError && isRetryableRead(userStatus)) retry(true, true)
          else redirect(loginTarget)
          return
        }

        const currentRole = userData.role
        if (currentRole !== null && currentRole !== 'siswa' && currentRole !== 'admin' && currentRole !== 'mentor') {
          console.error('[LmsLayout] Peran pengguna tidak dikenal (fail closed):', currentRole)
          redirect('/pembeli/kelas-saya')
          return
        }

        const role: UserRole = currentRole === 'admin' ? 'Super Admin' : currentRole === 'mentor' ? 'Mentor' : 'Siswa'
        if (previous && previous.role !== role) {
          redirect('/pembeli/kelas-saya')
          return
        }

        const accept = (tier: Tier, defaultName: string, classAssignmentTier: Tier = 'junior') => {
          if (previous && !isEqualOrHigher(tier, previous.tier)) {
            redirect('/pembeli/kelas-saya')
            return false
          }
          const verified = { owner: user.id, role, tier }
          lastVerified.current = verified
          authSignal.current = { owner: user.id, signedOut: false }
          const access: VerifiedAccess = { ...verified, branding, mountKey: retained?.mountKey ?? generation, classAssignmentTier,
            name: userData.full_name || user.email || defaultName, avatar: userData.avatar_url || undefined }
          verifiedCache.current = { access, at: Date.now() }
          setView({ path: pathname, phase: 'ready', access })
          setHasChecked(true)
          return true
        }

        if (role !== 'Siswa') {
          accept('bootcamp', role === 'Super Admin' ? 'Admin' : 'Mentor')
          return
        }

        const { data: enList, error: enError, status: enStatus } = await supabase
          .from('enrollments')
          .select('id, tier, status')
          .eq('user_id', user.id)
          .eq('status', 'aktif')

        if (!isCurrent()) return
        if (enError) {
          console.error('[LmsLayout] Gagal mengambil enrollment (fail closed):', enError)
          if (isRetryableRead(enStatus)) retry(false, true)
          else redirect('/pembeli/kelas-saya')
          return
        }

        const enrollmentTiers = (enList || []).map(en => en.tier).filter(isEnrollmentTier)
        if (enrollmentTiers.length > 0) {
          const highestTier = getHighestValidEnrollmentTier(enrollmentTiers)
          if (!highestTier) {
            redirect('/pembeli/kelas-saya')
            return
          }
          const projection = await getOwnedClassEnrollments().catch(() => null)
          if (!isCurrent()) return
          const classAssignmentTier = projection && !projection.error
            ? getHighestValidEnrollmentTier(projection.data.filter(e => e.user_id === user.id).map(e => e.tier))
            : null
          if (accept(highestTier, 'Siswa', classAssignmentTier ?? 'expert') && !currentRole) {
            checkAndSyncStudentRole().catch(console.error)
          }
          return
        }

        redirect('/pembeli/kelas-saya')
      } catch (err) {
        if (!isCurrent()) return
        console.error('[LmsLayout] Exception saat memeriksa sesi:', err)
        retry(false, true)
      }
    }

    if (!redirecting.current) void fetchUser()
    return () => { isCancelled = true }
  }, [pathname, supabase, sessionRevision])

  const retryCheck = () => {
    authGeneration.current++
    setView(prev => ({ ...prev, phase: 'checking' }))
    setSessionRevision(prev => prev + 1)
  }

  const ready = current?.phase === 'ready'
  const access = current?.access
  const firstCheck = !hasChecked && (current?.phase === 'checking' || !current)

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50" data-lms-accent={access?.branding.accentColor || undefined}
      style={lmsAccentStyle(access?.branding.accentColor || '') as React.CSSProperties}>
      {ready && access ? (
        <Sidebar branding={access.branding} role={access.role} tier={access.tier} classAssignmentTier={access.classAssignmentTier} isMobileOpen={isMobileMenuOpen}
          onMobileClose={() => setIsMobileMenuOpen(false)} />
      ) : (
        <aside aria-hidden="true" className={firstCheck ? 'hidden' : 'hidden w-64 shrink-0 bg-e17-navy lg:block'} />
      )}
      <div className="flex w-0 flex-1 flex-col overflow-hidden relative">
        <div hidden={firstCheck} className={firstCheck ? undefined : 'pointer-events-none absolute inset-0 flex items-center justify-center z-0 overflow-hidden mt-16'}>
          <img src="/assets/logo-square.png" alt="" className="w-full max-w-[30rem] object-contain opacity-[0.08] mix-blend-multiply" />
        </div>
        <div className="z-50 relative flex-shrink-0">
          {ready && access ? (
            <Topbar role={access.role} userName={access.name} avatarUrl={access.avatar}
              onMobileMenuToggle={() => setIsMobileMenuOpen(true)} />
          ) : (
            <header aria-hidden="true" className={firstCheck ? 'hidden' : 'h-16 border-b border-slate-200 bg-white shadow-sm'} />
          )}
        </div>
        <main className="relative flex-1 overflow-y-auto focus:outline-none z-10">
          {firstCheck && (
            <div role="status" className="flex h-full w-full items-center justify-center">
              <div className="flex flex-col items-center gap-6">
                <img src="/assets/logo-loading.webp" alt="" className="w-40 h-40 object-contain" />
                <span className="text-slate-500 font-medium tracking-wide">Memeriksa kredensial...</span>
              </div>
            </div>
          )}
          {!ready && !firstCheck && (
            <div className="flex flex-wrap items-center gap-x-4 px-4 py-2 text-sm text-slate-700">
              <span role="status">
                {current?.phase === 'retry' ? 'Sesi belum bisa diperiksa.' : 'Memeriksa sesi…'}
              </span>
              {current?.phase === 'retry' && (
                <button type="button" className="min-h-11 font-medium text-indigo-700 underline" onClick={retryCheck}>
                  Coba Lagi
                </button>
              )}
            </div>
          )}
          {access && (
            <div key={access.mountKey} hidden={!ready} inert={!ready}
              className={ready ? 'py-6 px-4 sm:px-6 lg:px-8 animate-fade-in min-h-full' : undefined}>
              {children}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
