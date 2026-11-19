'use strict';
// Offline-only fake demonstration CLI for the controlled Midtrans sandbox UAT.
// No native actor, database, provider, network, secret or genuine identifier is reachable
// here. Only `help` and `demo` exist. `demo` validates its complete argument list before it
// reads the single explicitly supplied fake scratch variable, then uses the accepted offline
// runner and its checked private store with built-in dummy fixtures only.
const crypto = require('node:crypto');

const ROOT_VAR = 'E17_UAT_FAKE_TMP_ROOT';
const FAKE_ROOT = '/home/akmal/.local/share/e17course/uat-fake-only/trial-b08a0e2a-8d4f-4d3d-8461-672df54b08ce';
const T = 1800000000000, MIN = 60000, HEX = 'a'.repeat(64);
const NOTICE = 'FAKE_ONLY: built-in dummy identifiers, fake callbacks and fake observations. '
  + 'NOT EXECUTION APPROVAL. No native, database, provider, network, payment, entitlement, '
  + 'report or delivery effect was created or observed.';
const CODES = new Set(['OFFLINE_FAKE_ROOT_REJECTED', 'OFFLINE_SCRATCH_REJECTED', 'OFFLINE_DEMO_REJECTED']);
const HELP = [
  'E17Course Midtrans sandbox operator CLI - OFFLINE ONLY / NOT EXECUTION APPROVAL',
  '',
  'usage:',
  '  node scripts/midtrans-sandbox/uat-offline-cli.cjs help',
  '  node scripts/midtrans-sandbox/uat-offline-cli.cjs demo',
  '',
  'help   This text. Reads no environment variable, performs no filesystem, network or',
  '       native work and prints nothing private.',
  'demo   Fake-only offline demonstration through the accepted offline runner and its',
  '       checked private store. Dummy scope, receipts, evidence, callbacks and observations',
  '       are built in. It writes only NEW private 0700 children beneath the operator',
  '       pre-allocated fake scratch named by one explicit environment variable, retains',
  '       every file it writes and never reuses or changes an existing journal. It produces',
  '       no plan file, approval, authorization, SQL execution, provider request or report',
  '       effect, and it cannot reset a genuine consumed trial.',
  '',
  'Not available here and not implied by any demo status: account activation or shutdown,',
  'snapshot authorization, checkout, invoice or Snap create, simulator payment, provider',
  'inquiry, tunnel or notification configuration, entitlement, deployment, schema or',
  'database change. A demo status describes a fake local fixture only; it is not evidence',
  'of genuine source, native actor, ACL, provider, purchase, payment or report readiness.',
  'Later genuine operations are Main-only and require the exact gates in UAT.md.'
].join('\n');

class FakeNativeSentinel extends Error {
  constructor() { super('FAKE_NATIVE_SENTINEL_CALLBACK must never reach public output'); this.name = 'FakeNativeSentinel'; }
}
function rejected(reason) { const error = new Error(reason); error.offline = true; throw error; }
const text = value => JSON.stringify(value);
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const fakeId = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const clone = value => JSON.parse(JSON.stringify(value));

// Fixed closed alphabets from the accepted plan contract; all values are visibly FAKE.
const FACTS = {
  operator: ['DESIGN_APPROVED', 'EXACT_SCOPE_CONSENT', 'ONE_ATTEMPT_CAP', 'RETAINED_REPORT_EFFECTS',
    'CONTAINMENT_ACCEPTED', 'RECOVERY_OWNER', 'SHUTDOWN_OBLIGATION'],
  engine: ['SOURCE_REVIEWED', 'NATIVE_STATE_ACL_CHECKED', 'FAKE_OPERATOR_REVIEWED', 'NATIVE_EXECUTOR_PROVEN',
    'NO_PRIOR_OWNERSHIP', 'NO_PRIOR_ATTEMPT', 'DOWNSTREAM_REVIEWED', 'NO_PUBLIC_BROKER',
    'NO_IDENTIFIER_EXPOSURE', 'NO_PARALLEL_ACTOR'],
  browser: ['BUYER_LOGIN_OBSERVED', 'PRIVATE_IDENTITY_CHECKED', 'CANONICAL_QUOTE_CONSENT'],
  provider: ['SANDBOX_PROVENANCE', 'PRIVATE_BINDING_CHECKED', 'FIXED_SANDBOX_FLAGS', 'BASIC_AUTH_SENT_404',
    'CALLBACK_TRANSPORT', 'FRESH_TLS12', 'DASHBOARD_SAVED']
};
const LIMITS = {
  operator: ['NOT_RELEASE_APPROVAL'],
  engine: ['NOT_WHOLE_APP_GREEN'],
  browser: ['NOT_PURCHASE_OR_CLIENT_PROOF', 'MANUAL_OBSERVATION_ONLY'],
  provider: ['API_AUTHORIZATION_UNPROVEN', 'OWNERSHIP_PERMISSIONS_UNPROVEN', 'LIFECYCLE_UNPROVEN',
    'CLIENT_UNPROVEN', 'SIGNATURE_UNPROVEN', 'SNAP_PAYMENT_DURABLE200_UNPROVEN']
};

function fakeInput() {
  const scope = { project:'qkvjkcakxwiwmevgrgku', buyerId:fakeId(1), programId:fakeId(2),
    accountId:fakeId(3), merchantId:'FAKE_MERCHANT', configIdentity:`midtrans-sandbox-v2:${HEX}`,
    orderKind:'bundle', tier:'expert', amount:899000, credit:0 };
  const observation = { accounts:[{ id:fakeId(3), provider:'midtrans', environment:'sandbox',
    channels:['SNAP'], merchantId:'FAKE_MERCHANT', isActive:false }], heads:[] };
  const approvalDraft = { status:'DRAFT_NOT_AUTHORIZED', approvalId:'FAKE_offline_approval',
    operationId:fakeId(5), receiptId:fakeId(6), scope:clone(scope), sourceSha256:HEX,
    operatorSha256:'b'.repeat(64), toolSha256:'c'.repeat(64), nativeActor:'FAKE_native_actor',
    target:'e17_production_qkvjkcakxwiwmevgrgku_migrations', tool:'execute_sql',
    designReceiptId:'FAKE_design', admissionReceiptId:'FAKE_admission',
    containmentReceiptId:'FAKE_containment', effectsReceiptId:'FAKE_effects',
    recoveryReceiptId:'FAKE_recovery',
    originalStateSha256:sha256(JSON.stringify(observation)),
    enableDeadlineMs:T + 15 * MIN, callbackCutoffMs:T + 120 * MIN, enabledReceiptId:null };
  const evidence = Object.fromEntries(Object.keys(FACTS).map(key => [key, {
    classification:'PRE_ACCEPTANCE', receiptId:`FAKE_${key}`,
    facts:clone(FACTS[key]), limitations:clone(LIMITS[key]) }]));
  return { phase:'enable', scope, approvalDraft, observation, evidence, nowMs:T };
}
function fakeApproval(plan) {
  const draft = plan.record.approvalDraft;
  return { approvalId:plan.approvalId, executionReceiptId:'FAKE_offline_execution', executeApproved:true,
    phase:plan.phase, operationId:plan.operationId, receiptId:plan.receiptId, scope:clone(plan.scope),
    sourceSha256:plan.sourceSha256, payloadSha256:plan.payloadSha256, operatorSha256:draft.operatorSha256,
    toolSha256:draft.toolSha256, nativeActor:draft.nativeActor, target:draft.target, tool:draft.tool,
    originalStateSha256:draft.originalStateSha256, enableDeadlineMs:draft.enableDeadlineMs,
    callbackCutoffMs:draft.callbackCutoffMs };
}
function fakeCommittedObservation(plan) {
  const record = plan.record, draft = record.approvalDraft, createdAtMs = record.nowMs + 1;
  const head = { id:plan.receiptId, accountId:plan.scope.accountId, merchantId:plan.scope.merchantId,
    configIdentity:plan.scope.configIdentity, enabled:plan.phase === 'enable', nativeActor:draft.nativeActor,
    operatorEvidenceSha256:sha256(JSON.stringify({ ...record.evidence.operator,
      receiptId:plan.receiptId, nativeActor:draft.nativeActor })),
    admissionEvidenceSha256:Object.fromEntries(['engine', 'browser', 'provider']
      .map(key => [key, sha256(JSON.stringify(record.evidence[key]))])),
    createdAtMs, expiresAtMs:draft.enableDeadlineMs, operatorReceiptId:plan.receiptId };
  return { accounts:[{ ...record.observation.accounts[0], isActive:true }], heads:[head], receipts:[clone(head)] };
}
function fakeUnchangedObservation(plan) {
  return { accounts:clone(plan.record.observation.accounts), heads:clone(plan.record.observation.heads), receipts:[] };
}
function fakeMissingObservation() { return { accounts:[], heads:[], receipts:[] }; }
function fakeProof(plan) {
  const { executeApproved, enableDeadlineMs, callbackCutoffMs, ...bindings } = plan.executionApproval;
  return { ...bindings, verifiedAtMs:plan.record.nowMs };
}

function requireValidated() {
  return { core:require('./uat-plan.cjs'), runner:require('./uat-runner.cjs'), checked:require('./setup-io.cjs'), fs:require('node:fs') };
}
function allocateChild({ fs, checked }, parentFd, label) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const name = `${label}-${crypto.randomUUID()}`;
    try {
      fs.mkdirSync(checked.at(parentFd, name), { mode:0o700 });
      return `${FAKE_ROOT}/${name}`;
    } catch (error) {
      if (error && error.code === 'EEXIST') continue;
      rejected('OFFLINE_SCRATCH_REJECTED');
    }
  }
  return rejected('OFFLINE_SCRATCH_REJECTED');
}

async function scenario(modules, parentFd, name, afterDispatch, nativeBehavior) {
  const { core, runner } = modules;
  const draft = core.buildUatPlan(fakeInput());
  const plan = core.authorizeUatPlan(draft, fakeApproval(draft), { nowMs:T });
  // Each isolated fake demo gets its OWN new 0700 child; no existing journal is touched.
  const root = allocateChild(modules, parentFd, 'uat-demo');
  const store = runner.createUatStore(root);
  let nativeCallbacks = 0;
  try {
    const options = {
      store,
      clock:() => T,
      verifyBindings:async() => fakeProof(plan),
      observe:async (issued, { stage }) => stage === 'before_intent'
        ? { ...clone(issued.record.observation), receipts:[] }
        : afterDispatch(plan),
      callNative:async () => { nativeCallbacks += 1; return nativeBehavior(); }
    };
    const first = await runner.runUatOperation(plan, options);
    // Second invocation proves the durable one-shot slot: no second fake callback.
    const replay = await runner.runUatOperation(plan, options);
    return { scenario:name, phase:plan.phase, status:first.status,
      replayStatus:replay.status, nativeCallbacks };
  } finally {
    store.close();
  }
}

async function demo(io) {
  // Complete argument validation already happened; this is the ONLY environment read site
  // and it is limited to the one explicitly supplied fake scratch variable.
  const environment = io.env === undefined ? process.env : io.env;
  const root = environment[ROOT_VAR];
  if (root !== FAKE_ROOT) rejected('OFFLINE_FAKE_ROOT_REJECTED');
  const modules = requireValidated();
  const parent = modules.checked.directory(FAKE_ROOT, { privatePath:true });
  try {
    const phases = [];
    phases.push(await scenario(modules, parent.fd, 'fake-commit',
      fakeCommittedObservation, () => ({ structuredContent:{ success:true } })));
    // A returned native success never counts as commit: only independent observation does.
    phases.push(await scenario(modules, parent.fd, 'fake-success-not-commit',
      fakeUnchangedObservation, () => ({ structuredContent:{ success:true } })));
    // Deliberate visible fake sentinel: the runner must absorb it and public output must not.
    phases.push(await scenario(modules, parent.fd, 'fake-native-error',
      fakeMissingObservation, () => { throw new FakeNativeSentinel(); }));
    const counters = {
      scenarios:phases.length,
      nativeCallbacks:phases.reduce((total, phase) => total + phase.nativeCallbacks, 0),
      committed:phases.filter(phase => phase.status === 'COMMITTED').length,
      indeterminate:phases.filter(phase => phase.status === 'INDETERMINATE').length,
      blocked:phases.filter(phase => phase.status === 'BLOCKED').length
    };
    io.out(text({ status:'OFFLINE_DEMO_COMPLETE', notice:NOTICE, fakeRoot:'checked-preallocated',
      store:'new-private-child-per-scenario', phases, counters }));
    return 0;
  } finally {
    parent.close();
  }
}

async function runOfflineCli(args, options) {
  const io = options && typeof options === 'object' ? options : {};
  const report = typeof io.err === 'function' ? message => io.err(text(message)) : () => {};
  if (!Array.isArray(args)) {
    report({ status:'BLOCKED', code:'OFFLINE_ARGUMENT_REJECTED' });
    return 1;
  }
  if (typeof io.out !== 'function' || typeof io.err !== 'function') return 1;
  const [action, ...rest] = args;
  // Any unknown, extra or repeated argument is rejected BEFORE any environment or IO access.
  if (rest.length !== 0 || !(action === undefined || action === 'help' || action === 'demo')) {
    io.err(text({ status:'BLOCKED', code:'OFFLINE_ARGUMENT_REJECTED' }));
    return 1;
  }
  if (action !== 'demo') { io.out(HELP); return 0; }
  try {
    return await demo(io);
  } catch (error) {
    // Only our own bounded codes may surface; no message, path, hash or native text ever does.
    const code = error && error.offline && CODES.has(error.message) ? error.message : 'OFFLINE_DEMO_REJECTED';
    io.err(text({ status:'BLOCKED', code }));
    return 1;
  }
}

if (require.main === module) {
  runOfflineCli(process.argv.slice(2), { out:s => process.stdout.write(`${s}\n`),
    err:s => process.stderr.write(`${s}\n`) }).then(code => { process.exitCode = code; },
  () => { process.stderr.write(`${text({ status:'BLOCKED', code:'OFFLINE_DEMO_REJECTED' })}\n`);
    process.exitCode = 1; });
}
module.exports = { runOfflineCli };
