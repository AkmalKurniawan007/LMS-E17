const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PACKAGE_DIR = path.resolve(__dirname, '../supabase/drafts/marketing-checkout-phase3');

describe('Checkout Phase3 Task2 Slice A: Complete Metadata Preflight & Operator Orchestration', () => {
  describe('1. Baseline Provenance & Validation Tooling', () => {
    test('validate_provenance.cjs is self-contained and does not depend on ignored .superpowers directory', () => {
      const toolFile = path.join(PACKAGE_DIR, 'validate_provenance.cjs');
      const src = fs.readFileSync(toolFile, 'utf8');
      assert.doesNotMatch(src, /\.superpowers/i, 'validate_provenance.cjs must not reference .superpowers path');
    });

    test('validate_provenance.cjs verifies baseline against coordinator metadata and verification sums', () => {
      const toolFile = path.join(PACKAGE_DIR, 'validate_provenance.cjs');
      assert.ok(fs.existsSync(toolFile), 'validate_provenance.cjs must exist');
      const validator = require(toolFile);
      const res = validator.validateBaseline();
      assert.equal(res.ok, true, `validateBaseline failed: ${res.error}`);
    });

    test('validateBaseline fails when role content is mutated but verification hash left unchanged (coordinator repro 1)', () => {
      const toolFile = path.join(PACKAGE_DIR, 'validate_provenance.cjs');
      const validator = require(toolFile);
      const prov = JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, '00_baseline_provenance.json'), 'utf8'));
      // Mutate roles[0].login while leaving verification.roles_md5 unchanged
      prov.roles[0].login = !prov.roles[0].login;
      const collectors = {
        relationsCollector: fs.readFileSync(path.join(PACKAGE_DIR, '01_relations_collector.sql'), 'utf8'),
        securityCollector: fs.readFileSync(path.join(PACKAGE_DIR, '02_security_collector.sql'), 'utf8'),
      };
      const res = validator.validateProvenance(prov, collectors);
      assert.equal(res.ok, false, 'Mutating roles[0].login without changing declared hash must fail validation');
      assert.match(res.error, /roles/i);
    });

    test('validateBaseline fails when relation metadata is mutated but declared relation.md5 left unchanged (coordinator repro 2)', () => {
      const toolFile = path.join(PACKAGE_DIR, 'validate_provenance.cjs');
      const validator = require(toolFile);
      const prov = JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, '00_baseline_provenance.json'), 'utf8'));
      // Mutate relation metadata while keeping declared relation.md5 unchanged
      prov.relations.checkout_orders.metadata.owner = 'malicious_owner';
      const collectors = {
        relationsCollector: fs.readFileSync(path.join(PACKAGE_DIR, '01_relations_collector.sql'), 'utf8'),
        securityCollector: fs.readFileSync(path.join(PACKAGE_DIR, '02_security_collector.sql'), 'utf8'),
      };
      const res = validator.validateProvenance(prov, collectors);
      assert.equal(res.ok, false, 'Mutating checkout_orders metadata owner must fail validation');
      assert.match(res.error, /checkout_orders/i);
    });

    test('validateBaseline fails when collector content is replaced with comments (coordinator repro 3)', () => {
      const toolFile = path.join(PACKAGE_DIR, 'validate_provenance.cjs');
      const validator = require(toolFile);
      const prov = JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, '00_baseline_provenance.json'), 'utf8'));
      const collectors = {
        relationsCollector: '-- This is a replacement collector file with only comments that exceeds 100 bytes of comment text but contains no queries\n-- comment line 2\n-- comment line 3\n',
        securityCollector: fs.readFileSync(path.join(PACKAGE_DIR, '02_security_collector.sql'), 'utf8'),
      };
      const res = validator.validateProvenance(prov, collectors);
      assert.equal(res.ok, false, 'Replacing collector with comments must fail validation');
      assert.match(res.error, /collector/i);
    });

    test('validator detects helper function attribute mutation (owner, ACL, definer, config)', () => {
      const toolFile = path.join(PACKAGE_DIR, 'validate_provenance.cjs');
      assert.ok(fs.existsSync(toolFile), 'validate_provenance.cjs must exist');
      const validator = require(toolFile);
      const funcs = validator.getObservedFunctions().map(f => ({ ...f }));
      // Mutate definer on app_is_admin
      const target = funcs.find(f => f.name === 'app_is_admin');
      assert.ok(target, 'app_is_admin must exist in observed functions');
      target.definer = false;
      const res = validator.verifyFunctions(funcs);
      assert.equal(res.ok, false, 'Mutated helper definer must be detected as drift');
    });
  });

  describe('2. Metadata Preflight Guard (03_preflight.sql) Complete Checks', () => {
    let sql = '';
    test('loads 03_preflight.sql', () => {
      const file = path.join(PACKAGE_DIR, '03_preflight.sql');
      assert.ok(fs.existsSync(file), '03_preflight.sql must exist');
      sql = fs.readFileSync(file, 'utf8');
      assert.ok(sql.length > 1000, '03_preflight.sql must have substantive content');
    });

    test('enforces PostgreSQL 17.6 (server_version_num 170006) wording and value', () => {
      assert.match(sql, /server_version_num.*170006/i);
      assert.match(sql, /17\.6/i, 'Must reference PostgreSQL 17.6 accurately, not 17.0.6');
    });

    test('enforces search_path deparse context check', () => {
      assert.match(sql, /search_path/i);
      assert.match(sql, /"\$user",\s*public/);
    });

    test('checks absence of all 10 prospective tables', () => {
      const absentRelations = [
        'course_modules',
        'course_module_lessons',
        'checkout_gateway_accounts',
        'checkout_intents',
        'checkout_order_items',
        'payment_invoices',
        'module_access_grants',
        'checkout_bundle_grants',
        'checkout_settlement_events',
        'notification_outbox',
      ];
      for (const rel of absentRelations) {
        assert.match(
          sql,
          new RegExp(`to_regclass\\(['"](?:public\\.)?${rel}['"]\\)`, 'i'),
          `Preflight must check to_regclass for absent relation: ${rel}`
        );
      }
    });

    test('checks absence of prospective RPC overload names', () => {
      const rpcs = [
        'settle_duitku_invoice_v1',
        'create_checkout_intent_v1',
        'prepare_duitku_invoice_v1',
        'record_duitku_invoice_result_v1',
        'create_modular_checkout_order',
        'confirm_modular_checkout_order',
      ];
      for (const rpc of rpcs) {
        assert.match(sql, new RegExp(`'${rpc}'`), `Preflight must check absence of RPC: ${rpc}`);
      }
    });

    test('checks absence of prospective helper functions, triggers, and order columns', () => {
      // Trigger functions
      assert.match(sql, /guard_canonical_checkout_order_insert/i);
      assert.match(sql, /guard_canonical_checkout_order_update/i);
      assert.match(sql, /guard_canonical_checkout_order_delete/i);
      // Triggers
      assert.match(sql, /trg_guard_canonical_checkout_order_insert/i);
      assert.match(sql, /trg_guard_canonical_checkout_order_update/i);
      assert.match(sql, /trg_guard_canonical_checkout_order_delete/i);
      // Columns on checkout_orders
      assert.match(sql, /checkout_orders.*order_kind/is);
      assert.match(sql, /checkout_orders.*scope_hash/is);
      assert.match(sql, /checkout_orders.*intent_id/is);
    });

    test('checks complete jsonb equality for all 6 security catalog sections', () => {
      // Must cover all 6 observed sections null-safely:
      assert.match(sql, /schemas.*jsonb/is, 'Must gate complete observed schemas');
      assert.match(sql, /roles.*jsonb/is, 'Must gate complete observed roles');
      assert.match(sql, /extensions.*jsonb/is, 'Must gate complete observed extensions');
      assert.match(sql, /functions.*jsonb/is, 'Must gate complete observed functions with owner, ACL, definer, config, result');
      assert.match(sql, /default_acls.*jsonb/is, 'Must gate complete observed default ACLs');
      assert.match(sql, /memberships.*jsonb/is, 'Must gate complete observed role memberships');
    });

    test('checks all 12 helper functions across auth, extensions, pg_catalog, and public schemas', () => {
      const expectedFuncs = [
        'app_is_admin',
        'app_is_lms_member',
        'app_my_role',
        'confirm_checkout_order',
        'guard_users_role',
        'update_updated_at_column',
        'uid',
        'role',
        'digest',
        'uuid_generate_v4',
        'gen_random_uuid',
      ];
      for (const fn of expectedFuncs) {
        assert.match(sql, new RegExp(`'${fn}'`), `Preflight must check helper function: ${fn}`);
      }
    });

    test('checks legacy column types: checkout_orders.program_id text, users has no updated_at, enrollments has no tier', () => {
      assert.match(sql, /checkout_orders.*program_id.*text/is);
      assert.match(sql, /video_access.*program_id.*text/is);
      assert.match(sql, /marketing_programs.*id.*uuid/is);
      assert.match(sql, /users.*updated_at/is);
      assert.match(sql, /enrollments.*tier/is);
    });

    test('verifies MD5 checksums for the 11 observed production relations', () => {
      const expectedHashes = [
        ['users', 'e1a4d4412210c6e5136a2bac03598e0c'],
        ['batches', '721a9e9f5365cd098ae25fd6989c886d'],
        ['programs', 'eb8277e9fdedcf143593ca29b4803c07'],
        ['enrollments', 'd38431b10943106b61148ad4d95bb292'],
        ['video_access', '4deb2709d1898c34a869d73f8125adc5'],
        ['checkout_orders', 'a30d2c2d995d5a05c9df44b2b2e620c5'],
        ['payment_accounts', '0b74cb2ec6562107619f04c29bae1eef'],
        ['marketing_programs', '8f276b573b99eedf5910943915231ccb'],
        ['in_app_notifications', 'b8da199ed5970e73fd8497db2d2a36d7'],
        ['marketing_program_tiers', 'd1f1b366dc7712314604b2ff6543a991'],
        ['marketing_program_curriculum', '76c11d72e51a78477ccb1ff46ca52e92'],
      ];
      for (const [name, md5] of expectedHashes) {
        assert.match(sql, new RegExp(md5, 'i'), `Preflight must verify MD5 for relation: ${name} (${md5})`);
      }
    });

    test('uses null-safe comparisons (no raw = NULL or <> NULL in preflight logic)', () => {
      const forbiddenEqualsNull = /=\s*null\b/i;
      const forbiddenNotEqualsNull = /<>\s*null\b/i;
      assert.doesNotMatch(sql, forbiddenEqualsNull, 'Preflight must not contain = NULL; use IS NULL or IS NOT DISTINCT FROM');
      assert.doesNotMatch(sql, forbiddenNotEqualsNull, 'Preflight must not contain <> NULL; use IS NOT NULL or IS DISTINCT FROM');
    });
  });

  describe('3. Operator Atomic Wrapper (apply.sql)', () => {
    let sql = '';
    test('apply.sql exists in supabase/drafts/marketing-checkout-phase3/', () => {
      const file = path.join(PACKAGE_DIR, 'apply.sql');
      assert.ok(fs.existsSync(file), 'apply.sql must exist');
      sql = fs.readFileSync(file, 'utf8');
      assert.ok(sql.length > 500, 'apply.sql must have substantive content');
    });

    test('enforces ON_ERROR_STOP and external target fence gate', () => {
      assert.match(sql, /\\set\s+ON_ERROR_STOP\s+on/i);
      assert.match(sql, /app\.target_project_ref/i);
      assert.match(sql, /qkvjkcakxwiwmevgrgku/i);
    });

    test('wraps execution in a single atomic transaction', () => {
      assert.match(sql, /BEGIN;/i);
      assert.match(sql, /COMMIT;/i);
    });

    test('executes preflight, foundation, canonical rpc in strict sequence', () => {
      const idxPreflight = sql.indexOf('03_preflight.sql');
      const idxFoundation = sql.indexOf('04_foundation.sql');
      const idxRpc = sql.indexOf('05_canonical_rpc.sql');
      assert.ok(idxPreflight > 0, 'Must include 03_preflight.sql');
      assert.ok(idxFoundation > idxPreflight, '04_foundation.sql must be included after 03_preflight.sql');
      assert.ok(idxRpc > idxFoundation, '05_canonical_rpc.sql must be included after 04_foundation.sql');
    });

    test('verifies postconditions before commit and documents advisory fence and object presence limits', () => {
      assert.match(sql, /Postconditions/i);
      assert.match(sql, /course_modules/i);
      assert.match(sql, /payment_invoices/i);
      assert.match(sql, /settle_duitku_invoice_v1/i);
      assert.match(sql, /advisory/i, 'Target fence must be documented as operator advisory, not server identity attestation');
      assert.match(sql, /presence/i, 'Postconditions must be documented as basic presence checks, not full security proof');
    });
  });

  describe('4. Operator Runbook (06_operator_runbook.md) Safety Invariants', () => {
    let md = '';
    test('loads 06_operator_runbook.md', () => {
      const file = path.join(PACKAGE_DIR, '06_operator_runbook.md');
      assert.ok(fs.existsSync(file), '06_operator_runbook.md must exist');
      md = fs.readFileSync(file, 'utf8');
      assert.ok(md.length > 500, '06_operator_runbook.md must have substantive content');
    });

    test('uses accurate PostgreSQL 17.6 wording', () => {
      assert.match(md, /17\.6/i, 'Must use PostgreSQL 17.6');
      assert.doesNotMatch(md, /17\.0\.6/i, 'Must not use incorrect 17.0.6');
    });

    test('replaces destructive DROP TABLE CASCADE with empty-ledger guarded teardown', () => {
      assert.doesNotMatch(md, /DROP TABLE IF EXISTS public\.payment_invoices CASCADE/i, 'Destructive CASCADE rollback forbidden');
      assert.match(md, /EMPTY-ledger/i);
      assert.match(md, /forward-fix/i);
      assert.match(md, /backup/i);
    });

    test('gateway account default is explicitly inactive (is_active = false)', () => {
      assert.match(md, /is_active\s*=\s*false/i, 'Gateway account must default to inactive in operator instructions');
    });

    test('documents remaining engine gates and truthful bundle/manual limitations', () => {
      assert.match(md, /SQL engine.*NOT RUN/i);
      assert.match(md, /bundle.*needs_review/i);
      assert.match(md, /manual.*unsupported/i);
      assert.match(md, /created_now/);
    });
  });

  describe('5. Foundation Schema Invariants (04_foundation.sql) — Slice B', () => {
    let sql = '';
    test('loads 04_foundation.sql', () => {
      const file = path.join(PACKAGE_DIR, '04_foundation.sql');
      assert.ok(fs.existsSync(file), '04_foundation.sql must exist');
      sql = fs.readFileSync(file, 'utf8');
      assert.ok(sql.length > 1000, '04_foundation.sql must have substantive content');
    });

    test('removes masking keywords (no IF NOT EXISTS, CREATE OR REPLACE, DROP IF EXISTS)', () => {
      assert.doesNotMatch(sql, /CREATE TABLE IF NOT EXISTS/i, 'CREATE TABLE must not use IF NOT EXISTS');
      assert.doesNotMatch(sql, /CREATE INDEX IF NOT EXISTS/i, 'CREATE INDEX must not use IF NOT EXISTS');
      assert.doesNotMatch(sql, /CREATE OR REPLACE FUNCTION/i, 'CREATE FUNCTION must not use CREATE OR REPLACE');
      assert.doesNotMatch(sql, /DROP TRIGGER IF EXISTS/i, 'DROP TRIGGER IF EXISTS masking forbidden');
      assert.doesNotMatch(sql, /ADD COLUMN IF NOT EXISTS/i, 'ADD COLUMN must not use IF NOT EXISTS');
    });

    test('safe lesson column grants only (never table-level SELECT on course_module_lessons)', () => {
      assert.doesNotMatch(
        sql,
        /GRANT SELECT ON (?:TABLE )?public\.course_module_lessons TO (?:public|anon|authenticated)/i,
        'Table SELECT on course_module_lessons exposes video_url'
      );
      assert.match(
        sql,
        /GRANT SELECT \([^)]*title[^)]*\)\s+ON (?:TABLE )?public\.course_module_lessons TO/i,
        'Must grant column-specific SELECT excluding video_url'
      );
    });

    test('checkout_gateway_accounts defaults to inactive with empty allowed_channels', () => {
      assert.match(sql, /is_active\s+boolean\s+NOT\s+NULL\s+DEFAULT\s+false/i);
      assert.match(sql, /allowed_channels\s+text\[\]\s+NOT\s+NULL\s+DEFAULT\s+ARRAY\[\]::text\[\]/i);
    });

    test('amounts enforce safe integer IDR bounds (bigint <= 9007199254740991)', () => {
      assert.match(sql, /amount\s+bigint\s+NOT\s+NULL\s+CHECK\s*\([^)]*9007199254740991/i);
      assert.match(sql, /price_idr\s+bigint\s+NOT\s+NULL\s+CHECK\s*\([^)]*9007199254740991/i);
    });

    test('checkout_intents has expected_order_id with mutual deferred foreign key and active basket index', () => {
      assert.match(sql, /expected_order_id\s+uuid\s+NOT\s+NULL\s+UNIQUE/i);
      assert.match(sql, /FOREIGN KEY\s*\(\s*expected_order_id\s*\)\s*REFERENCES\s+public\.checkout_orders\s*\(\s*id\s*\)\s+DEFERRABLE\s+INITIALLY\s+DEFERRED/i);
      assert.match(sql, /idx_checkout_intents_active_basket/i);
    });

    test('canonical orders insertion, update, promotion, and deletion guards are defined', () => {
      // Insertion guard
      assert.match(sql, /guard_canonical_checkout_order_insert/i);
      assert.match(sql, /trg_guard_canonical_checkout_order_insert\s+BEFORE\s+INSERT\s+ON\s+public\.checkout_orders/i);
      // Update guard
      assert.match(sql, /guard_canonical_checkout_order_update/i);
      assert.match(sql, /trg_guard_canonical_checkout_order_update\s+BEFORE\s+UPDATE\s+ON\s+public\.checkout_orders/i);
      // Delete guard
      assert.match(sql, /guard_canonical_checkout_order_delete/i);
      assert.match(sql, /trg_guard_canonical_checkout_order_delete\s+BEFORE\s+DELETE\s+ON\s+public\.checkout_orders/i);
    });

    test('core snapshot immutability triggers defined for items, intents, and invoices', () => {
      assert.match(sql, /guard_checkout_order_items_immutability/i);
      assert.match(sql, /guard_checkout_intents_immutability/i);
      assert.match(sql, /guard_payment_invoices_immutability/i);
      assert.match(sql, /guard_checkout_settlement_events_immutability/i);
    });

    test('single invoice attempt per order constraint enforced on payment_invoices', () => {
      assert.match(sql, /CONSTRAINT\s+[a-z0-9_]*order_unique\s+UNIQUE\s*\(\s*order_id\s*\)/i);
    });

    test('module_access_grants enforces distinct per-order provenance (UNIQUE on checkout_order_id, module_id)', () => {
      assert.match(sql, /CONSTRAINT\s+[a-z0-9_]*\s+UNIQUE\s*\(\s*checkout_order_id,\s*module_id\s*\)/i);
      assert.doesNotMatch(sql, /UNIQUE\s*\(\s*user_id,\s*module_id\s*\)/i, 'UNIQUE(user_id, module_id) forbidden: destroys per-order provenance');
    });

    test('legacy entitlement guards cover both INSERT and UPDATE for video_access and enrollments', () => {
      assert.match(sql, /BEFORE\s+INSERT\s+OR\s+UPDATE(?:\s+OR\s+DELETE)?\s+ON\s+public\.video_access/i);
      assert.match(sql, /BEFORE\s+INSERT\s+OR\s+UPDATE(?:\s+OR\s+DELETE)?\s+ON\s+public\.enrollments/i);
    });

    test('checkout_intents snapshots immutable merchant/env/channel and gateway account has immutability guard', () => {
      assert.match(sql, /merchant_code\s+text\s+NOT\s+NULL/i);
      assert.match(sql, /environment\s+text\s+NOT\s+NULL/i);
      assert.match(sql, /channel_code\s+text\s+NOT\s+NULL/i);
      assert.match(sql, /allowed_channels_snapshot\s+text\[\]/i);
      assert.match(sql, /guard_checkout_gateway_accounts_immutability/i);
    });

    test('payment_invoices defines stable preallocated event/outbox UUIDs and fulfillment provenance', () => {
      assert.match(sql, /settlement_event_id\s+uuid\s+NOT\s+NULL\s+UNIQUE/i);
      assert.match(sql, /outbox_event_id\s+uuid\s+NOT\s+NULL\s+UNIQUE/i);
      assert.match(sql, /fulfillment_status\s+text\s+NOT\s+NULL\s+DEFAULT\s+'pending'/i);
      assert.match(sql, /payment_recorded\s+boolean\s+NOT\s+NULL\s+DEFAULT\s+false/i);
      assert.match(sql, /payment_recorded_at\s+timestamp\s+with\s+time\s+zone/i);
    });

    test('foundation creator guard uses CURRENT_USER as a SQL keyword, not a qualified identifier', () => {
      const statements = sql.replace(/--[^\n]*/g, '');
      assert.match(statements, /\bIF\s+CURRENT_USER\s+IS\s+DISTINCT\s+FROM\s+'postgres'/i);
      assert.doesNotMatch(statements, /\bpg_catalog\s*\.\s*(?:current_user|session_user|current_role)\b/i);
    });

    test('all 12 trigger helper functions have owner postgres and explicit execute revokes', () => {
      const helperNames = [
        'guard_canonical_checkout_order_insert',
        'guard_canonical_checkout_order_update',
        'guard_canonical_checkout_order_delete',
        'guard_video_access_canonical_order',
        'guard_enrollments_canonical_order',
        'guard_course_module_lesson_publication',
        'guard_checkout_order_items_immutability',
        'guard_checkout_intents_immutability',
        'guard_payment_invoices_immutability',
        'guard_module_access_grants_integrity',
        'guard_checkout_settlement_events_immutability',
        'guard_checkout_gateway_accounts_immutability',
      ];
      for (const fn of helperNames) {
        assert.match(sql, new RegExp(`ALTER FUNCTION public\\.${fn}\\(\\) OWNER TO postgres`, 'i'), `${fn} must be owned by postgres`);
        assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\(\\) FROM PUBLIC`, 'i'), `${fn} must revoke execute from PUBLIC`);
      }
    });

    test('legacy entitlement guards on enrollments and video_access are SECURITY DEFINER to prevent RLS blind-spots', () => {
      assert.match(
        sql,
        /CREATE FUNCTION public\.guard_enrollments_canonical_order\(\)[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = ''/i,
        'guard_enrollments_canonical_order must be SECURITY DEFINER with empty search_path'
      );
      assert.match(
        sql,
        /CREATE FUNCTION public\.guard_video_access_canonical_order\(\)[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = ''/i,
        'guard_video_access_canonical_order must be SECURITY DEFINER with empty search_path'
      );
    });

    test('module_access_grants checks composite program consistency and canonical order update requires full settlement event for paid status', () => {
      // Grant integrity verifies module program matches order program
      assert.match(sql, /v_mod\.program_id\s+IS\s+DISTINCT\s+FROM/i);
      // Canonical order status transition to paid requires fulfilled settlement event
      assert.match(sql, /FROM public\.checkout_settlement_events[\s\S]*?fulfillment_status = 'fulfilled'/i);
    });

    test('enrollments and video_access guards fail closed unconditionally for all canonical orders (bundle and modular)', () => {
      // guard_enrollments_canonical_order must unconditionally reject canonical orders (bundle and modular)
      const enrollFnBody = sql.substring(
        sql.indexOf('CREATE FUNCTION public.guard_enrollments_canonical_order'),
        sql.indexOf('CREATE TRIGGER trg_guard_enrollments_canonical_order')
      );
      assert.match(
        enrollFnBody,
        /RAISE EXCEPTION\s+'Canonical checkout orders cannot be linked to LMS batch enrollments/i,
        'guard_enrollments_canonical_order must fail closed unconditionally on any canonical order'
      );
      assert.doesNotMatch(
        enrollFnBody,
        /v_order\.order_kind = 'bundle'/i,
        'guard_enrollments_canonical_order must not permit bundle orders through without explicit Task4 approved mapping'
      );

      // guard_video_access_canonical_order must unconditionally reject canonical orders (bundle and modular)
      const videoFnBody = sql.substring(
        sql.indexOf('CREATE FUNCTION public.guard_video_access_canonical_order'),
        sql.indexOf('CREATE TRIGGER trg_guard_video_access_canonical_order')
      );
      assert.match(
        videoFnBody,
        /RAISE EXCEPTION\s+'Canonical checkout orders cannot be linked to program-wide video_access/i,
        'guard_video_access_canonical_order must fail closed unconditionally on any canonical order'
      );
      assert.doesNotMatch(
        videoFnBody,
        /v_order\.order_kind = 'bundle'/i,
        'guard_video_access_canonical_order must not permit bundle orders through without explicit Task4 approved mapping'
      );
    });
  });

  describe('6. Canonical Transactional RPCs — Slice C1 (Intent, Prepare, Record Result)', () => {
    let sql = '';
    test('loads 05_canonical_rpc.sql', () => {
      const file = path.join(PACKAGE_DIR, '05_canonical_rpc.sql');
      assert.ok(fs.existsSync(file), '05_canonical_rpc.sql must exist');
      sql = fs.readFileSync(file, 'utf8');
      assert.ok(sql.length > 500, '05_canonical_rpc.sql must have substantive content');
    });

    test('includes C2 canonical settlement without the rejected paid shortcut', () => {
      assert.match(sql, /CREATE FUNCTION public\.settle_duitku_invoice_v1/i);
      assert.doesNotMatch(sql, /IF v_invoice\.status = 'paid' THEN[\s\S]*?RETURN/i);
    });

    test('enforces top-level creator assertion using CURRENT_USER', () => {
      assert.match(sql, /\bIF\s+CURRENT_USER\s+IS\s+DISTINCT\s+FROM\s+'postgres'/i);
    });

    test('defines private helper compute_canonical_checkout_scope_v1 using canonical JSONB', () => {
      assert.match(sql, /CREATE FUNCTION public\.compute_canonical_checkout_scope_v1/i);
      assert.match(sql, /jsonb_build_object/i);
      assert.match(sql, /ALTER FUNCTION public\.compute_canonical_checkout_scope_v1[\s\S]*?OWNER TO postgres/i);
      assert.match(sql, /REVOKE ALL ON FUNCTION public\.compute_canonical_checkout_scope_v1[\s\S]*?FROM PUBLIC/i);
    });

    test('create_checkout_intent_v1 derives auth.uid(), rejects duplicates and manual method, and serializes active basket', () => {
      assert.match(sql, /v_buyer_id\s*:=\s*auth\.uid\(\)/i);
      assert.match(sql, /Duplicate module selection is rejected/i);
      assert.match(sql, /Manual transfer checkout is unsupported/i);
      assert.match(sql, /active_basket_key/i);
    });

    test('prepare_duitku_invoice_v1 enforces service_role, locks in hierarchy, and persists single attempt with stable UUIDs', () => {
      assert.match(sql, /CREATE FUNCTION public\.prepare_duitku_invoice_v1/i);
      assert.match(sql, /service_role/i);
      assert.match(sql, /settlement_event_id/i);
      assert.match(sql, /outbox_event_id/i);
    });

    test('record_duitku_invoice_result_v1 enforces service_role, rejects paid, prevents downgrading settled invoices, and returns full DTO', () => {
      assert.match(sql, /CREATE FUNCTION public\.record_duitku_invoice_result_v1/i);
      assert.match(sql, /p_status IS NULL/i);
      assert.match(sql, /p_binding IS DISTINCT FROM public\.duitku_invoice_binding_v1/i);
      assert.match(sql, /ignored_terminal_result/i);
      assert.match(sql, /settlement_event_id/i);
      assert.match(sql, /outbox_event_id/i);
    });

    test('all functions in 05 are owned by postgres and have search_path empty', () => {
      const funcs = [
        'compute_canonical_checkout_scope_v1',
        'create_checkout_intent_v1',
        'prepare_duitku_invoice_v1',
        'record_duitku_invoice_result_v1',
      ];
      for (const fn of funcs) {
        assert.match(sql, new RegExp(`CREATE FUNCTION public\\.${fn}[\\s\\S]*?SET search_path = ''`, 'i'), `${fn} must set search_path = ''`);
        assert.match(sql, new RegExp(`ALTER FUNCTION public\\.${fn}[\\s\\S]*?OWNER TO postgres`, 'i'), `${fn} must be owned by postgres`);
      }
    });
  });
});
