"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { LayoutDashboard, BookOpen, Users, Folder, Settings, FileText, CheckSquare, Award, Scan, Trophy, PieChart, ShieldAlert, Megaphone, Ticket, MessageSquare, Globe, ShoppingCart, Wallet, Video, Lock } from "lucide-react"
import { cn } from "@/lib/utils"
import { Capability, Tier, getCapabilityAccess } from "@/lib/access-tier"
import { getSidebarCounts } from "@/app/(lms)/sidebar-counts"

export type UserRole = "Super Admin" | "Mentor" | "Siswa"

interface SidebarProps {
  branding: { institutionName: string; contactEmail: string; logoUrl: string }
  role: UserRole
  tier?: Tier
  classAssignmentTier?: Tier
  className?: string
  isMobileOpen?: boolean
  onMobileClose?: () => void
}

export function Sidebar({ branding: { institutionName, contactEmail, logoUrl }, role, tier, classAssignmentTier = 'junior', className, isMobileOpen, onMobileClose }: SidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [adminMode, setAdminMode] = React.useState<"lms" | "marketing">("lms")
  const [counts, setCounts] = React.useState<Record<string, number>>({})

  React.useEffect(() => {
    let active = true
    let loading = false
    function refreshCounts() {
      if (loading) return
      loading = true
      React.startTransition(async () => {
        try {
          const fresh = await getSidebarCounts()
          if (active) setCounts(fresh)
        } catch {
          if (active) setCounts({})
        } finally {
          loading = false
        }
      })
    }
    refreshCounts()
    const interval = window.setInterval(refreshCounts, 30_000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [pathname, role])

  React.useEffect(() => {
    if (role === "Super Admin") {
      if (pathname.startsWith("/admin/marketing")) {
        setAdminMode("marketing")
      } else {
        setAdminMode("lms")
      }
    }
  }, [pathname, role])

  const navItems = React.useMemo(() => {
    switch (role) {
      case "Super Admin":
        const lmsAdminItems = [
          { name: "Dashboard", href: "/admin", icon: LayoutDashboard },
          { name: "Manajemen Program", href: "/admin/programs", icon: BookOpen },
          { name: "Manajemen Batch", href: "/admin/batches", icon: Folder },
          { name: "Manajemen Siswa", href: "/admin/students", icon: Users },
          { name: "Manajemen Pengguna", href: "/admin/users", icon: Users },
          { name: "Nilai & Peringkat", href: "/admin/grades", icon: Trophy },
          { name: "Penilaian BNSP", href: "/admin/bnsp", icon: Award },
          { name: "Laporan & Data", href: "/admin/reports", icon: PieChart },
          { name: "Sertifikat", href: "/admin/certificates", icon: Award },
          { name: "Portofolio Siswa", href: "/admin/portfolios", icon: Folder },
          { name: "Broadcast", href: "/admin/broadcast", icon: Megaphone },
          { name: "Tiket Bantuan", href: "/admin/helpdesk", icon: Ticket },
          { name: "Log Audit", href: "/admin/audit", icon: ShieldAlert },
          { name: "Pengaturan", href: "/admin/settings", icon: Settings },
        ]

        const marketingAdminItems = [
          { name: "Dashboard Course", href: "/admin/marketing/dashboard", icon: LayoutDashboard },
          { name: "Pengguna Web", href: "/admin/marketing/leads", icon: Users },
          { name: "Program & Video", href: "/admin/marketing/programs", icon: BookOpen },
          { name: "Order Pendaftaran", href: "/admin/marketing/orders", icon: ShoppingCart },
          { name: "Rekening Pembayaran", href: "/admin/marketing/payment-accounts", icon: Wallet },
        ]
        
        return adminMode === "lms" ? lmsAdminItems : marketingAdminItems
      case "Mentor":
        return [
          { name: "Dashboard", href: "/mentor", icon: LayoutDashboard },
          { name: "Batch Saya", href: "/mentor/batches", icon: BookOpen },
          { name: "Pesan & Diskusi", href: "/mentor/messages", icon: MessageSquare },
          { name: "Penilaian Tugas", href: "/mentor/assignments", icon: CheckSquare },
          { name: "Penilaian Kuis", href: "/mentor/quizzes", icon: FileText },
          { name: "Proyek Akhir", href: "/mentor/projects", icon: Trophy },
          { name: "Validasi Portofolio", href: "/mentor/portfolio-review", icon: Award },
          { name: "Penilaian BNSP", href: "/mentor/bnsp", icon: Award },
          { name: "Tiket Bantuan", href: "/mentor/helpdesk", icon: Ticket },
        ]
      case "Siswa": {
        const studentItems = [
          { name: "Dashboard", href: "/siswa", icon: LayoutDashboard },
          { name: "Akses Video", href: "/siswa/video", icon: Video },
          { name: "Materi Belajar", href: "/siswa/courses", icon: BookOpen },
        ]

        // Menu yang tidak termasuk paket disembunyikan; halaman tetap dijaga server. Tier efektif (upgrade) ikut dihitung.
        const granted = (cap: Capability) => [tier || 'junior', classAssignmentTier].some(t => getCapabilityAccess(t, cap) === 'granted')
        if (granted('bnsp_exam')) studentItems.push({ name: "Sertifikasi BNSP", href: "/siswa/bnsp", icon: Award })

        const classWork = getCapabilityAccess(classAssignmentTier, 'class_assignments') === 'granted'
        studentItems.push({ name: "Pesan & Diskusi", href: "/siswa/messages", icon: MessageSquare })
        if (classWork) studentItems.push(
          { name: "Tugas Harian", href: "/siswa/assignments", icon: CheckSquare },
          { name: "Proyek Akhir", href: "/siswa/projects", icon: Trophy },
          { name: "Portofolio", href: "/siswa/portfolio", icon: FileText },
        )
        studentItems.push(
          { name: "Sertifikat", href: "/siswa/certificates", icon: Award },
          { name: "Tiket Bantuan", href: "/siswa/helpdesk", icon: Ticket },
        )

        return studentItems
      }
      default:
        return []
    }
  }, [role, adminMode, tier, classAssignmentTier])

  return (
    <>
      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-sm lg:hidden transition-opacity duration-300"
          onClick={onMobileClose}
        />
      )}

      {/* Sidebar Content */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-64 transform bg-e17-navy border-r border-e17-navy transition-transform duration-300 ease-in-out lg:static lg:translate-x-0 flex flex-col",
          isMobileOpen ? "translate-x-0" : "-translate-x-full",
          className
        )}
      >
        {/* Logo Area */}
        <div className="flex h-16 items-center px-6 bg-e17-navy border-b border-white/10 shrink-0">
          <Link href="/" className="flex items-center">
            <img src={logoUrl || "/assets/logo-wide.png"} alt={institutionName} referrerPolicy="no-referrer"
              className="h-8 w-auto object-contain"
            />
          </Link>
        </div>

        {/* Role Badge */}
        <div className="px-5 py-3 border-b border-white/5">
          <div className="flex items-center space-x-2">
            <div className="h-2 w-2 rounded-full bg-e17-primary"></div>
            <span className="text-xs font-semibold text-blue-200 uppercase tracking-wider">{role}</span>
          </div>
        </div>

        {/* Toggle Mode for Super Admin */}
        {role === "Super Admin" && (
          <div className="px-4 py-3 border-b border-white/5 shrink-0">
            <div className="flex p-1 bg-e17-navy-active rounded-lg">
              <button
                onClick={() => {
                  setAdminMode("lms")
                  router.push("/admin")
                }}
                className={cn(
                  "flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors",
                  adminMode === "lms" ? "bg-e17-primary text-white" : "text-blue-200 hover:text-white"
                )}
              >
                LMS
              </button>
              <button
                onClick={() => {
                  setAdminMode("marketing")
                  router.push("/admin/marketing/dashboard")
                }}
                className={cn(
                  "flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors",
                  adminMode === "marketing" ? "bg-e17-primary text-white" : "text-blue-200 hover:text-white"
                )}
              >
                Course
              </button>
            </div>
          </div>
        )}

        {/* Navigation */}
        <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
          {navItems.map((item) => {
            const isDashboardRoot = item.href === '/admin' || item.href === '/mentor' || item.href === '/siswa'
            const isActive = isDashboardRoot 
              ? pathname === item.href 
              : pathname === item.href || pathname.startsWith(`${item.href}/`)
            const count = item.icon === Lock ? 0 : counts[item.href] ?? 0
            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={onMobileClose}
                className={cn(
                  "group flex items-center rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-200",
                  isActive
                    ? "bg-white/10 text-white border-l-[3px] border-e17-primary ml-0 pl-[9px]"
                    : "text-blue-100 hover:bg-white/5 hover:text-white border-l-[3px] border-transparent ml-0 pl-[9px]"
                )}
              >
                <item.icon
                  className={cn(
                    "mr-3 h-[18px] w-[18px] flex-shrink-0 transition-colors duration-200",
                    isActive ? "text-e17-primary" : "text-blue-200 group-hover:text-white"
                  )}
                  aria-hidden="true"
                />
                {item.name}
                {count > 0 && (
                  <span className="ml-auto shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-blue-100">
                    <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
                    <span className="sr-only">{`${count} ${item.href.endsWith("/messages") ? "belum dibaca" : "menunggu"}`}</span>
                  </span>
                )}
              </Link>
            )
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="px-4 py-6 border-t border-white/10 shrink-0 bg-e17-navy mt-auto">
          <div className="flex flex-col gap-5">
            <Link 
              href="/"
              className="flex items-center justify-center gap-2 w-full py-2.5 px-3 bg-white/10 hover:bg-e17-primary hover:text-e17-navy text-blue-100 text-sm font-medium rounded-lg transition-all duration-200"
            >
              <Globe className="w-4 h-4" />
              Ke Web Utama
            </Link>
            
            <div className="flex flex-col items-center justify-center gap-2">
              <img src={logoUrl || "/assets/logo-wide.png"} alt={institutionName} referrerPolicy="no-referrer"
                className="h-6 w-auto object-contain opacity-50 grayscale hover:grayscale-0 hover:opacity-100 transition-all"
              />
              <p className="text-xs text-center text-blue-200 font-medium [overflow-wrap:anywhere]">© {new Date().getFullYear()} {institutionName} · {contactEmail}</p>
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}
