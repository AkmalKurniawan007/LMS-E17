import 'server-only'

import { createClient } from '@/utils/supabase/server'
import { isEnrollmentTier } from '@/lib/access-tier'
import { createAdminClient } from '@/utils/supabase/admin'
import { serviceEffectiveEnrollmentTier } from '@/lib/enrollment-authority.server'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

export type StudentContact = {
  id: string
  name: string
  email: string
  avatar: string | null
}

export async function verifyChatRoomAccessForSessionUser(
  roomId: unknown,
  forWrite: unknown
): Promise<boolean> {
  try {
    if (typeof forWrite !== 'boolean') {
      return false
    }

    if (typeof roomId !== 'string' || !UUID_REGEX.test(roomId.trim())) {
      return false
    }
    const cleanRoomId = roomId.trim().toLowerCase()

    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()
    if (authError || !authData?.user) {
      return false
    }

    if (typeof authData.user.id !== 'string' || !UUID_REGEX.test(authData.user.id.trim())) {
      return false
    }

    const { data: canAccess, error: rpcError } = await supabase.rpc('app_can_access_chat_room', {
      p_room_id: cleanRoomId,
      p_for_write: forWrite,
    })

    if (rpcError || canAccess !== true) {
      return false
    }

    return true
  } catch {
    return false
  }
}

// Call only after room access is granted, with IDs returned by that room's session queries.
async function getChatDisplayNames(userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map()

  try {
    const { data, error } = await createAdminClient()
      .from('users')
      .select('id, full_name, username')
      .in('id', [...new Set(userIds)])

    if (!error && data) {
      return new Map(data.map(user => [user.id, user.full_name || user.username || 'Pengguna']))
    }
  } catch {
    // A profile lookup failure must not hide otherwise readable rooms or messages.
  }
  return new Map()
}

export async function getChatRoomsForSessionUser(): Promise<ChatRoom[]> {
  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    if (authError || !authData?.user) {
      return []
    }

    if (typeof authData.user.id !== 'string' || !UUID_REGEX.test(authData.user.id.trim())) {
      return []
    }
    const userId = authData.user.id.trim().toLowerCase()

    // Provision missing group memberships for this session. Existing rooms remain listable on failure.
    try {
      await supabase.rpc('chat_ensure_my_rooms_v1')
    } catch {
      // The access RPC below remains authoritative; do not log provisioning errors.
    }

    // Fetch candidate rooms where this user has a membership using the session client
    const { data: participations, error: pError } = await supabase
      .from('chat_participants')
      .select(`
        room_id,
        last_read_at,
        chat_rooms!inner (
          id,
          type,
          name,
          batch_id
        )
      `)
      .eq('user_id', userId)

    if (pError || !participations) {
      return []
    }

    const rooms: ChatRoom[] = []

    for (const p of participations) {
      try {
        const roomInfo = Array.isArray(p.chat_rooms) ? p.chat_rooms[0] : p.chat_rooms
        if (!roomInfo || !roomInfo.id || typeof roomInfo.id !== 'string' || !UUID_REGEX.test(roomInfo.id.trim())) continue

        const cleanRoomId = roomInfo.id.trim().toLowerCase()

        // Authoritative read access gate via session RPC before fetching any room preview/unread/metadata
        const { data: canRead, error: rpcError } = await supabase.rpc('app_can_access_chat_room', {
          p_room_id: cleanRoomId,
          p_for_write: false,
        })

        if (rpcError || canRead !== true) {
          // Skip denied room entirely: no preview, no unread count, no participant query
          continue
        }

        // Fetch last message for authorized room using session client
        // Fail-closed on error+data: if lastMsgError occurs, discard failed-source data
        const { data: lastMsg, error: lastMsgError } = await supabase
          .from('messages')
          .select('content, created_at')
          .eq('room_id', cleanRoomId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        const safeLastMsg = (!lastMsgError && lastMsg) ? lastMsg : null

        // Fetch unread count using session client; discard failed count on error
        const { count: unreadCount, error: countError } = await supabase
          .from('messages')
          .select('*', { count: 'exact', head: true })
          .eq('room_id', cleanRoomId)
          .gt('created_at', p.last_read_at || '1970-01-01T00:00:00Z')

        const safeUnreadCount = (!countError && typeof unreadCount === 'number') ? unreadCount : 0

        let otherUser: ChatRoom['otherUser'] = undefined

        if (roomInfo.type === 'direct') {
          const { data: otherParticipant, error: otherError } = await supabase
            .from('chat_participants')
            .select('user_id, users (avatar_url)')
            .eq('room_id', cleanRoomId)
            .neq('user_id', userId)
            .maybeSingle()

          if (!otherError && otherParticipant) {
            const id = otherParticipant.user_id
            const names = await getChatDisplayNames([id])
            const u = Array.isArray(otherParticipant.users) ? otherParticipant.users[0] : otherParticipant.users
            otherUser = {
              id,
              name: names.get(id) || 'Pengguna',
              avatar: u?.avatar_url || null,
              online: false,
            }
          }
        }

        rooms.push({
          id: cleanRoomId,
          type: roomInfo.type,
          name: roomInfo.type === 'direct' && otherUser ? otherUser.name : (roomInfo.name || 'Grup'),
          batch_id: roomInfo.batch_id || null,
          lastMessage: safeLastMsg?.content || null,
          lastMessageTime: safeLastMsg?.created_at || null,
          unreadCount: safeUnreadCount,
          otherUser,
        })
      } catch {
        // Isolate per-room failure so one failed candidate doesn't erase already authorized independent rooms
        continue
      }
    }

    // Sort rooms by last message time (descending)
    rooms.sort((a, b) => {
      if (!a.lastMessageTime) return 1
      if (!b.lastMessageTime) return -1
      return new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime()
    })

    return rooms
  } catch {
    return []
  }
}

export async function getRoomMessagesForSessionUser(roomId: unknown): Promise<ChatMessage[]> {
  try {
    if (typeof roomId !== 'string' || !UUID_REGEX.test(roomId.trim())) {
      return []
    }
    const cleanRoomId = roomId.trim().toLowerCase()

    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    if (authError || !authData?.user) {
      return []
    }

    if (typeof authData.user.id !== 'string' || !UUID_REGEX.test(authData.user.id.trim())) {
      return []
    }
    const userId = authData.user.id.trim().toLowerCase()

    // Authoritative read access gate via session RPC before fetching messages or updating last_read_at
    const { data: canRead, error: rpcError } = await supabase.rpc('app_can_access_chat_room', {
      p_room_id: cleanRoomId,
      p_for_write: false,
    })

    if (rpcError || canRead !== true) {
      return []
    }

    const { data: messages, error } = await supabase
      .from('messages')
      .select(`
        id,
        room_id,
        sender_id,
        content,
        created_at
      `)
      .eq('room_id', cleanRoomId)
      .order('created_at', { ascending: true })

    // Fail closed on error+data: if error exists, do not leak partial/failed messages
    if (error || !messages) {
      return []
    }

    // Attempt to mark as read using session client.
    // Semantics: Optional mark-read failure does not discard authorized readable history.
    try {
      await supabase
        .from('chat_participants')
        .update({ last_read_at: new Date().toISOString() })
        .eq('room_id', cleanRoomId)
        .eq('user_id', userId)
    } catch {
      // Ignored: failure in updating last_read_at must not prevent reading messages
    }

    const names = await getChatDisplayNames(messages.map(m => m.sender_id))
    return messages.map(m => ({
      id: m.id,
      room_id: m.room_id,
      sender_id: m.sender_id,
      sender_name: names.get(m.sender_id) || 'Pengguna',
      content: m.content,
      created_at: m.created_at,
      isMe: m.sender_id === userId,
    }))
  } catch {
    return []
  }
}

export async function sendMessageForSessionUser(
  roomId: unknown,
  content: unknown,
  onAuditLog?: (userId: string, roomId: string) => Promise<void>
): Promise<{ success: boolean; error?: string }> {
  try {
    if (typeof roomId !== 'string' || !UUID_REGEX.test(roomId.trim())) {
      return { success: false, error: 'Ruang pesan tidak valid' }
    }
    const cleanRoomId = roomId.trim().toLowerCase()

    if (typeof content !== 'string') {
      return { success: false, error: 'Konten pesan tidak valid' }
    }
    const trimmedContent = content.trim()
    if (trimmedContent.length === 0 || trimmedContent.length > 10000) {
      return { success: false, error: 'Konten pesan tidak boleh kosong dan maksimal 10000 karakter' }
    }

    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    if (authError || !authData?.user) {
      return { success: false, error: 'Unauthorized' }
    }

    if (typeof authData.user.id !== 'string' || !UUID_REGEX.test(authData.user.id.trim())) {
      return { success: false, error: 'Unauthorized' }
    }
    const userId = authData.user.id.trim().toLowerCase()

    // Authoritative write access gate via session RPC before attempting insertion
    const { data: canWrite, error: rpcError } = await supabase.rpc('app_can_access_chat_room', {
      p_room_id: cleanRoomId,
      p_for_write: true,
    })

    if (rpcError || canWrite !== true) {
      return { success: false, error: 'Akses ditolak: tidak memiliki izin mengirim pesan di ruang ini' }
    }

    // Session INSERT with whitelisted columns: room_id, sender_id, content
    const { data: receipt, error: insertError } = await supabase
      .from('messages')
      .insert({
        room_id: cleanRoomId,
        sender_id: userId,
        content: trimmedContent,
      })
      .select('id, room_id, sender_id')
      .single()

    // Fail closed on error+data or missing receipt: no retry, no false success
    if (insertError || !receipt) {
      return { success: false, error: 'Gagal mengirim pesan' }
    }

    // Validate receipt integrity: verify identity, room, and UUID shape
    if (
      !receipt.id ||
      typeof receipt.id !== 'string' ||
      !UUID_REGEX.test(receipt.id) ||
      receipt.room_id !== cleanRoomId ||
      receipt.sender_id !== userId
    ) {
      return { success: false, error: 'Gagal mengirim pesan' }
    }

    // Update last_read_at for sender AFTER successful insert
    // Semantics: Optional mark-read failure must not report committed message as failed (avoids duplicate retries)
    try {
      await supabase
        .from('chat_participants')
        .update({ last_read_at: new Date().toISOString() })
        .eq('room_id', cleanRoomId)
        .eq('user_id', userId)
    } catch {
      // Ignored: mark-read update failure after confirmed insert
    }

    // Optional audit log for actions requiring audit (e.g. mentor send message)
    if (onAuditLog) {
      try {
        await onAuditLog(userId, cleanRoomId)
      } catch {
        // Ignored: audit logging failure after confirmed insert does not un-send message
      }
    }

    return { success: true }
  } catch {
    return { success: false, error: 'Gagal mengirim pesan' }
  }
}

export async function getAvailableStudentsForMentorSession(): Promise<StudentContact[]> {
  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    if (authError || !authData?.user) {
      return []
    }

    if (typeof authData.user.id !== 'string' || !UUID_REGEX.test(authData.user.id.trim())) {
      return []
    }
    const userId = authData.user.id.trim().toLowerCase()

    // 1. Verify caller has current role = 'mentor' in public.users AND userProfile.id matches verified caller
    const { data: userProfile, error: profileError } = await supabase
      .from('users')
      .select('id, role')
      .eq('id', userId)
      .maybeSingle()

    if (profileError || !userProfile || userProfile.id !== userId || userProfile.role !== 'mentor') {
      return []
    }

    // 2. Get all batches mentor is assigned to using session client
    const { data: mentorBatches, error: bmError } = await supabase
      .from('batch_mentors')
      .select('batch_id, mentor_id')
      .eq('mentor_id', userId)

    if (bmError || !mentorBatches || mentorBatches.length === 0) {
      return []
    }

    const assignedBatchIds = [
      ...new Set(
        mentorBatches
          .filter(b => b && b.mentor_id === userId && b.batch_id && typeof b.batch_id === 'string' && UUID_REGEX.test(b.batch_id.trim()))
          .map(b => b.batch_id.trim().toLowerCase())
      ),
    ]

    if (assignedBatchIds.length === 0) {
      return []
    }

    // 3. Read active and graduated enrollments for assigned batches via the session client.
    const { data: enrollments, error: enrollError } = await supabase
      .from('enrollments')
      .select(`
        id,
        user_id,
        batch_id,
        status,
        tier,
        checkout_order_id,
        batches(program_id),
        users:user_id (
          id,
          full_name,
          email,
          avatar_url,
          role
        )
      `)
      .in('batch_id', assignedBatchIds)
      .in('status', ['aktif', 'lulus'])

    if (enrollError || !enrollments) {
      return []
    }

    const contacts = new Map<string, StudentContact>()
    // Distinct service-only current authority, after existing mentor assignment gates.
    const authorityClient = createAdminClient()

    for (const e of enrollments) {
      if (!e || typeof e !== 'object') continue

      // Validate batch_id: must be string and valid UUID format
      if (typeof e.batch_id !== 'string' || !UUID_REGEX.test(e.batch_id.trim())) continue
      const cleanBatchId = e.batch_id.trim().toLowerCase()
      if (!assignedBatchIds.includes(cleanBatchId)) continue

      // Validate user_id: must be string and valid UUID format
      if (typeof e.user_id !== 'string' || !UUID_REGEX.test(e.user_id.trim())) continue
      const cleanEnrollUserId = e.user_id.trim().toLowerCase()

      if (e.status !== 'aktif' && e.status !== 'lulus') continue

      const u = Array.isArray(e.users) ? e.users[0] : e.users
      if (!u || u.role !== 'siswa') continue
      if (typeof u.id !== 'string' || !UUID_REGEX.test(u.id.trim())) continue
      const studentId = u.id.trim().toLowerCase()

      // Validate join identity: user profile ID must match enrollment user_id
      if (studentId !== cleanEnrollUserId) continue
      if (studentId === userId) continue // Self exclusion
      if (contacts.has(studentId)) continue // Deduplicate

      // Keep current enrollment-tier authority for active students; the chat RPC admits alumni by status.
      if (e.status === 'aktif') {
        if (!isEnrollmentTier(e.tier)) continue
        const batch = Array.isArray(e.batches) ? e.batches[0] : e.batches
        if (!await serviceEffectiveEnrollmentTier(authorityClient, e, batch?.program_id)) continue
      }

      // Minimal DTO only: id, name, email, avatar
      contacts.set(studentId, {
        id: studentId,
        name: typeof u.full_name === 'string' ? u.full_name : 'User',
        email: typeof u.email === 'string' ? u.email : '',
        avatar: typeof u.avatar_url === 'string' ? u.avatar_url : null,
      })
    }

    return [...contacts.values()]
  } catch {
    return []
  }
}
