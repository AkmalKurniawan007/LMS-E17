const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PACKAGE_DIR = __dirname;
const PROVENANCE_FILE = path.join(PACKAGE_DIR, '00_baseline_provenance.json');

const PINNED_VERIFICATION = {
  project_ref: 'qkvjkcakxwiwmevgrgku',
  server_version_num: '170006',
  all_six_sections_matched: true,
  roles_md5: 'e93472d3d6ddde62edcd31f7adbd33e4',
  schemas_md5: '5ab9c86e5049d7ab3ead601957c557c4',
  extensions_md5: '079dd933dfc7d1fd07f4d2c53921f297',
  functions_md5: '34948a806a41e14c174a996474c9cb6c',
  default_acls_md5: '8d3d150ea825e07d63c7630ec4bf8e1b',
  memberships_md5: '52871fcca32856178dccce5a89aa80fd',
};

const PINNED_COLLECTOR_SHA256 = {
  relationsCollector: '4fd0bae7a02321e074de932fb34367a28b0584cc303e2e4a2f663c7a7720e3aa',
  securityCollector: '5d7bb765a2cb377b9bd4da1ae30e0f3ef4966e207f60bcb33eb4d5b5e34c8422',
};

const PINNED_RELATION_MD5S = {
  users: 'e1a4d4412210c6e5136a2bac03598e0c',
  batches: '721a9e9f5365cd098ae25fd6989c886d',
  programs: 'eb8277e9fdedcf143593ca29b4803c07',
  enrollments: 'd38431b10943106b61148ad4d95bb292',
  video_access: '4deb2709d1898c34a869d73f8125adc5',
  checkout_orders: 'a30d2c2d995d5a05c9df44b2b2e620c5',
  payment_accounts: '0b74cb2ec6562107619f04c29bae1eef',
  marketing_programs: '8f276b573b99eedf5910943915231ccb',
  in_app_notifications: 'b8da199ed5970e73fd8497db2d2a36d7',
  marketing_program_tiers: 'd1f1b366dc7712314604b2ff6543a991',
  marketing_program_curriculum: '76c11d72e51a78477ccb1ff46ca52e92',
};

const EXPECTED_ABSENT_RELATIONS = [
  'checkout_bundle_grants',
  'checkout_gateway_accounts',
  'checkout_intents',
  'checkout_order_items',
  'checkout_settlement_events',
  'course_module_lessons',
  'course_modules',
  'module_access_grants',
  'notification_outbox',
  'payment_invoices',
];

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/**
 * PostgreSQL jsonb key comparison:
 * Keys are ordered first by length in UTF-8 bytes, then byte-by-byte lexicographically.
 */
function pgKeyCompare(a, b) {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return bufA.length - bufB.length;
  }
  return bufA.compare(bufB);
}

/**
 * Canonical PostgreSQL jsonb text serialization:
 * - Objects: keys sorted by UTF8 length then bytes; separators ': ' and ', '.
 * - Arrays: original order retained; separator ', '.
 * - Primitives: strings double-quoted, null is 'null', booleans 'true'/'false', numbers String(n).
 */
function toPgJsonbText(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') return JSON.stringify(val);
  if (Array.isArray(val)) {
    return '[' + val.map(toPgJsonbText).join(', ') + ']';
  }
  if (typeof val === 'object') {
    const keys = Object.keys(val).sort(pgKeyCompare);
    return '{' + keys.map(k => JSON.stringify(k) + ': ' + toPgJsonbText(val[k])).join(', ') + '}';
  }
  throw new Error('Unsupported value type in PG JSONB: ' + typeof val);
}

function md5(str) {
  return crypto.createHash('md5').update(str, 'utf8').digest('hex');
}

function sha256(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    if (keysA[i] !== keysB[i]) return false;
    if (!deepEqual(a[keysA[i]], b[keysB[i]])) return false;
  }
  return true;
}

/**
 * Pure validation function taking loaded provenance data and collector file contents.
 * Recomputes PostgreSQL jsonb canonical text MD5s against pinned constants.
 */
function validateProvenance(data, collectors) {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Provenance data must be a non-null object' };
  }

  // 1. Basic environment invariants
  if (data.server_version_num !== PINNED_VERIFICATION.server_version_num) {
    return { ok: false, error: `server_version_num mismatch: expected ${PINNED_VERIFICATION.server_version_num}, got ${data.server_version_num}` };
  }
  if (data.project_ref !== PINNED_VERIFICATION.project_ref) {
    return { ok: false, error: `project_ref mismatch: expected ${PINNED_VERIFICATION.project_ref}, got ${data.project_ref}` };
  }
  if (data.search_path !== '"$user", public') {
    return { ok: false, error: `search_path mismatch: expected '"$user", public', got ${data.search_path}` };
  }
  if (data.transaction_read_only !== 'on') {
    return { ok: false, error: `transaction_read_only mismatch: expected 'on', got ${data.transaction_read_only}` };
  }

  // 2. Absent relations set
  if (!Array.isArray(data.absent_relations)) {
    return { ok: false, error: 'absent_relations must be an array' };
  }
  const actualAbsent = [...data.absent_relations].sort();
  if (!deepEqual(actualAbsent, EXPECTED_ABSENT_RELATIONS)) {
    return { ok: false, error: 'absent_relations set mismatch' };
  }

  // 3. New RPC overloads check (must be null)
  if (data.new_rpc_overloads !== null) {
    return { ok: false, error: 'new_rpc_overloads must be null before package deployment' };
  }

  // 4. Recompute MD5 for all 6 security sections against PINNED constants
  const securitySections = ['roles', 'schemas', 'extensions', 'functions', 'default_acls', 'memberships'];
  for (const secName of securitySections) {
    if (!data[secName] || !Array.isArray(data[secName])) {
      return { ok: false, error: `Missing or malformed security section: ${secName}` };
    }
    const computedSecMd5 = md5(toPgJsonbText(data[secName]));
    const expectedSecMd5 = PINNED_VERIFICATION[secName + '_md5'];
    if (computedSecMd5 !== expectedSecMd5) {
      return { ok: false, error: `Recomputed MD5 drift on security section '${secName}': expected ${expectedSecMd5}, computed ${computedSecMd5}` };
    }
    // Also verify verification metadata declaration matches pinned
    if (data.verification && data.verification[secName + '_md5'] !== expectedSecMd5) {
      return { ok: false, error: `Declared verification.${secName}_md5 mismatch` };
    }
  }

  // 5. Recompute MD5 for all 11 relations.metadata against PINNED constants
  if (!data.relations || typeof data.relations !== 'object') {
    return { ok: false, error: 'Missing relations object in provenance' };
  }
  const actualRelNames = Object.keys(data.relations).sort();
  const expectedRelNames = Object.keys(PINNED_RELATION_MD5S).sort();
  if (!deepEqual(actualRelNames, expectedRelNames)) {
    return { ok: false, error: 'Relations set mismatch: exact 11 relations required' };
  }

  for (const [relName, expectedRelMd5] of Object.entries(PINNED_RELATION_MD5S)) {
    const relObj = data.relations[relName];
    if (!relObj || typeof relObj !== 'object' || !relObj.metadata) {
      return { ok: false, error: `Missing metadata for relation: ${relName}` };
    }
    const computedRelMd5 = md5(toPgJsonbText(relObj.metadata));
    if (computedRelMd5 !== expectedRelMd5) {
      return { ok: false, error: `Recomputed metadata MD5 drift on relation '${relName}': expected ${expectedRelMd5}, computed ${computedRelMd5}` };
    }
    if (relObj.md5 !== expectedRelMd5) {
      return { ok: false, error: `Declared md5 mismatch on relation '${relName}': expected ${expectedRelMd5}, got ${relObj.md5}` };
    }
  }

  // 6. Verify collector file SHA256 bytes
  if (collectors) {
    if (collectors.relationsCollector !== undefined) {
      const relSha = sha256(collectors.relationsCollector);
      if (relSha !== PINNED_COLLECTOR_SHA256.relationsCollector) {
        return { ok: false, error: `Collector 01_relations_collector.sql SHA256 drift: expected ${PINNED_COLLECTOR_SHA256.relationsCollector}, computed ${relSha}` };
      }
    }
    if (collectors.securityCollector !== undefined) {
      const secSha = sha256(collectors.securityCollector);
      if (secSha !== PINNED_COLLECTOR_SHA256.securityCollector) {
        return { ok: false, error: `Collector 02_security_collector.sql SHA256 drift: expected ${PINNED_COLLECTOR_SHA256.securityCollector}, computed ${secSha}` };
      }
    }
  }

  return { ok: true };
}

/**
 * Validates baseline files on disk (defaulting to package directory).
 */
function validateBaseline(targetDir) {
  const dir = targetDir || PACKAGE_DIR;
  const provPath = path.join(dir, '00_baseline_provenance.json');
  if (!fs.existsSync(provPath)) {
    return { ok: false, error: `00_baseline_provenance.json missing at ${provPath}` };
  }
  const relCollPath = path.join(dir, '01_relations_collector.sql');
  const secCollPath = path.join(dir, '02_security_collector.sql');
  if (!fs.existsSync(relCollPath)) {
    return { ok: false, error: `01_relations_collector.sql missing at ${relCollPath}` };
  }
  if (!fs.existsSync(secCollPath)) {
    return { ok: false, error: `02_security_collector.sql missing at ${secCollPath}` };
  }

  const data = loadJson(provPath);
  const collectors = {
    relationsCollector: fs.readFileSync(relCollPath),
    securityCollector: fs.readFileSync(secCollPath),
  };

  return validateProvenance(data, collectors);
}

function getProvenance() {
  if (!fs.existsSync(PROVENANCE_FILE)) {
    throw new Error(`00_baseline_provenance.json missing in package: ${PROVENANCE_FILE}`);
  }
  return loadJson(PROVENANCE_FILE);
}

function getObservedRoles() {
  return getProvenance().roles;
}

function verifyRoles(roles) {
  if (!Array.isArray(roles)) return { ok: false, error: 'Roles must be an array' };
  const computed = md5(toPgJsonbText(roles));
  if (computed !== PINNED_VERIFICATION.roles_md5) {
    return { ok: false, error: `Roles recomputed MD5 drift: expected ${PINNED_VERIFICATION.roles_md5}, computed ${computed}` };
  }
  return { ok: true };
}

function getObservedFunctions() {
  return getProvenance().functions;
}

function verifyFunctions(functions) {
  if (!Array.isArray(functions)) return { ok: false, error: 'Functions must be an array' };
  const computed = md5(toPgJsonbText(functions));
  if (computed !== PINNED_VERIFICATION.functions_md5) {
    return { ok: false, error: `Functions recomputed MD5 drift: expected ${PINNED_VERIFICATION.functions_md5}, computed ${computed}` };
  }
  return { ok: true };
}

function getObservedSchemas() {
  return getProvenance().schemas;
}

function verifySchemas(schemas) {
  if (!Array.isArray(schemas)) return { ok: false, error: 'Schemas must be an array' };
  const computed = md5(toPgJsonbText(schemas));
  if (computed !== PINNED_VERIFICATION.schemas_md5) {
    return { ok: false, error: `Schemas recomputed MD5 drift: expected ${PINNED_VERIFICATION.schemas_md5}, computed ${computed}` };
  }
  return { ok: true };
}

function getObservedExtensions() {
  return getProvenance().extensions;
}

function verifyExtensions(extensions) {
  if (!Array.isArray(extensions)) return { ok: false, error: 'Extensions must be an array' };
  const computed = md5(toPgJsonbText(extensions));
  if (computed !== PINNED_VERIFICATION.extensions_md5) {
    return { ok: false, error: `Extensions recomputed MD5 drift: expected ${PINNED_VERIFICATION.extensions_md5}, computed ${computed}` };
  }
  return { ok: true };
}

function getObservedMemberships() {
  return getProvenance().memberships;
}

function verifyMemberships(memberships) {
  if (!Array.isArray(memberships)) return { ok: false, error: 'Memberships must be an array' };
  const computed = md5(toPgJsonbText(memberships));
  if (computed !== PINNED_VERIFICATION.memberships_md5) {
    return { ok: false, error: `Memberships recomputed MD5 drift: expected ${PINNED_VERIFICATION.memberships_md5}, computed ${computed}` };
  }
  return { ok: true };
}

function getObservedDefaultAcls() {
  return getProvenance().default_acls;
}

function verifyDefaultAcls(defaultAcls) {
  if (!Array.isArray(defaultAcls)) return { ok: false, error: 'Default ACLs must be an array' };
  const computed = md5(toPgJsonbText(defaultAcls));
  if (computed !== PINNED_VERIFICATION.default_acls_md5) {
    return { ok: false, error: `Default ACLs recomputed MD5 drift: expected ${PINNED_VERIFICATION.default_acls_md5}, computed ${computed}` };
  }
  return { ok: true };
}

module.exports = {
  validateBaseline,
  validateProvenance,
  toPgJsonbText,
  getObservedRoles,
  verifyRoles,
  getObservedFunctions,
  verifyFunctions,
  getObservedSchemas,
  verifySchemas,
  getObservedExtensions,
  verifyExtensions,
  getObservedMemberships,
  verifyMemberships,
  getObservedDefaultAcls,
  verifyDefaultAcls,
  PINNED_VERIFICATION,
  PINNED_RELATION_MD5S,
  PINNED_COLLECTOR_SHA256,
};
