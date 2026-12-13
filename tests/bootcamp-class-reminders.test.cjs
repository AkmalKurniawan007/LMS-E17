const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function load(file, mocks) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '..', 'src/lib', file), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, {
    exports, process: { env: { NEXT_PUBLIC_APP_URL: 'https://lms.example.invalid' } }, console: { error() {} },
    require(name) {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected dependency ${name}`);
      return mocks[name];
    },
  });
  return exports;
}

const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [blocked, complete, unmarked, mentor, noEmail, ineligible] = [1, 2, 3, 4, 5, 6].map(uid);
const email = id => `${id}@example.invalid`;
const link = 'https://meeting.example.invalid/room';
const targetDate = '2026-12-09';
const { generateClassReminderEmailHtml } = load('email-service.ts', { nodemailer: {},
  '@/lib/app-settings.server': { getAppSettings: async () => ({ institutionName: 'Fixture', contactEmail: 'info@example.invalid' }) },
});

async function remind({ lookup, sessionType = 'online', meetingLink = link, sessionExtra = {}, students = [blocked, complete, unmarked, noEmail, ineligible] }) {
  const mails = new Map(), rpcCalls = [], notifications = [];
  const session = { id: uid(7), batch_id: uid(8), scheduled_at: `${targetDate}T08:00:00Z`,
    session_type: sessionType, meeting_link: meetingLink, order_number: 1, title: 'Sesi sintetis',
    batches: { name: 'Batch lama sintetis', program_id: uid(9) }, ...sessionExtra };
  const tables = {
    sessions: [session],
    batch_mentors: [{ mentor_id: mentor, users: { id: mentor, email: email(mentor), role: 'mentor' } }],
    // Blocked is receiving a reminder for a different (expert) enrollment, not their marked Bootcamp one.
    enrollments: students.map(user_id => ({ user_id, batch_id: session.batch_id, status: 'aktif',
      tier: user_id === complete ? 'bootcamp' : 'expert',
      users: { id: user_id, email: user_id === noEmail ? null : email(user_id) } })),
    class_reminder_logs: [],
    global_settings: { officeName: 'Kantor <E17>', officeAddress: 'Jl. A & B', officeMapsUrl: 'https://maps.app.goo.gl/abc' },
  };
  const admin = {
    from(table) {
      assert.ok(Object.hasOwn(tables, table), `Unexpected table ${table}`);
      const q = { select: () => q, eq: () => q, gte: () => q, lte: () => q, neq: () => q,
        upsert: async () => ({ error: null }),
        maybeSingle: async () => ({ data: tables[table], error: null }),
        then: resolve => Promise.resolve({ data: tables[table], error: null }).then(resolve) };
      return q;
    },
    async rpc(name, args) {
      rpcCalls.push([name, Array.from(args.p_user_ids)]);
      return lookup();
    },
  };
  const { sendDailyClassReminders } = load('class-reminders.server.ts', {
    'server-only': {},
    '@/utils/supabase/admin': { createAdminClient: () => admin },
    '@/lib/email-service': { generateClassReminderEmailHtml, sendEmail: async ({ to, html }) => mails.set(to, html) },
    '@/lib/notifications.server': { sendInAppNotification: async value => notifications.push(value) },
    '@/lib/session-location': load('session-location.ts', {}),
    '@/lib/enrollment-authority.server': { serviceEffectiveEnrollmentTier: async (_admin, row) => row.user_id === ineligible ? null : row.tier },
  });
  const result = await sendDailyClassReminders({ targetDate, forceResend: true });
  assert.equal(result.success, true);
  return { mails, rpcCalls, notifications };
}

function assertDashboardOnly(html) {
  assert.ok(html.includes('href="https://lms.example.invalid/siswa"'));
  assert.ok(!html.includes(link), 'Student email exposed a direct meeting link');
}

function assertMeetingLink(html) {
  assert.ok(html.includes(`href="${link}"`), 'Expected the usual direct meeting CTA');
}

test('one lookup for eligible student recipients, including a blocked user on an older batch', async () => {
  const { mails, rpcCalls, notifications } = await remind({ lookup: () => ({ data: [blocked], error: null }) });
  assertDashboardOnly(mails.get(email(blocked)));
  assertMeetingLink(mails.get(email(complete)));
  assertMeetingLink(mails.get(email(unmarked)));
  assertMeetingLink(mails.get(email(mentor)));
  assert.equal(mails.size, 4);
  assert.deepEqual(rpcCalls, [['bootcamp_reminder_blocked_users_v1', [blocked, complete, unmarked]]]);
  assert.equal(notifications.find(x => x.userId === blocked).actionUrl, '/siswa/courses');
});

test('healthy empty array preserves each student meeting CTA', async () => {
  const { mails } = await remind({ lookup: () => ({ data: [], error: null }) });
  for (const id of [blocked, complete, unmarked]) assertMeetingLink(mails.get(email(id)));
});

for (const [failure, lookup] of Object.entries({
  'error with data': () => ({ data: [], error: { message: 'synthetic lookup unavailable' } }),
  'throw': () => { throw Error('synthetic transport failure'); },
  'null data': () => ({ data: null, error: null }),
  'malformed array': () => ({ data: [mentor], error: null }),
})) {
  test(`hybrid lookup ${failure}: students get dashboard only and mentor retains meeting CTA`, async () => {
    const { mails } = await remind({ lookup, sessionType: 'HyBrId' });
    for (const id of [blocked, complete, unmarked]) assertDashboardOnly(mails.get(email(id)));
    assertMeetingLink(mails.get(email(mentor)));
  });
}

for (const [reason, options] of Object.entries({
  'offline session': { sessionType: 'Offline' },
  'no meeting link': { meetingLink: null },
  'no student recipients': { students: [noEmail, ineligible] },
})) {
  test(`skips the document lookup for ${reason}`, async () => {
    const { rpcCalls } = await remind(options);
    assert.deepEqual(rpcCalls, []);
  });
}

test('offline reminder shows escaped location and Maps link; invalid URL has no button', async () => {
  const luar = { session_type: 'offline', location_type: 'luar', location_name: '<b>Aula</b> & "Co"', location_maps_url: 'https://maps.app.goo.gl/x?a=1&b="2' };
  const { mails } = await remind({ lookup: async () => ({ data: [], error: null }), sessionType: 'offline', meetingLink: null, sessionExtra: luar });
  const html = mails.get(email(complete));
  assert.ok(html.includes('&lt;b&gt;Aula&lt;/b&gt; &amp; &quot;Co&quot;') && !html.includes('<b>Aula'));
  assert.ok(html.includes('href="https://maps.app.goo.gl/x?a=1&amp;b=&quot;2"'));
  const bad = await remind({ lookup: async () => ({ data: [], error: null }), sessionType: 'offline', meetingLink: null,
    sessionExtra: { ...luar, location_maps_url: 'javascript:alert(1)' } });
  assert.ok(!bad.mails.get(email(complete)).includes('Buka Google Maps'));
  const kantor = await remind({ lookup: async () => ({ data: [], error: null }), sessionType: 'offline', meetingLink: null, sessionExtra: { session_type: 'offline', location_type: 'kantor' } });
  const k = kantor.mails.get(email(complete));
  assert.ok(k.includes('Kantor &lt;E17&gt;') && k.includes('Jl. A &amp; B') && k.includes('href="https://maps.app.goo.gl/abc"'));
});
