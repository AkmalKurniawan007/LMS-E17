// Offline real-source execution, mocked Supabase/React boundaries; not DB/browser/provider proof.
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react');
const ROOT=path.resolve(__dirname,'..');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const USER=id(1),PROGRAM=id(2),ORDER=id(3),ACCOUNT=id(4),MODULE=id(5),OTHER=id(6);
const account={id:ACCOUNT,method_type:'bank_transfer',provider_name:'Synthetic Bank',account_number:'00000',account_holder:'Synthetic',is_active:true,instructions:null,sort_order:1,created_at:'2026-11-05T00:00:00Z',updated_at:'2026-11-05T00:00:00Z'};
const catalog=[{id:MODULE,program_id:PROGRAM,title:'Module',description:null,price_idr:100000,sort_order:1,is_published:true,lessons:[]}];
const program={id:PROGRAM,slug:'p',name:'Program',description:'Synthetic',is_active:true,tiers:['junior','expert','complete'].map(t=>({tier_type:t,label:t,price:100000,is_active:true,features:[]}))};
function receipt(ids=[MODULE]){return {data:{order_id:ORDER,user_id:USER,program_id:PROGRAM,order_kind:'modular',amount:ids.length*100000,status:'pending',is_idempotent_replay:false,items:ids.map((m,i)=>({id:id(100+i),module_id:m,program_id:PROGRAM,title:'Module '+i,price_idr:100000,sort_order:i}))},error:null};}
function harness(o={}){
 const calls=[],nav=[],cache=new Map(),state=[],refs=[],effects=[],deps=[],cleanups=[],memos=[],layouts=[],layoutDeps=[],layoutCleanups=[];let cursor=0,effectCursor=0,memoCursor=0,layoutCursor=0,mounted=true,params=new URLSearchParams(o.query||`program=p&tier=junior&modules=${MODULE}`);
 const fakeReact={...React,use:v=>v,useState(initial){const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return[state[i],v=>{if(!mounted){calls.push(['postUnmountSetter']);return;}state[i]=typeof v==='function'?v(state[i]):v;}];},useRef(initial){const i=cursor++;return refs[i]||(refs[i]={current:initial});},useMemo(fn,d){const i=memoCursor++;if(!memos[i]||!d||d.some((x,j)=>x!==memos[i].deps[j]))memos[i]={deps:d,value:fn()};return memos[i].value;},useLayoutEffect(fn,d){const i=layoutCursor++;if(!layoutDeps[i]||!d||d.some((x,j)=>x!==layoutDeps[i][j])){layoutDeps[i]=d;layouts.push(()=>{if(typeof layoutCleanups[i]==='function')layoutCleanups[i]();layoutCleanups[i]=fn();});}},useEffect(fn,d){const i=effectCursor++;if(!deps[i]||!d||d.some((x,j)=>x!==deps[i][j])){deps[i]=d;effects.push(()=>{if(typeof cleanups[i]==='function')cleanups[i]();cleanups[i]=fn();});}}};
 const authListeners=new Set();
 const authReceipt=o.auth||{data:{user:{id:USER}},error:null};
 const client={auth:{onAuthStateChange:fn=>{authListeners.add(fn);return {data:{subscription:{unsubscribe:()=>authListeners.delete(fn)}}};},getUser:async()=>{if(o.authThrows)throw new Error('PRIVATE AUTH');return typeof o.authRead==='function'?o.authRead():authReceipt;}},get storage(){calls.push(['storage-touch']);throw new Error('Unexpected real storage');},from(table){calls.push(['from',table]);let selected='';const filters=[];const q={select:(fields)=>{selected=fields;calls.push(['select',table,fields]);return q;},eq:(key,value)=>{filters.push([key,value]);calls.push(['eq',table,key,value]);return q;},in:()=>q,order:()=>q,
 single:async()=>Object.hasOwn(o,'orderReadReceipt')?o.orderReadReceipt:{data:o.orderRow||{id:ORDER,user_id:USER,program_id:PROGRAM,program_name:'Program',status:'pending',amount:100000,payment_method:'manual_transfer'},error:null},
 maybeSingle:async()=>table==='users'?(o.roleReceipt||{data:{id:USER,role:o.isAdmin?'admin':null},error:null}):table==='checkout_orders'&&Object.hasOwn(o,'orderReadReceipt')?o.orderReadReceipt:table==='checkout_orders'&&o.orderRow?{data:o.orderRow,error:null}:typeof o.programReceipt==='function'?o.programReceipt(filters):o.programReceipt||{data:program,error:null},
 then:(resolve,reject)=>(o.accountDbThrows&&table==='payment_accounts'?Promise.reject(new Error('PRIVATE ACCOUNT DB')):Promise.resolve(table==='payment_accounts'?(Object.hasOwn(o,'accountReadReceipt')?o.accountReadReceipt:{data:[account],error:null}):table==='checkout_order_items'?(o.itemReadReceipt||{data:receipt().data.items.map(i=>({...i,order_id:ORDER})),error:null}):selected.includes('payment_proof_url')?(o.pendingReadReceipt||{data:[],error:null}):(o.paidReadReceipt||{data:[],error:null}))).then(resolve,reject)};return q;},rpc:async(fn,args)=>{calls.push(['rpc',fn,args]);if(o.rpcThrows)throw new Error('PRIVATE TRANSPORT');return Object.hasOwn(o,'rpc')?o.rpc:receipt();}};
 const mocks={
 ...(o.paymentReaders ? {'@/lib/payments/midtrans-checkout.server':o.paymentReaders} : {}),
 '@/components/marketing/MarketingHeader':{__esModule:true,default:props=>fakeReact.createElement('header',props)},
 '@/components/marketing/sections/FooterSection':{__esModule:true,default:()=>null},
 './actions':{getOwnedLearnerCardsAction:async()=>typeof o.cards==='function'?o.cards():o.cards||{success:false}},
 react:{__esModule:true,...fakeReact,default:fakeReact},'server-only':{},
 'next/navigation':{useSearchParams:()=>params,useRouter:()=>({push:v=>nav.push(v),replace:v=>nav.push(v)})},
 '@/i18n/routing':{useRouter:()=>({push:v=>nav.push(v),replace:v=>nav.push(v)}),Link:'a'},
 'next/link':{__esModule:true,default:'a'},'next-intl':require('./intl-test-messages.cjs').nextIntlMock(()=>o.locale||'id'),
 '@/components/ui/button':{Button:'button'},'lucide-react':new Proxy({},{get:()=>()=>null}),
 '@/utils/supabase/client':{createClient:()=>client},'@/utils/supabase/server':{createClient:async()=>{calls.push(['createClient']);return client;}},
 '@/lib/sensitive-read-auth.server':{verifyAdminSensitiveRead:async()=>o.isAdmin?({ok:true,sessionClient:client,userId:USER,user:{id:USER},role:'admin'}):({ok:false}),isStrictUuid:v=>typeof v==='string'&&/^[0-9a-f-]{36}$/.test(v)},
 'next/cache':{revalidatePath:()=>{throw new Error('Unexpected cache mutation');}},'@/utils/supabase/admin':{createAdminClient:()=>{calls.push(['service-construction']);throw new Error('Unexpected admin client');}},
 '@/utils/marketing-admin-auth':{verifyMarketingAdmin:async()=>o.isAdmin?({ok:true,user:{id:USER}}):({ok:false})},'@/lib/notifications.server':{sendInAppNotification:async()=>{throw new Error('Unexpected notification');},notifyAdmins:async()=>{throw new Error('Unexpected notification');}},
 '@/components/marketing/data/marketing-data':{formatPrice:v=>String(v),programs:[{id:'p',name:'STATIC FALLBACK',price:999999,tiers:[{type:'junior',price:999999}]}]},
 'qrcode.react':{QRCodeSVG:'svg'},
 '@/app/(lms)/(dashboard)/admin/marketing/bundle-placement-actions':{
 listBundlePlacementBatchesAction:async()=>{throw Error('Unexpected canonical placement lookup');},
 placeCheckoutBundleAction:async()=>{throw Error('Unexpected canonical placement');},
 },
 '@/app/[locale]/(marketing)/checkout/actions':{
 getEnabledMidtransCoreMethodsAction:async()=>o.coreEnabled||[],
 getMidtransCoreCheckoutQuoteAction:async args=>{calls.push(['core-quote',args]);return o.coreQuote||{success:false};},
 createMidtransCoreCheckoutAction:async args=>{calls.push(['core-create',args]);return o.coreCreate||{success:false};},
 reconcileOwnedMidtransCorePaymentAction:async id=>{calls.push(['core-reconcile',id]);return o.coreReconcile||{success:false};},
 getMidtransCheckoutQuoteAction:async args=>{calls.push(['midtrans-quote',args]);return typeof o.midtransQuote==='function'?o.midtransQuote(args):o.midtransQuote||{success:false};},
 createMidtransCheckoutAction:async args=>{calls.push(['midtrans-create',args]);return typeof o.midtransCreate==='function'?o.midtransCreate(args):o.midtransCreate||{success:false};},
 getAdminMidtransPaymentAction:async id=>{calls.push(['midtrans-admin-read',id]);return o.midtransRead||{success:false};},
 getAdminMidtransCoreHistoryAction:async id=>{calls.push(['core-history',id]);return o.coreHistory||{success:false};},
 reconcileMidtransPaymentAction:async id=>{calls.push(['midtrans-reconcile',id]);return typeof o.midtransReconcile==='function'?o.midtransReconcile(id):o.midtransReconcile||{success:false};},
 cancelMidtransCheckoutAction:async (...args)=>{calls.push(['midtrans-cancel',...args]);return typeof o.midtransCancel==='function'?o.midtransCancel(...args):o.midtransCancel||{success:false};},
 },
 '@/app/(lms)/(dashboard)/admin/marketing/actions':{
 getUserPendingOrder:async()=>typeof o.pendingRead==='function'?o.pendingRead():o.pendingFailure?{success:false,error:'PRIVATE PENDING'}:{success:true,order:Object.hasOwn(o,'pending')?o.pending:null},
 getActivePaymentAccounts:async()=>{if(o.realAccounts)return load('src/app/(lms)/(dashboard)/admin/marketing/actions.ts').getActivePaymentAccounts();if(o.accountsThrows)throw new Error('PRIVATE ACCOUNTS');return Object.hasOwn(o,'accounts')?o.accounts:[account];},
 getCheckoutPaymentAccounts:async()=>{if(o.realAccounts)return load('src/app/(lms)/(dashboard)/admin/marketing/actions.ts').getCheckoutPaymentAccounts();if(o.accountsThrows)throw new Error('PRIVATE ACCOUNTS');return {success:true,accounts:Object.hasOwn(o,'accounts')?o.accounts:[account]};},
 cancelCheckoutOrder:async(orderId)=>{calls.push(['cancel',orderId]);return typeof o.cancel==='function'?o.cancel():{success:true};},uploadPaymentProof:async(orderId,form)=>{calls.push(['upload',orderId,form]);return typeof o.upload==='function'?o.upload(orderId,form):o.upload||{success:true};},
 getOrderForPayment:async(orderId)=>{if(o.orderThrows)throw new Error('PRIVATE LOAD');if(typeof o.order==='function')return o.order(orderId);return {success:true,order:o.order?{...o.order}:null};},
 createCheckoutOrder:async args=>{calls.push(['bundle',args]);if(o.bundleThrows)throw new Error('PRIVATE BUNDLE');return typeof o.bundle==='function'?o.bundle(args):Object.hasOwn(o,'bundle')?o.bundle:{success:true,orderId:ORDER};}},
 '@/app/(lms)/(dashboard)/admin/marketing/modular-checkout-actions':{createModularOrder:async args=>{calls.push(['modular',args]);if(o.modularThrows)throw new Error('PRIVATE ACTION');return typeof o.modular==='function'?o.modular(args):o.modular||{success:true,orderId:ORDER,amount:100000,status:'pending',isIdempotentReplay:false,items:receipt().data.items};}},
 '@/app/(lms)/(dashboard)/admin/marketing/module-actions':{getPublicModulesAction:async()=>{if(o.catalogThrows)throw new Error('PRIVATE CATALOG');return {success:true,data:o.catalog||catalog};}},
 };
 function load(file){if(cache.has(file))return cache.get(file);const p=path.join(ROOT,file);if(!fs.existsSync(p))return {};const m={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 const req=name=>{if(name==='@/lib/sensitive-read-auth.server'&&o.realSensitiveAuth)return load('src/lib/sensitive-read-auth.server.ts');if(Object.hasOwn(mocks,name))return mocks[name];let base;if(name.startsWith('@/lib/')||name.startsWith('@/components/marketing/checkout/')||name==='@/app/(lms)/(dashboard)/admin/marketing/bundle-placement-actions')base='src/'+name.slice(2);else if(name.startsWith('.'))base=path.posix.normalize(path.posix.join(path.posix.dirname(file),name));if(base){return load(base+(fs.existsSync(path.join(ROOT,base+'.ts'))?'.ts':'.tsx'));}throw new Error('Blocked unexpected test import: '+name);};
 const body=code+(o.exposeModal&&file.endsWith('/orders/page.tsx')?'\nexports.default=OrderModal;':'');
 new Function('require','module','exports','process','window','React','Date','document','setTimeout','clearTimeout','navigator','return(function(){\n'+body+'\n})()')(req,m,m.exports,{env:{NODE_ENV:'test'}},o.clock?.window||{confirm:()=>true,location:{origin:'https://site.example'},crypto:require('node:crypto').webcrypto,addEventListener(){},removeEventListener(){}},fakeReact,o.clock?.Date||Date,o.clock?.document||{addEventListener(){},removeEventListener(){},visibilityState:'visible'},o.clock?.setTimeout||(()=>0),o.clock?.clearTimeout||(()=>{}),{clipboard:{writeText:async value=>{calls.push(['clipboard',value]);}}});cache.set(file,m.exports);return m.exports;}
 function expand(n){if(n==null||typeof n!=='object')return n;if(Array.isArray(n))return n.map(expand);if(typeof n.type==='function')return expand(n.type(n.props));return {...n,props:{...n.props,children:expand(n.props?.children)}};}
 function render(file='src/app/[locale]/(marketing)/checkout/page.tsx',props={},exportName='default'){cursor=0;effectCursor=0;memoCursor=0;layoutCursor=0;const tree=expand(React.createElement(load(file)[exportName],props));for(const commit of layouts.splice(0))commit();return tree;}
 async function settle(){for(const e of effects.splice(0))e();for(let i=0;i<30;i++)await Promise.resolve();}
 function flow(){const f=load('src/lib/checkout-flow.ts');assert.equal(typeof f.parseCheckoutQuery,'function','checkout query contract missing');return f;}
 return{load,render,settle,flow,calls,nav,getState:()=>state,emitAuth(event,userId){authReceipt.data.user=userId?{id:userId}:null;for(const fn of authListeners)fn(event,userId?{user:{id:userId}}:null);},setQuery:q=>{params=new URLSearchParams(q);},unmount(){for(const cleanup of [...layoutCleanups,...cleanups])if(typeof cleanup==='function')cleanup();mounted=false;}};
}
function nodes(t){if(t==null)return[];if(Array.isArray(t))return t.flatMap(nodes);if(typeof t!=='object')return[];return[t,...nodes(t.props?.children)];}
function text(t){if(t==null)return'';if(Array.isArray(t))return t.map(text).join(' ');if(typeof t==='string'||typeof t==='number')return String(t);return text(t.props?.children);}
const submit=t=>nodes(t).find(n=>n.type==='button'&&typeof n.props.onClick==='function'&&/Beli \d+ Modul|checkout_btn|Selesaikan Pembayaran|Bayar Sandbox|Bayar Selisih/.test(text(n)));
const input=(ids=[MODULE])=>({programId:PROGRAM,moduleIds:ids,paymentMethod:'manual_transfer',paymentAccountId:ACCOUNT,requestKey:'req_synthetic_checkout_key'});
const dal=h=>h.load('src/lib/modular-checkout.server.ts').createModularOrderAction;

for(const n of [1,50])test('canonical and legacy checkout query keeps every '+n+' module IDs',()=>{
 const f=harness().flow(),ids=Array.from({length:n},(_,i)=>id(200+i)).join(',');for(const key of ['modules','selectedmodules']){const r=f.parseCheckoutQuery(new URLSearchParams({program:'p',tier:'junior',[key]:ids}));assert.equal(r.modules,ids);assert.equal(r.invalidSelection,false);}
});
for(const query of [`program=p&tier=junior&modules=${MODULE}&MODULES=${OTHER}`,`program=p&PROGRAM=q&tier=junior&modules=${MODULE}`,`program=p&tier=junior&TIER=complete&modules=${MODULE}`,`program=p&tier=junior&modules=${MODULE}&selectedmodules=${OTHER}`,`program=p&tier=junior&modules=bad`,`program=p&tier=complete&modules=${MODULE}`,`program=p&modules=${MODULE}`,`program=p&tier=`])test('ambiguous checkout query rejects full-bundle fallback '+query,()=>{
 assert.equal(harness().flow().parseCheckoutQuery(new URLSearchParams(query)).invalidSelection,true);
});
for(const auth of [{data:{user:{id:USER}}},{data:{user:{id:USER}},error:{message:'PRIVATE'}},{data:{user:{id:'not-uuid'}},error:null}])test('strict buyer Auth before modular RPC '+JSON.stringify(auth),async()=>{
 const h=harness({auth});const r=await dal(h)(input());assert.equal(r.success,false);assert.equal(r.outcome,'not_started');assert.equal(h.calls.filter(c=>c[0]==='rpc').length,0);
});
for(const size of [1,50])test('strict receipt binds buyer/program/exact '+size+' snapshots and amount',async()=>{
 const ids=Array.from({length:size},(_,i)=>id(300+i)),h=harness({rpc:receipt(ids)});const r=await dal(h)(input(ids));assert.equal(r.success,true);assert.equal(r.items.length,size);assert.equal(r.amount,size*100000);const call=h.calls.find(c=>c[0]==='rpc');assert.equal(call[1],'create_modular_checkout_order');assert.equal(call[2].p_user_id,undefined);assert.deepEqual([...call[2].p_module_ids].sort(),ids.slice().sort());
});
const corrupt={
 'missing error':r=>{delete r.error;},'data plus error':r=>{r.error={message:'PRIVATE'};},'wrong user':r=>{r.data.user_id=OTHER;},'wrong program':r=>{r.data.program_id=OTHER;},'wrong order ID':r=>{r.data.order_id='arbitrary';},'wrong kind':r=>{r.data.order_kind='legacy_bundle';},'missing item':r=>{r.data.items=[];},'wrong module':r=>{r.data.items[0].module_id=OTHER;},'wrong item program':r=>{r.data.items[0].program_id=OTHER;},'wrong amount':r=>{r.data.amount=7;},'numeric string':r=>{r.data.amount='100000';},'coerced replay':r=>{r.data.is_idempotent_replay='false';},'invalid status':r=>{r.data.status='cancelled';},'missing item ID':r=>{delete r.data.items[0].id;},
};
for(const [name,change]of Object.entries(corrupt))test('post-dispatch '+name+' is UNKNOWN, not success or ordinary retry',async()=>{
 const rpc=receipt();change(rpc);const h=harness({rpc});const r=await dal(h)(input());assert.equal(r.success,false);assert.equal(r.outcome,'unknown');assert.equal(r.code,'UNKNOWN');assert.equal(h.calls.filter(c=>c[0]==='rpc').length,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
for(const o of [{rpcThrows:true},{rpc:{data:null,error:{message:'function not found: PRIVATE NETWORK'}}},{rpc:null}])test('uncertain modular RPC transport is UNKNOWN '+JSON.stringify(o),async()=>{
 const h=harness(o),r=await dal(h)(input());assert.equal(r.success,false);assert.equal(r.code,'UNKNOWN');assert.equal(r.outcome,'unknown');assert.equal(h.calls.filter(c=>c[0]==='rpc').length,1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
test('transport error merely resembling a SQLSTATE is still UNKNOWN',async()=>{
 const h=harness({rpc:{data:null,error:{code:'23505_NETWORK',message:'PRIVATE'}}});const r=await dal(h)(input());assert.equal(r.outcome,'unknown');assert.equal(r.code,'UNKNOWN');
});
test('trusted missing-function SQL code is migration-required, not whole-bundle fallback',async()=>{
 const h=harness({rpc:{data:null,error:{code:'PGRST202',message:'PRIVATE'}}});const r=await dal(h)(input());assert.equal(r.code,'DB_MIGRATION_REQUIRED');assert.equal(r.outcome,'not_started');assert.equal(h.calls.filter(c=>c[0]==='rpc').length,1);
});

async function ready(h){h.render();await h.settle();h.render();await h.settle();return h.render();}
test('bundle summary shows the sale price when there is no valid original price',async()=>{
 for(const [original,displayed,discount] of [[0,100000,0],[undefined,100000,0],[150000,150000,50000]]){
  const tier={...program.tiers[2],original_price:original};
  const h=harness({query:'program=p&tier=complete',programReceipt:{data:{...program,tiers:[tier]},error:null}});
  const tree=await ready(h);
  const line=nodes(tree).filter(n=>n.type==='div').map(text).find(value=>/^Program\s+\(\s*complete\s*\)\s+\d+\s*$/.test(value));
  assert.equal(line?.trim().split(/\s+/).at(-1),String(displayed),`bundle line: original price ${original}`);
  assert.match(text(tree),/Total Pembayaran\s+100000\b/);
  if(discount)assert.match(text(tree),/Diskon Spesial\s+-\s*50000\b/);
 }
});
test('actual checkout handler serializes two clicks before React rerenders',async()=>{
 let release;const promise=new Promise(r=>{release=r;});const h=harness({modular:()=>promise});const tree=await ready(h),button=submit(tree);assert.ok(button);assert.equal(button.props.disabled,false);
 const first=button.props.onClick(),second=button.props.onClick();assert.equal(h.calls.filter(c=>c[0]==='modular').length,1);
 release({success:false,code:'BAD_REQUEST',outcome:'not_started',error:'Synthetic invalid'});await Promise.all([first,second]);assert.equal(h.calls.filter(c=>c[0]==='bundle').length,0);
});
for(const o of [{modularThrows:true},{modular:{success:false,code:'UNKNOWN',outcome:'unknown',error:'Hasil belum dapat dipastikan.'}},{modular:{success:'yes',orderId:ORDER}},{modular:{success:true,orderId:'bad'}},{modular:{success:true,orderId:ORDER}}])test('actual checkout keeps uncertainty barrier and never repeats create '+JSON.stringify(o),async()=>{
 const h=harness(o);let tree=await ready(h),button=submit(tree);assert.ok(button);await button.props.onClick();tree=h.render();assert.equal(h.nav.length,0);assert.doesNotMatch(text(tree),/PRIVATE ACTION/);button=submit(tree);assert.ok(!button||button.props.disabled,'Uncertainty must not re-enable payment creation');if(button)await button.props.onClick();assert.equal(h.calls.filter(c=>c[0]==='modular').length,1);assert.equal(h.calls.filter(c=>c[0]==='bundle').length,0);
});
test('actual checkout never renders static product fallback after DB failure',async()=>{
 const h=harness({programReceipt:{data:null,error:{message:'PRIVATE DB'}}});const tree=await ready(h);assert.doesNotMatch(text(tree),/STATIC FALLBACK|PRIVATE DB/);assert.ok(!submit(tree)||submit(tree).props.disabled);
});
test('actual checkout does not treat user+Auth error as authenticated checkout',async()=>{
 const h=harness({auth:{data:{user:{id:USER}},error:{message:'PRIVATE AUTH'}}});const tree=await ready(h);assert.equal(submit(tree),undefined);assert.equal(h.calls.filter(c=>c[0]==='modular').length,0);assert.doesNotMatch(text(tree),/PRIVATE AUTH/);
});
test('actual catalog failure is generic and blocks checkout',async()=>{
 const h=harness({catalogThrows:true});const tree=await ready(h);assert.doesNotMatch(text(tree),/PRIVATE CATALOG/);assert.ok(!submit(tree)||submit(tree).props.disabled);
});

for(const [name,order,accounts,expected]of [
 ['structured',{payment_method:'manual_transfer',payment_account_id:ACCOUNT},[account],ACCOUNT],
 ['legacy upgrade notes',{payment_method:'manual_transfer',notes:`Selected account: ${ACCOUNT} [Upgrade dari junior]`},[account],ACCOUNT],
 ['unknown account',{payment_method:'manual_transfer',payment_account_id:OTHER},[account],null],
 ['no account',{payment_method:'manual_transfer'},[account],null],
 ['inactive',{payment_method:'manual_transfer',payment_account_id:ACCOUNT},[{...account,is_active:false}],null],
 ['bad structured does not downgrade to notes',{payment_method:'manual_transfer',payment_account_id:'bad',notes:`Selected account: ${ACCOUNT}`},[account],null],
 ['legacy removed gateway',{payment_method:'duitku_sandbox',payment_account_id:ACCOUNT},[account],null],
 ['duplicate catalog account',{payment_method:'manual_transfer',payment_account_id:ACCOUNT},[account,account],null],
 ['ewallet versus bank',{payment_method:'ewallet',payment_account_id:ACCOUNT},[account],null],
 ['bank versus ewallet',{payment_method:'bank_transfer',payment_account_id:ACCOUNT},[{...account,method_type:'ewallet'}],null],
 ['unexpected instructions',{payment_method:'manual_transfer',payment_account_id:ACCOUNT},[{...account,instructions:{private:'not text'}}],null],
])test('manual payment account exact binding: '+name,()=>{
 const f=harness().flow();assert.equal(f.resolveManualPaymentAccount(order,accounts)?.id||null,expected);
});
for(const [status,granted,expected]of [['paid',false,'access_review'],['confirmed',null,'access_review'],['paid',true,'access_ready'],['pending',true,'pending'],['expired',false,'expired']])test('payment status does not invent access: '+status+'/'+granted,()=>{
 assert.equal(harness().flow().getCheckoutPaymentState({status,access_granted:granted}),expected);
});
const paymentFile='src/app/[locale]/(marketing)/pembeli/payment/[orderId]/page.tsx';
test('actual payment UI never substitutes the first bank for a different bound account',async()=>{
 const h=harness({order:{id:ORDER,status:'pending',payment_method:'manual_transfer',payment_account_id:OTHER,amount:100000}});const tree=await readyPayment(h);assert.doesNotMatch(text(tree),/Synthetic Bank|00000/);
});
test('actual paid-without-grant UI says review, not payment+access complete',async()=>{
 const h=harness({order:{id:ORDER,status:'paid',access_granted:false,amount:100000,payment_method:'manual_transfer'}});const tree=await readyPayment(h);assert.doesNotMatch(text(tree),/Mulai Belajar|Pembayaran Berhasil!/);assert.match(text(tree),/akses.*(?:diperiksa|diverifikasi)|peninjauan/i);
});
test('actual legacy removed-gateway payment is quarantined: no manual bank instructions, proof upload or live gateway action',async()=>{
 const h=harness({order:{id:ORDER,status:'pending',payment_method:'duitku_sandbox',amount:100000}});const tree=await readyPayment(h);assert.doesNotMatch(text(tree),/Silakan transfer|Synthetic Bank/);assert.equal(nodes(tree).filter(n=>n.type==='input'&&n.props.type==='file').length,0);assert.match(text(tree),/Provider pesanan belum dapat diverifikasi/);assert.equal(h.calls.filter(c=>/^(gateway|midtrans)-/.test(c[0])).length,0);
});
async function readyPayment(h,orderId=ORDER){h.render(paymentFile,{params:{orderId}});await h.settle();return h.render(paymentFile,{params:{orderId}});}

const actionsFile='src/app/(lms)/(dashboard)/admin/marketing/actions.ts';
for(const change of [{paymentMethod:'duitku_sandbox'},{paymentMethod:'duitku_production'},{paymentMethod:'arbitrary'},{tierType:'junior'},{notes:undefined},{notes:'prefix Selected account: '+ACCOUNT},{notes:`Selected account: ${ACCOUNT} trailing`}] )test('public legacy create refuses unsupported/unbound checkout before catalog/write '+JSON.stringify(change),async()=>{
 const h=harness(),r=await h.load(actionsFile).createCheckoutOrder({programId:PROGRAM,tierType:'expert',paymentMethod:'manual_transfer',notes:`Selected account: ${ACCOUNT}`,...change});assert.equal(r.success,false);assert.equal(r.outcome,'not_started');assert.equal(h.calls.filter(c=>c[0]==='from').length,0);
});
for(const auth of [{data:{user:{id:USER}}},{data:{user:{id:USER}},error:{message:'PRIVATE'}}])test('public legacy creation rejects ambiguous Auth before any catalog/elevated write '+JSON.stringify(auth),async()=>{
 const h=harness({auth}),r=await h.load(actionsFile).createCheckoutOrder({programId:PROGRAM,tierType:'expert',paymentMethod:'manual_transfer',notes:`Selected account: ${ACCOUNT}`});assert.equal(r.success,false);assert.equal(h.calls.filter(c=>c[0]==='from').length,0);
});
const pendingRow={id:ORDER,user_id:USER,program_id:PROGRAM,program_name:'Program',status:'pending',amount:100000,payment_proof_url:null};
for(const [name,result]of [['empty',{data:[],error:null}],['valid',{data:[pendingRow],error:null}]])test('actual checked pending read '+name+' returns explicit success',async()=>{
 const h=harness({pendingReadReceipt:result}),r=await h.load(actionsFile).getUserPendingOrder();assert.equal(r.success,true);assert.equal(r.order?.id||null,name==='valid'?ORDER:null);assert.ok(h.calls.some(c=>c[0]==='eq'&&c[2]==='user_id'&&c[3]===USER));
});
for(const result of [{data:[]},{data:[],error:{message:'PRIVATE DB'}},{data:null,error:null},{data:[{...pendingRow,user_id:OTHER}],error:null},{data:[{...pendingRow,status:'paid'}],error:null}])test('actual pending read does not turn failed/wrong-owner receipt into no orders '+JSON.stringify(result),async()=>{
 const h=harness({pendingReadReceipt:result}),r=await h.load(actionsFile).getUserPendingOrder();assert.equal(r.success,false);assert.equal(r.order,undefined);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
for(const auth of [{data:{user:{id:USER}}},{data:{user:{id:USER}},error:{message:'PRIVATE AUTH'}}])test('actual pending read requires strict fresh identity before DB read '+JSON.stringify(auth),async()=>{
 const h=harness({auth}),r=await h.load(actionsFile).getUserPendingOrder();assert.equal(r.success,false);assert.equal(h.calls.filter(c=>c[0]==='from').length,0);
});
test('actual payment read binds own identity and strips internal/provider columns',async()=>{
 const h=harness({orderRow:{...pendingRow,payment_method:'manual_transfer',admin_notes:'PRIVATE INTERNAL',provider_key:'PRIVATE KEY'}}),r=await h.load(actionsFile).getOrderForPayment(ORDER);assert.equal(r.success,true);assert.equal(r.order.id,ORDER);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);assert.ok(h.calls.some(c=>c[0]==='eq'&&c[2]==='user_id'&&c[3]===USER));
});
for(const r of [{data:{...pendingRow,payment_method:'manual_transfer'}},{data:{...pendingRow,user_id:OTHER,payment_method:'manual_transfer'},error:null},{data:{...pendingRow,id:OTHER,payment_method:'manual_transfer'},error:null},{data:{...pendingRow,payment_method:'manual_transfer'},error:{message:'PRIVATE'}}])test('actual payment read fails closed on mismatched/malformed receipt '+JSON.stringify(r),async()=>{
 const h=harness({orderReadReceipt:r}),v=await h.load(actionsFile).getOrderForPayment(ORDER);assert.equal(v.success,false);assert.equal(v.order,undefined);assert.doesNotMatch(JSON.stringify(v),/PRIVATE/);
});
for(const o of [{authThrows:true},{pendingFailure:true},{paidReadReceipt:{data:[],error:{message:'PRIVATE PAID'}}},{paidReadReceipt:{data:[]}},{accountsThrows:true}])test('actual checkout settles read failure without spinner, static fallback or a create button '+JSON.stringify(o),async()=>{
 const h=harness(o),t=await ready(h);assert.doesNotMatch(text(t),/PRIVATE|STATIC FALLBACK/);assert.match(text(t),/belum dapat/);assert.equal(submit(t),undefined);
});
test('actual program read uses explicit active public columns, not wildcard content',async()=>{
 const h=harness();await ready(h);const selections=h.calls.filter(c=>c[0]==='select'&&c[1]==='marketing_programs');assert.ok(selections.length);assert.ok(selections.every(c=>!c[2].includes('*')));assert.ok(h.calls.some(c=>c[0]==='eq'&&c[1]==='marketing_programs'&&c[2]==='is_active'&&c[3]===true));
});
for(const query of [`program=q&tier=expert`,`program=p&tier=junior&modules=${MODULE}`])test('actual checkout blocks stale state immediately on query change, before effects flush '+query,async()=>{
 const h=harness({query:'program=p&tier=expert'});await ready(h);h.setQuery(query);const t=h.render(),b=submit(t);assert.ok(!b||b.props.disabled,'Old program/tier must not stay payable for one paint after query navigation');if(b)await b.props.onClick();assert.equal(h.calls.filter(c=>['bundle','modular'].includes(c[0])).length,0);
});
test('actual stale program response cannot overwrite the newly selected program',async()=>{
 let release;const deferred=new Promise(r=>{release=r;});const h=harness({query:'program=p&tier=expert',programReceipt:filters=>filters.some(([k,v])=>k==='slug'&&v==='p')?deferred:{data:{...program,id:OTHER,slug:'q',name:'Program Q'},error:null}});
 await ready(h);h.setQuery('program=q&tier=expert');h.render();await h.settle();let t=h.render();assert.match(text(t),/Program Q/);release({data:program,error:null});await h.settle();t=h.render();assert.match(text(t),/Program Q/);
});
test('actual checkout offers only manual transfer and Midtrans and never labels a manual order as gateway',async()=>{
 const h=harness({query:'program=p&tier=expert'});let t=await ready(h);const radios=nodes(t).filter(n=>n.type==='input'&&n.props.name==='paymentMethodType').map(n=>n.props.value);assert.deepEqual(radios,['manual_transfer','midtrans']);assert.doesNotMatch(text(t),/Duitku/i);assert.equal(nodes(t).some(n=>n.type==='select'&&['gatewayAccountId','gatewayChannelCode'].includes(n.props.name)),false);assert.equal(h.calls.filter(c=>['bundle','modular'].includes(c[0])||/^gateway-/.test(c[0])).length,0);
});
for(const size of [1,50])test('actual modular UI sends exact '+size+' IDs, no client price and never whole-bundle fallback',async()=>{
 const ids=Array.from({length:size},(_,i)=>id(500+i)),items=receipt(ids).data.items;
 const h=harness({query:`program=p&tier=junior&modules=${ids.join(',')}`,catalog:ids.map((m,i)=>({...catalog[0],id:m,sort_order:i})),modular:{success:true,orderId:ORDER,amount:size*100000,status:'pending',isIdempotentReplay:false,items}});
 const b=submit(await ready(h));assert.ok(b);assert.equal(b.props.disabled,false);await b.props.onClick();const call=h.calls.find(c=>c[0]==='modular');assert.ok(call);assert.deepEqual([...call[1].moduleIds].sort(),ids.slice().sort());assert.equal(call[1].amount,undefined);assert.equal(call[1].price,undefined);assert.ok(call[1].requestKey.length>=16);assert.equal(h.calls.filter(c=>c[0]==='bundle').length,0);assert.deepEqual(h.nav,[`/pembeli/payment/${ORDER}`]);
});
test('actual valid bundle receipt navigates once; no repeated create after acknowledgment',async()=>{
 const h=harness({query:'program=p&tier=expert'}),b=submit(await ready(h));assert.ok(b);await b.props.onClick();await b.props.onClick();assert.deepEqual(h.nav,[`/pembeli/payment/${ORDER}`]);assert.equal(h.calls.filter(c=>c[0]==='bundle').length,1);assert.equal(h.calls.filter(c=>c[0]==='modular').length,0);
});
for(const o of [{bundleThrows:true},{bundle:{success:false,error:'PRIVATE'}},{bundle:{success:'yes',orderId:ORDER}}])test('legacy bundle ambiguous outcome never enables automatic repeat '+JSON.stringify(o),async()=>{
 const h=harness({query:'program=p&tier=expert',...o}),b=submit(await ready(h));assert.ok(b);await b.props.onClick();await b.props.onClick();const t=h.render();assert.equal(h.nav.length,0);assert.equal(h.calls.filter(c=>c[0]==='bundle').length,1);assert.equal(submit(t)?.props.disabled,true);assert.doesNotMatch(text(t),/PRIVATE/);
});
test('actual payment GET throw settles into safe read error, not infinite loading',async()=>{
 const h=harness({orderThrows:true}),t=await readyPayment(h);assert.match(text(t),/belum dapat diverifikasi/);assert.doesNotMatch(text(t),/PRIVATE|Memuat detail/);assert.equal(nodes(t).filter(n=>n.type==='input'&&n.props.type==='file').length,0);
});
test('actual stale payment response cannot overwrite another order route',async()=>{
 let release;const deferred=new Promise(r=>{release=r;});const h=harness({order:orderId=>orderId===ORDER?deferred:{success:true,order:{id:OTHER,status:'pending',payment_method:'manual_transfer',payment_account_id:ACCOUNT,amount:77000}}});
 await readyPayment(h);let t=await readyPayment(h,OTHER);assert.match(text(t),/77[.,]000/);release({success:true,order:{id:ORDER,status:'pending',payment_method:'manual_transfer',payment_account_id:ACCOUNT,amount:11000}});await h.settle();t=h.render(paymentFile,{params:{orderId:OTHER}});assert.match(text(t),/77[.,]000/);assert.doesNotMatch(text(t),/11[.,]000/);
});
for(const order of [{status:'rejected'},{status:'pending',payment_proof_url:'synthetic/proof.png'},{status:'cancelled'},{status:'refunded'},{status:'expired'}])test('actual '+order.status+' payment copy never asks paid buyer to transfer again or invents refund/no-liability assurance',async()=>{
 const h=harness({order:{id:ORDER,payment_method:'manual_transfer',payment_account_id:ACCOUNT,amount:100000,...order}}),t=await readyPayment(h);assert.doesNotMatch(text(t),/Silakan transfer|Silakan lakukan transfer|sedang dalam proses pengembalian|tidak ada tagihan menggantung/i);if(['cancelled','refunded','expired'].includes(order.status))assert.equal(nodes(t).filter(n=>n.type==='input'&&n.props.type==='file').length,0);
});
// Independent-review regressions: hold OLD callbacks, not only the freshly rendered button.
for(const query of ['program=p&tier=complete',`program=p&tier=expert&modules=${MODULE}`])test('I01 saved checkout callback cannot dispatch old intent after another committed query '+query,async()=>{
 const h=harness({query:'program=p&tier=expert'}),old=submit(await ready(h));assert.ok(old);h.setQuery(query);await ready(h);await old.props.onClick();assert.equal(h.calls.filter(c=>['bundle','modular'].includes(c[0])).length,0);assert.equal(h.nav.length,0);
});
for(const field of ['tier','account'])test('I01 saved callback also rejects changed '+field+' without URL change',async()=>{
 const h=harness({query:'program=p&tier=expert',accounts:[account,{...account,id:OTHER}]}),tree=await ready(h),old=submit(tree);const change=nodes(tree).find(n=>n.type==='input'&&n.props.name===field&&n.props.value===(field==='tier'?'complete':OTHER));assert.ok(change);change.props.onChange({target:{value:OTHER}});h.render();await old.props.onClick();assert.equal(h.calls.filter(c=>['bundle','modular'].includes(c[0])).length,0);
});
for(const kind of ['bundle','modular'])test('I01 in-flight '+kind+' receipt cannot navigate over changed query; keeps review barrier',async()=>{
 let release;const pending=new Promise(r=>{release=r;});const h=harness(kind==='bundle'?{query:'program=p&tier=expert',bundle:()=>pending}:{modular:()=>pending});const old=submit(await ready(h));assert.ok(old);const work=old.props.onClick();h.setQuery('program=p&tier=complete');await ready(h);release(kind==='bundle'?{success:true,orderId:ORDER}:{success:true,orderId:ORDER,amount:100000,status:'pending',isIdempotentReplay:false,items:receipt().data.items});await work;assert.equal(h.nav.length,0);const tree=h.render(),button=submit(tree);assert.ok(!button||button.props.disabled);assert.match(text(tree),/Periksa|periksa/);assert.equal(h.calls.filter(c=>['bundle','modular'].includes(c[0])).length,1);
});
test('I01 unmounted checkout cannot navigate or set state on a late create acknowledgment',async()=>{
 let release;const pending=new Promise(r=>{release=r;});const h=harness({query:'program=p&tier=expert',bundle:()=>pending}),old=submit(await ready(h));const work=old.props.onClick();h.unmount();release({success:true,orderId:ORDER});await work;assert.equal(h.nav.length,0);assert.equal(h.calls.filter(c=>c[0]==='postUnmountSetter').length,0);
});
const manualOrder=orderId=>({id:orderId,status:'pending',payment_method:'manual_transfer',payment_account_id:ACCOUNT,amount:100000});
for(const kind of ['cancel','upload'])for(const phase of ['before-passive-effects','after-loaded'])test('I02 held '+kind+' callback cannot mutate A or acknowledge B '+phase,async()=>{
 const h=harness({order:orderId=>({success:true,order:manualOrder(orderId)})});let tree=await readyPayment(h);if(kind==='upload'){const file=nodes(tree).find(n=>n.type==='input'&&n.props.type==='file');file.props.onChange({target:{files:[new File(['synthetic A'],'a.png',{type:'image/png'})]}});tree=h.render(paymentFile,{params:{orderId:ORDER}});}
 const old=nodes(tree).find(n=>n.type==='button'&&n.props.onClick&&(kind==='cancel'?/Batalkan Pesanan Ini/:/Upload Bukti Pembayaran/).test(text(n)));assert.ok(old);tree=h.render(paymentFile,{params:{orderId:OTHER}});if(phase==='after-loaded'){await h.settle();tree=h.render(paymentFile,{params:{orderId:OTHER}});}await old.props.onClick();assert.equal(h.calls.filter(c=>c[0]===kind).length,0);if(phase==='after-loaded'){tree=h.render(paymentFile,{params:{orderId:OTHER}});assert.doesNotMatch(text(tree),/Pesanan Telah Dibatalkan|berhasil diupload/);}
});
test('I02 valid current cancellation changes only its own order',async()=>{
 const h=harness({order:manualOrder(ORDER)}),tree=await readyPayment(h),b=nodes(tree).find(n=>n.type==='button'&&/Batalkan Pesanan Ini/.test(text(n)));assert.ok(b);await b.props.onClick();assert.equal(h.calls.filter(c=>c[0]==='cancel').length,1);assert.equal(h.calls.find(c=>c[0]==='cancel')[1],ORDER);assert.match(text(h.render(paymentFile,{params:{orderId:ORDER}})),/Pesanan Telah Dibatalkan/);
});
test('I02 late A upload acknowledgment cannot mark B successful or clear B active operation',async()=>{
 let releaseA,releaseB;const a=new Promise(r=>{releaseA=r;}),b=new Promise(r=>{releaseB=r;});
 const h=harness({order:orderId=>({success:true,order:manualOrder(orderId)}),upload:orderId=>orderId===ORDER?a:b});
 async function start(orderId){let t=await readyPayment(h,orderId);nodes(t).find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[new File(['synthetic'],'proof.png',{type:'image/png'})]}});t=h.render(paymentFile,{params:{orderId}});const button=nodes(t).find(n=>n.type==='button'&&/Upload Bukti Pembayaran/.test(text(n)));assert.ok(button);return {work:button.props.onClick()};}
 const first=await start(ORDER),second=await start(OTHER);assert.equal(h.calls.filter(c=>c[0]==='upload').length,2);releaseA({success:true});await first.work;let t=h.render(paymentFile,{params:{orderId:OTHER}});assert.doesNotMatch(text(t),/berhasil diupload/);const button=nodes(t).find(n=>n.type==='button'&&n.props.onClick?.name==='handleUploadProof');assert.ok(button,'Busy upload button is still rendered with a spinner, without its idle text');assert.equal(button.props.disabled,true,'A cleanup must not unlock the B operation');releaseB({success:true});await second.work;t=h.render(paymentFile,{params:{orderId:OTHER}});assert.match(text(t),/berhasil diupload/);
});
for(const o of [{accountReadReceipt:{data:null,error:{message:'PRIVATE ACCOUNT DB'}}},{accountReadReceipt:{data:[account]}},{accountReadReceipt:{data:[account],error:{message:'PRIVATE'}}},{accountDbThrows:true}])test('I03 real checked account action through UI settles DB/envelope failure '+JSON.stringify(o),async()=>{
 const h=harness({realAccounts:true,...o}),tree=await ready(h);assert.match(text(tree),/belum dapat diperiksa|belum dapat dimuat/);assert.doesNotMatch(text(tree),/Memuat rekening|PRIVATE/);assert.equal(submit(tree),undefined);assert.ok(h.calls.some(c=>c[0]==='from'&&c[1]==='payment_accounts'));
});
test('I03 real successful empty account read is loaded-empty, not perpetual loading',async()=>{
 const h=harness({realAccounts:true,accountReadReceipt:{data:[],error:null}}),tree=await ready(h);assert.match(text(tree),/Belum ada rekening pembayaran aktif/);assert.doesNotMatch(text(tree),/Memuat rekening/);assert.ok(!submit(tree)||submit(tree).props.disabled);assert.ok(nodes(tree).some(n=>n.type==='button'&&/Muat Ulang Rekening/.test(text(n))));
});
test('I03 checked account action returns a safe literal-null-error DTO on valid catalog',async()=>{
 const h=harness({realAccounts:true}),actions=h.load(actionsFile);assert.equal(typeof actions.getCheckoutPaymentAccounts,'function');const r=await actions.getCheckoutPaymentAccounts();assert.equal(r.success,true);assert.equal(r.accounts[0].id,ACCOUNT);assert.ok(h.calls.filter(c=>c[0]==='select'&&c[1]==='payment_accounts').every(c=>!c[2].includes('*')));
});
for(const tier of ['expert','complete'])test('M01 invalid '+tier+' selection has visible form-level error and safe reselect link',async()=>{
 const h=harness({query:`program=p&tier=${tier}&modules=${MODULE}`}),tree=await ready(h);assert.ok(nodes(tree).some(n=>n.props?.role==='alert'&&/tidak valid/i.test(text(n))));assert.ok(nodes(tree).some(n=>n.type==='a'&&n.props.href==='/belajar-mandiri/p'));assert.ok(!submit(tree)||submit(tree).props.disabled);
});
test('M02 rejected order never offers cancellation unsupported by real action',async()=>{
 const h=harness({order:{...manualOrder(ORDER),status:'rejected'},orderRow:{...pendingRow,status:'rejected'}}),tree=await readyPayment(h);assert.equal(nodes(tree).filter(n=>n.type==='button'&&/Batalkan Pesanan Ini/.test(text(n))).length,0);const r=await h.load(actionsFile).cancelCheckoutOrder(ORDER);assert.equal(r.success,false);assert.match(r.error,/Hanya pesanan berstatus Menunggu/);assert.equal(h.calls.filter(c=>c[0]==='cancel').length,0);
});

test('actual proof handler serializes clicks and does not treat a truthy receipt as success',async()=>{
 let release;const deferred=new Promise(r=>{release=r;});const h=harness({order:{id:ORDER,status:'pending',payment_method:'manual_transfer',payment_account_id:ACCOUNT,amount:100000},upload:()=>deferred});let t=await readyPayment(h);const file=nodes(t).find(n=>n.type==='input'&&n.props.type==='file');assert.ok(file);file.props.onChange({target:{files:[new File(['synthetic'],'proof.png',{type:'image/png'})]}});t=h.render(paymentFile,{params:{orderId:ORDER}});const b=nodes(t).find(n=>n.type==='button'&&typeof n.props.onClick==='function'&&/Upload Bukti Pembayaran/.test(text(n)));assert.ok(b);const first=b.props.onClick(),second=b.props.onClick();assert.equal(h.calls.filter(c=>c[0]==='upload').length,1);release({success:'yes'});await Promise.all([first,second]);t=h.render(paymentFile,{params:{orderId:ORDER}});assert.doesNotMatch(text(t),/berhasil diupload/);assert.match(text(t),/belum dapat dipastikan/);assert.equal(h.nav.length,0);
});
