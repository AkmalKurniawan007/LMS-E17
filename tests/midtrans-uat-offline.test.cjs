'use strict';
// Every fixture, callback and scratch directory here is FAKE. No real profile, credential,
// student asset, native SDK, database, provider, browser, network or vendor execution.
// The only child processes are the current Node binary with an explicitly scrubbed env.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const {spawnSync} = require('node:child_process');

const CLI = path.resolve(__dirname, '../scripts/midtrans-sandbox/uat-offline-cli.cjs');
const RUNBOOK = path.resolve(__dirname, '../scripts/midtrans-sandbox/UAT.md');
const FAKE_ROOT = '/home/akmal/.local/share/e17course/uat-fake-only/trial-b08a0e2a-8d4f-4d3d-8461-672df54b08ce';
const ROOT_VAR = 'E17_UAT_FAKE_TMP_ROOT';
const SCRUBBED = {PATH:'/usr/bin:/bin', HOME:'/nonexistent', XDG_RUNTIME_DIR:'/nonexistent'};

const FS_NAMES = ['openSync','open','readFileSync','readFile','writeFileSync','writeFile','appendFileSync',
  'mkdirSync','mkdir','mkdtempSync','mkdtemp','readdirSync','readdir','opendirSync','statSync','lstatSync',
  'fstatSync','fstat','accessSync','realpathSync','realpath','createReadStream','createWriteStream','unlinkSync',
  'renameSync','copyFileSync','fsyncSync','writeSync','readSync','closeSync','chmodSync','rmSync','rmdirSync',
  'existsSync','truncateSync','linkSync','symlinkSync','readlinkSync','utimesSync','statfsSync'];
const FORBIDDEN = ['child_process','net','tls','http','https','http2','dgram','dns','cluster','worker_threads',
  'midtrans-client','pg','node-fetch','axios','undici','playwright','puppeteer','@supabase','@modelcontextprotocol'];
const forbidden = request => FORBIDDEN.some(prefix =>
  request === prefix || request === `node:${prefix}` || request.startsWith(`${prefix}/`));

// Counting wrappers: they call through unchanged, so a nonzero count is real attempted IO.
// The recorded first argument lets a test separate the harness module loader's own read of
// this CLI file from any IO the module performs by itself.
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
function trapEnv() {
  const reads = [];
  const env = new Proxy(Object.create(null), {
    get(_, key) { if (typeof key === 'string') reads.push(key); throw Error('FAKE_ENV_TRAP'); },
    has() { throw Error('FAKE_ENV_TRAP'); },
    ownKeys() { throw Error('FAKE_ENV_TRAP'); },
    getOwnPropertyDescriptor() { throw Error('FAKE_ENV_TRAP'); }
  });
  return {env, reads};
}
// Global `fetch`/`WebSocket` are undici-backed and never pass through `Module._load`, so the
// module trap above cannot see them. These wrappers record the attempt and throw a loud sentinel
// instead of forwarding, so a nonzero attempt count is real attempted network IO. Globals absent
// on this Node (for example `EventSource` here) are skipped rather than fabricated.
function trapNetwork() {
  const attempts = [], originals = new Map();
  const describe = first => typeof first === 'string' ? first : first === undefined ? null : typeof first;
  for (const name of ['fetch', 'WebSocket', 'EventSource']) {
    const original = globalThis[name];
    if (typeof original !== 'function') continue;
    originals.set(name, original);
    globalThis[name] = new Proxy(original, {
      apply(_target, _self, args) { attempts.push({name, target:describe(args[0])}); throw Error('FAKE_NETWORK_TRAP'); },
      construct(_target, args) { attempts.push({name, target:describe(args[0])}); throw Error('FAKE_NETWORK_TRAP'); }
    });
  }
  return {attempts, restore() { for (const [name, original] of originals) globalThis[name] = original; }};
}
function capture() {
  const out = [], err = [];
  return {out, err, options: extra => ({out:s => out.push(s), err:s => err.push(s), ...extra})};
}
function listing() { return fs.readdirSync(FAKE_ROOT).map(name => String(name)).sort(); }
function child(args, extraEnv = {}) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    encoding:'utf8', timeout:120000, stdio:['ignore', 'pipe', 'pipe'], env:{...SCRUBBED, ...extraEnv}
  });
  if (result.error) throw result.error;
  return {status:result.status, stdout:result.stdout || '', stderr:result.stderr || '',
    all:`${result.stdout || ''}${result.stderr || ''}`};
}

test('offline_import_and_help_are_inert', async () => {
  assert.ok(fs.statSync(FAKE_ROOT).isDirectory());
  const before = listing();
  const nativeFetch = globalThis.fetch, nativeWebSocket = globalThis.WebSocket;
  const loads = trapLoads(), io = countFs(), environment = trapEnv(), network = trapNetwork();
  try {
    // The inert paths must not reach the undici-backed globals; the trap throws a visible
    // FAKE_NETWORK_TRAP sentinel on any attempt, so a zero count is real evidence, not a mock.
    assert.notStrictEqual(globalThis.fetch, nativeFetch, 'global fetch is not trapped');
    assert.notStrictEqual(globalThis.WebSocket, nativeWebSocket, 'global WebSocket is not trapped');
    // Trap teeth: an attempt must be recorded and must throw the sentinel, then be cleared.
    assert.throws(() => globalThis.fetch('https://example.invalid/fake'), /FAKE_NETWORK_TRAP/);
    assert.throws(() => new globalThis.WebSocket('wss://example.invalid/fake'), /FAKE_NETWORK_TRAP/);
    assert.equal(network.attempts.length, 2, 'network trap did not record the probe attempts');
    network.attempts.length = 0;
    delete require.cache[CLI];
    const cli = require(CLI);
    assert.deepEqual(Object.keys(cli), ['runOfflineCli']);
    assert.equal(typeof cli.runOfflineCli, 'function');
    // The CommonJS loader itself reads this one file; nothing else may be touched.
    const loaderIO = io.hits.filter(hit => !(['realpathSync', 'readFileSync'].includes(hit.name)
      && hit.target === CLI));
    assert.deepEqual(loaderIO, [], `import performed filesystem IO: ${JSON.stringify(loaderIO)}`);
    assert.ok(io.hits.every(hit => hit.target === null || hit.target === CLI));
    io.hits.length = 0;

    const help = capture();
    assert.equal(await cli.runOfflineCli(['help'], help.options({env:environment.env})), 0);
    const noArgs = capture();
    assert.equal(await cli.runOfflineCli([], noArgs.options({env:environment.env})), 0);
    for (const run of [help, noArgs]) {
      assert.deepEqual(run.err, []);
      const text = run.out.join('\n');
      assert.match(text, /OFFLINE ONLY/);
      assert.match(text, /NOT EXECUTION APPROVAL/);
      assert.match(text, /demo/);
      assert.doesNotMatch(text, /[a-f0-9]{64}/);
      assert.doesNotMatch(text, /\/home\//);
    }
    assert.deepEqual(environment.reads, [], `inert path read environment: ${environment.reads.join(',')}`);
    assert.deepEqual(io.hits, [], `inert path performed filesystem IO: ${JSON.stringify(io.hits)}`);
    assert.deepEqual(loads.loaded.filter(forbidden), [], 'import loaded a forbidden module');
    assert.deepEqual(network.attempts, [],
      `inert path attempted network IO: ${JSON.stringify(network.attempts)}`);
  } finally {
    io.restore();
    loads.restore();
    network.restore();
  }
  // No trap state may leak past teardown.
  assert.strictEqual(globalThis.fetch, nativeFetch, 'fetch trap leaked past teardown');
  assert.strictEqual(globalThis.WebSocket, nativeWebSocket, 'WebSocket trap leaked past teardown');
  // The single environment read site must sit behind complete demo argument validation.
  const source = fs.readFileSync(CLI, 'utf8');
  assert.equal((source.match(/process\.env/g) || []).length, 1);
  assert.match(source, /io\.env === undefined \? process\.env/);
  assert.doesNotMatch(source, /process\.env\[/);
  assert.doesNotMatch(source, /child_process|require\('node:http|require\('node:https|require\('node:net/);
  assert.deepEqual(listing(), before, 'inert paths created or removed entries');

  // Same inertness from a scrubbed child process, with a foreign root variable supplied.
  const helpChild = child(['help'], {[ROOT_VAR]:'/tmp/foreign-SENTINEL-root'});
  assert.equal(helpChild.status, 0, helpChild.stderr);
  assert.match(helpChild.stdout, /OFFLINE ONLY/);
  assert.doesNotMatch(helpChild.all, /SENTINEL|\/tmp\/foreign/);
  assert.deepEqual(listing(), before);
  assert.ok(fs.statSync(RUNBOOK).isFile());
});

test('demo_uses_fake_only_and_no_identifiers', async () => {
  assert.ok(fs.statSync(RUNBOOK).isFile());
  const before = new Set(fs.readdirSync(FAKE_ROOT));
  const lines = capture();
  const {runOfflineCli} = require(CLI);
  const network = trapNetwork();
  let code;
  try {
    code = await runOfflineCli(['demo'], lines.options({env:{[ROOT_VAR]:FAKE_ROOT}}));
  } finally { network.restore(); }
  assert.equal(code, 0, lines.err.join('\n'));
  assert.deepEqual(network.attempts, [],
    `demo attempted network IO: ${JSON.stringify(network.attempts)}`);
  assert.deepEqual(lines.err, []);
  const text = lines.out.join('\n');
  // The emitted receipt id is `FAKE_offline_execution`; this pattern has teeth on that literal.
  for (const leak of [/[a-f0-9]{64}/, /00000000-0000-4000-8000-/, /qkvjkcakxwiwmevgrgku/,
    /midtrans-sandbox-v2:/, /execute_sql/, /BEGIN;/, /FAKE_MERCHANT/, /FAKE_native_actor/,
    /FAKE_offline_execution/, /\/home\//, /SENTINEL/i, /\bat \S+uat-offline-cli\.cjs/]) {
    assert.doesNotMatch(text, leak, `public demo output leaked ${leak}`);
  }
  const report = JSON.parse(text);
  assert.equal(report.status, 'OFFLINE_DEMO_COMPLETE');
  assert.match(report.notice, /FAKE_ONLY/);
  assert.match(report.notice, /NOT EXECUTION APPROVAL/);
  assert.equal(report.phases.length, 3);
  const commit = report.phases.find(phase => phase.scenario === 'fake-commit');
  const notCommit = report.phases.find(phase => phase.scenario === 'fake-success-not-commit');
  const native = report.phases.find(phase => phase.scenario === 'fake-native-error');
  assert.ok(commit && notCommit && native);
  assert.equal(commit.status, 'COMMITTED');
  assert.equal(commit.nativeCallbacks, 1, 'durable one-shot slot must not replay the fake callback');
  assert.equal(commit.replayStatus, 'COMMITTED');
  assert.equal(notCommit.status, 'INDETERMINATE', 'a returned native success is not commit proof');
  assert.equal(notCommit.nativeCallbacks, 1);
  assert.equal(native.status, 'INDETERMINATE');
  assert.equal(native.nativeCallbacks, 1);
  assert.equal(report.counters.nativeCallbacks, 3);

  // Both scenarios must be the real accepted runner over its checked store, in new 0700 children.
  // Accepted design: `demo` intentionally allocates >=3 NEW 0700 children before this diff
  // baseline is taken, so `created.length >= 3` is expected, not a leak or reuse.
  const created = fs.readdirSync(FAKE_ROOT).filter(name => !before.has(name)).sort();
  assert.ok(created.length >= 3, 'demo did not allocate new fake scratch children');
  const expected = ['binding.json', 'enable.intent.json', 'enable.result.json'];
  for (const name of created) {
    const full = path.join(FAKE_ROOT, name);
    const stat = fs.statSync(full);
    assert.ok(stat.isDirectory());
    assert.equal(stat.mode & 0o777, 0o700);
    const files = fs.readdirSync(full).sort();
    for (const wanted of expected) assert.ok(files.includes(wanted), `${name} lacks ${wanted}`);
    for (const file of files) assert.equal(fs.statSync(path.join(full, file)).mode & 0o777, 0o600);
  }
  const kept = fs.readdirSync(FAKE_ROOT);
  for (const name of before) assert.ok(kept.includes(name), 'pre-existing fake journal entry removed');
});

test('live_modes_rejected_before_any_io', async () => {
  const before = listing();
  const {runOfflineCli} = require(CLI);
  const cases = [
    ['demo', '--root=/tmp/x'], ['demo', FAKE_ROOT], ['demo', 'extra'], ['demo', `${ROOT_VAR}=${FAKE_ROOT}`],
    ['enable'], ['disable'], ['apply'], ['run'], ['execute'], ['simulate'], ['payment'], ['help', 'demo'],
    ['--live'], ['--help'], ['-h'], [''], ['DEMO'], ['Help'], [null], [1], [{demo:true}], [[]]
  ];
  for (const args of cases) {
    const environment = trapEnv(), io = countFs(), loads = trapLoads(), network = trapNetwork();
    const run = capture();
    let code;
    try {
      code = await runOfflineCli(args, run.options({env:environment.env}));
    } finally {
      io.restore();
      loads.restore();
      network.restore();
    }
    assert.equal(code, 1, `arguments ${JSON.stringify(args)} were accepted`);
    assert.deepEqual(io.hits, [], `arguments ${JSON.stringify(args)} performed filesystem IO`);
    assert.deepEqual(network.attempts, [],
      `arguments ${JSON.stringify(args)} attempted network IO`);
    assert.deepEqual(environment.reads, [], `arguments ${JSON.stringify(args)} read environment`);
    assert.deepEqual(run.out, [], `arguments ${JSON.stringify(args)} produced public stdout`);
    assert.match(run.err.join('\n'), /OFFLINE_ARGUMENT_REJECTED/);
    assert.doesNotMatch(run.err.join('\n'), /FAKE_ROOT|E17_UAT|\/home\/|FAKE_MERCHANT/);
  }
  for (const args of [undefined, null, 'demo', 7, {0:'demo', length:1}]) {
    const run = capture();
    assert.equal(await runOfflineCli(args, run.options({env:{}})), 1, `non-array ${String(args)} accepted`);
    assert.match(run.err.join('\n'), /OFFLINE_ARGUMENT_REJECTED/);
  }
  // Missing or foreign scratch rejects generically, without filesystem access or echoes.
  for (const env of [{}, {[ROOT_VAR]:'/tmp/foreign'}, {[ROOT_VAR]:`${FAKE_ROOT}/nested`},
    {[ROOT_VAR]:FAKE_ROOT.toUpperCase()}, {[ROOT_VAR]:`${FAKE_ROOT}/`}]) {
    const io = countFs();
    const run = capture();
    let code;
    try {
      code = await runOfflineCli(['demo'], run.options({env}));
    } finally { io.restore(); }
    assert.equal(code, 1);
    assert.deepEqual(io.hits, [], 'foreign scratch caused filesystem access');
    assert.match(run.err.join('\n'), /OFFLINE_FAKE_ROOT_REJECTED/);
    assert.doesNotMatch(run.err.join('\n'), /foreign|\/tmp\/|\/home\//);
  }
  assert.deepEqual(listing(), before, 'rejected modes created or removed entries');
});

test('native_error_sentinel_never_leaks', async () => {
  assert.ok(fs.statSync(RUNBOOK).isFile());
  const {runOfflineCli} = require(CLI);
  const run = capture();
  assert.equal(await runOfflineCli(['demo'], run.options({env:{[ROOT_VAR]:FAKE_ROOT}})), 0);
  const local = `${run.out.join('\n')}${run.err.join('\n')}`;
  assert.match(local, /OFFLINE_DEMO_COMPLETE/);
  assert.match(local, /INDETERMINATE/);
  assert.doesNotMatch(local, /SENTINEL/i);
  assert.doesNotMatch(local, /FAKE_NATIVE_SENTINEL/);
  assert.doesNotMatch(local, /\bError\b|\bat \S+:/);

  const good = child(['demo'], {[ROOT_VAR]:FAKE_ROOT});
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /OFFLINE_DEMO_COMPLETE/);
  assert.match(good.stdout, /INDETERMINATE/);
  assert.equal(good.stderr, '');
  assert.doesNotMatch(good.all, /SENTINEL/i);
  assert.doesNotMatch(good.all, /FAKE_NATIVE_SENTINEL/);
  assert.doesNotMatch(good.all, /\bat \S+:|Error:/);
  const parsed = JSON.parse(good.stdout.trim());
  const native = parsed.phases.find(phase => phase.scenario === 'fake-native-error');
  assert.equal(native.status, 'INDETERMINATE');
  assert.equal(native.nativeCallbacks, 1);

  const bad = child(['demo'], {[ROOT_VAR]:'/tmp/SENTINEL-parallel-root'});
  assert.equal(bad.status, 1);
  assert.match(bad.all, /OFFLINE_FAKE_ROOT_REJECTED/);
  assert.doesNotMatch(bad.all, /SENTINEL|\/tmp\/|\/home\//);
  const missing = child(['demo']);
  assert.equal(missing.status, 1);
  assert.match(missing.all, /OFFLINE_FAKE_ROOT_REJECTED/);
  const invalid = child(['enable', '--live'], {[ROOT_VAR]:FAKE_ROOT});
  assert.equal(invalid.status, 1);
  assert.match(invalid.all, /OFFLINE_ARGUMENT_REJECTED/);
});
