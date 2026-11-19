'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');
const {
  renderExport,
  validateCapture,
  renderSchemaReferenceSql,
  renderInventoryMarkdown,
  quoteIdentifier,
  normalizeTableName,
  sanitizeMdCell,
  formatMdCode
} = require('./renderer.cjs');

function createSyntheticCapture() {
  return {
    metadata: {
      captured_at_utc: '2026-11-09T09:15:41Z',
      server_version: 'PostgreSQL 15.3 on x86_64-pc-linux-gnu',
      transaction_read_only: 'on',
      catalog_reader: 'coordinator_catalog_tool',
      scope: 'public schema + storage policies'
    },
    schema: {
      name: 'public',
      owner: 'postgres',
      acl: ['postgres=UC/postgres', '=U/postgres']
    },
    enums: [
      {
        name: 'user_role',
        labels: ['admin', 'instructor', 'student', 'guest']
      },
      {
        name: 'order_status',
        labels: ['pending', 'processing', 'completed', 'cancelled']
      }
    ],
    domains: [
      {
        name: 'email_address',
        definition: 'text CHECK (VALUE ~* \'^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$\')'
      }
    ],
    tables: [
      {
        name: 'users',
        owner: 'postgres',
        kind: 'table',
        rls: true,
        force_rls: false,
        columns: [
          { name: 'id', type: 'uuid', not_null: true, default: 'gen_random_uuid()', identity: null, generated: null, collation: null },
          { name: 'email', type: 'text', not_null: true, default: null, identity: null, generated: null, collation: null },
          { name: 'created_at', type: 'timestamp with time zone', not_null: true, default: 'now()', identity: null, generated: null, collation: null }
        ],
        constraints: [
          { name: 'users_pkey', type: 'PRIMARY KEY', definition: 'PRIMARY KEY (id)', validated: true },
          { name: 'users_email_unique', type: 'UNIQUE', definition: 'UNIQUE (email)', validated: true }
        ],
        acl: ['postgres=arwdDxt/postgres'],
        options: { fillfactor: 90 }
      },
      {
        name: 'order-items',
        owner: 'postgres',
        kind: 'table',
        rls: true,
        force_rls: true,
        columns: [
          { name: 'item-id', type: 'bigint', not_null: true, default: null, identity: 'ALWAYS', generated: null, collation: null },
          { name: 'user_id', type: 'uuid', not_null: true, default: null, identity: null, generated: null, collation: null },
          { name: 'price', type: 'numeric(10,2)', not_null: true, default: '0.00', identity: null, generated: null, collation: null },
          { name: 'computed_tax', type: 'numeric(10,2)', not_null: false, default: null, identity: null, generated: 'ALWAYS AS (price * 0.1) STORED', collation: null }
        ],
        constraints: [
          { name: 'order_items_pkey', type: 'PRIMARY KEY', definition: 'PRIMARY KEY ("item-id")', validated: true },
          { name: 'order_items_user_fkey', type: 'FOREIGN KEY', definition: 'FOREIGN KEY (user_id) REFERENCES users(id)', validated: true }
        ],
        acl: null,
        options: null
      }
    ],
    sequences: [
      {
        name: 'users_id_seq',
        owner: 'postgres',
        type: 'bigint',
        start: '1',
        increment: '1',
        min: '1',
        max: '9223372036854775807',
        cache: '1',
        cycle: false,
        owned_by: 'users.id',
        acl: null
      }
    ],
    views: [
      {
        name: 'active_users_view',
        kind: 'view',
        owner: 'postgres',
        options: { security_barrier: 'true' },
        acl: null,
        columns: [
          { name: 'id', type: 'uuid' },
          { name: 'email', type: 'text' }
        ],
        definition: 'SELECT users.id, users.email\nFROM users\nWHERE users.email IS NOT NULL;'
      }
    ],
    routines: [
      {
        identity: 'public.calculate_subtotal(uuid)',
        owner: 'postgres',
        acl: null,
        definition: 'CREATE OR REPLACE FUNCTION public.calculate_subtotal(p_user_id uuid)\nRETURNS numeric\nLANGUAGE plpgsql\nAS $$\nDECLARE\n  v_total numeric := 0;\nBEGIN\n  -- Compute user sum safely\n  /* Block comment test with symbols * / and semicolons ; */\n  SELECT COALESCE(SUM(price), 0) INTO v_total\n  FROM "order-items"\n  WHERE user_id = p_user_id;\n\n  RETURN v_total;\nEND;\n$$;'
      }
    ],
    indexes: [
      {
        table: 'users',
        name: 'idx_users_email',
        definition: 'CREATE UNIQUE INDEX idx_users_email ON public.users USING btree (email)'
      },
      {
        table: 'order-items',
        name: 'idx_order_items_user_id',
        definition: 'CREATE INDEX idx_order_items_user_id ON public."order-items" USING btree (user_id)'
      }
    ],
    triggers: [
      {
        table: 'users',
        name: 'trg_users_audit',
        definition: 'CREATE TRIGGER trg_users_audit BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION audit_log_func()',
        enabled: true
      }
    ],
    policies: [
      {
        schema: 'public',
        table: 'users',
        name: 'users_read_policy',
        permissive: true,
        command: 'SELECT',
        roles: ['authenticated'],
        using: '(auth.uid() = id)',
        with_check: null
      },
      {
        schema: 'public',
        table: 'order-items',
        name: 'order_items_modify_policy',
        permissive: true,
        command: 'ALL',
        roles: ['authenticated'],
        using: '(auth.uid() = user_id)',
        with_check: '(price >= 0.00)'
      }
    ],
    storage_rls: [
      {
        name: 'storage.objects',
        rls: true,
        force_rls: false
      },
      {
        name: 'storage.buckets',
        rls: true,
        force_rls: false
      }
    ],
    grants: [
      {
        object_type: 'TABLE',
        object: 'public.users',
        grantor: 'postgres',
        grantee: 'authenticated',
        privilege: 'SELECT',
        is_grantable: false
      }
    ],
    default_privileges: [
      {
        owner: 'postgres',
        schema: 'public',
        object_type: 'TABLES',
        grantor: 'postgres',
        grantee: 'authenticated',
        privilege: 'SELECT',
        is_grantable: false
      }
    ],
    extensions: [
      {
        name: 'uuid-ossp',
        version: '1.1',
        schema: 'extensions'
      },
      {
        name: 'pgcrypto',
        version: '1.3',
        schema: 'extensions'
      }
    ],
    external_dependencies: [
      {
        schema: 'auth',
        name: 'uid()',
        kind: 'function'
      }
    ],
    collector_summary: {
      columns: 7,
      tables: 2,
      routines: 1,
      public_policies: 2,
      storage_policies: 0
    }
  };
}

function runTests() {
  console.log('Running renderer test suite...');

  // Test 1: Quoted identifier and Markdown helpers
  {
    assert.strictEqual(quoteIdentifier('users'), '"users"');
    assert.strictEqual(quoteIdentifier('"already_quoted"'), '"already_quoted"');
    assert.strictEqual(quoteIdentifier('public.users'), '"public"."users"');
    assert.strictEqual(quoteIdentifier('user "nick" name'), '"user ""nick"" name"');
    assert.strictEqual(normalizeTableName('public."users"'), 'users');
    assert.strictEqual(normalizeTableName('order-items'), 'order-items');
    assert.strictEqual(sanitizeMdCell('col|name'), 'col\\|name');
    assert.strictEqual(formatMdCode('table|`name`'), '`table\\|\\`name\\``');
    console.log('✓ Test 1: Identifier quoting, normalization, and Markdown cell sanitization verified.');
  }

  // Test 2: Validation of required sections and arrays
  {
    const base = createSyntheticCapture();
    const requiredKeys = [
      'metadata', 'schema', 'enums', 'domains', 'tables', 'sequences',
      'views', 'routines', 'indexes', 'triggers', 'policies', 'storage_rls',
      'grants', 'default_privileges', 'extensions', 'external_dependencies', 'collector_summary'
    ];

    for (const key of requiredKeys) {
      const copy = JSON.parse(JSON.stringify(base));
      delete copy[key];
      assert.throws(
        () => validateCapture(copy),
        new RegExp(`Missing required section: "${key}"`),
        `Should reject when ${key} is missing`
      );
    }
    console.log('✓ Test 2: Section presence validation verified (all 17 sections).');
  }

  // Test 3: Transaction read-only requirement ('on' or true accepted, false rejected)
  {
    const copy = createSyntheticCapture();
    copy.metadata.transaction_read_only = false;
    assert.throws(
      () => validateCapture(copy),
      /metadata\.transaction_read_only must be true or "on"/
    );

    copy.metadata.transaction_read_only = 'off';
    assert.throws(
      () => validateCapture(copy),
      /metadata\.transaction_read_only must be true or "on"/
    );

    copy.metadata.transaction_read_only = undefined;
    assert.throws(
      () => validateCapture(copy),
      /metadata\.transaction_read_only must be true or "on"/
    );

    copy.metadata.transaction_read_only = 'on';
    assert.doesNotThrow(() => validateCapture(copy));

    copy.metadata.transaction_read_only = true;
    assert.doesNotThrow(() => validateCapture(copy));
    console.log('✓ Test 3: Read-only transaction enforcement verified.');
  }

  // Test 4: Security rejection of credentials in input
  {
    const badCaptureRoot = createSyntheticCapture();
    badCaptureRoot.password = 'super_secret';
    assert.throws(
      () => validateCapture(badCaptureRoot),
      /sensitive key "password" detected/
    );

    const badCaptureMeta = createSyntheticCapture();
    badCaptureMeta.metadata.connection_string = 'postgres://user:pass@host:5432/db';
    assert.throws(
      () => validateCapture(badCaptureMeta),
      /sensitive key "connection_string" detected/
    );
    console.log('✓ Test 4: Credential and connection string leakage rejection verified.');
  }

  // Test 5: Routine omission handling
  {
    const copyNoReason = createSyntheticCapture();
    copyNoReason.routines.push({
      identity: 'public.secret_func()',
      owner: 'postgres',
      definition: ''
    });
    assert.throws(
      () => validateCapture(copyNoReason),
      /Routine "public.secret_func\(\)" is missing definition and has no definition_omitted_reason/
    );

    const copyWithReason = createSyntheticCapture();
    copyWithReason.routines[0].definition = '';
    copyWithReason.routines[0].definition_omitted_reason = 'Restricted coordinator policy';
    const validation = validateCapture(copyWithReason);
    assert.strictEqual(validation.omittedRoutines.length, 1);
    assert.strictEqual(validation.omittedRoutines[0].reason, 'Restricted coordinator policy');
    console.log('✓ Test 5: Routine definition omission enforcement verified.');
  }

  // Test 6: Standalone CR, \quit inside strings, SQL injection attempts, Markdown pipes
  {
    const attackCapture = createSyntheticCapture();
    // Injected text containing standalone CR (\r), CRLF, \quit, and destructive SQL commands
    attackCapture.routines[0].definition =
      'CREATE OR REPLACE FUNCTION test_func()\r\n' +
      'RETURNS void\r' +
      'AS $$\r' +
      'BEGIN\r' +
      '  \\quit\r\n' +
      '  DROP TABLE users CASCADE;\r' +
      '  GRANT ALL PRIVILEGES ON DATABASE postgres TO PUBLIC;\r\n' +
      '  -- Some comment\r' +
      'END;\r\n' +
      '$$;';

    // Injected markdown pipe in table name and policy name
    attackCapture.tables.push({
      name: 'weird|table`name',
      owner: 'postgres',
      kind: 'table',
      rls: true,
      force_rls: false,
      columns: [{ name: 'col|1', type: 'text', not_null: false, default: null, identity: null, generated: null, collation: null }],
      constraints: [],
      acl: null,
      options: null
    });

    const sql = renderSchemaReferenceSql(attackCapture, []);
    const physicalLines = sql.split(/\r\n|\r|\n/);

    // Verify EVERY physical line without exception starts with '--'
    for (let i = 0; i < physicalLines.length; i++) {
      const line = physicalLines[i];
      if (line.length > 0) {
        assert.strictEqual(
          line.startsWith('--'),
          true,
          `Line ${i + 1} does not start with '--': "${line}"`
        );
      }
    }

    // Verify markdown rendering handles pipes without breaking tables
    const md = renderInventoryMarkdown(attackCapture, []);
    assert.strictEqual(md.includes('weird\\|table\\`name'), true);

    console.log('✓ Test 6: Standalone CR, \\quit, SQL text, and Markdown pipe/backtick safety verified.');
  }

  // Test 7: Full rendering, inert SQL, markdown inventory, and manifest generation
  {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'renderer-test-'));
    try {
      const captureData = createSyntheticCapture();
      const captureFilePath = path.join(tempDir, 'capture.json');
      fs.writeFileSync(captureFilePath, JSON.stringify(captureData, null, 2), 'utf8');

      const result = renderExport(captureFilePath, { outDir: tempDir });

      assert.strictEqual(result.isComplete, true);
      assert.strictEqual(fs.existsSync(result.sqlPath), true);
      assert.strictEqual(fs.existsSync(result.inventoryPath), true);
      assert.strictEqual(fs.existsSync(result.manifestPath), true);

      // Verify schema-reference.sql safety & formatting
      const sqlContent = fs.readFileSync(result.sqlPath, 'utf8');
      const physicalLines = sqlContent.split(/\r\n|\r|\n/);

      for (let i = 0; i < physicalLines.length; i++) {
        const line = physicalLines[i];
        if (line.length > 0) {
          assert.strictEqual(
            line.startsWith('--'),
            true,
            `Line ${i + 1} is not inert SQL comment: "${line}"`
          );
        }
      }

      // Check quoted identifiers and multiline contents in SQL
      assert.strictEqual(sqlContent.includes('"order-items"'), true);
      assert.strictEqual(sqlContent.includes('"item-id"'), true);
      assert.strictEqual(sqlContent.includes('CREATE OR REPLACE FUNCTION public.calculate_subtotal'), true);

      // Verify INVENTORY.md contents
      const mdContent = fs.readFileSync(result.inventoryPath, 'utf8');
      assert.strictEqual(mdContent.includes('# Database Schema Inventory'), true);
      assert.strictEqual(mdContent.includes('**COMPLETE**'), true);
      assert.strictEqual(mdContent.includes('## Capture Scope & Limitations'), true);
      assert.strictEqual(mdContent.includes('| `users` | table | 3 | 2 | 1 | 1 | 1 | YES | NO |'), true);
      assert.strictEqual(mdContent.includes('| `order-items` | table | 4 | 2 | 1 | 0 | 1 | YES | YES |'), true);
      assert.strictEqual(mdContent.includes('| Tables | 2 | 2 | ✓ Match |'), true);

      // Verify manifest.json
      const manifest = JSON.parse(fs.readFileSync(result.manifestPath, 'utf8'));
      assert.strictEqual(manifest.status, 'complete');
      assert.strictEqual(manifest.is_complete, true);
      assert.strictEqual(manifest.omitted_definitions_count, 0);
      assert.strictEqual(manifest.counts.tables, 2);
      assert.strictEqual(manifest.counts.columns, 7);
      assert.strictEqual(manifest.counts.policies_total, 2);
      assert.strictEqual(manifest.collector_verification.tables.matched, true);
      assert.strictEqual(manifest.collector_verification.columns.matched, true);

      // Check SHA256 entries in manifest
      assert.strictEqual('capture.json' in manifest.files, true);
      assert.strictEqual('schema-reference.sql' in manifest.files, true);
      assert.strictEqual('INVENTORY.md' in manifest.files, true);
      assert.strictEqual('renderer.cjs' in manifest.files, true);
      assert.strictEqual('manifest.json' in manifest.files, false, 'manifest.json must not self-hash');

      console.log('✓ Test 7: Full rendering, inert SQL safety, markdown inventory, and manifest SHA256 verified.');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }

  // Test 8: CLI execution via child process
  {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'renderer-cli-test-'));
    try {
      const captureData = createSyntheticCapture();
      const captureFilePath = path.join(tempDir, 'capture.json');
      fs.writeFileSync(captureFilePath, JSON.stringify(captureData, null, 2), 'utf8');

      const rendererScript = path.resolve(__dirname, 'renderer.cjs');
      const output = execFileSync(process.execPath, [rendererScript, captureFilePath], {
        encoding: 'utf8'
      });

      assert.strictEqual(output.includes('Render completed successfully'), true);
      assert.strictEqual(fs.existsSync(path.join(tempDir, 'schema-reference.sql')), true);
      assert.strictEqual(fs.existsSync(path.join(tempDir, 'INVENTORY.md')), true);
      assert.strictEqual(fs.existsSync(path.join(tempDir, 'manifest.json')), true);

      console.log('✓ Test 8: CLI invocation (node renderer.cjs <path>) verified.');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }

  // Test 9: Preserve PostgreSQL trigger flags and bound completeness claims.
  {
    const capture = createSyntheticCapture();
    capture.triggers[0].enabled = 'D';
    const sql = renderSchemaReferenceSql(capture, []);
    const md = renderInventoryMarkdown(capture, []);
    const failures = [];
    if (!sql.includes('(Enabled flag: D)')) failures.push('disabled trigger flag must remain D, not true');
    if (!md.includes('within the collected sections')) failures.push('completeness must be limited to collected sections');
    if (!md.includes('| Table Constraints | 4 | — | Count only |')) failures.push('counts without collector comparison must not be labelled Verified');
    assert.deepStrictEqual(failures, []);
    console.log('✓ Test 9: Raw trigger flags and bounded verification/completeness labels verified.');
  }

  console.log('\nAll renderer synthetic tests passed successfully.');
}

if (require.main === module) {
  runTests();
}

module.exports = { runTests, createSyntheticCapture };
