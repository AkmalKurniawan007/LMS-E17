import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { revalidatePath } from 'next/cache'

// Internal dispatch only. Callers must derive recipients from authorized transactions.
export async function sendInAppNotification({ userId, title, message, actionUrl }: {
  userId: string; title: string; message: string; actionUrl?: string | null
}) {
  try {
    if (!userId || !title || !message) return { success: false, error: 'userId, title, dan message wajib diisi.' }
    const { data, error } = await createAdminClient().from('in_app_notifications').insert({
      user_id: userId, title, message, action_url: actionUrl || null, is_read: false,
    }).select().single()
    if (error) return { success: false, error: error.message }
    revalidatePath('/')
    revalidatePath('/siswa')
    revalidatePath('/pembeli/kelas-saya')
    return { success: true, notification: data }
  } catch (err: any) { return { success: false, error: err?.message || 'Gagal mengirim notifikasi.' } }
}

export async function notifyAdmins({ title, message, actionUrl }: {
  title: string; message: string; actionUrl?: string | null
}) {
  try {
    const client = createAdminClient()
    const { data: admins, error } = await client.from('users').select('id').eq('role', 'admin')
    if (error || !admins?.length) return { success: false, error: 'Tidak ditemukan akun admin.' }
    const { error: insertError } = await client.from('in_app_notifications').insert(admins.map(a => ({
      user_id: a.id, title, message, action_url: actionUrl || null, is_read: false,
    })))
    if (insertError) return { success: false, error: insertError.message }
    revalidatePath('/admin')
    revalidatePath('/admin/marketing/orders')
    return { success: true, count: admins.length }
  } catch (err: any) { return { success: false, error: err?.message || 'Gagal mengirim notifikasi admin.' } }
}
