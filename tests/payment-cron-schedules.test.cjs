const {test}=require('node:test');
const assert=require('node:assert/strict');
const {timingSafeEqual}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {load}=require('./midtrans-task4-fixtures.cjs');

for(const [path,worker,exported] of [
  ['daily-class-reminder','@/lib/class-reminders.server','sendDailyClassReminders'],
  ['admin-payment-whatsapp','@/lib/notifications/admin-payment-whatsapp.server','drainAdminPaymentWhatsapp'],
])test(`${path}: only nonblank Bearer uses constant-time comparison; admin POST still works`,async t=>{
  t.after(()=>delete process.env.CRON_SECRET);
  const compare=t.mock.fn(timingSafeEqual),run=t.mock.fn(async()=>({}));
  let admin=false;
  const {GET,POST}=load(`src/app/api/cron/${path}/route.ts`,{
    'node:crypto':{timingSafeEqual:compare},
    'next/server':{NextResponse:Response},
    '@/utils/marketing-admin-auth':{verifyMarketingAdmin:async()=>admin?{ok:true}:{ok:false,status:401}},
    [worker]:{[exported]:run,isReminderOptions:()=>true},
  });
  const request=(secret,query='')=>({url:`https://example.test/api/cron/${path}${query}`,method:'GET',headers:{get:()=>secret}});
  for(const secret of ['', '  ', 'foo bar']){
    process.env.CRON_SECRET=secret;
    assert.equal((await GET(request(`Bearer ${secret}`))).status,401);
  }
  process.env.CRON_SECRET='dummy-key';
  assert.equal((await GET(request(null,'?secret=dummy-key'))).status,401);
  assert.equal((await GET(request('Bearer dummy-kex'))).status,401);
  assert.equal((await GET(request('Bearer short'))).status,401);
  assert.equal((await GET(request('Bearer dummy-key'))).status,200);
  assert.equal(compare.mock.callCount(),2);
  assert.equal(run.mock.callCount(),1);
  admin=true;
  assert.equal((await POST(new Request('https://example.test/x',{method:'POST',headers:{origin:'https://example.test'}}))).status,200);
});

test('Vercel only adds the verified daily registration cleanup schedule',()=>{
  const config=JSON.parse(readFileSync('vercel.json','utf8'));
  assert.deepEqual(config.crons,[
    {path:'/api/cron/daily-class-reminder',schedule:'0 0 * * *'},
    {path:'/api/cron/midtrans-reconcile',schedule:'30 17 * * *'},
    {path:'/api/cron/registration-orphans',schedule:'0 19 * * *'},
  ]);
});
