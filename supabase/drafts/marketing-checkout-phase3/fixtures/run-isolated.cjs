// Operator-only future engine harness. Source tests exercise refusal only.
// No env/config/DSN discovery. Requires an explicitly named disposable local DB.
const path = require('node:path');
const {spawn, spawnSync} = require('node:child_process');
function parse(argv) {
  const out = {};
  for (let n=0;n<argv.length;n++) {
    const key=argv[n];
    if (['--approved-isolated-run','--with-concurrency'].includes(key)) out[key]=true;
    else if (['--host','--port','--database','--user'].includes(key) && argv[n+1] && !argv[n+1].startsWith('--')) out[key]=argv[++n];
    else throw Error('Unknown or incomplete argument');
  }
  if (!out['--approved-isolated-run'] || !['127.0.0.1','::1'].includes(out['--host']) ||
    out['--database']!=='checkout_task2_synthetic' || out['--user']!=='postgres' ||
    !/^\d{1,5}$/.test(out['--port'] || '') || +out['--port']<1 || +out['--port']>65535)
    throw Error('REFUSED: explicit approval, local host, port, postgres user and checkout_task2_synthetic database required');
  return out;
}
function connection(c) {
  return ['-X','-w','-qAt','-v','ON_ERROR_STOP=1','--host',c['--host'],'--port',c['--port'],
    '--dbname',c['--database'],'--username',c['--user']];
}
const env={PATH:'/usr/bin:/bin',LANG:'C',PGCONNECT_TIMEOUT:'5',PGAPPNAME:'checkout-task2-synthetic'};
function run(c,sql) {
  const r=spawnSync('psql',connection(c),{input:sql,encoding:'utf8',env,cwd:__dirname,timeout:30000,maxBuffer:1024*1024});
  if(r.error || r.status!==0) throw Error('Isolated SQL failed: '+(r.error?.message || r.stderr));
  return r.stdout;
}
async function lockProbe(c,first,blocked,retry) {
  // Deterministic IPC barrier: B starts only AFTER A emitted marker while its
  // transaction remains open. No sleeps/polling; B must hit actual lock_timeout.
  const a=spawn('psql',connection(c),{env,cwd:__dirname,stdio:['pipe','pipe','pipe']});
  let output='',errors='';
  a.stderr.on('data',d=>{errors+=d;});
  a.on('error',e=>{errors+=e.message;});
  a.stdin.on('error',e=>{errors+=e.message;});
  const closed=new Promise((resolve,reject)=>{
    a.on('error',reject);a.on('close',code=>code===0?resolve():reject(Error(errors || 'Session A failed')));
  });
  // Observe early child failure even before the barrier promise is awaited.
  // The barrier/close checks still surface it as a failed engine scenario.
  closed.catch(()=>{});
  const ready=new Promise((resolve,reject)=>{
    a.stdout.on('data',d=>{output+=d;if(output.includes('TASK2_LOCKED'))resolve();});
    a.on('close',()=>reject(Error('Session A closed before barrier: '+errors)));
  });
  const timer=setTimeout(()=>a.kill('SIGTERM'),30000);
  try {
    a.stdin.write(first+'\n\\echo TASK2_LOCKED\n');
    await ready;
    run(c,blocked);
    a.stdin.end('COMMIT;\n\\q\n');
    await closed;
    run(c,retry);
  } finally {
    clearTimeout(timer);
    if(a.exitCode===null)a.kill('SIGTERM');
  }
}
async function main(argv) {
  const c=parse(argv); // MUST precede any child process/connection.
  const fs=require('node:fs');
  run(c,fs.readFileSync(path.join(__dirname,'acceptance_fixtures.sql'),'utf8'));
  if(c['--with-concurrency']) {
    const cases=require('./concurrency-cases.cjs');
    run(c,cases.seed);
    for(const stage of cases.stages) await lockProbe(c,stage.first,stage.blocked,stage.retry);
    run(c,cases.assertions);
    console.log('Synthetic concurrent ledger committed. Restore/destroy disposable DB; never delete payment history to rerun.');
  }
  console.log('Requested isolated SQL checks finished. This is not browser/provider/production authorization.');
}
module.exports={parse,main};
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=2;});
