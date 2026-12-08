import { timingSafeEqual } from 'node:crypto'
import { DOCUMENT_BUCKET, isRegistrationId, registrationGrantDraft, registrationRecord } from '@/lib/registration-public.server'
import { createAdminClient } from '@/utils/supabase/admin'

const limit = 100
const batches = 5
const respond = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET
  const authorization = request.headers.get('authorization')
  if (!secret || !authorization || /\s/.test(secret)) return respond(401)
  const expected = Buffer.from(`Bearer ${secret}`)
  const actual = Buffer.from(authorization)
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return respond(401)

  try {
    const service = createAdminClient()
    const bucket = service.storage.from(DOCUMENT_BUCKET)
    for (let batch = 0; batch < batches; batch++) {
      const { data, error } = await service.rpc('list_registration_orphans_v1', { p_limit: limit })
      if (error || !Array.isArray(data) || data.length > limit) return respond(503)
      const orphans = new Map<string, string>()
      for (const row of data) {
        if (!registrationRecord(row) || !isRegistrationId(row.id) || typeof row.storage_path !== 'string' ||
          !registrationGrantDraft(row.storage_path, row.id) || orphans.has(row.id)) return respond(503)
        orphans.set(row.id, row.storage_path)
      }
      if (orphans.size) {
        const paths = [...orphans.values()]
        const removed = await bucket.remove(paths)
        if (removed.error) return respond(503)
        for (const path of paths) {
          const { data: exists, error } = await bucket.exists(path)
          // The SDK also returns false for HTTP 400; only 404 confirms absence.
          if (exists !== false || !error || !('status' in error) || error.status !== 404) return respond(503)
        }
        const finalized = await service.rpc('finalize_registration_orphans_v1', { p_upload_ids: [...orphans.keys()] })
        if (finalized.error) return respond(503)
      }
      if (orphans.size < limit) break
    }
    for (let batch = 0; batch < batches; batch++) {
      const pruned = await service.rpc('prune_registration_metadata_v1', { p_limit: limit })
      if (pruned.error) return respond(503)
      const { rate_rows, draft_rows } = (pruned.data ?? {}) as { rate_rows?: unknown; draft_rows?: unknown }
      if (!(rate_rows === limit || draft_rows === limit)) break
    }
    return respond(200)
  } catch {
    return respond(503)
  }
}

// Vercel Cron calls GET with the same bearer secret.
export const GET = POST
