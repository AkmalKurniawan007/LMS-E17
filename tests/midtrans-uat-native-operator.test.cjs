'use strict';
// FAKE-ONLY tests for the bounded native UAT operator.
// Every connection, observation, SQL response and identifier below is a locally declared fake:
// no real MCP server, native actor, database, provider, network, profile, credential or
// operations directory is touched. Positive store coverage uses ONLY new 0700 children of the
// pre-allocated fake scratch named by E17_UAT_FAKE_TMP_ROOT (never /tmp, never a real ops dir).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const {pathToFileURL} = require('node:url');
const {spawnSync} = require('node:child_process');

const OPERATOR = path.resolve(__dirname, '../scripts/midtrans-sandbox/uat-native-operator.mjs');
const FAKE_ROOT_LITERAL = '/home/akmal/.local/share/e17course/uat-fake-only/trial-b08a0e2a-8d4f-4d3d-8461-672df54b08ce';
const FAKE_ROOT = process.env.E17_UAT_FAKE_TMP_ROOT || FAKE_ROOT_LITERAL;
if (FAKE_ROOT !== FAKE_ROOT_LITERAL) {
  throw new Error('E17_UAT_FAKE_TMP_ROOT must be exactly the pre-allocated fake scratch');
}
const TARGET = 'e17_production_qkvjkcakxwiwmevgrgku_migrations';
const ROLE_SQL_MARKER = 'execution_context';
const ROLE_OK = {currentUser:'postgres', readOnly:'on', superuser:false, bypassrls:true};
const SOURCE_SHA = 'f'.repeat(64), OPERATOR_SHA = 'd'.repeat(64), TOOL_SHA = 'e'.repeat(64);
const MIN = 60000;

const FS_NAMES = ['openSync','open','readFileSync','readFile','writeFileSync','writeFile','appendFileSync',
  'mkdirSync','mkdir','mkdtempSync','mkdtemp','readdirSync','readdir','opendirSync','statSync','lstatSync',
  'fstatSync','fstat','accessSync','realpathSync','realpath','createReadStream','createWriteStream','unlinkSync',
  'renameSync','copyFileSync','fsyncSync','writeSync','readSync','closeSync','chmodSync','rmSync','rmdirSync',
  'existsSync','truncateSync','linkSync','symlinkSync','readlinkSync','utimesSync','statfsSync'];
const FORBIDDEN = ['child_process','net','tls','http','https','http2','dgram','dns','cluster','worker_threads',
  'midtrans-client','pg','node-fetch','axios','undici','playwright','puppeteer','@supabase','@modelcontextprotocol'];
const forbidden = request => FORBIDDEN.some(prefix =>
  request === prefix || request === `node:${prefix}` || request.startsWith(`${prefix}/`));

const sha = value => crypto.createHash('sha256').update(value).digest('hex');
// Mirrors the operator's documented canonical state form: every object's keys bytewise sorted,
// recursively; arrays keep their order. This is the form `originalStateSha256` is computed over.
function sortedDeep(value) {
  if (Array.isArray(value)) return value.map(sortedDeep);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortedDeep(value[key])]));
  }
  return value;
}
const stateSha = value => sha(JSON.stringify(sortedDeep(value)));
const fakeId = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function countFs() {
  const originals = new Map(), hits = [];
  for (const name of FS_NAMES) {
    const original = fs[name];
    if (typeof original !== 'function') continue;
    originals.set(name, original);
    fs[name] = function counted(...args) {
      hits.push({name, target:typeof args[0] === 'string' ? args[0] : null});
      return original.apply(this, args);
    };
  }
  return {hits, restore() { for (const [name, original] of originals) fs[name] = original; }};
}
function trapLoads() {
  const original = Module._load, loaded = [];
  Module._load = function trapped(request, parent, isMain) {
    loaded.push(String(request));
    if (forbidden(String(request))) throw Error('FAKE_MODULE_TRAP');
    return original.call(this, request, parent, isMain);
  };
  return {loaded, restore() { Module._load = original; }};
}
function trapNetwork() {
  const attempts = [], originals = new Map();
  for (const name of ['fetch', 'WebSocket', 'EventSource']) {
    const original = globalThis[name];
    if (typeof original !== 'function') continue;
    originals.set(name, original);
    globalThis[name] = new Proxy(original, {
      apply() { attempts.push(name); throw Error('FAKE_NETWORK_TRAP'); },
      construct() { attempts.push(name); throw Error('FAKE_NETWORK_TRAP'); }
    });
  }
  return {attempts, restore() { for (const [name, original] of originals) globalThis[name] = original; }};
}
function capture() {
  const out = [], err = [];
  return {out, err, options: extra => ({out:s => out.push(s), err:s => err.push(s), ...extra})};
}
function listing() { return fs.readdirSync(FAKE_ROOT).map(String).sort(); }
function scratch(label) {
  const dir = path.join(FAKE_ROOT, `native-op-${label}-${crypto.randomUUID()}`);
  fs.mkdirSync(dir, {mode:0o700});
  fs.chmodSync(dir, 0o700);
  return dir;
}
function layout() {
  const opsRoot = scratch('opsroot');
  const ops = path.join(opsRoot, `ops-${crypto.randomUUID()}`);
  fs.mkdirSync(ops, {mode:0o700});
  fs.chmodSync(ops, 0o700);
  const store = path.join(ops, 'uat-trial-store');
  fs.mkdirSync(store, {mode:0o700});
  fs.chmodSync(store, 0o700);
  return {opsRoot, ops, store};
}
function writePrivate(target, value) {
  fs.writeFileSync(target, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.chmodSync(target, 0o600);
}
function readJson(target) { return JSON.parse(fs.readFileSync(target, 'utf8')); }
// PostgreSQL jsonb does NOT preserve key order: it sorts object keys by length then bytes, so a
// real observation arrives as {heads,accounts} with nested objects in jsonb key order. Fakes
// must reproduce that so an order-sensitive check cannot pass only against hand-ordered literals.
function jsonbOrder(value) {
  if (Array.isArray(value)) return value.map(jsonbOrder);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort((a, b) =>
      a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))) out[key] = jsonbOrder(value[key]);
    return out;
  }
  return value;
}
// Reverse only the TOP-LEVEL key order: Main-written private files may use any key order.
function shuffled(value) {
  if (Array.isArray(value) || !value || typeof value !== 'object') return value;
  const out = {};
  for (const key of Object.keys(value).reverse()) out[key] = value[key];
  return out;
}

const FACTS = {
  operator:['DESIGN_APPROVED','EXACT_SCOPE_CONSENT','ONE_ATTEMPT_CAP','RETAINED_REPORT_EFFECTS',
    'CONTAINMENT_ACCEPTED','RECOVERY_OWNER','SHUTDOWN_OBLIGATION'],
  engine:['SOURCE_REVIEWED','NATIVE_STATE_ACL_CHECKED','FAKE_OPERATOR_REVIEWED','NATIVE_EXECUTOR_PROVEN',
    'NO_PRIOR_OWNERSHIP','NO_PRIOR_ATTEMPT','DOWNSTREAM_REVIEWED','NO_PUBLIC_BROKER',
    'NO_IDENTIFIER_EXPOSURE','NO_PARALLEL_ACTOR'],
  browser:['BUYER_LOGIN_OBSERVED','PRIVATE_IDENTITY_CHECKED','CANONICAL_QUOTE_CONSENT'],
  provider:['SANDBOX_PROVENANCE','PRIVATE_BINDING_CHECKED','FIXED_SANDBOX_FLAGS','BASIC_AUTH_SENT_404',
    'CALLBACK_TRANSPORT','FRESH_TLS12','DASHBOARD_SAVED']
};
const LIMITS = {
  operator:['NOT_RELEASE_APPROVAL'], engine:['NOT_WHOLE_APP_GREEN'],
  browser:['NOT_PURCHASE_OR_CLIENT_PROOF','MANUAL_OBSERVATION_ONLY'],
  provider:['API_AUTHORIZATION_UNPROVEN','OWNERSHIP_PERMISSIONS_UNPROVEN','LIFECYCLE_UNPROVEN',
    'CLIENT_UNPROVEN','SIGNATURE_UNPROVEN','SNAP_PAYMENT_DURABLE200_UNPROVEN']
};
function fakeEvidence(tag = 'NATIVE') {
  return Object.fromEntries(Object.keys(FACTS).map(key => [key, {
    classification:'PRE_ACCEPTANCE', receiptId:`${tag}_${key}_ref`,
    facts:[...FACTS[key]], limitations:[...LIMITS[key]]
  }]));
}
function fakePreAcceptance({accountId = fakeId(3), merchantId = 'NATIVE_MERCHANT', nowMs = Date.now(),
  tag = 'NATIVE', actor = 'NATIVE_actor_ref', configIdentity = `midtrans-sandbox-v2:${'a'.repeat(64)}`} = {}) {
  const scope = {project:'qkvjkcakxwiwmevgrgku', buyerId:fakeId(1), programId:fakeId(2), accountId,
    merchantId, configIdentity, orderKind:'bundle', tier:'expert', amount:899000, credit:0};
  const observation = {accounts:[{id:scope.accountId, provider:'midtrans', environment:'sandbox',
    channels:['SNAP'], merchantId:scope.merchantId, isActive:false}], heads:[]};
  const approvalDraft = {status:'DRAFT_NOT_AUTHORIZED', approvalId:`${tag}_approval_ref`,
    operationId:fakeId(5), receiptId:fakeId(6), scope, sourceSha256:SOURCE_SHA, operatorSha256:OPERATOR_SHA,
    toolSha256:TOOL_SHA, nativeActor:actor, target:TARGET, tool:'execute_sql',
    designReceiptId:`${tag}_design_ref`, admissionReceiptId:`${tag}_admission_ref`,
    containmentReceiptId:`${tag}_containment_ref`, effectsReceiptId:`${tag}_effects_ref`,
    recoveryReceiptId:`${tag}_recovery_ref`,
    originalStateSha256:stateSha(observation),
    enableDeadlineMs:nowMs + 15 * MIN,
    callbackCutoffMs:nowMs + 120 * MIN, enabledReceiptId:null};
  return {kind:'midtrans-sandbox-uat-pre-acceptance-v1', phase:'enable', scope, approvalDraft,
    evidence:fakeEvidence(tag), nowMs};
}
function fakeAccount(pre, isActive) {
  return {id:pre.scope.accountId, provider:'midtrans', environment:'sandbox', channels:['SNAP'],
    merchantId:pre.scope.merchantId, isActive};
}
function originalObservation(pre) { return {accounts:[fakeAccount(pre, false)], heads:[]}; }
function committedObservation(record) {
  const draft = record.approvalDraft, createdAtMs = record.nowMs + 1;
  const head = {id:draft.receiptId, accountId:record.scope.accountId, merchantId:record.scope.merchantId,
    configIdentity:record.scope.configIdentity, enabled:true, nativeActor:draft.nativeActor,
    operatorEvidenceSha256:sha(JSON.stringify({...record.evidence.operator, receiptId:draft.receiptId,
      nativeActor:draft.nativeActor})),
    admissionEvidenceSha256:Object.fromEntries(['engine', 'browser', 'provider']
      .map(key => [key, sha(JSON.stringify(record.evidence[key]))])),
    createdAtMs, expiresAtMs:draft.enableDeadlineMs, operatorReceiptId:draft.receiptId};
  return {accounts:[{...record.observation.accounts[0], isActive:true}], heads:[head],
    receipts:[JSON.parse(JSON.stringify(head))]};
}
function fakeConnection({target = {name:TARGET, mode:'migrations'}, role = ROLE_OK, observations = [],
  throwOnMutation} = {}) {
  const calls = [];
  let observed = 0;
  return {
    target,
    calls,
    mutationCalls: () => calls.filter(call => typeof call.query === 'string' && !/^BEGIN READ ONLY/.test(call.query)),
    async callTool(name, args) {
      calls.push({name, query:args && args.query});
      if (name !== 'execute_sql') throw Error('FAKE_NATIVE_SENTINEL_UNEXPECTED_TOOL');
      const query = String(args && args.query);
      if (query.includes(ROLE_SQL_MARKER)) return {structuredContent:[{execution_context:{...role}}]};
      if (/^BEGIN READ ONLY/.test(query)) {
        const pick = observations[Math.min(observed, observations.length - 1)];
        observed += 1;
        if (typeof pick !== 'function') throw Error('FAKE_NATIVE_SENTINEL_NO_OBSERVATION');
        return {structuredContent:[{observation:pick()}]};
      }
      if (typeof throwOnMutation === 'function') {
        const thrown = throwOnMutation();
        if (thrown) throw thrown;
      }
      return {structuredContent:[{ok:true}]};
    },
    async close() {}
  };
}
function depsFor({opsRoot, connect, clock = () => Date.now(), allowFakeScratch = true}) {
  return {
    opsRoot, connect, clock, fakeScratchAllowed:allowFakeScratch,
    recomputeSourceSha256:async () => SOURCE_SHA,
    recomputeOperatorSha256:async () => OPERATOR_SHA,
    recomputeToolSha256:async () => TOOL_SHA
  };
}
async function runOperator(args, {deps, out, err} = {}) {
  const {runNativeOperator} = await import(pathToFileURL(OPERATOR).href);
  const sinkOut = [], sinkErr = [];
  const code = await runNativeOperator(args, {
    out:out || (s => sinkOut.push(s)), err:err || (s => sinkErr.push(s)), deps
  });
  return {code, out:sinkOut, err:sinkErr, text:sinkOut.join('\n'), all:`${sinkOut.join('\n')}\n${sinkErr.join('\n')}`};
}
async function draftOnce(what = {}) {
  const {opsRoot, ops, store} = layout();
  const pre = fakePreAcceptance(what);
  writePrivate(path.join(ops, 'uat-pre-acceptance.json'), pre);
  const connection = fakeConnection({observations:[() => originalObservation(pre)]});
  const run = await runOperator(['draft', '--ops', ops], {deps:depsFor({opsRoot, connect:async () => connection})});
  return {opsRoot, ops, store, pre, connection, run, record:readJson(path.join(ops, 'uat-draft-enable.json'))};
}

test('import_is_inert', async () => {
  assert.ok(fs.statSync(FAKE_ROOT).isDirectory());
  const before = listing();
  const source = fs.readFileSync(OPERATOR, 'utf8');
  const nativeFetch = globalThis.fetch;
  const loads = trapLoads(), io = countFs(), network = trapNetwork();
  let mod;
  try {
    assert.notStrictEqual(globalThis.fetch, nativeFetch, 'global fetch is not trapped');
    assert.throws(() => globalThis.fetch('https://example.invalid/fake'), /FAKE_NETWORK_TRAP/);
    assert.equal(network.attempts.length, 1, 'network trap did not record the probe');
    network.attempts.length = 0;
    mod = await import(`${pathToFileURL(OPERATOR).href}?inert=${crypto.randomUUID()}`);
    assert.equal(typeof mod.runNativeOperator, 'function');
    assert.equal(typeof mod.parseArgs, 'function');
    // The ESM loader itself reads/reals this one module file through fds (hence null targets).
    // Anything else at import time — another path, another operation — is real attempted IO.
    assert.ok(io.hits.length > 0, 'fs wrappers recorded nothing; the import trap has no teeth');
    const LOADER = new Set(['readFileSync','openSync','readSync','closeSync','realpathSync','fstatSync']);
    const moduleIO = io.hits.filter(hit => !(LOADER.has(hit.name) &&
      (hit.target === null || hit.target === OPERATOR)));
    assert.deepEqual(moduleIO, [], `import performed filesystem IO: ${JSON.stringify(moduleIO)}`);
    io.hits.length = 0;
    assert.deepEqual(network.attempts, [], 'import attempted network IO');
    assert.deepEqual(loads.loaded.filter(forbidden), [], 'import loaded a forbidden module');
    // The accepted CJS modules (which do their own fs reads when loaded) must stay unloaded.
    const leaked = Object.keys(require.cache)
      .filter(p => /midtrans-sandbox\/(uat-plan|uat-runner|setup-io|operator-core)\.cjs$/.test(p));
    assert.deepEqual(leaked, [], 'import eagerly loaded an accepted module');

    const help = capture();
    assert.equal(await mod.runNativeOperator(['help'], help.options({deps:{}})), 0);
    assert.match(help.out.join('\n'), /draft/);
    assert.match(help.out.join('\n'), /observe/);
    assert.match(help.out.join('\n'), /NOT EXECUTION APPROVAL/);
    assert.deepEqual(help.err, []);
    assert.deepEqual(io.hits, [], 'help performed filesystem IO');
    assert.deepEqual(network.attempts, [], 'help attempted network IO');

    for (const args of [['draft'], ['draft', '--ops'], ['draft', '--ops', 'rel'], ['enable', '--ops'],
      ['observe', '--ops', '/x', '--phase', 'submit'], ['live'], ['draft', '--ops', '/x', '--ops', '/y'],
      ['draft', '--ops', '/x', '--root', '/y'], ['demo'], ['DRAFT'], [null], [1], [{draft:true}], [[]]]) {
      const run = capture();
      const code = await mod.runNativeOperator(args, run.options({deps:{}}));
      assert.equal(code, 1, `arguments ${JSON.stringify(args)} were accepted`);
      assert.deepEqual(run.out, []);
      assert.match(run.err.join('\n'), /BLOCKED/);
      assert.doesNotMatch(run.err.join('\n'), /FAKE_ROOT|E17_UAT|\/home\/|NATIVE_MERCHANT/);
    }
    assert.deepEqual(io.hits, [], 'rejected arguments performed filesystem IO');
    assert.deepEqual(network.attempts, [], 'rejected arguments attempted network IO');
  } finally {
    io.restore();
    loads.restore();
    network.restore();
  }
  assert.strictEqual(globalThis.fetch, nativeFetch, 'fetch trap leaked past teardown');
  assert.deepEqual(listing(), before, 'inert paths created or removed entries');
  // No environment access site at all, and no shelling out anywhere.
  assert.doesNotMatch(source, /process\.env/);
  assert.doesNotMatch(source, /E17_UAT/);
  assert.doesNotMatch(source, /child_process|node:http|node:https|node:net/);
});

test('draft_is_read_only', async () => {
  const {ops, connection, run, record} = await draftOnce();
  assert.equal(run.code, 0, run.all);
  const report = JSON.parse(run.text);
  assert.equal(report.status, 'DRAFT_READY');
  assert.equal(report.phase, 'enable');
  assert.match(report.payloadSha256, /^[a-f0-9]{12}$/);
  assert.match(report.sourceSha256, /^[a-f0-9]{12}$/);
  assert.ok(connection.calls.length >= 2, 'draft did not probe role and read the observation');
  for (const call of connection.calls) {
    assert.equal(call.name, 'execute_sql');
    assert.match(String(call.query), /^BEGIN READ ONLY;/, 'draft dispatched a non-read-only query');
    assert.doesNotMatch(String(call.query), /\b(?:UPDATE|INSERT|DELETE|ALTER|DROP|CREATE|TRUNCATE|GRANT|REVOKE|apply_migration)\b/i);
  }
  assert.deepEqual(connection.mutationCalls(), [], 'draft dispatched a mutation');
  const stat = fs.statSync(path.join(ops, 'uat-draft-enable.json'));
  assert.equal(stat.mode & 0o777, 0o600, 'draft file is not 0600');
  assert.equal(record.kind, 'midtrans-sandbox-uat-draft-v1');
  assert.match(record.payloadSha256, /^[a-f0-9]{64}$/);
  assert.match(record.sourceSha256, /^[a-f0-9]{64}$/);
  assert.equal(sha(record.mutationQuery), record.payloadSha256);
  assert.match(record.observationQuery, /^BEGIN READ ONLY;/);
  assert.match(record.mutationQuery, /^BEGIN;/);
  assert.equal(record.approvalTemplate.executeApproved, false);
  assert.equal(record.approvalTemplate.payloadSha256, record.payloadSha256);
  assert.equal(record.input.phase, 'enable');
  assert.deepEqual(record.input.observation, originalObservation(record.input));
  assert.equal(record.input.approvalDraft.originalStateSha256,
    stateSha(record.input.observation));
  // A second draft must not silently overwrite the retained first draft.
  const again = await runOperator(['draft', '--ops', ops], {deps:depsFor({opsRoot:path.dirname(ops),
    connect:async () => fakeConnection({observations:[() => originalObservation(record.input)]})})});
  assert.equal(again.code, 1);
});

test('enable_dispatches_exact_authorized_sql_once', async () => {
  const {opsRoot, ops, record} = await draftOnce();
  writePrivate(path.join(ops, 'uat-approval-enable.json'), {...record.approvalTemplate, executeApproved:true});
  const connection = fakeConnection({observations:[
    () => ({...record.input.observation, receipts:[]}),
    () => committedObservation(record.input)
  ]});
  const run = await runOperator(['enable', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => connection})});
  assert.equal(run.code, 0, run.all);
  assert.equal(JSON.parse(run.text).status, 'COMMITTED');
  assert.ok(connection.calls.every(call => call.name === 'execute_sql'), 'called a tool other than execute_sql');
  const mutations = connection.mutationCalls();
  assert.equal(mutations.length, 1, 'enable must dispatch exactly one mutation');
  assert.equal(mutations[0].query, record.mutationQuery, 'dispatched SQL is not the authorized plan SQL');
  assert.doesNotMatch(run.all, /apply_migration/);

  // One-shot: a second invocation reconciles read-only and never replays the mutation.
  const replayConnection = fakeConnection({observations:[() => committedObservation(record.input)]});
  const replay = await runOperator(['enable', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => replayConnection})});
  assert.equal(JSON.parse(replay.text).status, 'COMMITTED');
  assert.deepEqual(replayConnection.mutationCalls(), [], 'a second enable replayed the mutation');
  const journals = fs.readdirSync(path.join(ops, 'uat-trial-store')).sort();
  for (const name of ['binding.json', 'enable.intent.json', 'enable.result.json']) {
    assert.ok(journals.includes(name), `trial store lacks ${name}`);
    assert.equal(fs.statSync(path.join(ops, 'uat-trial-store', name)).mode & 0o777, 0o600);
  }
});

test('approval_mismatch_blocks_before_dispatch', async () => {
  const cases = {
    changed_field: template => ({...template, executeApproved:true, nativeActor:'NATIVE_other_actor'}),
    not_execute_approved: template => ({...template, executeApproved:false}),
    extra_key: template => ({...template, executeApproved:true, extraApproval:true}),
    missing_key: template => {
      const {operatorSha256, ...rest} = template;
      return {...rest, executeApproved:true};
    }
  };
  for (const [name, mutate] of Object.entries(cases)) {
    const {opsRoot, ops, record} = await draftOnce();
    writePrivate(path.join(ops, 'uat-approval-enable.json'), mutate(record.approvalTemplate));
    let connected = false;
    const run = await runOperator(['enable', '--ops', ops], {deps:depsFor({opsRoot,
      connect:async () => { connected = true; return fakeConnection({}); }})});
    assert.equal(run.code, 1, `${name} was accepted`);
    assert.equal(JSON.parse(run.err.join('\n') || '{}').status, 'BLOCKED', `${name} was not BLOCKED`);
    assert.equal(connected, false, `${name} opened a connection`);
    assert.deepEqual(run.out, [], `${name} produced public stdout`);
  }
  // A symlinked approval file is refused, and a group/world-readable one too.
  const {opsRoot, ops, record} = await draftOnce();
  const elsewhere = path.join(opsRoot, 'uat-approval-elsewhere.json');
  writePrivate(elsewhere, {...record.approvalTemplate, executeApproved:true});
  fs.symlinkSync(elsewhere, path.join(ops, 'uat-approval-enable.json'));
  let connected = false;
  const symlinked = await runOperator(['enable', '--ops', ops], {deps:depsFor({opsRoot,
    connect:async () => { connected = true; return fakeConnection({}); }})});
  assert.equal(symlinked.code, 1);
  assert.equal(JSON.parse(symlinked.err.join('\n') || '{}').status, 'BLOCKED');
  assert.equal(connected, false, 'a symlinked approval file opened a connection');

  const {opsRoot:root2, ops:ops2, record:record2} = await draftOnce();
  const loose = path.join(ops2, 'uat-approval-enable.json');
  fs.writeFileSync(loose, JSON.stringify({...record2.approvalTemplate, executeApproved:true}), 'utf8');
  fs.chmodSync(loose, 0o644);
  const looseRun = await runOperator(['enable', '--ops', ops2],
    {deps:depsFor({opsRoot:root2, connect:async () => fakeConnection({})})});
  assert.equal(looseRun.code, 1);
  assert.equal(JSON.parse(looseRun.err.join('\n') || '{}').status, 'BLOCKED');
});

test('role_or_target_mismatch_blocks', async () => {
  // Wrong native target: no call is made at all.
  const {opsRoot, ops} = layout();
  const pre = fakePreAcceptance();
  writePrivate(path.join(ops, 'uat-pre-acceptance.json'), pre);
  const wrongTarget = fakeConnection({target:{name:'e17_production_qkvjkcakxwiwmevgrgku_metadata', mode:'migrations'},
    observations:[() => originalObservation(pre)]});
  const targetRun = await runOperator(['draft', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => wrongTarget})});
  assert.equal(targetRun.code, 1);
  assert.equal(JSON.parse(targetRun.err.join('\n') || '{}').status, 'BLOCKED');
  assert.deepEqual(wrongTarget.calls, [], 'a wrong target still dispatched SQL');

  // Wrong role: blocked after the read-only probe, before the observation.
  const {opsRoot:root2, ops:ops2} = layout();
  writePrivate(path.join(ops2, 'uat-pre-acceptance.json'), pre);
  for (const role of [{...ROLE_OK, currentUser:'anon'}, {...ROLE_OK, readOnly:'off'},
    {...ROLE_OK, superuser:true}, {...ROLE_OK, bypassrls:false}]) {
    const badRole = fakeConnection({role, observations:[() => originalObservation(pre)]});
    const run = await runOperator(['draft', '--ops', ops2],
      {deps:depsFor({opsRoot:root2, connect:async () => badRole})});
    assert.equal(run.code, 1, `role ${JSON.stringify(role)} was accepted`);
    assert.equal(JSON.parse(run.err.join('\n') || '{}').status, 'BLOCKED');
    assert.equal(badRole.calls.length, 1, 'a bad role reached the observation');
    assert.match(String(badRole.calls[0].query), /^BEGIN READ ONLY;/);
  }

  // Role drift between the draft and the dispatch: zero mutations.
  const {ops:ops3, record, opsRoot:root3} = await draftOnce();
  writePrivate(path.join(ops3, 'uat-approval-enable.json'), {...record.approvalTemplate, executeApproved:true});
  const drifted = fakeConnection({role:{...ROLE_OK, bypassrls:false},
    observations:[() => originalObservation(record.input)]});
  const driftRun = await runOperator(['enable', '--ops', ops3],
    {deps:depsFor({opsRoot:root3, connect:async () => drifted})});
  assert.equal(driftRun.code, 1);
  assert.equal(JSON.parse(driftRun.err.join('\n') || '{}').status, 'BLOCKED');
  assert.deepEqual(drifted.mutationCalls(), [], 'role drift still dispatched a mutation');
});

test('lost_response_is_indeterminate_and_not_replayed', async () => {
  const {opsRoot, ops, record} = await draftOnce();
  writePrivate(path.join(ops, 'uat-approval-enable.json'), {...record.approvalTemplate, executeApproved:true});
  const first = fakeConnection({
    observations:[() => ({...record.input.observation, receipts:[]}),
      () => ({...record.input.observation, receipts:[]})],
    throwOnMutation:() => new Error('FAKE_NATIVE_SENTINEL_LOST_RESPONSE')
  });
  const run = await runOperator(['enable', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => first})});
  assert.equal(run.code, 1);
  assert.equal(JSON.parse(run.text).status, 'INDETERMINATE');
  assert.equal(first.mutationCalls().length, 1);
  assert.doesNotMatch(run.all, /SENTINEL|LOST_RESPONSE/);

  const second = fakeConnection({observations:[() => ({...record.input.observation, receipts:[]})]});
  const replay = await runOperator(['enable', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => second})});
  assert.equal(JSON.parse(replay.text).status, 'INDETERMINATE');
  assert.deepEqual(second.mutationCalls(), [], 'a lost response was replayed');
  assert.equal(fs.statSync(path.join(ops, 'uat-trial-store', 'enable.reconciliation.json')).mode & 0o777, 0o600);
});

test('observe_never_dispatches', async () => {
  const {opsRoot, ops, record} = await draftOnce();
  const connection = fakeConnection({observations:[() => committedObservation(record.input)]});
  const run = await runOperator(['observe', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => connection})});
  assert.equal(run.code, 0, run.all);
  assert.equal(JSON.parse(run.text).status, 'OBSERVE_COMMITTED');
  assert.ok(connection.calls.length >= 2);
  for (const call of connection.calls) {
    assert.equal(call.name, 'execute_sql');
    assert.match(String(call.query), /^BEGIN READ ONLY;/, 'observe dispatched a non-read-only query');
  }
  assert.deepEqual(connection.mutationCalls(), [], 'observe dispatched a mutation');
  assert.doesNotMatch(run.all, /apply_migration|BEGIN;/);
});

test('outputs_leak_nothing', async () => {
  const {opsRoot, ops, record} = await draftOnce({merchantId:'LEAKMERCHANT', tag:'LEAK',
    actor:'LEAKACTORREF01', nowMs:Date.now()});
  const draftRun = readJson(path.join(ops, 'uat-draft-enable.json'));
  assert.equal(draftRun.payloadSha256, record.payloadSha256);
  const draftText = await runOperator(['observe', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => fakeConnection({
      observations:[() => ({...record.input.observation, receipts:[]})]})})});
  writePrivate(path.join(ops, 'uat-approval-enable.json'), {...record.approvalTemplate, executeApproved:true});
  const enableRun = await runOperator(['enable', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => fakeConnection({
      observations:[() => ({...record.input.observation, receipts:[]}),
        () => ({...record.input.observation, receipts:[]})],
      throwOnMutation:() => new Error('LEAK_SENTINEL_NATIVE_FAILURE')
    })})});
  const all = `${draftText.all}\n${enableRun.all}`;
  for (const leak of [/LEAKMERCHANT/, /LEAKACTOR/, /LEAK_SENTINEL/, /SENTINEL/, /[a-f0-9]{64}/,
    /\/home\//, /qkvjkcakxwiwmevgrgku/, /midtrans-sandbox-v2:/, /execute_sql/, /BEGIN/, /UPDATE/,
    /checkout_gateway_accounts/, /\.mjs/, /\bat \S+:/, /Error:/]) {
    assert.doesNotMatch(all, leak, `public output leaked ${leak}`);
  }
  assert.match(all, /BLOCKED|INDETERMINATE|OBSERVE_/);
});

test('jsonb_key_order_and_shuffled_private_files_still_run', async () => {
  const {opsRoot, ops} = layout();
  const pre = fakePreAcceptance({nowMs:Date.now()});
  // Main-written PRE_ACCEPTANCE with a shuffled top-level key order must still be accepted.
  writePrivate(path.join(ops, 'uat-pre-acceptance.json'), shuffled(pre));
  // The live observation arrives in jsonb order, nested objects included.
  const observation = jsonbOrder(originalObservation(pre));
  assert.deepEqual(Object.keys(observation), ['heads', 'accounts']);
  const draftRun = await runOperator(['draft', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => fakeConnection({observations:[() => observation]})})});
  assert.equal(draftRun.code, 0, draftRun.all);
  assert.equal(JSON.parse(draftRun.text).status, 'DRAFT_READY');
  const record = readJson(path.join(ops, 'uat-draft-enable.json'));
  // Key order must not matter: the retained state is the same object as the jsonb-ordered input.
  assert.deepEqual(record.input.observation, observation);
  // Approval with shuffled order and jsonb-ordered observations must still dispatch and commit.
  writePrivate(path.join(ops, 'uat-approval-enable.json'), shuffled({...record.approvalTemplate,
    executeApproved:true}));
  const connection = fakeConnection({observations:[
    () => ({...jsonbOrder(record.input.observation), receipts:[]}),
    // Only DB-returned rows are jsonb-ordered; the evidence objects are private file content.
    () => jsonbOrder(committedObservation(record.input))
  ]});
  const enable = await runOperator(['enable', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => connection})});
  assert.equal(enable.code, 0, enable.all);
  assert.equal(JSON.parse(enable.text).status, 'COMMITTED');
  assert.equal(connection.mutationCalls().length, 1);
});

test('pins_writes_private_hash_reference_without_connecting', async () => {
  const {opsRoot, ops} = layout();
  let connected = false;
  const deps = depsFor({opsRoot, connect:async () => {
    connected = true;
    return fakeConnection({});
  }});
  const run = await runOperator(['pins', '--ops', ops], {deps});
  assert.equal(run.code, 0, run.all);
  const report = JSON.parse(run.text);
  assert.equal(report.status, 'PINS_READY');
  assert.equal(report.sourceSha256, SOURCE_SHA.slice(0, 12));
  assert.equal(report.operatorSha256, OPERATOR_SHA.slice(0, 12));
  assert.equal(report.toolSha256, TOOL_SHA.slice(0, 12));
  assert.equal(connected, false, 'pins opened a connection');
  assert.doesNotMatch(run.all, /[a-f0-9]{64}/);
  const pins = readJson(path.join(ops, 'uat-pins.json'));
  assert.equal(pins.kind, 'midtrans-sandbox-uat-pins-v1');
  assert.equal(pins.sourceSha256, SOURCE_SHA);
  assert.equal(pins.operatorSha256, OPERATOR_SHA);
  assert.equal(pins.toolSha256, TOOL_SHA);
  assert.equal(pins.target, TARGET);
  assert.equal(pins.tool, 'execute_sql');
  assert.equal(fs.statSync(path.join(ops, 'uat-pins.json')).mode & 0o777, 0o600);
  // Exclusive: a retained pin file is never silently rebaselined.
  const again = await runOperator(['pins', '--ops', ops], {deps});
  assert.equal(again.code, 1);
  assert.equal(JSON.parse(again.err.join('\n') || '{}').status, 'BLOCKED');
});

test('draft_blocks_on_state_mismatch_and_writes_observed_state', async () => {
  const {opsRoot, ops} = layout();
  const pre = fakePreAcceptance({nowMs:Date.now()});
  pre.approvalDraft.originalStateSha256 = '0'.repeat(64); // deliberately wrong pin
  writePrivate(path.join(ops, 'uat-pre-acceptance.json'), pre);
  const observation = originalObservation(pre);
  const run = await runOperator(['draft', '--ops', ops],
    {deps:depsFor({opsRoot, connect:async () => fakeConnection({observations:[() => observation]})})});
  assert.equal(run.code, 1);
  assert.equal(JSON.parse(run.err.join('\n') || '{}').status, 'BLOCKED');
  assert.equal(fs.existsSync(path.join(ops, 'uat-draft-enable.json')), false,
    'a draft was written despite the state mismatch');
  const observedPath = path.join(ops, 'uat-observed-state-enable.json');
  const observed = readJson(observedPath);
  assert.equal(observed.kind, 'midtrans-sandbox-uat-observed-state-v1');
  assert.equal(observed.phase, 'enable');
  assert.deepEqual(observed.observation, observation);
  assert.equal(observed.originalStateSha256, stateSha(observation));
  assert.equal(fs.statSync(observedPath).mode & 0o777, 0o600);
  // The observed state must itself be read-only and must not dispatch.
  assert.equal(run.all.includes('UPDATE'), false);
});

test('default_deps_recompute_real_hashes_from_repo_sources', async () => {
  // Exercises the REAL default resolvers (not injected fakes) against actual tracked repo
  // sources and accepted manifests. No connection, no secret, no profile, no ops directory:
  // these readers only touch reviewed migration sources and accepted hash manifests.
  const mod = await import(`${pathToFileURL(OPERATOR).href}?real=${crypto.randomUUID()}`);
  const deps = mod.defaultDeps();
  let connected = false;
  deps.connect = async () => { connected = true; throw new Error('FAKE_NO_CONNECT'); };
  const sourceSha256 = await deps.recomputeSourceSha256();
  const operatorSha256 = await deps.recomputeOperatorSha256();
  const toolSha256 = await deps.recomputeToolSha256();
  for (const [name, value] of Object.entries({sourceSha256, operatorSha256, toolSha256})) {
    assert.match(value, /^[a-f0-9]{64}$/, `${name} is not a lowercase sha256`);
  }
  // The source hash must equal the accepted operator bundle hash for the current sources.
  const operatorCore = require(path.resolve(__dirname, '../scripts/midtrans-sandbox/operator-core.cjs'));
  const expected = operatorCore.buildBundle(p => fs.readFileSync(p, 'utf8')).sourceSha256;
  assert.equal(sourceSha256, expected);
  // Deterministic: a second call must return identical values.
  assert.equal(await deps.recomputeSourceSha256(), sourceSha256);
  assert.equal(await deps.recomputeOperatorSha256(), operatorSha256);
  assert.equal(await deps.recomputeToolSha256(), toolSha256);
  assert.equal(connected, false, 'recompute opened a connection');
  // The operator recipe must cover this module itself, so an edit changes the pin.
  assert.notEqual(operatorSha256, sourceSha256);
  // The default ops root is the Main-only private directory, never the fake scratch.
  assert.equal(deps.opsRoot, '/home/akmal/.local/share/e17course/sandbox-main-operations');
});

test('pins_and_draft_work_through_real_setup_io_on_fake_scratch', async () => {
  // End-to-end through the REAL setup-io.cjs (real fd reads/writes, real 0600/0700 checks) and
  // the REAL default hash resolvers, with only the connection and observation faked.
  const {opsRoot, ops} = layout();
  const mod = await import(`${pathToFileURL(OPERATOR).href}?real=${crypto.randomUUID()}`);
  const real = mod.defaultDeps();
  const pinsRun = await runOperator(['pins', '--ops', ops], {deps:{...real,
    opsRoot, connect:async () => { throw new Error('FAKE_NO_CONNECT'); }}});
  assert.equal(pinsRun.code, 0, pinsRun.all);
  const pins = readJson(path.join(ops, 'uat-pins.json'));
  assert.equal(pins.sourceSha256, await real.recomputeSourceSha256());
  assert.equal(fs.statSync(path.join(ops, 'uat-pins.json')).mode & 0o777, 0o600);

  // A real-setup-io draft: PRE_ACCEPTANCE pinned to those real hash values.
  const pre = fakePreAcceptance({nowMs:Date.now()});
  pre.approvalDraft.sourceSha256 = pins.sourceSha256;
  pre.approvalDraft.operatorSha256 = pins.operatorSha256;
  pre.approvalDraft.toolSha256 = pins.toolSha256;
  writePrivate(path.join(ops, 'uat-pre-acceptance.json'), pre);
  const observation = originalObservation(pre);
  const draftRun = await runOperator(['draft', '--ops', ops], {deps:{...real, opsRoot,
    connect:async () => fakeConnection({observations:[() => observation]})}});
  assert.equal(draftRun.code, 0, draftRun.all);
  const record = readJson(path.join(ops, 'uat-draft-enable.json'));
  assert.equal(record.sourceSha256, pins.sourceSha256);
  assert.equal(fs.statSync(path.join(ops, 'uat-draft-enable.json')).mode & 0o777, 0o600);
  assert.match(record.mutationQuery, /^BEGIN;/);
});

test('cli_entry_is_guarded_and_scrubbed', async () => {
  // The real process-level entry: scrubbed env, no ambient HOME/XDG. Nothing genuine is reachable
  // because every ops path below is a FAKE scratch child outside the Main-only ops root.
  const scrubbed = {PATH:'/usr/bin:/bin', HOME:'/nonexistent', XDG_RUNTIME_DIR:'/nonexistent'};
  const cli = (...args) => {
    const result = spawnSync(process.execPath, [OPERATOR, ...args],
      {encoding:'utf8', timeout:30000, env:scrubbed, stdio:['ignore', 'pipe', 'pipe']});
    if (result.error) throw result.error;
    return {status:result.status, stdout:result.stdout || '', stderr:result.stderr || ''};
  };
  const {opsRoot, ops} = layout();
  const help = cli('help');
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /NOT EXECUTION APPROVAL/);
  assert.equal(help.stderr, '');

  for (const args of [[], ['draft'], ['draft', '--ops', ops], ['enable', '--ops', '/tmp/foreign'],
    ['observe', '--ops', opsRoot], ['live'], ['draft', '--ops', ops, 'extra']]) {
    const run = cli(...args);
    assert.equal(run.status, 1, `CLI accepted ${JSON.stringify(args)}`);
    assert.equal(run.stdout, '');
    assert.match(run.stderr, /\{"status":"BLOCKED"\}/);
    assert.doesNotMatch(run.stderr, /\/home\/|\/tmp\/|NATIVE_|at \S+:/);
  }
});
