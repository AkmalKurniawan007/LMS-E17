const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const configCache = new Map();
function load(file, mocks = {}, cache = new Map()) {
  const absolute = path.resolve(root, file);
  // Issued config identity is process-local, as in production module loading.
  if (absolute.endsWith('/midtrans-checkout-config.server.ts')) cache = configCache;
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const mod = new Module(absolute, module); cache.set(absolute, mod);
  mod.filename = absolute; mod.paths = module.paths;
  mod.require = key => {
    if (Object.hasOwn(mocks, key)) return mocks[key];
    if (key === 'server-only') return {};
    if (key === 'node:crypto') return require(key);
    if (['./enrollment-authority.server','./access-tier'].includes(key)) return load(path.resolve(path.dirname(absolute), key + '.ts'), mocks, cache);
    if (key.startsWith('./midtrans-')) return load(path.resolve(path.dirname(absolute), key + '.ts'), mocks, cache);
    if (key.startsWith('@/lib/payments/midtrans')) return load('src/lib/payments/' + key.split('/').at(-1) + '.ts', mocks, cache);
    throw Error('Forbidden dependency: ' + key);
  };
  mod._compile(ts.transpileModule(fs.readFileSync(absolute, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText, absolute);
  return mod.exports;
}
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
function fixture() {
  const config = load('src/lib/payments/midtrans-checkout-config.server.ts').getMidtransCheckoutConfig({MIDTRANS_SERVER_KEY:'SB-Mid-server-test',MIDTRANS_SIGNATURE_SECRET_KEY:'dummy-signature-secret-distinct',NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:'SB-Mid-client-test',MIDTRANS_MERCHANT_ID:'merchant',MIDTRANS_GATEWAY_ACCOUNT_ID:id(4)});
  const selectors = {programId:id(2),orderKind:'bundle',tierType:'expert',moduleIds:[]};
  const quote = {contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',pricing_rule:'verified-package-difference-v1',user_id:id(1),program_id:id(2),program_name:'Program',order_kind:'bundle',tier_type:'expert',tier_label:'Expert',module_ids:[],items:[],gross_amount:200000,credit_amount:0,amount:200000,currency:'IDR',source:{},quote_hash:'a'.repeat(64)};
  const original = {...quote,scope_hash:'b'.repeat(64),order_id:id(3),intent_id:id(5),gateway_account_id:id(4),config_identity:config.configIdentity,activation_id:id(6)};
  const intent = {...original,is_idempotent_replay:false};
  const binding = {contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',invoice_id:id(7),order_id:id(3),user_id:id(1),program_id:id(2),gateway_account_id:id(4),config_identity:config.configIdentity,activation_id:id(6),merchant_code:'merchant',merchant_order_id:'mt2_'+id(3),amount:200000,currency:'IDR',scope_hash:'b'.repeat(64),expires_at:new Date(Date.now()+3600000).toISOString(),settlement_event_id:id(8),outbox_event_id:id(9),quote:original};
  const read = {contract_version:2,order_id:id(3),program_id:id(2),order_kind:'bundle',tier_type:'expert',pricing_rule:'verified-package-difference-v1',amount:200000,gross_amount:200000,credit_amount:0,currency:'IDR',source_order_id:null,scope_hash:'b'.repeat(64),quote_hash:'a'.repeat(64),invoice_id:null,instructions:null,payment_state:'awaiting',material_state:'unavailable',class_state:'awaiting_placement',can_continue:false,can_reconcile:false,review_reason:null};
  const observation = {contract_version:2,invoice_id:id(7),order_id:id(3),scope_hash:'b'.repeat(64),gateway_account_id:id(4),config_identity:config.configIdentity,merchant_order_id:binding.merchant_order_id,merchant_code:'merchant',environment:'sandbox',amount:200000,currency:'IDR',transaction_id:'transaction',transaction_status:'settlement',fraud_status:null,payment_type:'bank_transfer',observed_at:new Date().toISOString(),response_digest:'c'.repeat(64)};
  const settlement = {contract_version:2,invoice_id:id(7),order_id:id(3),scope_hash:'b'.repeat(64),gateway_account_id:id(4),config_identity:config.configIdentity,user_id:id(1),program_id:id(2),merchant_order_id:binding.merchant_order_id,transaction_id:'transaction',amount:200000,currency:'IDR',environment:'sandbox',payment_recorded:true,material_state:'available',class_state:'awaiting_placement',replayed:false,settlement_event_id:id(8),outbox_event_id:id(9),review_reason:null};
  return {config,selectors,quote,intent,binding,read,observation,settlement,input:{...selectors,requestKey:'request-key-123456',expectedQuoteHash:quote.quote_hash}};
}
function harness(options = {}) {
  const f = fixture(), events = []; let prepared = null, result = null, settled = null;
  const observations = new Map();
  const handlers = options.handlers || {};
  const wire = value => JSON.parse(JSON.stringify(value));
  const ok = data => wire({data,error:null});
  const sessionRpcs = new Set(['quote_midtrans_checkout_v2','create_midtrans_checkout_intent_v2','get_midtrans_checkout_v2','cancel_midtrans_checkout_v2']);
  const serviceRpcs = new Set(['prepare_midtrans_invoice_v2','midtrans_invoice_binding_v2','record_midtrans_invoice_result_v2','record_midtrans_status_observation_v2','settle_midtrans_invoice_v2']);
  const rpc = async (role,name,args) => {
    if (!(role==='session'?sessionRpcs:serviceRpcs).has(name)) throw Error('Forbidden RPC role '+role+':'+name);
    if (role==='session') {
      const user=options.authResponse?.data?.user?.id??id(1), profile=options.profileResponse?.data??{id:id(1),role:options.role??null};
      if(user!==id(1)||profile.id!==user)throw Error('Forbidden session identity');
      if(['quote_midtrans_checkout_v2','create_midtrans_checkout_intent_v2'].includes(name)&&['admin','mentor'].includes(profile.role))throw Error('Buyer RPC required');
      if(['get_midtrans_checkout_v2','cancel_midtrans_checkout_v2'].includes(name)&&(args.p_order_id!==id(3)||(options.otherOwner&&profile.role!=='admin')))throw Error('Reader authority required');
    }
    const invoiceRpcs=['midtrans_invoice_binding_v2','record_midtrans_invoice_result_v2','record_midtrans_status_observation_v2','settle_midtrans_invoice_v2'];
    if(invoiceRpcs.includes(name)&&args.p_invoice_id!==id(7))throw Error('Wrong invoice argument');
    events.push(name);
    if (handlers[name]) {
      // Snapshot synchronous handlers BEFORE any await: real wire responses never alias rows.
      const response=handlers[name](wire(args),f,events);
      return response&&typeof response.then==='function'?wire(await response):wire(response);
    }
    switch(name) {
      case 'quote_midtrans_checkout_v2': return ok(f.quote);
      case 'create_midtrans_checkout_intent_v2': return ok(f.intent);
      case 'prepare_midtrans_invoice_v2': {
        if(args.p_order_id!==id(3)||args.p_gateway_account_id!==f.config.gatewayAccountId)throw Error('Preparation account/order mismatch');
        if(prepared){
          if(args.p_expires_at!==prepared.expires_at||args.p_merchant_order_id!==prepared.merchant_order_id||args.p_gateway_account_id!==prepared.gateway_account_id)throw Error('Existing/UNKNOWN attempt must reconcile, never redispatch');
          return ok({contract_version:2,created_now:false,binding:prepared});
        }
        prepared=wire({...f.binding,expires_at:args.p_expires_at,merchant_order_id:args.p_merchant_order_id});
        f.binding=wire(prepared);f.read.invoice_id=id(7);f.read.can_reconcile=true;
        return ok({contract_version:2,created_now:true,binding:prepared});
      }
      case 'midtrans_invoice_binding_v2': return ok(f.binding);
      case 'get_midtrans_checkout_v2': return ok({...f.read});
      case 'record_midtrans_invoice_result_v2': {
        const replayed=result!==null;
        if(replayed&&JSON.stringify(result)!==JSON.stringify(args.p_result))throw Error('Immutable Snap result');
        result=wire(args.p_result);
        if(result.outcome==='instructions'){f.read.instructions={snap_token:result.snap_token,redirect_url:result.redirect_url};f.read.can_continue=true;}
        return ok({contract_version:2,invoice_id:id(7),order_id:id(3),scope_hash:f.binding.scope_hash,outcome:result.outcome,replayed});
      }
      case 'record_midtrans_status_observation_v2': {
        const observation=args.p_observation,key=JSON.stringify(observation),replayed=observations.has(key);
        const outcome=load('src/lib/payments/midtrans-checkout-validation.server.ts').classifyMidtransObservation(observation);
        const observationId=observations.get(key)?.observation_id??id(10+observations.size);
        const ack={contract_version:2,invoice_id:id(7),observation_id:observationId,outcome,replayed};observations.set(key,wire(ack));
        if(['refund','partial_refund'].includes(observation.transaction_status)||['challenge','deny'].includes(observation.fraud_status))Object.assign(f.read,{payment_state:'needs_review',material_state:'needs_review',class_state:'needs_review',review_reason:'financial_provenance_invalid',instructions:null,can_continue:false});
        return ok(ack);
      }
      case 'settle_midtrans_invoice_v2': {
        if(![...observations.values()].some(x=>x.observation_id===args.p_observation_id&&x.outcome==='paid_candidate'))throw Error('Paid observation required');
        if(settled)return ok({...settled,replayed:true});
        f.read.payment_state='received'; f.read.material_state='available';f.read.instructions=null;f.read.can_continue=false;settled=wire(f.settlement);return ok(settled);
      }
      case 'cancel_midtrans_checkout_v2': {
        if(args.p_expected_scope_hash!==f.read.scope_hash)throw Error('Cancellation scope mismatch');
        const cancelled=f.read.invoice_id===null&&['awaiting','closed'].includes(f.read.payment_state),replayed=f.read.payment_state==='closed';
        if(cancelled)Object.assign(f.read,{payment_state:'closed',instructions:null,can_continue:false});
        return ok({contract_version:2,order_id:id(3),scope_hash:f.binding.scope_hash,cancelled,outcome:cancelled?'cancelled':'requires_review',invoice_id:f.read.invoice_id,replayed});
      }
      default: throw Error('Unexpected RPC '+name);
    }
  };
  function from(role,table) {
    const contracts={session:{users:['id,role',{id:id(1)}],checkout_orders:['id,user_id',{id:id(3),user_id:id(1)}]},service:{payment_invoices:['id',{merchant_order_id:f.binding.merchant_order_id,payment_method:'midtrans',contract_version:2,gateway_account_id:f.config.gatewayAccountId,merchant_code:f.config.merchantId,environment:'sandbox'}]}};
    const contract=contracts[role][table];if(!contract)throw Error('Forbidden table '+role+':'+table);
    events.push('from:'+table);const filters={};let columns;
    const deny=()=>{throw Error('Forbidden direct DML');};
    const q={select(value){columns=value;return q},eq(k,v){filters[k]=v;return q},abortSignal(){return q},insert:deny,update:deny,upsert:deny,delete:deny,async maybeSingle(){
      if(columns!==contract[0]||JSON.stringify(Object.keys(filters).sort())!==JSON.stringify(Object.keys(contract[1]).sort())||Object.entries(contract[1]).some(([k,v])=>filters[k]!==v))throw Error('Query contract mismatch '+table);
      events.push('complete:'+table);
      if(table==='users')return wire(options.profileResponse || ok({id:id(1),role:options.role??null}));
      if(table==='checkout_orders')return ok(options.otherOwner?null:{id:id(3),user_id:id(1)});
      if(table==='payment_invoices')return wire(options.invoiceResponse || ok({id:id(7)}));
    }};return q;
  }
  const session={auth:{async getUser(){events.push('auth');return wire(options.authResponse || ok({user:{id:id(1),user_metadata:{role:'admin'}}}));}},from:table=>from('session',table),rpc:(name,args)=>rpc('session',name,args)};
  const service={from:table=>from('service',table),rpc:(name,args)=>rpc('service',name,args)};
  const deps={sessionFactory:async()=>session,serviceFactory:()=>{events.push('service');return service;},config:()=>f.config,create:async()=>{events.push('POST');if(options.createError)throw Error('lost 201');return {token:'snap_token_123',redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/snap_token_123'};},inquire:async()=>{events.push('GET');return wire(f.observation);},
    // Fake-only provider cancellation seams (never network). Default false; tests may override via options.
    cancelCore:async(...a)=>{events.push('CORE_CANCEL');return options.cancelCore?options.cancelCore(...a):false;},cancelToken:async(...a)=>{events.push('TOKEN_CANCEL');return options.cancelToken?options.cancelToken(...a):false;}};
  const mocks={'@/utils/supabase/server':{createClient:()=>{throw Error('Forbidden real session')}},'@/utils/supabase/admin':{createAdminClient:()=>{throw Error('Forbidden real service')}}};
  const app=()=>load('src/lib/payments/midtrans-checkout.server.ts',mocks);
  const fulfillment=()=>load('src/lib/payments/midtrans-fulfillment.server.ts',mocks);
  return {f,events,deps,app,fulfillment,session,service};
}
module.exports={load,id,fixture,harness};
