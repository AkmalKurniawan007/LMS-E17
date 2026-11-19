import 'server-only';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { getMidtransCheckoutConfig, type MidtransCheckoutConfig } from './midtrans-checkout-config.server';
import { createBoundSnapTransaction, inquireMidtransTransaction, verifyMidtransNotificationSignature } from './midtrans-transport.server';
import { parseMidtransQuote, parseMidtransIntent, parseMidtransPreparation, parseMidtransRead, parseMidtransCancel, parseMidtransReceipt, parseMidtransResult, parseMidtransIdr, toMidtransPaymentDTO, toMidtransQuoteDTO, validateMidtransInstructions } from './midtrans-checkout-validation.server';
import { midtransRpcData, midtransConfiguredBinding, reconcileMidtransInvoice } from './midtrans-fulfillment.server';

export interface MidtransSelectors { programId: string; orderKind: 'modular' | 'bundle'; tierType: 'junior' | 'expert' | 'complete'; moduleIds: string[] }
export interface StartMidtransCheckoutInput extends MidtransSelectors { requestKey: string; expectedQuoteHash: string }
/** Server-only injection seam; never exported through a Server Action. */
export interface MidtransDependencies {
  sessionFactory?: () => Promise<any>; serviceFactory?: () => any;
  config?: () => MidtransCheckoutConfig; create?: typeof createBoundSnapTransaction; inquire?: typeof inquireMidtransTransaction;
  now?: () => number; signal?: AbortSignal;
}
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const ensure = (value: unknown): void => { if (!value) throw new Error('Invalid Midtrans boundary'); };
function selectors(input: unknown, start = false): any {
  ensure(input && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype);
  const r = input as any, keys = ['programId','orderKind','tierType','moduleIds', ...(start ? ['requestKey','expectedQuoteHash'] : [])];
  ensure(Object.keys(r).length === keys.length && keys.every(k => Object.hasOwn(r,k)));
  ensure(uuid(r.programId) && ((r.orderKind === 'modular' && r.tierType === 'junior') || (r.orderKind === 'bundle' && ['expert','complete'].includes(r.tierType))));
  ensure(Array.isArray(r.moduleIds) && r.moduleIds.length <= 50 && (r.orderKind === 'bundle' ? r.moduleIds.length === 0 : r.moduleIds.length > 0));
  r.moduleIds.forEach((x: unknown,i: number) => ensure(uuid(x) && (!i || r.moduleIds[i-1] < (x as string))));
  if (start) ensure(typeof r.requestKey === 'string' && /^[\x21-\x7e]{16,128}$/.test(r.requestKey) && typeof r.expectedQuoteHash === 'string' && /^[a-f0-9]{64}$/.test(r.expectedQuoteHash));
  return r;
}
const argsFor = (r: any) => ({p_program_id:r.programId,p_order_kind:r.orderKind,p_tier_type:r.tierType,p_module_ids:r.moduleIds});
const expectedFor = (r: any,u: string) => ({user_id:u,program_id:r.programId,order_kind:r.orderKind,tier_type:r.tierType,module_ids:r.moduleIds});
function sameJson(a: any,b: any): boolean {
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameJson(a[k],b[k]));
}
const failure = () => ({success:false as const,code:'MIDTRANS_UNAVAILABLE',error:'Canonical Midtrans checkout unavailable; reconcile existing payment before retrying.'});
async function session(deps: MidtransDependencies) {
  const client = await (deps.sessionFactory ?? createClient)();
  const auth: any = midtransRpcData(await client.auth.getUser());
  ensure(auth?.user && typeof auth.user === 'object' && !Array.isArray(auth.user) && uuid(auth.user.id));
  const userId = auth.user.id;
  const profile: any = midtransRpcData(await client.from('users').select('id,role').eq('id',userId).maybeSingle());
  ensure(profile && profile.id === userId && Object.hasOwn(profile,'role') && (profile.role === null || typeof profile.role === 'string'));
  return {client,userId,role:profile.role};
}
async function owner(s: any,orderId: string) {
  const row: any = midtransRpcData(await s.client.from('checkout_orders').select('id,user_id').eq('id',orderId).eq('user_id',s.userId).maybeSingle());
  ensure(row?.id === orderId && row.user_id === s.userId);
}
async function read(client: any,orderId: string) { return parseMidtransRead(midtransRpcData(await client.rpc('get_midtrans_checkout_v2',{p_order_id:orderId})),{order_id:orderId}); }
function payment(row: any, isOwner: boolean, verifiedClientKey = '') {
  return toMidtransPaymentDTO(row, {isOwner, clientKey:verifiedClientKey});
}
async function safePayment(s:any,row:any,isOwner:boolean,deps:MidtransDependencies) {
  if (isOwner && row.instructions) {
    try {
      const config=(deps.config??getMidtransCheckoutConfig)();
      const service=(deps.serviceFactory??createAdminClient)();
      await binding(service,config,row,s.userId);
      // Keep exact verified snapshot across await; never re-read rotating config.
      return payment(row,isOwner,config.clientKey);
    } catch { return payment({...row,instructions:null,can_continue:false},isOwner); }
  }
  return payment(row,isOwner);
}
async function binding(service:any,config:MidtransCheckoutConfig,row:any,userId?:string) {
  ensure(uuid(row.invoice_id));
  return midtransConfiguredBinding(midtransRpcData(await service.rpc('midtrans_invoice_binding_v2',{p_invoice_id:row.invoice_id})),config,{invoice_id:row.invoice_id,order_id:row.order_id,program_id:row.program_id,amount:row.amount,currency:row.currency,scope_hash:row.scope_hash,...(userId?{user_id:userId}:{})});
}
export async function getMidtransCheckoutQuote(input:unknown,deps:MidtransDependencies={}) {
  try { const r=selectors(input),s=await session(deps);ensure(!['admin','mentor'].includes(s.role));const q=parseMidtransQuote(midtransRpcData(await s.client.rpc('quote_midtrans_checkout_v2',argsFor(r))),expectedFor(r,s.userId));return {success:true as const,quote:toMidtransQuoteDTO(q)}; } catch { return failure(); }
}
export async function startMidtransCheckout(input:unknown,deps:MidtransDependencies={}) {
  try {
    const r=selectors(input,true),s=await session(deps);ensure(!['admin','mentor'].includes(s.role));
    const config=(deps.config??getMidtransCheckoutConfig)();
    const intent=parseMidtransIntent(midtransRpcData(await s.client.rpc('create_midtrans_checkout_intent_v2',{...argsFor(r),p_idempotency_key:r.requestKey,p_gateway_account_id:config.gatewayAccountId,p_expected_quote_hash:r.expectedQuoteHash})),true,expectedFor(r,s.userId));
    await owner(s,intent.order_id);
    let current=await read(s.client,intent.order_id);
    ensure(current.scope_hash===intent.scope_hash && current.amount===intent.amount && current.quote_hash===intent.quote_hash);
    if (current.invoice_id!==null) return {success:true as const,payment:await safePayment(s,current,true,deps)};
    ensure(intent.quote_hash===r.expectedQuoteHash && intent.gateway_account_id===config.gatewayAccountId && intent.config_identity===config.configIdentity);
    const service=(deps.serviceFactory??createAdminClient)();
    const merchant='mt2_'+intent.order_id,expires=new Date((deps.now??Date.now)()+3600000).toISOString();
    const prepared=parseMidtransPreparation(midtransRpcData(await service.rpc('prepare_midtrans_invoice_v2',{p_order_id:intent.order_id,p_merchant_order_id:merchant,p_gateway_account_id:config.gatewayAccountId,p_expires_at:expires})),{order_id:intent.order_id,user_id:s.userId,program_id:intent.program_id,amount:intent.amount,scope_hash:intent.scope_hash,merchant_order_id:merchant});
    const b=midtransConfiguredBinding(prepared.binding,config);
    ensure(Date.parse(b.expires_at)===Date.parse(expires));
    const original={...intent};delete original.is_idempotent_replay;
    ensure(sameJson(b.quote,original) && b.settlement_event_id!==b.outbox_event_id);
    if (prepared.created_now===true) {
      let snap: {token:string;redirect_url:string};
      try { snap=await (deps.create??createBoundSnapTransaction)(config,prepared);validateMidtransInstructions(snap.token,snap.redirect_url);ensure(snap.token.length>=8&&snap.token.length<=200); }
      catch {
        const unknown=parseMidtransReceipt('result_request',{contract_version:2,invoice_id:b.invoice_id,order_id:b.order_id,scope_hash:b.scope_hash,gateway_account_id:b.gateway_account_id,config_identity:b.config_identity,outcome:'unknown',snap_token:null,redirect_url:null,diagnostic_code:'create_outcome_unknown'},b);
        try {parseMidtransResult(midtransRpcData(await service.rpc('record_midtrans_invoice_result_v2',{p_invoice_id:b.invoice_id,p_result:unknown})),{...b,outcome:'unknown'});} catch { /* Honest unknown; durable preparation forbids redispatch. */ }
        return failure();
      }
      const result=parseMidtransReceipt('result_request',{contract_version:2,invoice_id:b.invoice_id,order_id:b.order_id,scope_hash:b.scope_hash,gateway_account_id:b.gateway_account_id,config_identity:b.config_identity,outcome:'instructions',snap_token:snap.token,redirect_url:snap.redirect_url,diagnostic_code:null},b);
      // Lost result ACK must not trigger a conflicting unknown write.
      parseMidtransResult(midtransRpcData(await service.rpc('record_midtrans_invoice_result_v2',{p_invoice_id:b.invoice_id,p_result:result})),{...b,outcome:'instructions'});
    }
    current=await read(s.client,intent.order_id);ensure(current.invoice_id===b.invoice_id&&current.scope_hash===b.scope_hash&&current.amount===b.amount);
    return {success:true as const,payment:await safePayment(s,current,true,deps)};
  } catch { return failure(); }
}
async function view(orderId:unknown,admin:boolean,deps:MidtransDependencies) {
  try {ensure(uuid(orderId));const s=await session(deps);if(admin)ensure(s.role==='admin');else await owner(s,orderId as string);const row=await read(s.client,orderId as string);return {success:true as const,payment:await safePayment(s,row,!admin,deps)};}catch{return failure();}
}
export const getOwnedMidtransPayment=(orderId:unknown,deps:MidtransDependencies={})=>view(orderId,false,deps);
export const getAdminMidtransPayment=(orderId:unknown,deps:MidtransDependencies={})=>view(orderId,true,deps);
export async function reconcileMidtransPayment(orderId:unknown,deps:MidtransDependencies={}) {
  try {
    ensure(uuid(orderId));const s=await session(deps),admin=s.role==='admin';if(!admin)await owner(s,orderId as string);
    const row=await read(s.client,orderId as string);ensure(row.invoice_id!==null);
    const config=(deps.config??getMidtransCheckoutConfig)(),service=(deps.serviceFactory??createAdminClient)();
    const b=await binding(service,config,row,admin?undefined:s.userId);
    const result=await reconcileMidtransInvoice(service,config,b,deps.inquire,deps.signal);
    const current=await read(s.client,orderId as string);
    return {success:true as const,outcome:result.outcome,payment:await safePayment(s,current,!admin,deps)};
  } catch {return failure();}
}
export async function cancelMidtransCheckout(orderId:unknown,deps:MidtransDependencies={}) {
  try {
    ensure(uuid(orderId));const s=await session(deps);await owner(s,orderId as string);let row=await read(s.client,orderId as string);
    if(row.invoice_id!==null){
      const config=(deps.config??getMidtransCheckoutConfig)(),service=(deps.serviceFactory??createAdminClient)();
      const b=await binding(service,config,row,s.userId);await reconcileMidtransInvoice(service,config,b,deps.inquire,deps.signal);
      row=await read(s.client,orderId as string);
      return {success:true as const,cancelled:false,outcome:'requires_review' as const,payment:await safePayment(s,row,true,deps)};
    }
    const result=parseMidtransCancel(midtransRpcData(await s.client.rpc('cancel_midtrans_checkout_v2',{p_order_id:orderId,p_expected_scope_hash:row.scope_hash})),{order_id:orderId,scope_hash:row.scope_hash});
    row=await read(s.client,orderId as string);
    ensure(row.scope_hash===result.scope_hash && row.invoice_id===result.invoice_id);
    if (result.cancelled) {
      ensure(result.invoice_id===null && row.payment_state==='closed' && row.instructions===null && !row.can_continue);
    }
    return {success:true as const,cancelled:result.cancelled as boolean,outcome:result.outcome as 'cancelled'|'requires_review',payment:await safePayment(s,row,true,deps)};
  }catch{return failure();}
}
/** Signature is entry authentication only. Callback state never reaches settlement. */
export async function processMidtransNotification(payload:unknown,deps:MidtransDependencies={}) {
  const config=(deps.config??getMidtransCheckoutConfig)();
  if(!verifyMidtransNotificationSignature(config,payload))return {status:400};
  const p=payload as Record<string,unknown>;
  const amount=parseMidtransIdr(p.gross_amount);
  if(deps.signal?.aborted)throw new Error('Deadline exceeded');
  const service=(deps.serviceFactory??createAdminClient)();
  let query=service.from('payment_invoices').select('id').eq('merchant_order_id',p.order_id).eq('payment_method','midtrans').eq('contract_version',2).eq('gateway_account_id',config.gatewayAccountId).eq('merchant_code',config.merchantId).eq('environment','sandbox');
  if(deps.signal&&typeof query.abortSignal==='function')query=query.abortSignal(deps.signal);
  const invoice:any=midtransRpcData(await query.maybeSingle());ensure(invoice&&uuid(invoice.id));
  const b=midtransConfiguredBinding(midtransRpcData(await service.rpc('midtrans_invoice_binding_v2',{p_invoice_id:invoice.id})),config,{invoice_id:invoice.id,merchant_order_id:p.order_id,amount});
  await reconcileMidtransInvoice(service,config,b,deps.inquire,deps.signal);
  return {status:200};
}
