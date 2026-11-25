// Offline execution of the real Server Action with an in-memory Supabase mock.
// No database, network, .env, or credentials; NOT PostgreSQL/RLS/REST runtime proof.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const PROGRAM = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OTHER_PROGRAM = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const BUYER = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const OTHER_BUYER = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const DEFAULT_ACCOUNT = '11111111-1111-4111-8111-111111111111';
let state;
const validInput = (extra = {}) => ({
  programId: PROGRAM, tierType: 'expert', paymentMethod: 'manual_transfer', notes: `Selected account: ${DEFAULT_ACCOUNT}`, ...extra,
});
function reset() {
  state = {
    user: { id: BUYER }, authError: null, adminCalls: 0, adminAuthOk: false,
    tiers: [{ id: 'tier-1', program_id: PROGRAM, tier_type: 'expert', label: 'Mentoring Plus',
      price: 800000, is_active: true, marketing_programs: { name: 'Program Sah', is_active: true } }],
    orders: [], paymentAccounts: [{ id: DEFAULT_ACCOUNT, is_active: true, method_type: 'bank_transfer' }], queries: [], writes: [], notifications: [], paths: [],
    catalogueError: null, historyError: null, pendingError: null, paymentAccountError: null, writeError: null,
    beforeUpdate: null,
  };
}
function query(table, client) {
  const filters = [];
  let operation = 'read';
  let payload;
  let sort;
  const valueAt = (row, column) => column.split('.').reduce((v, key) => {
    if (Array.isArray(v)) v = v[0];
    return v?.[key];
  }, row);
  const matches = row => filters.every(([kind, col, value]) => {
    const actual = valueAt(row, col);
    if (kind === 'in') return value.includes(actual);
    return actual === value;
  });
  async function execute() {
    state.queries.push({ table, client, operation, filters: structuredClone(filters), payload });
    if (table === 'marketing_program_tiers' && state.catalogueError) return { data: null, error: state.catalogueError };
    if (table === 'payment_accounts' && state.paymentAccountError) return { data: null, error: state.paymentAccountError };
    if (table === 'checkout_orders' && operation === 'read') {
      if (filters.some(([kind]) => kind === 'in') && state.historyError) return { data: null, error: state.historyError };
      if (filters.some(([, col, val]) => col === 'status' && val === 'pending') && state.pendingError) return { data: null, error: state.pendingError };
    }
    const rows = table === 'marketing_program_tiers'
      ? state.tiers
      : (table === 'payment_accounts' ? state.paymentAccounts : state.orders);
    if (operation !== 'read') {
      assert.equal(client, 'admin', 'session INSERT/UPDATE is intentionally denied in phase 4A');
      state.writes.push({ operation, table, payload: structuredClone(payload), filters: structuredClone(filters) });
      if (state.writeError) return { data: null, error: state.writeError };
      if (operation === 'insert') {
        const record = { id: 'new-order', payment_proof_url: null, ...payload };
        rows.push(record);
        return { data: [structuredClone(record)], error: null };
      }
      if (state.beforeUpdate) await state.beforeUpdate();
      const targets = rows.filter(matches);
      targets.forEach(row => Object.assign(row, payload));
      return { data: structuredClone(targets), error: null };
    }
    const data = structuredClone(rows.filter(matches));
    if (sort) data.sort((a, b) => String(b[sort] || '').localeCompare(String(a[sort] || '')));
    return { data, error: null };
  }
  const chain = {
    select() { return chain; },
    eq(col, val) { filters.push(['eq', col, val]); return chain; },
    is(col, val) { filters.push(['is', col, val]); return chain; },
    in(col, val) { filters.push(['in', col, val]); return chain; },
    order(col) { sort = col; return chain; },
    insert(data) { operation = 'insert'; payload = data; return chain; },
    update(data) { operation = 'update'; payload = data; return chain; },
    async single() {
      const result = await execute();
      return { data: result.data?.length === 1 ? result.data[0] : null,
        error: result.error || (result.data?.length === 1 ? null : { message: 'Expected one row' }) };
    },
    async maybeSingle() {
      const result = await execute();
      return { data: result.data?.[0] || null, error: result.error };
    },
    then(resolve, reject) { return execute().then(resolve, reject); },
  };
  return chain;
}
function client(kind) {
  return {
    auth: { getUser: async () => ({ data: { user: state.user }, error: state.authError }) },
    from: table => {
      assert.ok(['marketing_program_tiers', 'checkout_orders', 'payment_accounts'].includes(table), `Unexpected table ${table}`);
      return query(table, kind);
    },
  };
}
const filename = path.resolve(__dirname, '../src/app/(lms)/(dashboard)/admin/marketing/actions.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true,
});
assert.equal((compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
const actionModule = new Module(filename, module);
actionModule.filename = filename;
actionModule.paths = module.paths;
actionModule.require = name => {
  if (name === 'next/cache') return { revalidatePath: p => state.paths.push(p) };
  if (name === '@/utils/supabase/server') return { createClient: async () => client('session') };
  if (name === '@/utils/supabase/admin') return { createAdminClient: () => { state.adminCalls++; return client('admin'); } };
  if (name === '@/lib/access-tier') return { TIER_RANK: { junior: 1, expert: 2, complete: 3, bootcamp: 4 } };
  if (name === '@/lib/sensitive-read-auth.server') return {
    // Canonical authority is separately exercised via the actual helper in UI
    // integration regressions; retain this suite's explicit synthetic admin port.
    verifyAdminSensitiveRead: async () => state.adminAuthOk === true && state.authError === null && state.user
      ? { ok: true, user: state.user, userId: state.user.id, sessionClient: client('session'), role: 'admin' }
      : { ok: false, error: 'Forbidden' },
  };
  if (name === '@/utils/marketing-admin-auth') return {
    verifyMarketingAdmin: async () => ({ ok: state.adminAuthOk ?? false, user: state.user, error: 'Forbidden' }),
  };
  if (name === '@/lib/notifications.server') return {
    sendInAppNotification: async data => state.notifications.push(data), notifyAdmins: async () => {},
  };
  throw new Error(`Unexpected import ${name}; no real modules/network allowed`);
};
actionModule._compile(compiled.outputText, filename);
const { createCheckoutOrder, updateOrderStatus } = actionModule.exports;
beforeEach(reset);

for (const condition of ['anonymous', 'auth-error-with-user']) {
  test(`reject ${condition} before any elevated client or query`, async () => {
    if (condition === 'anonymous') state.user = null;
    else state.authError = { message: 'Invalid session' };
    assert.equal((await createCheckoutOrder(validInput())).success, false);
    assert.equal(state.adminCalls, 0);
    assert.deepEqual(state.queries, []);
  });
}
for (const [label, input] of [
  ['null', null], ['missing fields', {}], ['bad program id', validInput({ programId: 'not-a-uuid' })],
  ['unknown tier', validInput({ tierType: 'admin' })], ['non-catalogue bootcamp', validInput({ tierType: 'bootcamp' })],
  ['blank payment method', validInput({ paymentMethod: '   ' })], ['non-string method', validInput({ paymentMethod: {} })],
  ['oversized method', validInput({ paymentMethod: 'x'.repeat(65) })],
  ['non-string notes', validInput({ notes: {} })], ['oversized notes', validInput({ notes: 'x'.repeat(2001) })],
]) {
  test(`reject malformed input: ${label}`, async () => {
    assert.equal((await createCheckoutOrder(input)).success, false);
    assert.equal(state.adminCalls, 0);
    assert.deepEqual(state.writes, []);
  });
}
for (const badCatalogue of ['missing', 'query-error', 'inactive-tier', 'inactive-program', 'missing-program', 'negative-price', 'nan-price', 'null-price']) {
  test(`no elevated write with ${badCatalogue}`, async () => {
    const tier = state.tiers[0];
    if (badCatalogue === 'missing') state.tiers = [];
    if (badCatalogue === 'query-error') state.catalogueError = { message: 'DB error' };
    if (badCatalogue === 'inactive-tier') tier.is_active = false;
    if (badCatalogue === 'inactive-program') tier.marketing_programs.is_active = false;
    if (badCatalogue === 'missing-program') tier.marketing_programs = null;
    if (badCatalogue === 'negative-price') tier.price = -1;
    if (badCatalogue === 'nan-price') tier.price = NaN;
    if (badCatalogue === 'null-price') tier.price = null;
    assert.equal((await createCheckoutOrder(validInput())).success, false);
    assert.equal(state.adminCalls, 0);
    assert.deepEqual(state.writes, []);
  });
}
test('create uses only catalogue price/names and verified session identity, never injected fields', async () => {
  state.user.user_metadata = { role: 'admin' };
  const res = await createCheckoutOrder(validInput({
    amount: 1, user_id: OTHER_BUYER, userId: OTHER_BUYER, status: 'confirmed',
    access_granted: true, confirmed_by: BUYER, program_name: 'Fake', tier_label: 'Fake',
  }));
  assert.equal(res.success, true);
  assert.equal(state.writes.length, 1);
  assert.deepEqual(state.writes[0].payload, {
    user_id: BUYER, program_id: PROGRAM, program_name: 'Program Sah', tier_type: 'expert',
    tier_label: 'Mentoring Plus', amount: 800000, payment_method: 'manual_transfer', notes: `Selected account: ${DEFAULT_ACCOUNT}`, status: 'pending',
  });
  assert.equal(state.queries.filter(q => q.operation === 'read').every(q => q.client === 'session'), true);
  assert.equal(state.notifications[0].userId, BUYER);
});
test('supports the array representation of the joined active programme', async () => {
  state.tiers[0].marketing_programs = [state.tiers[0].marketing_programs];
  assert.equal((await createCheckoutOrder(validInput())).success, true);
});
test('uppercase UUID input resolves to the canonical catalogue programme', async () => {
  assert.equal((await createCheckoutOrder(validInput({ programId: PROGRAM.toUpperCase() }))).success, true);
  assert.equal(state.writes[0].payload.program_id, PROGRAM);
});
test('zero-price active catalogue item is not mistaken for missing price', async () => {
  state.tiers[0].price = 0;
  assert.equal((await createCheckoutOrder(validInput())).success, true);
  assert.equal(state.writes[0].payload.amount, 0);
});
test('manual lower-bundle credit requires review regardless raw paid label; foreign history ignored', async () => {
  state.orders = [
    { id: 'paid', user_id: BUYER, program_id: PROGRAM, status: 'confirmed', tier_type: 'junior', amount: '300000' },
    { id: 'other-user', user_id: OTHER_BUYER, program_id: PROGRAM, status: 'paid', tier_type: 'complete', amount: 9999999 },
    { id: 'other-program', user_id: BUYER, program_id: OTHER_PROGRAM, status: 'paid', tier_type: 'complete', amount: 9999999 },
    { id: 'rejected', user_id: BUYER, program_id: PROGRAM, status: 'rejected', tier_type: 'complete', amount: 9999999 },
  ];
  const result = await createCheckoutOrder(validInput());
  assert.equal(result.success, false);
  assert.equal(result.outcome, 'requires_review');
  assert.deepEqual(state.writes, []);
});
for (const property of ['historyError', 'pendingError']) {
  test(`fail closed on ${property}`, async () => {
    state[property] = { message: 'DB error' };
    assert.equal((await createCheckoutOrder(validInput())).success, false);
    assert.equal(state.adminCalls, 0);
    assert.deepEqual(state.writes, []);
  });
}
for (const amount of [null, '', 'bad', -1, Infinity]) {
  test(`invalid paid amount ${String(amount)} prevents writes`, async () => {
    state.orders = [{ id: 'paid', user_id: BUYER, program_id: PROGRAM, status: 'paid', tier_type: 'junior', amount }];
    assert.equal((await createCheckoutOrder(validInput())).success, false);
    assert.deepEqual(state.writes, []);
  });
}
function pending(extra = {}) {
  return { id: 'pending', user_id: BUYER, program_id: PROGRAM, status: 'pending',
    tier_type: 'junior', amount: 5, payment_proof_url: null, payment_method: 'manual_transfer',
    order_kind: null, intent_id: null, scope_hash: null, ...extra };
}
for (const [label, fields] of [
  ['Midtrans', { payment_method: 'midtrans' }],
  ['modular', { order_kind: 'modular' }],
  ['checkout intent', { intent_id: 'dummy-intent' }],
]) {
  test(`manual bundle creation leaves a pending ${label} order untouched`, async () => {
    state.orders = [pending(fields)];
    const before = structuredClone(state.orders);
    const res = await createCheckoutOrder(validInput());
    assert.equal(res.success, false);
    assert.equal(res.outcome, 'requires_review');
    assert.equal(state.adminCalls, 0);
    assert.deepEqual(state.orders, before);
  });
}
test('reuse pending order with conditional owner/program/status/proof filters', async () => {
  state.orders = [pending()];
  const res = await createCheckoutOrder(validInput({ paymentMethod: ' manual_transfer ' }));
  assert.equal(res.success, true);
  assert.equal(res.isReused, true);
  assert.equal(state.orders[0].amount, 800000);
  assert.equal(state.orders[0].tier_type, 'expert');
  assert.equal(state.writes.length, 1);
  assert.deepEqual(state.writes[0].filters, [
    ['eq', 'id', 'pending'], ['eq', 'user_id', BUYER], ['eq', 'program_id', PROGRAM],
    ['eq', 'status', 'pending'], ['is', 'payment_proof_url', null],
    ['eq', 'payment_method', 'manual_transfer'], ['is', 'order_kind', null],
    ['is', 'intent_id', null], ['is', 'scope_hash', null],
  ]);
  assert.equal(state.writes[0].payload.payment_method, 'manual_transfer');
});
for (const [label, concurrent] of [
  ['approval', { status: 'confirmed' }], ['new proof', { payment_proof_url: 'proof.pdf' }],
  ['ownership change', { user_id: OTHER_BUYER }], ['programme change', { program_id: OTHER_PROGRAM }],
  ['method change', { payment_method: 'midtrans' }], ['intent binding', { intent_id: 'dummy-intent' }],
]) {
  test(`reuse must not overwrite concurrent ${label}`, async () => {
    state.orders = [pending()];
    state.beforeUpdate = () => Object.assign(state.orders[0], concurrent);
    const res = await createCheckoutOrder(validInput());
    assert.equal(res.success, false);
    assert.equal(state.orders[0].amount, 5);
    assert.equal(state.orders.length, 1, 'do not fallback to INSERT after a lost conditional update');
    assert.deepEqual(state.paths, []);
  });
}
test('pending proof cannot be replaced by reusing checkout', async () => {
  state.orders = [pending({ payment_proof_url: 'proof.pdf' })];
  const res = await createCheckoutOrder(validInput());
  assert.equal(res.success, false);
  assert.equal(res.hasProof, true);
  assert.equal(state.adminCalls, 0);
});
test('pending other programme blocks another unproven order', async () => {
  state.orders = [pending({ program_id: OTHER_PROGRAM })];
  const res = await createCheckoutOrder(validInput());
  assert.equal(res.success, false);
  assert.equal(state.adminCalls, 0);
});
for (const kind of ['insert', 'reuse']) {
  test(`propagate ${kind} write failure without reporting success`, async () => {
    if (kind === 'reuse') state.orders = [pending()];
    state.writeError = { message: 'Write failed' };
    assert.equal((await createCheckoutOrder(validInput())).success, false);
    assert.deepEqual(state.paths, []);
    assert.deepEqual(state.notifications, []);
  });
}

// =========================================================================
// ITEM 12 SUITE: ANTI-DUPLICATION, UPGRADE PRICING & STATUS BYPASS GUARDS
// =========================================================================

// 1. Repurchase prevention: reject if user already has same tier confirmed/paid
test('reject repurchase of same tier when buyer already has confirmed order', async () => {
  state.orders = [
    { id: 'paid-expert', user_id: BUYER, program_id: PROGRAM, status: 'confirmed', tier_type: 'expert', amount: 800000 },
  ];
  const res = await createCheckoutOrder(validInput({ tierType: 'expert' }));
  assert.equal(res.success, false);
  assert.equal(res.error, 'Anda sudah memiliki akses ke paket ini atau paket yang lebih tinggi.');
  assert.deepEqual(state.writes, []);
});

test('reject repurchase of same tier when buyer already has paid order', async () => {
  state.orders = [
    { id: 'paid-expert', user_id: BUYER, program_id: PROGRAM, status: 'paid', tier_type: 'expert', amount: 800000 },
  ];
  const res = await createCheckoutOrder(validInput({ tierType: 'expert' }));
  assert.equal(res.success, false);
  assert.equal(res.error, 'Anda sudah memiliki akses ke paket ini atau paket yang lebih tinggi.');
  assert.deepEqual(state.writes, []);
});

// 2. Downgrade prevention: reject if user already has higher tier confirmed/paid
test('reject downgrade when buyer already has higher tier confirmed order', async () => {
  state.orders = [
    { id: 'paid-complete', user_id: BUYER, program_id: PROGRAM, status: 'confirmed', tier_type: 'complete', amount: 1500000 },
  ];
  const res = await createCheckoutOrder(validInput({ tierType: 'expert' }));
  assert.equal(res.success, false);
  assert.equal(res.error, 'Anda sudah memiliki akses ke paket ini atau paket yang lebih tinggi.');
  assert.deepEqual(state.writes, []);
});

test('reject downgrade when buyer already has higher tier paid order', async () => {
  // Junior is now modular-only and rejected before any bundle catalog read.
  // Exercise the paid-history downgrade guard with an actually supported bundle.
  state.orders = [
    { id: 'paid-complete', user_id: BUYER, program_id: PROGRAM, status: 'paid', tier_type: 'complete', amount: 1500000 },
  ];
  const res = await createCheckoutOrder(validInput({ tierType: 'expert' }));
  assert.equal(res.success, false);
  assert.equal(res.error, 'Anda sudah memiliki akses ke paket ini atau paket yang lebih tinggi.');
  assert.deepEqual(state.writes, []);
});

// 3. Unreserved manual package credit never spends raw history.
test('manual lower-bundle paid amount is not reserved credit', async () => {
  state.orders = [
    { id: 'paid-junior', user_id: BUYER, program_id: PROGRAM, status: 'paid', tier_type: 'junior', amount: 350000 },
  ];
  const res = await createCheckoutOrder(validInput({ tierType: 'expert' }));
  assert.equal(res.success, false);
  assert.equal(res.outcome, 'requires_review');
  assert.deepEqual(state.writes, []);
});

test('manual raw credit equaling catalogue still requires review', async () => {
  state.orders = [
    { id: 'paid-junior', user_id: BUYER, program_id: PROGRAM, status: 'confirmed', tier_type: 'junior', amount: 800000 },
  ];
  const res = await createCheckoutOrder(validInput({ tierType: 'expert' }));
  assert.equal(res.success, false);
  assert.equal(res.outcome, 'requires_review');
  assert.deepEqual(state.writes, []);
});

test('manual raw credit exceeding catalogue still requires review', async () => {
  state.orders = [
    { id: 'paid-junior', user_id: BUYER, program_id: PROGRAM, status: 'paid', tier_type: 'junior', amount: 950000 },
  ];
  const res = await createCheckoutOrder(validInput({ tierType: 'expert' }));
  assert.equal(res.success, false);
  assert.equal(res.outcome, 'requires_review');
  assert.deepEqual(state.writes, []);
});

// 4. Parallel concurrent checkout requests mutex
test('parallel concurrent calls from same user do not create duplicate orders', async () => {
  const [res1, res2] = await Promise.all([
    createCheckoutOrder(validInput()),
    createCheckoutOrder(validInput()),
  ]);

  const outcomes = [res1, res2];
  const successes = outcomes.filter(r => r.success);
  const failures = outcomes.filter(r => !r.success);

  assert.equal(successes.length, 1, 'Only one concurrent checkout request succeeds');
  assert.equal(failures.length, 1, 'Concurrent checkout request is rejected');
  assert.match(failures[0].error, /sedang diproses/i);

  assert.equal(state.writes.filter(w => w.operation === 'insert').length, 1);
  assert.equal(state.orders.length, 1);
});

// 5. Payment account active validation from notes
const VALID_ACCOUNT = DEFAULT_ACCOUNT;
const INACTIVE_ACCOUNT = '22222222-2222-4222-8222-222222222222';
const NONEXISTENT_ACCOUNT = '33333333-3333-4333-8333-333333333333';

test('reject checkout when selected payment account is nonexistent', async () => {
  state.paymentAccounts = [{ id: VALID_ACCOUNT, is_active: true, method_type: 'bank_transfer' }];
  const res = await createCheckoutOrder(validInput({
    notes: `Selected account: ${NONEXISTENT_ACCOUNT}`,
  }));
  assert.equal(res.success, false);
  assert.equal(res.error, 'Rekening pembayaran tidak valid atau sudah tidak aktif.');
  assert.deepEqual(state.writes, []);
});

test('reject checkout when selected payment account is inactive', async () => {
  state.paymentAccounts = [{ id: INACTIVE_ACCOUNT, is_active: false, method_type: 'bank_transfer' }];
  const res = await createCheckoutOrder(validInput({
    notes: `Selected account: ${INACTIVE_ACCOUNT}`,
  }));
  assert.equal(res.success, false);
  assert.equal(res.error, 'Rekening pembayaran tidak valid atau sudah tidak aktif.');
  assert.deepEqual(state.writes, []);
});

test('reject checkout when selected account format in notes is not a valid UUID', async () => {
  const res = await createCheckoutOrder(validInput({
    notes: 'Selected account: not-a-uuid-string',
  }));
  assert.equal(res.success, false);
  assert.equal(res.error, 'Rekening pembayaran tidak valid atau sudah tidak aktif.');
  assert.deepEqual(state.writes, []);
});

test('allow checkout when selected payment account is valid and active', async () => {
  state.paymentAccounts = [{ id: VALID_ACCOUNT, is_active: true, method_type: 'bank_transfer' }];
  const res = await createCheckoutOrder(validInput({
    notes: `Selected account: ${VALID_ACCOUNT}`,
  }));
  assert.equal(res.success, true);
  assert.equal(state.writes.length, 1);
  assert.match(state.writes[0].payload.notes, new RegExp(VALID_ACCOUNT));
});

// 6. Direct status change to confirmed or paid in updateOrderStatus is rejected
test('updateOrderStatus rejects status confirmed directly and points to confirmCheckoutOrder', async () => {
  state.adminAuthOk = true;
  const res = await updateOrderStatus('order-1', 'confirmed');
  assert.equal(res.success, false);
  assert.equal(res.error, 'Konfirmasi dan persetujuan pembayaran pesanan harus diproses melalui fungsi confirmCheckoutOrder.');
  assert.deepEqual(state.writes, []);
});

test('updateOrderStatus rejects status paid directly and points to confirmCheckoutOrder', async () => {
  state.adminAuthOk = true;
  const res = await updateOrderStatus('order-1', 'paid');
  assert.equal(res.success, false);
  assert.equal(res.error, 'Konfirmasi dan persetujuan pembayaran pesanan harus diproses melalui fungsi confirmCheckoutOrder.');
  assert.deepEqual(state.writes, []);
});
