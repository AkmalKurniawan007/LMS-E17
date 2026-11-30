import type { SupabaseClient } from '@supabase/supabase-js'

// Pure helpers + one server-side loader for admin-configured video access duration.
// Expiry rows are written at grant creation by the database (supabase/drafts/video-access-duration).
// No row = no limit (grants created before the feature); NULL expires_at = forever.

export interface GrantExpiryRow {
  grant_kind: 'module' | 'bundle'
  grant_id: string
  order_id: string
  user_id: string
  program_id: string
  module_id: string | null
  expires_at: string | null
}

const EPOCH = '1970-01-01T00:00:00.000Z'

export function formatAccessDate(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '-'
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(d)
}

export function videoAccessExpiredMessage(expiredAt: string): string {
  return `Masa akses video Anda telah berakhir pada ${formatAccessDate(expiredAt)}.`
}

/** Fail closed: an unparsable non-null value is treated as already expired. */
export function isExpired(expiresAt: string | null | undefined, now: Date): boolean {
  if (expiresAt === null || expiresAt === undefined) return false
  const t = new Date(expiresAt).getTime()
  return isNaN(t) || t <= now.getTime()
}

/** Earliest non-null limit wins; null means no limit. */
export function earliestLimit(...values: Array<string | null | undefined>): string | null {
  let best: string | null = null
  for (const v of values) {
    if (v === null || v === undefined) continue
    const t = new Date(v).getTime()
    const norm = isNaN(t) ? EPOCH : new Date(t).toISOString()
    if (best === null || norm < best) best = norm
  }
  return best
}

/** Of several alternative rights, the one that lasts longest wins; null (forever) beats any date. */
export function latestLimit(values: Array<string | null>): string | null {
  if (values.length === 0) return null
  let best: string | null = values[0]
  for (const v of values) {
    if (v === null || best === null) { best = null; continue }
    if (new Date(v).getTime() > new Date(best).getTime()) best = v
  }
  return best
}

export async function loadGrantExpiries(
  client: SupabaseClient,
  userId: string,
  programId: string,
): Promise<{ ok: true; rows: GrantExpiryRow[] } | { ok: false }> {
  try {
    const res: any = await client
      .from('video_access_grant_expiry')
      .select('grant_kind, grant_id, order_id, user_id, program_id, module_id, expires_at')
      .eq('user_id', userId)
      .eq('program_id', programId)
    if (!res || typeof res !== 'object' || !('error' in res) || res.error !== null || !Array.isArray(res.data)) return { ok: false }
    const rows: GrantExpiryRow[] = res.data
      .filter((r: any) => r && r.user_id === userId && r.program_id === programId && (r.grant_kind === 'module' || r.grant_kind === 'bundle'))
      .map((r: any) => ({
        grant_kind: r.grant_kind, grant_id: String(r.grant_id), order_id: String(r.order_id), user_id: r.user_id, program_id: r.program_id,
        module_id: typeof r.module_id === 'string' ? r.module_id.toLowerCase() : null,
        expires_at: r.expires_at === null || r.expires_at === undefined ? null : String(r.expires_at),
      }))
    return { ok: true, rows }
  } catch {
    return { ok: false }
  }
}
