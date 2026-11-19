import 'server-only'
import { isEnrollmentTier, TIER_RANK, type EnrollmentTier } from './access-tier'

type Client = { from: (table: string) => any; rpc?: (name: string, args: Record<string, unknown>) => any }
type Enrollment = { id?: string; user_id?: string; batch_id?: string; status: unknown; tier: unknown; checkout_order_id?: unknown }
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v)
function data(response: any): any {
  if (!response || response.error !== null || !Object.hasOwn(response, 'data')) throw Error('Invalid enrollment authority response')
  return response.data
}
function parsedTier(r: any, enrollment: Enrollment, userId: string, programId: string): EnrollmentTier | null | undefined {
  const keys = ['contract_version','enrollment_id','user_id','batch_id','program_id','independent_tier','effective_tier']
  if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).length !== keys.length || !keys.every(k => Object.hasOwn(r,k)) ||
      r.contract_version !== 2 || r.enrollment_id !== enrollment.id || r.user_id !== userId || r.batch_id !== enrollment.batch_id || r.program_id !== programId ||
      !(r.independent_tier === null || isEnrollmentTier(r.independent_tier)) || !(r.effective_tier === null || isEnrollmentTier(r.effective_tier)) ||
      (r.independent_tier !== null && (!r.effective_tier || TIER_RANK[r.effective_tier as EnrollmentTier] < TIER_RANK[r.independent_tier as EnrollmentTier]))) return undefined
  return r.effective_tier
}
/** Physical tier is immutable baseline on canonical reuse, never the funded increment.
 * Missing v2 schema withholds increments; independent NULL/valid legacy baseline survives.
 * Caller supplies trusted query rows and an already verified owner session, not service impersonation.
 */
export async function effectiveEnrollmentTier(
  service: Client, enrollment: Enrollment, userId: string, programId: string,
  reader?: { userId: string; client: Client }
): Promise<EnrollmentTier | null> {
  if (enrollment.status !== 'aktif' || !isEnrollmentTier(enrollment.tier) ||
      enrollment.user_id !== userId) return null
  let independent: EnrollmentTier | null = null
  if (enrollment.checkout_order_id === null) independent = enrollment.tier
  else if (uuid(enrollment.checkout_order_id)) {
    try {
      const parent = data(await service.from('checkout_orders')
        .select('id,user_id,program_id,status,order_kind,intent_id,scope_hash')
        .eq('id', enrollment.checkout_order_id).maybeSingle())
      if (parent?.id === enrollment.checkout_order_id && parent.user_id === userId &&
          parent.order_kind === null && parent.intent_id === null && parent.scope_hash === null &&
          ['paid', 'confirmed'].includes(parent.status)) {
        const programs = data(await service.from('marketing_programs').select('id,slug,lms_program_id').eq('lms_program_id', programId))
        if (Array.isArray(programs) && programs.some(p => p.lms_program_id === programId && [p.id, p.slug].includes(parent.program_id))) independent = enrollment.tier
      }
    } catch { /* Missing/mismatched parent is not independent authority. */ }
  }
  if (reader?.userId !== userId || !reader.client.rpc || !uuid(enrollment.id) || !uuid(enrollment.batch_id) || !uuid(programId)) return independent
  try {
    const r = data(await reader.client.rpc('get_checkout_enrollment_authority_v2', { p_enrollment_id: enrollment.id }))
    const effective = parsedTier(r, enrollment, userId, programId)
    if (effective === undefined) return independent
    return independent && (!effective || TIER_RANK[independent] > TIER_RANK[effective]) ? independent : effective
  } catch { return independent }
}

/** Distinct background API; never calls an owner RPC or impersonates a JWT. */
export async function serviceEffectiveEnrollmentTier(service: Client, enrollment: Enrollment, programId: string): Promise<EnrollmentTier | null> {
  const userId = enrollment.user_id
  if (!uuid(userId) || !uuid(enrollment.id) || !uuid(enrollment.batch_id) || !uuid(programId) || enrollment.status !== 'aktif') return null
  const baseline = await effectiveEnrollmentTier(service, enrollment, userId, programId)
  try {
    const tier = parsedTier(data(await service.rpc?.('service_checkout_enrollment_authority_v2', { p_enrollment_id: enrollment.id })), enrollment, userId, programId)
    if (tier === undefined) return baseline
    return baseline && (!tier || TIER_RANK[baseline] > TIER_RANK[tier]) ? baseline : tier
  } catch { return baseline }
}
