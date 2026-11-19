'use server'

import type { ChatRoom, ChatMessage } from '@/lib/chat-access.server'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type { ChatRoom, ChatMessage }

/**
 * Read-only Server Action delegate for listing eligible chat rooms for the session user.
 * Delegates strictly to getChatRoomsForSessionUser() in src/lib/chat-access.server.ts.
 * Enforces:
 * - Session authentication (auth.getUser())
 * - Candidate participation membership (chat_participants)
 * - Strict session RPC (app_can_access_chat_room(cleanRoomId, false))
 * - Fail closed on error+data and per-room isolation
 * - Returns minimal ChatRoom DTOs only
 */
export async function getChatRooms(): Promise<ChatRoom[]> {
  const { getChatRoomsForSessionUser } = await import('@/lib/chat-access.server')
  return getChatRoomsForSessionUser()
}

/**
 * Read-only Server Action delegate for fetching messages of an authorized room.
 * Delegates strictly to getRoomMessagesForSessionUser(roomId) in src/lib/chat-access.server.ts.
 * Enforces:
 * - Room ID UUID validation
 * - Session authentication (auth.getUser())
 * - Strict session RPC (app_can_access_chat_room(cleanRoomId, false))
 * - Fail closed on error+data
 * - Returns minimal ChatMessage DTOs only
 */
export async function getRoomMessages(roomId: unknown): Promise<ChatMessage[]> {
  if (typeof roomId !== 'string' || !UUID_REGEX.test(roomId.trim())) {
    return []
  }
  const cleanRoomId = roomId.trim().toLowerCase()
  const { getRoomMessagesForSessionUser } = await import('@/lib/chat-access.server')
  return getRoomMessagesForSessionUser(cleanRoomId)
}
