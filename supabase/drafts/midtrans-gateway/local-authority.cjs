'use strict';
// Opt-in fresh dummy. No existing database reuse, connection URLs or inherited secrets.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
if(process.argv[2]!=='--local-dummy-only')throw Error('explicit opt-in required');
const id='bd2ff3ee15966a43bfc388c988cf39a3038f96accb317fe14a251fd4687b2cab';
const env={PATH:process.env.PATH,HOME:process.env.HOME,XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR};
const root=path.resolve(__dirname,'../../../.superpowers/sdd/2026-11-13-midtrans-gateway');
const db='e17_midtrans_checkout_'+Date.now().toString(36)+'_'+crypto.randomBytes(4).toString('hex');
const evidence=path.join(root,'whole-feature-authority-'+db+'.json');
const record={database:db,marker:'midtrans-task1-local-dummy',commands:[],limitation:'Local postgres SUPERUSER differs from production NOSUPERUSER BYPASSRLS; SET ROLE checks are separate.'};
const save=()=>fs.writeFileSync(evidence,JSON.stringify(record,null,2)+'\n');
function run(args,input){const r=spawnSync('podman',args,{input,env,encoding:'utf8',timeout:180000,maxBuffer:32*1024*1024});record.commands.push({args,exit:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr});save();if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr);return r.stdout;}
const identity=JSON.parse(run(['container','inspect',id,'--format','{"ID":{{json .ID}},"Image":{{json .Image}},"Running":{{json .State.Running}},"Network":{{json .HostConfig.NetworkMode}},"Ports":{{json .HostConfig.PortBindings}},"Mounts":{{json .Mounts}}}']));
record.identity=identity;
if(identity.ID!==id||identity.Image!=='140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4'||!identity.Running||identity.Network!=='none'||Object.keys(identity.Ports||{}).length||identity.Mounts.length!==1||identity.Mounts[0].Type!=='volume'||identity.Mounts[0].Name!=='8a872b47f5c1be1185ea0ac9cb01f9ca52a6db94919112967fd8b8a14bbe2ea4'||identity.Mounts[0].Destination!=='/var/lib/postgresql/data')throw Error('identity/isolation mismatch');
function sql(target,input){return run(['exec','-i',id,'psql','-X','-U','postgres','-d',target,'-v','ON_ERROR_STOP=1','-At'],input);}
if(!/^17\.12/.test(sql('postgres',"SELECT current_setting('server_version');")))throw Error('PG17.12 required');
save(); // Unique target recorded BEFORE creation. Never reuse/reset/drop.
sql('postgres',`CREATE DATABASE ${db} TEMPLATE template0; COMMENT ON DATABASE ${db} IS 'midtrans-task1-local-dummy';`);
const baselineNullRed=process.argv[3]==='--baseline-null-red';
const read=f=>fs.readFileSync(baselineNullRed && f==='04_lifecycle.sql' ? path.join(root,'final-review-1-before/supabase/drafts/midtrans-gateway',f) : path.join(__dirname,f),'utf8');
sql(db,read('local-fixture.sql'));
sql(db,'BEGIN;\n'+['00_preflight.sql','01_schema.sql','02_checkout.sql','03_settlement.sql','04_lifecycle.sql'].map(read).join('\n')+'\nCOMMIT;');
sql(db,read('local-checkout-tests.sql'));
sql(db,read('local-settlement-tests.sql').split('-- Owner builds fixtures;')[0]);
if(!baselineNullRed){
 const settlementOut=sql(db,'BEGIN;\n'+read('local-settlement-tests.sql')+"\nSELECT 'CLOSURE_REPLAY=' || jsonb_build_object('request',:'proof'::jsonb,'response',:'closure'::jsonb,'binding',:'uprep'::jsonb->'binding')::text;\nROLLBACK;");
 record.closure=JSON.parse(settlementOut.split('\n').find(l=>l.startsWith('CLOSURE_REPLAY=')).slice('CLOSURE_REPLAY='.length));
}
const authoritySql=read('local-authority.sql');
if(!baselineNullRed){
 record.matrix=[];
 for(const variant of ['legacy-expert','independent-complete','independent-bootcamp','canonical-only']){
  const suffix=String(81+record.matrix.length).padStart(12,'0');
  let fixture=authoritySql.replaceAll('000000000080',suffix).replaceAll('authority80','authority'+suffix).replaceAll('-80','-'+suffix).replaceAll('_80','_'+suffix);
  if(variant==='legacy-expert'){
   const order='90000000-0000-0000-0000-'+suffix;
   fixture=fixture.replace('INSERT INTO public.enrollments(id,user_id',`INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status) VALUES('${order}','10000000-0000-0000-0000-${suffix}','20000000-0000-0000-0000-000000000001','DUMMY legacy','expert','DUMMY',300000,'manual_transfer','paid');\nINSERT INTO public.enrollments(id,user_id`)
    .replace("'expert','manual_admin',NULL)",`'expert','manual_admin','${order}')`);
  }else if(variant==='canonical-only'){
   const start=fixture.indexOf('INSERT INTO public.enrollments('),end=fixture.indexOf('ROLLBACK;',start)+'ROLLBACK;'.length;
   fixture=fixture.slice(0,start)+"SELECT '{}'::jsonb AS authority_before \\gset\n"+fixture.slice(end);
   fixture=fixture.replaceAll("'80000000-0000-0000-0000-"+suffix+"'", "(SELECT id FROM public.enrollments WHERE user_id='10000000-0000-0000-0000-"+suffix+"')")
    .replace("->>'independent_tier'='expert'", "->>'independent_tier' IS NULL")
    .replace("->>'effective_tier'='expert'", "->>'effective_tier' IS NULL");
  }else{
   const tier=variant==='independent-complete'?'complete':'bootcamp';
   fixture=fixture.replace("'aktif','expert','manual_admin'",`'aktif','${tier}','manual_admin'`)
    .replace("->>'independent_tier'='expert'",`->>'independent_tier'='${tier}'`)
    .replace("->>'effective_tier'='expert'",`->>'effective_tier'='${tier}'`);
   if(tier==='bootcamp')fixture=fixture.replace("->>'effective_tier'='complete'", "->>'effective_tier'='bootcamp'");
  }
  const result=sql(db,fixture);
  record.matrix.push({variant,replay:JSON.parse(result.split('\n').find(l=>l.startsWith('AUTHORITY_REPLAY=')).slice('AUTHORITY_REPLAY='.length))});save();
 }
}
const out=sql(db,baselineNullRed ? authoritySql.split('-- Conservative review')[0]+authoritySql.slice(authoritySql.indexOf('-- Conservative review')).split('ROLLBACK;')[0]+'ROLLBACK;' : authoritySql);
record.replay=JSON.parse(out.split('\n').find(l=>l.startsWith('AUTHORITY_REPLAY=')).slice('AUTHORITY_REPLAY='.length));
record.appliedCatalog=JSON.parse(sql(db,read('collector-catalog.sql')));save();
fs.writeFileSync(path.resolve(__dirname,'../../../tests/fixtures/midtrans-enrollment-authority.json'),JSON.stringify({database:db,replay:record.replay,closure:record.closure,matrix:record.matrix},null,2)+'\n');
console.log(evidence);
