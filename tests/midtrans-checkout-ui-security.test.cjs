// Offline actual-source behavior. No DB/provider/browser operations.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const original=fs.readFileSync(path.join(__dirname,'marketing-checkout-reliability.test.cjs'),'utf8');
const prefix=original.slice(0,original.indexOf('for(const n of [1,50])'));
const {harness,nodes,text,id,USER,PROGRAM,ORDER,OTHER}=new Function('require','__dirname',prefix+'\nreturn {harness,nodes,text,id,USER,PROGRAM,ORDER,OTHER};')(require,__dirname);
const renderSnap=(h,props)=>h.render('src/components/marketing/checkout/MidtransPaymentPanel.tsx',props,'MidtransPaymentPanel');
const {load,fixture}=require('./midtrans-task4-fixtures.cjs');
const placement=load('src/lib/payments/bundle-placement.server.ts',{'@/utils/supabase/server':{createClient:async()=>{throw Error('No DB in availability tests');}},'./midtrans-checkout.server':{getAdminMidtransPayment:async()=>{throw Error('No read in availability tests');}}});
const now=new Date('2026-11-13T17:01:00Z');
const batch={id:OTHER,program_id:PROGRAM,status:'akan_datang',start_date:'2026-01-01',end_date:'2026-11-14',timezone:'WIB'};
for(const patch of [{},{status:'berjalan'},{start_date:'2027-01-01',end_date:null},{end_date:null},{timezone:'WITA'},{timezone:'WIT'},{timezone:'Asia/Jakarta'}])test('batch availability permits open mapped schedule '+JSON.stringify(patch),()=>{assert.equal(placement.eligiblePlacementBatch({...batch,...patch},PROGRAM,now),true);});
for(const patch of [{status:null},{status:'berlangsung'},{status:'selesai'},{status:'cancelled'},{timezone:null},{timezone:'UTC'},{start_date:null},{start_date:'2026-02-31'},{start_date:'infinity'},{end_date:'2026-11-13'},{end_date:'2025-01-01'},{program_id:ORDER}])test('batch availability rejects invalid or closed schedule '+JSON.stringify(patch),()=>{assert.equal(placement.eligiblePlacementBatch({...batch,...patch},PROGRAM,now),false);});
function placementHarness(options={}) {
 const events=[],f=fixture();
 const read={...f.read,payment_state:'received',material_state:'available'};
 const client={auth:{getUser:async()=>({data:{user:{id:USER}},error:null})},from(table){events.push('from:'+table);const filters={};const q={select:()=>q,eq:(k,v)=>{filters[k]=v;return q;},maybeSingle:async()=>({error:null,data:table==='users'?{id:USER,role:options.role??'admin'}:table==='marketing_programs'?{id:PROGRAM,lms_program_id:PROGRAM}:table==='batches'?{...batch,start_date:'2020-01-01',end_date:null,...options.batch}:null})};return q;},rpc:async(name,args)=>{events.push(name);if(name==='get_midtrans_checkout_v2')return {data:read,error:null};assert.equal(name,'admin_place_checkout_bundle_v2');assert.deepEqual(args,{p_order_id:ORDER,p_batch_id:OTHER,p_expected_scope_hash:read.scope_hash});return {error:null,data:{contract_version:2,placement_id:id(88),order_id:options.badReceipt?USER:ORDER,batch_id:OTHER,scope_hash:read.scope_hash,material_state:'available',class_state:'active',replayed:false}};}};
 const api=load('src/lib/payments/bundle-placement.server.ts',{'@/utils/supabase/server':{createClient:async()=>client},'./midtrans-checkout.server':{getAdminMidtransPayment:async()=>{events.push('fresh');return {success:true,payment:{...payment,placementState:'active'}};}}});return {api,events};
}
test('placement validates fresh admin before order/batch reads, no service writes',async()=>{const h=placementHarness({role:'siswa'});assert.equal((await h.api.placeCheckoutBundle({orderId:ORDER,batchId:OTHER})).success,false);assert.deepEqual(h.events,['from:users']);});
for(const patch of [{program_id:USER},{status:'selesai'},{timezone:null},{start_date:null}])test('placement rejects invalid actual selected batch before RPC '+JSON.stringify(patch),async()=>{const h=placementHarness({batch:patch});assert.equal((await h.api.placeCheckoutBundle({orderId:ORDER,batchId:OTHER})).success,false);assert.equal(h.events.includes('admin_place_checkout_bundle_v2'),false);});
test('placement explicit batch uses session RPC exact scope then fresh DTO',async()=>{const h=placementHarness();assert.equal((await h.api.placeCheckoutBundle({orderId:ORDER,batchId:OTHER})).success,true);assert.deepEqual(h.events.slice(-2),['admin_place_checkout_bundle_v2','fresh']);});
test('placement malformed receipt never claims active',async()=>{const h=placementHarness({badReceipt:true});assert.equal((await h.api.placeCheckoutBundle({orderId:ORDER,batchId:OTHER})).success,false);assert.equal(h.events.includes('fresh'),false);});
test('placement missing explicit batch cannot default',async()=>{const h=placementHarness();assert.equal((await h.api.placeCheckoutBundle({orderId:ORDER})).success,false);assert.deepEqual(h.events,[]);});
const payment={contractVersion:2,provider:'midtrans',environment:'sandbox',orderId:ORDER,programId:PROGRAM,orderKind:'bundle',tierType:'expert',amount:200000,currency:'IDR',pricing:{catalogAmount:500000,creditAmount:300000,ruleVersion:'verified-package-difference-v1',sourceOrderId:OTHER},paymentState:'received',materialState:'available',placementState:'pending',canPay:false,canReconcile:true,instructions:null,reviewReason:null};
const quote={contractVersion:2,provider:'midtrans',environment:'sandbox',programId:PROGRAM,programName:'Program P',orderKind:'bundle',tierType:'expert',tierLabel:'Expert',moduleIds:[],items:[],amount:200000,currency:'IDR',pricing:payment.pricing,quoteHash:'a'.repeat(64),eligible:true,reviewReason:null};
async function checkoutReady(h){h.render();await h.settle();h.render();await h.settle();return h.render();}
test('actual checkout consumes canonical quote consent and stable key, ambiguous ACK holds double clicks',async()=>{
 const h=harness({query:'program=p&tier=expert',midtransQuote:{success:true,quote}});let tree=await checkoutReady(h);
 nodes(tree).find(n=>n.type==='input'&&n.props.value==='midtrans').props.onChange();h.render();await h.settle();tree=h.render();
 const consent=nodes(tree).find(n=>n.type==='input'&&n.props.type==='checkbox');assert.ok(consent);consent.props.onChange({target:{checked:true}});tree=h.render();
 const button=nodes(tree).find(n=>n.props['data-gateway-submit']!==undefined);assert.equal(button.props.disabled,false);await button.props.onClick();await button.props.onClick();tree=h.render();
 const starts=h.calls.filter(c=>c[0]==='midtrans-create');assert.equal(starts.length,1);assert.deepEqual({...starts[0][1],requestKey:'key'},{programId:PROGRAM,orderKind:'bundle',tierType:'expert',moduleIds:[],expectedQuoteHash:quote.quoteHash,requestKey:'key'});assert.ok(starts[0][1].requestKey.length>=16);assert.equal(h.nav.length,0);assert.match(text(tree),/belum dapat dipastikan/);assert.equal(nodes(tree).find(n=>n.props['data-gateway-submit']!==undefined).props.disabled,true);
});
test('checkout offers only the enabled native methods, locks quoted total and never goes to Snap',async()=>{
 const h=harness({query:'program=p&tier=expert',coreEnabled:['qris','bni_va'],coreQuote:{success:true,quote:{method:'qris',amount:210000,creditAmount:0,quoteHash:'a'.repeat(64)}},coreCreate:{success:true,payment:{...coreOwnerStub}}});
 let tree=await checkoutReady(h);
 const methods=nodes(tree).filter(x=>x.type==='input'&&x.props.name==='paymentMethodType');
 assert.deepEqual(methods.map(x=>x.props.value),['manual_transfer','qris','bni_va']);
 assert.equal(methods.filter(x=>x.props.checked).map(x=>x.props.value).join(','),'manual_transfer');
 assert.equal(h.calls.filter(c=>c[0]==='core-create').length,0);
 methods.find(x=>x.props.value==='qris').props.onChange();h.render();await h.settle();tree=h.render();
 const buy=nodes(tree).find(x=>x.props['data-gateway-submit']===true);
 assert.equal(buy.props.disabled,false);assert.match(text(buy),/QRIS.*210000/);
 await buy.props.onClick();await buy.props.onClick();
 assert.equal(h.calls.filter(c=>c[0]==='core-create').length,1);
 assert.equal(h.calls.filter(c=>c[0]==='midtrans-create').length,0);
 assert.deepEqual(h.nav,[`/pembeli/payment/${ORDER}`]);
});
const coreOwnerStub={orderId:ORDER,programId:PROGRAM,method:'qris',amount:210000};
test('checkout offers QRIS for all e-wallets and Virtual Account, never a separate GoPay choice',async()=>{
 const h=harness({query:'program=p&tier=expert',coreEnabled:['qris','bni_va','gopay']});
 const tree=await checkoutReady(h);
 const methods=nodes(tree).filter(x=>x.type==='input'&&x.props.name==='paymentMethodType').map(x=>x.props.value);
 assert.deepEqual(methods,['manual_transfer','qris','bni_va']);
 assert.match(text(tree),/GoPay, DANA, OVO, ShopeePay/);
});
test('unverified automatic checkout offers no fake channel menu or payable CTA',async()=>{
 const h=harness({query:'program=p&tier=expert'});let tree=await checkoutReady(h);
 assert.doesNotMatch(text(tree),/QRIS \/ VA|ShopeePay/i);
 nodes(tree).find(n=>n.type==='input'&&n.props.value==='midtrans').props.onChange();h.render();await h.settle();tree=h.render();
 const checkout=nodes(tree).find(n=>n.props['data-gateway-submit']===true);
 assert.equal(checkout.props.disabled,true);
 assert.match(text(checkout),/Pembayaran otomatis belum siap/);
 assert.match(text(tree),/Harga belum terverifikasi/);
 assert.equal(h.calls.some(c=>c[0]==='midtrans-create'),false);
});
for(const clientKey of ['SB-Mid-client-test','Mid-client-test'])test('actual panel uses validated Sandbox redirect only, never SDK callback payment authority '+clientKey,async()=>{
 const instructions={mode:'snap',token:'test-token',redirectUrl:'https://app.sandbox.midtrans.com/snap/v2/vtweb/test-token',clientKey};
 const pending={...payment,paymentState:'awaiting_payment',canPay:true,materialState:'unavailable',instructions};
 const h=harness();renderSnap(h,{payment:pending});await h.settle();let tree=renderSnap(h,{payment:pending});assert.equal(nodes(tree).filter(n=>n.type==='a'&&n.props.href===instructions.redirectUrl).length,1);assert.equal(h.calls.filter(c=>c[0]==='midtrans-reconcile').length,0);
 for(const bad of ['https://app.midtrans.com/snap/v2/vtweb/test-token','https://evil.example/snap/v2/vtweb/test-token','https://app.sandbox.midtrans.com/snap/v2/vtweb/other','javascript:alert(1)']){tree=renderSnap(h,{payment:{...pending,instructions:{...instructions,redirectUrl:bad}}});assert.equal(nodes(tree).filter(n=>n.type==='a'&&n.props.href===bad).length,0);}
});
test('actual received panel distinguishes material access from placement, never another charge',async()=>{const h=harness();renderSnap(h,{payment});await h.settle();const tree=renderSnap(h,{payment,order:{id:ORDER,status:'paid',amount:200000}});assert.match(text(tree),/Pembayaran diterima · materi tersedia · menunggu penempatan kelas/);assert.equal(nodes(tree).filter(n=>n.type==='button'&&/Bayar/.test(text(n))).length,0);assert.doesNotMatch(text(tree),/Akses telah diaktifkan|seluruh.*aktif/i);});
test('actual received withheld materials never says active or offers payment',async()=>{const h=harness();renderSnap(h,{payment});await h.settle();const tree=renderSnap(h,{payment:{...payment,materialState:'unavailable',reviewReason:'financial_provenance_invalid'},order:{id:ORDER,status:'paid',amount:200000}});assert.match(text(tree),/Pembayaran diterima/);assert.match(text(tree),/materi belum tersedia/i);assert.doesNotMatch(text(tree),/sudah aktif|Bayar via/);});
const ownerPaymentPage='src/app/[locale]/(marketing)/pembeli/payment/[orderId]/page.tsx';
const coreOwnerView={orderId:ORDER,programId:PROGRAM,amount:200000,status:'pending'};
const coreOrder=(core)=>({id:ORDER,program_id:PROGRAM,payment_method:'midtrans',intent_id:OTHER,status:core.status,amount:core.amount,midtransCorePayment:core});
async function renderCoreOrder(h){h.render(ownerPaymentPage,{params:{orderId:ORDER}});await h.settle();return h.render(ownerPaymentPage,{params:{orderId:ORDER}});}
for (const method of ['qris','bni_va','gopay']) test('buyer order renders only native instructions for '+method,async()=>{
 const qrUrl='https://api.sandbox.midtrans.com/v2/'+method+'/'+OTHER+'/qr-code';
 const instructions=method==='bni_va'?{method,vaNumber:'0000000000001234'}:method==='qris'?{method,qrUrl}:{method,qrUrl,appUrl:'gojek://gopay/merchanttransfer?tref=synthetic'};
 const h=harness({order:coreOrder({...coreOwnerView,method,instructions})});
 const tree=await renderCoreOrder(h);
 assert.match(text(tree),/Menunggu pembayaran/);
 assert.match(text(tree),/Sandbox/);
 assert.equal(nodes(tree).some(n=>n.type==='input'&&n.props.type==='file'),false);
 assert.doesNotMatch(text(tree),/Snap|Batalkan Pesanan Ini/);
 if(method==='bni_va'){
  assert.match(text(tree),/0000000000001234/);
  const copy=nodes(tree).find(n=>n.type==='button'&&/Salin nomor VA/.test(text(n)));assert.ok(copy);await copy.props.onClick();
  assert.deepEqual(h.calls.filter(x=>x[0]==='clipboard'),[['clipboard','0000000000001234']]);
  assert.match(text(h.render(ownerPaymentPage,{params:{orderId:ORDER}})),/Nomor VA disalin/);
 }else{
  const qr=nodes(tree).find(n=>n.type==='img');assert.equal(qr.props.src,qrUrl);assert.match(qr.props.alt,/QR/);
  assert.equal(qr.props.referrerPolicy,'no-referrer');
  if(method==='gopay')assert.equal(nodes(tree).filter(n=>n.type==='a'&&n.props.href===instructions.appUrl).length,1);
 }
 assert.equal(h.calls.some(c=>['midtrans-create','midtrans-reconcile','midtrans-cancel','upload'].includes(c[0])),false);
});
test('buyer verifies the original Core charge once and can proceed to learning only from a matching paid receipt',async()=>{
 const pending={...coreOwnerView,method:'bni_va',instructions:{method:'bni_va',vaNumber:'0000000000001234'}};
 for(const orderId of [ORDER,OTHER]){
  const timers=[];
  const clock={setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout:()=>{},Date,window:{confirm:()=>true,location:{origin:'https://site.example'},crypto:require('node:crypto').webcrypto,addEventListener(){},removeEventListener(){}},document:{addEventListener(){},removeEventListener(){},visibilityState:'visible'}};
  const h=harness({clock,order:coreOrder(pending),coreReconcile:{success:true,outcome:'paid',payment:{...pending,orderId,status:'paid',instructions:null}}});
  let tree=await renderCoreOrder(h);await h.settle();tree=h.render(ownerPaymentPage,{params:{orderId:ORDER}});
  assert.equal(h.calls.some(c=>c[0]==='core-reconcile'),false);
  // Automatic checking replaces the manual button while it runs.
  assert.equal(nodes(tree).some(n=>n.type==='button'&&/Cek status/.test(text(n))),false);
  assert.match(text(tree),/diperbarui otomatis/);
  const poll=timers.find(t=>t.ms===5000);assert.ok(poll);
  await Promise.all([poll.fn(),poll.fn()]);for(let i=0;i<30;i++)await Promise.resolve();
  tree=h.render(ownerPaymentPage,{params:{orderId:ORDER}});
  assert.deepEqual(h.calls.filter(c=>c[0]==='core-reconcile'),[['core-reconcile',ORDER]]);
  if(orderId===ORDER){
    assert.match(text(tree),/Pembayaran tercatat/);assert.doesNotMatch(text(tree),/0000000000001234/);
    assert.ok(nodes(tree).some(n=>n.type==='a'&&n.props.href==='/pembeli/kelas-saya'&&/Buka Kelas Saya/.test(text(n))));
  }else{assert.match(text(tree),/Status belum dapat diverifikasi/);assert.doesNotMatch(text(tree),/Pembayaran tercatat/);}
 }
});
test('Core payment page shows progress, invoice details and updates itself until the payment is recorded',async()=>{
 const timers=[];
 const clock={setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout:()=>{},Date,window:{confirm:()=>true,location:{origin:'https://site.example'},crypto:require('node:crypto').webcrypto,addEventListener(){},removeEventListener(){}},document:{addEventListener(){},removeEventListener(){},visibilityState:'visible'}};
 const pending={...coreOwnerView,method:'bni_va',expiresAt:new Date(Date.now()+3600000).toISOString(),instructions:{method:'bni_va',vaNumber:'0000000000001234'}};
 const h=harness({clock,order:{...coreOrder(pending),program_name:'Program Uji',tier_label:'Modul A'},coreReconcile:{success:true,outcome:'paid',payment:{...pending,status:'paid',instructions:null}}});
 let tree=await renderCoreOrder(h);await h.settle();
 const steps=nodes(tree).filter(n=>n.type==='li'&&n.props['data-step']);
 assert.deepEqual(steps.map(n=>n.props['data-step']),['created','payment','processing','done']);
 assert.equal(steps.find(n=>n.props['aria-current']==='step').props['data-step'],'payment');
 assert.match(text(tree),/Nomor Invoice/);assert.match(text(tree),/Program Uji/);assert.match(text(tree),/Bayar sebelum/);
 assert.equal(h.calls.some(c=>c[0]==='core-reconcile'),false);
 const poll=timers.find(t=>t.ms>=5000);assert.ok(poll,'automatic status check scheduled');
 await poll.fn();for(let i=0;i<30;i++)await Promise.resolve();
 tree=h.render(ownerPaymentPage,{params:{orderId:ORDER}});
 assert.deepEqual(h.calls.filter(c=>c[0]==='core-reconcile'),[['core-reconcile',ORDER]]);
 assert.equal(nodes(tree).find(n=>n.type==='li'&&n.props['aria-current']==='step').props['data-step'],'done');
 assert.ok(nodes(tree).some(n=>n.type==='a'&&/Buka Kelas Saya/.test(text(n))));
});
test('a pending Core order without saved instructions checks automatically soon, without a new charge',async()=>{
 const timers=[];
 const clock={setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout:()=>{},Date,window:{confirm:()=>true,location:{origin:'https://site.example'},crypto:require('node:crypto').webcrypto,addEventListener(){},removeEventListener(){}},document:{addEventListener(){},removeEventListener(){},visibilityState:'visible'}};
 const pending={...coreOwnerView,method:'bni_va',expiresAt:null,instructions:null};
 const h=harness({clock,order:coreOrder(pending),coreReconcile:{success:true,outcome:'pending',payment:{...pending,instructions:{method:'bni_va',vaNumber:'0000000000001234'}}}});
 await renderCoreOrder(h);await h.settle();
 const soon=timers.find(t=>t.ms<=3000&&t.ms>=1000);assert.ok(soon);
 await soon.fn();for(let i=0;i<30;i++)await Promise.resolve();
 const tree=h.render(ownerPaymentPage,{params:{orderId:ORDER}});
 assert.match(text(tree),/0000000000001234/);
 assert.equal(h.calls.some(c=>['midtrans-create','core-create'].includes(c[0])),false);
});
test('native order never shows instructions in an expired, review, or contradictory order view',async()=>{
 for(const delta of [{status:'expired'},{status:'needs_review'},{status:'paid'},{orderId:OTHER}]){
  const h=harness({order:coreOrder({...coreOwnerView,method:'bni_va',instructions:{method:'bni_va',vaNumber:'0000000000001234'},...delta})});
  const tree=await renderCoreOrder(h);
  assert.doesNotMatch(text(tree),/0000000000001234|Salin nomor VA|Lanjutkan ke Midtrans/);
 }
});
test('admin sees labelled Core ledger rows without edit, delete, Snap refresh or refund controls',async()=>{
 const file='src/components/marketing/checkout/MidtransAdminPanel.tsx';
 const recordedAt='2026-11-24T14:01:00+00:00';
 const entries=[{kind:'settlement',deltaIdr:200000,recordedAt,note:null},{kind:'refund',deltaIdr:-50000,recordedAt,note:null},
  {kind:'refund_review',deltaIdr:null,recordedAt,note:null},{kind:'correction',deltaIdr:10000,recordedAt,note:'Bukti pembukuan'}];
 const h=harness({coreHistory:{success:true,history:{orderId:ORDER,method:'qris',more:false,entries}}});
 const render=()=>h.render(file,{orderId:ORDER},'MidtransAdminPanel');
 render();await h.settle();const tree=render();
 assert.match(text(tree),/Midtrans Core Sandbox.*Riwayat keuangan.*Pembayaran tercatat.*Refund terverifikasi.*Nominal refund perlu diperiksa.*Koreksi pembukuan.*Bukti pembukuan/i);
 assert.deepEqual(h.calls.filter(c=>c[0]==='core-history'),[['core-history',ORDER]]);
 assert.equal(nodes(tree).filter(n=>n.type==='button').length,0);
 assert.doesNotMatch(text(tree),/Snap/);
});
test('buyer payment opens Core even when its shared learning projection is readable as v2',async()=>{
 const row={id:ORDER,user_id:USER,program_id:PROGRAM,status:'pending',amount:200000,payment_method:'midtrans',intent_id:OTHER};
 const core={...coreOwnerView,method:'qris',instructions:null};
 for(const [coreResult,expected] of [[{success:true,payment:core},'core'],[{success:true,payment:{...core,amount:1}},'reject'],[{success:false},'snap']]){
  const h=harness({orderRow:row,paymentReaders:{getOwnedMidtransCorePayment:async()=>coreResult,getOwnedMidtransPayment:async()=>({success:true,payment})}});
  const r=await h.load('src/app/(lms)/(dashboard)/admin/marketing/actions.ts').getOrderForPayment(ORDER);
  assert.equal(!r.success?'reject':r.order.midtransCorePayment?'core':'snap',expected);
 }
});
test('actual canonical Midtrans order does not dispatch any legacy gateway reader',async()=>{const h=harness({orderRow:{id:ORDER,user_id:USER,program_id:PROGRAM,status:'pending',amount:200000,payment_method:'midtrans',intent_id:OTHER}});await h.load('src/app/(lms)/(dashboard)/admin/marketing/actions.ts').getOrderForPayment(ORDER);assert.equal(h.calls.filter(c=>/^gateway-/.test(c[0])).length,0);});
test('actual unknown canonical provider quarantined without legacy gateway/manual fallthrough',async()=>{const h=harness({orderRow:{id:ORDER,user_id:USER,program_id:PROGRAM,status:'pending',amount:200000,payment_method:'unknown',intent_id:OTHER}});const r=await h.load('src/app/(lms)/(dashboard)/admin/marketing/actions.ts').getOrderForPayment(ORDER);assert.equal(r.success,false);assert.equal(h.calls.filter(c=>/^gateway-/.test(c[0])).length,0);});
for(const method of ['duitku','duitku_sandbox','duitku_production'])test('actual legacy removed-provider order '+method+' quarantined read-only',async()=>{const h=harness({orderRow:{id:ORDER,user_id:USER,program_id:PROGRAM,status:'pending',amount:200000,payment_method:method,intent_id:OTHER}});const r=await h.load('src/app/(lms)/(dashboard)/admin/marketing/actions.ts').getOrderForPayment(ORDER);assert.equal(r.success,false);assert.match(r.error,/Provider pesanan belum dapat diverifikasi/);assert.equal(h.calls.filter(c=>/^(gateway|midtrans)-/.test(c[0])).length,0);});
