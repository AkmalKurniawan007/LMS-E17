const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'marketing-checkout-reliability.test.cjs'),'utf8');
const {harness,nodes,text,id,USER,PROGRAM,ORDER,OTHER}=new Function('require','__dirname',source.slice(0,source.indexOf('for(const n of [1,50])')).replace('load(file).default,props','(load(file).default || load(file).MidtransPaymentPanel),props')+'\nreturn {harness,nodes,text,id,USER,PROGRAM,ORDER,OTHER};')(require,__dirname);
const page='src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx',paymentPage='src/app/[locale]/(marketing)/pembeli/payment/[orderId]/page.tsx';
const dto={contractVersion:2,provider:'midtrans',environment:'sandbox',orderId:ORDER,programId:PROGRAM,orderKind:'bundle',tierType:'expert',amount:200000,currency:'IDR',pricing:{catalogAmount:200000,creditAmount:0,ruleVersion:'verified-package-difference-v1',sourceOrderId:null},paymentState:'received',materialState:'available',placementState:'pending',canPay:false,canReconcile:true,instructions:null,reviewReason:null};
const row={id:ORDER,program_id:PROGRAM,program_name:'Course A',tier_type:'expert',tier_label:'Expert',status:'paid',created_at:'2026-01-01',canonical:true,canonicalPayment:dto};
const cards=(patch={})=>({success:true,ownerId:USER,orders:[row],videos:[],enrollments:[],programs:[{id:PROGRAM,name:'Course A',lms_program_id:OTHER}],grants:[],...patch});
for(const target of ['checkout','payment','learner','panel'])for(const mismatch of [false,true])test('early initial '+target+' mismatch '+mismatch,async()=>{
 let resolve;const h=harness({authRead:()=>new Promise(r=>resolve=r),cards:cards(),order:{id:ORDER,status:'paid',payment_method:'midtrans',midtransPayment:dto}});
 const file=target==='checkout'?undefined:target==='payment'?paymentPage:target==='learner'?page:'src/components/marketing/checkout/MidtransPaymentPanel.tsx';const props=target==='payment'?{params:{orderId:ORDER}}:target==='panel'?{payment:dto}:{};
 h.render(file,props);const work=h.settle();h.emitAuth('INITIAL_SESSION',mismatch?OTHER:USER);resolve({data:{user:{id:USER}},error:null});await work;await h.settle();const tree=h.render(file,props);
 if(target==='checkout')assert.equal(/Sesi berubah/.test(text(tree)),mismatch);
 else if(target==='payment')assert.equal(/Sesi berubah/.test(text(tree)),mismatch);
 else if(target==='learner')assert.equal(/Course A/.test(text(tree)),!mismatch);
 else assert.equal(/Sesi berubah/.test(text(tree)),mismatch);
});
for(const target of ['checkout','payment','learner','panel'])test('early NULL initial cannot disclose owner '+target,async()=>{let resolve;const h=harness({authRead:()=>new Promise(r=>resolve=r),cards:cards(),order:{id:ORDER,status:'paid',payment_method:'midtrans',midtransPayment:dto}});const file=target==='checkout'?undefined:target==='payment'?paymentPage:target==='learner'?page:'src/components/marketing/checkout/MidtransPaymentPanel.tsx';const props=target==='payment'?{params:{orderId:ORDER}}:target==='panel'?{payment:dto}:{};h.render(file,props);const work=h.settle();h.emitAuth('INITIAL_SESSION',null);resolve({data:{user:null},error:null});await work;await h.settle();const tree=h.render(file,props);assert.doesNotMatch(text(tree),/Course A|Pembayaran diterima/);});
for(const target of ['checkout','payment','learner','panel'])test('same owner initial after load retains '+target,async()=>{const h=harness({cards:cards(),order:{id:ORDER,status:'paid',payment_method:'midtrans',midtransPayment:dto}});const file=target==='checkout'?undefined:target==='payment'?paymentPage:target==='learner'?page:'src/components/marketing/checkout/MidtransPaymentPanel.tsx';const props=target==='payment'?{params:{orderId:ORDER}}:target==='panel'?{payment:dto}:{};await ready(h,file,props);h.emitAuth('INITIAL_SESSION',USER);await h.settle();const tree=h.render(file,props);assert.doesNotMatch(text(tree),/Sesi berubah/);if(target==='learner')assert.match(text(tree),/Course A/);});
for(const available of [false,true])test('independent modular survives only withheld full canonical '+available,async()=>{const parent={...row,id:OTHER,tier_type:'modular',order_kind:'modular',canonical:false,canonicalPayment:undefined};const h=harness({cards:cards({orders:[{...row,canonicalPayment:{...dto,materialState:available?'available':'unavailable'}},parent],grants:[{id:id(70),program_id:PROGRAM,module_id:id(71),checkout_order_id:OTHER,is_active:true,expires_at:null}]})});const tree=await ready(h);const composed=h.getState().find(v=>Array.isArray(v)&&v.some(o=>o?.id===ORDER));assert.equal(composed.some(o=>o.id===`modular-${PROGRAM}`),!available);if(!available){assert.match(text(tree),/Akses Modul/);assert.ok(nodes(tree).some(n=>n.type==='a'&&n.props.href===`/belajar-mandiri/${PROGRAM}`));}else assert.match(text(tree),/materi tersedia/);;});
async function ready(h,file=page,props={},exportName='default'){h.render(file,props,exportName);await h.settle();return h.render(file,props,exportName);}

const qrUrl = `https://api.sandbox.midtrans.com/v2/qris/${OTHER}/qr-code`;
const qrInvoice = {
  id: ORDER, program_id: PROGRAM, payment_method: 'midtrans', intent_id: OTHER, status: 'pending', amount: 200000,
  midtransCorePayment: { orderId: ORDER, programId: PROGRAM, amount: 200000, status: 'pending', method: 'qris', instructions: { method: 'qris', qrUrl } },
};
const snapFile = 'src/components/marketing/checkout/MidtransPaymentPanel.tsx';
const snapUrl = 'https://app.sandbox.midtrans.com/snap/v2/vtweb/owner-A';
const snapPayment = { ...dto, paymentState: 'awaiting_payment', materialState: 'unavailable', canPay: true,
  instructions: { mode: 'snap', token: 'owner-A', clientKey: 'SB-Mid-client-test', redirectUrl: snapUrl } };

for (const event of ['SIGNED_IN', 'TOKEN_REFRESHED']) {
  test(`resume ${event} keeps the verified QRIS invoice without reloading or creating it`, async () => {
    let reads = 0;
    const h = harness({ locale: 'en', order: () => { ++reads; return { success: true, order: qrInvoice }; } });
    const props = { params: { orderId: ORDER } };
    const qr = tree => nodes(tree).find(n => n.type === 'img')?.props.src;
    assert.equal(qr(await ready(h, paymentPage, props)), qrUrl);
    h.emitAuth(event, USER);
    await h.settle();
    const resumed = h.render(paymentPage, props);
    assert.doesNotMatch(text(resumed), /Your session changed/);
    assert.equal(qr(resumed), qrUrl);
    assert.equal(reads, 1);
    assert.equal(h.calls.some(c => ['core-create', 'midtrans-create'].includes(c[0])), false);
  });

  test(`resume ${event} keeps the verified Kelas Saya card and logged-in header`, async () => {
    const h = harness({ cards: cards() });
    const assertOwner = tree => {
      assert.equal(nodes(tree).find(n => n.type === 'header').props.isLoggedIn, true);
      assert.match(text(tree), /Course A/);
    };
    assertOwner(await ready(h));
    h.emitAuth(event, USER);
    await h.settle();
    assertOwner(h.render(page));
  });

  test(`resume ${event} keeps verified Snap instructions`, async () => {
    const h = harness();
    const props = { payment: snapPayment };
    const redirect = tree => nodes(tree).find(n => n.type === 'a' && n.props.href === snapUrl);
    assert.ok(redirect(await ready(h, snapFile, props, 'MidtransPaymentPanel')));
    h.emitAuth(event, USER);
    await h.settle();
    assert.ok(redirect(h.render(snapFile, props, 'MidtransPaymentPanel')));
  });

  test(`resume ${event} keeps verified QRIS checkout available`, async () => {
    const h = harness({ query: 'program=p&tier=expert', coreEnabled: ['qris'] });
    const methods = tree => nodes(tree).filter(n => n.type === 'input' && n.props.name === 'paymentMethodType').map(n => n.props.value);
    h.render(); await h.settle(); h.render(); await h.settle();
    assert.deepEqual(methods(h.render()), ['qris']);
    h.emitAuth(event, USER);
    await h.settle();
    const resumed = h.render();
    assert.doesNotMatch(text(resumed), /Sesi berubah/);
    assert.deepEqual(methods(resumed), ['qris']);
  });
}

test('resume events before owner verification cannot grant or later restore the fence', () => {
  const { initialOwnerContext } = harness().load('src/lib/initial-owner-context.ts');
  for (const event of ['SIGNED_IN', 'TOKEN_REFRESHED']) {
    let drops = 0;
    const fence = initialOwnerContext(() => { ++drops; });
    const session = { user: { id: USER } };
    fence.event('INITIAL_SESSION', session);
    fence.event(event, session);
    assert.equal(drops, 1, event);
    assert.equal(fence.resolve(USER), false, event);
    fence.event(event, session);
    assert.equal(fence.resolve(USER), false, event);
    assert.equal(drops, 1, event);
  }
});

test('resume exceptions cannot swallow real transitions, missing IDs or unrelated events', () => {
  const { initialOwnerContext } = harness().load('src/lib/initial-owner-context.ts');
  const session = id => ({ user: { id } });
  for (const [event, payload] of [
    ['SIGNED_OUT', null], ['SIGNED_OUT', session(USER)],
    ['SIGNED_IN', session(OTHER)], ['TOKEN_REFRESHED', session(OTHER)],
    ['SIGNED_IN', null], ['TOKEN_REFRESHED', {}], ['SIGNED_IN', session('')],
    ['TOKEN_REFRESHED', session(42)], ['USER_UPDATED', session(USER)], ['FUTURE_EVENT', session(USER)],
  ]) {
    let drops = 0;
    const fence = initialOwnerContext(() => { ++drops; });
    assert.equal(fence.resolve(USER), true);
    fence.event(event, payload);
    assert.equal(drops, 1, event);
    fence.event('SIGNED_IN', session(USER));
    assert.equal(fence.resolve(USER), false, event);
    assert.equal(drops, 1, event);
  }
  let drops = 0;
  const guest = initialOwnerContext(() => { ++drops; });
  assert.equal(guest.resolve(null), true);
  guest.event('SIGNED_IN', null);
  assert.equal(drops, 1);
});

for (const [locale, label, status] of [
  ['id', 'Lihat detail pembayaran', /Pembayaran diterima · materi tersedia · menunggu penempatan kelas/],
  ['en', 'View payment details', /Payment received · materials available · waiting for class placement/],
]) {
  test(`canonical card shows package, verified status and opens the original payment (${locale})`, async () => {
    const tree = await ready(harness({ locale, cards: cards() }));
    const link = nodes(tree).find(n => n.type === 'a' && n.props.href === `/pembeli/payment/${ORDER}`);
    assert.equal(text(link).trim(), label);
    const card = nodes(tree).find(n => n.type === 'article' && nodes(n).includes(link));
    assert.ok(nodes(card).some(n => n.type === 'h3' && text(n) === 'Course A'));
    assert.ok(nodes(card).some(n => n.type === 'p' && text(n) === 'Expert'));
    assert.match(text(card), status);
  });
}

test('canonical card never infers payment or learning access from an unverified paid row', async () => {
  const tree = await ready(harness({ cards: cards({ orders: [{ ...row, canonicalPayment: undefined }] }) }));
  assert.match(text(tree), /belum terverifikasi.*jangan membayar ulang/);
  const links = nodes(tree).filter(n => n.type === 'a').map(n => n.props.href);
  assert.ok(links.includes(`/pembeli/payment/${ORDER}`));
  assert.ok(!links.some(href => /^\/(?:kelas|belajar-mandiri)\//.test(href) || href === '/siswa/courses'));
});

const closedPayment = { ...dto, paymentState: 'closed', materialState: 'unavailable' };
const paymentLink = (tree, orderId) => nodes(tree).find(n => n.type === 'a' && n.props.href === `/pembeli/payment/${orderId}`);

for (const status of ['expired', 'cancelled']) {
  test(`Kelas Saya closed orders: hides verified ${status} without hiding the paid card for the same program`, async () => {
    const oldOrder = { ...row, id: OTHER, tier_label: 'Old QRIS', status, canonicalPayment: { ...closedPayment, orderId: OTHER } };
    const tree = await ready(harness({ cards: cards({ orders: [oldOrder, row] }) }));
    assert.ok(paymentLink(tree, ORDER));
    assert.ok(nodes(tree).some(n => n.type === 'a' && n.props.href === `/kelas/${PROGRAM}`));
    assert.doesNotMatch(text(tree), /Old QRIS/);
    assert.equal(paymentLink(tree, OTHER), undefined);
  });
}

for (const [scenario, status, canonicalPayment] of [
  ['live payment with terminal raw status', 'expired', snapPayment],
  ['closed DTO with nonterminal raw status', 'pending', closedPayment],
  ['paid raw row with contradictory closed DTO', 'paid', closedPayment],
  ['received payment with terminal raw status', 'cancelled', dto],
  ['terminal raw status without a verified DTO', 'expired', undefined],
  ['closed DTO with a review reason', 'expired', { ...closedPayment, reviewReason: 'provider_status_unknown' }],
  ['payment needs review', 'cancelled', { ...closedPayment, paymentState: 'needs_review' }],
  ['closed DTO for another order', 'expired', { ...closedPayment, orderId: OTHER }],
  ['closed DTO for another program', 'cancelled', { ...closedPayment, programId: OTHER }],
]) {
  test(`Kelas Saya closed orders: keeps ${scenario}`, async () => {
    const tree = await ready(harness({ cards: cards({ orders: [{ ...row, status, canonicalPayment }] }) }));
    assert.match(text(tree), /Course A/);
    assert.ok(paymentLink(tree, ORDER));
    if (canonicalPayment === dto) assert.ok(nodes(tree).some(n => n.type === 'a' && n.props.href === `/kelas/${PROGRAM}`));
  });
}

test('Kelas Saya closed orders: keeps the manual rejection proof action', async () => {
  const rejected = { ...row, status: 'rejected', canonical: false, canonicalPayment: undefined, rejected_reason: 'Please upload a legible receipt' };
  const tree = await ready(harness({ locale: 'en', cards: cards({ orders: [rejected] }) }));
  assert.match(text(tree), /Please upload a legible receipt/);
  assert.match(text(paymentLink(tree, ORDER)), /re-?upload/i);
});

test('Kelas Saya closed orders: shows the existing empty state when only hidden orders remain', async () => {
  const tree = await ready(harness({ cards: cards({ orders: [{ ...row, status: 'expired', canonicalPayment: closedPayment }] }) }));
  assert.ok(nodes(tree).some(n => n.type === 'a' && n.props.href === '/programs'));
});

for (const [locale, label] of [['id', 'Buka kelas aktif'], ['en', 'Open active class']]) {
  test(`canonical active class CTA links to the existing LMS courses route (${locale})`, async () => {
    const h = harness({ locale, cards: cards({ orders: [{ ...row, canonicalPayment: { ...dto, placementState: 'active' } }] }) });
    const tree = await ready(h);
    const destinations = nodes(tree).filter(n => n.type === 'a' && text(n) === label).map(n => n.props.href);
    assert.deepEqual(destinations, ['/siswa/courses']);
    assert.ok(fs.existsSync(path.join(__dirname, '../src/app/(lms)/(dashboard)', destinations[0], 'page.tsx')));
  });
}

for (const tier of ['junior', 'expert', 'complete']) {
  test(`canonical paid ${tier} without placement offers materials, not LMS`, async () => {
    const h = harness({ cards: cards({ orders: [{ ...row, tier_type: tier, canonicalPayment: { ...dto, tierType: tier } }] }) });
    const hrefs = nodes(await ready(h)).filter(n => n.type === 'a').map(n => n.props.href);
    assert.ok(hrefs.includes(`/kelas/${PROGRAM}`));
    assert.ok(!hrefs.some(href => /\/(?:dashboard|siswa|belajar-mandiri)(?:\/|$)/.test(href)));
  });
}
for(const material of ['available','unavailable'])test('actual learner canonical '+material+' separates materials from placement',async()=>{const h=harness({cards:cards({orders:[{...row,canonicalPayment:{...dto,materialState:material}}]})});const tree=await ready(h);assert.match(text(tree),material==='available'?/materi tersedia · menunggu penempatan/:/materi belum tersedia/);assert.equal(nodes(tree).some(n=>n.type==='a'&&n.props.href===`/kelas/${PROGRAM}`),material==='available');assert.equal(nodes(tree).some(n=>n.type==='a'&&['/dashboard','/siswa/courses'].includes(n.props.href)),false);});
test('actual learner independent video survives canonical withheld order',async()=>{const h=harness({cards:cards({orders:[{...row,canonicalPayment:{...dto,materialState:'unavailable'}}],videos:[{program_id:PROGRAM,tier:'junior',granted_at:'2026-01-01',expires_at:null}]})});assert.match(text(await ready(h)),/Self Paced/);});
test('actual learner delayed owner projection cannot restore header/cards after auth flip',async()=>{let resolve;const h=harness({cards:()=>new Promise(r=>resolve=r)});h.render(page);await h.settle();h.emitAuth('SIGNED_IN',OTHER);h.emitAuth('TOKEN_REFRESHED',USER);resolve(cards({enrollments:[{tier:'expert',batches:{program_id:OTHER}}]}));await h.settle();const tree=h.render(page);assert.doesNotMatch(text(tree),/Course A/);const header=nodes(tree).find(n=>n.type==='header');assert.equal(header.props.hasLmsAccess,false);assert.equal(header.props.isLoggedIn,false);});
test('actual parent payment delayed A instructions cannot mount after logout and same-owner sign-in',async()=>{let resolve;const h=harness({order:()=>new Promise(r=>resolve=r)});h.render(paymentPage,{params:{orderId:ORDER}});await h.settle();h.emitAuth('SIGNED_OUT',null);h.emitAuth('SIGNED_IN',USER);resolve({success:true,order:{id:ORDER,status:'awaiting_payment',amount:200000,payment_method:'midtrans',midtransPayment:{...dto,paymentState:'awaiting_payment',canPay:true,instructions:{mode:'snap',token:'owner-A',clientKey:'SB-Mid-client-test',redirectUrl:'https://app.sandbox.midtrans.com/snap/v2/vtweb/owner-A'}}}});await h.settle();const tree=h.render(paymentPage,{params:{orderId:ORDER}});assert.match(text(tree),/Sesi berubah/);assert.doesNotMatch(JSON.stringify(tree),/owner-A/);});
test('mounted Midtrans panel drops instructions on real auth emit and rejects delayed reconcile',async()=>{
 let resolve;const paying={...dto,paymentState:'awaiting_payment',materialState:'unavailable',canPay:true,instructions:{mode:'snap',token:'owner-A',clientKey:'SB-Mid-client-test',redirectUrl:'https://app.sandbox.midtrans.com/snap/v2/vtweb/owner-A'}};
 const file='src/components/marketing/checkout/MidtransPaymentPanel.tsx',props={payment:paying};const h=harness({midtransReconcile:()=>new Promise(r=>resolve=r)});let tree=await ready(h,file,props);assert.match(JSON.stringify(tree),/owner-A/);nodes(tree).find(n=>n.type==='button'&&/Periksa Status/.test(text(n))).props.onClick();await h.settle();h.emitAuth('SIGNED_OUT',null);resolve({success:true,payment:paying});await h.settle();tree=h.render(file,props);assert.doesNotMatch(JSON.stringify(tree),/owner-A/);assert.match(text(tree),/Sesi berubah/);
});
test('actual initial checkout pending A read cannot restore state after auth event',async()=>{let resolve;const h=harness({query:'program=p&tier=expert',pendingRead:()=>new Promise(r=>resolve=r)});h.render();await h.settle();h.emitAuth('SIGNED_OUT',null);resolve({success:true,order:{id:ORDER,program_id:PROGRAM,status:'pending'}});await h.settle();const tree=h.render();assert.doesNotMatch(text(tree),/Perbarui & Lanjutkan/);
 const h2=h;assert.equal(h2.calls.filter(c=>c[0]==='from'&&c[1]==='checkout_orders').length,0);assert.equal(h.calls.filter(c=>c[0]==='bundle').length,0);});

// Merged placed-class card: one card per placed class, in the bottom active section.
const BATCH = '00000000-0000-4000-8000-0000000000b1';
const placedRow = { ...row, placement: { state: 'placed', batchId: BATCH }, batchName: 'Batch 7', canonicalPayment: { ...dto, placementState: 'active' } };
const hrefs = tree => nodes(tree).filter(n => n.type === 'a').map(n => n.props.href);
for (const [locale, enter, material, details, status] of [
  ['id', 'Masuk Kelas', 'Tonton Video', 'Lihat detail pembayaran', /Pembayaran diterima · materi tersedia · kelas aktif/],
  ['en', 'Enter class', 'Watch Videos', 'View payment details', /Payment received · materials available · class active/],
]) test(`placed class renders exactly one merged card with all four actions (${locale})`, async () => {
  const tree = await ready(harness({ locale, cards: cards({ orders: [placedRow] }) }));
  const sections = nodes(tree).filter(n => n.type === 'section' && /Course A/.test(text(n)) && nodes(n).some(m => m.type === 'a' && m.props.href === `/pembeli/payment/${ORDER}`));
  // No top canonical section: every section holding the payment link must be the bottom active section.
  assert.equal(nodes(tree).filter(n => n.type === 'h2' && text(n) === 'Course A').length, 0);
  assert.equal(nodes(tree).filter(n => n.type === 'h3' && text(n) === 'Course A').length, 1);
  assert.equal(hrefs(tree).filter(h => h === `/pembeli/payment/${ORDER}`).length, 1);
  assert.equal(hrefs(tree).filter(h => h === `/kelas/${PROGRAM}`).length, 1);
  const card = nodes(tree).find(n => n.type === 'div' && nodes(n).some(m => m.type === 'h3' && text(m) === 'Course A') && nodes(n).some(m => m.type === 'a' && m.props.href === '/siswa'));
  assert.ok(card);
  assert.match(text(card), status);
  assert.ok(nodes(card).some(n => n.type === 'a' && text(n).trim() === details && n.props.href === `/pembeli/payment/${ORDER}`));
  assert.ok(nodes(card).some(n => n.type === 'a' && n.props.href === `/kelas/${PROGRAM}` && text(n).trim() === material));
  const enterLinks = nodes(card).filter(n => n.type === 'a' && text(n).trim() === enter);
  assert.equal(enterLinks.length, 1);
  assert.equal(enterLinks[0].props.href, '/siswa');
  assert.ok(!hrefs(tree).some(h => h.startsWith('/siswa/courses')));
  assert.equal(nodes(tree).filter(n => n.type === 'a' && text(n).trim() === enter).length, 1);
});

test('placed class with unverified payment still merges, without materials', async () => {
  const tree = await ready(harness({ cards: cards({ orders: [{ ...placedRow, canonicalPayment: undefined }] }) }));
  assert.equal(nodes(tree).filter(n => n.type === 'h2' && text(n) === 'Course A').length, 0);
  assert.match(text(tree), /belum terverifikasi/);
  assert.ok(!hrefs(tree).some(h => /^\/(?:kelas|belajar-mandiri)\//.test(h)));
});

test('Kelas Saya counts paid Paket 1 and waiting Paket 2 in Active Classes, not an unpaid order', async () => {
  const unpaidId = id(79);
  const paket1 = { ...row, id: OTHER, tier_type: 'junior', tier_label: 'Paket 1',
    canonicalPayment: { ...dto, orderId: OTHER, tierType: 'junior', placementState: 'not_applicable' } };
  const paket2 = { ...row, tier_label: 'Paket 2', placement: { state: 'waiting', reason: 'no_open_batch' } };
  const unpaid = { ...row, id: unpaidId, status: 'pending', tier_label: 'Unpaid',
    canonicalPayment: { ...dto, orderId: unpaidId, paymentState: 'awaiting_payment', materialState: 'unavailable' } };
  // Same program, separate purchases: the legacy one-card-per-program rule must not apply.
  const tree = await ready(harness({ locale: 'en', cards: cards({ orders: [paket1, paket2, unpaid] }) }));
  const elements = nodes(tree);
  const active = elements.find(n => n.type === 'section' && nodes(n).some(m =>
    m.type === 'h2' && text(m) === 'Active Classes & Ready to Learn'));
  assert.ok(active);
  assert.ok(nodes(active).some(n => n.type === 'span' && text(n) === '2'), 'both paid orders must count');
  for (const [order, message] of [
    [paket1, /Payment received · materials available · class not included in this purchase/],
    [paket2, /Payment received · materials available · waiting for class placement/],
  ]) {
    const details = paymentLink(tree, order.id);
    const card = nodes(active).find(n => n.type === 'article' && nodes(n).includes(details));
    assert.ok(card, `${order.tier_label} must be inside Active Classes`);
    assert.match(text(card), message);
    assert.ok(nodes(card).some(n => n.type === 'p' && text(n) === order.tier_label));
    assert.ok(nodes(card).some(n => n.type === 'a' && n.props.href === `/kelas/${PROGRAM}` && text(n).trim() === 'Watch Videos'));
    assert.equal(hrefs(tree).filter(href => href === `/pembeli/payment/${order.id}`).length, 1);
    assert.equal(nodes(card).some(n => n.props.role === 'status' && text(n) === 'Waiting for class schedule'), order === paket2);
    assert.ok(!hrefs(card).some(href => href.startsWith('/siswa')));
  }
  const unpaidCard = elements.find(n => n.type === 'section' && nodes(n).includes(paymentLink(tree, unpaidId)));
  assert.ok(unpaidCard);
  assert.notEqual(unpaidCard, active);
  assert.ok(elements.indexOf(unpaidCard) < elements.findIndex(n => n.type === 'h1' && text(n) === 'My Classes'));
  assert.match(text(unpaidCard), /Waiting for payment.*do not make a new payment/);
  assert.ok(!hrefs(unpaidCard).some(href => /^\/(?:kelas|belajar-mandiri)\//.test(href)));
});

test('owner mismatch hides the merged placed-class card', async () => {
  let resolve;
  const h = harness({ authRead: () => new Promise(r => resolve = r), cards: cards({ orders: [placedRow] }) });
  h.render(page, {});
  const work = h.settle(); h.emitAuth('INITIAL_SESSION', OTHER); resolve({ data: { user: { id: USER } }, error: null }); await work; await h.settle();
  const tree = h.render(page, {});
  assert.doesNotMatch(text(tree), /Course A/);
  assert.ok(!hrefs(tree).includes('/siswa'));
});
