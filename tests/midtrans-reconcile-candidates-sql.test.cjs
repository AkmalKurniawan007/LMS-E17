'use strict'
// Static source checks for list_midtrans_reconcile_candidates_v3 SQL draft (closure Task 2D.1). No DB, no network.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const dir = path.resolve(__dirname, '..', 'supabase/drafts/midtrans-closure')
const file = path.join(dir, '02_list_midtrans_reconcile_candidates_v3.sql')
const strip = s => s.replace(/--[^\n]*/g, '')
const read = () => { assert.ok(fs.existsSync(file), 'SQL draft is missing: ' + file); return strip(fs.readFileSync(file, 'utf8')) }
const body = () => {
  const sql = read()
  const start = sql.indexOf('CREATE FUNCTION public.list_midtrans_reconcile_candidates_v3(')
  assert.ok(start >= 0, 'list_midtrans_reconcile_candidates_v3 missing')
  const end = sql.indexOf('$fn$;', start)
  assert.ok(end > start, 'body terminator missing')
  return sql.slice(start, end)
}

test('single transaction, exactly one new function, no OR REPLACE', () => {
  const sql = read()
  assert.equal((sql.match(/^\s*BEGIN;/gm) || []).length, 1)
  assert.equal((sql.match(/^\s*COMMIT;/gm) || []).length, 1)
  assert.ok(sql.trim().endsWith('COMMIT;'))
  assert.equal((sql.match(/CREATE FUNCTION /g) || []).length, 1)
  assert.doesNotMatch(sql, /CREATE OR REPLACE/i)
})

test('exact signature, ID-only output, STABLE SECURITY DEFINER, empty search_path, service_role gate', () => {
  const b = body()
  assert.match(b, /^CREATE FUNCTION public\.list_midtrans_reconcile_candidates_v3\(p_gateway_account_id uuid,p_config_identity text,p_merchant_code text,p_slot bigint\) RETURNS TABLE\(invoice_id uuid\) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''/)
  assert.match(b, /current_setting\('role',true\) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'/)
  assert.match(b, /RETURN QUERY SELECT x\.id FROM/)
})

test('strict argument validation: account, sandbox config identity format, merchant, nonnegative slot', () => {
  const b = body()
  assert.match(b, /p_gateway_account_id IS NULL/)
  assert.match(b, /p_config_identity IS NULL OR p_config_identity!~'\^midtrans-sandbox-v2:\[0-9a-f\]\{64\}\$'/)
  assert.match(b, /p_merchant_code IS NULL OR p_merchant_code!~'\^\[A-Za-z0-9_-\]\+\$' OR length\(p_merchant_code\)>256/)
  assert.match(b, /p_slot IS NULL OR p_slot<0/)
})

test('bound context: v2 sandbox SNAP IDR invoice, account/merchant/immutable pricing identity, no active requirement', () => {
  const b = body()
  for (const re of [
    /v\.contract_version=2/, /v\.payment_method='midtrans'/, /v\.environment='sandbox'/, /v\.channel_code='SNAP'/, /v\.currency='IDR'/,
    /v\.gateway_account_id=p_gateway_account_id/, /v\.merchant_code=p_merchant_code/,
    /JOIN public\.checkout_pricing_v2 p ON p\.order_id=o\.id AND p\.config_identity=p_config_identity/,
    /JOIN public\.checkout_midtrans_activation_v2 m ON m\.id=p\.activation_id AND m\.gateway_account_id=v\.gateway_account_id AND m\.merchant_code=v\.merchant_code AND m\.config_identity=p\.config_identity/,
    /i\.gateway_account_id=v\.gateway_account_id/, /i\.merchant_code=v\.merchant_code/, /i\.scope_hash=v\.scope_hash/, /o\.scope_hash=v\.scope_hash/, /p\.scope_hash=v\.scope_hash/,
    /a\.provider='midtrans'/, /a\.merchant_code=v\.merchant_code/,
  ]) assert.match(b, re)
  assert.doesNotMatch(b, /is_active/, 'must not require the gateway account to be active')
  assert.doesNotMatch(b, /midtrans_ready_v2/, 'current activation must not gate existing invoices')
})

test('lifecycle filters: pending order, invoice_prepared intent, unpaid prepared/pending/unknown, no closure/late receipt', () => {
  const b = body()
  assert.match(b, /o\.status='pending'/)
  assert.match(b, /i\.status='invoice_prepared'/)
  assert.match(b, /NOT v\.payment_recorded/)
  assert.match(b, /v\.status IN \('prepared','pending','unknown'\)/)
  assert.match(b, /NOT EXISTS\(SELECT 1 FROM public\.checkout_midtrans_closures_v2 c WHERE c\.invoice_id=v\.id\)/)
  assert.match(b, /NOT EXISTS\(SELECT 1 FROM public\.checkout_late_payment_events_v2 l WHERE l\.invoice_id=v\.id\)/)
})

test('finite expiry plus 15 minute grace from DB statement clock', () => {
  const b = body()
  assert.match(b, /statement_timestamp\(\)/)
  assert.doesNotMatch(b, /\bnow\(\)|p_now|p_at\b/)
  assert.match(b, /v\.expires_at IS NOT NULL AND isfinite\(v\.expires_at\) AND v\.expires_at<=t-interval '15 minutes'/)
})

test('bounded cyclic rotation over (expires_at,id) starting at slot modulo eligible count', () => {
  const b = body()
  assert.match(b, /row_number\(\) OVER \(ORDER BY v\.expires_at,v\.id\)-1/)
  assert.match(b, /count\(\*\) OVER \(\)/)
  assert.match(b, /ORDER BY \(x\.rk-p_slot%x\.n\+x\.n\)%x\.n LIMIT 20/)
})

test('read-only: no writes, no DDL beyond the function, explicit EXECUTE ACL only', () => {
  const sql = read(), b = body()
  assert.doesNotMatch(b, /\b(INSERT|UPDATE|DELETE|TRUNCATE|MERGE)\b|FOR UPDATE|FOR SHARE|lock_checkout_buyer/i)
  assert.doesNotMatch(sql, /CREATE (TABLE|TRIGGER|POLICY|INDEX|VIEW)|ALTER |DROP /i)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.list_midtrans_reconcile_candidates_v3\(uuid,text,text,bigint\) FROM PUBLIC,anon,authenticated,service_role;/)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.list_midtrans_reconcile_candidates_v3\(uuid,text,text,bigint\) TO service_role;/)
  assert.equal((sql.match(/\bGRANT\b/g) || []).length, 1)
  assert.doesNotMatch(sql, /ON TABLE|ON ALL|DEFAULT PRIVILEGES/i)
})
