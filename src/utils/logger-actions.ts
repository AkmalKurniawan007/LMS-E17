'use server'

import { createAdminClient } from '@/utils/supabase/admin'
import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { AuditLog, LogRole } from './logger'

// Log aktivitas disimpan di tabel public.audit_logs (bukan file JSON lagi).
// Kolom tabel: action_type, entity_type, entity_id, old_values, new_values.
// Baris aktivitas memakai entity_type = 'activity_log'; detail disimpan di new_values.
const ACTIVITY_ENTITY = 'activity_log'
const MAX_ACTION_LENGTH = 120
const MAX_DETAILS_LENGTH = 2000
const MAX_LOG_ROWS = 1000
const LOG_ROLES: ReadonlySet<string> = new Set(['admin', 'mentor', 'siswa', 'system'])

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/**
 * Catat aktivitas pengguna yang sedang login.
 *
 * Fungsi ini juga dipanggil dari komponen klien, jadi semua yang menentukan identitas
 * diambil di server: user_id dan email dari sesi, peran dari public.users.
 * Parameter role/user_id/user_email dari pemanggil diabaikan (tetap ada demi kompatibilitas).
 * Tanpa sesi, tidak ada yang ditulis. Penulisan memakai service role karena
 * browser tidak punya izin INSERT ke audit_logs.
 */
export async function logAction(
  _role: LogRole,
  action: string,
  details: string,
  options?: { user_id?: string; user_email?: string; target_id?: string }
) {
  try {
    const cleanAction = clip(action, MAX_ACTION_LENGTH)
    if (!cleanAction) return { success: false }

    const { createClient } = await import('@/utils/supabase/server')
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()
    const user = authData?.user
    if (authError || !user || !isStrictUuid(user.id)) {
      return { success: false }
    }

    const admin = createAdminClient()
    const { data: profile } = await admin.from('users').select('role').eq('id', user.id).maybeSingle()
    const role = typeof profile?.role === 'string' ? profile.role : null

    const targetId = clip(options?.target_id, 200) || null

    const { error } = await admin.from('audit_logs').insert({
      user_id: user.id,
      action_type: cleanAction,
      entity_type: ACTIVITY_ENTITY,
      entity_id: targetId && isStrictUuid(targetId) ? targetId : null,
      new_values: {
        role,
        details: clip(details, MAX_DETAILS_LENGTH),
        user_email: user.email ?? null,
        target_id: targetId,
      },
    })

    if (error) {
      console.error('Failed to log action:', error.message)
      return { success: false }
    }
    return { success: true }
  } catch (error) {
    console.error('Failed to log action:', error)
    return { success: false }
  }
}

type AuditRow = {
  id: string
  user_id: string | null
  action_type: string
  entity_type: string
  entity_id: string | null
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  created_at: string
}

function describeRow(row: AuditRow): string {
  const next = row.new_values || {}
  if (typeof next.details === 'string') return next.details
  if (row.action_type === 'tier_change') {
    const oldTier = (row.old_values || {}).tier ?? '-'
    return `Tier enrollment ${row.entity_id ?? ''} diubah dari ${String(oldTier)} ke ${String(next.tier ?? '-')}`.trim()
  }
  return `${row.entity_type}${row.entity_id ? ` ${row.entity_id}` : ''}`
}

/** Hanya admin. Mengembalikan 1000 log terbaru dalam bentuk AuditLog yang dipakai halaman audit. */
export async function getAuditLogs(): Promise<AuditLog[]> {
  try {
    const authResult = await verifyAdminSensitiveRead()
    if (!authResult.ok) {
      return []
    }

    const admin = createAdminClient()
    const { data, error } = await admin
      .from('audit_logs')
      .select('id, user_id, action_type, entity_type, entity_id, old_values, new_values, created_at')
      .order('created_at', { ascending: false })
      .limit(MAX_LOG_ROWS)

    if (error || !Array.isArray(data)) {
      return []
    }
    const rows = data as AuditRow[]

    // Email pelaku untuk baris yang tidak menyimpannya (misalnya dari fungsi SQL).
    const missingEmailIds = [...new Set(
      rows.filter(r => r.user_id && typeof r.new_values?.user_email !== 'string').map(r => r.user_id as string)
    )]
    const emailById = new Map<string, string>()
    if (missingEmailIds.length > 0) {
      const { data: users } = await admin.from('users').select('id, email').in('id', missingEmailIds)
      for (const u of users || []) {
        if (u?.id && u?.email) emailById.set(u.id, u.email)
      }
    }

    return rows.map(row => {
      const next = row.new_values || {}
      const rawRole = typeof next.role === 'string' ? next.role : null
      // Baris aktivitas selalu menyimpan peran dari DB; baris dari fungsi SQL (mis. tier_change) dipicu admin.
      const fallbackRole = row.entity_type === ACTIVITY_ENTITY ? 'siswa' : row.user_id ? 'admin' : 'system'
      const role = (rawRole && LOG_ROLES.has(rawRole) ? rawRole : fallbackRole) as LogRole
      const email = typeof next.user_email === 'string' ? next.user_email : row.user_id ? emailById.get(row.user_id) : undefined
      const targetId = typeof next.target_id === 'string' ? next.target_id : row.entity_id ?? undefined
      return {
        id: row.id,
        user_id: row.user_id ?? undefined,
        user_email: email ?? undefined,
        role,
        action: row.action_type,
        target_id: targetId,
        details: describeRow(row),
        created_at: row.created_at,
      }
    })
  } catch (error) {
    console.error('Failed to get logs:', error)
    return []
  }
}
