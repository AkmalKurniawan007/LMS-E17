import 'server-only';
import { createClient } from '@/utils/supabase/server';
import { parseMidtransRead, parseMidtransReceipt } from './midtrans-checkout-validation.server';
import { getAdminMidtransPayment } from './midtrans-checkout.server';

const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const fail = () => ({ success: false as const, error: 'Placement belum dapat diverifikasi. Periksa ulang pilihan batch atau hubungi admin.' });
function data(result: any): any {
  if (!result || result.error !== null || !Object.hasOwn(result, 'data')) throw new Error('Invalid database receipt');
  return result.data;
}
async function admin() {
  const client = await createClient();
  const user = data(await client.auth.getUser())?.user;
  if (!uuid(user?.id)) throw new Error('Unauthorized');
  const profile = data(await client.from('users').select('id,role').eq('id', user.id).maybeSingle());
  if (profile?.id !== user.id || profile.role !== 'admin') throw new Error('Forbidden');
  return client;
}
const zones: Record<string, string> = { WIB: 'Asia/Jakarta', WITA: 'Asia/Makassar', WIT: 'Asia/Jayapura', 'Asia/Jakarta': 'Asia/Jakarta', 'Asia/Makassar': 'Asia/Makassar', 'Asia/Jayapura': 'Asia/Jayapura' };
function date(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function eligiblePlacementBatch(batch: any, programId: string, now = new Date()): boolean {
  if (!uuid(batch?.id) || batch.program_id !== programId || !['akan_datang','berjalan'].includes(batch.status) || !date(batch.start_date) || !Object.hasOwn(zones, batch.timezone)) return false;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zones[batch.timezone], year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  const today = `${part('year')}-${part('month')}-${part('day')}`;
  return batch.end_date === null || (date(batch.end_date) && batch.end_date >= batch.start_date && batch.end_date >= today);
}
async function scope(client: any, orderId: string) {
  const row = parseMidtransRead(data(await client.rpc('get_midtrans_checkout_v2', { p_order_id: orderId })), { order_id: orderId });
  if (row.order_kind !== 'bundle' || !['expert','complete'].includes(row.tier_type) || row.payment_state !== 'received' || row.material_state !== 'available') throw new Error('Unavailable materials');
  return row;
}
export async function listBundlePlacementBatches(orderId: unknown) {
  try {
    if (!uuid(orderId)) return fail();
    const client = await admin();
    const row = await scope(client, orderId);
    const program = data(await client.from('marketing_programs').select('id,lms_program_id').eq('id', row.program_id).maybeSingle());
    if (program?.id !== row.program_id || !uuid(program.lms_program_id)) return fail();
    const rows = data(await client.from('batches').select('id,name,program_id,status,start_date,end_date,timezone').eq('program_id', program.lms_program_id));
    if (!Array.isArray(rows)) return fail();
    return { success: true as const, batches: rows.filter(b => eligiblePlacementBatch(b, program.lms_program_id)).map(b => ({ id: b.id as string, name: String(b.name), startDate: b.start_date as string, endDate: b.end_date as string | null, timezone: b.timezone as string })) };
  } catch { return fail(); }
}
export async function placeCheckoutBundle(input: unknown) {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 2 || !Object.hasOwn(input, 'orderId') || !Object.hasOwn(input, 'batchId')) return fail();
    const { orderId, batchId } = input as { orderId: unknown; batchId: unknown };
    if (!uuid(orderId) || !uuid(batchId)) return fail();
    const client = await admin();
    const row = await scope(client, orderId);
    const program = data(await client.from('marketing_programs').select('id,lms_program_id').eq('id', row.program_id).maybeSingle());
    if (program?.id !== row.program_id || !uuid(program.lms_program_id)) return fail();
    const batch = data(await client.from('batches').select('id,name,program_id,status,start_date,end_date,timezone').eq('id', batchId).maybeSingle());
    if (!eligiblePlacementBatch(batch, program.lms_program_id)) return fail();
    // Session RPC locks and rechecks actual mapping/availability/tier/payment after contention.
    parseMidtransReceipt('placement_response', data(await client.rpc('admin_place_checkout_bundle_v2', {
      p_order_id: orderId, p_batch_id: batchId, p_expected_scope_hash: row.scope_hash,
    })), { order_id: orderId, batch_id: batchId, scope_hash: row.scope_hash });
    const fresh = await getAdminMidtransPayment(orderId);
    if (!fresh.success || fresh.payment.orderId !== orderId || fresh.payment.materialState !== 'available' || fresh.payment.placementState !== 'active') return fail();
    return { success: true as const, payment: fresh.payment };
  } catch { return fail(); }
}
