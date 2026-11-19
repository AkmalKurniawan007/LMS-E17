'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REQUIRED_SECTIONS = [
  'metadata',
  'schema',
  'enums',
  'domains',
  'tables',
  'sequences',
  'views',
  'routines',
  'indexes',
  'triggers',
  'policies',
  'storage_rls',
  'grants',
  'default_privileges',
  'extensions',
  'external_dependencies',
  'collector_summary'
];

const ARRAY_SECTIONS = [
  'enums',
  'domains',
  'tables',
  'sequences',
  'views',
  'routines',
  'indexes',
  'triggers',
  'policies',
  'storage_rls',
  'grants',
  'default_privileges',
  'extensions',
  'external_dependencies'
];

const SENSITIVE_KEYS = [
  'password',
  'secret',
  'token',
  'credential',
  'credentials',
  'connection_string',
  'dsn',
  'database_url',
  'auth_token'
];

function quoteIdentifier(ident) {
  if (ident === undefined || ident === null) return '""';
  const str = String(ident);
  if (str.includes('.')) {
    return str.split('.').map(part => quoteIdentifier(part)).join('.');
  }
  if (str.startsWith('"') && str.endsWith('"')) return str;
  return `"${str.replace(/"/g, '""')}"`;
}

function normalizeTableName(name) {
  if (!name) return '';
  const parts = String(name).split('.');
  const last = parts[parts.length - 1];
  return last.replace(/^"|"$/g, '').trim();
}

function sanitizeMdCell(text) {
  if (text === null || text === undefined) return '—';
  const str = String(text).split(/\r\n|\r|\n/).join(' ').trim();
  return str.replace(/\|/g, '\\|');
}

function formatMdCode(text) {
  if (text === null || text === undefined) return '—';
  const str = String(text).split(/\r\n|\r|\n/).join(' ').trim();
  const escaped = str.replace(/\|/g, '\\|').replace(/`/g, '\\`');
  return `\`${escaped}\``;
}

function formatCommentBlock(text, indent = '--   ') {
  if (text === null || text === undefined) return `${indent}(none)`;
  const str = String(text);
  if (!str.trim()) return `${indent}(empty)`;
  return str.split(/\r\n|\r|\n/).map(line => `${indent}${line}`).join('\n');
}

function validateCapture(capture) {
  if (!capture || typeof capture !== 'object' || Array.isArray(capture)) {
    throw new Error('Invalid input: capture must be a non-null JSON object');
  }

  // Security check: reject top-level or metadata credentials
  for (const key of SENSITIVE_KEYS) {
    if (key in capture) {
      throw new Error(`Security validation failure: sensitive key "${key}" detected at capture root`);
    }
    if (capture.metadata && typeof capture.metadata === 'object' && key in capture.metadata) {
      throw new Error(`Security validation failure: sensitive key "${key}" detected in capture metadata`);
    }
  }

  for (const section of REQUIRED_SECTIONS) {
    if (!(section in capture) || capture[section] === null || capture[section] === undefined) {
      throw new Error(`Missing required section: "${section}"`);
    }
  }

  for (const section of ARRAY_SECTIONS) {
    if (!Array.isArray(capture[section])) {
      throw new Error(`Section "${section}" must be an array`);
    }
  }

  if (typeof capture.metadata !== 'object' || Array.isArray(capture.metadata)) {
    throw new Error('Section "metadata" must be an object');
  }

  const ro = capture.metadata.transaction_read_only;
  const isRo = ro === true || String(ro).toLowerCase() === 'on' || String(ro).toLowerCase() === 'true';
  if (!isRo) {
    throw new Error('Validation failed: metadata.transaction_read_only must be true or "on"');
  }

  const omittedRoutines = [];
  for (let i = 0; i < capture.routines.length; i++) {
    const routine = capture.routines[i];
    const identity = routine.identity || `routine[${i}]`;
    const hasDef = typeof routine.definition === 'string' && routine.definition.trim().length > 0;
    if (!hasDef) {
      if (!routine.definition_omitted_reason) {
        throw new Error(`Routine "${identity}" is missing definition and has no definition_omitted_reason`);
      }
      omittedRoutines.push({
        type: 'routine',
        identity,
        reason: routine.definition_omitted_reason
      });
    }
  }

  return { omittedRoutines };
}

function renderSchemaReferenceSql(capture, omittedRoutines) {
  const lines = [];

  // Guard banner: 100% inert SQL comments
  lines.push('-- REFERENCE ONLY: PRODUCTION CATALOG SCHEMA EXPORT (NON-EXECUTABLE)');
  lines.push('-- \\quit (inert SQL comment guard: entire file is comments, not executable)');
  lines.push('-- ============================================================================');
  lines.push('-- WARNING: THIS FILE IS NOT EXECUTABLE.');
  lines.push('-- DO NOT RUN THIS FILE AGAINST ANY DATABASE ENGINE.');
  lines.push('-- IT IS NOT A PG_DUMP, NOT A MIGRATION, AND NOT A RESTORE SCRIPT.');
  lines.push('-- NO RESTORE VALIDATION HAS BEEN PERFORMED OR CLAIMED.');
  lines.push('--');
  lines.push('-- ALL DEFINITIONS ARE RENDERED AS INERT SQL COMMENTS (PREFIXED WITH \'--\')');
  lines.push('-- TO PREVENT ACCIDENTAL APPLICATION OR EXECUTION BY ANY CLIENT.');
  lines.push('-- MACHINE-READABLE AUTHORITATIVE EXPORT IS STORED IN capture.json.');
  lines.push('--');
  lines.push(`-- Captured At (UTC):  ${capture.metadata.captured_at_utc || 'unknown'}`);
  lines.push(`-- Server Version:     ${capture.metadata.server_version || 'unknown'}`);
  lines.push(`-- Catalog Reader:     ${capture.metadata.catalog_reader || 'unknown'}`);
  lines.push(`-- Scope:              ${capture.metadata.scope || 'unknown'}`);
  lines.push(`-- Transaction RO:     ${capture.metadata.transaction_read_only}`);
  if (omittedRoutines.length > 0) {
    lines.push('--');
    lines.push(`-- WARNING: ${omittedRoutines.length} DEFINITION(S) OMITTED (EXPORT INCOMPLETE)`);
    for (const om of omittedRoutines) {
      lines.push(`--   - ${om.type}: ${om.identity} (Reason: ${om.reason})`);
    }
  }
  lines.push('-- ============================================================================');
  lines.push('--');

  // 1. Schema
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push('-- 1. SCHEMA');
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- Schema Name: ${quoteIdentifier(capture.schema.name)}`);
  lines.push(`-- Owner:       ${quoteIdentifier(capture.schema.owner)}`);
  lines.push(`-- ACL:         ${Array.isArray(capture.schema.acl) ? capture.schema.acl.join(', ') : (capture.schema.acl || 'none')}`);
  lines.push('--');

  // 2. Extensions
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 2. EXTENSIONS (${capture.extensions.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.extensions.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const ext of capture.extensions) {
      lines.push(`-- Extension: ${quoteIdentifier(ext.name)} (Version: ${ext.version}, Schema: ${quoteIdentifier(ext.schema)})`);
    }
  }
  lines.push('--');

  // 3. Enums
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 3. ENUMS (${capture.enums.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.enums.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const en of capture.enums) {
      const labels = Array.isArray(en.labels) ? en.labels.map(l => `'${String(l).replace(/'/g, "''")}'`).join(', ') : '';
      lines.push(`-- Enum: ${quoteIdentifier(en.name)}`);
      lines.push(`--   Labels: [ ${labels} ]`);
    }
  }
  lines.push('--');

  // 4. Domains
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 4. DOMAINS (${capture.domains.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.domains.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const dom of capture.domains) {
      lines.push(`-- Domain: ${quoteIdentifier(dom.name)}`);
      lines.push(formatCommentBlock(dom.definition, '--   Definition: '));
    }
  }
  lines.push('--');

  // 5. Sequences
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 5. SEQUENCES (${capture.sequences.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.sequences.length === 0) {
    lines.push('-- (none - no sequence state captured)');
  } else {
    for (const seq of capture.sequences) {
      lines.push(`-- Sequence: ${quoteIdentifier(seq.name)}`);
      lines.push(`--   Owner:     ${quoteIdentifier(seq.owner)}`);
      lines.push(`--   Type:      ${seq.type || 'bigint'}`);
      lines.push(`--   Start:     ${seq.start}`);
      lines.push(`--   Increment: ${seq.increment}`);
      lines.push(`--   Min:       ${seq.min}`);
      lines.push(`--   Max:       ${seq.max}`);
      lines.push(`--   Cache:     ${seq.cache}`);
      lines.push(`--   Cycle:     ${seq.cycle}`);
      lines.push(`--   Owned By:  ${seq.owned_by ? quoteIdentifier(seq.owned_by) : 'none'}`);
      lines.push(`--   ACL:       ${seq.acl || 'none'}`);
    }
  }
  lines.push('--');

  // 6. Tables
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 6. TABLES (${capture.tables.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.tables.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const tbl of capture.tables) {
      lines.push(`-- Table: ${quoteIdentifier(tbl.name)} (Kind: ${tbl.kind || 'table'}, Owner: ${quoteIdentifier(tbl.owner)})`);
      lines.push(`--   Row Level Security: rls=${Boolean(tbl.rls)}, force_rls=${Boolean(tbl.force_rls)}`);
      lines.push(`--   Options: ${tbl.options ? JSON.stringify(tbl.options) : 'none'}`);
      lines.push(`--   ACL:     ${Array.isArray(tbl.acl) ? tbl.acl.join(', ') : (tbl.acl || 'none')}`);
      
      const cols = Array.isArray(tbl.columns) ? tbl.columns : [];
      lines.push(`--   Columns (${cols.length}):`);
      for (const col of cols) {
        const parts = [
          quoteIdentifier(col.name),
          col.type,
          col.not_null ? 'NOT NULL' : 'NULL'
        ];
        if (col.default !== null && col.default !== undefined && col.default !== '') parts.push(`DEFAULT ${col.default}`);
        if (col.identity) parts.push(`IDENTITY ${col.identity}`);
        if (col.generated) parts.push(`GENERATED ${col.generated}`);
        if (col.collation) parts.push(`COLLATE ${col.collation}`);
        lines.push(`--     - ${parts.join(' ')}`);
      }

      const cons = Array.isArray(tbl.constraints) ? tbl.constraints : [];
      lines.push(`--   Constraints (${cons.length}):`);
      for (const con of cons) {
        lines.push(`--     - [${con.type || 'constraint'}] ${quoteIdentifier(con.name)}: ${con.definition} (validated: ${con.validated !== false})`);
      }
      lines.push('--');
    }
  }
  lines.push('--');

  // 7. Views
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 7. VIEWS (${capture.views.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.views.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const view of capture.views) {
      lines.push(`-- View: ${quoteIdentifier(view.name)} (Kind: ${view.kind || 'view'}, Owner: ${quoteIdentifier(view.owner)})`);
      lines.push(`--   Options: ${view.options ? JSON.stringify(view.options) : 'none'}`);
      lines.push(`--   ACL:     ${Array.isArray(view.acl) ? view.acl.join(', ') : (view.acl || 'none')}`);
      const cols = Array.isArray(view.columns) ? view.columns : [];
      lines.push(`--   Columns (${cols.length}):`);
      for (const col of cols) {
        lines.push(`--     - ${quoteIdentifier(col.name)} ${col.type}`);
      }
      lines.push('--   Definition:');
      lines.push(formatCommentBlock(view.definition, '--     '));
      lines.push('--');
    }
  }
  lines.push('--');

  // 8. Routines
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 8. ROUTINES (${capture.routines.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.routines.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const rout of capture.routines) {
      lines.push(`-- Routine: ${rout.identity || 'unnamed'} (Owner: ${quoteIdentifier(rout.owner)})`);
      lines.push(`--   ACL: ${Array.isArray(rout.acl) ? rout.acl.join(', ') : (rout.acl || 'none')}`);
      if (rout.definition_omitted_reason) {
        lines.push(`--   DEFINITION OMITTED: ${rout.definition_omitted_reason}`);
      } else {
        lines.push('--   Definition:');
        lines.push(formatCommentBlock(rout.definition, '--     '));
      }
      lines.push('--');
    }
  }
  lines.push('--');

  // 9. Indexes
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 9. INDEXES (${capture.indexes.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.indexes.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const idx of capture.indexes) {
      lines.push(`-- Index: ${quoteIdentifier(idx.name)} ON ${quoteIdentifier(idx.table)}`);
      lines.push(formatCommentBlock(idx.definition, '--   Definition: '));
      lines.push('--');
    }
  }
  lines.push('--');

  // 10. Triggers
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 10. TRIGGERS (${capture.triggers.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.triggers.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const trig of capture.triggers) {
      lines.push(`-- Trigger: ${quoteIdentifier(trig.name)} ON ${quoteIdentifier(trig.table)} (Enabled flag: ${trig.enabled ?? 'unknown'})`);
      lines.push(formatCommentBlock(trig.definition, '--   Definition: '));
      lines.push('--');
    }
  }
  lines.push('--');

  // 11. Policies
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 11. POLICIES (${capture.policies.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.policies.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const pol of capture.policies) {
      const roles = Array.isArray(pol.roles) ? pol.roles.join(', ') : (pol.roles || 'public');
      lines.push(`-- Policy: ${quoteIdentifier(pol.name)} ON ${quoteIdentifier(pol.schema)}.${quoteIdentifier(pol.table)}`);
      lines.push(`--   Permissive: ${pol.permissive !== false}`);
      lines.push(`--   Command:    ${pol.command || 'ALL'}`);
      lines.push(`--   Roles:      ${roles}`);
      lines.push('--   USING:');
      lines.push(formatCommentBlock(pol.using, '--     '));
      lines.push('--   WITH CHECK:');
      lines.push(formatCommentBlock(pol.with_check, '--     '));
      lines.push('--');
    }
  }
  lines.push('--');

  // 12. Storage RLS
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 12. STORAGE RLS (${capture.storage_rls.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.storage_rls.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const st of capture.storage_rls) {
      lines.push(`-- Storage Object: ${quoteIdentifier(st.name)} (RLS: ${Boolean(st.rls)}, Force RLS: ${Boolean(st.force_rls)})`);
    }
  }
  lines.push('--');

  // 13. Grants
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 13. GRANTS (${capture.grants.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.grants.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const gr of capture.grants) {
      lines.push(`-- Grant: ${gr.privilege} ON ${gr.object_type} ${quoteIdentifier(gr.object)} TO ${quoteIdentifier(gr.grantee)} (Grantor: ${quoteIdentifier(gr.grantor)}, Grantable: ${Boolean(gr.is_grantable)})`);
    }
  }
  lines.push('--');

  // 14. Default Privileges
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 14. DEFAULT PRIVILEGES (${capture.default_privileges.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.default_privileges.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const dp of capture.default_privileges) {
      lines.push(`-- Default Privilege: ${dp.privilege} ON ${dp.object_type} IN SCHEMA ${quoteIdentifier(dp.schema)} FOR OWNER ${quoteIdentifier(dp.owner)} TO ${quoteIdentifier(dp.grantee)} (Grantor: ${quoteIdentifier(dp.grantor)}, Grantable: ${Boolean(dp.is_grantable)})`);
    }
  }
  lines.push('--');

  // 15. External Dependencies
  lines.push('-- ----------------------------------------------------------------------------');
  lines.push(`-- 15. EXTERNAL DEPENDENCIES (${capture.external_dependencies.length})`);
  lines.push('-- ----------------------------------------------------------------------------');
  if (capture.external_dependencies.length === 0) {
    lines.push('-- (none)');
  } else {
    for (const dep of capture.external_dependencies) {
      lines.push(`-- Dependency: [${dep.kind}] ${quoteIdentifier(dep.schema)}.${quoteIdentifier(dep.name)}`);
    }
  }
  lines.push('--');

  // Safety post-processing: split every physical line by /\r\n|\r|\n/
  // and guarantee that every single line begins with '--' comment prefix.
  const rawText = lines.join('\n');
  const physicalLines = rawText.split(/\r\n|\r|\n/);
  const commentSafeLines = physicalLines.map(line => {
    if (line.startsWith('--')) return line;
    return `-- ${line}`;
  });

  return commentSafeLines.join('\n') + '\n';
}

function renderInventoryMarkdown(capture, omittedRoutines) {
  const lines = [];

  const isComplete = omittedRoutines.length === 0;

  lines.push('# Database Schema Inventory');
  lines.push('');
  lines.push('> **REFERENCE EXPORT ONLY**');
  lines.push('> Non-executable production catalog reference export.');
  lines.push(`> Captured at: \`${capture.metadata.captured_at_utc || 'unknown'}\` | Server: \`${capture.metadata.server_version || 'unknown'}\` | Reader: \`${capture.metadata.catalog_reader || 'unknown'}\` | Scope: \`${capture.metadata.scope || 'unknown'}\``);
  lines.push('');

  lines.push('## Status');
  if (isComplete) {
    lines.push('**COMPLETE** within the collected sections: no routine definitions were withheld. This is not a complete database dump; see the scope limitations and README.md.');
  } else {
    lines.push('⚠️ **INCOMPLETE EXPORT WARNING**: One or more definitions were omitted by request or restriction:');
    for (const om of omittedRoutines) {
      lines.push(`- **${sanitizeMdCell(om.type)}** \`${sanitizeMdCell(om.identity)}\`: ${sanitizeMdCell(om.reason)}`);
    }
  }
  lines.push('');

  // Scope and Limitations section
  lines.push('## Capture Scope & Limitations');
  lines.push('- **Included**: `public` application schema catalog objects, Storage RLS policies (`storage.objects`), and Storage table RLS flags.');
  lines.push('- **Excluded**:');
  lines.push('  - `auth` schema internal definitions, triggers, and accounts.');
  lines.push('  - Storage objects / bucket file contents and binary row data.');
  lines.push('  - Database-wide system objects, cluster settings, and server credentials.');
  lines.push('  - All application business data rows (strictly zero table data rows captured).');
  lines.push('- **Execution Notice**: This catalog export is purely for structural auditing and documentation. All definitions in `schema-reference.sql` are rendered as inert SQL comments and are NOT executable as migrations or restore scripts.');
  lines.push('');

  // Collector Summary Verification
  const collector = capture.collector_summary && typeof capture.collector_summary === 'object'
    ? capture.collector_summary
    : {};

  const totalColumns = capture.tables.reduce((acc, t) => acc + (Array.isArray(t.columns) ? t.columns.length : 0), 0);
  const totalConstraints = capture.tables.reduce((acc, t) => acc + (Array.isArray(t.constraints) ? t.constraints.length : 0), 0);
  const publicPoliciesCount = capture.policies.filter(p => p.schema === 'public' || !p.schema).length;
  const storagePoliciesCount = capture.policies.filter(p => p.schema === 'storage').length;

  lines.push('## Collector Summary Verification');
  lines.push('| Section / Metric | Export Count | Collector Stated Count | Status |');
  lines.push('|:---|---:|---:|:---:|');

  const checkRows = [
    { name: 'Tables', count: capture.tables.length, coll: collector.tables },
    { name: 'Table Columns', count: totalColumns, coll: collector.columns },
    { name: 'Table Constraints', count: totalConstraints, coll: collector.constraints },
    { name: 'Indexes', count: capture.indexes.length, coll: collector.indexes },
    { name: 'Routines (Functions/Procedures)', count: capture.routines.length, coll: collector.routines },
    { name: 'Triggers (Public non-internal)', count: capture.triggers.length, coll: collector.triggers },
    { name: 'Views', count: capture.views.length, coll: collector.views },
    { name: 'Enums', count: capture.enums.length, coll: collector.enums },
    { name: 'Domains', count: capture.domains.length, coll: collector.domains },
    { name: 'Sequences', count: capture.sequences.length, coll: collector.sequences },
    { name: 'RLS Policies (Public)', count: publicPoliciesCount, coll: collector.public_policies },
    { name: 'RLS Policies (Storage)', count: storagePoliciesCount, coll: collector.storage_policies },
    { name: 'RLS Policies (Total)', count: capture.policies.length, coll: collector.policies },
    { name: 'Storage RLS Objects', count: capture.storage_rls.length, coll: collector.storage_rls },
    { name: 'Grants', count: capture.grants.length, coll: collector.grants },
    { name: 'Default Privileges', count: capture.default_privileges.length, coll: collector.default_privileges },
    { name: 'Extensions', count: capture.extensions.length, coll: collector.extensions },
    { name: 'External Dependencies', count: capture.external_dependencies.length, coll: collector.external_dependencies }
  ];

  for (const r of checkRows) {
    const collStr = (r.coll !== undefined && r.coll !== null) ? String(r.coll) : '—';
    let statusStr = '—';
    if (r.coll !== undefined && r.coll !== null) {
      statusStr = r.coll === r.count ? '✓ Match' : '⚠️ Mismatch';
    } else {
      statusStr = 'Count only';
    }
    lines.push(`| ${sanitizeMdCell(r.name)} | ${r.count} | ${collStr} | ${statusStr} |`);
  }
  lines.push('');

  // Table Inventory
  lines.push('## Tables Inventory');
  lines.push('| Table Name | Kind | Columns | Constraints | Indexes | Triggers | Policies | RLS Enabled | Force RLS |');
  lines.push('|:---|:---|---:|---:|---:|---:|---:|:---:|:---:|');

  if (capture.tables.length === 0) {
    lines.push('| *(none)* | — | — | — | — | — | — | — | — |');
  } else {
    for (const tbl of capture.tables) {
      const normName = normalizeTableName(tbl.name);
      
      const colCount = Array.isArray(tbl.columns) ? tbl.columns.length : 0;
      const conCount = Array.isArray(tbl.constraints) ? tbl.constraints.length : 0;
      
      const idxCount = capture.indexes.filter(idx => {
        return idx.table === tbl.name || normalizeTableName(idx.table) === normName;
      }).length;

      const trgCount = capture.triggers.filter(trg => {
        return trg.table === tbl.name || normalizeTableName(trg.table) === normName;
      }).length;

      const polCount = capture.policies.filter(pol => {
        return (pol.schema === 'public' || !pol.schema) &&
          (pol.table === tbl.name || normalizeTableName(pol.table) === normName);
      }).length;

      const rlsStr = tbl.rls ? 'YES' : 'NO';
      const forceRlsStr = tbl.force_rls ? 'YES' : 'NO';

      lines.push(`| ${formatMdCode(tbl.name)} | ${sanitizeMdCell(tbl.kind || 'table')} | ${colCount} | ${conCount} | ${idxCount} | ${trgCount} | ${polCount} | ${rlsStr} | ${forceRlsStr} |`);
    }
  }
  lines.push('');

  // Views Inventory
  lines.push('## Views Inventory');
  lines.push('| View Name | Kind | Owner | Columns |');
  lines.push('|:---|:---|:---|---:|');
  if (capture.views.length === 0) {
    lines.push('| *(none)* | — | — | — |');
  } else {
    for (const v of capture.views) {
      const colCount = Array.isArray(v.columns) ? v.columns.length : 0;
      lines.push(`| ${formatMdCode(v.name)} | ${sanitizeMdCell(v.kind || 'view')} | ${formatMdCode(v.owner)} | ${colCount} |`);
    }
  }
  lines.push('');

  // Sequences Inventory
  lines.push('## Sequences Inventory');
  lines.push('| Sequence Name | Type | Owner | Owned By Column | Cycle |');
  lines.push('|:---|:---|:---|:---|:---:|');
  if (capture.sequences.length === 0) {
    lines.push('| *(none - sequence state excluded)* | — | — | — | — |');
  } else {
    for (const s of capture.sequences) {
      lines.push(`| ${formatMdCode(s.name)} | ${sanitizeMdCell(s.type || 'bigint')} | ${formatMdCode(s.owner)} | ${s.owned_by ? formatMdCode(s.owned_by) : '*(none)*'} | ${s.cycle ? 'YES' : 'NO'} |`);
    }
  }
  lines.push('');

  // Enums Inventory
  lines.push('## Enums Inventory');
  lines.push('| Enum Name | Labels Count | Labels |');
  lines.push('|:---|---:|:---|');
  if (capture.enums.length === 0) {
    lines.push('| *(none)* | — | — |');
  } else {
    for (const en of capture.enums) {
      const labels = Array.isArray(en.labels) ? en.labels.map(l => formatMdCode(l)).join(', ') : '';
      lines.push(`| ${formatMdCode(en.name)} | ${Array.isArray(en.labels) ? en.labels.length : 0} | ${labels} |`);
    }
  }
  lines.push('');

  // Policies Inventory
  lines.push('## Row Level Security Policies Inventory');
  lines.push(`### Application / Public Policies (${publicPoliciesCount})`);
  lines.push('| Policy Name | Table | Command | Permissive | Roles |');
  lines.push('|:---|:---|:---|:---|:---|');
  const pubPolicies = capture.policies.filter(p => p.schema === 'public' || !p.schema);
  if (pubPolicies.length === 0) {
    lines.push('| *(none)* | — | — | — | — |');
  } else {
    for (const p of pubPolicies) {
      const roles = Array.isArray(p.roles) ? p.roles.map(r => sanitizeMdCell(r)).join(', ') : sanitizeMdCell(p.roles || 'public');
      lines.push(`| ${formatMdCode(p.name)} | ${formatMdCode(p.table)} | ${sanitizeMdCell(p.command || 'ALL')} | ${p.permissive !== false ? 'YES' : 'NO'} | ${roles} |`);
    }
  }
  lines.push('');

  lines.push(`### Storage Policies (${storagePoliciesCount})`);
  lines.push('| Policy Name | Table | Command | Permissive | Roles |');
  lines.push('|:---|:---|:---|:---|:---|');
  const storPolicies = capture.policies.filter(p => p.schema === 'storage');
  if (storPolicies.length === 0) {
    lines.push('| *(none)* | — | — | — | — |');
  } else {
    for (const p of storPolicies) {
      const roles = Array.isArray(p.roles) ? p.roles.map(r => sanitizeMdCell(r)).join(', ') : sanitizeMdCell(p.roles || 'public');
      lines.push(`| ${formatMdCode(p.name)} | ${formatMdCode(p.table)} | ${sanitizeMdCell(p.command || 'ALL')} | ${p.permissive !== false ? 'YES' : 'NO'} | ${roles} |`);
    }
  }
  lines.push('');

  lines.push(`### Storage RLS Objects (${capture.storage_rls.length})`);
  lines.push('| Object Name | RLS Enabled | Force RLS |');
  lines.push('|:---|:---:|:---:|');
  if (capture.storage_rls.length === 0) {
    lines.push('| *(none)* | — | — |');
  } else {
    for (const st of capture.storage_rls) {
      lines.push(`| ${formatMdCode(st.name)} | ${st.rls ? 'YES' : 'NO'} | ${st.force_rls ? 'YES' : 'NO'} |`);
    }
  }
  lines.push('');

  // Routines Inventory
  lines.push(`## Routines Inventory (${capture.routines.length})`);
  lines.push('| Routine Identity | Owner | Definition Status |');
  lines.push('|:---|:---|:---|');
  if (capture.routines.length === 0) {
    lines.push('| *(none)* | — | — |');
  } else {
    for (const r of capture.routines) {
      const status = r.definition_omitted_reason ? `⚠️ OMITTED (${sanitizeMdCell(r.definition_omitted_reason)})` : 'PRESENT';
      lines.push(`| ${formatMdCode(r.identity || 'unnamed')} | ${formatMdCode(r.owner)} | ${status} |`);
    }
  }
  lines.push('');

  return lines.join('\n') + '\n';
}

function sha256File(filePath) {
  const content = fs.readFileSync(filePath);
  return {
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
    size_bytes: content.length
  };
}

function renderExport(captureInput, options = {}) {
  let capture;
  let captureFilePath = null;

  if (typeof captureInput === 'string') {
    captureFilePath = path.resolve(captureInput);
    if (!fs.existsSync(captureFilePath)) {
      throw new Error(`Capture file not found: ${captureFilePath}`);
    }
    const raw = fs.readFileSync(captureFilePath, 'utf8');
    try {
      capture = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Failed to parse capture JSON: ${err.message}`);
    }
  } else if (typeof captureInput === 'object' && captureInput !== null) {
    capture = captureInput;
    if (options.captureFilePath) {
      captureFilePath = path.resolve(options.captureFilePath);
    }
  } else {
    throw new Error('captureInput must be a file path string or parsed JSON object');
  }

  const { omittedRoutines } = validateCapture(capture);
  const outDir = options.outDir
    ? path.resolve(options.outDir)
    : (captureFilePath ? path.dirname(captureFilePath) : process.cwd());

  const isComplete = omittedRoutines.length === 0;

  // 1. Render schema-reference.sql
  const sqlContent = renderSchemaReferenceSql(capture, omittedRoutines);
  const sqlPath = path.join(outDir, 'schema-reference.sql');
  fs.writeFileSync(sqlPath, sqlContent, 'utf8');

  // 2. Render INVENTORY.md
  const inventoryContent = renderInventoryMarkdown(capture, omittedRoutines);
  const inventoryPath = path.join(outDir, 'INVENTORY.md');
  fs.writeFileSync(inventoryPath, inventoryContent, 'utf8');

  // 3. Compute manifest file hashes (capture.json, schema-reference.sql, INVENTORY.md, renderer files)
  const filesManifest = {};

  if (captureFilePath && fs.existsSync(captureFilePath)) {
    filesManifest['capture.json'] = sha256File(captureFilePath);
  }

  filesManifest['schema-reference.sql'] = sha256File(sqlPath);
  filesManifest['INVENTORY.md'] = sha256File(inventoryPath);

  // Add renderer files if present
  const rendererFile = path.join(__dirname, 'renderer.cjs');
  if (fs.existsSync(rendererFile)) {
    filesManifest['renderer.cjs'] = sha256File(rendererFile);
  }

  const testFile = path.join(__dirname, 'renderer.test.cjs');
  if (fs.existsSync(testFile)) {
    filesManifest['renderer.test.cjs'] = sha256File(testFile);
  }

  const totalColumns = capture.tables.reduce((acc, t) => acc + (Array.isArray(t.columns) ? t.columns.length : 0), 0);
  const totalConstraints = capture.tables.reduce((acc, t) => acc + (Array.isArray(t.constraints) ? t.constraints.length : 0), 0);
  const publicPoliciesCount = capture.policies.filter(p => p.schema === 'public' || !p.schema).length;
  const storagePoliciesCount = capture.policies.filter(p => p.schema === 'storage').length;

  const collector = capture.collector_summary && typeof capture.collector_summary === 'object'
    ? capture.collector_summary
    : {};

  const collectorVerification = {
    tables: {
      stated: collector.tables ?? null,
      rendered: capture.tables.length,
      matched: collector.tables !== undefined ? collector.tables === capture.tables.length : true
    },
    columns: {
      stated: collector.columns ?? null,
      rendered: totalColumns,
      matched: collector.columns !== undefined ? collector.columns === totalColumns : true
    },
    routines: {
      stated: collector.routines ?? null,
      rendered: capture.routines.length,
      matched: collector.routines !== undefined ? collector.routines === capture.routines.length : true
    },
    public_policies: {
      stated: collector.public_policies ?? null,
      rendered: publicPoliciesCount,
      matched: collector.public_policies !== undefined ? collector.public_policies === publicPoliciesCount : true
    },
    storage_policies: {
      stated: collector.storage_policies ?? null,
      rendered: storagePoliciesCount,
      matched: collector.storage_policies !== undefined ? collector.storage_policies === storagePoliciesCount : true
    }
  };

  const manifest = {
    manifest_version: '1.0.0',
    export_type: 'production_catalog_reference',
    generated_at_utc: new Date().toISOString(),
    status: isComplete ? 'complete' : 'incomplete',
    is_complete: isComplete,
    omitted_definitions_count: omittedRoutines.length,
    omitted_definitions: omittedRoutines,
    metadata: {
      captured_at_utc: capture.metadata.captured_at_utc || null,
      server_version: capture.metadata.server_version || null,
      transaction_read_only: capture.metadata.transaction_read_only,
      catalog_reader: capture.metadata.catalog_reader || null,
      scope: capture.metadata.scope || null
    },
    counts: {
      tables: capture.tables.length,
      columns: totalColumns,
      constraints: totalConstraints,
      indexes: capture.indexes.length,
      routines: capture.routines.length,
      triggers: capture.triggers.length,
      views: capture.views.length,
      enums: capture.enums.length,
      domains: capture.domains.length,
      sequences: capture.sequences.length,
      policies_total: capture.policies.length,
      policies_public: publicPoliciesCount,
      policies_storage: storagePoliciesCount,
      storage_rls: capture.storage_rls.length,
      grants: capture.grants.length,
      default_privileges: capture.default_privileges.length,
      extensions: capture.extensions.length,
      external_dependencies: capture.external_dependencies.length
    },
    collector_verification: collectorVerification,
    files: filesManifest
  };

  const manifestPath = path.join(outDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  return {
    sqlPath,
    inventoryPath,
    manifestPath,
    isComplete,
    manifest
  };
}

if (require.main === module) {
  const target = process.argv[2] || 'capture.json';
  try {
    const result = renderExport(target);
    console.log(`Render completed successfully.`);
    console.log(`Status: ${result.manifest.status}`);
    console.log(`Counts: tables=${result.manifest.counts.tables}, columns=${result.manifest.counts.columns}, constraints=${result.manifest.counts.constraints}, indexes=${result.manifest.counts.indexes}, policies=${result.manifest.counts.policies_total} (pub=${result.manifest.counts.policies_public}, stor=${result.manifest.counts.policies_storage}), routines=${result.manifest.counts.routines}`);
    console.log(`Outputs:`);
    console.log(` - SQL Reference: ${result.sqlPath}`);
    console.log(` - Inventory:     ${result.inventoryPath}`);
    console.log(` - Manifest:      ${result.manifestPath}`);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  renderExport,
  validateCapture,
  renderSchemaReferenceSql,
  renderInventoryMarkdown,
  quoteIdentifier,
  normalizeTableName,
  sanitizeMdCell,
  formatMdCode
};
