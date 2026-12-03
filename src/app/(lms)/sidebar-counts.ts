'use server'

import { createClient } from '@/utils/supabase/server'
import { hasCapability } from '@/lib/access-tier'
import { getOwnedClassEnrollments } from '@/lib/enrollment-authority-actions'
import { canSubmitFinalProject } from '@/lib/mentoring-package'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'
import { getAdminMidtransPayment } from '@/lib/payments/midtrans-checkout.server'
import { getMentorSubmissions as getAssignments } from './(dashboard)/mentor/assignments/actions'
import { getMentorSubmissions as getProjects } from './(dashboard)/mentor/projects/actions'
import { getPendingPortfolios } from './(dashboard)/mentor/portfolio-review/actions'

type SessionClient = Awaited<ReturnType<typeof createClient>>

async function countUnread(supabase: SessionClient, userId: string) {
  // Same session membership + read gate as chat-access.server.ts; polling never provisions rooms.
  const { data: rooms, error } = await supabase.from('chat_participants')
    .select('room_id, last_read_at').eq('user_id', userId)
  if (error || !rooms) throw Error('Chat memberships unavailable')

  const counts = await Promise.all(rooms.map(async ({ room_id, last_read_at }) => {
    if (!isStrictUuid(room_id)) throw Error('Invalid chat room')
    const { data: canRead, error: gateError } = await supabase.rpc('app_can_access_chat_room', {
      p_room_id: room_id, p_for_write: false,
    })
    if (gateError) throw gateError
    if (canRead !== true) return 0

    const { count, error: countError } = await supabase.from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('room_id', room_id).neq('sender_id', userId)
      .gt('created_at', last_read_at || '1970-01-01T00:00:00Z')
    if (countError || count === null) throw Error('Unread count unavailable')
    return count
  }))
  return counts.reduce((total, count) => total + count, 0)
}

async function countStudentTasks(supabase: SessionClient, userId: string, batchIds: string[], final: boolean) {
  if (!batchIds.length) return 0

  const { data: sessions, error } = await supabase.from('sessions')
    .select('tasks(id, deadline, is_final_project, is_bnsp)').in('batch_id', batchIds)
  if (error || !sessions) throw Error('Tasks unavailable')

  const now = Date.now()
  const taskIds = sessions.flatMap(({ tasks }: { tasks: {
    id: string; deadline: string | null; is_final_project: boolean | null; is_bnsp: boolean | null
  }[] | null }) => (tasks || [])
    .filter(task => (final ? task.is_final_project : !task.is_final_project && !task.is_bnsp)
      && task.deadline !== null && Date.parse(task.deadline) >= now)
    .map(task => task.id))
  if (!taskIds.length) return 0

  const { data: submissions, error: submissionError } = await supabase.from('task_submissions')
    .select('task_id').eq('user_id', userId).in('task_id', taskIds)
  if (submissionError || !submissions) throw Error('Submissions unavailable')

  const submitted = new Set(submissions.map(({ task_id }) => task_id))
  return taskIds.filter(id => !submitted.has(id)).length
}

async function countPendingOrders(supabase: SessionClient) {
  const { data: orders, error } = await supabase.from('checkout_orders').select('id')
    .eq('status', 'paid').eq('order_kind', 'bundle').eq('payment_method', 'midtrans')
  if (error || !orders) throw Error('Orders unavailable')

  // Same verified read and condition as MidtransAdminPanel. The list status alone cannot prove placement.
  // shortcut: one verified read per paid order every 30 s (6 orders today); add a dedicated count RPC if paid orders reach the hundreds.
  const pending = await Promise.all(orders.map(async ({ id }) => {
    const result = await getAdminMidtransPayment(id)
    if (!result.success || result.payment.orderId !== id) throw Error('Placement unavailable')
    const { paymentState, materialState, placementState } = result.payment
    return paymentState === 'received' && materialState === 'available' && placementState === 'pending'
  }))
  return pending.filter(Boolean).length
}

async function countOpenTickets(supabase: SessionClient) {
  const { count, error } = await supabase.from('helpdesk_tickets')
    .select('id', { count: 'exact', head: true }).in('status', ['Open', 'In Progress'])
  if (error || count === null) throw Error('Tickets unavailable')
  return count
}

export async function getSidebarCounts(): Promise<Record<string, number>> {
  try {
    const supabase = await createClient()
    const { data: auth, error: authError } = await supabase.auth.getUser()
    const userId = auth?.user?.id
    if (authError || !isStrictUuid(userId)) return {}

    const { data: profile, error } = await supabase.from('users')
      .select('id, role').eq('id', userId).maybeSingle()
    if (error || profile?.id !== userId) return {}

    const counts: Record<string, number> = {}
    async function collect(href: string, read: () => Promise<number>) {
      try {
        const count = await read()
        // Some page readers return [] when unavailable; zero and failure both leave no badge.
        if (Number.isSafeInteger(count) && count > 0) counts[href] = count
      } catch {
        // A failed source must not hide counts from unrelated menus.
      }
    }

    switch (profile.role) {
      case 'siswa': {
        const enrollments = getOwnedClassEnrollments()
        const studentTasks = async (final: boolean) => {
          const { data, error } = await enrollments
          if (error) throw error
          const batches = data.filter(e => e.user_id === userId &&
            (final ? canSubmitFinalProject(e.tier) : e.tier && hasCapability(e.tier, 'class_assignments')))
          return countStudentTasks(supabase, userId, [...new Set(batches.map(e => e.batch_id))], final)
        }
        await Promise.all([
          collect('/siswa/messages', () => countUnread(supabase, userId)),
          collect('/siswa/assignments', () => studentTasks(false)),
          collect('/siswa/projects', () => studentTasks(true)),
        ])
        break
      }
      case 'mentor':
        // shortcut: reuse page readers every 30 seconds; switch to dedicated counts if polling load grows.
        await Promise.all([
          collect('/mentor/messages', () => countUnread(supabase, userId)),
          collect('/mentor/assignments', async () => (await getAssignments()).filter(s => s.status === 'pending').length),
          collect('/mentor/projects', async () => (await getProjects()).filter(s => s.status === 'pending').length),
          collect('/mentor/portfolio-review', async () => (await getPendingPortfolios()).length),
        ])
        break
      case 'admin':
        await Promise.all([
          collect('/admin/marketing/orders', () => countPendingOrders(supabase)),
          collect('/admin/helpdesk', () => countOpenTickets(supabase)),
        ])
        break
    }
    return counts
  } catch {
    return {}
  }
}
