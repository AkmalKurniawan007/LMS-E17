// Pure helpers for the admin "Akses Pembeli" tab (per-buyer video access override).
// No server-only imports: shared by the server actions, the client panel and the offline tests.
// The database (admin_set_video_access_expiry_v1 / admin_list_video_access_buyers_v1) is the authority; this only validates early and maps rows.

export type OverrideMode = 'months_from_paid' | 'months_from_now' | 'forever'
export type GrantKind = 'module' | 'bundle'

export const OVERRIDE_MODES: readonly OverrideMode[] = ['months_from_paid', 'months_from_now', 'forever']
export const GRANT_KINDS: readonly GrantKind[] = ['module', 'bundle']
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type OverrideInput = {
  programId: string
  grantKind: GrantKind
  grantId: string
  mode: OverrideMode
  /** Whole months 1-120 for month modes; must be null for 'forever'. */
  months: number | null
}

export function validateOverrideInput(input: unknown): { ok: true; value: OverrideInput } | { ok: false; error: string } {
  const d = input as Partial<OverrideInput> | null | undefined
  if (!d || typeof d !== 'object') return { ok: false, error: 'Data tidak valid.' }
  if (typeof d.programId !== 'string' || !UUID_RE.test(d.programId)) return { ok: false, error: 'Program tidak valid.' }
  if (typeof d.grantId !== 'string' || !UUID_RE.test(d.grantId)) return { ok: false, error: 'Akses pembeli tidak valid.' }
  if (!GRANT_KINDS.includes(d.grantKind as GrantKind)) return { ok: false, error: 'Jenis akses tidak valid.' }
  if (!OVERRIDE_MODES.includes(d.mode as OverrideMode)) return { ok: false, error: 'Mode masa akses tidak valid.' }
  if (d.mode === 'forever') {
    if (d.months !== null) return { ok: false, error: 'Selamanya tidak memakai jumlah bulan.' }
  } else if (typeof d.months !== 'number' || !Number.isInteger(d.months) || d.months < 1 || d.months > 120) {
    return { ok: false, error: 'Masa akses harus bilangan bulat 1-120 bulan.' }
  }
  return { ok: true, value: { programId: d.programId, grantKind: d.grantKind as GrantKind, grantId: d.grantId, mode: d.mode as OverrideMode, months: d.months as number | null } }
}

export type VideoAccessBuyer = {
  grantKind: GrantKind
  grantId: string
  userId: string
  name: string
  email: string
  packageKey: string
  packageLabel: string
  moduleTitle: string | null
  paidAt: string
  durationMonths: number | null
  /** null = Selamanya */
  expiresAt: string | null
  status: 'Aktif' | 'Berakhir'
}

export function packageLabelOf(pkg: string): string {
  return pkg === 'module' ? 'Paket 1' : pkg === 'expert' ? 'Paket 2' : pkg === 'complete' ? 'Paket 3' : 'Paket lain'
}

/** Fail closed: an unparsable expiry counts as ended. Expiry exactly at `now` is ended (same as the readers). */
function statusOf(expiresAt: string | null, now: Date): 'Aktif' | 'Berakhir' {
  if (expiresAt === null) return 'Aktif'
  const t = new Date(expiresAt).getTime()
  return Number.isNaN(t) || t <= now.getTime() ? 'Berakhir' : 'Aktif'
}

export function mapBuyerRows(rows: unknown, now: Date): VideoAccessBuyer[] {
  if (!Array.isArray(rows)) return []
  const out: VideoAccessBuyer[] = []
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue
    const x = r as Record<string, unknown>
    if (!GRANT_KINDS.includes(x.grant_kind as GrantKind) || typeof x.grant_id !== 'string' || typeof x.user_id !== 'string' || typeof x.package !== 'string') continue
    const expiresAt = x.expires_at === null || x.expires_at === undefined ? null : String(x.expires_at)
    out.push({
      grantKind: x.grant_kind as GrantKind,
      grantId: x.grant_id,
      userId: x.user_id,
      name: typeof x.full_name === 'string' ? x.full_name : '',
      email: typeof x.email === 'string' ? x.email : '',
      packageKey: x.package,
      packageLabel: packageLabelOf(x.package),
      moduleTitle: typeof x.module_title === 'string' ? x.module_title : null,
      paidAt: String(x.paid_at ?? ''),
      durationMonths: Number.isInteger(x.duration_months) ? (x.duration_months as number) : null,
      expiresAt,
      status: statusOf(expiresAt, now),
    })
  }
  return out
}

/** Same arithmetic as the database: UTC calendar months, day clamped to the end of the target month. Returns undefined if the base is unparsable. */
export function addUtcMonths(iso: string | Date, months: number): string | undefined {
  const base = new Date(iso)
  if (Number.isNaN(base.getTime())) return undefined
  const total = base.getUTCFullYear() * 12 + base.getUTCMonth() + months
  const y = Math.floor(total / 12)
  const m = total - y * 12
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(base.getUTCDate(), lastDay), base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds(), base.getUTCMilliseconds())).toISOString()
}

/** Preview of the expiry the admin is about to save. null = Selamanya; undefined = cannot compute. */
export function previewExpiry(mode: OverrideMode, months: number | null, paidAt: string, now: Date): string | null | undefined {
  if (mode === 'forever') return null
  if (months === null) return undefined
  return addUtcMonths(mode === 'months_from_paid' ? paidAt : now, months)
}
