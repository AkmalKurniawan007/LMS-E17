'use strict';
// Offline emitter only. Input is retained fresh, fully applied local engine catalog.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const input = process.argv[2];
if (!input || !/^(?:task-6-collector|whole-feature-authority)-e17_midtrans_checkout_[a-z0-9_]+\.json$/.test(path.basename(input))) throw Error('scoped retained collector evidence required');
const evidence = JSON.parse(fs.readFileSync(input, 'utf8'));
if (evidence.marker !== 'midtrans-task1-local-dummy' || !evidence.appliedCatalog || evidence.commands.some(c => c.exit !== 0 && !c.stderr?.includes('read-only transaction'))) throw Error('unexpected evidence');
const expected = evidence.appliedCatalog;
// Do not trust golden output alone: retain protected baseline body verification.
const baseline = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../.superpowers/sdd/2026-11-13-midtrans-gateway/preflight/production-catalog.json')));
for (const f of baseline.functions.filter(f => f.schema === 'public' && (f.name.endsWith('_v1') || ['guard_users_role','guard_video_access_canonical_order','guard_module_access_grants_integrity'].includes(f.name)))) {
  if (!expected.functions.some(p => p.definition === f.definition)) throw Error('protected definition mismatch: ' + f.signature);
}
if (expected.tables.filter(t => t.name.endsWith('_v2')).length !== 14) throw Error('exact 14 private table inventory required');
for (const t of expected.tables.filter(t => t.name.endsWith('_v2'))) {
  if (t.owner !== 'postgres' || !t.rls || !t.force) throw Error('private security mismatch ' + t.name);
}
const context = require('./security-context.cjs');
const query = fs.readFileSync(path.join(__dirname, 'collector-catalog.sql'), 'utf8').trim().replace(/;$/, '');
const hash = crypto.createHash('sha256').update(JSON.stringify(expected)).digest('hex');
fs.writeFileSync(path.join(__dirname, '05_verify_read_only.sql'), `-- Read-only assertion collector; standalone psql, complete applied scoped public catalog.\n-- Generated offline from reviewed draft + fresh marked dummy catalog; not activation evidence.\n-- Expected catalog SHA256 ${hash}; regenerate only after reviewed SQL change.\n-- No helpers, DDL, grants, repairs or data writes. Caller may wrap BEGIN READ ONLY.\n\\set ON_ERROR_STOP on\nDO $collector$\nDECLARE expected jsonb := $expected$${JSON.stringify(expected)}$expected$::jsonb; actual jsonb; section text;\nBEGIN\n IF ${context.violation(context.catalog)} THEN RAISE EXCEPTION 'collector schema/default privilege drift'; END IF;\n IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname IN ('anon','authenticated','service_role')) OR (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role'))<>3 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') AND (rolsuper OR rolcanlogin OR NOT rolinherit OR rolbypassrls IS DISTINCT FROM (rolname='service_role'))) THEN RAISE EXCEPTION 'collector unsafe effective role context'; END IF;\n IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'collector requires PG17'; END IF;\n SELECT snapshot INTO actual FROM (${query}) captured(snapshot);\n FOR section IN SELECT jsonb_object_keys(expected) LOOP\n  IF actual->section IS DISTINCT FROM expected->section THEN RAISE EXCEPTION 'Midtrans postcondition drift: % (missing/extraneous object or false security/definition invariant)',section; END IF;\n END LOOP;\n RAISE NOTICE 'PASS complete exact protected/owned public inventory, owner, definition, ACL/effective privileges, column ACL, RLS/FORCE, constraints, indexes, policies and guards';\nEND $collector$;\nSELECT count(*) AS legacy_bootcamp_count FROM public.enrollments WHERE tier='bootcamp' AND checkout_order_id IS NULL;\n`);
const metadata = { expectedCatalogSha256: hash, catalogQuerySha256: crypto.createHash('sha256').update(query).digest('hex'), sections: Object.fromEntries(Object.entries(expected).map(([name, rows]) => [name, { count: rows.length, sha256: crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex') }])), relations: expected.tables.map(t => t.name), functions: expected.functions.map(f => f.signature) };
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(metadata, null, 2) + '\n', { flag: 'wx' });
console.log('Generated collector SHA256 expected catalog ' + hash);
