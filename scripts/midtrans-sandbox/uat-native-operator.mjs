// Bounded native UAT operator. CODE ONLY: importing this module performs no filesystem,
// environment, network or native work, and running it performs nothing until Main has written
// the private files this CLI validates. Every dispatch is one exact authorized SQL statement.
//
// Why ESM (.mjs): the only genuine connection factory must lazily `import()` the pi MCP runtime
// from an absolute path, and a static CJS require of that runtime would either run at import
// time or need a hand-rolled dynamic-import shim. Native ESM `import()` keeps the whole module
// inert on import, keeps the accepted CJS modules lazily required (so `import` loads nothing),
// and lets the CLI keep a main-module guard through `import.meta.url`.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
// `fileURLToPath`, not `new URL(...).pathname`: this checkout path contains a space, so the raw
// pathname would stay percent-encoded and the main-module guard would never match.
const SELF = fileURLToPath(import.meta.url);
// Main-only private root. `--ops` must be an existing checked 0700 directory STRICTLY beneath it.
const OPS_ROOT = '/home/akmal/.local/share/e17course/sandbox-main-operations';
const PROJECT = 'qkvjkcakxwiwmevgrgku';
const TARGET = `e17_production_${PROJECT}_migrations`;
const MAX_BYTES = 262144;
// Proof freshness is NOT re-implemented here: the accepted runner owns the 5000 ms window
// (`uat-runner.cjs`), and the operator only returns the verifier's own `verifiedAtMs`.
const PHASES = ['enable', 'disable'];
const DRAFT_KIND = 'midtrans-sandbox-uat-draft-v1';
const PRE_KIND = 'midtrans-sandbox-uat-pre-acceptance-v1';
const PRE_NAME = 'uat-pre-acceptance.json';
const HELP = [
  'E17Course Midtrans sandbox UAT native operator - CODE ONLY / NOT EXECUTION APPROVAL',
  '',
  'usage:',
  '  node scripts/midtrans-sandbox/uat-native-operator.mjs help',
  '  node scripts/midtrans-sandbox/uat-native-operator.mjs pins    --ops <private-dir>',
  '  node scripts/midtrans-sandbox/uat-native-operator.mjs draft   --ops <private-dir>',
  '  node scripts/midtrans-sandbox/uat-native-operator.mjs enable  --ops <private-dir>',
  '  node scripts/midtrans-sandbox/uat-native-operator.mjs disable --ops <private-dir>',
  '  node scripts/midtrans-sandbox/uat-native-operator.mjs observe --ops <private-dir>',
  '',
  'pins     Recomputes the exact source/operator/tool hashes this operator will require and',
  '         writes them to a private 0600 uat-pins.json (exclusive create). No connection is',
  '         opened and no database work happens. Copy those values verbatim into the',
  '         PRE_ACCEPTANCE approval draft; no convention has to be guessed.',
  'draft    Reads the private PRE_ACCEPTANCE file, opens the genuine migrations connection,',,
  '         proves the target and role (current_user=postgres, transaction read_only=on,',
  '         not superuser, bypassrls) inside a BEGIN READ ONLY probe, then issues ONLY',
  '         BEGIN READ ONLY observation SQL. Writes a private 0600 draft with the exact',
  '         mutation SQL, its hashes and the approval template (executeApproved:false).',
  '         If the observed before-state does not hash to the pinned originalStateSha256, it',
  '         BLOCKS and retains uat-observed-state-<phase>.json (the exact observed state and',
  '         the hash it computed) for review and re-pinning.',
  'enable   Reads the Main-written private 0600 approval (exact draft template except',
  '         executeApproved:true), rebuilds and authorizes the plan, then runs the accepted',
  '         one-shot runner: exactly one execute_sql dispatch of the authorized SQL, then',
  '         independent read-only observation. No retry, no second dispatch, ever.',
  'disable  Same path for the separately authorized shutdown. Requires the retained enable',
  '         intent in the trial store.',
  'observe  HistoricalPlan read-only reconciliation through restoreUatObservationPlan.',
  '         Dispatches nothing and can never authorize a write.',
  '',
  'Every command prints a bounded generic status only: no identifier, hash (beyond a 12-hex',
  'prefix on draft), query, path, native text or raw error. A BLOCKED status means the private',
  'files, hashes, target or role did not match exactly; nothing was dispatched.',
  '',
  'Fakes and offline fixtures prove only that these checks are internally consistent. They',
  'prove nothing about genuine actor, PostgreSQL state, RLS, provider, purchase or payment.',
  'Not release approval.'
].join('\n');

class Blocked extends Error {
  constructor() { super('NATIVE_OPERATOR_BLOCKED'); this.blocked = true; }
}
function guard(ok) { if (!ok) throw new Blocked(); }
function same(a, b) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
// Key order is NEVER significant. PostgreSQL jsonb rebuilds objects sorted by key length then
// bytes (so a real observation arrives as {heads,accounts}), and Main-written private JSON may use
// any order. This mirrors the accepted `uat-plan.cjs` convention (`Object.keys(x).sort()`), while
// still requiring an EXACT key SET: no missing, extra or duplicate key.
const keysAre = (value, wanted) => value && typeof value === 'object' && !Array.isArray(value) &&
  same([...Object.keys(value)].sort(), [...wanted].sort());
// Deterministic state digest, independent of PostgreSQL jsonb key ordering. jsonb rebuilds every
// object sorted by key length then bytes, and a hand-written pin may use any order, so the digest
// is taken over the CANONICAL form: every object's keys sorted bytewise, recursively; array order
// preserved. `canonicalState` produces exactly the object that is hashed, persisted and passed to
// the accepted module, so `hash(JSON.stringify(state))` (the accepted `originalStateSha256`
// convention) is reproducible by Main from `uat-observed-state-<phase>.json` without guessing.
const canonicalState = observation => canonical(observation);
const stateSha256 = observation => hash(JSON.stringify(canonicalState(observation)));
const prefix = value => String(value).slice(0, 12);
const lit = value => `'${String(value).replaceAll("'", "''")}'`;

// Lazily loaded only inside commands; never at import time.
function modules() {
  return {
    checked: require('./setup-io.cjs'),
    core: require('./uat-plan.cjs'),
    runner: require('./uat-runner.cjs'),
    operator: require('./operator-core.cjs'),
    fs: require('node:fs')
  };
}

function parseArgs(argv) {
  if (!Array.isArray(argv) || argv.length === 0 || argv.length > 3) throw new Blocked();
  const [command, ...rest] = argv;
  if (typeof command !== 'string') throw new Blocked();
  if (command === 'help') {
    if (rest.length !== 0) throw new Blocked();
    return {command};
  }
  if (!['draft', 'enable', 'disable', 'observe', 'pins'].includes(command)) throw new Blocked();
  if (rest.length !== 2 || rest[0] !== '--ops') throw new Blocked();
  const ops = rest[1];
  if (typeof ops !== 'string' || ops.length === 0 || ops.length > 300) throw new Blocked();
  if (!path.isAbsolute(ops) || path.resolve(ops) !== ops || ops.includes('\0')) throw new Blocked();
  return {command, ops};
}

// `--ops` must be a genuine 0700 directory strictly beneath the checked private root. Every
// component is opened with O_NOFOLLOW by setup-io, so a symlinked or replaced ancestor fails.
function assertOpsPath(ops, deps) {
  const root = deps.opsRoot;
  guard(typeof root === 'string' && path.isAbsolute(root) && path.resolve(root) === root);
  guard(ops !== root && ops.startsWith(`${root}/`));
  return ops;
}
function readPrivateJson(checked, ops, name) {
  const directory = checked.directory(ops, {privatePath:true});
  try {
    const bytes = checked.readAt(directory.fd, name, {privateFile:true, max:MAX_BYTES}).bytes;
    return JSON.parse(bytes.toString('utf8'));
  } finally { directory.close(); }
}
function writePrivateJson(checked, fs, ops, name, value) {
  const directory = checked.directory(ops, {privatePath:true});
  try {
    checked.writeAt(directory.fd, name, Buffer.from(`${JSON.stringify(value, null, 2)}\n`), {});
    fs.fsyncSync(directory.fd);
  } finally { directory.close(); }
}

// The connection factory is the ONLY genuine boundary and is injected so tests can supply fakes.
// A real factory must (a) import the pi MCP runtime, (b) resolve the trusted project config,
// (c) run operator.validateTarget(entry,'migrations') before connecting, and (d) report the
// validated descriptor as `target`. This module re-checks that descriptor at every use.
function assertTarget(connection) {
  guard(connection && typeof connection.callTool === 'function' && typeof connection.close === 'function');
  const target = connection.target;
  guard(keysAre(target, ['name', 'mode']));
  guard(target.name === TARGET && target.mode === 'migrations');
}
async function openConnection(deps) {
  const connection = await deps.connect();
  assertTarget(connection);
  return connection;
}

// Fixed read-only capability probe. Reads no data and mutates nothing.
const ROLE_SQL = "BEGIN READ ONLY; SELECT jsonb_build_object('currentUser',current_user,"
  + "'readOnly',current_setting('transaction_read_only'),"
  + "'superuser',(SELECT rolsuper FROM pg_roles WHERE rolname=current_user),"
  + "'bypassrls',(SELECT rolbypassrls FROM pg_roles WHERE rolname=current_user)) AS execution_context; COMMIT;";
async function probeRole(connection, operator) {
  const rows = operator.decode(await connection.callTool('execute_sql', {query:ROLE_SQL}));
  guard(Array.isArray(rows) && rows.length === 1 && rows[0] && typeof rows[0] === 'object');
  const context = rows[0].execution_context;
  guard(context && typeof context === 'object');
  guard(context.currentUser === 'postgres' && context.readOnly === 'on' &&
    context.superuser === false && context.bypassrls === true);
  return {currentUser:context.currentUser, readOnly:context.readOnly,
    superuser:context.superuser, bypassrls:context.bypassrls};
}

// Minimal fixed READ ONLY observation query, written here because the accepted plan module only
// exposes an observation query after a plan exists (it needs the observation to build one).
// Shape is exactly the accepted build observation: {accounts:[...], heads:[...]} with the same
// field names, the same `(extract(epoch ...)*1000)::bigint` millisecond representation and the
// same digest expressions as the accepted module, so `buildUatPlan` accepts it unchanged.
// Actor/receipt fields are parsed only when the stored evidence is a JSON object carrying that
// key; legacy plain-text evidence yields null/null, which the accepted head check requires.
const actorExpr = (alias, key) => `CASE WHEN ${alias}.operator_evidence ~ '^[[:space:]]*\\{' `
  + `AND ${alias}.operator_evidence::jsonb ? '${key}' `
  + `THEN ${alias}.operator_evidence::jsonb->>'${key}' ELSE NULL END`;
const headFields = alias => `jsonb_build_object('id',${alias}.id,`
  + `'accountId',${alias}.gateway_account_id,'merchantId',${alias}.merchant_code,`
  + `'configIdentity',${alias}.config_identity,'enabled',${alias}.enabled,`
  + `'nativeActor',${actorExpr(alias, 'nativeActor')},`
  + `'operatorEvidenceSha256',encode(extensions.digest(${alias}.operator_evidence,'sha256'),'hex'),`
  + `'admissionEvidenceSha256',jsonb_build_object(`
  + ['engine', 'browser', 'provider'].map(key =>
    `'${key}',encode(extensions.digest(${alias}.${key}_evidence,'sha256'),'hex')`).join(',')
  + `),'createdAtMs',(extract(epoch FROM ${alias}.created_at)*1000)::bigint,`
  + `'expiresAtMs',(extract(epoch FROM ${alias}.approval_expires_at)*1000)::bigint,`
  + `'operatorReceiptId',${actorExpr(alias, 'receiptId')})`;
function observationSql(accountId) {
  guard(typeof accountId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(accountId));
  const newest = 'SELECT * FROM public.checkout_midtrans_activation_v2 '
    + `WHERE gateway_account_id=${lit(accountId)}::uuid ORDER BY created_at DESC,id DESC LIMIT 1`;
  return 'BEGIN READ ONLY;\n'
    + "SET LOCAL lock_timeout='5s';\n"
    + "SET LOCAL statement_timeout='15s';\n"
    + 'SELECT jsonb_build_object(\n'
    + ` 'accounts',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'provider',a.provider,`
    + `'environment',a.environment,'channels',a.allowed_channels,'merchantId',a.merchant_code,`
    + `'isActive',a.is_active)),'[]'::jsonb) FROM public.checkout_gateway_accounts a `
    + `WHERE id=${lit(accountId)}::uuid),\n`
    + ` 'heads',(SELECT COALESCE(jsonb_agg(${headFields('h')}),'[]'::jsonb) FROM (${newest}) h)\n`
    + ') AS observation;\n'
    + 'COMMIT;\n';
}
async function readObservation(connection, operator, query) {
  guard(typeof query === 'string' && /^BEGIN READ ONLY;/.test(query));
  const rows = operator.decode(await connection.callTool('execute_sql', {query}));
  guard(Array.isArray(rows) && rows.length === 1 && rows[0] && typeof rows[0] === 'object');
  // Reparse through JSON to strip any native prototype/accessor before any comparison.
  return JSON.parse(JSON.stringify(rows[0].observation));
}

function validatePreAcceptance(pre) {
  guard(keysAre(pre, ['kind', 'phase', 'scope', 'approvalDraft', 'evidence', 'nowMs']));
  guard(pre.kind === PRE_KIND && PHASES.includes(pre.phase));
  guard(Number.isSafeInteger(pre.nowMs) && pre.nowMs > 0);
  guard(pre.approvalDraft && typeof pre.approvalDraft === 'object');
  guard(pre.scope && typeof pre.scope === 'object');
  guard(pre.evidence && typeof pre.evidence === 'object');
  return pre;
}
// Hash drift is checked independently of the plan module, before any connection is opened.
async function assertBindings(deps, wanted) {
  const source = await deps.recomputeSourceSha256();
  const operatorSha256 = await deps.recomputeOperatorSha256();
  const toolSha256 = await deps.recomputeToolSha256();
  guard(SOURCE_TEST(source) && source === wanted.sourceSha256);
  guard(SOURCE_TEST(operatorSha256) && operatorSha256 === wanted.operatorSha256);
  guard(SOURCE_TEST(toolSha256) && toolSha256 === wanted.toolSha256);
  return {sourceSha256:source, operatorSha256, toolSha256};
}
const SOURCE_TEST = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function reservedExecutionReceipt(taken) {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate = crypto.randomUUID();
    if (!taken.includes(candidate)) return candidate;
  }
  throw new Blocked();
}

function approvalTemplateFor(draft) {
  const record = draft.record, approval = record.approvalDraft;
  return {
    approvalId:draft.approvalId,
    // Reserved execution-slot reference, fixed at draft time so the approval is an exact
    // copy of this template with only executeApproved flipped. Main may never substitute it.
    executionReceiptId:reservedExecutionReceipt(
      [draft.approvalId, draft.operationId, draft.receiptId]),
    executeApproved:false,
    phase:draft.phase,
    operationId:draft.operationId,
    receiptId:draft.receiptId,
    scope:draft.scope,
    sourceSha256:draft.sourceSha256,
    payloadSha256:draft.payloadSha256,
    operatorSha256:approval.operatorSha256,
    toolSha256:approval.toolSha256,
    nativeActor:approval.nativeActor,
    target:approval.target,
    tool:approval.tool,
    originalStateSha256:approval.originalStateSha256,
    enableDeadlineMs:approval.enableDeadlineMs,
    callbackCutoffMs:approval.callbackCutoffMs
  };
}

async function commandDraft(ops, deps, out) {
  const {checked, core, operator, fs} = modules();
  const pre = validatePreAcceptance(readPrivateJson(checked, ops, PRE_NAME));
  guard(await deps.recomputeSourceSha256() === pre.approvalDraft.sourceSha256);
  guard(await deps.recomputeOperatorSha256() === pre.approvalDraft.operatorSha256);
  guard(await deps.recomputeToolSha256() === pre.approvalDraft.toolSha256);

  const connection = await openConnection(deps);
  let raw;
  try {
    await probeRole(connection, operator);
    raw = await readObservation(connection, operator, observationSql(pre.scope.accountId));
  } finally {
    try { await connection.close(); } catch { /* a closed/unknown connection still blocks below */ }
  }
  guard(keysAre(raw, ['accounts', 'heads']));
  guard(Array.isArray(raw.accounts) && Array.isArray(raw.heads));
  // Normalize to the documented canonical form so the digest, the persisted state and the
  // accepted module's own comparison all agree regardless of PostgreSQL jsonb key ordering.
  const observation = canonicalState(raw);
  const originalStateSha256 = stateSha256(observation);
  if (originalStateSha256 !== pre.approvalDraft.originalStateSha256) {
    // Main pinned a different before-state (or an empty/`{}` placeholder). Retain the exact
    // observed state and the hash this operator actually computes, then block: never draft
    // against a state Main has not reviewed and re-pinned.
    try {
      writePrivateJson(checked, fs, ops, `uat-observed-state-${pre.phase}.json`, {
        kind:'midtrans-sandbox-uat-observed-state-v1',
        phase:pre.phase,
        observation,
        originalStateSha256,
        observedAtMs:deps.clock()
      });
    } catch { /* a retained/undeletable file must not change the BLOCKED outcome */ }
    throw new Blocked();
  }

  const nowMs = deps.clock();
  const draft = core.buildUatPlan({phase:pre.phase, scope:pre.scope, approvalDraft:pre.approvalDraft,
    observation, evidence:pre.evidence, nowMs});
  const file = {
    kind:DRAFT_KIND,
    phase:draft.phase,
    sourceSha256:draft.sourceSha256,
    payloadSha256:draft.payloadSha256,
    mutationQuery:draft.query,
    observationQuery:draft.observationQuery,
    approvalTemplate:approvalTemplateFor(draft),
    // The exact serializable restoration record. Holds no secret and no raw native data.
    input:draft.record,
    createdAtMs:nowMs
  };
  // Exclusive create: a retained draft is never silently replaced or rebaselined.
  writePrivateJson(checked, fs, ops, `uat-draft-${draft.phase}.json`, file);
  out(JSON.stringify({status:'DRAFT_READY', phase:draft.phase,
    payloadSha256:prefix(draft.payloadSha256), sourceSha256:prefix(draft.sourceSha256)}));
  return 0;
}

async function readDraft(checked, ops, phase) {
  const file = readPrivateJson(checked, ops, `uat-draft-${phase}.json`);
  guard(keysAre(file, ['kind', 'phase', 'sourceSha256', 'payloadSha256', 'mutationQuery',
    'observationQuery', 'approvalTemplate', 'input', 'createdAtMs']));
  guard(file.kind === DRAFT_KIND && file.phase === phase);
  guard(SOURCE_TEST(file.sourceSha256) && SOURCE_TEST(file.payloadSha256));
  guard(shaOf(file.mutationQuery) === file.payloadSha256);
  guard(typeof file.observationQuery === 'string' && /^BEGIN READ ONLY;/.test(file.observationQuery));
  guard(typeof file.mutationQuery === 'string' && /^BEGIN;/.test(file.mutationQuery));
  return file;
}
const shaOf = value => typeof value === 'string' ? hash(value) : '';

async function commandPhase(ops, phase, deps, out) {
  const {checked, core, runner, operator, fs} = modules();
  const file = await readDraft(checked, ops, phase);
  const template = file.approvalTemplate;
  guard(template && typeof template === 'object' && template.executeApproved === false);
  const approval = readPrivateJson(checked, ops, `uat-approval-${phase}.json`);
  // Exact-match gate: identical field set, identical values, only executeApproved flips.
  guard(keysAre(approval, Object.keys(template)));
  for (const key of Object.keys(template)) {
    guard(key === 'executeApproved' ? approval.executeApproved === true : same(approval[key], template[key]));
  }
  await assertBindings(deps, file.approvalTemplate);

  const store = runner.createUatStore(path.join(ops, 'uat-trial-store'));
  let connection;
  try {
    const draft = core.buildUatPlan(file.input);
    // Rebuild drift: the authorized SQL must be byte-identical to the drafted payload.
    guard(draft.payloadSha256 === file.payloadSha256 && draft.phase === phase);
    const authorized = core.authorizeUatPlan(draft, approval, {nowMs:deps.clock()});
    guard(core.isAuthorizedUatPlan(authorized));
    guard(authorized.payloadSha256 === file.payloadSha256);

    connection = await openConnection(deps);
    const live = connection;
    let dispatched = false;
    const result = await runner.runUatOperation(authorized, {
      store,
      clock:() => deps.clock(),
      observe:async plan => readObservation(live, operator, plan.observationQuery),
      // Exactly ONE execute_sql carrying the AuthorizedPlan's own SQL. Any second attempt,
      // any other SQL and apply_migration are impossible here.
      callNative:async plan => {
        guard(!dispatched);
        dispatched = true;
        assertTarget(live);
        guard(typeof plan.query === 'string' && plan.query === authorized.query);
        return live.callTool('execute_sql', {query:plan.query});
      },
      // Recomputed at call time, twice, inside the runner's own boundary checks.
      verifyBindings:async plan => {
        assertTarget(live);
        await probeRole(live, operator);
        await assertBindings(deps, plan.executionApproval);
        const now = deps.clock();
        guard(now >= plan.record.nowMs && Number.isSafeInteger(now));
        const {approvalId, executionReceiptId, phase:planPhase, operationId, receiptId, scope,
          sourceSha256, payloadSha256, operatorSha256, toolSha256, nativeActor, tool,
          originalStateSha256} = plan.executionApproval;
        return {verifiedAtMs:now, approvalId, executionReceiptId, phase:planPhase, operationId,
          receiptId, scope, sourceSha256, payloadSha256, operatorSha256, toolSha256, nativeActor,
          target:plan.executionApproval.target, tool, originalStateSha256};
      }
    });
    if (result.status === 'BLOCKED') return {status:'BLOCKED'};
    out(JSON.stringify({phase, status:result.status}));
    // Only an independently observed COMMITTED state returns success. INDETERMINATE and
    // CONFLICT are retained as private journal entries and never retried.
    return {status:result.status, code:result.status === 'COMMITTED' ? 0 : 1};
  } finally {
    try { await connection?.close(); } catch { /* the journal, not the socket, is authoritative */ }
    store.close();
  }
}

// `pins` writes the exact hash reference Main must copy into PRE_ACCEPTANCE, so nobody has to
// guess a convention. Read-only, no connection: it only recomputes source/operator/tool hashes.
async function commandPins(ops, deps, out) {
  const {checked, fs} = modules();
  const sourceSha256 = await deps.recomputeSourceSha256();
  const operatorSha256 = await deps.recomputeOperatorSha256();
  const toolSha256 = await deps.recomputeToolSha256();
  guard(SOURCE_TEST(sourceSha256) && SOURCE_TEST(operatorSha256) && SOURCE_TEST(toolSha256));
  writePrivateJson(checked, fs, ops, 'uat-pins.json', {
    kind:'midtrans-sandbox-uat-pins-v1',
    sourceSha256, operatorSha256, toolSha256,
    target:TARGET, tool:'execute_sql',
    stateDigest:'sha256(JSON.stringify(state)) over bytewise-sorted object keys (canonicalState)',
    createdAtMs:deps.clock()
  });
  out(JSON.stringify({status:'PINS_READY', sourceSha256:prefix(sourceSha256),
    operatorSha256:prefix(operatorSha256), toolSha256:prefix(toolSha256)}));
  return 0;
}

async function commandObserve(ops, deps, out) {
  const {checked, core, operator} = modules();
  let file;
  for (const phase of ['disable', 'enable']) {
    try { file = await readDraft(checked, ops, phase); break; } catch { file = undefined; }
  }
  guard(file !== undefined);
  // Historical restoration is read-only by construction and can never authorize a write.
  const plan = core.restoreUatObservationPlan(file.input,
    {expectedSourceSha256:file.sourceSha256, expectedPayloadSha256:file.payloadSha256});
  guard(plan.kind === 'HISTORICAL_READ_ONLY');
  const connection = await openConnection(deps);
  try {
    await probeRole(connection, operator);
    const observation = await readObservation(connection, operator, plan.observationQuery);
    const {state} = core.classifyUatObservation(plan, observation);
    out(JSON.stringify({phase:plan.phase, status:`OBSERVE_${state}`}));
    return {status:`OBSERVE_${state}`, code:0};
  } finally {
    try { await connection.close(); } catch { /* nothing to retry */ }
  }
}

// Production dependencies. Hash recomputation is genuine: the source hash is the accepted
// operator bundle hash over the reviewed migration sources, the operator hash covers the exact
// accepted/edited module bytes, and the tool hash covers the fixed reviewed tool descriptor.
//
// `operator-core.buildBundle(read)` expects the reader to return UTF-8 TEXT (it calls
// `hash(text)`, `JSON.parse(text)` and `apply.split(...)`); a Buffer reader throws
// `TypeError: apply.split is not a function`. Accepted source/operator reads are resolved from
// the MODULE location (`REPO_ROOT`), never `process.cwd()`, so hashing is CWD-independent.
function defaultDeps(ops) {
  const root = OPS_ROOT;
  const readText = file => require('node:fs').readFileSync(
    path.isAbsolute(file) ? file : path.join(REPO_ROOT, file), 'utf8');
  return {
    opsRoot:root,
    clock:() => Date.now(),
    recomputeSourceSha256:async () => require('./operator-core.cjs').buildBundle(readText).sourceSha256,
    // Deterministic byte recipe: the concatenated exact bytes of the reviewed modules, so any
    // edit to either module changes the pin. Buffers are correct here (no text API involved).
    recomputeOperatorSha256:async () => hash(OPERATOR_FILES.map(file =>
      require('node:fs').readFileSync(path.join(REPO_ROOT, file))).reduce(
      (all, bytes) => Buffer.concat([all, bytes]), Buffer.alloc(0))),
    recomputeToolSha256:async () => hash(JSON.stringify(TOOL_DESCRIPTOR)),
    connect:async () => connectNative()
  };
}
const REPO_ROOT = path.resolve(path.dirname(SELF), '../..');
const OPERATOR_FILES = ['scripts/midtrans-sandbox/uat-plan.cjs',
  'scripts/midtrans-sandbox/uat-runner.cjs', 'scripts/midtrans-sandbox/uat-native-operator.mjs'];
const TOOL_DESCRIPTOR = Object.freeze({name:'execute_sql', target:TARGET, argument:'query',
  mode:'migrations-write-connection'});

// The genuine connection. Imported only by `connectNative`, i.e. never on import and never in
// tests. Mirrors the reviewed coordinator native pattern: trusted project, validated target,
// OAuth credential store, then a live McpServerConnection. Read-only by default: this module
// still dispatches nothing unless the accepted runner asks for the authorized SQL.
async function connectNative() {
  const operator = require('./operator-core.cjs');
  const os = require('node:os');
  const runtime = '/home/akmal/.local/lib/node_modules/@earendil-works/pi-coding-agent/dist/';
  const {ProjectTrustStore} = await import(`${runtime}core/trust-manager.js`);
  const {loadMcpConfig} = await import(`${runtime}extensions/mcp/config.js`);
  const {McpServerConnection, McpOAuthCredentialStore, createDefaultTransport} =
    await import(`${runtime}extensions/mcp/runtime.js`);
  const cwd = process.cwd();
  const agentDir = path.join(os.homedir(), '.pi', 'agent');
  if (new ProjectTrustStore(agentDir).get(cwd) !== true) throw new Blocked();
  const entry = loadMcpConfig({agentDir, cwd, projectTrusted:true}).servers
    .find(candidate => candidate.name === TARGET);
  if (!entry) throw new Blocked();
  // Genuine target proof: exact MCP origin, project ref, `database` feature and non-read-only
  // migrations mode. Any drift from the reviewed descriptor throws before connecting.
  operator.validateTarget(entry, 'migrations');
  const connection = new McpServerConnection({entry:{...entry, config:{...entry.config, timeout:120}},
    cwd, credentials:new McpOAuthCredentialStore(), createTransport:createDefaultTransport,
    onTools(){}});
  await connection.getClient();
  if (connection.state !== 'connected') throw new Blocked();
  return {
    target:Object.freeze({name:entry.name, mode:'migrations'}),
    callTool:(name, args) => connection.callTool(name, args),
    close:async () => connection.close()
  };
}

async function runNativeOperator(argv, io = {}) {
  const out = typeof io.out === 'function' ? io.out : null;
  const err = typeof io.err === 'function' ? io.err : null;
  const report = message => { if (err) err(JSON.stringify(message)); };
  if (!out || !err) return 1;
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch {
    report({status:'BLOCKED'});
    return 1;
  }
  if (parsed.command === 'help') {
    out(HELP);
    return 0;
  }
  try {
    const deps = io.deps && typeof io.deps === 'object' ? io.deps : defaultDeps(parsed.ops);
    assertOpsPath(parsed.ops, deps);
    const outcome = parsed.command === 'draft'
      ? {code:await commandDraft(parsed.ops, deps, out)}
      : parsed.command === 'pins'
        ? {code:await commandPins(parsed.ops, deps, out)}
        : parsed.command === 'observe'
          ? await commandObserve(parsed.ops, deps, out)
          : await commandPhase(parsed.ops, parsed.command, deps, out);
    if (outcome.status === 'BLOCKED') { report({status:'BLOCKED'}); return 1; }
    return typeof outcome.code === 'number' ? outcome.code : 0;
  } catch (error) {
    // No message, path, hash, identifier, query or native text ever reaches a stream.
    // `onError` is an in-process diagnostic hook for a supervising caller; it is never a stream.
    if (typeof io.onError === 'function') { try { io.onError(error); } catch { /* diagnostics never gate */ } }
    report({status:'BLOCKED'});
    return 1;
  }
}

export {runNativeOperator, parseArgs, defaultDeps};

// CLI entry, guarded so `import` stays inert. One attempt per invocation, no retry.
if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  runNativeOperator(process.argv.slice(2), {
    out:value => process.stdout.write(`${value}\n`),
    err:value => process.stderr.write(`${value}\n`)
  }).then(code => { process.exitCode = code; },
  () => { process.stderr.write(`${JSON.stringify({status:'BLOCKED'})}\n`); process.exitCode = 1; });
}
