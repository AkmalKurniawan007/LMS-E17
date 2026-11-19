const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const TASK3_DIR = path.resolve(__dirname, '../supabase/drafts/marketing-checkout-phase3-task3');
const TASK2_DIR = path.resolve(__dirname, '../supabase/drafts/marketing-checkout-phase3');

function readTask3(fileName) {
  const filePath = path.join(TASK3_DIR, fileName);
  assert.ok(fs.existsSync(filePath), `Required file ${fileName} must exist in ${TASK3_DIR}`);
  return fs.readFileSync(filePath, 'utf8');
}

function extractFunction(sql, functionName) {
  const regex = new RegExp(`CREATE\\s+FUNCTION\\s+public\\.${functionName}\\s*\\(`, 'i');
  const match = regex.exec(sql);
  assert.ok(match, `Function public.${functionName} must be defined`);
  const start = match.index;
  const end = sql.indexOf('\n$$;', start);
  assert.ok(end > start, `Function public.${functionName} must have valid $$; terminator`);
  return sql.slice(start, end).replace(/--[^\n]*/g, '');
}

describe('Checkout Phase 3 Task 3.1: Application Contract DB Supplement Source', () => {
  describe('1. File Structure and Hygiene', () => {
    test('all required supplement files exist', () => {
      const requiredFiles = [
        '01_application_contract.sql',
        '02_postconditions.sql',
        'apply.sql',
        'README.md'
      ];
      for (const f of requiredFiles) {
        assert.ok(fs.existsSync(path.join(TASK3_DIR, f)), `File ${f} must exist in supplement directory`);
      }
    });

    test('supplement files do not reference ignored .superpowers path', () => {
      const files = ['01_application_contract.sql', '02_postconditions.sql', 'apply.sql', 'README.md'];
      for (const f of files) {
        const content = readTask3(f);
        assert.doesNotMatch(content, /\.superpowers/i, `${f} must not reference .superpowers path`);
      }
    });

    test('01_application_contract.sql has forward DDL with no masking keywords', () => {
      const sql = readTask3('01_application_contract.sql');
      assert.doesNotMatch(sql, /CREATE\s+OR\s+REPLACE\s+FUNCTION/i, 'Must not use CREATE OR REPLACE FUNCTION');
      assert.doesNotMatch(sql, /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS/i, 'Must not use CREATE TABLE IF NOT EXISTS');
      assert.doesNotMatch(sql, /DROP\s+TABLE\s+IF\s+EXISTS/i, 'Must not use DROP TABLE IF EXISTS');
    });

    test('no approval insertion scripts or seeds exist anywhere in supplement', () => {
      const files = ['01_application_contract.sql', '02_postconditions.sql', 'apply.sql'];
      for (const f of files) {
        const content = readTask3(f);
        assert.doesNotMatch(
          content,
          /INSERT\s+INTO\s+public\.checkout_gateway_activation/i,
          `No INSERT INTO checkout_gateway_activation permitted in ${f}`
        );
      }
    });
  });

  describe('2. checkout_gateway_activation Schema and Security Guard', () => {
    let sql = '';
    test('loads 01_application_contract.sql', () => {
      sql = readTask3('01_application_contract.sql');
      assert.ok(sql.length > 500, '01_application_contract.sql must have substantive content');
    });

    test('creator guard requires postgres owner execution', () => {
      assert.match(sql, /CURRENT_USER\s+IS\s+DISTINCT\s+FROM\s+'postgres'/i);
    });

    test('preflight checks absence of all new Task 3 objects and any function overloads before DDL', () => {
      assert.match(sql, /to_regclass\('public\.checkout_gateway_activation'\)\s+IS\s+NOT\s+NULL/);
      assert.match(sql, /p\.proname\s+IN\s*\([\s\S]*?'get_checkout_gateway_readiness_v1'[\s\S]*?'cancel_checkout_intent_v1'[\s\S]*?'guard_checkout_gateway_activation_immutability'/);
    });

    test('defines checkout_gateway_activation with contract_version=1, enabled=false default, finite expiry, and 4 evidence columns', () => {
      assert.match(sql, /CREATE\s+TABLE\s+public\.checkout_gateway_activation/i);
      assert.match(sql, /gateway_account_id\s+uuid\s+NOT\s+NULL\s+REFERENCES\s+public\.checkout_gateway_accounts\(id\)/i);
      assert.match(sql, /contract_version\s+integer\s+NOT\s+NULL\s+DEFAULT\s+1\s+CHECK\s*\(\s*contract_version\s*=\s*1\s*\)/i);
      assert.match(sql, /merchant_code\s+text\s+NOT\s+NULL/i);
      assert.match(sql, /environment\s+text\s+NOT\s+NULL\s+CHECK\s*\(\s*environment\s+IN\s*\('sandbox',\s*'production'\)\s*\)/i);
      assert.match(sql, /enabled\s+boolean\s+NOT\s+NULL\s+DEFAULT\s+false/i);
      assert.match(sql, /approval_expires_at\s+timestamp\s+with\s+time\s+zone\s+NOT\s+NULL/i);
      assert.match(sql, /pg_catalog\.isfinite\(approval_expires_at\)/i, 'approval_expires_at must explicitly require pg_catalog.isfinite');
      assert.match(sql, /pg_catalog\.isfinite\(created_at\)/i, 'created_at must explicitly require pg_catalog.isfinite');
      assert.match(sql, /operator_evidence\s+text\s+NOT\s+NULL/i);
      assert.match(sql, /engine_evidence\s+text\s+NOT\s+NULL/i);
      assert.match(sql, /browser_evidence\s+text\s+NOT\s+NULL/i);
      assert.match(sql, /provider_evidence\s+text\s+NOT\s+NULL/i);
    });

    test('enforces at most one enabled approval record per gateway account via partial UNIQUE index', () => {
      assert.match(
        sql,
        /CREATE\s+UNIQUE\s+INDEX\s+idx_checkout_gateway_activation_single_enabled\s+ON\s+public\.checkout_gateway_activation\s*\(gateway_account_id\)\s+WHERE\s*\(\s*enabled\s+IS\s+TRUE\s*\)/i
      );
    });

    test('enforces fail-closed owner-only RLS and revokes all privileges from PUBLIC, anon, authenticated, service_role', () => {
      assert.match(sql, /ALTER\s+TABLE\s+public\.checkout_gateway_activation\s+OWNER\s+TO\s+postgres;/i);
      assert.match(sql, /ALTER\s+TABLE\s+public\.checkout_gateway_activation\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY;/i);
      assert.match(sql, /ALTER\s+TABLE\s+public\.checkout_gateway_activation\s+FORCE\s+ROW\s+LEVEL\s+SECURITY;/i);
      assert.match(
        sql,
        /REVOKE\s+ALL\s+ON\s+(?:TABLE\s+)?public\.checkout_gateway_activation\s+FROM\s+PUBLIC,\s*anon,\s*authenticated,\s*service_role;/i
      );
      assert.doesNotMatch(
        sql,
        /GRANT\s+(?:SELECT|INSERT|UPDATE|DELETE|ALL)\s+ON\s+(?:TABLE\s+)?public\.checkout_gateway_activation\s+TO\s+(?:anon|authenticated|service_role)/i,
        'No direct privileges on checkout_gateway_activation to client or service roles'
      );
    });

    test('defines immutability trigger preventing DELETE, duplicate channels, and binding mutations', () => {
      const fnBody = extractFunction(sql, 'guard_checkout_gateway_activation_immutability');
      assert.match(fnBody, /IF\s+TG_OP\s*=\s*'DELETE'\s+THEN/i);
      assert.match(fnBody, /NEW\.gateway_account_id\s+IS\s+DISTINCT\s+FROM\s+OLD\.gateway_account_id/);
      assert.match(fnBody, /NEW\.merchant_code\s+IS\s+DISTINCT\s+FROM\s+OLD\.merchant_code/);
      assert.match(fnBody, /NEW\.environment\s+IS\s+DISTINCT\s+FROM\s+OLD\.environment/);
      assert.match(fnBody, /NEW\.allowed_channels\s+IS\s+DISTINCT\s+FROM\s+OLD\.allowed_channels/);
      assert.match(fnBody, /cardinality\(NEW\.allowed_channels\)\s+IS\s+DISTINCT\s+FROM[\s\S]*?count\(DISTINCT/);
      assert.ok(fnBody.indexOf('cardinality(NEW.allowed_channels)') < fnBody.indexOf("IF TG_OP = 'UPDATE'"), 'duplicate check must run for INSERT too, before immutable update branch');
      assert.match(fnBody, /NEW\.approval_expires_at\s*>\s*OLD\.approval_expires_at/);
      assert.match(
        sql,
        /CREATE\s+TRIGGER\s+trg_guard_checkout_gateway_activation_immutability[\s\S]*?BEFORE\s+INSERT\s+OR\s+UPDATE\s+OR\s+DELETE\s+ON\s+public\.checkout_gateway_activation/i
      );
    });
  });

  describe('3. get_checkout_gateway_readiness_v1() Contract', () => {
    let fnBody = '';
    test('extracts get_checkout_gateway_readiness_v1', () => {
      const sql = readTask3('01_application_contract.sql');
      fnBody = extractFunction(sql, 'get_checkout_gateway_readiness_v1');
    });

    test('is SECURITY DEFINER with empty search_path and owned by postgres', () => {
      const sql = readTask3('01_application_contract.sql');
      assert.match(sql, /CREATE\s+FUNCTION\s+public\.get_checkout_gateway_readiness_v1\(\)[\s\S]*?SECURITY\s+DEFINER\s+SET\s+search_path\s*=\s*''/i);
      assert.match(sql, /ALTER\s+FUNCTION\s+public\.get_checkout_gateway_readiness_v1\(\)\s+OWNER\s+TO\s+postgres;/i);
    });

    test('is service-role only: requires service_role and revokes EXECUTE from PUBLIC, anon, authenticated', () => {
      const sql = readTask3('01_application_contract.sql');
      assert.match(fnBody, /current_setting\('role',\s*true\)\s+IS\s+DISTINCT\s+FROM\s+'service_role'/);
      assert.match(
        sql,
        /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.get_checkout_gateway_readiness_v1\(\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated;/i
      );
      assert.match(
        sql,
        /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.get_checkout_gateway_readiness_v1\(\)\s+TO\s+service_role;/i
      );
      assert.doesNotMatch(
        sql,
        /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.get_checkout_gateway_readiness_v1\(\)\s+TO\s+(?:anon|authenticated)\b/i
      );
    });

    test('checks canonical tables footprint, RLS, and zero client/service direct mutation privileges', () => {
      assert.match(fnBody, /c\.relrowsecurity\s+AND\s+c\.relforcerowsecurity/);
      assert.match(fnBody, /pg_get_userbyid\(c\.relowner\)\s*=\s*'postgres'/);
      assert.match(fnBody, /has_table_privilege\(role_name,\s*'public\.'\s*\|\|\s*t\.relname/);
      assert.match(fnBody, /'anon',\s*'authenticated',\s*'service_role'/);
    });

    test('checks exact function overload count, definer, search_path, and effective EXECUTE ACL for all canonical RPCs', () => {
      assert.match(fnBody, /count\(\*\)[\s\S]*?pg_proc[\s\S]*?<>\s*1/);
      assert.match(fnBody, /p\.proconfig\s*=\s*ARRAY\['search_path=""'\]/);
      assert.match(fnBody, /p\.prosecdef\s*=/, 'security mode must actually be compared, not only named by this test');
      assert.match(fnBody, /p\.prorettype\s*=/, 'canonical return contract must be checked');
      assert.match(fnBody, /has_function_privilege\('authenticated'/);
      assert.match(fnBody, /has_function_privilege\('service_role'/);
    });

    test('rejects column-only canonical writes and private activation column reads', () => {
      assert.match(fnBody, /has_any_column_privilege\(role_name,[\s\S]*?'INSERT,UPDATE,REFERENCES'/);
      assert.match(fnBody, /t\.relname\s*=\s*'checkout_gateway_activation'[\s\S]*?has_any_column_privilege\(role_name,[\s\S]*?'SELECT'/);
      const post = readTask3('02_postconditions.sql');
      assert.match(post, /has_any_column_privilege\(role_name/);
      assert.match(post, /p\.prosecdef\s*=/);
    });

    test('requires isfinite on approval_expires_at and non-duplicate allowed_channels for eligible accounts', () => {
      assert.match(fnBody, /pg_catalog\.isfinite\(act\.approval_expires_at\)/);
      assert.match(fnBody, /cardinality\(v_rec\.act_channels\)[\s\S]*?count\(DISTINCT/);
    });

    test('fails closed to ready=false, accounts=[] on absent backend or unapproved accounts', () => {
      assert.match(fnBody, /'ready',\s*false/);
      assert.match(fnBody, /'accounts',\s*'\[\]'::jsonb/);
      assert.match(fnBody, /'supported_order_kinds',\s*jsonb_build_array\('modular'\)/);
    });

    test('never includes operator_evidence, engine_evidence, browser_evidence, or provider_evidence in receipt', () => {
      // In the output jsonb_build_object for accounts, evidence columns must never appear
      assert.doesNotMatch(fnBody, /'operator_evidence'/);
      assert.doesNotMatch(fnBody, /'engine_evidence'/);
      assert.doesNotMatch(fnBody, /'browser_evidence'/);
      assert.doesNotMatch(fnBody, /'provider_evidence'/);
    });

    test('receipt matches exact contract: contract_version:1, ready:boolean, supported_order_kinds:[modular], accounts:array', () => {
      assert.match(fnBody, /'contract_version',\s*1/);
      assert.match(fnBody, /'gateway_account_id'/);
      assert.match(fnBody, /'merchant_code'/);
      assert.match(fnBody, /'environment'/);
      assert.match(fnBody, /'allowed_channels'/);
      assert.match(fnBody, /'activation_id'/);
      assert.match(fnBody, /'approval_expires_at'/);
    });
  });

  describe('4. cancel_checkout_intent_v1(uuid, text) Contract', () => {
    let fnBody = '';
    test('extracts cancel_checkout_intent_v1', () => {
      const sql = readTask3('01_application_contract.sql');
      fnBody = extractFunction(sql, 'cancel_checkout_intent_v1');
    });

    test('is SECURITY DEFINER with empty search_path and owned by postgres', () => {
      const sql = readTask3('01_application_contract.sql');
      assert.match(
        sql,
        /CREATE\s+FUNCTION\s+public\.cancel_checkout_intent_v1[\s\S]*?SECURITY\s+DEFINER\s+SET\s+search_path\s*=\s*''/i
      );
      assert.match(
        sql,
        /ALTER\s+FUNCTION\s+public\.cancel_checkout_intent_v1\(uuid,\s*text\)\s+OWNER\s+TO\s+postgres;/i
      );
    });

    test('granted ONLY to authenticated, revoked from anon, PUBLIC, and service_role', () => {
      const sql = readTask3('01_application_contract.sql');
      assert.match(
        sql,
        /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.cancel_checkout_intent_v1\(uuid,\s*text\)\s+FROM\s+PUBLIC,\s*anon,\s*service_role;/i
      );
      assert.match(
        sql,
        /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.cancel_checkout_intent_v1\(uuid,\s*text\)\s+TO\s+authenticated;/i
      );
      assert.doesNotMatch(
        sql,
        /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.cancel_checkout_intent_v1\(uuid,\s*text\)\s+TO\s+(?:anon|service_role)\b/i
      );
    });

    test('requires non-null auth.uid unconditionally and verifies canonical users role=admin', () => {
      assert.match(fnBody, /v_caller_id\s*:=\s*auth\.uid\(\);/);
      assert.match(fnBody, /IF\s+v_caller_id\s+IS\s+NULL\s+THEN\s*RAISE\s+EXCEPTION/);
      assert.doesNotMatch(fnBody, /current_setting\('role',\s*true\)\s*=\s*'service_role'/, 'No service_role bypass in cancellation');
      assert.match(fnBody, /SELECT\s*\(role\s*=\s*'admin'\)[\s\S]*?FROM\s+public\.users\s+WHERE\s+id\s*=\s*v_caller_id/);
    });

    test('discovers authorized buyer and serializes on buyer FIRST, then locks order -> intent -> invoice', () => {
      const lockCall = fnBody.indexOf('public.lock_checkout_buyer_v1(');
      assert.ok(lockCall > 0, 'Must lock buyer users row with lock_checkout_buyer_v1');

      const orderLock = fnBody.indexOf('public.checkout_orders WHERE id = p_order_id FOR UPDATE');
      assert.ok(orderLock > lockCall, 'Order lock must follow buyer serialization');

      const intentLock = fnBody.indexOf('public.checkout_intents WHERE id = o.intent_id FOR UPDATE');
      assert.ok(intentLock > orderLock, 'Intent lock must follow order lock');

      const invoiceLock = fnBody.indexOf('public.payment_invoices WHERE order_id = p_order_id FOR UPDATE');
      assert.ok(invoiceLock > intentLock, 'Invoice lock must follow intent lock');
    });

    test('recomputes canonical scope and checks p_expected_scope_hash', () => {
      assert.match(fnBody, /public\.assert_canonical_checkout_scope_v1\(p_order_id\)/);
      assert.match(fnBody, /p_expected_scope_hash\s+IS\s+DISTINCT\s+FROM\s+o\.scope_hash/);
    });

    test('any existing invoice returns requires_review, cancelled=false, no mutations', () => {
      assert.match(fnBody, /'outcome',\s*'requires_review'/);
      assert.match(fnBody, /'cancelled',\s*false/);
      assert.match(fnBody, /'replayed',\s*false/);
      assert.match(fnBody, /'invoice_id',\s*v\.id/);
      // Ensure no UPDATE on payment_invoices exists in cancellation function
      assert.doesNotMatch(fnBody, /UPDATE\s+public\.payment_invoices/i);
    });

    test('no-invoice pending order cancels order + intent atomically and returns outcome=cancelled', () => {
      assert.match(fnBody, /UPDATE\s+public\.checkout_intents\s+SET\s+status\s*=\s*'cancelled'/i);
      assert.match(fnBody, /UPDATE\s+public\.checkout_orders\s+SET\s+status\s*=\s*'cancelled'/i);
      assert.match(fnBody, /'outcome',\s*'cancelled'/);
      assert.match(fnBody, /'cancelled',\s*true/);
      assert.match(fnBody, /'replayed',\s*false/);
      assert.match(fnBody, /'invoice_id',\s*NULL/i);
    });

    test('no-invoice replay returns replayed=true, cancelled=true, invoice_id=null', () => {
      assert.match(fnBody, /o\.status\s*=\s*'cancelled'\s+AND\s+i\.status\s*=\s*'cancelled'/);
      assert.match(fnBody, /'replayed',\s*true/);
    });

    test('paid or needs_review status rejects cancellation with requires_review', () => {
      assert.match(fnBody, /o\.status\s+IN\s*\('paid',\s*'needs_review'/);
    });

    test('cancellation receipt matches exact version 1 contract', () => {
      const keys = ['contract_version', 'order_id', 'user_id', 'intent_id', 'scope_hash', 'cancelled', 'outcome', 'replayed', 'invoice_id'];
      for (const k of keys) {
        assert.match(fnBody, new RegExp(`'${k}',`), `Cancellation receipt must contain key '${k}'`);
      }
    });
  });

  describe('5. apply.sql Composition and Safety Fence', () => {
    let applySql = '';
    test('loads apply.sql', () => {
      applySql = readTask3('apply.sql');
      assert.ok(applySql.length > 200, 'apply.sql must have substantive content');
    });

    test('enforces ON_ERROR_STOP and explicit checkout_task3_operator_authorized fence', () => {
      assert.match(applySql, /\\set\s+ON_ERROR_STOP\s+on/i);
      assert.match(applySql, /\\if\s+:\{\?checkout_task3_operator_authorized\}/i);
      assert.match(applySql, /\\quit\s+3/i);
    });

    test('enforces owner postgres and target project qkvjkcakxwiwmevgrgku in single transaction', () => {
      assert.match(applySql, /CURRENT_USER\s+IS\s+DISTINCT\s+FROM\s+'postgres'/i);
      assert.match(applySql, /qkvjkcakxwiwmevgrgku/);
      assert.match(applySql, /^BEGIN;/m);
      assert.match(applySql, /^COMMIT;/m);
    });

    test('acquires maintenance lock on legacy tables', () => {
      assert.match(
        applySql,
        /LOCK\s+TABLE\s+public\.users,\s*public\.checkout_orders,\s*public\.video_access,\s*public\.enrollments\s+IN\s+SHARE\s+ROW\s+EXCLUSIVE\s+MODE;/i
      );
    });

    test('composes Task 2 preflight, foundation, RPC, postconditions without nested transactions', () => {
      assert.match(applySql, /\\ir\s+\.\.\/marketing-checkout-phase3\/03_preflight\.sql/);
      assert.match(applySql, /\\ir\s+\.\.\/marketing-checkout-phase3\/04_foundation\.sql/);
      assert.match(applySql, /\\ir\s+\.\.\/marketing-checkout-phase3\/05_canonical_rpc\.sql/);
      assert.match(applySql, /\\ir\s+\.\.\/marketing-checkout-phase3\/07_postconditions\.sql/);
      assert.doesNotMatch(applySql, /\\ir\s+.*apply\.sql/, 'Must not nest or execute original apply.sql');
    });

    test('includes 01_application_contract.sql and 02_postconditions.sql before commit', () => {
      const idx01 = applySql.indexOf('\\ir 01_application_contract.sql');
      const idx02 = applySql.indexOf('\\ir 02_postconditions.sql');
      const idxCommit = applySql.indexOf('COMMIT;');
      assert.ok(idx01 > 0, 'Must include 01_application_contract.sql');
      assert.ok(idx02 > idx01, '02_postconditions.sql must follow 01_application_contract.sql');
      assert.ok(idxCommit > idx02, 'COMMIT must follow 02_postconditions.sql');
    });
  });

  describe('6. 02_postconditions.sql Verification Checks', () => {
    let postSql = '';
    test('loads 02_postconditions.sql', () => {
      postSql = readTask3('02_postconditions.sql');
      assert.ok(postSql.length > 500, '02_postconditions.sql must have substantive content');
    });

    test('verifies checkout_gateway_activation footprint, RLS, and zero client/service privileges', () => {
      assert.match(postSql, /checkout_gateway_activation/);
      assert.match(postSql, /relrowsecurity/);
      assert.match(postSql, /relforcerowsecurity/);
      assert.match(postSql, /has_table_privilege\(role_name,\s*'public\.checkout_gateway_activation'/);
      assert.match(postSql, /'anon'/);
      assert.match(postSql, /'authenticated'/);
      assert.match(postSql, /'service_role'/);
    });

    test('verifies get_checkout_gateway_readiness_v1 signature, owner, config, and service_role execute only', () => {
      assert.match(postSql, /get_checkout_gateway_readiness_v1/);
      assert.match(postSql, /search_path=""/);
      assert.match(postSql, /has_function_privilege\('service_role'/);
      assert.match(postSql, /has_function_privilege\('authenticated'/);
    });

    test('verifies cancel_checkout_intent_v1 signature, owner, config, and authenticated-only authority (denying service_role)', () => {
      assert.match(postSql, /cancel_checkout_intent_v1/);
      assert.match(postSql, /has_function_privilege\('anon'/);
      assert.match(postSql, /has_function_privilege\('authenticated'/);
      assert.match(postSql, /'authenticated_only'/);
    });

    test('verifies single enabled partial unique index on checkout_gateway_activation', () => {
      assert.match(postSql, /idx_checkout_gateway_activation_single_enabled/);
    });

    test('verifies immutability trigger attached and enabled with event bits 31', () => {
      assert.match(postSql, /trg_guard_checkout_gateway_activation_immutability/);
      assert.match(postSql, /guard_checkout_gateway_activation_immutability/);
      assert.match(postSql, /tgenabled\s*=\s*'O'/);
      assert.match(postSql, /tgtype\s*=\s*31/);
    });
  });

  describe('7. Operator Runbook / README.md Invariants', () => {
    let readme = '';
    test('loads README.md', () => {
      readme = readTask3('README.md');
      assert.ok(readme.length > 500, 'README.md must have substantive content');
    });

    test('documents prospective source-only status and target PG 17.6 / qkvjkcakxwiwmevgrgku', () => {
      assert.match(readme, /qkvjkcakxwiwmevgrgku/);
      assert.match(readme, /17\.6/);
      assert.match(readme, /SOURCE\s+ONLY/i);
    });

    test('documents empty default activation and no approval insertion scripts', () => {
      assert.match(readme, /checkout_gateway_activation/);
      assert.match(readme, /enabled\s*=\s*false/i);
    });

    test('documents readiness contract receipt and cancellation receipt outcome and invoice safety', () => {
      assert.match(readme, /get_checkout_gateway_readiness_v1/);
      assert.match(readme, /cancel_checkout_intent_v1/);
      assert.match(readme, /requires_review/);
    });
  });
});
