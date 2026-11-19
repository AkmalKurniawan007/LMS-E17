'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'
import { logAction } from '@/utils/logger-actions'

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
  return sendMessageForSessionUser(roomId, content, async (userId, cleanRoomId) => {
    await logAction('mentor', 'Kirim Pesan', `Mengirim pesan ke ruang ID: ${cleanRoomId}`, { user_id: userId, target_id: cleanRoomId })
  })
}

export async function getAvailableStudentsForMentor() {
  const { getAvailableStudentsForMentorSession } = await import('@/lib/chat-access.server')
  return getAvailableStudentsForMentorSession()
}

export async function createDirectMessageRoom(studentId: string): Promise<{roomId?: string, error?: string}> {
  const { createDirectChatRoomForSessionUser } = await import('@/lib/chat-membership.server')
  return createDirectChatRoomForSessionUser(studentId)
}
