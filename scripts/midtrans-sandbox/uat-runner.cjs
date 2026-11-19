'use strict';
// Offline-capable mechanics only. No environment, native SDK, network or clock defaults.
const fs = require('node:fs');
const checked = require('./setup-io.cjs');
const core = require('./uat-plan.cjs');
const {decode} = require('./operator-core.cjs');
const stores = new WeakSet();
const NAMES = new Set(['binding.json', ...['enable', 'disable'].flatMap(phase =>
  ['intent', 'result', 'reconciliation'].map(slot => `${phase}.${slot}.json`))]);
const BINDINGS = ['operationId', 'scope', 'sourceSha256', 'operatorSha256',
  'toolSha256', 'nativeActor', 'target', 'tool'];
const PROOF = ['approvalId', 'executionReceiptId', 'phase', 'operationId',
  'receiptId', 'scope', 'sourceSha256', 'payloadSha256', 'operatorSha256',
  'toolSha256', 'nativeActor', 'target', 'tool', 'originalStateSha256'];
const MAX_BYTES = 262144;
const time = n => Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000;
function reject() { throw Error('UAT_STORE_REJECTED'); }
function guard(value) { if (!value) throw Error('UAT_BLOCKED'); }
// Refuse accessors/custom prototypes/hidden fields before reading any supplied data.
function data(value, depth = 0) {
  guard(depth < 32);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') { guard(Number.isFinite(value)); return value; }
  guard(value && typeof value === 'object');
  const array = Array.isArray(value);
  guard(array || Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  guard(Reflect.ownKeys(value).length === Object.keys(value).length + (array ? 1 : 0));
  if (array) guard(value.length <= 1000 && Object.keys(value).length === value.length);
  const out = array ? [] : {};
  for (const key of Object.keys(value)) {
    guard(!['__proto__', 'constructor', 'prototype'].includes(key));
    const d = Object.getOwnPropertyDescriptor(value, key);
    guard(d && Object.hasOwn(d, 'value') && d.enumerable);
    out[key] = data(d.value, depth + 1);
  }
  return out;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
function pick(value, keys) { return Object.fromEntries(keys.map(k => [k, value[k]])); }

function createUatStore(root, {io = fs} = {}) {
  let directory;
  try { directory = checked.directory(root, {io, privatePath:true}); }
  catch { reject(); }
  let closed = false;
  let original;
  try { original = io.fstatSync(directory.fd); }
  catch { try { directory.close(); } catch {} reject(); }
  function current(name) {
    if (closed || !NAMES.has(name)) reject();
    // Re-walk the supplied absolute path: an old held FD alone must not authorize
    // writes after root/ancestor path replacement. No hostile same-UID CAS claim.
    const fresh = checked.directory(root, {io, privatePath:true});
    try {
      const a = io.fstatSync(directory.fd), b = io.fstatSync(fresh.fd);
      if (a.dev !== original.dev || a.ino !== original.ino ||
          b.dev !== original.dev || b.ino !== original.ino) reject();
    } finally { fresh.close(); }
  }
  const store = {
    createExclusive(name, value) {
      try {
        current(name);
        const bytes = Buffer.from(JSON.stringify(data(value)));
        if (bytes.length > MAX_BYTES) reject();
        checked.writeAt(directory.fd, name, bytes, {io});
        io.fsyncSync(directory.fd);
        current(name);
      } catch { reject(); }
    },
    read(name) {
      try {
        current(name);
        let result;
        try {
          result = checked.readAt(directory.fd, name, {io, privateFile:true, max:MAX_BYTES});
        } catch (e) {
          if (e && e.code === 'ENOENT') { current(name); return null; }
          throw e;
        }
        const value = data(JSON.parse(result.bytes.toString('utf8')));
        current(name);
        return value;
      } catch { reject(); }
    },
    close() {
      if (closed) return;
      closed = true;
      try { directory.close(); } catch { reject(); }
    }
  };
  stores.add(store);
  return Object.freeze(store);
}

function restored(intent) {
  guard(intent && same(Object.keys(intent).sort(), ['executionApproval', 'payloadSha256', 'record', 'sourceSha256'].sort()));
  return core.restoreUatObservationPlan(intent.record, {
    expectedSourceSha256:intent.sourceSha256,
    expectedPayloadSha256:intent.payloadSha256
  });
}
function matchesIntent(plan, intent) {
  const saved = restored(intent);
  guard(saved.phase === plan.phase && saved.payloadSha256 === plan.payloadSha256 &&
    saved.sourceSha256 === plan.sourceSha256 && same(saved.record, plan.record));
  if (core.isAuthorizedUatPlan(plan)) guard(same(intent.executionApproval, plan.executionApproval));
  return saved;
}
function checkBoundary(plan, stage, rawProof, clock, store) {
  // The adapter MUST privately authenticate real receipts/current source/actor/tool.
  // Merely returning this matching JSON shape is NOT genuine approval provenance.
  const proof = data(rawProof);
  if (stage === 'before_dispatch') {
    // Revalidate the fixed checked root after the asynchronous verifier as well.
    guard(same(store.read('binding.json'), pick(plan.record.approvalDraft, BINDINGS)));
    matchesIntent(plan, store.read(`${plan.phase}.intent.json`));
  }
  const now = clock(); // sample AFTER asynchronous verifier and checked reads finish
  guard(proof && same(Object.keys(proof).sort(), [...PROOF, 'verifiedAtMs'].sort()));
  guard(time(now) && time(proof.verifiedAtMs) && proof.verifiedAtMs <= now &&
    now - proof.verifiedAtMs <= 5000 && now >= plan.record.nowMs);
  guard(same(pick(proof, PROOF), pick(plan.executionApproval, PROOF)));
  if (plan.phase === 'enable') {
    guard(plan.record.approvalDraft.enableDeadlineMs > now);
    core.assertUatTiming({stage:'enable', nowMs:now,
      callbackCutoffMs:plan.record.approvalDraft.callbackCutoffMs});
  }
}
async function reconcile(plan, store, observe, slot) {
  let status = 'INDETERMINATE';
  try {
    // No native return (including a SELECT inside its transaction) reaches here.
    const observation = data(await observe(plan, {stage:'after_dispatch'}));
    status = core.classifyUatObservation(plan, observation).state;
    const name = `${plan.phase}.${slot}.json`;
    const existing = store.read(name);
    if (existing === null) store.createExclusive(name, {status});
  } catch { status = 'INDETERMINATE'; }
  return {phase:plan.phase, status};
}

async function runUatOperation(plan, options = {}) {
  let phase = 'enable';
  try {
    // Predicate/classifier checks accept only actual core-issued capabilities.
    core.classifyUatObservation(plan, {});
    phase = plan.phase;
    const {store, callNative, observe, clock, verifyBindings} = options;
    guard(stores.has(store) && [callNative, observe, clock, verifyBindings].every(f => typeof f === 'function'));
    const binding = pick(plan.record.approvalDraft, BINDINGS);
    const existingBinding = store.read('binding.json');
    if (existingBinding !== null) guard(same(existingBinding, binding));
    const name = `${phase}.intent.json`, intent = store.read(name);
    if (intent !== null) {
      matchesIntent(plan, intent);
      guard(existingBinding !== null);
      // Consumed forever, even after independently verified rollback or expiry.
      // Historical plans can only enter this read-only reconciliation branch.
      return await reconcile(plan, store, observe, 'reconciliation');
    }
    guard(core.isAuthorizedUatPlan(plan));
    checkBoundary(plan, 'before_intent',
      await verifyBindings(plan, {stage:'before_intent'}), clock, store);
    const original = data(await observe(plan, {stage:'before_intent'}));
    guard(same(original, {...plan.record.observation, receipts:[]}));
    if (phase === 'disable') {
      const enable = restored(store.read('enable.intent.json'));
      guard(enable.phase === 'enable' && same(pick(enable.record.approvalDraft, BINDINGS), binding));
      guard(core.classifyUatObservation(enable, {...original, receipts:original.heads}).state === 'COMMITTED');
    }
    if (existingBinding === null) store.createExclusive('binding.json', binding);
    store.createExclusive(name, {record:plan.record, sourceSha256:plan.sourceSha256,
      payloadSha256:plan.payloadSha256, executionApproval:plan.executionApproval});
    // Intent file AND directory have synchronized before this final fresh guard.
    // Failure here consumes the phase slot but does not dispatch.
    checkBoundary(plan, 'before_dispatch',
      await verifyBindings(plan, {stage:'before_dispatch'}), clock, store);
    try {
      // Decode the existing strict native data envelope only after rejecting
      // accessors/custom objects. Never act on its contents or persist its data.
      // Even malformed success or exception is NOT commit/rollback authority.
      decode(data(await callNative(plan)));
    } catch { /* lost response remains unknown until independent observation */ }
    return await reconcile(plan, store, observe, 'result');
  } catch { return {phase, status:'BLOCKED'}; }
}
module.exports = {createUatStore, runUatOperation};
