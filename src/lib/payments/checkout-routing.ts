// Client-side presentation checks only. Server snapshots/RPCs own authority.
const obj = (v: any): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
// Legacy 'duitku*' payment_method stays canonical so it is quarantined, never treated as manual.
export function isCanonicalOrder(v:any):boolean {
 return obj(v)&&(v.intent_id!=null||v.scope_hash!=null||(typeof v.payment_method==='string'&&/^(duitku|midtrans)/.test(v.payment_method)));
}
// Any non-Midtrans canonical order (including legacy 'duitku*' rows; provider removed) is quarantined read-only.
export function canonicalPaymentProvider(v:any): 'midtrans' | 'quarantined' | null {
 if(!isCanonicalOrder(v))return null;
 if(v.payment_method==='midtrans')return 'midtrans';
 return 'quarantined';
}
