import 'server-only'

import { createClient } from '@/utils/supabase/server'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function createDirectChatRoomForSessionUser(
  counterpartId: unknown
): Promise<{ roomId?: string; error?: string }> {
  try {
    if (typeof counterpartId !== 'string' || !UUID_REGEX.test(counterpartId.trim())) {
      return { error: 'Target pengguna tidak valid' }
    }

    const targetUserId = counterpartId.trim().toLowerCase()

    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    // Fail closed on auth error or missing user object
    if (authError || !authData?.user) {
      return { error: 'Unauthorized' }
    }

    // Validate and normalize caller ID
    if (typeof authData.user.id !== 'string' || !UUID_REGEX.test(authData.user.id.trim())) {
      return { error: 'Unauthorized' }
    }
    const callerId = authData.user.id.trim().toLowerCase()

    if (callerId === targetUserId) {
      return { error: 'Tidak dapat membuat percakapan dengan diri sendiri' }
    }

    const { data, error } = await supabase.rpc('get_or_create_direct_chat_room', {
      p_counterpart_id: targetUserId,
    })

    // Reject error, error+data, missing data, non-string data, or malformed result UUID
    if (error || !data || typeof data !== 'string' || !UUID_REGEX.test(data.trim())) {
      return { error: 'Gagal membuat ruang pesan' }
    }

    return { roomId: data.trim().toLowerCase() }
  } catch {
    // Wrap any thrown exception into a safe error DTO without leaking messages
    return { error: 'Gagal membuat ruang pesan' }
  }
}
