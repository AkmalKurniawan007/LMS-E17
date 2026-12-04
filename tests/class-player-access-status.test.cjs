const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

process.env.TZ = 'UTC';

const source = fs.readFileSync('src/app/[locale]/(marketing)/kelas/[programId]/ClientPage.tsx', 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;

function mount(userAccess = {}, modules = []) {
  const state = [];
  let cursor = 0;
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], value => { state[index] = value; }];
      },
      useMemo: fn => fn(),
      useEffect() {}, // Playback effects are outside this UI test.
      useTransition: () => [false, () => {}],
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'lucide-react': new Proxy({}, { get: (_, name) => String(name) }),
    'next/link': 'a',
    'next-intl': { useTranslations: () => (key, values) => values ? `${key}:${values.year}` : key },
    '@/components/ui/button': { Button: 'Button' },
    './actions': { fetchAuthorizedVideoAction() { assert.fail('Unexpected playback request'); } },
  };
  const exports = {};
  vm.runInNewContext(compiled, { exports, require(id) {
    assert.ok(Object.hasOwn(imports, id), `Unexpected import: ${id}`);
    return imports[id];
  } });
  const syllabus = {
    program: { id: 'p', slug: 'p', name: 'Program', shortName: null, description: null, lmsProgramId: null },
    userAccess: {
      hasAccess: true, isFullAccess: false, tier: 'modular', role: null, expiresAt: null,
      ownedModuleIds: Object.keys(userAccess.moduleExpiries ?? {}), expiredAt: null, moduleExpiries: {}, ...userAccess,
    },
    curriculumType: 'modular', modules, curriculumItems: [],
  };
  const render = () => {
    cursor = 0;
    return exports.default({ syllabus, locale: 'en' });
  };
  return {
    status: () => text(nodes(render()).find(node => node.type === 'h4' && text(node).trim() === 'access_status')?.parent),
    select(title) {
      const button = nodes(render()).find(node => node.type === 'button' && text(node).includes(title));
      assert.ok(button, `Expected a lesson button for ${title}`);
      button.props.onClick();
    },
  };
}

function nodes(node, parent) {
  if (Array.isArray(node)) return node.flatMap(child => nodes(child, parent));
  if (!node || typeof node !== 'object') return [];
  return [{ ...node, parent }, ...nodes(node.props.children, node)];
}

function text(node) {
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node ? text(node.props.children) : '';
}

function moduleWithLesson(id, isLocked = false) {
  return {
    id, programId: 'p', title: `Module ${id}`, description: null, sortOrder: 1, isPublished: true, isOwned: !isLocked,
    lessons: [{ id: `lesson-${id}`, moduleId: id, title: `Lesson ${id}`, description: null, duration: null,
      sortOrder: 1, isLocked, isPublished: true }],
  };
}

const moduleExpiries = {
  'module-a': '2030-02-04T12:00:00Z',
  'module-b': '2031-07-09T12:00:00Z',
  'module-c': null,
  'module-d': null,
};

test('Paket 1 shows the selected unlocked module expiry and updates when switching lessons', () => {
  const player = mount({ moduleExpiries }, [moduleWithLesson('MODULE-A'), moduleWithLesson('MODULE-B')]);
  assert.match(player.status(), /4 Febyear:2030/);
  assert.doesNotMatch(player.status(), /lifetime/);
  player.select('Lesson MODULE-B');
  assert.match(player.status(), /9 Julyear:2031/);
  assert.doesNotMatch(player.status(), /2030|lifetime/);
});

test('Paket 1 shows Lifetime for an explicitly unbounded module but hides status after switching to a locked lesson', () => {
  const player = mount({ moduleExpiries }, [moduleWithLesson('MODULE-C'), moduleWithLesson('MODULE-D', true)]);
  assert.match(player.status(), /lifetime/);
  player.select('Lesson MODULE-D');
  assert.equal(player.status(), '', 'locked lesson: hide the status card even if a grant is present');
});

test('Paket 1 hides the status card when the unlocked module has no expiry entry', () => {
  assert.equal(mount({ moduleExpiries }, [moduleWithLesson('MODULE-E')]).status(), '');
});

test('Paket 1 hides the access status card when there is no selected lesson', () => {
  assert.equal(mount({ moduleExpiries }).status(), '');
});

test('Paket 2 and 3 keep the program expiry or Lifetime, independent of module grants', () => {
  const modules = [moduleWithLesson('MODULE-A')];
  const expert = mount({ isFullAccess: true, tier: 'expert', expiresAt: '2032-10-05T12:00:00Z', moduleExpiries }, modules);
  assert.match(expert.status(), /5 Oktyear:2032/);
  const complete = mount({ isFullAccess: true, tier: 'complete', moduleExpiries }, modules);
  assert.match(complete.status(), /lifetime/);
});

test('staff keep their own access labels', () => {
  assert.match(mount({ role: 'admin', isFullAccess: true, tier: 'complete' }).status(), /admin_accessall_modules/);
  assert.match(mount({ role: 'mentor', isFullAccess: true, tier: 'complete' }).status(), /mentor_accessrelated_batch/);
});
