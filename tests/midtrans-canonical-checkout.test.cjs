'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const dir=path.resolve(__dirname,'../supabase/drafts/midtrans-gateway');
test('Midtrans canonical v2 has the approved typed checkout boundaries, not a direct-price API',()=>{
  assert.ok(fs.existsSync(path.join(dir,'contract-v2.json')),'canonical Midtrans v2 support is absent');
  const c=JSON.parse(fs.readFileSync(path.join(dir,'contract-v2.json'),'utf8'));
  assert.equal(c.contract_version,2);
  const required=[
    'quote_midtrans_checkout_v2(uuid,text,text,uuid[])',
    'create_midtrans_checkout_intent_v2(uuid,text,text,uuid[],text,uuid,text)',
    'prepare_midtrans_invoice_v2(uuid,text,uuid,timestamp with time zone)',
    'midtrans_invoice_binding_v2(uuid)'];
  for(const sig of required) assert.ok(c.implemented.some(x=>x.signature===sig),sig);
  assert.equal(c.provider,'midtrans'); assert.equal(c.environment,'sandbox'); assert.equal(c.checkout_mode,'SNAP');
  assert.equal(c.task2_implemented,true);
  assert.ok(c.future.every(x=>x.implemented===true));
});
test('v2 SQL does not install future settlement or counterfeit provider identity',()=>{
  const sql=['01_schema.sql','02_checkout.sql'].map(f=>fs.readFileSync(path.join(dir,f),'utf8')).join('\n');
  assert.doesNotMatch(sql,/CREATE(?: OR REPLACE)? FUNCTION public\.(?:settle_midtrans|record_midtrans_invoice_result|admin_place_checkout_bundle)/i);
  assert.doesNotMatch(sql,/DISABLE (?:ROW LEVEL SECURITY|TRIGGER)|set_config\s*\(/i);
  assert.match(sql,/current_setting\('role',true\)/);
  assert.match(sql,/Expected quote mismatch; no attempt created/);
  assert.match(sql,/Existing\/UNKNOWN attempt must reconcile, never redispatch/);
});
test('future contract field maps have exact types, nullability and shared pricing policy',()=>{
 const c=JSON.parse(fs.readFileSync(path.join(dir,'contract-v2.json'),'utf8'));
 assert.equal(c.envelopes.quote.pricing_rule,'literal verified-package-difference-v1');
 const t=c.future_types;
 for(const name of ['result_request','result_response','observation_request','observation_response','settlement_response','read_response','cancel_response','closure_request','closure_response','placement_response']) {
  assert.ok(t[name].fields,name);
  for(const [field,shape] of Object.entries(t[name].fields)) {
   if(shape.ref) assert.ok(t[shape.ref],field);
   else {assert.ok(['text','uuid','sha256','timestamptz','integer','boolean','instructions'].includes(shape.type),field);assert.equal(typeof shape.nullable,'boolean',field);}
  }
 }
 assert.equal(t.observation_request.fields.merchant_code.nullable,true);
 assert.equal(t.settlement_response.fields.settlement_event_id.nullable,true);
 assert.ok(t.review_reason.enum.includes('legacy_ownership_unverified'));
});
test('generated preflight uses same pinned policy as platform metadata engine cases',()=>{
 const policy=require('../supabase/drafts/midtrans-gateway/security-context.cjs');
 const pre=fs.readFileSync(path.join(dir,'00_preflight.sql'),'utf8');
 assert.ok(pre.includes('IF '+policy.violation(policy.catalog)+' THEN'));
 assert.equal(policy.production.schemas.find(s=>s.name==='auth').owner,'supabase_admin');
 assert.ok(policy.production.schemas.find(s=>s.name==='auth').acl.some(a=>a.grantee==='dashboard_user'&&a.privilege==='CREATE'));
 assert.ok(policy.production.defaults.some(d=>d.privilege==='TRUNCATE'&&d.grantee==='authenticated'));
});
test('explicit runner refuses missing opt-in before any database initialization',()=>{
  const runner=path.join(dir,'run-local.cjs');
  assert.ok(fs.existsSync(runner),'guarded local runner is absent');
  const r=spawnSync(process.execPath,[runner],{encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.notEqual(r.status,0); assert.match(r.stderr,/explicit --local-dummy-only --stage checkout or --local-dummy-only --stage settlement required/);
});
