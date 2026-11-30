import 'server-only';
import { createClient } from '@/utils/supabase/server';
import { isCanonicalOrder } from './payments/checkout-routing';
import { getOwnedMidtransPayment } from './payments/midtrans-checkout.server';
import { effectiveEnrollmentTier } from './enrollment-authority.server';

const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
function data(r: any): any { if (!r || r.error !== null || !Object.hasOwn(r,'data')) throw Error('Invalid receipt'); return r.data; }
// Optional source failure removes only that source; auth/profile/final owner stay mandatory.
async function sourceRows(read: () => PromiseLike<any>, valid: (row: any) => boolean): Promise<any[]> {
  try { const rows = data(await read()); return Array.isArray(rows) && rows.every(r => r && typeof r === 'object' && valid(r)) ? rows : []; }
  catch { return []; }
}
const live = (v: any) => v === null || (typeof v === 'string' && Number.isFinite(Date.parse(v)) && Date.parse(v) > Date.now());
/** Owner-only whitelisted presentation. Raw containment markers never leave server. */
export async function getOwnedLearnerCards() {
  try {
    const client = await createClient();
    const owner = data(await client.auth.getUser())?.user?.id;
    if (!uuid(owner)) throw Error('Unauthorized');
    const profile = data(await client.from('users').select('id,role').eq('id',owner).maybeSingle());
    if (profile?.id !== owner || !Object.hasOwn(profile,'role')) throw Error('Invalid profile');
    const rows = await sourceRows(() => client.from('checkout_orders').select('id,user_id,program_id,program_name,tier_type,tier_label,status,payment_proof_url,rejected_reason,created_at,payment_method,intent_id,scope_hash,order_kind').eq('user_id',owner).order('created_at',{ascending:false}), r => r.user_id===owner && uuid(r.id) && typeof r.program_id==='string');
    const orders: any[] = [];
    for (const r of rows) {
      let canonicalPayment;
      if (isCanonicalOrder(r) && r.payment_method === 'midtrans') {
        const result = await getOwnedMidtransPayment(r.id);
        if (result.success && result.payment.orderId === r.id && result.payment.programId === r.program_id) canonicalPayment = result.payment;
      }
      orders.push({id:r.id,program_id:r.program_id,program_name:r.program_name,tier_type:r.tier_type,tier_label:r.tier_label,status:r.status,payment_proof_url:r.payment_proof_url,rejected_reason:r.rejected_reason,created_at:r.created_at,order_kind:r.order_kind,canonical:isCanonicalOrder(r),canonicalPayment});
    }
    const fullSource = (ref: unknown, programId: string, independentTier: string): string | null => {
      if (ref === null) return independentTier;
      const r = rows.find(r=>r.id===ref && r.user_id===owner && r.program_id===programId);
      if (!r || r.order_kind==='modular' || r.tier_type==='modular') return null;
      if (!isCanonicalOrder(r)) return ['paid','confirmed'].includes(r.status) ? independentTier : null;
      const p = orders.find(o=>o.id===ref)?.canonicalPayment;
      return p?.orderKind==='bundle' && p.tierType===r.tier_type && p.paymentState==='received' && p.materialState==='available' ? p.tierType : null;
    };
    // Bounded owner-only placement status (placed batch id or waiting reason). Optional: failure only hides it.
    const placements = new Map<string, {state:'placed';batchId:string}|{state:'waiting';reason:string}>();
    try {
      const r = data(await client.rpc('get_my_mentoring_placements_v1'));
      if (r?.code === 'ok' && Array.isArray(r.items)) for (const item of r.items.slice(0,50)) {
        if (!item || !uuid(item.order_id) || !rows.some(o=>o.id===item.order_id)) continue;
        if (item.state === 'placed' && uuid(item.batch_id)) placements.set(item.order_id,{state:'placed',batchId:item.batch_id});
        else if (item.state === 'waiting' && ['no_open_batch','batch_full','batch_not_ready'].includes(item.reason)) placements.set(item.order_id,{state:'waiting',reason:item.reason});
      }
    } catch { /* optional status */ }
    const programs = await sourceRows(() => client.from('marketing_programs').select('id,name,lms_program_id'), r => typeof r.id==='string' && (r.lms_program_id===null || typeof r.lms_program_id==='string'));
    const videos = await sourceRows(() => client.from('video_access').select('user_id,program_id,tier,granted_at,expires_at,is_active,order_id').eq('user_id',owner).eq('is_active',true), r => r.user_id===owner && typeof r.program_id==='string' && Object.hasOwn(r,'order_id'));
    const enrollments = await sourceRows(() => client.from('enrollments').select('id,user_id,tier,status,batch_id,checkout_order_id,batches(id,name,program_id)').eq('user_id',owner).eq('status','aktif'), r => r.user_id===owner && Object.hasOwn(r,'checkout_order_id'));
    const grants = await sourceRows(() => client.from('module_access_grants').select('id,user_id,program_id,module_id,checkout_order_id,is_active,expires_at').eq('user_id',owner).eq('is_active',true), r => r.user_id===owner && typeof r.program_id==='string' && typeof r.checkout_order_id==='string');
    const videoData = videos.filter((v:any)=>v.user_id===owner && v.is_active===true && live(v.expires_at) && fullSource(v.order_id,v.program_id,v.tier)).map((v:any)=>({program_id:v.program_id,tier:fullSource(v.order_id,v.program_id,v.tier),granted_at:v.granted_at,expires_at:v.expires_at}));
    const enrollmentData: any[] = [];
    for (const e of enrollments) {
      const b=Array.isArray(e.batches)?e.batches[0]:e.batches;
      if (e.user_id!==owner || e.status!=='aktif' || !programs.some(p=>p.lms_program_id===b?.program_id)) continue;
      const tier=await effectiveEnrollmentTier(client,e,owner,b.program_id,{userId:owner,client});
      // Pending NULL legacy rows are presentation only, never class authorization.
      if (tier || (e.checkout_order_id===null && e.tier===null)) enrollmentData.push({tier,batch_id:e.batch_id,batches:{id:b.id,name:b.name,program_id:b.program_id}});
    }
    // A placed batch is shown only if the owner really holds an active enrollment in exactly that batch.
    for (const o of orders) {
      const p = placements.get(o.id);
      o.placement = p && (p.state === 'waiting' || enrollments.some((e:any)=>e.batch_id===p.batchId && e.user_id===owner)) ? p : null;
    }
    const tierRank = (tier: string) => ({junior:1,self_paced:1,expert:2,mentoring:2,complete:3,bootcamp:3}[tier] || 0);
    videoData.sort((a:any,b:any)=>tierRank(b.tier)-tierRank(a.tier));
    enrollmentData.sort((a:any,b:any)=>tierRank(b.tier)-tierRank(a.tier));
    const grantData = grants.filter((g:any)=>{
      const r=rows.find(r=>r.id===g.checkout_order_id);
      // Canonical grants remain on their own current/unverified canonical card, never legacy synthetic.
      return g.user_id===owner && g.is_active===true && live(g.expires_at) && r && !isCanonicalOrder(r) && r.user_id===owner && r.program_id===g.program_id && r.order_kind==='modular' && ['paid','confirmed'].includes(r.status);
    }).map((g:any)=>({id:g.id,program_id:g.program_id,module_id:g.module_id,checkout_order_id:g.checkout_order_id,is_active:true,expires_at:g.expires_at}));
    // Recheck identity after potentially delayed reads; never return prior owner's projection.
    if (data(await client.auth.getUser())?.user?.id !== owner) throw Error('Changed owner');
    return {success:true as const,ownerId:owner,orders,videos:videoData,enrollments:enrollmentData,programs:programs.map((p:any)=>({id:p.id,name:p.name,lms_program_id:p.lms_program_id})),grants:grantData};
  } catch { return {success:false as const,error:'Hak belajar belum dapat diverifikasi. Muat ulang atau hubungi admin.'}; }
}
