import 'server-only';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { createInvoice, checkTransactionStatus, validateTrustedUrl, type DuitkuAdapterConfig } from './duitku.server';
import { fulfillDuitkuOrder } from './duitku-fulfillment.server';
import { getDuitkuCheckoutConfig } from './duitku-checkout-config.server';
import { validateCreateGatewayCheckoutInput, type CreateGatewayCheckoutResult, type GatewayReadinessResult, type GetGatewayPaymentResult, type ReconcileGatewayPaymentResult, type CancelGatewayCheckoutResult } from './duitku-checkout';
import { ensure, record, uuid, text, date, channel, receipt, snapshot, checkItems, checkInvoice, checkBinding, sameBinding, payment, type Snapshot } from './duitku-checkout-validation.server';

export interface DuitkuCheckoutDeps {
 supabaseClient?: any; adminClient?: any; config?: DuitkuAdapterConfig;
 env?: Record<string,string|undefined>; now?:()=>Date;
 createInvoiceFn?:typeof createInvoice; checkTransactionStatusFn?:typeof checkTransactionStatus;
 fulfillOrderFn?:typeof fulfillDuitkuOrder;
}
const MESSAGE='Pembayaran belum dapat diverifikasi. Periksa pesanan yang sama; jangan membuat pembayaran baru.';
const failed=(code:string)=>({success:false as const,code,error:MESSAGE});
const clock=(d?:DuitkuCheckoutDeps)=>{const n=(d?.now?.()??new Date()).getTime();ensure(Number.isFinite(n));return n;};
const service=(d?:DuitkuCheckoutDeps)=>d?.adminClient??createAdminClient();
async function identity(d?:DuitkuCheckoutDeps, admin=false) {
 const client=d?.supabaseClient??await createClient();
 const a=receipt(await client.auth.getUser()); ensure(record(a)&&record(a.user)&&uuid(a.user.id));
 if(admin){const p=receipt(await client.from('users').select('id,role').eq('id',a.user.id).maybeSingle());ensure(record(p)&&p.id===a.user.id&&p.role==='admin');}
 return {client,user:a.user};
}
function config(d?:DuitkuCheckoutDeps): DuitkuAdapterConfig {
 const result=d?.config?{ok:true,config:d.config}:getDuitkuCheckoutConfig(d?.env);ensure(result.ok);
 const c=(result as {config:DuitkuAdapterConfig}).config;
 ensure(text(c.merchantCode,50)&&text(c.apiKey,4096)&&['sandbox','production'].includes(c.environment??'')&&(c.environment!=='production'||c.allowProduction===true));
 ensure(validateTrustedUrl(c.callbackUrl).ok&&validateTrustedUrl(c.returnUrl).ok&&Number.isSafeInteger(c.expiryPeriodMinutes)&&c.expiryPeriodMinutes!>=2&&c.expiryPeriodMinutes!<=1440);
 ensure(record(c.allowedChannels)&&Object.keys(c.allowedChannels).length>0&&Object.entries(c.allowedChannels).every(([k,v])=>channel(k)===v));return c;
}
function bindConfig(s:Snapshot,c:DuitkuAdapterConfig){ensure(s.intent.merchant_code===c.merchantCode&&s.intent.environment===c.environment&&c.allowedChannels[s.intent.channel_code]===channel(s.intent.channel_code));}
async function readiness(admin:any,c:DuitkuAdapterConfig,now:number) {
 const r=receipt(await admin.rpc('get_checkout_gateway_readiness_v1'));
 ensure(record(r)&&r.contract_version===1&&typeof r.ready==='boolean'&&Array.isArray(r.supported_order_kinds)&&r.supported_order_kinds.length===1&&r.supported_order_kinds[0]==='modular'&&Array.isArray(r.accounts));
 ensure(r.ready ? r.accounts.length>0 : r.accounts.length===0);
 const ids=new Set();
 for(const a of r.accounts){ensure(record(a)&&uuid(a.gateway_account_id)&&!ids.has(a.gateway_account_id)&&uuid(a.activation_id)&&text(a.merchant_code,50)&&['sandbox','production'].includes(a.environment)&&date(a.approval_expires_at)&&Date.parse(a.approval_expires_at)>now);
  ensure(Array.isArray(a.allowed_channels)&&a.allowed_channels.length>0&&new Set(a.allowed_channels).size===a.allowed_channels.length&&a.allowed_channels.every((x:any)=>channel(x)));ids.add(a.gateway_account_id);
 }
 return r.accounts.filter((a:any)=>a.merchant_code===c.merchantCode&&a.environment===c.environment).map((a:any)=>({...a,allowed_channels:a.allowed_channels.filter((x:any)=>c.allowedChannels[x]===channel(x))})).filter((a:any)=>a.allowed_channels.length>0);
}
export async function getGatewayReadiness(d?:DuitkuCheckoutDeps):Promise<GatewayReadinessResult>{
 try{await identity(d);const c=config(d),accounts=await readiness(service(d),c,clock(d));return {success:true,ready:accounts.length>0,supportedOrderKinds:['modular'],accounts:accounts.map((a:any)=>({id:a.gateway_account_id,channels:a.allowed_channels.map((code:string)=>({code,type:channel(code)!}))}))};}
 catch{return failed('READINESS_UNAVAILABLE');}
}
function creation(r:any,input:any,buyer:string){
 ensure(record(r)&&typeof r.is_idempotent_replay==='boolean'&&uuid(r.order_id)&&uuid(r.intent_id)&&r.user_id===buyer&&r.program_id===input.programId&&r.order_kind===input.orderKind&&r.tier_type===input.tierType&&r.currency==='IDR'&&typeof r.amount==='number'&&Number.isSafeInteger(r.amount)&&r.amount>0&&typeof r.scope_hash==='string'&&/^[a-f0-9]{64}$/.test(r.scope_hash)&&['pending','paid','needs_review','cancelled','expired'].includes(r.status));
 checkItems(r.items,{...r,id:r.order_id},false);ensure(r.items.length===input.moduleIds.length&&input.moduleIds.every((id:string)=>r.items.some((x:any)=>x.module_id===id)));
}
function matchCreation(s:Snapshot,r:any,input:any){
 ensure(s.order.id===r.order_id&&s.intent.id===r.intent_id&&s.intent.gateway_account_id===input.gatewayAccountId&&s.intent.channel_code===input.channelCode);
 for(const k of ['user_id','program_id','order_kind','tier_type','amount','scope_hash'])ensure(s.order[k]===r[k]);
 ensure(s.items.length===r.items.length&&s.items.every(x=>r.items.some((y:any)=>['module_id','program_id','title','price_idr','sort_order'].every(k=>x[k]===y[k]))));
}
function output(s:Snapshot,d?:DuitkuCheckoutDeps):CreateGatewayCheckoutResult {
 const p=payment(s,clock(d));
 if(p.paymentStatus==='pending'&&p.orderStatus==='pending'&&Object.keys(p.instructions).length>0)return {success:true,outcome:'pending',orderId:p.orderId,payment:p};
 return {...failed('ATTEMPT_UNCERTAIN'),outcome:'unknown',orderId:p.orderId};
}
async function markUnknown(admin:any,v:any,b:any){
 // Best effort to preserve uncertainty; no success ACK or reference accepted here.
 try{await admin.rpc('record_duitku_invoice_result_v1',{p_invoice_id:v.id,p_binding:b,p_provider_reference:null,p_status:'unknown',p_instructions:{}});}catch{/* Unknown remains unknown, never redispatch. */}
}
export async function createGatewayCheckout(input:unknown,d?:DuitkuCheckoutDeps):Promise<CreateGatewayCheckoutResult>{
 let dispatched=false,verifiedOrder:string|undefined;
 try{
  const parsed=validateCreateGatewayCheckoutInput(input);if(!parsed.ok)return {...failed('INVALID_INPUT'),outcome:'rejected'};
  const x=parsed.data,{client,user}=await identity(d),c=config(d),admin=service(d);
  ensure(text(user.email,255)&&user.email.includes('@'));
  const profile=receipt(await client.from('users').select('id,full_name').eq('id',user.id).maybeSingle());ensure(record(profile)&&profile.id===user.id&&text(profile.full_name));
  const active=await readiness(admin,c,clock(d));ensure(active.some((a:any)=>a.gateway_account_id===x.gatewayAccountId&&a.allowed_channels.includes(x.channelCode)));
  dispatched=true;
  const raw=await client.rpc('create_checkout_intent_v1',{p_program_id:x.programId,p_order_kind:x.orderKind,p_tier_type:x.tierType,p_module_ids:x.moduleIds,p_payment_method:'duitku',p_channel_code:x.channelCode,p_idempotency_key:x.requestKey,p_gateway_account_id:x.gatewayAccountId});
  if(record(raw)&&raw.data===null&&record(raw.error)){
   if(['42883','PGRST202'].includes(raw.error.code))return {...failed('BACKEND_REQUIRED'),outcome:'not_started'};
   if(/^(22|23)[0-9A-Z]{3}$/.test(raw.error.code)||['P0001','42501'].includes(raw.error.code))return {...failed('ORDER_REJECTED'),outcome:'rejected'};
  }
  const r=receipt(raw);creation(r,x,user.id);
  const s=await snapshot(client,r.order_id,user.id);matchCreation(s,r,x);bindConfig(s,c);verifiedOrder=s.order.id;
  if(s.invoice)return output(s,d); // Existing attempt never authorizes createInvoice, even prepared/NULL ref.
  ensure(s.order.status==='pending'&&s.intent.status==='created');
  const expiresAt=new Date(clock(d)+c.expiryPeriodMinutes!*60000).toISOString();
  const merchantOrderId='E17_'+s.order.id.replace(/-/g,'');
  const v=receipt(await admin.rpc('prepare_duitku_invoice_v1',{p_order_id:s.order.id,p_merchant_order_id:merchantOrderId,p_channel_code:x.channelCode,p_gateway_account_id:x.gatewayAccountId,p_expires_at:expiresAt}));
  ensure(record(v)&&typeof v.created_now==='boolean');checkInvoice(v,s);checkBinding(v.binding,v);
  ensure(v.merchant_order_id===merchantOrderId&&Date.parse(v.expires_at)===Date.parse(expiresAt));
  if(!v.created_now)return output(await snapshot(client,s.order.id,user.id),d);
  ensure(v.status==='prepared'&&!v.payment_recorded&&v.provider_reference===null);
  // Re-read exact persisted attempt and readiness immediately before transport. No retry after gaps.
  const fresh=await snapshot(client,s.order.id,user.id);ensure(fresh.invoice!==null);sameBinding(fresh.invoice,v);
  ensure(fresh.invoice.status==='prepared'&&!fresh.invoice.payment_recorded&&fresh.order.status==='pending');
  const recheck=await readiness(admin,c,clock(d));ensure(recheck.some((a:any)=>a.gateway_account_id===x.gatewayAccountId&&a.allowed_channels.includes(x.channelCode)));
  const remaining=Math.floor((Date.parse(v.expires_at)-clock(d))/60000);ensure(remaining>=1&&remaining<=1440);
  let provider:any;
  try{provider=await(d?.createInvoiceFn??createInvoice)(c,{merchantOrderId:v.merchant_order_id,paymentAmount:v.amount,paymentMethod:v.channel_code,productDetails:s.order.program_name.slice(0,255),email:user.email,customerVaName:profile.full_name.slice(0,20),expiryPeriodMinutes:remaining,itemDetails:s.items.map(i=>({name:i.title,price:i.price_idr,quantity:1}))});}
  catch{await markUnknown(admin,v,v.binding);throw Error('Unknown provider transport');}
  let resultDispatched=false;
  try{
   ensure(record(provider)&&provider.success===true&&provider.statusCode==='00'&&provider.merchantCode===v.merchant_code&&provider.merchantOrderId===v.merchant_order_id&&provider.amount===v.amount&&provider.paymentMethod===v.channel_code&&provider.channelType===channel(v.channel_code)&&text(provider.reference,256));
   const candidate={...v,payment_url:provider.paymentUrl??null,va_number:provider.vaNumber??null,qr_string:provider.qrString??null,status:'pending',provider_reference:provider.reference};
   const instructions=payment({...s,invoice:candidate},clock(d)).instructions;
   ensure(Object.keys(instructions).length>0);
   const dto:Record<string,string>={};if(instructions.paymentUrl)dto.payment_url=instructions.paymentUrl;if(instructions.vaNumber)dto.va_number=instructions.vaNumber;if(instructions.qrString)dto.qr_string=instructions.qrString;
   resultDispatched=true;
   const ack=receipt(await admin.rpc('record_duitku_invoice_result_v1',{p_invoice_id:v.id,p_binding:v.binding,p_provider_reference:provider.reference,p_status:'pending',p_instructions:dto}));
   ensure(record(ack)&&typeof ack.ignored_terminal_result==='boolean');checkInvoice(ack,s);checkBinding(ack.binding,ack);sameBinding(ack,v);
   if(ack.ignored_terminal_result)ensure(['paid','cancelled','expired','needs_review','failed'].includes(ack.status));
   else{ensure(ack.status==='pending'&&ack.provider_reference===provider.reference);for(const k of ['payment_url','va_number','qr_string'])ensure((ack[k]??null)===(dto[k]??null));}
   const actual=await snapshot(client,s.order.id,user.id);ensure(actual.invoice!==null);sameBinding(actual.invoice,v);
   ensure(actual.invoice.provider_reference===provider.reference);
   // A terminal callback can win the race; this is a payment-state report, not access authorization.
   if(ack.ignored_terminal_result&&actual.invoice.payment_recorded){ensure(actual.invoice.provider_reference===provider.reference);const p=payment(actual,clock(d));return {success:true,outcome:p.fulfillmentStatus==='needs_review'?'requires_review':'recorded',orderId:s.order.id,payment:p};}
   return output(actual,d);
  }catch{ // A lost result ACK must NOT be downgraded/overwritten or automatically retried.
   if(!resultDispatched)await markUnknown(admin,v,v.binding);
   throw Error('Uncertain invoice result');
  }
 }catch{return {...failed(dispatched?'CHECKOUT_UNCERTAIN':'CHECKOUT_UNAVAILABLE'),outcome:dispatched?'unknown':'not_started',...(verifiedOrder?{orderId:verifiedOrder}:{})};}
}
export async function getGatewayPayment(orderId:unknown,d?:DuitkuCheckoutDeps):Promise<GetGatewayPaymentResult>{
 try{ensure(uuid(orderId));const {client,user}=await identity(d);return {success:true,payment:payment(await snapshot(client,orderId,user.id),clock(d))};}
 catch{return failed('PAYMENT_UNAVAILABLE');}
}
async function reconcile(orderId:unknown,d:DuitkuCheckoutDeps|undefined,adminOnly:boolean):Promise<ReconcileGatewayPaymentResult>{
 try{
  ensure(uuid(orderId));const {client,user}=await identity(d,adminOnly),admin=service(d);
  const s=await snapshot(adminOnly?admin:client,orderId,adminOnly?null:user.id);ensure(s.invoice!==null);const v=s.invoice,c=config(d);bindConfig(s,c);
  const r=await(d?.checkTransactionStatusFn??checkTransactionStatus)(c,{merchantOrderId:v.merchant_order_id,expectedReference:v.provider_reference??undefined,expectedAmount:v.amount});
  ensure(record(r)&&r.success===true&&typeof r.isPaid==='boolean'&&r.merchantOrderId===v.merchant_order_id&&r.amount===v.amount&&text(r.reference,256)&&(v.provider_reference===null||r.reference===v.provider_reference));
  if(r.isPaid===false&&r.status==='PENDING'&&r.statusCode==='01')return {success:true,payment:payment(s,clock(d)),outcome:'pending'};
  ensure(r.isPaid===true&&r.status==='SUCCESS'&&r.statusCode==='00');
  const ack=await(d?.fulfillOrderFn??fulfillDuitkuOrder)(v,r.reference,{adminClient:admin});
  ensure(ack.success===true&&ack.orderId===s.order.id&&ack.invoiceId===v.id&&['fulfilled','already_paid','needs_review'].includes(ack.outcome));
  const actual=await snapshot(adminOnly?admin:client,orderId,adminOnly?null:user.id);ensure(actual.invoice!==null);sameBinding(actual.invoice,v);
  ensure(actual.invoice.payment_recorded===true&&actual.invoice.provider_reference===r.reference&&actual.invoice.fulfillment_status===(ack.outcome==='needs_review'?'needs_review':'fulfilled'));
  ensure(actual.order.status===(ack.outcome==='needs_review'?'needs_review':'paid'));
  return {success:true,payment:payment(actual,clock(d)),outcome:ack.outcome};
 }catch{return failed('RECONCILIATION_UNCERTAIN');}
}
export async function reconcileGatewayPayment(orderId:unknown,d?:DuitkuCheckoutDeps){return reconcile(orderId,d,false);}
export async function reconcileGatewayPaymentAsAdmin(orderId:unknown,d?:DuitkuCheckoutDeps){return reconcile(orderId,d,true);}
export async function cancelGatewayCheckout(orderId:unknown,d?:DuitkuCheckoutDeps):Promise<CancelGatewayCheckoutResult>{
 try{
  ensure(uuid(orderId));const {client,user}=await identity(d);const s=await snapshot(client,orderId,user.id);
  const r=receipt(await client.rpc('cancel_checkout_intent_v1',{p_order_id:orderId,p_expected_scope_hash:s.order.scope_hash}));
  ensure(record(r)&&r.contract_version===1&&r.order_id===orderId&&r.user_id===user.id&&r.intent_id===s.intent.id&&r.scope_hash===s.order.scope_hash&&typeof r.cancelled==='boolean'&&typeof r.replayed==='boolean'&&(r.invoice_id===null||uuid(r.invoice_id)));
  const actual=await snapshot(client,orderId,user.id);
  ensure(r.invoice_id===(actual.invoice?.id??null));
  if(r.cancelled)ensure(r.outcome==='cancelled'&&r.invoice_id===null&&s.invoice===null&&actual.order.status==='cancelled'&&actual.intent.status==='cancelled');
  else ensure(r.outcome==='requires_review'&&r.replayed===false);
  return {success:true,orderId,cancelled:r.cancelled,outcome:r.outcome,replayed:r.replayed,invoiceId:r.invoice_id};
 }catch{return failed('CANCELLATION_UNCERTAIN');}
}
