/**
 * tests/admin-order-confirmation-ui.test.cjs
 * Comprehensive Offline Closed VM Headless React Tests for LMS OrderModal & Page UI (M1)
 *
 * Runs using Node.js built-in `node:test` and `node:assert/strict`.
 * Validates actual component closures, event dispatch, terminal locks, and review banners
 * inside an isolated Node.js vm context without real browser or live network.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = process.cwd();
const UI_PATH = 'src/app/(lms)/(dashboard)/admin/marketing/orders/page.tsx';
const ALLOWED_MODULES = [
  UI_PATH,
  'src/lib/checkout-confirmation.ts',
];

const ORDER_ID = '11111111-1111-4111-a111-111111111111';
const BUYER_ID = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const PROGRAM_ID = 'prog-web-dev';

// Closed VM module loader with strict allowlist
function createVmLoader(mocks, extraGlobals = {}) {
  const cache = {};
  function load(file, suffix = '') {
    assert.ok(ALLOWED_MODULES.includes(file), `Forbidden application module import: ${file}`);
    if (cache[file]) return cache[file];
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8') + suffix;
    const output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      }
    }).outputText;

    const module = { exports: {} };
    cache[file] = module.exports;

    const req = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name === '@/lib/checkout-confirmation') {
        return load('src/lib/checkout-confirmation.ts');
      }
      throw new Error(`STRICT POLICY VIOLATION: Blocked import '${name}'`);
    };

    vm.runInNewContext(
      output,
      {
        module,
        exports: module.exports,
        require: req,
        console: { error() {}, warn() {}, log() {} },
        Date,
        ...extraGlobals,
      },
      { filename: file, timeout: 3000 }
    );

    cache[file] = module.exports;
    return module.exports;
  }
  return load;
}

function createUiHarness(opts = {}) {
  let values = [];
  let ix = 0;
  let dirty = false;
  let tree = null;
  let closed = false;
  let refreshed = false;
  let refreshThrows = opts.refreshThrows || null;
  let calls = 0;
  const dispatchedArgs = [];

  const R = {
    createElement(type, props, ...children) {
      const p = { ...(props || {}) };
      if (children.length === 1) p.children = children[0];
      else if (children.length > 1) p.children = children;
      return { type, props: p };
    },
    useState(initial) {
      const i = ix++;
      if (!(i in values)) {
        values[i] = typeof initial === 'function' ? initial() : initial;
      }
      return [
        values[i],
        (v) => {
          values[i] = typeof v === 'function' ? v(values[i]) : v;
          dirty = true;
        }
      ];
    },
    useRef(initial) {
      const i = ix++;
      return values[i] || (values[i] = { current: initial });
    },
    useMemo(fn) {
      ix++;
      return fn();
    },
    useEffect() {
      ix++;
    },
    useCallback(fn) {
      ix++;
      return fn;
    }
  };

  const order = {
    id: ORDER_ID,
    user_id: BUYER_ID,
    program_id: PROGRAM_ID,
    program_name: 'Fullstack Dev',
    tier_type: opts.tier || 'junior',
    tier_label: 'Self Paced',
    status: opts.orderStatus || 'pending',
    admin_notes: null,
    video_access: [],
    amount: 100000,
    payment_method: 'manual_transfer',
    users: { full_name: 'Siswa Satu', email: 'siswa@test.com' },
  };

  const load = createVmLoader({
    react: R,
    'lucide-react': new Proxy({}, { get: (_, n) => String(n) }),
    '@/components/ui/button': { Button: 'button' },
    '../actions': {
      confirmCheckoutOrder: async (...args) => {
        calls++;
        dispatchedArgs.push(args);
        if (opts.confirmThrows) throw opts.confirmThrows;
        if (typeof opts.confirmReceipt === 'function') return opts.confirmReceipt(...args);
        return opts.confirmReceipt !== undefined
          ? opts.confirmReceipt
          : { success: true, outcome: 'confirmed', orderId: ORDER_ID, status: args[4] || 'confirmed' };
      },
      updateOrderStatus: async () => ({ success: true }),
      getPaymentProofUrl: async () => null,
      getProgramBatches: async () => ({ success: true, batches: [{ id: 'b1', name: 'Batch 1' }] }),
    }
  });

  const loadedModule = load(UI_PATH, '\n;module.exports.__modal = OrderModal; module.exports.__status_map = STATUS_MAP;');
  const ModalComponent = loadedModule.__modal;
  const statusMap = loadedModule.__status_map;

  let reviewReported = null;

  function render() {
    ix = 0;
    dirty = false;
    tree = ModalComponent({
      order,
      initialReviewWarning: opts.initialReviewWarning,
      initialInFlight: opts.initialInFlight,
      onSetReviewWarning: (oId, w) => { reviewReported = { oId, w }; },
      onSetInFlight: (oId, inf) => {},
      onClose: () => { closed = true; },
      onRefresh: async () => {
        refreshed = true;
        if (refreshThrows) throw refreshThrows;
      }
    });
  }

  function nodes(pred) {
    const found = [];
    function walk(n) {
      if (Array.isArray(n)) return n.forEach(walk);
      if (n && typeof n === 'object') {
        if (pred(n)) found.push(n);
        walk(n.props?.children);
      }
    }
    walk(tree);
    return found;
  }

  function txt(n) {
    if (Array.isArray(n)) return n.map(txt).join(' ');
    if (n && typeof n === 'object') return txt(n.props?.children);
    return n == null ? '' : String(n);
  }

  function saveBtn() {
    return nodes(n => n.type === 'button' && txt(n).includes('Simpan Status'))[0];
  }

  render();

  return {
    render,
    get handler() {
      return saveBtn()?.props.onClick;
    },
    async selectStatus(val) {
      const select = nodes(n => n.type === 'select')[0];
      select.props.onChange({ target: { value: val } });
      render();
    },
    async setExpiryInput(val) {
      const input = nodes(n => n.type === 'input' && n.props.type === 'date')[0];
      input.props.onChange({ target: { value: val } });
      render();
    },
    async clickSave() {
      const btn = saveBtn();
      assert.ok(btn, 'Simpan Status button must be present to click');
      await btn.props.onClick();
      if (dirty) render();
    },
    async clickRefresh() {
      const btn = nodes(n => n.type === 'button' && txt(n).includes('Muat Ulang Data'))[0];
      assert.ok(btn, 'Muat Ulang Data button must be present');
      await btn.props.onClick();
      if (dirty) render();
    },
    async clickClose() {
      const btn = nodes(n => n.type === 'button' && (txt(n).includes('Tutup') || txt(n).includes('Batal')))[0];
      assert.ok(btn, 'Close/Cancel button must be present');
      btn.props.onClick();
    },
    clickBackdrop() {
      const backdrop = nodes(n => n.type === 'div' && n.props.className && n.props.className.includes('backdrop-blur-sm'))[0];
      assert.ok(backdrop, 'Backdrop div must exist');
      backdrop.props.onClick();
    },
    get closed() { return closed; },
    get refreshed() { return refreshed; },
    get calls() { return calls; },
    get locked() { return !saveBtn(); },
    get reviewReported() { return reviewReported; },
    text: () => txt(tree),
    statusMap,
  };
}

// ====================================================================
// TEST SUITES
// ====================================================================

test('SUITE 1: Next.js Entrypoint Export Integrity & STATUS_MAP', async (t) => {
  await t.test('1.1 page.tsx does not leak test-only named exports to production Next.js router', () => {
    const rawSource = fs.readFileSync(path.join(ROOT, UI_PATH), 'utf8');
    assert.doesNotMatch(rawSource, /export\s+(?:const\s+STATUS_MAP|function\s+OrderModal)/);
    assert.match(rawSource, /export\s+default\s+function\s+AdminOrdersPage/);
  });

  await t.test('1.2 STATUS_MAP has rejected status defined', () => {
    const h = createUiHarness();
    assert.ok(h.statusMap.rejected);
    assert.strictEqual(h.statusMap.rejected.label, 'Ditolak');
  });
});

test('SUITE 2: Positive Confirmation Modal Dismissal & Warning Surface', async (t) => {
  await t.test('2.1 Positive complete UI receipt triggers onRefresh and closes modal', async () => {
    const h = createUiHarness({
      confirmReceipt: { success: true, outcome: 'confirmed', orderId: ORDER_ID, status: 'confirmed' }
    });
    await h.selectStatus('confirmed');
    await h.clickSave();
    assert.strictEqual(h.closed, true);
    assert.strictEqual(h.refreshed, true);
    assert.strictEqual(h.calls, 1);
  });

  await t.test('2.2 Positive confirmation with server warning surfaces warning without payment failure', async () => {
    const warningText = 'Pembaruan tampilan cache gagal; silakan muat ulang halaman.';
    const h = createUiHarness({
      confirmReceipt: {
        success: true,
        outcome: 'confirmed',
        orderId: ORDER_ID,
        status: 'confirmed',
        warning: warningText,
      }
    });
    await h.selectStatus('confirmed');
    await h.clickSave();

    // Modal remains open in terminal locked state with warning surfaced
    assert.strictEqual(h.closed, false);
    assert.strictEqual(h.locked, true);
    assert.match(h.text(), new RegExp(warningText, 'i'));
    assert.doesNotMatch(h.text(), /gagal mengubah status|pembayaran gagal/i);

    // Read-only refresh available
    await h.clickRefresh();
    assert.strictEqual(h.refreshed, true);
  });
});

test('SUITE 3: Business Denial & Pre-flight Client Validation', async (t) => {
  await t.test('3.1 Business denial (not_started) keeps modal open and displays error', async () => {
    const h = createUiHarness({
      confirmReceipt: { success: false, outcome: 'not_started', error: 'Pesanan sudah diproses.' }
    });
    await h.selectStatus('confirmed');
    await h.clickSave();
    assert.strictEqual(h.closed, false, 'Modal must stay open on not_started denial');
    assert.strictEqual(h.locked, false, 'Action remains retryable');
    assert.match(h.text(), /Pesanan sudah diproses/i);
  });

  await t.test('3.2 Unchanged status and unsupported target statuses do not dispatch', async () => {
    const h = createUiHarness();
    // Unchanged status (remains pending)
    await h.clickSave();
    assert.strictEqual(h.calls, 0);
    assert.match(h.text(), /pilih status baru/i);

    // Unsupported target status 'refunded'
    await h.selectStatus('refunded');
    await h.clickSave();
    assert.strictEqual(h.calls, 0);
    assert.match(h.text(), /tidak didukung/i);
  });

  await t.test('3.3 Invalid calendar date (Feb 31) displays error without stuck spinner', async () => {
    const h = createUiHarness();
    await h.selectStatus('confirmed');
    await h.setExpiryInput('2026-02-31');
    await h.clickSave();
    assert.strictEqual(h.calls, 0);
    assert.match(h.text(), /kalender tidak valid/i);
    assert.strictEqual(h.locked, false, 'Simpan Status button is not locked or stuck in spinner');
  });
});

test('SUITE 4: Ambiguous Receipts & Review State Lock', async (t) => {
  const ambiguousReceipts = [
    ['null', null],
    ['empty', {}],
    ['legacy', { success: true }],
    ['missing identities', { success: true, outcome: 'confirmed' }],
    ['wrong order', { success: true, outcome: 'confirmed', orderId: 'wrong-id', status: 'confirmed' }],
    ['wrong status', { success: true, outcome: 'confirmed', orderId: ORDER_ID, status: 'paid' }], // target was confirmed
    ['contradictory', { success: true, outcome: 'not_started' }],
  ];

  for (const [label, receipt] of ambiguousReceipts) {
    await t.test(`4.1 Ambiguous UI receipt locks: ${label}`, async () => {
      const h = createUiHarness({ confirmReceipt: receipt });
      await h.selectStatus('confirmed');
      await h.clickSave();

      assert.strictEqual(h.closed, false, 'Modal must NOT close on ambiguous receipt');
      assert.strictEqual(h.locked, true, 'Mutation must be permanently locked');
      assert.match(h.text(), /jangan konfirmasi ulang/i);
    });
  }

  await t.test('4.2 Review-specific error always includes no reconfirm instruction', async () => {
    const h = createUiHarness({
      confirmReceipt: {
        success: false,
        outcome: 'requires_review',
        error: 'Verifikasi hak akses video gagal setelah konfirmasi.'
      }
    });
    await h.selectStatus('confirmed');
    await h.clickSave();

    assert.strictEqual(h.locked, true);
    assert.match(h.text(), /jangan konfirmasi ulang/i);

    // Manual refresh works
    await h.clickRefresh();
    assert.strictEqual(h.refreshed, true);

    // Close allowed
    await h.clickClose();
    assert.strictEqual(h.closed, true);
  });

  await t.test('4.3 Thrown exception after dispatch enters review warning state', async () => {
    const h = createUiHarness({ confirmThrows: new Error('Network timeout during dispatch') });
    await h.selectStatus('confirmed');
    await h.clickSave();

    assert.strictEqual(h.closed, false);
    assert.strictEqual(h.locked, true);
    assert.match(h.text(), /jangan konfirmasi ulang/i);
  });

  await t.test('4.4 onRefresh failure after confirmed success does NOT report payment failed', async () => {
    const h = createUiHarness({
      confirmReceipt: { success: true, outcome: 'confirmed', orderId: ORDER_ID, status: 'confirmed' },
      refreshThrows: new Error('Socket timeout')
    });
    await h.selectStatus('confirmed');
    await h.clickSave();

    assert.strictEqual(h.calls, 1);
    assert.strictEqual(h.closed, false);
    assert.match(h.text(), /Pembayaran sudah diproses; daftar gagal diperbarui/i);
    assert.doesNotMatch(h.text(), /Gagal mengubah status order/i);
  });
});

test('SUITE 5: Review Persistence, Stale Handler, & In-flight Closure Guard', async (t) => {
  await t.test('5.1 Synchronous double-click dispatches only ONE call', async () => {
    let callCount = 0;
    const h = createUiHarness({
      confirmReceipt: async () => {
        callCount++;
        await new Promise(r => setTimeout(r, 40));
        return { success: true, outcome: 'confirmed', orderId: ORDER_ID, status: 'confirmed' };
      }
    });
    await h.selectStatus('confirmed');

    const p1 = h.clickSave();
    const p2 = h.clickSave();
    await Promise.all([p1, p2]);

    assert.strictEqual(callCount, 1, 'Ref lock must immediately prevent duplicate dispatch');
  });

  await t.test('5.2 Stale save closure cannot redispatch after valid success', async () => {
    const h = createUiHarness({
      confirmReceipt: { success: true, outcome: 'confirmed', orderId: ORDER_ID, status: 'confirmed' }
    });
    await h.selectStatus('confirmed');
    const staleHandler = h.handler;
    await staleHandler();
    assert.strictEqual(h.calls, 1);
    // Call same closure second time
    await staleHandler();
    assert.strictEqual(h.calls, 1, 'Terminal ref lock must block stale closure call');
  });

  await t.test('5.3 Modal reopened with initialReviewWarning initializes in locked state', () => {
    const h = createUiHarness({
      initialReviewWarning: 'Hasil konfirmasi pesanan perlu pemeriksaan; jangan konfirmasi ulang.'
    });
    assert.strictEqual(h.locked, true, 'Reopened modal must be locked from memory');
    assert.match(h.text(), /jangan konfirmasi ulang/i);
  });

  await t.test('5.4 In-flight request blocks backdrop click from closing modal', async () => {
    let completeRpc;
    const rpcPromise = new Promise(r => { completeRpc = r; });
    const h = createUiHarness({
      confirmReceipt: async () => {
        await rpcPromise;
        return { success: true, outcome: 'confirmed', orderId: ORDER_ID, status: 'confirmed' };
      }
    });
    await h.selectStatus('confirmed');

    // Start in-flight request
    const savePromise = h.clickSave();

    // User attempts to click backdrop while request is in flight
    h.clickBackdrop();
    assert.strictEqual(h.closed, false, 'Modal must NOT close on backdrop click while request is in flight');

    // Settle request
    completeRpc();
    await savePromise;
    assert.strictEqual(h.closed, true);
  });
});
