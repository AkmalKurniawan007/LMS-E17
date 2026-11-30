#!/usr/bin/env python3
"""Generates local-fixture.sql from the read-only production shapes (prod-baseline/prod-shapes-2.json)
plus verbatim CREATE TABLE text from the repo midtrans-gateway drafts for tables not captured there.
Run from this directory: python3 gen-fixture.py > local-fixture.sql"""
import json, re, pathlib
here = pathlib.Path(__file__).resolve().parent
shapes = json.load(open(here / 'prod-baseline' / 'prod-shapes-2.json'))['tables']
gateway = here.parent / 'midtrans-gateway'
out = []
w = out.append

w("""\\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() <> 'mentoring_auto_synthetic' OR current_setting('listen_addresses') <> '' THEN
    RAISE EXCEPTION 'REFUSED: fixture requires its socket-only disposable database';
  END IF;
END
$$;
SET TIME ZONE 'UTC';
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE EXTENSION "uuid-ossp" SCHEMA extensions;
CREATE EXTENSION dblink;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth, extensions TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
-- Enum values: repo midtrans-gateway local-fixture.sql (dump of the baseline schema).
CREATE TYPE public.user_role AS ENUM ('admin','mentor','siswa');
CREATE TYPE public.enrollment_status AS ENUM ('aktif','lulus','tidak lulus','mengundurkan diri','tidak_lulus','mengundurkan_diri','nonaktif');
CREATE TYPE public.session_format AS ENUM ('online','offline');
-- Parents of foreign keys that are outside the captured set: id-only stand-ins.
CREATE TABLE public.marketing_leads (id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4());
CREATE TABLE public.course_modules (id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4());
CREATE TABLE public.checkout_gateway_accounts (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), provider text NOT NULL, merchant_code text NOT NULL, environment text NOT NULL,
 is_active boolean NOT NULL DEFAULT false, allowed_channels text[] NOT NULL DEFAULT ARRAY[]::text[],
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (provider, merchant_code, environment));
""")

order = ['users', 'programs', 'batches', 'sessions', 'batch_mentors', 'marketing_programs', 'checkout_intents', 'checkout_orders',
         'enrollments', 'payment_invoices', 'checkout_order_items', 'checkout_bundle_placements_v2']
# 1. production columns exactly; no constraints yet.
for t in order:
    s = shapes[t]
    cols = []
    for c in s['cols']:
        name, rest = c.split(':', 1)
        cols.append(f'  "{name}" {rest}')
    w(f'CREATE TABLE public.{t} (\n' + ',\n'.join(cols) + '\n);')
# 2. production constraints exactly (pg_get_constraintdef text).
for pass_keys in (('PRIMARY KEY', 'UNIQUE'), None):
    for t in order:
        for name, definition in shapes[t]['cons'].items():
            keyish = definition.startswith(('PRIMARY KEY', 'UNIQUE'))
            if keyish == (pass_keys is not None):
                w(f'ALTER TABLE public.{t} ADD CONSTRAINT "{name}" {definition};')

# 3. v2 tables not captured in prod-shapes: verbatim from the repo drafts (placements come from production above).
def tables_from(fname):
    text = (gateway / fname).read_text()
    for m in re.finditer(r'^CREATE TABLE public\.(\w+) \(.*?^\);', text, re.S | re.M):
        yield m.group(1), m.group(0)
wanted = ['checkout_midtrans_activation_v2', 'checkout_package_evidence_v2', 'checkout_package_invalidations_v2', 'checkout_package_lifecycle_v2',
          'checkout_pricing_v2', 'checkout_credit_reservations_v2', 'checkout_credit_release_v2', 'checkout_credit_consumption_v2',
          'checkout_midtrans_results_v2', 'checkout_midtrans_observations_v2', 'checkout_bundle_materials_v2', 'checkout_late_payment_events_v2',
          'checkout_midtrans_closures_v2']
# repo-fixture dumps of tables that the v2 tables reference
w("""CREATE TABLE public.checkout_settlement_events (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), invoice_id uuid NOT NULL UNIQUE REFERENCES public.payment_invoices(id), order_id uuid NOT NULL REFERENCES public.checkout_orders(id),
 user_id uuid NOT NULL REFERENCES public.users(id), program_id uuid NOT NULL REFERENCES public.marketing_programs(id), merchant_order_id text NOT NULL, reference text NOT NULL,
 amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991), currency text NOT NULL DEFAULT 'IDR', merchant_code text NOT NULL, environment text NOT NULL,
 scope_hash text NOT NULL, order_kind text NOT NULL, tier_type text NOT NULL, fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('fulfilled','needs_review')),
 grants_complete boolean NOT NULL, replayed boolean NOT NULL DEFAULT false, settled_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.checkout_bundle_grants (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id), user_id uuid NOT NULL REFERENCES public.users(id),
 program_id uuid NOT NULL REFERENCES public.marketing_programs(id), tier_type text NOT NULL CHECK (tier_type IN ('expert','complete')), video_access_id uuid, enrollment_id uuid,
 fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('fulfilled','needs_review')), review_reason text, granted_at timestamptz NOT NULL DEFAULT clock_timestamp());""")
found = {}
for f in ['01_schema.sql', '03_settlement.sql', '04_lifecycle.sql']:
    for n, sql in tables_from(f):
        if n in wanted:
            found[n] = sql
missing = [n for n in wanted if n not in found]
assert not missing, missing
for n in wanted:
    w(found[n])

# 4. ACL / RLS exactly as captured, for every captured table.
for t in order:
    s = shapes[t]
    w(f'REVOKE ALL ON TABLE public.{t} FROM PUBLIC, anon, authenticated, service_role;')
    m = re.match(r'\{(.*)\}', s['acl'])
    for entry in m.group(1).split(','):
        grantee, rest = entry.split('=')
        if grantee in ('anon', 'authenticated', 'service_role'):
            privs = rest.split('/')[0]
            w(f'GRANT {"ALL" if "a" in privs and "w" in privs else "SELECT"} ON TABLE public.{t} TO {grantee};')
    if s['owner'] != 'postgres':
        raise SystemExit('unexpected owner')
for n in wanted + ['checkout_settlement_events', 'checkout_bundle_grants', 'checkout_gateway_accounts', 'marketing_leads', 'course_modules']:
    w(f'REVOKE ALL ON TABLE public.{n} FROM PUBLIC, anon, authenticated, service_role;')
w('GRANT ALL ON TABLE public.marketing_leads, public.course_modules TO anon, authenticated, service_role;')
# RLS state and policies only where policies reference objects present here (app_is_admin/auth.uid); others are not enabled (documented).
for t in ['checkout_intents', 'payment_invoices', 'checkout_bundle_placements_v2']:
    w(f'ALTER TABLE public.{t} ENABLE ROW LEVEL SECURITY;')
    w(f'ALTER TABLE public.{t} FORCE ROW LEVEL SECURITY;')
# Immutable-evidence triggers: production has immutable_v2 on the placement table; the repo draft puts it on the other v2 tables.
w("""CREATE FUNCTION public.guard_midtrans_immutable_v2() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Immutable Midtrans v2 evidence'; END $$;
REVOKE ALL ON FUNCTION public.guard_midtrans_immutable_v2() FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['checkout_bundle_placements_v2','checkout_package_evidence_v2','checkout_package_invalidations_v2','checkout_package_lifecycle_v2','checkout_pricing_v2'] LOOP
  EXECUTE format('CREATE TRIGGER immutable_v2 BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2()',n);
 END LOOP;
END $$;""")
w("""-- Exercise explicit ACLs even on an installation with Supabase-style default grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO authenticated, anon, service_role;""")
w("""-- Minimal stand-ins so assert_midtrans_core_scope_v3 compiles (its %ROWTYPE needs the table). The Core (v3) path is NOT exercised here.
CREATE TABLE public.checkout_midtrans_core_approval_v3 (id uuid PRIMARY KEY, gateway_account_id uuid, channel_code text, config_identity text);
CREATE TABLE public.checkout_midtrans_core_intent_v3 (intent_id uuid PRIMARY KEY, quote jsonb, approval_id uuid);
REVOKE ALL ON TABLE public.checkout_midtrans_core_approval_v3, public.checkout_midtrans_core_intent_v3 FROM PUBLIC, anon, authenticated, service_role;""")
# 5. Real helper functions (captured read-only from Production).
for f in ['app_is_admin', 'lock_checkout_buyer_v1', 'assert_midtrans_scope_v2', 'assert_midtrans_core_scope_v3', 'midtrans_chain_v2', 'midtrans_checkout_current_v2']:
    w((here / 'prod-baseline' / f'{f}.sql').read_text().rstrip())
# 6. users role guard: repo dump (not captured in prod shapes; the trigger name/events are).
text = (gateway / 'local-fixture.sql').read_text()
m = re.search(r'CREATE OR REPLACE FUNCTION public\.guard_users_role\(\).*?\n\$function\$\n;', text, re.S)
assert m
w(m.group(0))
w('CREATE TRIGGER guard_users_role_trg BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.guard_users_role();')
w("""CREATE POLICY checkout_intents_read_own ON public.checkout_intents FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY checkout_intents_admin_all ON public.checkout_intents FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY payment_invoices_read_own ON public.payment_invoices FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY payment_invoices_admin_all ON public.payment_invoices FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());""")
print('\n'.join(out))
