'use strict';
const crypto=require('node:crypto');
const PROJECT='qkvjkcakxwiwmevgrgku',MIGRATION='midtrans_sandbox_schema_v2';
const BASE='supabase/drafts/midtrans-gateway/';
const MANIFEST='.superpowers/sdd/2026-11-13-midtrans-gateway/final-review-combo-1-sha256.json';
const SETUP='.superpowers/sdd/2026-11-15-midtrans-sandbox-setup/setup-before-sql-sha256.json';
const INCLUDES=['00_preflight.sql','01_schema.sql','02_checkout.sql','03_settlement.sql','04_lifecycle.sql'];
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
function guard(ok,code){if(!ok)throw Error(code);}
function validateTarget(entry,mode){
 guard(['metadata','migrations'].includes(mode),'mode');guard(entry?.name===`e17_production_${PROJECT}_${mode}`,'connection');
 let u;try{u=new URL(entry.config.url);}catch{throw Error('target');}
 guard(u.origin==='https://mcp.supabase.com'&&u.pathname==='/mcp'&&!u.username&&!u.password&&!u.hash,'origin');
 guard(u.searchParams.getAll('project_ref').length===1&&u.searchParams.get('project_ref')===PROJECT,'project');
 guard([...u.searchParams.keys()].every(k=>['project_ref','read_only','features'].includes(k))&&u.searchParams.getAll('read_only').length<=1,'options');
 guard(u.searchParams.getAll('features').length===1&&u.searchParams.get('features')==='database','database features');
 guard(mode==='metadata'?u.searchParams.get('read_only')==='true':[null,'false'].includes(u.searchParams.get('read_only')),'role mode');
}
function expandApply(apply,sources){
 const want=['\\set ON_ERROR_STOP on',...INCLUDES.map(f=>'\\ir '+f)];let index=0;
 const query=apply.split(/\n/).map(line=>{
  if(!line.includes('\\'))return line;
  guard(line===want[index++],'psql directive');
  if(line==='\\set ON_ERROR_STOP on')return '';
  const source=sources[line.slice(4)];guard(typeof source==='string'&&!/^\s*\\/m.test(source),'include directive');return source;
 }).join('\n');
 guard(index===6&&/\bBEGIN;/.test(query)&&/COMMIT;\s*$/.test(query),'transaction/includes');
 guard(!/\b(?:pg_read_file|pg_read_binary_file|lo_import|lo_export|dblink|COPY\s+[\s\S]*?PROGRAM)\s*\(/i.test(query),'server filesystem');return query;
}
function buildBundle(read){
 const m=read(MANIFEST),s=read(SETUP);
 guard(hash(m)==='13cf31979ed23efb5a8ba6860e936226b92c065040cecaef3f357037295e19bd','accepted manifest');
 guard(hash(s)==='50bf014e93fa68aac852f7b92f6a8b7e2730c154d7189e091ec7faa654b6fa1a','setup manifest');
 const accepted=JSON.parse(m),setup=JSON.parse(s),sources={},hashes={};
 function pinned(p){const text=read(p),h=hash(text);guard(accepted[p]===h,'accepted source hash');if(p in setup)guard(setup[p]===h,'setup source hash');hashes[p]=h;return text;}
 const apply=pinned(BASE+'apply.sql');for(const f of INCLUDES)sources[f]=pinned(BASE+f);
 const collector=pinned(BASE+'05_verify_read_only.sql'),catalog=pinned(BASE+'collector-catalog.sql');
 const expanded=expandApply(apply,sources);
 guard(expanded.split('\nBEGIN;\n').length===2,'single transaction start');
 const query=expanded.replace('\nBEGIN;\n',"\nBEGIN;\nSET LOCAL lock_timeout='5s';\nSET LOCAL statement_timeout='60s';\n").replace(/COMMIT;\s*$/,"NOTIFY pgrst, 'reload schema';\nCOMMIT;\n");
 const baseline=JSON.parse(sources['00_preflight.sql'].match(/\$baseline\$([\s\S]*?)\$baseline\$/)[1]);
 const verify='BEGIN READ ONLY;\n'+collector.replace(/^\\set ON_ERROR_STOP on\r?\n/m,'')+'\nCOMMIT;';guard(!/^\s*\\/m.test(verify),'collector directive');
 return Object.freeze({query,verify,catalog,baseline,sourceHashes:Object.freeze(hashes),sourceSha256:hash(JSON.stringify(hashes)),payloadSha256:hash(query),schemaCacheNotifyAdded:true});
}
function decode(response){
 guard(response&&response.isError!==true&&!response.error,'native error');let v=response.structuredContent;
 if(v===undefined){v=response.content?.filter(c=>c.type==='text').map(c=>c.text).join('\n');}
 for(let i=0;i<4;i++){
  if(typeof v==='string'){const match=v.match(/(?:^|\n)<untrusted-data-([^>]+)>\s*([\s\S]*?)\s*<\/untrusted-data-\1>/);if(match)v=match[2];try{v=JSON.parse(v);}catch{throw Error('native envelope');}}
  guard(v&&typeof v==='object'&&!v.error&&v.isError!==true,'native error');if('result'in v){v=v.result;continue;}return v;
 }throw Error('native envelope');
}
function compareCatalog(actual,expected){
 const diagnostics=[];
 for(const section of ['tables','columns','constraints','indexes','policies','triggers','functions']){
  const rows=actual?.[section];if(!Array.isArray(rows)){diagnostics.push(section);continue;}
  const wanted=expected[section].map(row=>{
   const x={...row};if(section==='tables'){delete x.schema;x.force=x.force_rls;delete x.force_rls;}
   if(section==='triggers')delete x.function;
   if(section==='functions')for(const k of ['schema','name','identity_arguments','return_type','body_md5'])delete x[k];return x;
  });
  const deep=x=>Array.isArray(x)?x.map(deep):x!==null&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,deep(x[k])])):x;
  const canonical=x=>JSON.stringify(deep(x));
  if(JSON.stringify(rows.map(canonical).sort())!==JSON.stringify(wanted.map(canonical).sort()))diagnostics.push(section);
 }
 return {passed:diagnostics.length===0,diagnostics,executorProof:false};
}
const SUPPLEMENT=['volatility','parallel','strict','leakproof','effective_execute'];
const ROLES=['anon','authenticated','service_role'];
async function readSnapshot(bundle,call){
 async function single(query){const rows=decode(await call('execute_sql',{query:'BEGIN READ ONLY;\n'+query+'\nCOMMIT;'}));guard(Array.isArray(rows)&&rows.length===1&&rows[0]&&typeof rows[0]==='object'&&Object.keys(rows[0]).length===1,'metadata envelope');return Object.values(rows[0])[0];}
 const raw=await single(bundle.catalog);guard(raw&&Array.isArray(raw.functions),'catalog functions');
 const signatures=bundle.baseline.functions.filter(f=>SUPPLEMENT.some(k=>Object.hasOwn(f,k))).map(f=>f.signature);
 guard(new Set(signatures).size===signatures.length&&signatures.length>0,'supplement signatures');
 const lit=s=>"'"+s.replaceAll("'","''")+"'";
 const query=`SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'volatility',p.provolatile,'parallel',p.proparallel,'strict',p.proisstrict,'leakproof',p.proleakproof,'effective_execute',jsonb_build_object(${ROLES.map(r=>lit(r)+",has_function_privilege("+lit(r)+",p.oid,'EXECUTE')").join(',')})) ORDER BY p.oid::regprocedure::text) AS supplemental_functions FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.oid IN (${signatures.map(s=>'to_regprocedure('+lit('public.'+s)+')').join(',')});`;
 const supplemental=await single(query);guard(Array.isArray(supplemental)&&supplemental.length===signatures.length,'supplement coverage');
 const seen=new Set();for(const f of supplemental){
  guard(f&&typeof f.signature==='string'&&signatures.includes(f.signature)&&!seen.has(f.signature),'supplement binding');seen.add(f.signature);
  guard(Object.keys(f).length===6&&['i','s','v'].includes(f.volatility)&&['s','r','u'].includes(f.parallel)&&typeof f.strict==='boolean'&&typeof f.leakproof==='boolean','supplement attributes');
  guard(f.effective_execute&&Object.keys(f.effective_execute).length===3&&ROLES.every(r=>typeof f.effective_execute[r]==='boolean'),'supplement privileges');
  guard(raw.functions.filter(x=>x.signature===f.signature).length===1,'catalog signature coverage');
 }
 guard(new Set(raw.functions.map(f=>f.signature)).size===raw.functions.length,'duplicate catalog signature');
 const actual={...raw,functions:raw.functions.map(f=>({...f,...supplemental.find(s=>s.signature===f.signature)}))};
 const comparison=compareCatalog(actual,bundle.baseline);
 const names=bundle.baseline.tables.map(t=>t.name);guard(names.every(n=>/^[a-z_]+$/.test(n)),'counter identifiers');
 const counters=names.map(n=>`'${n}',(SELECT jsonb_build_object('count',count(*),'digest',md5(COALESCE(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),''))) FROM public."${n}" t)`).join(',');
 const observed=await single(`SELECT jsonb_build_object('current_user',current_user,'read_only',current_setting('transaction_read_only'),'counters',jsonb_build_object(${counters})) AS snapshot;`);
 guard(observed?.current_user==='supabase_read_only_user'&&observed.read_only==='on','metadata role');
 const counts={};for(const n of names){const v=observed.counters?.[n];guard(v&&(typeof v.count==='number'||typeof v.count==='string'&&/^\d+$/.test(v.count))&&Number.isSafeInteger(Number(v.count))&&Number(v.count)>=0&&typeof v.digest==='string'&&/^[a-f0-9]{32}$/.test(v.digest),'counter shape');counts[n]={count:Number(v.count),digest:v.digest};}
 const closed=counts.checkout_gateway_accounts?.count===0&&counts.checkout_gateway_activation?.count===0;
 const summary={comparison,closed,counters:counts,catalogSha256:hash(JSON.stringify(actual)),executorProof:false};
 return {passed:comparison.passed&&closed,sha256:hash(JSON.stringify(summary)),executorProof:false,summary};
}
async function runOperator(options,deps){
 guard(['apply','snapshot','verify','inspect'].includes(options.action),'action');guard(options.confirmation===PROJECT,'confirmation');
 const b=buildBundle(deps.read);
 if(options.action==='inspect'){
  validateTarget(deps.entry,'migrations');
  const tools=await deps.discover();guard(Array.isArray(tools),'native tools');
  const found=tools.filter(t=>t.name==='apply_migration');guard(found.length===1,'native migration descriptor');
  const tool=found[0],schema=tool.inputSchema;
  guard(schema?.type==='object'&&schema.properties?.name?.type==='string'&&schema.properties?.query?.type==='string'&&Array.isArray(schema.required)&&schema.required.length===2&&new Set(schema.required).size===2&&schema.required.includes('name')&&schema.required.includes('query'),'native migration interface');
  const descriptor={name:'apply_migration',properties:{name:'string',query:'string'},required:['name','query']};
  return {status:'approval_inputs_only',project:PROJECT,migration:MIGRATION,descriptor,toolSha256:hash(JSON.stringify(tool)),operatorSha256:deps.operatorSha256,sourceSha256:b.sourceSha256,payloadSha256:b.payloadSha256,schemaCacheNotifyAdded:b.schemaCacheNotifyAdded};
 }
 if(options.action!=='apply')return deps.snapshot(b,options.action);
 guard(!deps.store.exists('attempt'),'prior attempt; reconcile manually, never replay');
 validateTarget(deps.entry,'migrations');validateTarget(deps.metadataEntry,'metadata');guard(deps.tool?.name==='apply_migration','native tool');
 const a=options.approval;guard(a?.reviewedBy==='Main'&&a.project===PROJECT&&a.schemaOnly===true&&a.migration===MIGRATION,'Main approval');
 for(const [key,value] of Object.entries({sourceSha256:b.sourceSha256,payloadSha256:b.payloadSha256,toolSha256:hash(JSON.stringify(deps.tool)),operatorSha256:deps.operatorSha256}))guard(a[key]===value,'approval hash');
 const metadata=await deps.snapshot(b,'snapshot');guard(metadata.passed===true&&metadata.sha256===a.metadataSha256,'fresh catalog gate');
 guard(buildBundle(deps.read).sourceSha256===b.sourceSha256,'source recheck');
 deps.store.create('source',{sourceHashes:b.sourceHashes,sourceSha256:b.sourceSha256,payloadSha256:b.payloadSha256,schemaCacheNotifyAdded:true});
 deps.store.create('payload',b.query);
 // Exclusive, durable creation must complete before dispatch. Never overwrite attempt.
 deps.store.create('attempt',{status:'submitted_unknown',project:PROJECT,migration:MIGRATION,sourceSha256:b.sourceSha256,payloadSha256:b.payloadSha256,toolSha256:a.toolSha256,operatorSha256:a.operatorSha256,metadataSha256:metadata.sha256,approvalSha256:hash(JSON.stringify(a))});
 let status='submitted_unknown';
 try{const result=await deps.call('apply_migration',{name:MIGRATION,query:b.query});try{const v=decode(result);if(v.success===true)status='native_success';}catch{if(result?.isError===true)status='native_rejected';}}catch{/* May have reached DB. Never persist raw errors. */}
 const receipt={status,verifiedInstalled:false,project:PROJECT,migration:MIGRATION};deps.store.create('result',receipt);return receipt;
}
module.exports={PROJECT,MIGRATION,BASE,hash,guard,validateTarget,expandApply,buildBundle,decode,compareCatalog,readSnapshot,runOperator};
