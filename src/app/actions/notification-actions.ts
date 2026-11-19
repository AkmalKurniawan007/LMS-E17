'use server'

import { createClient } from '@/utils/supabase/server'

export interface InAppNotification {
  id: string
  user_id: string
  title: string
  message: string
  action_url: string | null
  is_read: boolean
  created_at: string
}

export async function getMyNotifications(limit = 15): Promise<InAppNotification[]> {
  try {
    const client = await createClient()
    const { data: { user }, error: authError } = await client.auth.getUser()
    if (authError || !user) return []
    const { data, error } = await client.from('in_app_notifications').select('*')
      .eq('user_id', user.id).order('created_at', { ascending: false })
      .limit(Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 15)
    return error ? [] : (data || []) as InAppNotification[]
  } catch { return [] }
}

export async function markNotificationAsRead(notificationId: string) {
  try {
    const client = await createClient()
    const { data: { user }, error: authError } = await client.auth.getUser()
    if (authError || !user) return { success: false, error: 'Unauthorized' }
    const { error } = await client.from('in_app_notifications').update({ is_read: true })
      .eq('id', notificationId).eq('user_id', user.id)
    return error ? { success: false, error: error.message } : { success: true }
  } catch { return { success: false, error: 'Gagal memperbarui notifikasi.' } }
}

export async function markAllNotificationsAsRead() {
  try {
    const client = await createClient()
    const { data: { user }, error: authError } = await client.auth.getUser()
    if (authError || !user) return { success: false, error: 'Unauthorized' }
    const { error } = await client.from('in_app_notifications').update({ is_read: true })
      .eq('user_id', user.id).eq('is_read', false)
    return error ? { success: false, error: error.message } : { success: true }
  } catch { return { success: false, error: 'Gagal memperbarui notifikasi.' } }
}
