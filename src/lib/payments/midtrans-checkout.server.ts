import 'server-only';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { getMidtransCheckoutConfig, midtransCoreConfigIdentity, type MidtransCheckoutConfig } from './midtrans-checkout-config.server';
import { createBoundSnapTransaction, createBoundMidtransCoreCharge, inquireBoundMidtransCoreCharge, inquireMidtransTransaction, verifyMidtransNotificationSignature, cancelMidtransCoreTransaction, cancelMidtransSnapToken } from './midtrans-transport.server';
import { parseStoredMidtransCoreInstructions, type MidtransCoreInstructions, type MidtransCoreMethod } from './midtrans-core-instructions.server';
import { parseMidtransQuote, parseMidtransIntent, parseMidtransPreparation, parseMidtransRead, parseMidtransCancel, parseMidtransReceipt, parseMidtransResult, parseMidtransIdr, toMidtransPaymentDTO, toMidtransQuoteDTO, validateMidtransInstructions } from './midtrans-checkout-validation.server';
import { midtransRpcData, midtransConfiguredBinding, reconcileMidtransInvoice } from './midtrans-fulfillment.server';
import { tryAutoPlaceOrder } from './midtrans-mentoring-placement.server';

export interface MidtransSelectors { programId: string; orderKind: 'modular' | 'bundle'; tierType: 'junior' | 'expert' | 'complete'; moduleIds: string[] }
export interface StartMidtransCheckoutInput extends MidtransSelectors { requestKey: string; expectedQuoteHash: string }
/** Server-only injection seam; never exported through a Server Action. */
export interface MidtransDependencies {
  sessionFactory?: () => Promise<any>; serviceFactory?: () => any;
  config?: () => MidtransCheckoutConfig; create?: typeof createBoundSnapTransaction; inquire?: typeof inquireMidtransTransaction;
  cancelCore?: typeof cancelMidtransCoreTransaction; cancelToken?: typeof cancelMidtransSnapToken;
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
export type MidtransCoreDependencies = MidtransDependencies & {
  charge?: typeof createBoundMidtransCoreCharge;
  inquireCore?: typeof inquireBoundMidtransCoreCharge;
  /** Called once per webhook when a payment is recorded for the first time (used for e-mail notifications). */
  onPaymentRecorded?: (orderId: string) => void;
  /** Called for every verified paid result (including replays) so the caller can try mentoring placement after the ACK. */
  onPlacementCandidate?: (orderId: string) => void;
};
const coreMethod = (value: unknown): value is MidtransCoreMethod => value === 'qris' || value === 'bni_va' || value === 'gopay';
const coreAmount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const coreUnavailable = () => ({ success: false as const, code: 'MIDTRANS_CORE_UNAVAILABLE' });
const corePaymentStates = ['pending','paid','needs_review','cancelled','expired'] as const;
export type MidtransCorePaymentDTO = {
  orderId: string; programId: string; method: MidtransCoreMethod; amount: number;
  status: (typeof corePaymentStates)[number]; instructions: MidtransCoreInstructions | null; expiresAt: string | null;
};
async function readCorePayment(client: any, orderId: string): Promise<MidtransCorePaymentDTO> {
  const current = midtransRpcData(await client.rpc('get_midtrans_core_checkout_v3',{p_order_id:orderId})) as Record<string, unknown>;
  if (!current || current.order_id !== orderId || !uuid(current.program_id) || !coreAmount(current.amount) || current.currency !== 'IDR' ||
    !coreMethod(current.channel_code) || !corePaymentStates.some(state=>state === current.status)) throw new Error('Invalid Core order view');
  const status = current.status as MidtransCorePaymentDTO['status'];
  const instructions = status === 'pending' ? parseStoredMidtransCoreInstructions(current.channel_code,current.amount,current.instructions) : null;
  const expiresAt = typeof current.expires_at === 'string' && Number.isFinite(Date.parse(current.expires_at)) ? current.expires_at : null;
  return { orderId,programId:current.program_id,method:current.channel_code,amount:current.amount,status,instructions,expiresAt };
}
export async function getOwnedMidtransCorePayment(orderId: unknown,deps: MidtransCoreDependencies = {}) {
  try {
    if (!uuid(orderId)) return coreUnavailable();
    const s = await session(deps);
    await owner(s,orderId);
    return {success:true as const,payment:await readCorePayment(s.client,orderId)};
  } catch { return coreUnavailable(); }
}
async function coreStatusRpc(service: any, name: string, args: Record<string, unknown>, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const query = service.rpc(name,args);
  const envelope = await (signal && typeof query?.abortSignal === 'function' ? query.abortSignal(signal) : query);
  signal?.throwIfAborted();
  return midtransRpcData(envelope);
}
/** Status and callback share the exact binding, authenticated inquiry, and committed write. */
async function reconcileBoundCorePayment(service: any, config: MidtransCheckoutConfig, orderId: string,
  deps: MidtransCoreDependencies, expected: { userId: string } | { callbackAmount: number }) {
  const { binding: b, transaction_id: transactionId } = await coreStatusRpc(service,'get_midtrans_core_invoice_binding_v3',
    { p_order_id:orderId },deps.signal) as { binding: Record<string, unknown>; transaction_id: unknown };
  ensure(b?.order_id === orderId && uuid(b.invoice_id) && (transactionId === null || uuid(transactionId)) &&
    b.gateway_account_id === config.gatewayAccountId && b.config_identity === midtransCoreConfigIdentity(config) &&
    b.merchant_code === config.merchantId && b.merchant_order_id === 'mt3_'+orderId && b.created_now === false &&
    ('userId' in expected ? b.user_id === expected.userId : b.amount === expected.callbackAmount));
  const observed = await (deps.inquireCore ?? inquireBoundMidtransCoreCharge)(config,b,transactionId,deps.signal);
  ensure(uuid(observed.transactionId) && (transactionId === null || observed.transactionId === transactionId));
  if (transactionId === null && observed.status === 'pending') {
    // The original charge reply was lost: save the exact order's instructions once; this never charges again.
    ensure(observed.instructions?.method === b.channel_code);
    const saved = await coreStatusRpc(service,'record_midtrans_core_charge_v3',{
      p_invoice_id:b.invoice_id,p_scope_hash:b.scope_hash,p_merchant_order_id:b.merchant_order_id,p_transaction_id:observed.transactionId,
      p_response_digest:observed.responseDigest,p_instructions:observed.instructions,
    },deps.signal);
    ensure(typeof saved === 'boolean');
    return {b,outcome:'pending' as const,replayed:false};
  }
  const receipt = await coreStatusRpc(service,'apply_midtrans_core_observation_v3',{ p_invoice_id:b.invoice_id,p_evidence:{
    order_id:orderId,scope_hash:b.scope_hash,merchant_order_id:b.merchant_order_id,merchant_code:b.merchant_code,
    config_identity:b.config_identity,amount:b.amount,currency:'IDR',transaction_id:observed.transactionId,status:observed.status,
    payment_type:observed.paymentType,observed_at:observed.observedAt,response_digest:observed.responseDigest,
    ...(observed.refunds ? {refunds:observed.refunds} : {}),
  }},deps.signal) as Record<string,unknown>;
  const outcome = receipt?.outcome;
  if (receipt?.invoice_id !== b.invoice_id || receipt?.order_id !== orderId || typeof receipt.replayed !== 'boolean' ||
    (outcome !== 'pending' && outcome !== 'paid' && outcome !== 'closed' && outcome !== 'needs_review')) throw new Error('Unverified Core commit');
  return {b,outcome,replayed:receipt.replayed as boolean};
}
/** Server-only status path; reads the existing charge and never creates or replaces it. */
export async function reconcileOwnedMidtransCorePayment(orderId: unknown, deps: MidtransCoreDependencies = {}) {
  try {
    if (!uuid(orderId)) return coreUnavailable();
    const s = await session(deps);
    await owner(s,orderId);
    const config = (deps.config ?? getMidtransCheckoutConfig)();
    const service = (deps.serviceFactory ?? createAdminClient)();
    const { b, outcome } = await reconcileBoundCorePayment(service,config,orderId,deps,{ userId:s.userId });
    // Best effort, never throws: placement is a separate step after the durable payment result.
    if (outcome === 'paid') await tryAutoPlaceOrder(service,orderId,deps.signal);
    const payment = await readCorePayment(s.client,orderId);
    ensure(payment.programId === b.program_id && payment.amount === b.amount && payment.method === b.channel_code &&
      (outcome !== 'paid' || payment.status === 'paid') && (outcome === 'pending' || payment.status !== 'pending'));
    return { success:true as const,payment,outcome };
  } catch { return coreUnavailable(); }
}
const coreHistoryKinds = ['invoice_prepared','instructions_recorded','transaction_recovered','settlement','provider_cancelled','provider_expired','refund_review','refund','correction'] as const;
export type MidtransCoreHistoryDTO = {
  orderId: string; method: MidtransCoreMethod; more: boolean;
  entries: { kind: (typeof coreHistoryKinds)[number]; deltaIdr: number | null; recordedAt: string; note: string | null }[];
};
export async function getAdminMidtransCoreHistory(orderId: unknown, deps: MidtransCoreDependencies = {}) {
  try {
    if (!uuid(orderId)) return coreUnavailable();
    const s = await session(deps);
    ensure(s.role === 'admin');
    const r = midtransRpcData(await s.client.rpc('admin_get_midtrans_core_history_v3',{p_order_id:orderId})) as Record<string, unknown> | null;
    if (r === null) return {success:true as const,history:null};
    if (!r || r.order_id !== orderId || r.currency !== 'IDR' || !coreMethod(r.method) || typeof r.more !== 'boolean' ||
      !Array.isArray(r.entries) || r.entries.length > 100) return coreUnavailable();
    const entries: MidtransCoreHistoryDTO['entries'] = r.entries.map(row => {
      if (!row || !coreHistoryKinds.some(kind => kind === row.kind) || typeof row.recorded_at !== 'string' ||
        row.recorded_at.length > 42 || !Number.isFinite(Date.parse(row.recorded_at))) throw new Error('Invalid Core history entry');
      const { kind, delta_idr: deltaIdr, recorded_at: recordedAt, note } = row;
      const moneyValid = kind === 'settlement' ? coreAmount(deltaIdr) : kind === 'refund' ? typeof deltaIdr === 'number' && coreAmount(-deltaIdr) :
        kind === 'correction' ? Number.isSafeInteger(deltaIdr) && deltaIdr !== 0 : deltaIdr === null;
      if (!moneyValid || !(kind === 'correction' ? typeof note === 'string' && note.trim().length > 0 && note.length <= 160 : note === null))
        throw new Error('Invalid Core history amount or note');
      return {kind,deltaIdr,recordedAt,note};
    });
    const history: MidtransCoreHistoryDTO = {orderId,method:r.method,more:r.more,entries};
    return {success:true as const,history};
  } catch { return coreUnavailable(); }
}
function coreSelection(input: unknown, start = false): StartMidtransCheckoutInput & { method: MidtransCoreMethod } {
  if (!input || typeof input !== 'object' || Object.getPrototypeOf(input) !== Object.prototype || !Object.hasOwn(input, 'method')) throw new Error('Invalid Core selection');
  const { method, ...selection } = input as Record<string, unknown>;
  if (!coreMethod(method)) throw new Error('Unknown Core method');
  return { ...selectors(selection, start), method };
}
const coreArgs = (r: ReturnType<typeof coreSelection>, config: MidtransCheckoutConfig) => ({
  p_program_id:r.programId, p_kind:r.orderKind, p_tier:r.tierType, p_modules:r.moduleIds, p_account:config.gatewayAccountId, p_method:r.method,
});

/** The feature flag alone cannot enable a channel: require backend readiness for the exact config. */
export async function getEnabledMidtransCoreMethods(deps: MidtransCoreDependencies = {}, enabled = process.env.MIDTRANS_CORE_CHECKOUT_ENABLED === 'true'): Promise<MidtransCoreMethod[]> {
  if (!enabled) return [];
  try {
    const s = await session(deps);
    ensure(!['admin','mentor'].includes(s.role));
    const config = (deps.config ?? getMidtransCheckoutConfig)();
    const service = (deps.serviceFactory ?? createAdminClient)();
    // Exposed by the completed lifecycle migration only; do not substitute approval or key presence for readiness.
    const data = midtransRpcData(await service.rpc('list_ready_midtrans_core_methods_v3',{
      p_gateway_account_id:config.gatewayAccountId,p_config_identity:midtransCoreConfigIdentity(config),
    }));
    if (!Array.isArray(data) || data.length > 3 || new Set(data).size !== data.length || !data.every(coreMethod)) return [];
    return data;
  } catch { return []; }
}

export async function getMidtransCoreCheckoutQuote(input: unknown, deps: MidtransCoreDependencies = {}) {
  try {
    const r = coreSelection(input), s = await session(deps);
    ensure(!['admin','mentor'].includes(s.role));
    const config = (deps.config ?? getMidtransCheckoutConfig)();
    const q = midtransRpcData(await s.client.rpc('quote_midtrans_core_checkout_v3',coreArgs(r,config))) as Record<string, unknown>;
    if (!q || q.contract_version !== 3 || q.checkout_mode !== 'CORE' || q.provider !== 'midtrans' || q.environment !== 'sandbox' || q.currency !== 'IDR' ||
      q.program_id !== r.programId || q.order_kind !== r.orderKind || q.tier_type !== r.tierType || !sameJson(q.module_ids,r.moduleIds) || q.channel_code !== r.method ||
      typeof q.quote_hash !== 'string' || !/^[a-f0-9]{64}$/.test(q.quote_hash) || !coreAmount(q.amount) || !coreAmount(q.gross_amount) ||
      typeof q.credit_amount !== 'number' || !Number.isSafeInteger(q.credit_amount) || q.credit_amount < 0 || q.gross_amount - q.credit_amount !== q.amount ||
      ['approval_id','config_identity','gateway_account_id','user_id','source'].some(key=>Object.hasOwn(q,key))) return coreUnavailable();
    return { success:true as const, quote:{ amount:q.amount,creditAmount:q.credit_amount,quoteHash:q.quote_hash,method:r.method } };
  } catch { return coreUnavailable(); }
}

/** The production caller must enforce getEnabledMidtransCoreMethods before any dispatch. */
export async function startMidtransCoreCheckout(input: unknown, deps: MidtransCoreDependencies = {}) {
  let ownedOrder: string | null = null;
  try {
    const r = coreSelection(input,true), s = await session(deps);
    ensure(!['admin','mentor'].includes(s.role));
    const config = (deps.config ?? getMidtransCheckoutConfig)(), configIdentity = midtransCoreConfigIdentity(config);
    const i = midtransRpcData(await s.client.rpc('create_midtrans_core_intent_v3',{
      ...coreArgs(r,config),p_request_key:r.requestKey,p_quote_hash:r.expectedQuoteHash,
    })) as Record<string, unknown>;
    if (!i || !uuid(i.order_id) || !coreAmount(i.amount) || i.channel_code !== r.method || typeof i.is_idempotent_replay !== 'boolean') return coreUnavailable();
    const orderId = i.order_id, amount = i.amount;
    await owner(s,orderId);
    ownedOrder = orderId;
    if (!i.is_idempotent_replay) {
      const service = (deps.serviceFactory ?? createAdminClient)();
      const merchantOrderId = 'mt3_'+orderId, expires = new Date((deps.now ?? Date.now)()+3600000).toISOString();
      const b = midtransRpcData(await service.rpc('prepare_midtrans_core_invoice_v3',{
        p_order_id:orderId,p_merchant_order_id:merchantOrderId,p_expires_at:expires,p_config_identity:configIdentity,
      })) as Record<string, unknown>;
      ensure(b && uuid(b.invoice_id) && typeof b.scope_hash === 'string' && /^[a-f0-9]{64}$/.test(b.scope_hash) &&
        b.order_id === orderId && b.user_id === s.userId && b.program_id === r.programId && b.channel_code === r.method && b.amount === amount &&
        b.merchant_order_id === merchantOrderId && b.config_identity === configIdentity && b.gateway_account_id === config.gatewayAccountId &&
        typeof b.created_now === 'boolean' && typeof b.expires_at === 'string' && Date.parse(b.expires_at) === Date.parse(expires));
      if (b.created_now) {
        const receipt = await (deps.charge ?? createBoundMidtransCoreCharge)(config,b,deps.signal,deps.now);
        const saved = midtransRpcData(await service.rpc('record_midtrans_core_charge_v3',{
          p_invoice_id:b.invoice_id,p_scope_hash:b.scope_hash,p_merchant_order_id:merchantOrderId,p_transaction_id:receipt.transactionId,
          p_response_digest:receipt.responseDigest,p_instructions:receipt.instructions,
        }));
        ensure(typeof saved === 'boolean');
      }
    }
    const payment = await readCorePayment(s.client,orderId);
    ensure(payment.programId === r.programId && payment.amount === amount && payment.method === r.method);
    return { success:true as const,payment };
  } catch { return ownedOrder ? {success:false as const,code:'MIDTRANS_CORE_CHECK_ORDER',orderId:ownedOrder} : coreUnavailable(); }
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
    const result=await reconcileMidtransInvoice(service,config,b,deps.inquire,deps.signal,{closure:true,now:deps.now});
    // Best effort and idempotent: also retries an order that was already paid earlier and is still waiting for placement.
    const waitingForClass=row.payment_state==='received'&&row.material_state==='available'&&row.class_state==='awaiting_placement'&&row.order_kind==='bundle';
    if((result.paymentRecorded&&result.outcome==='recorded')||waitingForClass)await tryAutoPlaceOrder(service,orderId,deps.signal);
    const current=await read(s.client,orderId as string);
    return {success:true as const,outcome:result.outcome,payment:await safePayment(s,current,!admin,deps)};
  } catch {return failure();}
}
/**
 * `cancel_pending` only for a consistent outstanding state: validated unpaid inquiry status pending/cancel/expire/
 * canonical not_found (never deny), and closure skipped or explicitly not_eligible/too_early. Any other reason,
 * error/malformed response, or a closed claim contradicted by the fresh projection is requires_review.
 */
function pendingEvidence(r:Awaited<ReturnType<typeof reconcileMidtransInvoice>>):boolean {
  if(!r.observedStatus||!['pending','cancel','expire','not_found'].includes(r.observedStatus))return false;
  const c=r.closure;if(!c)return false;
  return c.outcome==='skipped'||(c.outcome==='not_eligible'&&c.reason==='too_early');
}
export async function cancelMidtransCheckout(orderId:unknown,deps:MidtransDependencies={}) {
  try {
    ensure(uuid(orderId));const s=await session(deps);await owner(s,orderId as string);let row=await read(s.client,orderId as string);
    if(row.invoice_id!==null){
      const config=(deps.config??getMidtransCheckoutConfig)(),service=(deps.serviceFactory??createAdminClient)();
      const b=await binding(service,config,row,s.userId);
      const before={invoice_id:row.invoice_id,scope_hash:row.scope_hash,order_id:row.order_id};
      let requested=false;
      // Provider cancellation only for an outstanding awaiting invoice; never for received/needs_review/closed.
      if(row.payment_state==='awaiting'){
        try{if(await (deps.cancelCore??cancelMidtransCoreTransaction)(config,b)===true)requested=true;}catch{/* ACK only; inquire below */}
        // Token solely from the authenticated, validated stored projection; never caller-supplied. No retry.
        const token=row.instructions&&typeof row.instructions.snap_token==='string'?row.instructions.snap_token:null;
        if(token!==null){try{if(await (deps.cancelToken??cancelMidtransSnapToken)(config,token)===true)requested=true;}catch{/* ACK only */}}
      }
      // Always a fresh authenticated inquiry after any attempt, even when cancellation returned false/threw.
      let inquiry:Awaited<ReturnType<typeof reconcileMidtransInvoice>>|null=null;
      try{inquiry=await reconcileMidtransInvoice(service,config,b,deps.inquire,deps.signal,{closure:true,now:deps.now});}catch{inquiry=null;}
      row=await read(s.client,orderId as string);
      ensure(row.order_id===before.order_id&&row.invoice_id===before.invoice_id&&row.scope_hash===before.scope_hash);
      // Outcome solely from the current authoritative projection; ACKs and closure replay never prove closure.
      const unpaidInquiry=inquiry!==null&&inquiry.paymentRecorded===false&&inquiry.outcome==='unpaid';
      let outcome:'cancelled'|'cancel_pending'|'requires_review'='requires_review';
      if(row.payment_state==='closed'&&unpaidInquiry&&row.instructions===null&&!row.can_continue&&row.review_reason===null&&row.material_state!=='available')outcome='cancelled';
      else if(row.payment_state==='awaiting'&&requested&&unpaidInquiry&&row.review_reason===null&&pendingEvidence(inquiry!))outcome='cancel_pending';
      return {success:true as const,cancelled:outcome==='cancelled',outcome,payment:await safePayment(s,row,true,deps)};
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
/** Optional hook: tells the caller (webhook route) which order was paid for the first time. Never throws. */
function notifyPaid(deps: MidtransCoreDependencies, orderId: string) {
  try { deps.onPaymentRecorded?.(orderId); } catch { /* notification hook never affects payment processing */ }
}
function notifyPlacement(deps: MidtransCoreDependencies, orderId: unknown) {
  try { if (typeof orderId === 'string') deps.onPlacementCandidate?.(orderId); } catch { /* placement hook never affects payment processing */ }
}
/** Signature is entry authentication only. Callback state never reaches settlement. */
export async function processMidtransNotification(payload:unknown,deps:MidtransCoreDependencies={},deferClosure=false) {
  const config=(deps.config??getMidtransCheckoutConfig)();
  if(!verifyMidtransNotificationSignature(config,payload))return {status:400};
  const p=payload as Record<string,unknown>;
  const amount=parseMidtransIdr(p.gross_amount);
  if(deps.signal?.aborted)throw new Error('Deadline exceeded');
  const service=(deps.serviceFactory??createAdminClient)();
  if (typeof p.order_id === 'string' && p.order_id.startsWith('mt3_')) {
    const orderId = p.order_id.slice(4);
    if (!uuid(orderId) || !coreAmount(amount)) return {status:400};
    const core = await reconcileBoundCorePayment(service,config,orderId,deps,{callbackAmount:amount});
    if (core.outcome === 'paid' && core.replayed === false) notifyPaid(deps,orderId);
    if (core.outcome === 'paid') notifyPlacement(deps,orderId);
    return {status:200};
  }
  let query=service.from('payment_invoices').select('id').eq('merchant_order_id',p.order_id).eq('payment_method','midtrans').eq('contract_version',2).eq('gateway_account_id',config.gatewayAccountId).eq('merchant_code',config.merchantId).eq('environment','sandbox');
  if(deps.signal&&typeof query.abortSignal==='function')query=query.abortSignal(deps.signal);
  const invoice:any=midtransRpcData(await query.maybeSingle());ensure(invoice&&uuid(invoice.id));
  if(deps.signal?.aborted)throw new Error('Deadline exceeded');
  let bindingQuery=service.rpc('midtrans_invoice_binding_v2',{p_invoice_id:invoice.id});
  if(deps.signal&&typeof bindingQuery?.abortSignal==='function')bindingQuery=bindingQuery.abortSignal(deps.signal);
  const b=midtransConfiguredBinding(midtransRpcData(await bindingQuery),config,{invoice_id:invoice.id,merchant_order_id:p.order_id,amount});
  const result=await reconcileMidtransInvoice(service,config,b,deps.inquire,deps.signal,{closure:deferClosure?'deferred':false,now:deps.now});
  if(result.newlyRecordedOrderId)notifyPaid(deps,result.newlyRecordedOrderId);
  if(result.paymentRecorded&&result.outcome==='recorded')notifyPlacement(deps,(b as {order_id?:unknown}).order_id);
  return result.deferredClosure ? {status:200,deferredClosure:result.deferredClosure} : {status:200};
}
