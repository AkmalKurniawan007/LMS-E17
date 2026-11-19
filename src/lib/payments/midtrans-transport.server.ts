import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { assertMidtransCheckoutConfig, type MidtransCheckoutConfig } from './midtrans-checkout-config.server';
import { parseMidtransBinding, parseMidtransPreparation, parseMidtransIdr, parseMidtransObservation, canonicalMidtransSnapRedirect } from './midtrans-checkout-validation.server';

const TIMEOUT_MS=5000, MAX_BYTES=65536;
/**
 * Sanitized Snap-create failure classes. Closed set: literals below plus `http_<3 digits>`.
 * Codes carry no token, URL, header, body, key or identifier. `expiry_invalid` is intentionally absent:
 * preflight expiry rejection happens before this guarded request and keeps its exact error unwrapped.
 */
const codes=new WeakMap<object,string>();
function faulty(message:string,code?:string):Error {const e=new Error(message);if(code)codes.set(e,code);return e;}
function httpCode(status:number):string {return /^\d{3}$/.test(String(status))?'http_'+status:'other';}
function instructionCode(token:unknown,url:unknown):string {
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(token))return 'instructions_token_invalid';
 if(typeof url!=='string')return 'instructions_redirect_other';
 const vtweb='https://app.sandbox.midtrans.com/snap/v2/vtweb/',redirection='https://app.sandbox.midtrans.com/snap/v4/redirection/';
 // A v2/vtweb prefix whose suffix IS the returned token is the only canonical create shape; any other
 // v2/vtweb or v4/redirection suffix is a plain mismatch, never the accepted token-exact form.
 if(url.startsWith(vtweb)&&/^[A-Za-z0-9_-]{1,256}$/.test(url.slice(vtweb.length))&&url.slice(vtweb.length)!==token)return 'instructions_redirect_v2_vtweb_mismatch';
 if(url.startsWith(redirection)&&/^[A-Za-z0-9_-]{1,256}$/.test(url.slice(redirection.length))&&url.slice(redirection.length)!==token)return 'instructions_redirect_v4_redirection';
 return 'instructions_redirect_other';
}
function createCode(error:unknown):string {
 if(error&&typeof error==='object'){
  const known=codes.get(error);if(known)return known;
  const name=(error as {name?:unknown}).name,message=(error as {message?:unknown}).message;
  if(name==='AbortError'||message==='Midtrans transport timeout')return 'timeout';
  if(message==='Trusted Midtrans Sandbox configuration required')return 'config_invalid';
  if(error instanceof SyntaxError)return 'invalid_json';
  const cause=(error as {cause?:{code?:unknown}}).cause;
  const causeCode=cause&&typeof cause==='object'?cause.code:undefined;
  // Narrowed fetch-failure shape only: an undici transport failure is a TypeError whose message is
  // 'fetch failed' (or which carries an errno/UND_ERR/ERR_* cause code). Other TypeErrors stay 'other'.
  if(error instanceof TypeError&&(message==='fetch failed'||typeof causeCode==='string'&&/^(?:E[A-Z]+|UND_ERR_[A-Z_]+|ERR_[A-Z_]+)$/.test(causeCode)))return 'network';
 }
 return 'other';
}
/** Exactly one line per failure, and only a closed-set code on it. */
function reportCreateFailure(error:unknown):void {
 const code=createCode(error);
 try{console.warn('MIDTRANS_DIAG create '+(/^[a-z0-9_]{1,48}$/.test(code)?code:'other'));}catch{}
}
/** Single invocation, no retries; deadline includes fetch and bounded streaming read. */
async function request(config:MidtransCheckoutConfig,url:string,method:'GET'|'POST',payload?:unknown):Promise<{status:number;data:any;digest:string}> {
 assertMidtransCheckoutConfig(config);
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
 const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();void reader?.cancel().catch(()=>{});reject(new Error('Midtrans transport timeout'));},TIMEOUT_MS);});
 const operation=async()=>{
  const response=await fetch(url,{method,redirect:'error',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Basic '+Buffer.from(config.serverKey+':').toString('base64')},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
  if(response.redirected||response.status>=300&&response.status<400)throw faulty('Midtrans redirect rejected','redirect_rejected');
  if(response.url&&response.url!==url)throw faulty('Midtrans response URL mismatch','url_mismatch');
  const length=response.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BYTES))throw faulty('Midtrans body too large','body_too_large');
  if(!response.body)throw faulty('Midtrans body missing','other');reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
  for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>MAX_BYTES){void reader.cancel().catch(()=>{});throw faulty('Midtrans body too large','body_too_large');}chunks.push(part.value);}
  const bytes=Buffer.concat(chunks);
  // Invalid UTF-8 (TextDecoder fatal) is a JSON-body failure, not a transport failure. The original error
  // object is rethrown unchanged (same class/message/code), so inquireMidtransTransaction callers observe
  // exactly the same error as before; only the diagnostic tag differs.
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch(error){codes.set(error as object,'invalid_json');throw error;}
  const data=JSON.parse(text);if(!data||typeof data!=='object'||Array.isArray(data))throw faulty('Midtrans JSON object required','invalid_json');
  return {status:response.status,data,digest:createHash('sha256').update(bytes).digest('hex')};
 };
 try{return await Promise.race([operation(),deadline]);}finally{clearTimeout(timer!);controller.abort();}
}
function bound(config:MidtransCheckoutConfig,value:unknown){assertMidtransCheckoutConfig(config);return parseMidtransBinding(value,{gateway_account_id:config.gatewayAccountId,config_identity:config.configIdentity,merchant_code:config.merchantId,environment:config.environment});}
export async function createBoundSnapTransaction(config:MidtransCheckoutConfig,value:unknown):Promise<{token:string;redirect_url:string}> {
 assertMidtransCheckoutConfig(config);const prepared=parseMidtransPreparation(value);const b=bound(config,prepared.binding);if(!prepared.created_now)throw new Error('Replay cannot dispatch');
 const start=Math.floor(Date.now()/1000)*1000,remaining=Date.parse(b.expires_at)-Date.now();const duration=Math.floor((Date.parse(b.expires_at)-start)/60000);
 if(remaining<300000||remaining>86400000||duration<5||duration>1440)throw new Error('Invalid absolute Snap expiry');
 const startTime=new Date(start+7*3600000).toISOString().slice(0,19).replace('T',' ')+' +0700';
 const payload={transaction_details:{order_id:b.merchant_order_id,gross_amount:b.amount},enabled_payments:['credit_card','bca_va','bni_va','bri_va','permata_va','echannel','gopay','shopeepay','qris','indomaret','alfamart'],credit_card:{secure:true},expiry:{start_time:startTime,unit:'minutes',duration}};
 try {
  const r=await request(config,config.snapUrl,'POST',payload);
  if(r.status!==201)throw faulty('Unexpected create status',httpCode(r.status));
  // The legacy v2/vtweb form and the v4/redirection form are accepted for the same token; callers persist the
  // canonical legacy form, so the DB RPC contract and presentation stay unchanged.
  const redirect=canonicalMidtransSnapRedirect(r.data.token,r.data.redirect_url);
  if(redirect===null)throw faulty('Invalid Midtrans canonical receipt',instructionCode(r.data.token,r.data.redirect_url));
  return {token:r.data.token,redirect_url:redirect};
 }
 catch (error) {reportCreateFailure(error);throw new Error('Midtrans create outcome unknown; do not redispatch');}
}
export function verifyMidtransNotificationSignature(config:MidtransCheckoutConfig,payload:unknown):boolean {
 assertMidtransCheckoutConfig(config);return verifyRawSignature(config.signatureSecretKey,payload);
}
export function verifyRawSignature(serverKey:string,payload:unknown):boolean {
 if(!serverKey||!payload||typeof payload!=='object')return false;const p=payload as Record<string,unknown>;
 if(!['order_id','status_code','gross_amount'].every(k=>typeof p[k]==='string'&&(p[k] as string).length>0&&(p[k] as string).length<=256)||typeof p.signature_key!=='string'||!/^[a-f0-9]{128}$/.test(p.signature_key))return false;
 const digest=createHash('sha512').update((p.order_id as string)+(p.status_code as string)+(p.gross_amount as string)+serverKey).digest();return timingSafeEqual(digest,Buffer.from(p.signature_key,'hex'));
}
/** Merchant order lookup only. DANA/BI SNAP candidate inquiry deliberately unsupported. */
export async function inquireMidtransTransaction(config:MidtransCheckoutConfig,identity:unknown){
 const b=bound(config,identity);const r=await request(config,`${config.coreApiUrl}/${encodeURIComponent(b.merchant_order_id)}/status`,'GET');const p=r.data;
 const base={contract_version:2,invoice_id:b.invoice_id,order_id:b.order_id,scope_hash:b.scope_hash,gateway_account_id:b.gateway_account_id,config_identity:b.config_identity,merchant_order_id:b.merchant_order_id,merchant_code:config.merchantId,environment:'sandbox',amount:b.amount,currency:'IDR',observed_at:new Date().toISOString(),response_digest:r.digest};
 if((r.status===404||r.status===200)&&p.status_code==='404'){
  if(('order_id'in p&&p.order_id!==b.merchant_order_id)||('gross_amount'in p&&parseMidtransIdr(p.gross_amount)!==b.amount)||('currency'in p&&p.currency!=='IDR')||('merchant_id'in p&&p.merchant_id!==config.merchantId)||['transaction_id','transaction_status','fraud_status','payment_type'].some(k=>k in p))throw new Error('Contradictory Midtrans not found');
  return parseMidtransObservation({...base,transaction_id:null,transaction_status:'not_found',fraud_status:null,payment_type:null},b);
 }
 if(r.status!==200||!['200','201','202','407'].includes(p.status_code))throw new Error('Invalid authenticated Midtrans status');
 if(p.order_id!==b.merchant_order_id||parseMidtransIdr(p.gross_amount)!==b.amount||('currency'in p&&p.currency!=='IDR')||('merchant_id'in p&&p.merchant_id!==config.merchantId))throw new Error('Midtrans identity mismatch');
 if(typeof p.transaction_status!=='string'||!p.transaction_status||typeof p.payment_type!=='string'||!p.payment_type)throw new Error('Missing Midtrans state');
 if('fraud_status'in p&&!['accept','challenge','deny'].includes(p.fraud_status))throw new Error('Invalid fraud state');
 if('transaction_id'in p&&(typeof p.transaction_id!=='string'||!p.transaction_id))throw new Error('Invalid transaction ID');
 const known=['capture','settlement','pending','deny','cancel','expire','refund','partial_refund','authorize'];const state=known.includes(p.transaction_status)?p.transaction_status:'unknown';
 if(['capture','settlement'].includes(state)&&(p.status_code!=='200'||!p.transaction_id))throw new Error('Contradictory paid status');
 return parseMidtransObservation({...base,transaction_id:p.transaction_id??null,transaction_status:state,fraud_status:p.fraud_status??null,payment_type:p.payment_type},b);
}
