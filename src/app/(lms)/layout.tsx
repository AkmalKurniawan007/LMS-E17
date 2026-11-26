"use client"

import * as React from "react"
import { Sidebar, type UserRole } from "@/components/layout/sidebar"
import { Topbar } from "@/components/layout/topbar"
import { usePathname } from "next/navigation"
import { createClient } from "@/utils/supabase/client"
import { Tier, isEnrollmentTier, getHighestValidEnrollmentTier } from "@/lib/access-tier"
import { checkAndSyncStudentRole } from "@/app/(lms)/actions"

/**
 * LmsLayout (Client Component)
 * CATATAN KEAMANAN:
 * Client layout ini BUKAN security boundary; layout hanya mengontrol tampilan UI,
 * sidebar, dan navigasi umum. Perlindungan hak akses otorisatif ditegakkan
 * secara fail-closed di server-side (requireCapability, Server Actions, API routes).
 */
export default function LmsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false)
  const [userName, setUserName] = React.useState<string>("Memuat...")
  const [userAvatar, setUserAvatar] = React.useState<string | undefined>(undefined)
  const [sessionRevision, setSessionRevision] = React.useState(0)
  const pathname = usePathname()
  const supabase = createClient()

  // State awal netral
  const [userRole, setUserRole] = React.useState<UserRole>("Siswa")
  const [userTier, setUserTier] = React.useState<Tier>('junior')
  const [isLoading, setIsLoading] = React.useState(true)
  const authGeneration = React.useRef(0)
  const isProgramEditor = pathname === '/admin/marketing/programs'
  const verifiedProgramAdmin = React.useRef<string | null>(null)
  const [retainProgramEditor, setRetainProgramEditor] = React.useState(false)

  // Listen to auth state changes to invalidate stale sessions even on the same pathname
  React.useEffect(() => {
    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return
      // Supabase can emit SIGNED_IN again on tab focus without changing the account.
      const retain = isProgramEditor && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') &&
        verifiedProgramAdmin.current !== null && session?.user?.id === verifiedProgramAdmin.current
      if (!retain) verifiedProgramAdmin.current = null
      setRetainProgramEditor(retain)
      // Invalidate in-flight responses before React schedules effect cleanup.
      authGeneration.current++
      // Reset immediately to neutral state to prevent stale privilege rendering
      setIsLoading(true)
      setUserRole("Siswa")
      setUserTier("junior")
      setUserName("Memuat...")
      setUserAvatar(undefined)
      setSessionRevision(prev => prev + 1)
    })

    return () => {
      authSub?.subscription?.unsubscribe?.()
    }
  }, [supabase, isProgramEditor])

  React.useEffect(() => {
    let isCancelled = false
    const generation = ++authGeneration.current
    const isCurrent = () => !isCancelled && generation === authGeneration.current
    const recheckingAdmin = isProgramEditor ? verifiedProgramAdmin.current : null
    const discardProgramEditor = () => {
      verifiedProgramAdmin.current = null
      setRetainProgramEditor(false)
    }
    if (!isProgramEditor) discardProgramEditor()

    // RESET STATE HAK AKSES SEGERA saat siklus pemeriksaan baru / pergantian path / sesi
    // Mencegah hak istimewa lama (bootcamp/admin) tetap ter-render saat revalidasi sesi
    setIsLoading(true)
    setUserRole("Siswa")
    setUserTier("junior")
    setUserName("Memuat...")
    setUserAvatar(undefined)

    const fetchUser = async () => {
      try {
        const { data: authData, error: authError } = await supabase.auth.getUser()
        if (!isCurrent()) return
        if (authError || !authData?.user || (recheckingAdmin !== null && authData.user.id !== recheckingAdmin)) {
          discardProgramEditor()
          if (!isCancelled) {
            window.location.href = '/pembeli/login'
          }
          return
        }

        const user = authData.user

        const { data: userData, error: userError } = await supabase
          .from('users')
          .select('full_name, avatar_url, role')
          .eq('id', user.id)
          .single()

        if (!isCurrent()) return
        if (userError || !userData) {
          discardProgramEditor()
          console.error('[LmsLayout] Gagal memuat profil pengguna:', userError)
          if (!isCancelled) {
            window.location.href = '/pembeli/login'
          }
          return
        }

        const currentRole = userData.role
        if (recheckingAdmin !== null && currentRole !== 'admin') {
          discardProgramEditor()
          window.location.href = '/pembeli/kelas-saya'
          return
        }

        // Allowlist peran DB: hanya admin, mentor, siswa, atau null (calon pembeli)
        const ALLOWED_STAFF_ROLES = ['admin', 'mentor'] as const
        const ALLOWED_ALL_ROLES = [...ALLOWED_STAFF_ROLES, 'siswa']

        if (currentRole !== null && !ALLOWED_ALL_ROLES.includes(currentRole as any)) {
          console.error('[LmsLayout] Peran pengguna tidak dikenal (fail closed):', currentRole)
          if (!isCancelled) {
            window.location.href = '/pembeli/kelas-saya'
          }
          return
        }

        // 1. Peran Staf Terverifikasi (Admin / Super Admin / Mentor)
        // Diberikan akses staf langsung dari profil DB tanpa bergantung pada kueri enrollment kelas
        if (currentRole === 'admin') {
          if (!isCancelled) {
            verifiedProgramAdmin.current = isProgramEditor ? user.id : null
            setUserRole('Super Admin')
            setUserTier('bootcamp')
            setUserName(userData.full_name || user.email || "Admin")
            setUserAvatar(userData.avatar_url || undefined)
            setIsLoading(false)
          }
          return
        }

        if (currentRole === 'mentor') {
          if (!isCancelled) {
            setUserRole('Mentor')
            setUserTier('bootcamp')
            setUserName(userData.full_name || user.email || "Mentor")
            setUserAvatar(userData.avatar_url || undefined)
            setIsLoading(false)
          }
          return
        }

        // 2. Kueri Enrollment Aktif Pengguna (HANYA tier kanonikal valid)
        const { data: enList, error: enError } = await supabase
          .from('enrollments')
          .select('id, tier, status')
          .eq('user_id', user.id)
          .eq('status', 'aktif')

        if (!isCurrent()) return
        if (enError) {
          console.error('[LmsLayout] Gagal mengambil enrollment (fail closed):', enError)
          if (!isCancelled) {
            window.location.href = '/pembeli/kelas-saya'
          }
          return
        }

        const validEnrollments = (enList || []).filter((en: any) => isEnrollmentTier(en.tier))

        if (validEnrollments.length > 0) {
          // Pengguna memiliki enrollment aktif kelas LMS yang terverifikasi
          const validTierList = validEnrollments.map((en: any) => en.tier)
          const highestTier = getHighestValidEnrollmentTier(validTierList)

          if (!highestTier) {
            // Resolver mengembalikan null -> fail closed tanpa fallback grant
            if (!isCancelled) {
              window.location.href = '/pembeli/kelas-saya'
            }
            return
          }

          // Jika role sebelumnya NULL dan effect belum dibatalkan, sinkronkan ke DB menjadi siswa di background
          if (!currentRole && !isCancelled) {
            checkAndSyncStudentRole().catch(console.error)
          }

          if (!isCancelled) {
            setUserRole('Siswa')
            setUserTier(highestTier)
            setUserName(userData.full_name || user.email || "Siswa")
            setUserAvatar(userData.avatar_url || undefined)
            setIsLoading(false)
          }
          return
        }

        // 3. Jika TIDAK memiliki enrollment kelas LMS valid, periksa akses video aktif mandiri
        const { data: vaList, error: vaError } = await supabase
          .from('video_access')
          .select('id, tier, expires_at')
          .eq('user_id', user.id)
          .eq('is_active', true)

        if (!isCurrent()) return
        if (vaError) {
          console.error('[LmsLayout] Gagal mengambil video_access (fail closed):', vaError)
          if (!isCancelled) {
            window.location.href = '/pembeli/kelas-saya'
          }
          return
        }

        const validVa = (vaList || []).find((va: any) => {
          if (!va.expires_at) return true
          const expDate = new Date(va.expires_at)
          return expDate.toString() !== 'Invalid Date' && expDate > new Date()
        })

        if (validVa) {
          // Akses video mandiri sah: berikan tampilan video-only ('junior') di layout
          // JANGAN lakukan promosi peran di DB untuk pengguna video-only
          if (!isCancelled) {
            setUserRole('Siswa')
            setUserTier('junior')
            setUserName(userData.full_name || user.email || "Pengguna")
            setUserAvatar(userData.avatar_url || undefined)
            setIsLoading(false)
          }
          return
        }

        // 4. Tidak memiliki enrollment kelas valid dan tidak memiliki video aktif
        // Termasuk: calon pembeli role NULL, atau pendaftaran lama dengan tier NULL saja
        // Arahkan ke /pembeli/kelas-saya di mana status pendaftaran / order ditampilkan aman
        if (!isCancelled) {
          window.location.href = '/pembeli/kelas-saya'
        }
      } catch (err) {
        console.error('[LmsLayout] Exception saat memeriksa sesi:', err)
        if (isCurrent()) {
          discardProgramEditor()
          window.location.href = '/pembeli/login'
        }
      }
    }

    fetchUser()

    return () => {
      isCancelled = true
    }
  }, [pathname, isProgramEditor, supabase, sessionRevision])

  const loadingScreen = isLoading && (
    <div className="flex h-screen w-full items-center justify-center bg-gray-50">
      <div className="flex flex-col items-center gap-6">
        <img
          src="/assets/logo-loading.webp"
          alt="Memuat..."
          className="w-40 h-40 object-contain"
        />
        <span className="text-slate-500 font-medium tracking-wide">Memeriksa kredensial...</span>
      </div>
    </div>
  )

  const dashboard = (
    <div hidden={isLoading} className={isLoading ? undefined : "flex h-screen overflow-hidden bg-gray-50"}>
      <Sidebar
        role={userRole}
        tier={userTier}
        isMobileOpen={isMobileMenuOpen}
        onMobileClose={() => setIsMobileMenuOpen(false)}
      />
      <div className="flex w-0 flex-1 flex-col overflow-hidden relative">
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-0 overflow-hidden mt-16">
          <img
            src="/assets/logo-square.png"
            alt="Watermark"
            className="w-full max-w-[30rem] object-contain opacity-[0.08] mix-blend-multiply"
          />
        </div>

        <div className="z-50 relative flex-shrink-0">
          <Topbar
            role={userRole}
            userName={userName}
            avatarUrl={userAvatar}
            onMobileMenuToggle={() => setIsMobileMenuOpen(true)}
          />
        </div>

        <main className="relative flex-1 overflow-y-auto focus:outline-none z-10">
          <div className="py-6 px-4 sm:px-6 lg:px-8 animate-fade-in min-h-full">
            {children}
          </div>
        </main>
      </div>
    </div>
  )

  return <>{loadingScreen}{(!isLoading || (isProgramEditor && retainProgramEditor)) && dashboard}</>
}
