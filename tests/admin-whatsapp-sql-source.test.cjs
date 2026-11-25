'use strict'
// Static source checks for the admin WhatsApp deliveries SQL draft (Task 1). No DB, no network.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const dir = path.resolve(__dirname, '..', 'supabase/drafts/admin-whatsapp')
const file = path.join(dir, '01_admin_whatsapp_deliveries.sql')
const read = () => fs.readFileSync(file, 'utf8')
const strip = s => s.replace(/--[^\n]*/g, '')
const fnBody = (sql, name) => {
  const start = sql.indexOf('CREATE OR REPLACE FUNCTION public.' + name)
  assert.ok(start >= 0, name + ' missing')
  const end = sql.indexOf('$fn$;', start)
  assert.ok(end > start, name + ' body terminator missing')
  return sql.slice(start, end)
}

test('draft file exists and is a single transaction', () => {
  assert.ok(fs.existsSync(file), 'SQL draft is missing: ' + file)
  const sql = strip(read())
  assert.equal((sql.match(/^\s*BEGIN;/gm) || []).length, 1)
  assert.equal((sql.match(/^\s*COMMIT;/gm) || []).length, 1)
  assert.ok(sql.trim().endsWith('COMMIT;'))
})

test('deliveries table shape, RLS FORCE, admin-only SELECT policy, exact ACL', () => {
  const sql = strip(read())
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.admin_whatsapp_deliveries\s*\(/)
  assert.match(sql, /outbox_event_id uuid PRIMARY KEY REFERENCES public\.notification_outbox\(id\) ON DELETE RESTRICT/)
  assert.match(sql, /status text NOT NULL CHECK \(status IN \('processing','sent','failed','dead_letter','skipped'\)\)/)
  assert.match(sql, /attempts int NOT NULL DEFAULT 0/)
  assert.match(sql, /last_error text CHECK \(last_error ~ '\^\[a-z0-9_\]\{1,40\}\$'\)/)
  assert.match(sql, /provider_ref text CHECK \(length\(provider_ref\) <= 64\)/)
  for (const c of ['next_attempt_at timestamptz', 'claimed_at timestamptz', 'sent_at timestamptz',
    'created_at timestamptz NOT NULL DEFAULT clock_timestamp()', 'updated_at timestamptz NOT NULL DEFAULT clock_timestamp()'])
    assert.ok(sql.includes(c), 'column ' + c)
  assert.match(sql, /ALTER TABLE public\.admin_whatsapp_deliveries ENABLE ROW LEVEL SECURITY;/)
  assert.match(sql, /ALTER TABLE public\.admin_whatsapp_deliveries FORCE ROW LEVEL SECURITY;/)
  assert.match(sql, /CREATE POLICY admin_whatsapp_deliveries_admin_read ON public\.admin_whatsapp_deliveries\s+AS PERMISSIVE FOR SELECT TO authenticated USING \(\(SELECT public\.app_is_admin\(\)\)\);/)
  assert.match(sql, /REVOKE ALL ON TABLE public\.admin_whatsapp_deliveries FROM PUBLIC, anon, authenticated, service_role;/)
  assert.match(sql, /GRANT SELECT ON TABLE public\.admin_whatsapp_deliveries TO authenticated;/)
  assert.doesNotMatch(sql, /GRANT\s+(?:ALL|INSERT|UPDATE|DELETE|TRUNCATE)[^;]*admin_whatsapp_deliveries/i)
})

test('no backfill: existing payment_settled events marked skipped', () => {
  const sql = strip(read())
  assert.match(sql, /INSERT INTO public\.admin_whatsapp_deliveries\s*\(outbox_event_id, status\)\s*SELECT o\.id, 'skipped' FROM public\.notification_outbox o WHERE o\.event_type = 'payment_settled'\s*ON CONFLICT \(outbox_event_id\) DO NOTHING;/)
})

test('claim RPC: signature, definer, empty search_path, SKIP LOCKED, clamp, stale reclaim, no PII', () => {
  const sql = strip(read())
  const b = fnBody(sql, 'claim_admin_whatsapp_deliveries_v1')
  assert.match(b, /claim_admin_whatsapp_deliveries_v1\(p_limit int\)/)
  assert.match(b, /RETURNS TABLE\(delivery_id uuid, program_name text, tier_label text, amount bigint, order_ref text, settled_at timestamptz, environment text, attempts int\)/)
  assert.match(b, /SECURITY DEFINER/)
  assert.match(b, /SET search_path = ''/)
  assert.match(b, /FOR UPDATE[^;]*SKIP LOCKED/)
  assert.match(b, /least\(greatest\(coalesce\(p_limit, 1\), 1\), 20\)/)
  assert.match(b, /interval '5 minutes'/)
  assert.match(b, /left\(o\.order_id::text, 8\)/)
  assert.doesNotMatch(b, /\b(email|full_name|phone|recipient)\b/i, 'claim must not touch buyer PII')
})

test('complete RPC: signature, definer, backoff ladder, dead_letter at 5, closed error codes', () => {
  const sql = strip(read())
  const b = fnBody(sql, 'complete_admin_whatsapp_delivery_v1')
  assert.match(b, /complete_admin_whatsapp_delivery_v1\(p_delivery_id uuid, p_ok boolean, p_provider_ref text, p_error_code text\)/)
  assert.match(b, /RETURNS text/)
  assert.match(b, /SECURITY DEFINER/)
  assert.match(b, /SET search_path = ''/)
  assert.match(b, /status = 'processing'/)
  for (const m of ["interval '1 minute'", "interval '5 minutes'", "interval '15 minutes'", "interval '60 minutes'"]) assert.ok(b.includes(m), m)
  assert.match(b, />= 5 THEN 'dead_letter'/)
  assert.match(b, /\^\(timeout\|network\|http_\[0-9\]\{3\}\|provider_rejected\|config_missing\|invalid_response\|other\)\$/)
})

test('EXECUTE granted to service_role only', () => {
  const sql = strip(read())
  for (const sig of ['claim_admin_whatsapp_deliveries_v1(int)', 'complete_admin_whatsapp_delivery_v1(uuid, boolean, text, text)']) {
    const esc = sig.replace(/[()]/g, '\\$&')
    assert.match(sql, new RegExp('REVOKE ALL ON FUNCTION public\\.' + esc + ' FROM PUBLIC, anon, authenticated;'))
    assert.match(sql, new RegExp('GRANT EXECUTE ON FUNCTION public\\.' + esc + ' TO service_role;'))
    assert.doesNotMatch(sql, new RegExp('GRANT EXECUTE ON FUNCTION public\\.' + esc + ' TO [^;]*(anon|authenticated|PUBLIC)'))
  }
  assert.equal((sql.match(/SECURITY DEFINER/g) || []).length, 2)
})

test('no destructive or existing-object changes', () => {
  const sql = strip(read())
  assert.doesNotMatch(sql, /\bDROP\b/i)
  assert.doesNotMatch(sql.replace(/ON DELETE RESTRICT/g, ''), /\bDELETE\b/i)
  assert.doesNotMatch(sql, /\bTRUNCATE\b/i)
  assert.doesNotMatch(sql, /DISABLE (?:ROW LEVEL SECURITY|TRIGGER)/i)
  const alters = sql.match(/ALTER TABLE\s+[^\s;]+/gi) || []
  for (const a of alters) assert.match(a, /public\.admin_whatsapp_deliveries$/, 'ALTER of existing table: ' + a)
  assert.doesNotMatch(sql, /ALTER FUNCTION\s+public\.(?!claim_admin_whatsapp_deliveries_v1|complete_admin_whatsapp_delivery_v1)/i)
  assert.doesNotMatch(sql, /UPDATE public\.(notification_outbox|payment_invoices|checkout_orders)\b/i)
  assert.doesNotMatch(sql, /CREATE OR REPLACE FUNCTION public\.(?!claim_admin_whatsapp_deliveries_v1|complete_admin_whatsapp_delivery_v1)/)
})
