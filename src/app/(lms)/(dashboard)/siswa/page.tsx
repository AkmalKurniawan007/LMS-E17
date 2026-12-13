import { createClient } from "@/utils/supabase/server"
import { redirect } from "next/navigation"
import SiswaDashboardClient from "./client"
import { syncUserRoleIfEnrolled } from "@/lib/auth.server"
import { Tier, hasCapability, isEnrollmentTier, TIER_RANK } from "@/lib/access-tier"
import { getOwnedClassEnrollments } from '@/lib/enrollment-authority-actions'
import { getAppSettings } from '@/lib/app-settings.server'
import { submissionClosed } from '@/lib/task-deadline'
import { resolveBatchTimezone } from '@/lib/session-schedule-window'

export const revalidate = 0;

function sessionSchedule({ scheduled_at, start_time, end_time }: {
  scheduled_at: string; start_time: string | null; end_time: string | null
}, timezone?: string | null) {
  const zone = resolveBatchTimezone(timezone) ?? resolveBatchTimezone('WIB')!
  const date = scheduled_at.slice(0, 10)
  const start = start_time?.slice(0, 5)
  const end = end_time?.slice(0, 5)
  if (start) return { date, time: `${end ? `${start}–${end}` : start} ${zone.label}` }

  // Hanya timestamp lama yang perlu dikonversi; tengah malam UTC adalah token tanggal.
  const ms = Date.parse(scheduled_at)
  if (!Number.isFinite(ms) || ms % 86400000 === 0) return { date, time: 'Waktu menyusul' }
  const local = new Date(ms + zone.offsetMinutes * 60000).toISOString()
  const time = local.slice(11, 16)
  return { date: local.slice(0, 10), time: time === '00:00' ? 'Waktu menyusul' : `${time} ${zone.label}` }
}

export default async function SiswaDashboardPage() {
  const supabase = await createClient()
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData?.user) {
    redirect("/login?next=%2Fsiswa")
  }

  const userId = authData.user.id
  // Pastikan role tersinkronisasi jika user memiliki enrollment aktif yang sah
  await syncUserRoleIfEnrolled(userId)

  let initialData: any = {
    calendarEvents: [],
    activeBootcamp: null,
    nextSession: null,
    pendingTasks: [],
    latestAnnouncement: null,
    videoAccesses: [],
    hasPendingOrder: false,
    pendingOrderData: null,
    isPendingVerification: false,
  }

  // Query independen (notifikasi, enrollment, tier) dijalankan bersamaan setelah sinkronisasi role
  const [{ data: latestNotifs }, { data: rawEnrollments, error: enrollError }, currentEnrollments] = await Promise.all([
    supabase
      .from('in_app_notifications')
      .select('*')
      .eq('user_id', userId)
      .eq('is_read', false)
      .order('created_at', { ascending: false })
      .limit(1),
    supabase
      .from('enrollments')
      .select(`
        id,
        tier,
        status,
        batch_id,
        batches (
          id,
          name,
          timezone,
          batch_mentors ( users ( full_name ) )
        )
      `)
      .eq('user_id', userId)
      .eq('status', 'aktif'),
    getOwnedClassEnrollments(),
  ])

  if (latestNotifs && latestNotifs.length > 0) {
    initialData.latestAnnouncement = latestNotifs[0]
  }

  // 1. Get Enrollments & Active Bootcamp
  // Kueri enrollment aktif dengan tier kanonikal.
  // Jika terjadi query error, fail-closed (jangan jalankan fallback tanpa tier yang memberikan hak sembarangan).
  if (enrollError) {
    console.error('[siswa/page] Error fetching enrollments (fail closed):', enrollError)
  }

  const validEnrollments = (!enrollError && !currentEnrollments.error && rawEnrollments)
    ? rawEnrollments.map((en: any)=>({...en,tier:currentEnrollments.data.find(e=>e.id===en.id && e.batch_id===en.batch_id)?.tier ?? null})).filter((en: any) => isEnrollmentTier(en.tier))
    : []

  const hasNullEnrollmentsOnly = (!enrollError && rawEnrollments && rawEnrollments.length > 0) && validEnrollments.length === 0

  if (validEnrollments.length === 0) {
    // Tidak ada enrollment aktif dengan tier valid.
    // Cek apakah user memiliki akses video aktif dan belum kedaluwarsa
    const { data: videoData, error: vaError } = await supabase
      .from('video_access')
      .select('*')
      .eq('user_id', userId)
      .eq('is_active', true)

    const validVideos = (!vaError && videoData)
      ? videoData.filter((va: any) => {
          if (!va.expires_at) return true
          const expDate = new Date(va.expires_at)
          return expDate.toString() !== 'Invalid Date' && expDate > new Date()
        })
      : []

    if (validVideos.length > 0) {
      initialData.videoAccesses = validVideos
      initialData.tier = 'junior'
      initialData.enrollmentStatus = 'Aktif'
    } else if (hasNullEnrollmentsOnly) {
      // User memiliki enrollment aktif tetapi tier bernilai NULL (menunggu verifikasi admin)
      initialData.isPendingVerification = true
    } else {
      // Cek apakah ada order pending (sudah beli tapi belum dikonfirmasi)
      const { data: pendingOrders } = await supabase
        .from('checkout_orders')
        .select('id, payment_proof_url')
        .eq('user_id', userId)
        .eq('status', 'pending')
        .limit(1)

      if (pendingOrders && pendingOrders.length > 0) {
        const order = pendingOrders[0]
        initialData.hasPendingOrder = true
        initialData.pendingOrderData = {
          id: order.id,
          hasProof: !!order.payment_proof_url
        }
      }
    }
  } else {
    // Siswa memiliki satu atau lebih enrollment aktif terverifikasi.
    // Pilih secara deterministik enrollment dengan tier rank tertinggi untuk tampilan dashboard tunggal
    validEnrollments.sort((a: any, b: any) => {
      const rankA = TIER_RANK[a.tier as Tier] ?? 0
      const rankB = TIER_RANK[b.tier as Tier] ?? 0
      return rankB - rankA
    })

    const chosenEnrollment = validEnrollments[0]
    const resolvedTier = chosenEnrollment.tier as Tier
    initialData.tier = resolvedTier
    initialData.enrollmentStatus = chosenEnrollment.status || 'Aktif'

    const currentBatch = chosenEnrollment.batches as any
    const batchId = currentBatch?.id
    const mentorName = currentBatch?.batch_mentors?.[0]?.users?.full_name || "Tidak ada Mentor"

    if (batchId) {
      // 2. Fetch Sessions for Progress and Calendar
      const { data: sessions } = await supabase
        .from('sessions')
        .select('id, title, scheduled_at, start_time, end_time, meeting_link, meeting_link_status, session_type, location_type, location_name, location_maps_url, status, batches(name)')
        .eq('batch_id', batchId)
        .order('order_number', { ascending: true })

      // Query yang hanya butuh sesi dimulai bersamaan; hasilnya di-await di tempat semula.
      const allSessionIds = sessions?.map((s: any) => s.id) ?? []
      const onlineSessionIdsEarly = sessions?.filter((s: any) => s.session_type === 'online').map((s: any) => s.id) ?? []
      const mainAttP = sessions ? Promise.resolve(supabase.from('attendances').select('id, session_id').eq('user_id', userId).in('session_id', allSessionIds)) : null
      const tasksP = allSessionIds.length > 0 && hasCapability(resolvedTier, 'class_assignments')
        ? Promise.all([
            supabase.from('tasks').select('id, title, deadline, sessions(title)').in('session_id', allSessionIds),
            supabase.from('task_submissions').select('task_id').eq('user_id', userId),
            getAppSettings(),
          ])
        : null
      const onlineAttP = onlineSessionIdsEarly.length > 0
        ? Promise.resolve(supabase.from('attendances').select('id, session_id').eq('user_id', userId).in('session_id', onlineSessionIdsEarly))
        : null
      const materialsP = sessions && allSessionIds.length > 0
        ? Promise.resolve(supabase.from('materials').select('id').in('session_id', allSessionIds))
        : null
      const bnspP = sessions && allSessionIds.length > 0 && (resolvedTier === 'complete' || resolvedTier === 'bootcamp')
        ? Promise.resolve(supabase.from('bnsp_progress').select('theory_status, theory_score, portfolio_status, assessor_status').eq('enrollment_id', chosenEnrollment.id).maybeSingle())
        : null

      if (sessions) {
        // Calculate Progress
        const totalSessions = sessions.length
        const completedSessions = sessions.filter((s: any) => s.status === 'completed').length
        const progressPercentage = totalSessions > 0 ? Math.round((completedSessions / totalSessions) * 100) : 0

        // Determine Jadwal Hari Ini (Today's Schedule)
        const d = new Date()
        const localTodayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        
        const upcomingSession = sessions.find((s: any) => {
          if (!s.scheduled_at) return false
          const sessDateStr = s.scheduled_at.substring(0, 10)
          return sessDateStr === localTodayStr
        })
        
        let formattedNextSession = null
        if (upcomingSession) {
          const schedule = sessionSchedule(upcomingSession, currentBatch.timezone)
          const dateObj = new Date(schedule.date)
          const link = upcomingSession.meeting_link
          const canJoin = upcomingSession.session_type === 'online' && upcomingSession.meeting_link_status === 'approved'
            && link && /^https:\/\//i.test(link) && URL.canParse(link)
          formattedNextSession = {
            id: upcomingSession.id,
            title: upcomingSession.title,
            date: `${dateObj.toLocaleDateString('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })}, ${schedule.time}`,
            mode: upcomingSession.session_type === 'online' ? 'Online' : 'Offline',
            session_type: upcomingSession.session_type,
            location_type: upcomingSession.location_type,
            location_name: upcomingSession.location_name,
            location_maps_url: upcomingSession.location_maps_url,
            link: canJoin ? link : null,
          }
        }

        // Generate Calendar Events
        const eventsMap: Record<string, any[]> = {}
        sessions.forEach((s: any) => {
          if (!s.scheduled_at) return
          const { date: dateStr, time } = sessionSchedule(s, currentBatch.timezone)
          
          if (!eventsMap[dateStr]) eventsMap[dateStr] = []
          eventsMap[dateStr].push({
            id: s.id,
            title: `[${(s.batches as any)?.name || 'Batch'}] ${s.title}`,
            time,
            type: s.session_type,
            metadata: { batch: (s.batches as any)?.name }
          })
        })
        
        initialData.calendarEvents = Object.keys(eventsMap).map(date => ({ date, items: eventsMap[date] }))
        initialData.nextSession = formattedNextSession

        // Fetch Attendance
        const { data: attendances, error: mainAttError } = await mainAttP!

        if (mainAttError) {
          console.error('[siswa/page] Error fetching attendances for activeBootcamp:', mainAttError)
        }
          
        const attendedCount = attendances?.length || 0
        const passedSessionsCount = completedSessions > 0 ? completedSessions : 1
        const attPercentage = Math.round((attendedCount / passedSessionsCount) * 100)
        
        initialData.activeBootcamp = {
           id: currentBatch.id,
           name: currentBatch.name,
           batch: "Batch Saat Ini",
           mentor: mentorName,
           progress: { completed: completedSessions, total: totalSessions, percentage: progressPercentage > 100 ? 100 : progressPercentage },
           attendance: { percentage: attPercentage > 100 ? 100 : attPercentage, isEligible: attPercentage >= 80 }
        }
      }

      // Ringkasan tugas hanya memakai sesi dari batch terpilih dengan tier efektif Paket 3.
      const sessionIds = sessions?.map((s: any) => s.id) ?? []
      if (sessionIds.length > 0 && hasCapability(resolvedTier, 'class_assignments')) {
        const [{ data: tasks, error: tasksError }, { data: submissions, error: subsError }, { lateGraceHours }] = await tasksP!

        if (tasksError) {
          console.error('[siswa/page] Error fetching tasks:', tasksError)
        }

        if (subsError) {
          console.error('[siswa/page] Error fetching task_submissions:', subsError)
        }

        if (tasks) {
           const submittedTaskIds = new Set(submissions?.map(s => s.task_id) || [])
           
           const pending = tasks.filter(t => !submittedTaskIds.has(t.id)).map(t => ({
             id: t.id,
             title: t.title,
             deadlineRaw: t.deadline,
             deadline: t.deadline ? new Date(t.deadline).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : "Tidak ada",
             status: "Belum Dikerjakan"
           })).filter(t => !submissionClosed(t.deadlineRaw, lateGraceHours))
           
           initialData.pendingTasks = pending
        }

      }

      if (sessions && sessionIds.length > 0) {
        // T10: Ringkasan Status untuk Kartu "Paket Saya" (TierStatusCard)
        // 1. Kehadiran Live: hitung baris attendances milik siswa pada sesi online di batch
        const onlineSessions = sessions.filter((s: any) => s.session_type === 'online')
        const onlineSessionIds = onlineSessions.map((s: any) => s.id)

        let onlineAttendedCount = 0
        if (onlineSessionIds.length > 0) {
          const { data: onlineAttendances, error: attError } = await onlineAttP!

          if (attError) {
            console.error('[siswa/page] Error fetching attendances for tierSummary:', attError)
          } else if (onlineAttendances) {
            onlineAttendedCount = onlineAttendances.length
          }
        }

        // 2. Materi Pembelajaran Selesai (material_progress vs materials)
        let batchMaterialsCount = 0
        let completedMaterialsCount = 0
        const { data: batchMaterials, error: matError } = await materialsP!

        if (matError) {
          console.error('[siswa/page] Error fetching materials for tierSummary:', matError)
        } else if (batchMaterials) {
          batchMaterialsCount = batchMaterials.length
          if (batchMaterialsCount > 0) {
            const matIds = batchMaterials.map(m => m.id)
            const { data: completedMats, error: matProgError } = await supabase
              .from('material_progress')
              .select('id')
              .eq('user_id', userId)
              .eq('is_completed', true)
              .in('material_id', matIds)

            if (matProgError) {
              console.error('[siswa/page] Error fetching material_progress for tierSummary:', matProgError)
            } else if (completedMats) {
              completedMaterialsCount = completedMats.length
            }
          }
        }

        // 3. Status BNSP (bnsp_progress, HANYA jika tier kanonikal 'complete' atau 'bootcamp')
        let bnspSummary = undefined
        if (resolvedTier === 'complete' || resolvedTier === 'bootcamp') {
          const { data: bnspProg, error: bnspError } = await bnspP!

          if (bnspError) {
            console.error('[siswa/page] Error fetching bnsp_progress for tierSummary:', bnspError)
          } else if (bnspProg) {
            bnspSummary = {
              theoryStatus: bnspProg.theory_status || 'not_started',
              theoryScore: bnspProg.theory_score ?? null,
              portfolioStatus: bnspProg.portfolio_status || 'not_submitted',
              assessorStatus: bnspProg.assessor_status || 'pending',
            }
          }
        }

        initialData.tierSummary = {
          liveAttendance: {
            attended: onlineAttendedCount,
            total: onlineSessions.length,
          },
          materials: {
            completed: completedMaterialsCount,
            total: batchMaterialsCount,
          },
          bnsp: bnspSummary,
        }
      }
    }
  }

  return <SiswaDashboardClient initialData={initialData} />
}
