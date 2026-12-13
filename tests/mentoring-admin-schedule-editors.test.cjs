// Run both actual Admin editors against synthetic session data and an in-memory
// Supabase double. Set TZ on the Node command to exercise the browser calendar.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const React = require('react');
const ts = require('typescript');

const root = path.resolve(__dirname, '../src/app/(lms)/(dashboard)/admin/batches/[batchId]');
const meeting = 'https://meet.example.test/mentor';
const replacement = 'https://meet.example.test/admin';
const calendarToken = '2030-01-02T00:00:00.000Z';
const params = { batchId: 'batch-fixture', sessionId: 'session-fixture' };
const tick = () => new Promise(resolve => setImmediate(resolve));
const nodes = tree => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(nodes) : [tree, ...nodes(tree.props.children)];
const text = tree => tree == null || typeof tree === 'boolean' ? '' : Array.isArray(tree)
  ? tree.map(text).join('') : typeof tree === 'object' ? text(tree.props.children) : String(tree);
const button = (tree, label) => nodes(tree).find(node => node.type === 'button' && text(node).trim() === label);
const element = (tree, type, predicate = () => true) => nodes(tree).find(node => node.type === type && predicate(node.props));

function editor(kind, status = 'pending', timezone = 'WITA') {
  const hooks = [];
  const effects = [];
  const writes = [];
  const cache = new Map();
  const session = {
    id: params.sessionId, title: 'Synthetic mentoring', scheduled_at: calendarToken,
    start_time: '09:15:00', end_time: '10:45:00', session_type: 'online', status: 'not_started',
    meeting_link: meeting, meeting_link_status: status, meeting_link_provider: 'mentor',
  };
  let cursor = 0;
  const mockReact = { ...React, use: value => value, useMemo: make => make(),
    useState(initial) {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], value => { hooks[index] = value; }];
    },
    useEffect(fn, deps) {
      const index = cursor++;
      if (!hooks[index] || deps.some((dep, i) => dep !== hooks[index][i])) {
        hooks[index] = deps;
        effects.push(fn);
      }
    },
  };
  async function result(table, single) {
    if (table === 'batches') return { data: { id: params.batchId, name: 'Batch fixture', timezone } };
    if (table === 'sessions') return { data: single ? { ...session } : [{ ...session }] };
    assert.ok(['users', 'enrollments', 'materials', 'tasks', 'quizzes', 'attendances', 'attendance_tokens', 'session_unlocks'].includes(table), `Unexpected read: ${table}`);
    return { data: [] };
  }
  const db = { from: table => ({
    select() { return this; }, eq() { return this; }, order() { return this; }, in() { return this; }, limit() { return this; },
    single: () => result(table, true), then: (resolve, reject) => result(table, false).then(resolve, reject),
    update(payload) { return { eq: async (column, key) => {
      assert.deepEqual([table, column, key], ['sessions', 'id', params.sessionId]);
      writes.push(payload);
      Object.assign(session, payload);
      return { error: null };
    } }; },
  }) };
  const mocks = {
    '@/lib/academic-settings-context': { useAcademicSettings: () => ({ maxQuizRetries: 3 }) },
    react: mockReact, 'next/link': 'a', 'lucide-react': new Proxy({}, { get: (_, icon) => `icon-${icon}` }),
    '@/components/ui/button': { Button: 'button' }, '@/components/ui/input': { Input: 'input' },
    '@/utils/supabase/client': { createClient: () => db }, 'react-datepicker': 'date-picker',
    'react-datepicker/dist/react-datepicker.css': {}, 'date-fns/locale': { id: {} },
    '@/lib/access-tier': { ENROLLMENT_TIERS: [], isEnrollmentTier: () => false, TIER_LABELS: {} },
    '@/lib/enrollment-status': { normalizeEnrollmentStatus: () => 'aktif' },
    './certificate-manager': 'certificate-manager', './mentoring-registration': 'mentoring-registration',
    '@/components/SessionLocation': { SessionLocation: 'session-location', SessionLocationFields: 'session-location-fields' },
    '../tier-actions': {}, sonner: { toast: { success() {}, error: message => { throw Error(message); } } },
  };
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
    } }).outputText;
    const mod = { exports: {} };
    new Function('require', 'module', 'exports', code)(name => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name === '@/lib/session-location') return load(path.resolve(__dirname, '../src/lib/session-location.ts'));
      if (name.endsWith('/session-schedule')) return load(path.resolve(path.dirname(file), `${name}.ts`));
      throw Error(`Unexpected import: ${name}`);
    }, mod, mod.exports);
    cache.set(file, mod.exports);
    return mod.exports;
  }
  const Page = load(path.join(root, kind === 'batch' ? 'page.tsx' : 'sessions/[sessionId]/page.tsx')).default;
  function render() {
    cursor = 0;
    const tree = Page({ params });
    for (const effect of effects.splice(0)) effect();
    return tree;
  }
  return { render, writes, async show() {
    render();
    await tick();
    if (kind === 'batch') button(render(), 'Jadwal Sesi').props.onClick();
    return render();
  }, edit() {
    const tree = render();
    const edit = kind === 'batch'
      ? element(tree, 'button', props => Boolean(element(props.children, 'icon-Edit')))
      : button(tree, 'Edit Informasi');
    edit.props.onClick();
    return render();
  }, save: () => button(render(), 'Simpan').props.onClick() };
}

for (const [kind, zone] of [['batch', 'WITA'], ['session', 'WIT']]) {
  test(`${kind}: UTC date token round-trips without day drift for a ${zone} schedule`, async () => {
    const h = editor(kind, 'pending', zone);
    assert.match(text(await h.show()), /2 Jan(?:uari)? 2030/);
    const editing = h.edit();
    if (kind === 'batch') {
      const picker = element(editing, 'date-picker');
      assert.deepEqual([picker.props.selected.getFullYear(), picker.props.selected.getMonth(), picker.props.selected.getDate()], [2030, 0, 2]);
    } else {
      assert.equal(element(editing, 'input', props => props.type === 'date').props.value, '2030-01-02');
    }
    await h.save();
    assert.deepEqual([h.writes[0].scheduled_at, h.writes[0].start_time, h.writes[0].end_time], [calendarToken, '09:15:00', '10:45:00']);
    await tick();
    const changed = h.edit();
    if (kind === 'batch') {
      element(changed, 'date-picker').props.onChange(new Date(2030, 0, 3));
    } else {
      element(changed, 'input', props => props.type === 'date').props.onChange({ target: { value: '2030-01-03' } });
    }
    await h.save();
    assert.equal(h.writes[1].scheduled_at, '2030-01-03T00:00:00.000Z');
    await tick();
    assert.match(text(h.render()), /3 Jan(?:uari)? 2030/);
  });

  for (const [action, initialStatus, value, expected] of [
    ['leave unchanged', 'pending', null, {}],
    ['replace', 'approved', replacement, { meeting_link: replacement, meeting_link_status: 'approved', meeting_link_provider: 'admin' }],
    ['clear', 'approved', '', { meeting_link: null, meeting_link_status: 'pending', meeting_link_provider: 'admin' }],
  ]) {
    test(`${kind}: ${action} of a meeting URL sends only the correct link and provenance`, async () => {
      const h = editor(kind, initialStatus);
      await h.show();
      const editing = h.edit();
      if (value === null) {
        const time = element(editing, 'input', props => props.type === 'time');
        time.props.onChange({ target: { value: '09:30:00' } });
      } else {
        const link = element(editing, 'input', props => props.value === meeting);
        link.props.onChange({ target: { value } });
      }
      await h.save();
      const actual = Object.fromEntries(Object.entries(h.writes[0]).filter(([key]) => key.startsWith('meeting_link')));
      assert.deepEqual(actual, expected);
      if (value === null) assert.equal(h.writes[0].start_time, '09:30:00');
    });
  }
}

test('Batch Detail successful save takes the card through the existing loading skeleton', async () => {
  const h = editor('batch');
  assert.ok(element(await h.show(), 'mentoring-registration'));
  h.edit();
  await h.save();
  const loading = h.render();
  assert.match(text(loading), /Memuat data batch/);
  assert.equal(element(loading, 'mentoring-registration'), undefined);
  await tick();
  assert.ok(element(h.render(), 'mentoring-registration'));
});
