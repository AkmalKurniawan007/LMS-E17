const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {load}=require('./midtrans-task4-fixtures.cjs');
const midtrans=load('src/lib/payments/midtrans.server.ts');
test('raw SHA512 signature verifies exact strings, rejects amount tamper and malformed payload',()=>{
 const key='SB-Mid-server-test';const p={order_id:'order',status_code:'200',gross_amount:'100.00'};
 p.signature_key=crypto.createHash('sha512').update(p.order_id+p.status_code+p.gross_amount+key).digest('hex');
 assert.equal(midtrans.verifyMidtransNotification(p,key),true);
 assert.equal(midtrans.verifyMidtransNotification({...p,gross_amount:'1.00'},key),false);
 for(const bad of [null,{}, {...p,signature_key:'short'}])assert.equal(midtrans.verifyMidtransNotification(bad,key),false);
});
test('unsafe fulfillment export removed; unbound creation/inquiry fail closed',async()=>{
 assert.equal(midtrans.fulfillPaidOrder,undefined);
 await assert.rejects(midtrans.createSnapTransaction({orderId:'order',amount:1}),/Canonical/);
 await assert.rejects(midtrans.getMidtransTransactionStatus('order',{}),/Canonical/);
});
test('canonical actions delegate exact arguments without extra authority; no legacy gateway wrappers exported',async()=>{
 const calls=[];
 const actions=load('src/app/[locale]/(marketing)/checkout/actions.ts',{'@/lib/payments/midtrans-checkout.server':{
 startMidtransCheckout:async input=>{assert.deepEqual(input,{programId:'x',tierType:'expert'});calls.push('start');return {success:false};},
 reconcileMidtransPayment:async id=>{assert.equal(id,'x');calls.push('reconcile');return {success:false};},
 }});
 assert.equal((await actions.createMidtransCheckoutAction({programId:'x',tierType:'expert'})).success,false);
 assert.equal((await actions.reconcileMidtransPaymentAction('x')).success,false);
 assert.deepEqual(calls,['start','reconcile']);
 for(const name of ['getGatewayReadinessAction','createGatewayCheckoutAction','getGatewayPaymentAction','reconcileGatewayPaymentAction','reconcileGatewayPaymentAsAdminAction','cancelGatewayCheckoutAction'])assert.equal(actions[name],undefined,name);
});
