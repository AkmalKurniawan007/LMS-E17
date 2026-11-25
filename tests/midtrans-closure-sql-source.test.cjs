'use strict'
// Static source checks for close_midtrans_invoice_v3 SQL draft (closure Task 1). No DB, no network.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const dir = path.resolve(__dirname, '..', 'supabase/drafts/midtrans-closure')
const file = path.join(dir, '01_close_midtrans_invoice_v3.sql')
const strip = s => s.replace(/--[^\n]*/g, '')
const read = () => { assert.ok(fs.existsSync(file), 'SQL draft is missing: ' + file); return strip(fs.readFileSync(file, 'utf8')) }
const body = () => {
  const sql = read()
  const start = sql.indexOf('CREATE FUNCTION public.close_midtrans_invoice_v3(')
  assert.ok(start >= 0, 'close_midtrans_invoice_v3 missing')
  const end = sql.indexOf('$fn$;', start)
  assert.ok(end > start, 'body terminator missing')
  return sql.slice(start, end)
}

test('single transaction, new function only (re-apply fails, no OR REPLACE)', () => {
  const sql = read()
  assert.equal((sql.match(/^\s*BEGIN;/gm) || []).length, 1)
  assert.equal((sql.match(/^\s*COMMIT;/gm) || []).length, 1)
  assert.ok(sql.trim().endsWith('COMMIT;'))
  assert.equal((sql.match(/CREATE FUNCTION /g) || []).length, 1)
  assert.doesNotMatch(sql, /CREATE OR REPLACE/i)
})

test('signature, SECURITY DEFINER, empty search_path, service_role gate', () => {
  const b = body()
  assert.match(b, /close_midtrans_invoice_v3\(p_invoice_id uuid,\s*p_observation_id uuid,\s*p_kind text\) RETURNS jsonb/)
  assert.match(b, /SECURITY DEFINER/)
  assert.match(b, /SET search_path=''/)
  assert.match(b, /current_setting\('role',true\) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'/)
})

test('lock order buyer -> order -> intent -> invoice, mirrors lifecycle RPCs', () => {
  const b = body()
  const idx = [
    b.indexOf('public.lock_checkout_buyer_v1('),
    b.search(/FROM public\.checkout_orders WHERE id=v\.order_id FOR UPDATE/),
    b.search(/FROM public\.checkout_intents WHERE expected_order_id=v\.order_id FOR UPDATE/),
    b.search(/FROM public\.payment_invoices WHERE id=p_invoice_id FOR UPDATE/),
  ]
  for (const i of idx) assert.ok(i > 0, 'lock missing ' + idx)
  assert.deepEqual([...idx].sort((a, c) => a - c), idx, 'lock order')
  // All eligibility reads happen after the invoice lock.
  assert.ok(b.indexOf('FROM public.checkout_midtrans_observations_v2') > idx[3])
  assert.ok(b.indexOf('FROM public.checkout_midtrans_closures_v2') > idx[3])
})

test('closed sets: kinds, not_eligible reasons, 15-minute rule, deny never closes', () => {
  const b = body()
  assert.match(b, /p_kind NOT IN \('provider_expired','provider_cancelled','expired_never_started'\)/)
  for (const r of ['paid_or_review', 'not_latest', 'status_mismatch', 'too_early', 'fraud', 'already_closed_other'])
    assert.ok(b.includes(`'${r}'`), 'reason ' + r)
  const reasons = new Set([...b.matchAll(/reason:='([a-z_]+)'/g)].map(m => m[1]))
  assert.deepEqual([...reasons].sort(), ['already_closed_other', 'fraud', 'not_latest', 'paid_or_review', 'status_mismatch', 'too_early'])
  assert.match(b, /interval '15 minutes'/)
  assert.match(b, /'provider_expired' THEN 'expire'/)
  assert.match(b, /'provider_cancelled' THEN 'cancel'/)
  assert.match(b, /'expired_never_started' THEN 'not_found'/)
  assert.doesNotMatch(b, /'deny' THEN|IN \([^)]*'deny'[^)]*\) THEN (?:closed|reason)/)
  assert.match(b, /outcome IN \('paid_candidate','needs_review'\)/)
  assert.match(b, /v\.payment_recorded/)
})

test('evidence only from stored rows; v2 midtrans sandbox invoice; binding recheck', () => {
  const b = body()
  assert.match(b, /v\.contract_version<>2 OR v\.payment_method<>'midtrans' OR v\.environment<>'sandbox'/)
  assert.match(b, /public\.midtrans_bound_request_v2\(v\.id,obs\.request\)/)
  assert.match(b, /WHERE id=p_observation_id AND invoice_id=v\.id/)
  assert.doesNotMatch(b, /p_callback|p_body|p_payload|p_closure_evidence/)
})

test('effects mirror record_midtrans_whole_snap_closure_v2; request jsonb keys', () => {
  const b = body()
  assert.match(b, /INSERT INTO public\.checkout_midtrans_closures_v2\(invoice_id,observation_id,request\)/)
  assert.match(b, /INSERT INTO public\.checkout_credit_release_v2\(reservation_id,reason,closure_id\)/)
  assert.match(b, /'whole_snap_closed',c\.id/)
  assert.match(b, /UPDATE public\.checkout_orders SET status='cancelled'[^;]*status='pending'/)
  assert.match(b, /UPDATE public\.checkout_intents SET status='cancelled'[^;]*status IN \('created','invoice_prepared'\)/)
  for (const k of ['contract_version', 'closure_kind', 'observation_id', 'transaction_status', 'observed_at', 'invoice_expires_at'])
    assert.ok(b.includes(`'${k}'`), 'request key ' + k)
  assert.match(b, /'contract_version',3/)
  for (const k of ['closure_id', 'invoice_id', 'reservation_released', 'outcome', 'reason', 'replayed'])
    assert.ok(b.includes(`'${k}'`), 'return key ' + k)
  assert.match(b, /'not_eligible'/)
  assert.match(b, /'closed'/)
})

test('fix1 I1: expired_never_started requires all-404 history and null transaction ids (status_mismatch)', () => {
  const b = body()
  assert.match(b, /p_kind='expired_never_started' AND \(obs\.request->'transaction_id' IS DISTINCT FROM 'null'::jsonb OR EXISTS\(SELECT 1 FROM public\.checkout_midtrans_observations_v2 x WHERE x\.invoice_id=v\.id AND \(x\.request->>'transaction_status' IS DISTINCT FROM 'not_found' OR x\.request->'transaction_id' IS DISTINCT FROM 'null'::jsonb\)\)\) THEN reason:='status_mismatch'/)
})

test('fix1 I4: invoice_expires_at encoded as explicit UTC ISO microseconds Z (session-timezone independent)', () => {
  const b = body()
  assert.match(b, /'invoice_expires_at',to_char\(v\.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS\.US"Z"'\)/)
  assert.doesNotMatch(b, /'invoice_expires_at',v\.expires_at\b/)
})

test('fix1 minor: observation merchant_code must equal bound merchant (status_mismatch)', () => {
  const b = body()
  assert.match(b, /bnd:=public\.midtrans_bound_request_v2\(v\.id,obs\.request\)/)
  assert.match(b, /obs\.request->'merchant_code' IS DISTINCT FROM bnd->'merchant_code' THEN reason:='status_mismatch'/)
})

test('fix1 policy: all kinds too_early unless finite expiry and BOTH DB clock (after locks) and observation reach expiry+15m', () => {
  const b = body()
  const lock = b.search(/FROM public\.payment_invoices WHERE id=p_invoice_id FOR UPDATE/)
  const clk = b.indexOf('dbnow:=clock_timestamp()')
  assert.ok(lock > 0 && clk > lock, 'DB clock read after invoice lock')
  assert.match(b, /ELSIF v\.expires_at IS NULL OR NOT isfinite\(v\.expires_at\) OR dbnow<v\.expires_at\+interval '15 minutes' OR t<v\.expires_at\+interval '15 minutes' THEN reason:='too_early'/)
  assert.doesNotMatch(b, /p_kind='expired_never_started' AND \(v\.expires_at IS NULL/, 'timing no longer kind-specific')
  // mismatch precedes timing; identical replay precedes all gating.
  assert.ok(b.indexOf("reason:='status_mismatch'") < b.indexOf("reason:='too_early'"))
  assert.ok(b.indexOf("'replayed',true") < b.indexOf("reason:='too_early'"))
})

test('ACL: EXECUTE to service_role only', () => {
  const sql = read()
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.close_midtrans_invoice_v3\(uuid,uuid,text\) FROM PUBLIC,anon,authenticated,service_role;/)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.close_midtrans_invoice_v3\(uuid,uuid,text\) TO service_role;/)
  assert.doesNotMatch(sql, /GRANT [^;]* TO [^;]*(anon|authenticated|PUBLIC)/)
})

test('no changes to existing objects (tables, settlement, observation, checkout, v2 lifecycle)', () => {
  const sql = read()
  assert.doesNotMatch(sql, /\b(DROP|TRUNCATE|DELETE)\b/i)
  assert.doesNotMatch(sql, /ALTER (TABLE|FUNCTION)/i)
  assert.doesNotMatch(sql, /CREATE (TABLE|TRIGGER|POLICY)/i)
  assert.doesNotMatch(sql, /DISABLE (ROW LEVEL SECURITY|TRIGGER)/i)
  assert.doesNotMatch(sql, /UPDATE public\.payment_invoices/i)
  assert.doesNotMatch(sql, /settle_midtrans_invoice_v2|record_midtrans_status_observation_v2|record_midtrans_whole_snap_closure_v2/)
})
