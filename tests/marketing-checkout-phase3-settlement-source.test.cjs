// Offline source contracts ONLY. These do not execute PostgreSQL or prove transactions/RLS.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.resolve(__dirname, '../supabase/drafts/marketing-checkout-phase3');
const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
function fn(name) {
  const sql = read('05_canonical_rpc.sql');
  const start = sql.indexOf(`CREATE FUNCTION public.${name}(`);
  assert.notEqual(start, -1, `Missing actual function ${name}`);
  const end = sql.indexOf('\n$$;', start);
  assert.ok(end > start, `Missing function terminator ${name}`);
  return sql.slice(start, end).replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
}
const publicEntries = ['create_checkout_intent_v1','prepare_duitku_invoice_v1','record_duitku_invoice_result_v1','settle_duitku_invoice_v1'];
for (const name of publicEntries) test(`${name}: buyer serialization occurs before any row lock`, () => {
  const body = fn(name);
  const lock = body.indexOf('public.lock_checkout_buyer_v1(');
  assert.ok(lock > 0, 'Must lock the immutable persisted buyer, including absent-key creation');
  const row = body.search(/FOR\s+UPDATE/i);
  assert.ok(row === -1 || row > lock, 'Buyer lock precedes any intent/order/invoice locks');
});
test('buyer serialization locks a durable users row, not a nonexistent key row', () => {
  const body = fn('lock_checkout_buyer_v1');
  assert.match(body, /FROM public\.users[\s\S]*?FOR UPDATE/i);
  assert.match(body, /IF NOT FOUND THEN/i);
});
test('creation requires an explicit account and does not choose any first account', () => {
  const body = fn('create_checkout_intent_v1');
  assert.match(body, /p_gateway_account_id IS NULL/);
  assert.doesNotMatch(body, /LIMIT\s+1/i);
  assert.ok(body.indexOf('FROM public.checkout_intent_keys') < body.indexOf('FROM public.checkout_gateway_accounts'), 'Replay checks immutable request before mutable account activity');
});
test('creation locals do not shadow the inserted order/intent/amount columns', () => {
  const body=fn('create_checkout_intent_v1');
  const declarations=body.slice(body.indexOf('DECLARE'),body.indexOf('BEGIN'));
  assert.doesNotMatch(declarations,/^\s*(?:order_id|intent_id|amount)\s+(?:uuid|numeric)\b/im);
});
test('concurrency harness attaches rejection handlers before waiting on its barrier', () => {
  const source=read('fixtures/run-isolated.cjs');
  assert.match(source,/closed\.catch/);
  assert.match(source,/a\.stdin\.on\('error'/);
});
test('full scope includes account UUID, item price/title and program/tier labels', () => {
  const body = fn('compute_canonical_checkout_scope_v1');
  for (const key of ['gateway_account_id','merchant_code','environment','channel_code','items','program_name','tier_label']) assert.match(body,new RegExp(`'${key}'`));
  const assertion = fn('assert_canonical_checkout_scope_v1');
  for (const name of ['checkout_order_items','checkout_intents','checkout_orders','course_modules']) assert.match(assertion,new RegExp(`public\\.${name}`));
  assert.match(assertion, /sum\(.*price_idr/i);
  assert.match(assertion, /compute_canonical_checkout_scope_v1/);
  assert.match(assertion, /IS DISTINCT FROM/);
});
test('prepare uses account and expiry input, checks persisted scope, and never redispatches replay', () => {
  const body = fn('prepare_duitku_invoice_v1');
  assert.match(body, /p_gateway_account_id IS DISTINCT FROM v_intent.gateway_account_id/);
  assert.match(body, /assert_canonical_checkout_scope_v1/);
  assert.match(body, /expires_at/);
  assert.match(body, /'created_now', false/);
  assert.match(body, /'created_now', true/);
});
test('record requires an exact binding object and null-safe lifecycle validation', () => {
  const body = fn('record_duitku_invoice_result_v1');
  assert.match(body, /p_binding IS DISTINCT FROM public\.duitku_invoice_binding_v1/);
  assert.match(body, /p_status IS NULL/);
  assert.match(body, /cancelled.*expired.*needs_review/);
  assert.match(body, /payment_recorded/);
});
test('settlement validates 00 and nonnull safe amount before replay and checks binding/scope', () => {
  const body=fn('settle_duitku_invoice_v1');
  assert.match(body,/p_amount IS NULL/);
  assert.match(body,/p_amount > 9007199254740991/);
  assert.ok(body.indexOf("p_status_code IS DISTINCT FROM '00'") < body.indexOf('v_replayed :='));
  assert.match(body,/assert_canonical_checkout_scope_v1/);
  assert.doesNotMatch(body,/IF v_invoice.status = 'paid' THEN[\s\S]*?RETURN/i);
});
test('settlement repairs own exact grants and durable IDs with no arbitrary bundle or delivery', () => {
  const body=fn('settle_duitku_invoice_v1');
  assert.match(body,/ON CONFLICT \(checkout_order_id, module_id\)/);
  assert.match(body,/v_invoice.settlement_event_id/);
  assert.match(body,/v_invoice.outbox_event_id/);
  assert.match(body,/INSERT INTO public.checkout_settlement_events/);
  assert.match(body,/INSERT INTO public.notification_outbox/);
  assert.match(body,/v_invoice.expires_at/);
  assert.match(body,/'in_app'/);
  assert.doesNotMatch(body,/INSERT INTO public\.(video_access|enrollments)/);
  assert.doesNotMatch(body,/LIMIT\s+1|WHEN OTHERS/i);
  assert.match(body,/expires_at = NULL/);
});
test('operator harness actually refuses missing/remote/wrong-database arguments before any connection', () => {
  const {parse}=require(path.join(dir,'fixtures/run-isolated.cjs'));
  assert.throws(()=>parse([]),/REFUSED/);
  const args=['--approved-isolated-run','--host','127.0.0.1','--port','15432','--database','checkout_task2_synthetic','--user','postgres'];
  assert.equal(parse(args)['--database'],'checkout_task2_synthetic');
  for(const [index,value] of [[2,'production.example.invalid'],[6,'postgres'],[8,'authenticated'],[4,'0']]) {
    const bad=[...args];bad[index]=value;assert.throws(()=>parse(bad));
  }
  const {spawnSync}=require('node:child_process');
  const r=spawnSync(process.execPath,[path.join(dir,'fixtures/run-isolated.cjs')],{encoding:'utf8'});
  assert.equal(r.status,2);assert.match(r.stderr,/REFUSED/);
});
test('postconditions check effective privileges and exact enabled/attached trigger footprint', () => {
  const sql=read('07_postconditions.sql').replace(/--[^\n]*/g,'');
  for(const guard of ['has_function_privilege','has_column_privilege','has_table_privilege','aclexplode','to_regprocedure','tgenabled','tgrelid','tgfoid','tgtype']) assert.match(sql,new RegExp(guard));
  assert.match(read('apply.sql'),/\\ir 07_postconditions.sql/);
  assert.match(read('08_empty_teardown.sql'),/\\ir 03_preflight.sql/);
  assert.doesNotMatch(read('08_empty_teardown.sql'),/\bCASCADE\s*;/);
});
test('fixture runner refuses implicit connection and fixtures contain real assertions, not business-row discovery', () => {
  assert.ok(fs.existsSync(path.join(dir,'fixtures/run-isolated.cjs')), 'Missing externally opt-in harness');
  const fixture=read('fixtures/acceptance_fixtures.sql');
  assert.doesNotMatch(fixture,/SELECT id INTO .*FROM public\.marketing_programs LIMIT 1/i);
  for(const token of ['ASSERT','settle_duitku_invoice_v1','payment_recorded','ROLLBACK','checkout_intent_keys']) assert.match(fixture,new RegExp(token,'i'));
  assert.doesNotMatch(fixture,/compiled successfully|Skipping Scenario/i);
});
