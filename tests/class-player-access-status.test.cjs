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

function mount(userAccess = {}, modules = [], { locale = 'en', lines = {} } = {}) {
  const state = [];
  const effects = [];
  const pending = [];
  const paragraph = { scrollHeight: 0 };
  const messages = require(`../src/messages/${locale}.json`).ClassPlayer;
  let resize;
  let cursor = 0;
  let dirty;
  const Fragment = Symbol('Fragment');
  const jsx = (type, props) => type === Fragment ? props.children : { type, props };
  const imports = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = initial;
        return [state[index], value => {
          const next = typeof value === 'function' ? value(state[index]) : value;
          dirty ||= !Object.is(state[index], next);
          state[index] = next;
        }];
      },
      useMemo: fn => fn(),
      useId: () => 'lesson-description',
      useRef(initial) {
        const index = cursor++;
        return state[index] ??= { current: initial };
      },
      useEffect(effect, deps) {
        const index = cursor++;
        const prev = effects[index];
        if (!prev || deps.some((dep, i) => !Object.is(dep, prev.deps[i]))) {
          pending.push(() => {
            prev?.cleanup?.();
            effects[index] = { deps, cleanup: effect() };
          });
        }
      },
      useTransition: () => [false, () => {}], // Do not start playback requests.
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment },
    'lucide-react': new Proxy({}, { get: (_, name) => String(name) }),
    'next/link': 'a',
    'next-intl': { useTranslations: () => (key, values) => {
      if (key === 'read_more' || key === 'show_less') return messages[key];
      return values ? `${key}:${values.year}` : key;
    } },
    '@/components/ui/button': { Button: 'Button' },
    './actions': { fetchAuthorizedVideoAction() { assert.fail('Unexpected playback request'); } },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require(id) {
      assert.ok(Object.hasOwn(imports, id), `Unexpected import: ${id}`);
      return imports[id];
    },
    getComputedStyle: () => ({ lineHeight: '20px' }),
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { resize = this.callback; }
      disconnect() { resize = undefined; }
    },
  });
  const syllabus = {
    program: { id: 'p', slug: 'p', name: 'Program', shortName: null, description: null, lmsProgramId: null },
    userAccess: {
      hasAccess: true, isFullAccess: false, tier: 'modular', role: null, expiresAt: null,
      ownedModuleIds: Object.keys(userAccess.moduleExpiries ?? {}), expiredAt: null, moduleExpiries: {}, ...userAccess,
    },
    curriculumType: 'modular', modules, curriculumItems: [],
  };
  const render = () => {
    let tree;
    do {
      dirty = false;
      cursor = 0;
      tree = exports.default({ syllabus, locale });
      const description = nodes(tree).find(node => node.type === 'p' && node.props.ref);
      if (description) {
        paragraph.scrollHeight = 20 * (lines[text(description)] ?? 1);
        description.props.ref.current = paragraph;
      }
      for (const effect of pending.splice(0)) effect();
    } while (dirty);
    return tree;
  };
  return {
    render,
    resizeDescription(lineCount) {
      const description = nodes(render()).find(node => node.type === 'p' && node.props.ref);
      lines[text(description)] = lineCount;
      paragraph.scrollHeight = 20 * lineCount;
      resize();
    },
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

function moduleWithLesson(id, isLocked = false, description = null) {
  return {
    id, programId: 'p', title: `Module ${id}`, description: null, sortOrder: 1, isPublished: true, isOwned: !isLocked,
    lessons: [{ id: `lesson-${id}`, moduleId: id, title: `Lesson ${id}`, description, duration: null,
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

test('mobile and desktop put the same 16:9 player on opposite sides of the lesson title', () => {
  const description = 'Description for the selected lesson.';
  const player = mount({ moduleExpiries }, [moduleWithLesson('MODULE-A', false, description)]);
  const tree = nodes(player.render());
  const stages = tree.filter(node => node.props.className?.split(' ').includes('aspect-video'));
  assert.equal(stages.length, 1, 'one 16:9 player stage');
  assert.match(stages[0].parent.props.className, /\bmx-auto\b/);
  const headings = tree.filter(node => node.type === 'h1' && text(node) === 'Lesson MODULE-A');
  assert.equal(headings.length, 2, 'each breakpoint has a visible title in its own position');
  assert.match(headings[0].parent.props.className, /\blg:hidden\b/);
  assert.match(headings[1].parent.props.className, /\bhidden lg:block\b/);
  const order = [headings[0], stages[0], headings[1],
    tree.find(node => node.type === 'p' && text(node) === description),
    tree.find(node => node.type === 'h4' && text(node).trim() === 'access_status'),
    tree.find(node => node.type === 'h2' && text(node) === 'lesson_list')];
  assert.ok(order.every((node, index) => node && (!index || tree.indexOf(node) > tree.indexOf(order[index - 1]))));
});

test('mobile description expands and collapses, then resets on changing lessons', () => {
  const first = 'First lesson with multiple lines of description. '.repeat(5);
  const second = 'Second lesson with a different description. '.repeat(5);
  const player = mount({}, [moduleWithLesson('A', false, first), moduleWithLesson('B', false, second)], {
    locale: 'id', lines: { [first]: 4, [second]: 5 },
  });
  function check(expanded, description) {
    const tree = nodes(player.render());
    const toggle = tree.find(node => node.type === 'button' && 'aria-expanded' in node.props);
    assert.ok(toggle, 'long mobile copy has a disclosure button');
    assert.equal(toggle.props['aria-expanded'], expanded);
    assert.equal(text(toggle), expanded ? 'Ringkas' : 'Baca selengkapnya');
    assert.match(toggle.props.className, /\blg:hidden\b/);
    assert.ok(toggle.props['aria-controls']);
    const paragraph = tree.find(node => node.props.id === toggle.props['aria-controls']);
    assert.equal(text(paragraph), description);
    assert.equal(paragraph.props.className.includes('max-lg:line-clamp-3'), !expanded, 'clamp only collapsed mobile copy');
    return toggle;
  }
  check(false, first).props.onClick();
  check(true, first).props.onClick();
  check(false, first).props.onClick();
  player.select('Lesson B');
  check(false, second);
  player.select('Lesson A');
  check(false, first);
});

test('mobile offers the English disclosure only when the description overflows three lines', () => {
  const description = 'Description with responsive wrapping. '.repeat(4);
  const player = mount({}, [moduleWithLesson('A', false, description), moduleWithLesson('B', false, 'Short.'),
    moduleWithLesson('C')], { lines: { [description]: 4 } });
  const toggle = () => nodes(player.render()).find(node => node.type === 'button' && 'aria-expanded' in node.props);
  assert.equal(text(toggle()), 'Read more');
  player.resizeDescription(3);
  assert.equal(toggle(), undefined);
  player.resizeDescription(4);
  assert.equal(text(toggle()), 'Read more');
  toggle().props.onClick();
  assert.equal(text(toggle()), 'Show less');
  player.resizeDescription(3);
  assert.equal(toggle(), undefined);
  player.select('Lesson B');
  assert.equal(toggle(), undefined);
  player.select('Lesson C');
  assert.equal(toggle(), undefined);
});
