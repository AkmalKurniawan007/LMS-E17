// Offline actual-source React render/handler tests; no backend/browser/provider.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'marketing-checkout-reliability.test.cjs'),'utf8');
const prefix=source.slice(0,source.indexOf('for(const n of [1,50])')).replace('load(file).default,props','(load(file).default || load(file).MidtransPaymentPanel),props');
const {harness,nodes,text,PROGRAM,ORDER,OTHER}=new Function('require','__dirname',prefix+'\nreturn {harness,nodes,text,PROGRAM,ORDER,OTHER};')(require,__dirname);
const panel='src/components/marketing/checkout/MidtransPaymentPanel.tsx';
const url='https://app.sandbox.midtrans.com/snap/v2/vtweb/fake-token-23';
const awaiting={contractVersion:2,provider:'midtrans',environment:'sandbox',orderId:ORDER,programId:PROGRAM,orderKind:'bundle',tierType:'expert',amount:100000,currency:'IDR',pricing:{catalogAmount:100000,creditAmount:0,sourceOrderId:null,ruleVersion:'verified-package-difference-v1'},paymentState:'awaiting_payment',materialState:'unavailable',placementState:'pending',canPay:true,canReconcile:true,instructions:{mode:'snap',token:'fake-token-23',redirectUrl:url,clientKey:'SB-Mid-client-fake'},reviewReason:null};
const terminal={...awaiting,canPay:false,instructions:null};
const closed={...terminal,paymentState:'closed'};
const received={...terminal,paymentState:'received',materialState:'available'};
const review={...terminal,paymentState:'needs_review',reviewReason:'source_unavailable'};
const cancel=t=>nodes(t).find(n=>n.type==='button'&&/Batalkan Pesanan Ini/.test(text(n)));
const check=t=>nodes(t).find(n=>n.type==='button'&&/Periksa Status Pembayaran/.test(text(n)));
const link=(t,href=url)=>nodes(t).find(n=>n.type==='a'&&n.props.href===href);
const draw=(h,payment=awaiting)=>h.render(panel,{payment});
async function readyPanel(h,payment){draw(h,payment);await h.settle();return draw(h,payment);}
const ok=(outcome,payment=awaiting)=>({success:true,cancelled:outcome==='cancelled',outcome,payment});
const called=(h,k)=>h.calls.filter(c=>c[0]===k);
const pendingLine=/Pembatalan diminta, menunggu konfirmasi Midtrans/i;
const reviewLine=/perlu (?:di)?tinjau|memerlukan peninjauan/i;
const closedLine=/Pesanan dibatalkan/i;
const pendingOrder={id:ORDER,program_id:PROGRAM,program_name:'Program',status:'pending',amount:100000,payment_proof_url:null};
const pendingHref=`/pembeli/payment/${ORDER}`;
async function readyCheckout(h){h.render();await h.settle();h.render();await h.settle();return h.render();}

test('panel requires a ready owner, awaiting unpaid state and no review, while not requiring a Snap token',async()=>{
 const h=harness();assert.equal(cancel(draw(h)),undefined);await h.settle();assert.ok(cancel(draw(h)));
 const noToken={...awaiting,canPay:false,instructions:null};assert.ok(cancel(await readyPanel(harness(),noToken)));
 for(const payment of [closed,received,review,{...awaiting,reviewReason:'scope_mismatch'}])assert.equal(cancel(await readyPanel(harness(),payment)),undefined);
 assert.equal(cancel(await readyPanel(harness({auth:{data:{user:null},error:null}}))),undefined);
});
test('cancel confirmation warns against paying again and a rejected confirmation calls nothing',async()=>{
 const messages=[];const h=harness({clock:{window:{confirm:m=>{messages.push(m);return false;}}}});
 await cancel(await readyPanel(h)).props.onClick();assert.match(messages[0],/Jika sudah membayar, jangan membayar ulang dan hubungi admin/);assert.equal(called(h,'midtrans-cancel').length,0);
});
test('panel cancel takes only order id, shares a single-flight lock, and suppresses old/new pay links while unresolved',async()=>{
 let finish;const promise=new Promise(resolve=>{finish=resolve;});const h=harness({midtransCancel:()=>promise,midtransReconcile:ok('cancel_pending')});
 const tree=await readyPanel(h);const first=cancel(tree).props.onClick();await cancel(tree).props.onClick();await check(tree).props.onClick();
 let prevented=false;link(tree).props.onClick({preventDefault(){prevented=true;}});assert.equal(prevented,true);
 assert.deepEqual(called(h,'midtrans-cancel'),[['midtrans-cancel',ORDER]]);assert.equal(called(h,'midtrans-reconcile').length,0);assert.equal(link(draw(h)),undefined);
 finish(ok('cancel_pending'));await first;let next=draw(h);assert.match(text(next),pendingLine);assert.equal(link(next),undefined);assert.equal(!cancel(next)||cancel(next).props.disabled,true);
 await check(next).props.onClick();next=draw(h);assert.equal(called(h,'midtrans-reconcile').length,1);assert.match(text(next),pendingLine);assert.equal(link(next),undefined);
});
test('an in-flight status check also prevents cancellation',async()=>{
 let finish;const promise=new Promise(resolve=>{finish=resolve;});const h=harness({midtransReconcile:()=>promise});const tree=await readyPanel(h);
 const first=check(tree).props.onClick();await cancel(tree).props.onClick();assert.equal(called(h,'midtrans-cancel').length,0);finish({success:true,payment:awaiting});await first;
});
for(const [name,result,want,not] of [
 ['final closure',ok('cancelled',closed),closedLine,pendingLine],
 ['recorded payment always wins',ok('requires_review',received),/Pembayaran diterima/,closedLine],
 ['review read model wins over closed claim',ok('cancelled',review),reviewLine,closedLine],
 ['awaiting review',ok('requires_review'),reviewLine,closedLine],
 ['invalid final claim',ok('cancelled'),/belum dapat|perlu (?:di)?tinjau/i,closedLine],
 ['closed projection with payable instructions is contradictory',ok('cancelled',{...closed,canPay:true,instructions:awaiting.instructions}),/belum dapat/i,/Pesanan ditutup|Pesanan dibatalkan/i],
 ['wrong order',ok('cancelled',{...closed,orderId:OTHER}),/belum dapat|perlu (?:di)?tinjau/i,closedLine],
 ['wrong program',ok('cancelled',{...closed,programId:OTHER}),/belum dapat|perlu (?:di)?tinjau/i,closedLine],
 ['wrong provider',ok('cancelled',{...closed,provider:'manual_transfer'}),/belum dapat|perlu (?:di)?tinjau/i,closedLine],
 ['malformed payment',{success:true,cancelled:true,outcome:'cancelled',payment:{orderId:ORDER,programId:PROGRAM}},/belum dapat|perlu (?:di)?tinjau/i,closedLine],
 ['failure with raw error',{success:false,error:'PRIVATE RAW'},/belum dapat|perlu (?:di)?tinjau/i,closedLine],
])test(`panel cancellation: ${name}`,async()=>{
 const h=harness({midtransCancel:result});await cancel(await readyPanel(h)).props.onClick();const tree=draw(h);
 assert.match(text(tree),want);assert.doesNotMatch(text(tree),not);assert.doesNotMatch(text(tree),/PRIVATE RAW/);assert.equal(link(tree),undefined);assert.ok(check(tree));
});
test('later paid status replaces a local pending message and never resurfaces a payment link',async()=>{
 const h=harness({midtransCancel:ok('cancel_pending'),midtransReconcile:{success:true,payment:received}});
 await cancel(await readyPanel(h)).props.onClick();const tree=draw(h);assert.match(text(tree),pendingLine);
 await check(tree).props.onClick();const next=draw(h);assert.match(text(next),/Pembayaran diterima/);assert.doesNotMatch(text(next),pendingLine);assert.equal(link(next),undefined);assert.equal(cancel(next),undefined);
});
test('panel ignores a late cancellation response after auth invalidation',async()=>{
 let finish;const h=harness({midtransCancel:()=>new Promise(resolve=>{finish=resolve;})});const first=cancel(await readyPanel(h)).props.onClick();
 h.emitAuth('SIGNED_OUT',null);finish(ok('cancelled',closed));await first;const tree=draw(h);assert.match(text(tree),/Sesi berubah/);assert.doesNotMatch(text(tree),closedLine);assert.equal(link(tree),undefined);
});
test('panel ignores stale order result and releases visual busy state for a new context',async()=>{
 let finish;const h=harness({midtransCancel:()=>new Promise(resolve=>{finish=resolve;})});const first=cancel(await readyPanel(h)).props.onClick();
 const replacement={...awaiting,orderId:OTHER};draw(h,replacement);finish(ok('cancelled',closed));await first;const tree=draw(h,replacement);
 assert.doesNotMatch(text(tree),closedLine);assert.ok(cancel(tree));assert.equal(cancel(tree).props.disabled,false);
});

test('checkout manual success does not fall through to Midtrans',async()=>{
 const h=harness({pending:pendingOrder});await cancel(await readyCheckout(h)).props.onClick();const tree=h.render();
 assert.equal(called(h,'cancel').length,1);assert.equal(called(h,'midtrans-cancel').length,0);assert.equal(link(tree,pendingHref),undefined);
});
for(const [name,legacy,result,willFallback,willClear] of [
 ['explicit Midtrans closure',{success:false,outcome:'requires_review'},ok('cancelled',closed),true,true],
 ['pending',{success:false,outcome:'requires_review'},ok('cancel_pending'),true,false],
 ['review',{success:false,outcome:'requires_review'},ok('requires_review',received),true,false],
 ['closed claim without closed DTO',{success:false,outcome:'requires_review'},ok('cancelled'),true,false],
 ['closed DTO with contradictions',{success:false,outcome:'requires_review'},ok('cancelled',{...closed,canPay:true}),true,false],
 ['another order',{success:false,outcome:'requires_review'},ok('cancelled',{...closed,orderId:OTHER}),true,false],
 ['another program',{success:false,outcome:'requires_review'},ok('cancelled',{...closed,programId:OTHER}),true,false],
 ['ordinary legacy failure',{success:false,error:'PRIVATE LEGACY'},ok('cancelled',closed),false,false],
])test(`checkout cancellation: ${name}`,async()=>{
 const h=harness({pending:pendingOrder,cancel:()=>legacy,midtransCancel:result});const tree=await readyCheckout(h);const button=cancel(tree);assert.ok(button);
 await Promise.all([button.props.onClick(),button.props.onClick()]);const next=h.render();
 assert.equal(called(h,'cancel').length,1);assert.deepEqual(called(h,'midtrans-cancel'),willFallback?[['midtrans-cancel',ORDER]]:[]);
 assert.equal(!!link(next,pendingHref),!willClear);assert.doesNotMatch(text(next),/PRIVATE LEGACY/);
 if(!willClear){assert.equal(cancel(next).props.disabled,true);assert.equal(nodes(next).find(n=>n.props['data-gateway-submit']!==undefined).props.disabled,true);}
 if(name==='pending'){
  assert.match(text(next),pendingLine);assert.match(text(link(next,pendingHref)),/Lihat Status Pesanan/);
  assert.doesNotMatch(text(next),/Anda dapat melanjutkan pembayaran tersebut/);
 }
});
test('checkout does not fall back if checkout intent changed during legacy action',async()=>{
 let finish;const h=harness({pending:pendingOrder,cancel:()=>new Promise(resolve=>{finish=resolve;})});const first=cancel(await readyCheckout(h)).props.onClick();
 h.setQuery('program=p&tier=expert');h.render();finish({success:false,outcome:'requires_review'});await first;
 assert.equal(called(h,'midtrans-cancel').length,0);
});
