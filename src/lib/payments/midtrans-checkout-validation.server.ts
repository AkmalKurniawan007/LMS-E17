import 'server-only';
import type { MidtransPaymentDTO, MidtransQuoteDTO } from './midtrans-checkout';

type Row = Record<string, any>;
const fail = (): never => { throw new Error('Invalid Midtrans canonical receipt'); };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash = /^[a-f0-9]{64}$/;
const reasons = 'legacy_ownership_unverified|financial_provenance_invalid|source_unavailable|source_reserved|scope_mismatch|account_configuration_changed|provider_identity_mismatch|provider_status_unknown|amount_mismatch|whole_session_closure_unproven|material_fulfillment_pending|placement_requires_review';
const material = 'available|unavailable|needs_review', classes = 'not_applicable|awaiting_placement|active|needs_review';
const common = {contract_version:'=2',invoice_id:'uuid',order_id:'uuid',scope_hash:'hash',gateway_account_id:'uuid',config_identity:'text'};
const identity = {contract_version:'=2',provider:'=midtrans',environment:'=sandbox',checkout_mode:'=SNAP'};
const quoteFields = {...identity,pricing_rule:'=verified-package-difference-v1',user_id:'uuid',program_id:'uuid',program_name:'text',order_kind:'modular|bundle',tier_type:'junior|expert|complete',tier_label:'text',module_ids:'ids',items:'items',gross_amount:'positive',credit_amount:'nonnegative',amount:'positive',currency:'=IDR',source:'source',quote_hash:'hash'};
const intentFields = {...quoteFields,scope_hash:'hash',order_id:'uuid',intent_id:'uuid',gateway_account_id:'uuid',config_identity:'text',activation_id:'uuid'};
const bindingFields = {...identity,invoice_id:'uuid',order_id:'uuid',user_id:'uuid',program_id:'uuid',gateway_account_id:'uuid',config_identity:'text',activation_id:'uuid',merchant_code:'text',merchant_order_id:'text',amount:'positive',currency:'=IDR',scope_hash:'hash',expires_at:'time',settlement_event_id:'uuid',outbox_event_id:'uuid',quote:'intent'};
const schemas: Record<string, Record<string,string>> = {
 result_request:{...common,outcome:'instructions|unknown',snap_token:'?text',redirect_url:'?text',diagnostic_code:'?text'},
 result_response:{contract_version:'=2',invoice_id:'uuid',order_id:'uuid',scope_hash:'hash',outcome:'instructions|unknown',replayed:'boolean'},
 observation_request:{...common,merchant_order_id:'text',merchant_code:'?text',environment:'=sandbox',amount:'positive',currency:'=IDR',transaction_id:'?text',transaction_status:'capture|settlement|pending|deny|cancel|expire|refund|partial_refund|authorize|not_found|unknown',fraud_status:'?accept|challenge|deny',payment_type:'?text',observed_at:'time',response_digest:'hash'},
 observation_response:{contract_version:'=2',observation_id:'uuid',invoice_id:'uuid',outcome:'unpaid|paid_candidate|needs_review',replayed:'boolean'},
 settlement_response:{...common,user_id:'uuid',program_id:'uuid',merchant_order_id:'text',transaction_id:'?text',amount:'positive',currency:'=IDR',environment:'=sandbox',payment_recorded:'boolean',material_state:material,class_state:classes,replayed:'boolean',settlement_event_id:'?uuid',outbox_event_id:'?uuid',review_reason:'?'+reasons},
 read_response:{contract_version:'=2',order_id:'uuid',program_id:'uuid',order_kind:'modular|bundle',tier_type:'junior|expert|complete',pricing_rule:'=verified-package-difference-v1',amount:'positive',gross_amount:'positive',credit_amount:'nonnegative',currency:'=IDR',source_order_id:'?uuid',scope_hash:'hash',quote_hash:'hash',invoice_id:'?uuid',instructions:'?instructions',payment_state:'awaiting|received|needs_review|closed',material_state:material,class_state:classes,can_continue:'boolean',can_reconcile:'boolean',review_reason:'?'+reasons},
 cancel_response:{contract_version:'=2',order_id:'uuid',scope_hash:'hash',cancelled:'boolean',outcome:'cancelled|requires_review',replayed:'boolean',invoice_id:'?uuid'},
 closure_request:{...common,observation_id:'uuid',merchant_order_id:'text',closure_kind:'=authenticated_snap_token_cancel_success',token_fingerprint:'hash',cancel_response_digest:'hash',cancelled_at:'time',core_observed_at:'time',closed_at:'time',response_digest:'hash'},
 closure_response:{contract_version:'=2',closure_id:'?uuid',invoice_id:'uuid',reservation_released:'boolean',outcome:'closed|requires_review',replayed:'boolean'},
 placement_response:{contract_version:'=2',placement_id:'uuid',order_id:'uuid',batch_id:'uuid',scope_hash:'hash',material_state:'=available',class_state:'=active',replayed:'boolean'},
};
function object(value: unknown): Row { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) fail(); return value as Row; }
function check(value: any, type: string): void {
 if(type.startsWith('?')) {if(value===null)return;type=type.slice(1);}
 if(type.startsWith('=')){if(value!==(type==='=2'?2:type.slice(1)))fail();return;}
 if(type.includes('|')){if(!type.split('|').includes(value))fail();return;}
 switch(type){
 case 'uuid':if(typeof value!=='string'||!uuid.test(value))fail();break;
 case 'hash':if(typeof value!=='string'||!hash.test(value))fail();break;
 case 'text':if(typeof value!=='string'||!value.length||value.length>4096||/[\x00-\x1f\x7f]/.test(value))fail();break;
 case 'boolean':if(typeof value!=='boolean')fail();break;
 case 'integer':if(!Number.isSafeInteger(value))fail();break;
 case 'positive':if(!Number.isSafeInteger(value)||value<=0)fail();break;
 case 'nonnegative':if(!Number.isSafeInteger(value)||value<0)fail();break;
 case 'time':{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(Date.parse(value)))fail();
  const s=value as string, calendar=s.slice(0,19)+'Z';
  if(new Date(calendar).toISOString().slice(0,19)!==s.slice(0,19)||Number(s.slice(11,13))>23||Number(s.slice(14,16))>59||Number(s.slice(17,19))>59)fail();break;
 }
 case 'ids':if(!Array.isArray(value)||value.length>50)fail();value.forEach((x:any,i:number)=>{check(x,'uuid');if(i&&value[i-1]>=x)fail();});break;
 case 'items':if(!Array.isArray(value)||value.length>50)fail();value.forEach((x:any)=>strict(x,{module_id:'uuid',program_id:'uuid',title:'text',price_idr:'nonnegative',sort_order:'integer'}));break;
 case 'source':object(value);if(Object.keys(value).length)strict(value,{source_evidence_id:'uuid',source_order_id:'uuid',source_settlement_id:'uuid',source_grant_id:'uuid',parent_chain_hash:'hash',credit_amount:'positive',source_tier:'expert|complete'});break;
 case 'intent':parseMidtransIntent(value,false);break;
 case 'binding':parseMidtransBinding(value);break;
 case 'instructions':strict(value,{snap_token:'text',redirect_url:'text'});validateMidtransInstructions(value.snap_token,value.redirect_url);break;
 default:fail();
 }
}
function strict(value: unknown, fields: Record<string,string>): Row {const r=object(value);if(Object.keys(r).length!==Object.keys(fields).length)fail();for(const [key,type] of Object.entries(fields)){if(!Object.hasOwn(r,key))fail();check(r[key],type);}return r;}
function expected(r:Row,e?:Row):void {if(e)for(const [k,v] of Object.entries(e)){if(Object.hasOwn(r,k)&&JSON.stringify(r[k])!==JSON.stringify(v))fail();}}
function price(r:Row):void {if(r.gross_amount-r.credit_amount!==r.amount||r.credit_amount>=r.gross_amount)fail();if('source_order_id'in r && (r.credit_amount>0)!==(r.source_order_id!==null))fail();}
function kind(r:Row):void {if(!((r.order_kind==='modular'&&r.tier_type==='junior')||(r.order_kind==='bundle'&&['expert','complete'].includes(r.tier_type))))fail();}
function quoteInvariants(r:Row):void {
 price(r);kind(r);
 if(r.credit_amount===0){if(Object.keys(r.source).length)fail();}else if(r.order_kind!=='bundle'||r.tier_type!=='complete'||r.source.source_tier!=='expert'||r.source.credit_amount!==r.credit_amount)fail();
 if(r.order_kind==='bundle'){if(r.module_ids.length||r.items.length)fail();}
 else {if(!r.module_ids.length||r.items.length!==r.module_ids.length||r.credit_amount!==0)fail();let sum=BigInt(0);r.items.forEach((x:Row,i:number)=>{if(x.module_id!==r.module_ids[i]||x.program_id!==r.program_id)fail();sum+=BigInt(x.price_idr);});if(sum!==BigInt(r.gross_amount))fail();}
}
export function parseMidtransQuote(value:unknown,e?:Row):Row {const r=strict(value,quoteFields);quoteInvariants(r);expected(r,e);return r;}
export function parseMidtransIntent(value:unknown,replay=true,e?:Row):Row {const r=strict(value,replay?{...intentFields,is_idempotent_replay:'boolean'}:intentFields);quoteInvariants(r);expected(r,e);return r;}
export function parseMidtransBinding(value:unknown,e?:Row):Row {const r=strict(value,bindingFields);expected(r.quote,r);expected(r,e);return r;}
export function parseMidtransPreparation(value:unknown,e?:Row):Row {const r=strict(value,{contract_version:'=2',created_now:'boolean',binding:'binding'});expected(r.binding,e);return r;}
const snapToken=/^[A-Za-z0-9_-]{1,256}$/;
const canonicalSnap=(token:string)=>`https://app.sandbox.midtrans.com/snap/v2/vtweb/${token}`;
export function validateMidtransInstructions(token:unknown,url:unknown):void {
 if(typeof token!=='string'||!snapToken.test(token)||typeof url!=='string'||url!==canonicalSnap(token))fail();
}
/**
 * Snap CREATE only: accept exactly the provider's legacy v2/vtweb form or the v4/redirection form for the SAME
 * token, and always answer with the canonical legacy form the DB RPC contract and presentation require.
 * Anything else (other host, path, query, hash, credentials, case, encoding, other token) returns null.
 */
export function canonicalMidtransSnapRedirect(token:unknown,url:unknown):string|null {
 if(typeof token!=='string'||!snapToken.test(token)||typeof url!=='string')return null;
 const canonical=canonicalSnap(token);
 return url===canonical||url===`https://app.sandbox.midtrans.com/snap/v4/redirection/${token}`?canonical:null;
}
export function parseMidtransIdr(value:unknown):number {
 if(typeof value!=='string'||!/^[1-9][0-9]*(?:\.00)?$/.test(value))fail();const n=BigInt((value as string).split('.')[0]);if(n>BigInt(Number.MAX_SAFE_INTEGER))fail();return Number(n);
}
export function classifyMidtransObservation(r:Row):'unpaid'|'paid_candidate'|'needs_review' {
 const card=r.payment_type==='credit_card';const supported=['bank_transfer','echannel','gopay','shopeepay','qris','cstore'].includes(r.payment_type);
 if(['settlement','capture'].includes(r.transaction_status))return r.transaction_id&&r.merchant_code&&((card&&r.fraud_status==='accept')||(supported&&r.transaction_status==='settlement'&&(r.fraud_status===null||r.fraud_status==='accept')))?'paid_candidate':'needs_review';
 if(['pending','deny','cancel','expire','not_found'].includes(r.transaction_status)&&(r.fraud_status===null||r.fraud_status==='accept'))return 'unpaid';return 'needs_review';
}
export function parseMidtransReceipt(name:string,value:unknown,b?:Row):Row {
 const fields=schemas[name];if(!fields)fail();const r=strict(value,fields);
 const expectedBinding=b?{...b}:undefined;
 if(expectedBinding&&name==='observation_request'&&r.merchant_code===null)delete expectedBinding.merchant_code;
 if(expectedBinding&&name==='settlement_response'&&!r.payment_recorded){delete expectedBinding.settlement_event_id;delete expectedBinding.outbox_event_id;}
 expected(r,expectedBinding);
 if(name==='result_request') {if(r.outcome==='instructions'){validateMidtransInstructions(r.snap_token,r.redirect_url);if(r.diagnostic_code!==null)fail();}else if(r.snap_token!==null||r.redirect_url!==null)fail();}
 if(name==='observation_request') {
  if(r.transaction_id!==null&&(r.transaction_id!==r.transaction_id.trim()||r.transaction_id.length>256))fail();
  if(Date.parse(r.observed_at)>Date.now()+60000)fail();
  if(['capture','settlement'].includes(r.transaction_status)&&!r.transaction_id)fail();if(r.transaction_status==='not_found'&&(r.transaction_id!==null||r.payment_type!==null||r.fraud_status!==null))fail();}
 if(name==='settlement_response') {
  if(r.payment_recorded){if(!r.transaction_id||!r.settlement_event_id||!r.outbox_event_id)fail();}
  if(b?.quote?.order_kind==='modular'&&r.class_state!=='not_applicable'&&!(r.class_state==='needs_review'&&r.payment_recorded&&r.material_state==='needs_review'&&r.review_reason!==null))fail();
  if(b?.quote?.order_kind==='bundle'&&r.class_state==='not_applicable')fail();
  if(r.class_state==='active'&&r.material_state!=='available')fail();
  if(!r.payment_recorded&&(r.transaction_id!==null||r.settlement_event_id!==null||r.outbox_event_id!==null||r.material_state==='available'||r.class_state==='active'))fail();
  if((r.material_state==='needs_review'||r.class_state==='needs_review')&&r.review_reason===null)fail();
 }
 if(name==='read_response') {
  price(r);kind(r);if(r.can_continue&&(r.payment_state!=='awaiting'||r.instructions===null||r.invoice_id===null||r.review_reason!==null))fail();
  if(r.instructions!==null&&(r.payment_state!=='awaiting'||r.invoice_id===null))fail();
  if(r.payment_state!=='received'&&(r.material_state==='available'||r.class_state==='active'))fail();
  if(r.order_kind==='modular'&&r.class_state!=='not_applicable'&&!(r.class_state==='needs_review'&&r.payment_state==='needs_review'&&r.material_state==='needs_review'&&r.review_reason!==null))fail();
  if(r.order_kind==='bundle'&&r.class_state==='not_applicable')fail();
  if(r.class_state==='active'&&r.material_state!=='available')fail();
  // SQL may return a historical placement needing review after normal material expiry,
  // without a financial review reason. Nullable is not omitted; retain other protections.
  const classOnlyReview=r.payment_state==='received'&&r.material_state!=='needs_review'&&r.class_state==='needs_review';
  if((r.material_state==='needs_review'||r.class_state==='needs_review'||r.payment_state==='needs_review')&&r.review_reason===null&&!classOnlyReview)fail();
  if(r.review_reason==='financial_provenance_invalid'&&(r.material_state==='available'||r.class_state==='active'))fail();
 }
 if(name==='cancel_response'&&r.cancelled!==(r.outcome==='cancelled'))fail();
 if(name==='closure_response'&&((r.outcome==='closed')!==(r.closure_id!==null)||(r.outcome==='requires_review'&&r.reservation_released)))fail();
 if(name==='closure_request'&&!(Date.parse(r.cancelled_at)<=Date.parse(r.closed_at)&&Date.parse(r.closed_at)<=Date.parse(r.core_observed_at)))fail();
 return r;
}
export const parseMidtransRead=(v:unknown,e?:Row)=>parseMidtransReceipt('read_response',v,e);
export const parseMidtransResult=(v:unknown,e?:Row)=>parseMidtransReceipt('result_response',v,e);
export const parseMidtransObservation=(v:unknown,e?:Row)=>parseMidtransReceipt('observation_request',v,e);
export const parseMidtransSettlement=(v:unknown,e?:Row)=>parseMidtransReceipt('settlement_response',v,e);
export const parseMidtransCancel=(v:unknown,e?:Row)=>parseMidtransReceipt('cancel_response',v,e);
export const parseMidtransClosure=(v:unknown,e?:Row)=>parseMidtransReceipt('closure_response',v,e);
export const parseMidtransPlacement=(v:unknown,e?:Row)=>parseMidtransReceipt('placement_response',v,e);
function pricing(r:Row){return {catalogAmount:r.gross_amount,creditAmount:r.credit_amount,ruleVersion:'verified-package-difference-v1' as const,sourceOrderId:r.source_order_id??r.source?.source_order_id??null};}
export function toMidtransPaymentDTO(value:unknown,viewer:{isOwner:boolean;clientKey:string}):MidtransPaymentDTO {
 const r=parseMidtransRead(value);const review=r.material_state==='needs_review'||r.class_state==='needs_review'||r.payment_state==='needs_review';
 if(viewer.isOwner&&r.instructions&&(typeof viewer.clientKey!=='string'||!/^(?:SB-)?Mid-client-[A-Za-z0-9_-]{1,242}$/.test(viewer.clientKey)))fail();
 return {contractVersion:2,provider:'midtrans',environment:'sandbox',orderId:r.order_id,programId:r.program_id,orderKind:r.order_kind,tierType:r.tier_type,amount:r.amount,currency:'IDR',pricing:pricing(r),paymentState:r.payment_state==='awaiting'?'awaiting_payment':r.payment_state,materialState:r.material_state==='available'&&r.payment_state==='received'?'available':'unavailable',placementState:r.order_kind==='modular'||r.class_state==='not_applicable'?'not_applicable':r.class_state==='active'&&!review?'active':'pending',canPay:viewer.isOwner&&r.can_continue&&!review,canReconcile:r.can_reconcile,instructions:viewer.isOwner&&r.instructions&&!review?{mode:'snap',token:r.instructions.snap_token,redirectUrl:r.instructions.redirect_url,clientKey:viewer.clientKey}:null,reviewReason:r.review_reason??(r.class_state==='needs_review'?'placement_requires_review':null)};
}
export function toMidtransQuoteDTO(value:unknown):MidtransQuoteDTO {const r=parseMidtransQuote(value);return {contractVersion:2,provider:'midtrans',environment:'sandbox',programId:r.program_id,programName:r.program_name,orderKind:r.order_kind,tierType:r.tier_type,tierLabel:r.tier_label,moduleIds:[...r.module_ids],items:r.items.map((x:Row)=>({moduleId:x.module_id,programId:x.program_id,title:x.title,priceIdr:x.price_idr,sortOrder:x.sort_order})),amount:r.amount,currency:'IDR',pricing:pricing(r),quoteHash:r.quote_hash,eligible:true,reviewReason:null};}
