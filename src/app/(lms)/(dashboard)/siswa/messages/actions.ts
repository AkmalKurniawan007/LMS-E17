'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'
import { createAdminClient as createTrustedAdminClient } from '@/utils/supabase/admin'
import { isEnrollmentTier } from '@/lib/access-tier'
import { getOwnedClassEnrollments } from '@/lib/enrollment-authority-actions'
import { serviceEffectiveEnrollmentTier } from '@/lib/enrollment-authority.server'

export type ChatRoom = {
  id: string
  type: 'direct' | 'group'
  name: string | null
  batch_id: string | null
  lastMessage: string | null
  lastMessageTime: string | null
  unreadCount: number
  otherUser?: {
    id: string
    name: string
    avatar: string | null
    online: boolean
  }
}

export type ChatMessage = {
  id: string
  room_id: string
  sender_id: string
  sender_name: string
  content: string
  created_at: string
  isMe: boolean
}

export async function getChatRooms(): Promise<ChatRoom[]> {
  const { getChatRoomsForSessionUser } = await import('@/lib/chat-access.server')
  return getChatRoomsForSessionUser()
}

export async function getRoomMessages(roomId: string): Promise<ChatMessage[]> {
  const { getRoomMessagesForSessionUser } = await import('@/lib/chat-access.server')
  return getRoomMessagesForSessionUser(roomId)
}

export async function sendMessage(roomId: string, content: string): Promise<{success: boolean, error?: string}> {
  const { sendMessageForSessionUser } = await import('@/lib/chat-access.server')
  return sendMessageForSessionUser(roomId, content)
}

export async function getAvailableUsersForStudent() {
  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (authError || !authData?.user) return []
    const userId = authData.user.id

    // Verify caller's own class authority through the SESSION client before elevation.
    const { data: enrollments, error: enrollmentError } = await getOwnedClassEnrollments()
    if (enrollmentError) return []
    const batchIds = [...new Set((enrollments || [])
      .filter(e => e.user_id === userId && e.status === 'aktif' && isEnrollmentTier(e.tier) && e.batch_id)
      .map(e => e.batch_id))]
    if (batchIds.length === 0) return []

    // Preserve the existing class-contact directory as a bounded DTO, not raw enrollment access.
    const admin = createTrustedAdminClient()
    const { data: mentors, error: mentorError } = await admin.from('batch_mentors')
      .select('batch_id, mentor_id, users:mentor_id(id, full_name, email, avatar_url, role)')
      .in('batch_id', batchIds)
    const { data: peers, error: peerError } = await admin.from('enrollments')
      .select('id, user_id, batch_id, tier, status, checkout_order_id, batches(program_id), users:user_id(id, full_name, email, avatar_url, role)')
      .in('batch_id', batchIds).eq('status', 'aktif')

    const contacts = new Map<string, { id: string; name: string; email: string; avatar: string | null; role: string | null }>()
    const add = (user: any, expectedId: string) => {
      if (!user || user.id !== expectedId || user.id === userId || contacts.has(user.id)) return
      contacts.set(user.id, { id: user.id, name: user.full_name, email: user.email,
        avatar: user.avatar_url, role: user.role })
    }
    if (!mentorError) for (const row of mentors || []) {
      const user = Array.isArray(row.users) ? row.users[0] : row.users
      if (batchIds.includes(row.batch_id) && user?.role === 'mentor') add(user, row.mentor_id)
    }
    if (!peerError) for (const row of peers || []) {
      const batch = Array.isArray(row.batches) ? row.batches[0] : row.batches
      if (batchIds.includes(row.batch_id) && row.status === 'aktif' && await serviceEffectiveEnrollmentTier(admin,row,batch?.program_id)) {
        add(Array.isArray(row.users) ? row.users[0] : row.users, row.user_id)
      }
    }
    return [...contacts.values()]
  } catch (error) {
    console.error('Gagal memverifikasi direktori kontak kelas:', error)
    return []
  }
}

export async function createDirectMessageRoom(otherUserId: string): Promise<{roomId?: string, error?: string}> {
  const { createDirectChatRoomForSessionUser } = await import('@/lib/chat-membership.server')
  return createDirectChatRoomForSessionUser(otherUserId)
}
