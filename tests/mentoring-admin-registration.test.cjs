// Execute the real TSX and its event/effect handlers offline, with a small hook
// harness and a mocked Supabase boundary (no DOM, real session, or browser).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const React = require('react');
const ts = require('typescript');

const first = '20000000-0000-0000-0000-000000000001';
const second = '20000000-0000-0000-0000-000000000002';
const source = join(__dirname, '../src/app/(lms)/(dashboard)/admin/batches/[batchId]/mentoring-registration.tsx');
const view = (overrides = {}) => ({ data: {
  code: 'ok', configured_open: false, effective_open: false, capacity: null, readiness: 'ready', ...overrides,
}, error: null });
const opened = view({ configured_open: true, effective_open: true, capacity: 5 });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise(res => { resolve = res; });
  return { promise, resolve };
};

function harness(...responses) {
  const calls = [];
  const hooks = [];
  const effects = [];
  let cursor = 0;
  const mockReact = { ...React,
    useState(initial) {
      const slot = hooks[cursor++] ?? (hooks[cursor - 1] = { value: typeof initial === 'function' ? initial() : initial });
      return [slot.value, value => { slot.value = typeof value === 'function' ? value(slot.value) : value; }];
    },
    useId: () => `field-${cursor++}`,
    useRef: initial => hooks[cursor++] ?? (hooks[cursor - 1] = { current: initial }),
    useCallback(callback, deps) {
      const index = cursor++;
      if (!hooks[index] || deps.some((dep, i) => dep !== hooks[index].deps[i])) hooks[index] = { callback, deps };
      return hooks[index].callback;
    },
    useEffect(effect, deps) {
      const index = cursor++;
      const old = hooks[index];
      if (!old || deps.some((value, i) => value !== old.deps[i])) {
        effects.push(() => {
          old?.cleanup?.();
          hooks[index] = { deps, cleanup: effect() };
        });
      }
    },
  };
  const rpc = async (name, args) => {
    calls.push([name, args]);
    assert.ok(responses.length, `Unexpected RPC: ${name}`);
    return responses.shift();
  };
  const mocks = {
    react: mockReact,
    '@/utils/supabase/client': { createClient: () => ({ rpc }) },
    '@/components/ui/button': { Button: 'button' },
    '@/components/ui/input': { Input: 'input' },
  };
  const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    assert.ok(Object.hasOwn(mocks, name), `Unexpected import: ${name}`);
    return mocks[name];
  }, mod, mod.exports);
  return { calls, render(batchId = first) {
    cursor = 0;
    const tree = mod.exports.default({ batchId });
    for (const effect of effects.splice(0)) effect();
    return tree;
  } };
}

const nodes = tree => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(nodes) : [tree, ...nodes(tree.props.children)];
const text = tree => tree == null || typeof tree === 'boolean' ? '' : Array.isArray(tree)
  ? tree.map(text).join('') : typeof tree === 'object' ? text(tree.props.children) : String(tree);
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && text(node) === label);
const field = tree => nodes(tree).find(node => node.type === 'input');
const typeCapacity = (tree, value) => field(tree).props.onChange({ target: { value } });

test('legacy reads as draft and a positive whole capacity is required before calling open', async () => {
  const h = harness(view());
  h.render();
  await tick();
  const tree = h.render();
  assert.match(text(tree), /Belum diatur/);
  assert.ok(nodes(tree).some(node => node.type === 'label' && node.props.htmlFor === field(tree).props.id));
  assert.equal(button(tree, 'Tutup Pendaftaran').props.disabled, true);
  typeCapacity(tree, '1.5');
  await button(h.render(), 'Buka Pendaftaran').props.onClick();
  assert.match(text(h.render()), /bilangan bulat positif/i);
  assert.deepEqual(h.calls, [['get_mentoring_batch_registration_v1', { p_batch_id: first }]]);
});

test('missing schedule from DB is explained without success', async () => {
  const h = harness(view({ readiness: 'session_count' }), { data: { code: 'session_count' }, error: null });
  h.render();
  await tick();
  assert.match(text(h.render()), /empat sesi online/i);
  typeCapacity(h.render(), '5');
  await button(h.render(), 'Buka Pendaftaran').props.onClick();
  const tree = h.render();
  assert.ok(nodes(tree).some(node => node.props.role === 'alert' && /empat sesi online/i.test(text(node))));
  assert.doesNotMatch(text(tree), /berhasil/i);
});

test('only confirmed open and close show success; close ignores the draft input', async () => {
  const h = harness(view({ capacity: 3 }), opened, view({ capacity: 5 }));
  h.render();
  await tick();
  assert.match(text(h.render()), /Status: Ditutup/);
  typeCapacity(h.render(), '5');
  await button(h.render(), 'Buka Pendaftaran').props.onClick();
  let tree = h.render();
  assert.match(text(tree), /Status: Terbuka/);
  assert.match(text(tree), /berhasil dibuka/);
  assert.equal(field(tree).props.value, '5');
  await button(tree, 'Tutup Pendaftaran').props.onClick();
  tree = h.render();
  assert.match(text(tree), /Status: Ditutup/);
  assert.match(text(tree), /berhasil ditutup/);
  assert.equal(field(tree).props.value, '5');
  assert.deepEqual(h.calls.slice(1), [
    ['set_mentoring_batch_registration_v1', { p_batch_id: first, p_open: true, p_capacity: 5 }],
    ['set_mentoring_batch_registration_v1', { p_batch_id: first, p_open: false, p_capacity: null }],
  ]);
});

test('unavailable RPC and failed write discard data, error details and any success', async () => {
  const failed = { ...opened, error: { message: 'PRIVATE POSTGREST ERROR', code: 'PGRST202' } };
  const h = harness(failed, view(), failed);
  h.render();
  await tick();
  let tree = h.render();
  assert.match(text(tree), /tidak tersedia/i);
  assert.equal(button(tree, 'Buka Pendaftaran').props.disabled, true);
  await button(tree, 'Periksa Ulang').props.onClick();
  typeCapacity(h.render(), '5');
  await button(h.render(), 'Buka Pendaftaran').props.onClick();
  tree = h.render();
  assert.match(text(tree), /tidak tersedia/i);
  assert.doesNotMatch(text(tree), /berhasil|Status: Terbuka|PRIVATE/);
  assert.equal(button(tree, 'Tutup Pendaftaran').props.disabled, true);
});

test('a lagging mutation for another batch cannot enable controls or publish success', async () => {
  const old = deferred();
  const h = harness(view(), old.promise, view());
  h.render();
  await tick();
  typeCapacity(h.render(), '5');
  const open = button(h.render(), 'Buka Pendaftaran');
  const pending = open.props.onClick();
  await open.props.onClick(); // second event before the next render
  assert.equal(h.calls.length, 2);
  assert.equal(button(h.render(second), 'Buka Pendaftaran').props.disabled, true);
  await tick();
  old.resolve(opened);
  await pending;
  assert.match(text(h.render(second)), /Belum diatur/);
  assert.doesNotMatch(text(h.render(second)), /berhasil|Status: Terbuka/);
  assert.deepEqual(h.calls[2], ['get_mentoring_batch_registration_v1', { p_batch_id: second }]);
});

test('a late read never overwrites the current batch', async () => {
  const old = deferred();
  const h = harness(old.promise, view({ capacity: 3 }));
  h.render();
  h.render(second);
  await tick();
  old.resolve(opened);
  await tick();
  assert.match(text(h.render(second)), /Status: Ditutup/);
  assert.equal(field(h.render(second)).props.value, '3');
});

test('readiness lost after an open still permits explicit close, without saying it was open', async () => {
  const h = harness(view({ capacity: 5, configured_open: true, readiness: 'cutoff_passed' }), view({ capacity: 5, readiness: 'cutoff_passed' }));
  h.render();
  await tick();
  const tree = h.render();
  assert.match(text(tree), /Tidak menerima pendaftaran/);
  assert.match(text(tree), /pukul 00\.00 pada tanggal mulai batch \(zona waktu batch\)/i);
  assert.doesNotMatch(text(tree), /Status: Terbuka/);
  assert.equal(button(tree, 'Tutup Pendaftaran').props.disabled, false);
  await button(tree, 'Tutup Pendaftaran').props.onClick();
  assert.match(text(h.render()), /berhasil ditutup/);
});
