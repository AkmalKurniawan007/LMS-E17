'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../supabase/drafts/midtrans-gateway');
const contract=JSON.parse(fs.readFileSync(path.join(root,'contract-v2.json'),'utf8'));
const sql=n=>fs.readFileSync(path.join(root,n),'utf8');
test('settlement freezes service RPCs and strict current-state/closure maps',()=>{
 assert.equal(contract.task2_implemented,true);
 for(const r of contract.future) assert.equal(r.implemented,true,r.signature);
 assert.ok(contract.future_types.read_response.fields.payment_state.enum.includes('closed'));
 assert.equal(contract.future_types.read_response.fields.source_order_id.nullable,true);
 assert.ok(contract.future_types.closure_request.fields.token_fingerprint);
 assert.ok(contract.future_types.closure_request.fields.closure_kind);
 assert.equal(contract.future_types.closure_request.fields.whole_session_closed,undefined);
});
test('trusted status still requires binding; money, exact grants, event and outbox share SQL transaction',()=>{
 const s=sql('03_settlement.sql');
 for(const x of ['record_midtrans_invoice_result_v2','record_midtrans_status_observation_v2','settle_midtrans_invoice_v2','transaction_id','midtrans_invoice_binding_v2','module_access_grants','checkout_bundle_materials_v2','checkout_settlement_events','notification_outbox','checkout_credit_consumption_v2','checkout_late_payment_events_v2','midtrans_chain_v2']) assert.ok(s.includes(x),x);
 assert.doesNotMatch(s,/INSERT INTO public\.video_access|DISABLE TRIGGER|set_config\([^\n]*bypass/i);
 assert.match(s,/FOR UPDATE/);
});
test('placement additive, canonical enrollment relational exception; settlement not role promotion',()=>{
 const s=sql('04_lifecycle.sql');
 for(const x of ['admin_place_checkout_bundle_v2','checkout_bundle_placements_v2','lms_program_id','p_batch_id','p_expected_scope_hash','guard_enrollments_canonical_order','get_midtrans_checkout_v2','cancel_midtrans_checkout_v2','record_midtrans_whole_snap_closure_v2'])assert.ok(s.includes(x),x);
 assert.doesNotMatch(sql('03_settlement.sql'),/UPDATE public\.users/);
 assert.doesNotMatch(s,/UPDATE public\.checkout_settlement_events|DISABLE TRIGGER|CREATE OR REPLACE FUNCTION public\.guard_users_role/);
});
test('explicit runner settlement opt-in, no default Node database init',()=>{
 assert.match(sql('run-local.cjs'),/stage settlement/);
 assert.match(sql('local-settlement-tests.sql'),/rollback|ROLLBACK/);
 assert.match(sql('05_verify_read_only.sql'),/FORCE|relforcerowsecurity/);
});
