import 'server-only';
import { validatePaymentInvoiceV1Row } from './duitku-fulfillment.server';
import { validateProviderPaymentUrl, KNOWN_VA_CODES, KNOWN_QRIS_CODES } from './duitku.server';
import type { GatewayPaymentDTO, GatewayPaymentInstructions } from './duitku-checkout';

export function ensure(value: unknown): asserts value { if (!value) throw new Error('Invalid checkout boundary'); }
export function record(v: any): v is Record<string, any> { return !!v && typeof v === 'object' && !Array.isArray(v); }
export const uuid = (v: any): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export const hash = (v: any): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export const money = (v: any): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
export const text = (v: any, max = 8192): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && v === v.trim() && !/[\u0000-\u001f\u007f]/.test(v);
export const date = (v: any): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
// JS Date truncates PostgreSQL microseconds. Retain the extra three digits when
// comparing the original immutable JSONB expiry to a native timestamptz row.
function instant(v: any): string {
 ensure(date(v)); const fraction = v.match(/\.(\d+)(?:Z|[+-])/i)?.[1] ?? '';
 ensure(fraction.length <= 6); return Date.parse(v) + ':' + fraction.padEnd(6, '0').slice(3);
}
export function channel(v: any): 'va' | 'qris' | null { return KNOWN_VA_CODES.includes(v) ? 'va' : KNOWN_QRIS_CODES.includes(v) ? 'qris' : null; }
export function receipt(r: any): any { ensure(record(r) && r.error === null && Object.hasOwn(r, 'data')); return r.data; }
export const ORDER_COLUMNS = 'id,user_id,program_id,program_name,tier_label,order_kind,tier_type,amount,status,payment_method,intent_id,scope_hash';
export const INTENT_COLUMNS = 'id,user_id,program_id,order_kind,tier_type,item_module_ids,expected_order_id,gateway_account_id,merchant_code,environment,payment_method,channel_code,allowed_channels_snapshot,scope_hash,amount,currency,status';
export const ITEM_COLUMNS = 'id,order_id,module_id,program_id,title,price_idr,sort_order';
export const INVOICE_COLUMNS = 'contract_version,id,order_id,user_id,program_id,merchant_order_id,merchant_code,environment,currency,amount,provider_reference,channel_code,scope_hash,order_kind,tier_type,gateway_account_id,expires_at,settlement_event_id,outbox_event_id,payment_method,attempt_count,status,fulfillment_status,payment_recorded,payment_recorded_at,review_reason,payment_url,va_number,qr_string';
export const BINDING_KEYS = ['contract_version','id','order_id','user_id','program_id','merchant_order_id','merchant_code','environment','currency','amount','channel_code','scope_hash','order_kind','tier_type','gateway_account_id','expires_at','settlement_event_id','outbox_event_id'];
const orderStates = ['pending','paid','needs_review','cancelled','expired','rejected'];
const invoiceStates = ['prepared','pending','unknown','paid','failed','expired','cancelled','needs_review'];
export interface Snapshot { order: any; intent: any; items: any[]; invoice: any | null }
export function checkItems(items: any, order: any, persisted: boolean) {
 ensure(Array.isArray(items));
 ensure(order.order_kind === 'modular' ? items.length >= 1 && items.length <= 50 : items.length === 0);
 const seen = new Set(); let total = 0;
 for (const x of items) {
  ensure(record(x) && uuid(x.module_id) && !seen.has(x.module_id) && x.program_id === order.program_id && text(x.title, 8192) && money(x.price_idr) && Number.isSafeInteger(x.sort_order) && x.sort_order >= 0);
  if (persisted) ensure(uuid(x.id) && x.order_id === order.id);
  seen.add(x.module_id); total += x.price_idr;
 }
 if (order.order_kind === 'modular') ensure(Number.isSafeInteger(total) && total === order.amount);
}
export function checkOrder(o: any, orderId: string, owner: string | null) {
 ensure(record(o) && o.id === orderId && uuid(o.user_id) && (owner === null || o.user_id === owner) && uuid(o.program_id) && uuid(o.intent_id) && hash(o.scope_hash) && money(o.amount) && text(o.program_name) && text(o.tier_label) && o.payment_method === 'duitku' && orderStates.includes(o.status));
 ensure((o.order_kind === 'modular' && o.tier_type === 'junior') || (o.order_kind === 'bundle' && ['expert','complete'].includes(o.tier_type)));
}
export function checkIntent(i: any, o: any, items: any[]) {
 ensure(record(i) && i.id === o.intent_id && i.expected_order_id === o.id && i.user_id === o.user_id && i.program_id === o.program_id && i.order_kind === o.order_kind && i.tier_type === o.tier_type && i.amount === o.amount && i.currency === 'IDR' && i.scope_hash === o.scope_hash && i.payment_method === 'duitku');
 ensure(uuid(i.gateway_account_id) && text(i.merchant_code, 50) && ['sandbox','production'].includes(i.environment) && channel(i.channel_code) && ['created','invoice_prepared','completed','cancelled','expired'].includes(i.status));
 ensure(Array.isArray(i.allowed_channels_snapshot) && i.allowed_channels_snapshot.length > 0 && new Set(i.allowed_channels_snapshot).size === i.allowed_channels_snapshot.length && i.allowed_channels_snapshot.every((x: any) => channel(x)) && i.allowed_channels_snapshot.includes(i.channel_code));
 ensure(Array.isArray(i.item_module_ids) && new Set(i.item_module_ids).size === i.item_module_ids.length && i.item_module_ids.length === items.length && i.item_module_ids.every((id: any) => items.some(x => x.module_id === id)));
}
export function checkInstructions(v: any): GatewayPaymentInstructions {
 const result: GatewayPaymentInstructions = {};
 if (v.payment_url !== null && v.payment_url !== undefined) { ensure(text(v.payment_url, 2048) && validateProviderPaymentUrl(v.payment_url, v.environment)); result.paymentUrl = v.payment_url; }
 if (v.va_number !== null && v.va_number !== undefined) { ensure(typeof v.va_number === 'string' && /^\d{1,128}$/.test(v.va_number) && channel(v.channel_code) === 'va'); result.vaNumber = v.va_number; }
 if (v.qr_string !== null && v.qr_string !== undefined) { ensure(text(v.qr_string, 8192) && channel(v.channel_code) === 'qris'); result.qrString = v.qr_string; }
 return result;
}
export function checkInvoice(v: any, s: Snapshot) {
 ensure(record(v) && validatePaymentInvoiceV1Row(v).ok);
 const o=s.order, i=s.intent;
 for (const k of ['user_id','program_id','order_kind','tier_type','scope_hash','amount']) ensure(v[k] === o[k]);
 for (const k of ['gateway_account_id','merchant_code','environment','channel_code','currency']) ensure(v[k] === i[k]);
 ensure(v.order_id === o.id && uuid(v.id) && uuid(v.settlement_event_id) && uuid(v.outbox_event_id) && v.settlement_event_id !== v.outbox_event_id && date(v.expires_at) && v.payment_method === 'duitku' && v.attempt_count === 1 && invoiceStates.includes(v.status) && typeof v.payment_recorded === 'boolean');
 ensure(v.provider_reference === null || text(v.provider_reference, 256));
 if (v.payment_recorded) ensure(v.status === 'paid' && date(v.payment_recorded_at) && ['fulfilled','needs_review'].includes(v.fulfillment_status) && (v.fulfillment_status === 'needs_review' ? text(v.review_reason) : v.review_reason === null));
 else ensure(v.status !== 'paid' && v.payment_recorded_at === null && v.fulfillment_status === 'pending');
 checkInstructions(v);
}
export async function snapshot(client: any, orderId: string, owner: string | null): Promise<Snapshot> {
 let oq=client.from('checkout_orders').select(ORDER_COLUMNS).eq('id',orderId); if(owner !== null) oq=oq.eq('user_id',owner);
 const order=receipt(await oq.maybeSingle()); checkOrder(order,orderId,owner);
 let iq=client.from('checkout_intents').select(INTENT_COLUMNS).eq('id',order.intent_id); if(owner !== null) iq=iq.eq('user_id',owner);
 const intent=receipt(await iq.maybeSingle());
 const items=receipt(await client.from('checkout_order_items').select(ITEM_COLUMNS).eq('order_id',orderId).order('module_id'));
 checkItems(items,order,true); checkIntent(intent,order,items);
 let vq=client.from('payment_invoices').select(INVOICE_COLUMNS).eq('order_id',orderId); if(owner !== null) vq=vq.eq('user_id',owner);
 const invoice=receipt(await vq.maybeSingle()); const s={order,intent,items,invoice};
 if(invoice !== null) checkInvoice(invoice,s);
 // These reads are NOT a JS transaction. Fail closed on a torn snapshot rather
 // than reporting contradictory paid/unpaid state during a concurrent SQL commit.
 if(invoice?.payment_recorded===true){
  ensure(order.status===(invoice.fulfillment_status==='needs_review'?'needs_review':'paid'));
  if(invoice.fulfillment_status==='fulfilled')ensure(intent.status==='completed');
 }else ensure(!['paid','needs_review'].includes(order.status)&&intent.status!=='completed');
 return s;
}
export function checkBinding(b: any, v: any) {
 ensure(record(b) && Object.keys(b).length === BINDING_KEYS.length && BINDING_KEYS.every(k=>Object.hasOwn(b,k)));
 for (const k of BINDING_KEYS) ensure(k === 'expires_at' ? date(b[k]) && instant(b[k]) === instant(v[k]) : b[k] === v[k]);
}
export function sameBinding(a: any,b: any) { for(const k of BINDING_KEYS) ensure(k === 'expires_at' ? instant(a[k]) === instant(b[k]) : a[k] === b[k]); }
export function payment(s: Snapshot, now: number): GatewayPaymentDTO {
 const {order:o,invoice:v}=s; let instructions: GatewayPaymentInstructions={};
 if(v && v.status==='pending' && !v.payment_recorded && o.status==='pending' && Date.parse(v.expires_at)>now) {
  instructions=checkInstructions(v); ensure(channel(v.channel_code)==='va' ? !!instructions.vaNumber : !!(instructions.qrString || instructions.paymentUrl));
 }
 return {orderId:o.id,invoiceId:v?.id??null,orderKind:o.order_kind,tierType:o.tier_type,programId:o.program_id,programName:o.program_name,items:s.items.map(x=>({moduleId:x.module_id,title:x.title,priceIdr:x.price_idr})),amount:o.amount,currency:'IDR',orderStatus:o.status,paymentStatus:v?.status??'not_prepared',fulfillmentStatus:v?.fulfillment_status??'pending',expiresAt:v?.expires_at??null,channelCode:s.intent.channel_code,instructions};
}
