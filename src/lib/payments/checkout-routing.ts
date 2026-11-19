// Client-side presentation checks only. Server snapshots/RPCs own authority.
import type { GatewayPaymentDTO, GatewayReadinessResult } from './duitku-checkout';
const obj = (v: any): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const uuid = (v: any): v is string => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const clean = (v: any, max=8192): v is string => typeof v === 'string' && v.length>0 && v.length<=max && v===v.trim() && !/[\u0000-\u001f\u007f]/.test(v);
const amount = (v: any): v is number => typeof v==='number' && Number.isSafeInteger(v) && v>0;
const VA=['BC','M2','VA','I1','B1','BT','A1','AG','NC','BR','S1','DM','BV'];
const QR=['SP','NQ','SQ'];
const channelType=(v:any)=>VA.includes(v)?'va':QR.includes(v)?'qris':null;
export function isCanonicalOrder(v:any):boolean {
 return obj(v)&&(v.intent_id!=null||v.scope_hash!=null||(typeof v.payment_method==='string'&&/^(duitku|midtrans)/.test(v.payment_method)));
}
export function canonicalPaymentProvider(v:any): 'midtrans' | 'duitku' | 'quarantined' | null {
 if(!isCanonicalOrder(v))return null;
 if(v.payment_method==='midtrans')return 'midtrans';
 if(typeof v.payment_method==='string'&&['duitku','duitku_sandbox','duitku_production'].includes(v.payment_method))return 'duitku';
 return 'quarantined';
}
export function isGatewayReadiness(v:any):v is Extract<GatewayReadinessResult,{success:true}> {
 if(!obj(v)||v.success!==true||typeof v.ready!=='boolean'||!Array.isArray(v.supportedOrderKinds)||v.supportedOrderKinds.length!==1||v.supportedOrderKinds[0]!=='modular'||!Array.isArray(v.accounts)||(v.ready?v.accounts.length===0:v.accounts.length!==0))return false;
 const ids=new Set();
 return v.accounts.every((a:any)=>{
  if(!obj(a)||!uuid(a.id)||ids.has(a.id)||!Array.isArray(a.channels)||a.channels.length===0)return false;ids.add(a.id);
  const codes=new Set();return a.channels.every((c:any)=>{if(!obj(c)||codes.has(c.code)||!channelType(c.code)||channelType(c.code)!==c.type)return false;codes.add(c.code);return true;});
 });
}
export function isGatewayPayment(v:any,orderId?:string):v is GatewayPaymentDTO {
 if(!obj(v)||!uuid(v.orderId)||(orderId!==undefined&&v.orderId!==orderId)||!uuid(v.programId)||!clean(v.programName)||!amount(v.amount)||v.currency!=='IDR'||!channelType(v.channelCode))return false;
 if(!((v.orderKind==='modular'&&v.tierType==='junior')||(v.orderKind==='bundle'&&['expert','complete'].includes(v.tierType))))return false;
 if(!['pending','paid','needs_review','cancelled','expired','rejected'].includes(v.orderStatus)||!['prepared','pending','unknown','paid','failed','expired','cancelled','needs_review','not_prepared'].includes(v.paymentStatus)||!['pending','fulfilled','needs_review'].includes(v.fulfillmentStatus))return false;
 if(!Array.isArray(v.items)||(v.orderKind==='modular'?(v.items.length<1||v.items.length>50):v.items.length!==0))return false;
 const ids=new Set();let total=0;
 for(const i of v.items){if(!obj(i)||!uuid(i.moduleId)||ids.has(i.moduleId)||!clean(i.title)||!amount(i.priceIdr))return false;ids.add(i.moduleId);total+=i.priceIdr;}
 if(v.orderKind==='modular'&&(!Number.isSafeInteger(total)||total!==v.amount))return false;
 if(v.invoiceId===null){if(v.paymentStatus!=='not_prepared'||v.expiresAt!==null)return false;}
 else if(!uuid(v.invoiceId)||typeof v.expiresAt!=='string'||!Number.isFinite(Date.parse(v.expiresAt)))return false;
 if(!obj(v.instructions)||Object.keys(v.instructions).some(k=>!['paymentUrl','vaNumber','qrString'].includes(k)))return false;
 if(Object.keys(v.instructions).length>0&&(v.paymentStatus!=='pending'||v.orderStatus!=='pending'))return false;
 const i=v.instructions;
 if(i.paymentUrl!==undefined){if(!clean(i.paymentUrl,2048))return false;try{const u=new URL(i.paymentUrl);if(u.username||u.password||!['https://sandbox.duitku.com','https://passport.duitku.com'].includes(u.origin))return false;}catch{return false;}}
 if(i.vaNumber!==undefined&&(channelType(v.channelCode)!=='va'||typeof i.vaNumber!=='string'||!/^\d{1,128}$/.test(i.vaNumber)))return false;
 if(i.qrString!==undefined&&(channelType(v.channelCode)!=='qris'||!clean(i.qrString,8192)))return false;
 return true;
}
