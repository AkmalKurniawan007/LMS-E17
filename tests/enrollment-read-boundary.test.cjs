// Actual TS server functions under dependency/query mocks. NO env/DB/network/email/Next server.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const plain = x => JSON.parse(JSON.stringify(x));
const source = {
  tier: 'src/lib/access-tier.ts', auth: 'src/utils/marketing-admin-auth.ts',
  contacts: 'src/app/(lms)/(dashboard)/siswa/messages/actions.ts',
  worker: 'src/lib/class-reminders.server.ts', actions: 'src/app/actions/class-reminder-actions.ts',
  route: 'src/app/api/cron/daily-class-reminder/route.ts',
};
function harness() {
  const h = { user: { id: 'u' }, authError: null, queries: [], writes: [], emails: [], notifications: [], adminCreated: 0,
    tables: { 'session.users': [{ id: 'u', role: 'admin' }] }, cronSecret: undefined, modules: {} };
  function client(kind) {
    return { auth: { getUser: async () => ({ data: { user: h.user }, error: h.authError }) }, from(table) {
      const q = { kind, table, filters: [], fields: '', mode: 'select' };
      async function run(single) {
        h.queries.push(q);
        if (q.mode !== 'select') { h.writes.push(q); return { error: null, data: null }; }
        let config = h.tables[`${kind}.${table}`] || [];
        if (typeof config === 'function') config = await config(q);
        let rows = Array.isArray(config) ? config : (config.rows || []);
        rows = rows.filter(row => q.filters.every(([op, col, value]) => op === 'in' ? value.includes(row[col]) : op === 'neq' ? row[col] !== value : row[col] === value));
        return { data: single ? rows[0] || null : rows, error: config.error || null };
      }
      const chain = {
        select(fields) { q.fields = fields; return chain; },
        eq(col, val) { q.filters.push(['eq', col, val]); return chain; },
        in(col, val) { q.filters.push(['in', col, val]); return chain; },
        neq(col, val) { q.filters.push(['neq', col, val]); return chain; },
        gte() { return chain; }, lte() { return chain; }, order() { return chain; }, limit() { return chain; },
        upsert(payload) { q.mode = 'upsert'; q.payload = payload; return chain; },
        maybeSingle() { return run(true); }, single() { return run(true); }, then(a, b) { return run(false).then(a, b); },
      }; return chain;
    } };
  }
  const session = client('session');
  const admin = () => { h.adminCreated++; return client('admin'); };
  function load(key) {
    if (h.modules[key]) return h.modules[key];
    const file = path.resolve(__dirname, '..', source[key]);
    const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    assert.equal((result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
    const mod = { exports: {} };
    const resolve = name => {
      if (name === 'server-only') return {};
      if (name === '@/utils/supabase/server') return { createClient: async () => session };
      if (name === '@/utils/supabase/admin') return { createAdminClient: admin };
      if (name === '@supabase/supabase-js') return { createClient() { throw Error('Legacy elevated SDK must not be invoked by scoped contact action'); } };
      if (name === 'next/cache') return { revalidatePath() {} };
      // These legacy contact/cron tests use symbolic IDs and explicit independent fixtures.
      // Canonical/current native RPC and strict action behavior are exercised by the SQL-derived matrix.
      if (name === '@/lib/enrollment-authority.server') {
        const actual=require('./enrollment-authority-loader.cjs').authorityDependency(name,resolve);
        return {...actual,serviceEffectiveEnrollmentTier:async(client,row,program)=>row.checkout_order_id===null
          ? actual.effectiveEnrollmentTier(client,row,row.user_id,program) : actual.serviceEffectiveEnrollmentTier(client,row,program)};
      }
      if (name === '@/lib/enrollment-authority-actions') return {getOwnedClassEnrollments:async()=>{
        const auth=await session.auth.getUser();if(auth.error||!auth.data.user)return {data:[],error:auth.error||{message:'Unauthorized'}};
        const result=await session.from('enrollments').select('current independent fixture DTO').eq('user_id',auth.data.user.id).eq('status','aktif');
        return result;
      }};
      if (name === '@/lib/access-tier') return load('tier');
      if (name === '@/utils/marketing-admin-auth') return load('auth');
      if (name === '@/lib/class-reminders.server') return load('worker');
      if (name === '@/lib/email-service') return { generateClassReminderEmailHtml: x => JSON.stringify(x), sendEmail: async x => { h.emails.push(x); } };
      if (name === '@/lib/notifications.server') return { sendInAppNotification: async x => { h.notifications.push(x); } };
      if (name === 'node:crypto') return require(name);
      if (name === 'next/server') return { NextResponse: { json: (body, init) => ({ body, status: init?.status || 200 }) } };
      throw Error(`Unexpected dependency ${name}`);
    };
    // Source sees ONLY this fake env. No real process.env is read or modified.
    const fakeEnv = new Proxy({}, { get(_, key) { if (key === 'CRON_SECRET') return h.cronSecret; throw Error(`Forbidden env access: ${String(key)}`); } });
    vm.runInNewContext(result.outputText, { exports: mod.exports, module: mod, require: resolve,
      process: { env: fakeEnv }, console: { error() {}, log() {} }, URL, Date, Intl, Set, Map, Buffer }, { filename: file });
    h.modules[key] = mod.exports; return mod.exports;
  }
  h.load = load;
  h.contacts = () => load('contacts').getAvailableUsersForStudent();
  h.request = (query = '', headers = {}, method = 'GET') => ({ method, url: `https://example.invalid/api/cron/daily-class-reminder${query}`, headers: { get: name => headers[name] ?? null } });
  return h;
}
const enrollment = (user_id = 'u', batch_id = 'A', tier = 'expert') => ({ id:`fixture-${user_id}-${batch_id}`, checkout_order_id:null, batches:{program_id:'fixture-native-program'}, user_id, batch_id, tier, status: 'aktif' });
const profile = (id, role = 'siswa') => ({ id, role, full_name: id, email: `${id}@example.invalid`, avatar_url: null, private_field: 'NOT_A_DTO_FIELD' });
function contacts(h) {
  h.tables['session.users'] = [profile('u')];
  h.tables['session.enrollments'] = [enrollment()];
  h.tables['admin.batch_mentors'] = [{ batch_id: 'A', mentor_id: 'm', users: profile('m', 'mentor') }];
  h.tables['admin.enrollments'] = [{ ...enrollment('peer'), users: profile('peer') }];
}
test('contacts: unauthenticated and auth-error+user deny before elevation', async () => {
  for (const mode of ['missing', 'error']) { const h = harness(); contacts(h); if (mode === 'missing') h.user = null; else h.authError = { message: 'invalid' };
    assert.deepEqual(plain(await h.contacts()), []); assert.equal(h.adminCreated, 0); assert.equal(h.queries.length, 0); }
});
test('contacts: NULL/junior/invalid or inactive own enrollment denies before elevation', async () => {
  for (const tier of [null, 'junior', '', 'bogus']) { const h = harness(); contacts(h); h.tables['session.enrollments'][0].tier = tier;
    assert.deepEqual(plain(await h.contacts()), []); assert.equal(h.adminCreated, 0); }
  const h = harness(); contacts(h); h.tables['session.enrollments'][0].status = 'nonaktif'; await h.contacts(); assert.equal(h.adminCreated, 0);
});
test('contacts: error+own data denies before creating admin client', async () => {
  const h = harness(); contacts(h); h.tables['session.enrollments'] = { rows: [enrollment()], error: { message: 'failed' } };
  assert.deepEqual(plain(await h.contacts()), []); assert.equal(h.adminCreated, 0);
});
test('contacts: valid enrollment returns only mentor DTO, never peers or raw enrollment/profile extras', async () => {
  const h = harness(); contacts(h); const result = plain(await h.contacts()); assert.deepEqual(result.map(x => x.id), ['m']);
  assert.deepEqual(Object.keys(result[0]).sort(), ['avatar', 'email', 'id', 'name', 'role']);
  assert.ok(!JSON.stringify(result).includes('NOT_A_DTO_FIELD')); assert.equal(h.adminCreated, 1);
});
test('contacts: mixed NULL B/verified A limits the elevated mentor read to A', async () => {
  const h = harness(); contacts(h); h.tables['session.enrollments'].unshift(enrollment('u', 'B', null));
  h.tables['admin.batch_mentors'].push({ batch_id: 'B', mentor_id: 'm2', users: profile('m2', 'mentor') });
  const result = plain(await h.contacts()); assert.deepEqual(result.map(x => x.id), ['m']);
  const reads = h.queries.filter(q => q.kind === 'admin');
  assert.deepEqual(reads.map(q => q.table), ['batch_mentors']);
  assert.ok(reads[0].filters.some(([op, col, vals]) => op === 'in' && col === 'batch_id' && vals.length === 1 && vals[0] === 'A'));
});
test('contacts: failed mentor source with data returns no contacts', async () => {
  const h = harness(); contacts(h); h.tables['admin.batch_mentors'] = { rows: h.tables['admin.batch_mentors'], error: { message: 'failed' } };
  assert.deepEqual(plain(await h.contacts()), []);
});
test('contacts: peer source is not read; legitimate mentor remains', async () => {
  const h = harness(); contacts(h); h.tables['admin.enrollments'] = { rows: h.tables['admin.enrollments'], error: { message: 'failed' } };
  assert.deepEqual(plain(await h.contacts()).map(x => x.id), ['m']);
  assert.ok(!h.queries.some(q => q.kind === 'admin' && q.table === 'enrollments'));
});
test('contacts: revoked mentor role is excluded', async () => {
  const h = harness(); contacts(h); h.tables['admin.batch_mentors'][0].users.role = 'siswa';
  assert.deepEqual(plain(await h.contacts()), []);
});
test('contacts: legitimate expert/complete/bootcamp sources stay accessible', async () => {
  for (const tier of ['expert', 'complete', 'bootcamp']) { const h = harness(); contacts(h); h.tables['session.enrollments'][0].tier = tier;
    assert.deepEqual(plain(await h.contacts()).map(x => x.id), ['m']); }
});
test('contacts: session owner filter prevents using someone else enrollment', async () => {
  const h = harness(); contacts(h); h.tables['session.enrollments'] = [enrollment('other')]; await h.contacts(); assert.equal(h.adminCreated, 0);
});
test('reminder Server Actions: non-admin and NULL roles cannot access worker', async () => {
  for (const role of ['mentor', 'siswa', null, 'super_admin']) { const h = harness(); h.tables['session.users'][0].role = role;
    assert.equal((await h.load('actions').sendDailyClassReminders()).success, false);
    assert.deepEqual(plain((await h.load('actions').getTodayScheduledClassesWithStatus()).sessions), []); assert.equal(h.adminCreated, 0); }
});
test('reminder Server Actions: auth-error+user and profile-error+data rejected', async () => {
  for (const mode of ['auth', 'profile']) { const h = harness(); if (mode === 'auth') h.authError = { message: 'invalid' };
    else h.tables['session.users'] = { rows: [{ id: 'u', role: 'admin' }], error: { message: 'failed' } };
    assert.equal((await h.load('actions').sendDailyClassReminders()).success, false); assert.equal(h.adminCreated, 0); }
});
test('reminder Server Actions: verified admin can list/send; date export has no DB access', async () => {
  const h = harness(); assert.match(await h.load('actions').getTodayWibDateString(), /^\d{4}-\d{2}-\d{2}$/); assert.equal(h.adminCreated, 0);
  assert.equal((await h.load('actions').sendDailyClassReminders()).success, true); await h.load('actions').getTodayScheduledClassesWithStatus(); assert.equal(h.adminCreated, 2);
});
test('cron: no secret + no user rejected for GET AND POST, including forged scheduler header', async () => {
  for (const method of ['GET', 'POST']) { const h = harness(); h.user = null;
    const result = await h.load('route')[method](h.request('', { 'x-vercel-cron': '1' })); assert.equal(result.status, 401); assert.equal(h.adminCreated, 0); }
});
test('cron: configured secret mismatch and query spoof rejected', async () => {
  const h = harness(); h.user = null; h.cronSecret = 'fictional-test-secret';
  const res = await h.load('route').GET(h.request('?secret=wrong', { authorization: 'Bearer wrong', 'x-vercel-cron': '1' }));
  assert.equal(res.status, 401); assert.equal(h.adminCreated, 0);
});
test('cron: real configured bearer authorizes internal worker WITHOUT user session', async () => {
  const h = harness(); h.user = null; h.cronSecret = 'fictional-test-secret';
  const res = await h.load('route').POST(h.request('?date=2026-10-20&force=false', { authorization: 'Bearer fictional-test-secret' }));
  assert.equal(res.status, 200); assert.equal(res.body.data.success, true); assert.equal(h.adminCreated, 1);
  assert.equal(h.queries.some(q => q.kind === 'session'), false);
});
test('cron: legacy query no longer authorizes; verified admin fallback remains supported', async () => {
  const h = harness(); h.user = null; h.cronSecret = 'fictional-test-secret';
  assert.equal((await h.load('route').GET(h.request('?secret=fictional-test-secret'))).status, 401);
  const admin = harness(); assert.equal((await admin.load('route').POST(admin.request('', { origin: 'https://example.invalid' }, 'POST'))).status, 200); assert.equal(admin.adminCreated, 1);
});
test('cron: cookie admin GET, missing Origin and cross-site POST cannot send', async () => {
  for (const [method, headers] of [['GET', { origin: 'https://example.invalid' }], ['POST', {}], ['POST', { origin: 'https://evil.invalid' }]]) {
    const h = harness(); const res = await h.load('route')[method](h.request('', headers, method)); assert.equal(res.status, 403); assert.equal(h.adminCreated, 0);
  }
});
test('cron: unauthorized roles never reach internal worker without secret', async () => {
  for (const role of ['mentor', 'siswa', null]) { const h = harness(); h.tables['session.users'][0].role = role;
    assert.equal((await h.load('route').GET(h.request())).status, 403); assert.equal(h.adminCreated, 0); }
});
test('cron: invalid calendar dates and boolean values reject BEFORE elevation', async () => {
  for (const query of ['?date=2026-02-30', '?date=garbage', '?force=1', '?date=2026-13-01']) { const h = harness();
    const res = await h.load('route').POST(h.request(query, { origin: 'https://example.invalid' }, 'POST')); assert.equal(res.status, 400); assert.equal(h.adminCreated, 0); }
});
function scheduled(h) {
  h.tables['admin.sessions'] = [{ id: 's', batch_id: 'A', status: 'ongoing', scheduled_at: '2026-10-20T07:00:00+07:00', order_number: 1,
    title: 'Fixture', meeting_link: 'mock://meeting', batches: { name: 'A', programs: { name: 'Program' } } }];
  h.tables['admin.enrollments'] = [{ ...enrollment('verified'), users: profile('verified') }, { ...enrollment('legacy', 'A', null), users: profile('legacy') }];
  h.tables['admin.batch_mentors'] = [{ batch_id: 'A', mentor_id: 'm', users: profile('m', 'mentor') }];
}
test('worker: verified recipients only; NULL enrollment gets no meeting email/notification', async () => {
  const h = harness(); scheduled(h); const res = await h.load('worker').sendDailyClassReminders({ targetDate: '2026-10-20' });
  assert.equal(res.success, true); assert.deepEqual(h.emails.map(x => x.to), ['m@example.invalid', 'verified@example.invalid']);
  assert.deepEqual(h.notifications.map(x => x.userId), ['m', 'verified']); assert.equal(h.writes[0].payload.total_recipients, 2);
});
test('worker: recipient error+data denies ALL email/notification for that session', async () => {
  for (const table of ['admin.enrollments', 'admin.batch_mentors']) { const h = harness(); scheduled(h); h.tables[table] = { rows: h.tables[table], error: { message: 'failed' } };
    assert.equal((await h.load('worker').sendDailyClassReminders()).success, false); assert.equal(h.emails.length, 0); assert.equal(h.notifications.length, 0); }
});
test('worker: session error+data and dedupe lookup errors never send', async () => {
  for (const table of ['admin.sessions', 'admin.class_reminder_logs']) { const h = harness(); scheduled(h); h.tables[table] = { rows: h.tables[table] || [], error: { message: 'failed' } };
    assert.equal((await h.load('worker').sendDailyClassReminders()).success, false); assert.equal(h.emails.length, 0); }
});
test('worker: existing reminder skips, explicit authorized force still supported', async () => {
  const h = harness(); scheduled(h); h.tables['admin.class_reminder_logs'] = [{ session_id: 's', reminder_date: '2026-10-20', id: 'log' }];
  const skipped = await h.load('worker').sendDailyClassReminders({ targetDate: '2026-10-20' }); assert.equal(skipped.results[0].status, 'skipped'); assert.equal(h.emails.length, 0);
  const forced = await h.load('worker').sendDailyClassReminders({ targetDate: '2026-10-20', forceResend: true }); assert.equal(forced.totalEmailsSent, 2);
});
test('worker: invalid options rejected before admin client construction', async () => {
  const h = harness(); for (const value of [null, [], 'x', { forceResend: 'false' }, { targetDate: '2026-02-30' }]) {
    assert.equal((await h.load('worker').sendDailyClassReminders(value)).success, false);
  } assert.equal(h.adminCreated, 0);
});
test('worker schedule listing: error+data not returned as meeting details', async () => {
  const h = harness(); scheduled(h); h.tables['admin.sessions'] = { rows: h.tables['admin.sessions'], error: { message: 'failed' } };
  assert.deepEqual(plain((await h.load('worker').getTodayScheduledClassesWithStatus()).sessions), []);
});
