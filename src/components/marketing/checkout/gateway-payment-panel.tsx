"use client";

import * as React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Link } from '@/i18n/routing';
import { reconcileGatewayPaymentAction } from '@/app/[locale]/(marketing)/checkout/actions';
import { isGatewayPayment } from '@/lib/payments/checkout-routing';
import type { GatewayPaymentDTO } from '@/lib/payments/duitku-checkout';

export function GatewayPaymentPanel({orderId, initialPayment}:{orderId:string;initialPayment:unknown}) {
 const [payment,setPayment]=React.useState<GatewayPaymentDTO|null>(()=>isGatewayPayment(initialPayment,orderId)?initialPayment:null);
 const [busy,setBusy]=React.useState(false);
 const [warning,setWarning]=React.useState('');
 const [hideInstructions,setHideInstructions]=React.useState(false);
 const [now,setNow]=React.useState(()=>Date.now());
 const [copied,setCopied]=React.useState(false);
 const deadline=payment?.paymentStatus==='pending'&&payment.orderStatus==='pending'&&payment.expiresAt!==null?Date.parse(payment.expiresAt):null;
 const token=React.useMemo(()=>({id:orderId}),[orderId]);
 const active=React.useRef<typeof token|null>(null);
 const inFlight=React.useRef(new Set<string>());
 React.useLayoutEffect(()=>{
  active.current=token;
  setPayment(isGatewayPayment(initialPayment,orderId)?initialPayment:null);
  setWarning('');setHideInstructions(false);setBusy(false);setCopied(false);
  return()=>{if(active.current===token)active.current=null;};
 },[token,initialPayment,orderId]);
 React.useEffect(()=>{
  let disposed=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const refresh=()=>{
   if(disposed)return;
   const instant=Date.now();setNow(instant);
   if(timer!==undefined)clearTimeout(timer);
   if(deadline!==null&&deadline>instant)timer=setTimeout(refresh,Math.min(deadline-instant,2_147_483_647));
  };
  const visible=()=>{if(document.visibilityState!=='hidden')refresh();};
  refresh();
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',visible);
  return()=>{disposed=true;if(timer!==undefined)clearTimeout(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visible);};
 },[token,deadline]);
 // Current-time event guards still apply if a background browser throttles timers.
 function canUseInstructionsNow(){return active.current===token&&!inFlight.current.has(orderId)&&deadline!==null&&Date.now()<deadline;}
 async function copyVa(){
  if(!payment?.instructions.vaNumber||!canUseInstructionsNow()){setNow(Date.now());return;}
  try{
   await navigator.clipboard.writeText(payment.instructions.vaNumber);
   if(canUseInstructionsNow())setCopied(true);
  }catch{if(active.current===token)setWarning('Nomor VA belum dapat disalin. Gunakan nomor pada invoice yang sama; jangan membuat tagihan baru.');}
 }
 async function reconcile(){
  if(active.current!==token||inFlight.current.has(orderId)||!payment)return;
  inFlight.current.add(orderId);setBusy(true);setWarning('');
  try{
   const result=await reconcileGatewayPaymentAction(orderId);
   if(active.current!==token)return;
   if(result?.success!==true||!isGatewayPayment(result.payment,orderId)||result.payment.programId!==payment.programId||result.payment.amount!==payment.amount||result.payment.channelCode!==payment.channelCode||JSON.stringify(result.payment.items)!==JSON.stringify(payment.items)){
    setWarning('Status pembayaran belum dapat dipastikan. Jangan membayar ulang atau membuat tagihan baru; periksa invoice yang sama atau hubungi admin.');setHideInstructions(true);return;
   }
   setPayment(result.payment);setHideInstructions(false);
  }catch{
   if(active.current===token){setWarning('Status pembayaran belum dapat dipastikan. Jangan membayar ulang; hubungi admin bila tetap belum jelas.');setHideInstructions(true);}
  }finally{
   inFlight.current.delete(orderId);
   if(active.current===token)setBusy(false);
  }
 }
 if(!isGatewayPayment(payment,orderId))return <section className="bg-white rounded-xl border p-6 space-y-3"><h2 className="font-bold">Invoice belum dapat diverifikasi</h2><p>Jangan mengirim transfer manual atau membuat tagihan baru. Periksa daftar pesanan atau hubungi admin.</p><Link href="/pembeli/kelas-saya" className="underline">Periksa Daftar Pesanan</Link></section>;
 const review=payment.fulfillmentStatus==='needs_review'||payment.paymentStatus==='needs_review'||payment.orderStatus==='needs_review';
 const uncertain=['unknown','prepared','not_prepared'].includes(payment.paymentStatus);
 const unexpired=payment.expiresAt!==null&&Date.parse(payment.expiresAt)>now;
 const showInstructions=!busy&&!hideInstructions&&payment.paymentStatus==='pending'&&payment.orderStatus==='pending'&&unexpired;
 return <section className="max-w-xl mx-auto bg-white rounded-xl border border-slate-200 p-6 space-y-5">
  <div><h1 className="text-xl font-bold">Pembayaran Duitku</h1><p>{payment.programName}</p><p className="font-semibold">Rp {payment.amount.toLocaleString('id-ID')}</p></div>
  <ul>{payment.items.map(i=><li key={i.moduleId}>{i.title} — Rp {i.priceIdr.toLocaleString('id-ID')}</li>)}</ul>
  <div role="status" className="bg-slate-50 rounded p-4">
   {review?<p>Pembayaran atau penerbitan akses memerlukan peninjauan admin. Jangan membayar ulang; akses hanya mengikuti hak yang sudah diterbitkan.</p>
    :payment.paymentStatus==='paid'?<p>Pembayaran tercatat. Status penerbitan akses: {payment.fulfillmentStatus==='fulfilled'?'selesai untuk item pesanan ini':'masih diproses'}. Periksa Kelas Saya untuk akses yang benar-benar tersedia.</p>
    :uncertain?<p>Tagihan belum dapat dipastikan. Jangan membuat pembayaran kedua; periksa pembayaran pada pesanan yang sama atau hubungi admin.</p>
    :payment.paymentStatus==='pending'&&!unexpired?<p>Batas waktu tagihan telah lewat. Jangan membayar atau membuat invoice baru; periksa pembayaran terlebih dahulu.</p>
    :payment.paymentStatus==='pending'?<p>Menunggu pembayaran. Jika sudah membayar, jangan membayar ulang; gunakan Periksa Pembayaran.</p>
    :<p>Tagihan tidak aktif ({payment.paymentStatus}). Periksa pembayaran atau hubungi admin sebelum membuat pesanan lain.</p>}
  </div>
  {warning&&<p role="alert" className="text-amber-900 bg-amber-50 p-3 rounded">{warning}</p>}
  {showInstructions&&<div className="space-y-3 border rounded p-4">
   <p>Kanal: {payment.channelCode}</p>
   {payment.instructions.vaNumber&&<div><span>Nomor Virtual Account</span><p className="font-mono font-bold text-lg break-all">{payment.instructions.vaNumber}</p><button type="button" onClick={copyVa} className="underline">{copied?'Nomor VA Tersalin':'Salin Nomor VA'}</button></div>}
   {payment.instructions.qrString&&<div><p>QRIS</p><QRCodeSVG value={payment.instructions.qrString} size={200} title="QRIS tagihan Duitku"/></div>}
   {payment.instructions.paymentUrl&&<a href={payment.instructions.paymentUrl} target="_blank" rel="noopener noreferrer" onClick={e=>{if(!canUseInstructionsNow()){e.preventDefault();setNow(Date.now());}}} className="inline-block underline">Buka halaman pembayaran Duitku</a>}
   <p className="text-sm">Batas waktu tagihan di server: {new Date(payment.expiresAt!).toLocaleString('id-ID')}. Ikuti batas Duitku bila lebih awal. Gunakan hanya sebelum batas waktu dan hanya jika belum membayar.</p>
  </div>}
  <button type="button" disabled={busy} onClick={reconcile} className="w-full bg-sky-700 text-white rounded p-3 disabled:opacity-50">{busy?'Memeriksa…':'Periksa Pembayaran'}</button>
  <p className="text-xs text-slate-500">Membuka halaman atau kembali dari gateway bukan bukti pembayaran. Tidak ada tagihan baru yang dibuat oleh pemeriksaan status.</p>
  <Link href="/pembeli/kelas-saya" className="underline">Periksa Kelas Saya / Daftar Pesanan</Link>
 </section>;
}
