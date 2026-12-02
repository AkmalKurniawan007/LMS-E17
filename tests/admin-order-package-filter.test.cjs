const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const PAGE = 'src/app/(lms)/(dashboard)/admin/marketing/orders/page.tsx';

function* elements(node, type) {
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child, type);
  } else if (node?.props) {
    if (node.type === type) yield node;
    yield* elements(node.props.children, type);
  }
}

test('Admin order package options filter visible rows and compose with status and search', async () => {
  const orders = ['complete', 'bootcamp', 'expert', 'junior', 'complete'].map((tier, i) => ({
    id: `test-${i}`, tier_type: tier, status: i === 4 ? 'pending' : 'paid',
    program_name: 'Program Fiktif', users: { full_name: `Pembeli ${i}`, email: `p${i}@example.test` },
    amount: 10000, created_at: '2026-01-01',
  }));
  const states = [];
  let cursor = 0;
  let lastStatus;
  let effect;
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in states)) states[i] = initial;
      return [states[i], value => { states[i] = value; }];
    },
    useCallback: fn => fn,
    useEffect(fn) { effect = fn; },
  };
  const jsx = (type, props, key) => ({ type, props, key });
  const actions = {
    getAllOrders: async params => {
      lastStatus = params?.status;
      return orders.filter(order => !lastStatus || order.status === lastStatus);
    },
    getOrderStats: async () => ({ totalRevenue: 0 }),
  };
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '../actions': actions,
    'lucide-react': {}, '@/components/ui/button': {},
    '@/components/marketing/checkout/MidtransAdminPanel': {},
    '@/lib/payments/checkout-routing': {}, '@/lib/checkout-confirmation': {},
  };
  const compiled = ts.transpileModule(readFileSync(PAGE, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, require(name) {
    assert.ok(Object.hasOwn(imports, name), `Unexpected import: ${name}`);
    return imports[name];
  } }, { filename: PAGE });

  const render = () => { cursor = 0; return exports.default(); };
  const refresh = async () => { render(); effect(); await new Promise(setImmediate); };
  const change = (node, value) => node.props.onChange({ target: { value } });
  const rows = () => Array.from(elements(render(), 'tr'), node => node.key).filter(Boolean);
  await refresh();
  const [status, tier] = elements(render(), 'select');
  const [search] = elements(render(), 'input');
  const options = Array.from(elements(tier, 'option'));
  const pick = label => {
    const matches = options.filter(option => label.test(option.props.children));
    assert.equal(matches.length, 1, `one option matching ${label}`);
    change(tier, matches[0].props.value);
  };

  assert.deepEqual(rows(), ['test-0', 'test-1', 'test-2', 'test-3', 'test-4']);
  pick(/Mentoring Plus/);
  assert.deepEqual(rows(), ['test-2']);
  pick(/Self Paced/);
  assert.deepEqual(rows(), ['test-3']);
  assert.equal(options.length, 4);
  pick(/Pro Bootcamp/);
  assert.deepEqual(rows(), ['test-0', 'test-1', 'test-4']);

  change(status, 'paid');
  await refresh();
  assert.equal(lastStatus, 'paid');
  assert.deepEqual(rows(), ['test-0', 'test-1']);
  for (const [query, expected] of [
    ['PEMBELI 0', ['test-0']], ['P1@EXAMPLE.TEST', ['test-1']],
    ['PROGRAM FIKTIF', ['test-0', 'test-1']], ['TEST-0', ['test-0']], ['Pembeli 2', []],
  ]) {
    change(search, query);
    assert.deepEqual(rows(), expected, query);
  }
  change(search, '');
  change(tier, '');
  assert.deepEqual(rows(), ['test-0', 'test-1', 'test-2', 'test-3']);
});
