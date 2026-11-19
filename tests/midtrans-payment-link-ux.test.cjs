// Offline actual-source behavior. No DB/provider/browser operations.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const original=require('node:fs').readFileSync(path.join(__dirname,'marketing-checkout-reliability.test.cjs'),'utf8');
const prefix=original.slice(0,original.indexOf('for(const n of [1,50])')).replace('load(file).default,props','(load(file).default || load(file).MidtransPaymentPanel),props');
const {harness,nodes,text,USER,PROGRAM,ORDER}=new Function('require','__dirname',prefix+'\nreturn {harness,nodes,text,USER,PROGRAM,ORDER};')(require,__dirname);
const file='src/components/marketing/checkout/MidtransPaymentPanel.tsx';
const redirectUrl='https://app.sandbox.midtrans.com/snap/v2/vtweb/link-ux';
const pending={contractVersion:2,provider:'midtrans',environment:'sandbox',orderId:ORDER,programId:PROGRAM,orderKind:'bundle',tierType:'expert',amount:200000,currency:'IDR',pricing:{catalogAmount:200000,creditAmount:0,ruleVersion:'verified-package-difference-v1',sourceOrderId:null},paymentState:'awaiting_payment',materialState:'unavailable',placementState:'pending',canPay:true,canReconcile:true,instructions:{mode:'snap',token:'link-ux',redirectUrl,clientKey:'SB-Mid-client-test'},reviewReason:null};
async function renderPanel(payment=pending){const h=harness();h.render(file,{payment});await h.settle();return {h,tree:h.render(file,{payment})};}

test('payment link keeps validated Sandbox href, new tab and same-origin guards',async()=>{
 const {tree}=await renderPanel();
 const links=nodes(tree).filter(n=>n.type==='a'&&n.props.href===redirectUrl);
 assert.equal(links.length,1);
 assert.equal(links[0].props.target,'_blank');
 assert.equal(links[0].props.rel,'noopener noreferrer');
 assert.equal(typeof links[0].props.onClick,'function');
 assert.match(text(links[0]),/^Lanjutkan pembayaran Sandbox yang sama$/);
 let prevented=0;links[0].props.onClick({preventDefault(){prevented++;}});assert.equal(prevented,0);
});

test('payment link is styled as visible primary action, not plain text',async()=>{
 const {tree}=await renderPanel();
 const link=nodes(tree).find(n=>n.type==='a'&&n.props.href===redirectUrl);
 assert.ok(link);
 const className=String(link.props.className||'');
 assert.match(className,/\binline-flex\b/, 'link must use button-like layout classes');
 assert.match(className,/\bbg-e17-primary\b/, 'link must use primary surface color');
 assert.notEqual(className.trim(),'', 'link must not be unstyled plain text');
});

test('invalid redirect still renders no payment link after styling change',async()=>{
 const {tree}=await renderPanel({...pending,instructions:{...pending.instructions,redirectUrl:'https://evil.example/snap/v2/vtweb/link-ux'}});
 assert.equal(nodes(tree).filter(n=>n.type==='a'&&/Lanjutkan pembayaran Sandbox yang sama/.test(text(n))).length,0);
});
