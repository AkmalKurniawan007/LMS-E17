'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const data=require('./fixtures/midtrans-enrollment-authority.json');
const code=fs.readFileSync(path.join(__dirname,'midtrans-owner-projection.test.cjs'),'utf8');
const {harness}=new Function('require','__dirname',code.slice(0,code.indexOf("test('owner projection"))+'\nreturn {harness};')(require,__dirname);
const {id,load}=require('./midtrans-task4-fixtures.cjs');
const validation=load('src/lib/payments/midtrans-checkout-validation.server.ts');
for(const entry of [{variant:'NULL-expert',replay:data.replay},...data.matrix])for(const valid of [true,false])test('SQL-derived '+entry.variant+' owner cards current '+valid,async()=>{
 const f=entry.replay,raw=valid?f.valid:f.current,authority=valid?f.authority_valid:f.authority_invalid;
 const identities=new Map([[f.users[0].id,id(1)],[f.marketing_programs[0].id,id(2)],[raw.order_id,id(3)],[f.enrollments[0].id,id(10)],[f.enrollments[0].batch_id,id(9)],[f.enrollments[0].batches.program_id,id(8)]]);
 const map=value=>JSON.parse(JSON.stringify(value),(_key,v)=>typeof v==='string'?(identities.get(v)||v):v);
 const mapped=map(f),current=map(raw),currentAuthority=map(authority);
 const payment=validation.toMidtransPaymentDTO(validation.parseMidtransRead(current),{isOwner:true,clientKey:'SB-Mid-client-local-dummy'});
 const h=harness({rows:mapped,payment,authorities:[currentAuthority]});
 const result=await h.api.getOwnedLearnerCards();assert.equal(result.success,true);
 if(currentAuthority.effective_tier){assert.equal(result.enrollments.length,1);assert.equal(result.enrollments[0].tier,currentAuthority.effective_tier);}
 else assert.deepEqual(result.enrollments,[]);
 assert.doesNotMatch(JSON.stringify(result.enrollments),/checkout_order_id|scope_hash|independent_tier|DUMMY_AUTHORITY_TX/);
});
