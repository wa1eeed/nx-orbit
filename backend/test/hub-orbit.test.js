'use strict';
/* NX Orbit: catalogue, one inbox two kinds (inquiry vs purchase), snapshot
 * items, inquiry conversion with a payment link, and Tap honesty — test-mode
 * captures confirm nothing, only a verified live CAPTURED webhook for the
 * exact amount marks an order paid. Tap is a local fake; nothing live. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

let pool, O, RQ, TAP, sys, app, server, base, fakeTap, charges;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const meta = { ip: '203.0.113.9', ua: UA, acceptLanguage: 'ar' };
let seq = 0;
const customer = () => ({ name: 'عميل اختبار', email: `orbit${++seq}@example.com`, phone: `055${String(1000000 + seq)}` });

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  O = require('../src/modules/orbit/service');
  RQ = require('../src/modules/requests/service');
  TAP = require('../src/modules/finance/tap');
  sys = require('../src/core/actor').systemActor('test');
  // local fake Tap
  charges = new Map();
  fakeTap = http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.method === 'POST' && req.url === '/charges') {
        const b = JSON.parse(body || '{}');
        const id = 'chg_' + crypto.randomBytes(6).toString('hex');
        const ch = { id, status: 'INITIATED', amount: b.amount, currency: b.currency,
          reference: { transaction: b.reference.transaction, order: b.reference.order, gateway: 'gw1', payment: 'pay1' },
          transaction: { url: `https://tap.example/pay/${id}`, created: '1700000000000' } };
        charges.set(id, ch);
        return res.end(JSON.stringify(ch));
      }
      const m = /^\/charges\/(chg_[A-Za-z0-9]+)$/.exec(req.url);
      if (req.method === 'GET' && m && charges.has(m[1])) return res.end(JSON.stringify(charges.get(m[1])));
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise(r => fakeTap.listen(0, '127.0.0.1', r));
  process.env.TAP_API_BASE = `http://127.0.0.1:${fakeTap.address().port}`;
  app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  if (server) server.close();
  if (fakeTap) fakeTap.close();
  if (pool) await pool.end();
  await H.dropDb();
});

async function setTap(mode) {
  const { seal } = require('../src/core/secrets');
  const { putSetting } = require('../src/core/settings');
  const secret = mode === 'live' ? 'sk_live_orbittest123456' : 'sk_test_orbittest123456';
  await putSetting({ query: pool.query.bind(pool) }, 'tap', { enabled: true, mode,
    test: { public_key: 'pk_test_orbittest123456', secret_key: seal('sk_test_orbittest123456') },
    live: { public_key: 'pk_live_orbittest123456', secret_key: seal('sk_live_orbittest123456') } });
  return secret;
}
async function webhook(charge, secret) {
  const hash = crypto.createHmac('sha256', secret).update(TAP.hashString(charge)).digest('hex');
  const r = await fetch(base + '/api/orbit/payments/webhooks/tap', { method: 'POST',
    headers: { 'content-type': 'application/json', hashstring: hash }, body: JSON.stringify(charge) });
  return { status: r.status, json: await r.json().catch(() => null) };
}

test('catalogue starts empty; drafts stay hidden; published needs a price', async () => {
  assert.deepEqual((await O.catalog()).items, []);
  await assert.rejects(() => O.saveProduct(sys, { slug: 'free-thing', name_ar: 'شيء', price_amount: 0, status: 'published' }), /price above zero/);
  await O.saveProduct(sys, { slug: 'draft-service', name_ar: 'خدمة مسودة', price_amount: 500, status: 'draft' });
  assert.deepEqual((await O.catalog()).items, []);
  const p = await O.saveProduct(sys, { slug: 'demo-service', name_ar: 'خدمة تجريبية للاختبار', name_en: 'Demo service',
    summary_ar: 'وصف مختصر', price_amount: 1150, vat_included: true, status: 'published',
    addons: [{ name_ar: 'إضافة اختبار', price_amount: 230 }] });
  assert.equal(p.addons.length, 1);
  const cat = await O.catalog();
  assert.equal(cat.items.length, 1);
  assert.equal(cat.items[0].slug, 'demo-service');
});

test('inquiry lands as inquiry; checkout without Tap keys waits quietly', async () => {
  const inq = await O.inquiry({ ...customer(), message: 'أبغى أعرف التفاصيل', interest: 'خدمة تجريبية' }, meta);
  assert.match(inq.ref, /^ORB-R-/);
  const list = await RQ.list(sys, { kind: 'inquiry' });
  assert.ok(list.items.some(i => i.ref_code === inq.ref && i.kind === 'inquiry' && !i.order));

  const addonId = (await O.productBySlug('demo-service')).item.addons[0].id;
  const out = await O.checkout({ slug: 'demo-service', qty: 2, addon_ids: [addonId], ...customer(), requirements: 'متطلبات الاختبار' }, meta);
  assert.equal(out.payment_status, 'awaiting_payment');
  assert.equal(out.payment_url, null);
  assert.equal(out.payment_error, 'payment_not_configured');
  assert.equal(out.total, 2530); // 1150*2 + 230, VAT included
  const detail = await RQ.get(sys, out.ref);
  assert.equal(detail.kind, 'purchase');
  assert.equal(detail.order.paid, false);
  assert.equal(detail.order.fulfillment_status, 'awaiting_payment');
  assert.equal(detail.order.items.length, 2);
  assert.equal(detail.order.vat_amount, 330);
  // snapshot: a later price edit never rewrites the sold order
  await O.saveProduct(sys, { slug: 'demo-service', name_ar: 'خدمة تجريبية للاختبار', price_amount: 9999, vat_included: true, status: 'published', addons: [] });
  const after = await RQ.get(sys, out.ref);
  assert.equal(after.order.total, 2530);
  assert.equal(after.order.items[0].unit_price, 1150);
  await O.saveProduct(sys, { slug: 'demo-service', name_ar: 'خدمة تجريبية للاختبار', name_en: 'Demo service',
    price_amount: 1150, vat_included: true, status: 'published', addons: [{ name_ar: 'إضافة اختبار', price_amount: 230 }] });
  const purchases = await RQ.list(sys, { kind: 'purchase' });
  assert.ok(purchases.items.every(i => i.kind === 'purchase' && i.order));
  assert.ok(purchases.items.some(i => i.ref_code === out.ref && i.order.paid === false));
});

test('inquiry converts in place to a purchase with a token payment link', async () => {
  const inq = await O.inquiry({ ...customer(), message: 'حوّلوني لطلب شراء' }, meta);
  const conv = await O.convertInquiry(sys, inq.ref, { product_slug: 'demo-service', qty: 1 });
  assert.match(conv.pay_url, /\/pay-order\/ORB-R-[A-Z0-9]{6}\?token=[a-f0-9]{48}$/);
  const token = new URL(conv.pay_url).searchParams.get('token');
  const view = await O.orderByToken(inq.ref, token);
  assert.equal(view.kind, 'purchase');
  assert.equal(view.converted, true);
  assert.equal(view.total, 1150);
  await assert.rejects(() => O.orderByToken(inq.ref, 'wrong-token'), /invalid payment link/);
  await assert.rejects(() => O.convertInquiry(sys, inq.ref, { product_slug: 'demo-service' }), /already a purchase/);
  const detail = await RQ.get(sys, inq.ref);
  assert.equal(detail.kind, 'purchase');
  assert.ok(detail.events.some(e => e.kind === 'order'));
});

test('test-mode capture confirms nothing; live capture pays, invoices, starts fulfilment', async () => {
  let secret = await setTap('test');
  const out = await O.checkout({ slug: 'demo-service', qty: 1, ...customer() }, meta);
  assert.ok(out.payment_url, 'test payment link issued');
  const chargeId = out.payment_url.split('/').pop();
  const ch = charges.get(chargeId);
  ch.status = 'CAPTURED';
  const wh = await webhook(ch, secret);
  assert.equal(wh.json.outcome, 'test_captured');
  let detail = await RQ.get(sys, out.ref);
  assert.equal(detail.order.paid, false);
  assert.equal(detail.order.fulfillment_status, 'awaiting_payment');

  secret = await setTap('live');
  const link = await O.newPaymentLink(sys, out.ref);
  const token = new URL(link.pay_url).searchParams.get('token');
  const pay = await O.payWithToken(out.ref, token);
  assert.ok(pay.payment_url);
  const live = charges.get(pay.payment_url.split('/').pop());
  live.status = 'CAPTURED';
  const bad = await webhook(live, 'sk_live_wrongsecret000000');
  assert.equal(bad.status, 401);
  const wh2 = await webhook(live, secret);
  assert.equal(wh2.json.outcome, 'paid');
  detail = await RQ.get(sys, out.ref);
  assert.equal(detail.order.paid, true);
  assert.equal(detail.order.fulfillment_status, 'in_progress');
  assert.match(detail.order.invoice_ref, /^ORB-INV-/);
  const dup = await webhook(live, secret);
  assert.equal(dup.json.duplicate, true);
  await assert.rejects(() => O.newPaymentLink(sys, out.ref), /already paid/);
  const delivered = await O.updateOrder(sys, out.ref, { fulfillment_status: 'delivered', delivery_note: 'سُلّم في الاختبار' });
  assert.equal(delivered.fulfillment_status, 'delivered');
});

test('amount mismatch never pays; refund guard holds', async () => {
  const secret = await setTap('live');
  const out = await O.checkout({ slug: 'demo-service', qty: 1, ...customer() }, meta);
  const ch = charges.get(out.payment_url.split('/').pop());
  ch.status = 'CAPTURED'; ch.amount = 1; // tampered amount at the gateway
  const wh = await webhook(ch, secret);
  assert.equal(wh.json.outcome, 'amount_mismatch');
  const detail = await RQ.get(sys, out.ref);
  assert.equal(detail.order.paid, false);
  await assert.rejects(() => O.updateOrder(sys, out.ref, { fulfillment_status: 'refunded' }), /only a paid order/);
  await assert.rejects(() => O.updateOrder(sys, out.ref, { fulfillment_status: 'in_progress' }), /not paid yet/);
});

test('public API: config, catalogue, inquiry, checkout, order by token', async () => {
  const cfg = await (await fetch(base + '/api/orbit/config')).json();
  assert.equal(cfg.site_name, 'NX Orbit');
  assert.match(cfg.blog_url, /blog\.orbit\.nx\.sa/);
  const cat = await (await fetch(base + '/api/orbit/catalog')).json();
  assert.ok(cat.items.some(i => i.slug === 'demo-service'));
  const inq = await fetch(base + '/api/orbit/inquiries', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ ...customer(), message: 'استفسار عبر API' }) });
  assert.equal(inq.status, 201);
  const co = await fetch(base + '/api/orbit/checkout', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ slug: 'demo-service', qty: 1, ...customer() }) });
  assert.equal(co.status, 201);
  const body = await co.json();
  assert.ok(body.token && body.payment_url);
  const view = await (await fetch(`${base}/api/orbit/orders/${body.ref}?token=${body.token}`)).json();
  assert.equal(view.kind, 'purchase');
  assert.equal(view.payment_status, 'awaiting_payment');
  const denied = await fetch(`${base}/api/orbit/orders/${body.ref}?token=nope`);
  assert.equal(denied.status, 403);
});

test('store settings: theme persists, contrast guard blocks pale accent, activity preset', async () => {
  const st = await O.updateStoreSettings(sys, { theme: 'light', shipping_flat: 30 });
  assert.equal(st.theme, 'light');
  assert.equal((await O.publicConfig()).theme, 'light');
  assert.equal((await O.publicConfig()).store.shipping_flat, 30);
  await assert.rejects(
    () => O.updateStoreSettings(sys, { brand: { accent: '#f6f8fc' } }), /4\.5:1/);
  const clinic = await O.updateStoreSettings(sys, { activity: 'clinic', apply_preset: true });
  assert.equal(clinic.modules.products, false);
  assert.equal(clinic.sections[0], 'booking');
  await O.updateStoreSettings(sys, { activity: 'general', apply_preset: true, theme: 'orbital' });
});

test('plans + subscribe: snapshot in inbox, awaiting payment, never active unpaid', async () => {
  await O.savePlan(sys, { slug: 'test-plan', name_ar: 'باقة اختبار', name_en: 'Test plan',
    price_monthly: 230, vat_included: true, status: 'published', features_ar: 'ميزة أولى\nميزة ثانية' });
  const plans = await O.publicPlans();
  assert.ok(plans.items.some(p => p.slug === 'test-plan'));
  const out = await O.subscribe({ slug: 'test-plan', ...customer() }, { ...meta, ip: '203.0.113.20' });
  assert.equal(out.kind, 'subscription');
  assert.equal(out.total, 230);
  const detail = await RQ.get(sys, out.ref);
  assert.equal(detail.kind, 'subscription');
  assert.equal(detail.order.item_kind, 'subscription');
  assert.equal(detail.order.items[0].kind, 'subscription');
  assert.equal(detail.order.subscription.status, 'awaiting_payment');
  const subs = await RQ.list(sys, { kind: 'subscription' });
  assert.ok(subs.items.some(i => i.ref_code === out.ref));
});

test('client accounts: register, login, profile links account + guest-email orders', async () => {
  const email = `client${++seq}@example.com`;
  const metaC = { ...meta, ip: '203.0.113.21' };
  const reg = await fetch(base + '/api/orbit/auth/register', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'عميل مسجل', email, phone: '0551234567', password: 'password-123' }) });
  assert.equal(reg.status, 201);
  const cookie = reg.headers.get('set-cookie');
  assert.match(cookie, /nx_orbit_client=/);
  assert.match(cookie, /HttpOnly/i);
  const dup = await fetch(base + '/api/orbit/auth/register', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'x', email, password: 'password-123' }) });
  assert.equal(dup.status, 409);
  const bad = await fetch(base + '/api/orbit/auth/login', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'wrong-password' }) });
  assert.equal(bad.status, 401);
  // logged-in checkout links by account; guest order with same email links too
  const co = await fetch(base + '/api/orbit/checkout', { method: 'POST',
    headers: { 'content-type': 'application/json', cookie, 'user-agent': UA },
    body: JSON.stringify({ slug: 'demo-service', qty: 1, name: 'عميل مسجل', email, phone: '0551234567' }) });
  assert.equal(co.status, 201);
  await O.checkout({ slug: 'demo-service', qty: 1, name: 'زائر', email, phone: '0551234567' }, metaC);
  await O.subscribe({ slug: 'test-plan', name: 'عميل مسجل', email, phone: '0551234567' }, { ...meta, ip: '203.0.113.22' });
  const profile = await (await fetch(base + '/api/orbit/account', { headers: { cookie } })).json();
  assert.equal(profile.client.email, email);
  assert.ok(profile.orders.length >= 3);
  assert.ok(profile.subscriptions.some(x => x.status === 'awaiting_payment'));
  const anon = await fetch(base + '/api/orbit/account');
  assert.equal(anon.status, 401);
});

test('physical: address + shipping snapshot, oversell guard, stock only on paid', async () => {
  await O.saveProduct(sys, { slug: 'test-physical', name_ar: 'منتج اختبار ملموس', price_amount: 115,
    vat_included: true, status: 'published', kind: 'physical', stock_qty: 3, weight_grams: 500, shipping_fee: 25 });
  const addr = { city: 'الرياض', district: 'النرجس', street: 'طريق الملك فهد', building: '12', postal_code: '13333' };
  await assert.rejects(() => O.checkout({ slug: 'test-physical', qty: 1, ...customer() }, { ...meta, ip: '203.0.113.34' }), /delivery address/);
  await assert.rejects(() => O.checkout({ slug: 'test-physical', qty: 9, ...customer(), delivery_address: addr }, { ...meta, ip: '203.0.113.35' }), /stock/);
  const secret = await setTap('live');
  const out = await O.checkout({ slug: 'test-physical', qty: 2, ...customer(), delivery_address: addr }, { ...meta, ip: '203.0.113.31' });
  assert.equal(out.total, 115 * 2 + 25);
  assert.equal(out.shipping_fee, 25);
  let detail = await RQ.get(sys, out.ref);
  assert.equal(detail.order.item_kind, 'physical');
  assert.equal(detail.order.delivery_address.city, 'الرياض');
  // unpaid: stock untouched
  assert.equal((await O.productBySlug('test-physical')).item.stock_qty, 3);
  const ch = charges.get(out.payment_url.split('/').pop());
  ch.status = 'CAPTURED';
  const wh = await webhook(ch, secret);
  assert.equal(wh.json.outcome, 'paid');
  assert.equal((await O.productBySlug('test-physical')).item.stock_qty, 1);
  detail = await RQ.get(sys, out.ref);
  assert.equal(detail.order.fulfillment_label, 'قيد التجهيز');
  const shipped = await O.updateOrder(sys, out.ref, { fulfillment_status: 'shipped' });
  assert.equal(shipped.fulfillment_label, 'تم الشحن');
  // flat shipping when product fee is null
  await O.saveProduct(sys, { slug: 'test-physical-flat', name_ar: 'منتج شحن موحد', price_amount: 100,
    vat_included: true, status: 'published', kind: 'physical', stock_qty: 5, shipping_fee: null });
  const flat = await O.checkout({ slug: 'test-physical-flat', qty: 1, ...customer(), delivery_address: addr }, { ...meta, ip: '203.0.113.32' });
  assert.equal(flat.shipping_fee, 30); // store flat fee set in settings test
});

test('booking: slots computed, capacity atomic, cancel frees, blackout closed', async () => {
  await O.saveBookingService(sys, { slug: 'test-clinic', name_ar: 'عيادة اختبار', duration_min: 30,
    slot_interval_min: 30, buffer_min: 0, capacity: 1, working_days: [0, 1, 2, 3, 4, 5, 6],
    start_time: '09:00', end_time: '11:00', price_amount: 0, status: 'published',
    blackout_dates: ['2099-01-01'] });
  const date = new Date(Date.now() + 7 * 86400e3).toISOString().slice(0, 10);
  const slots = await O.bookingSlots('test-clinic', date);
  assert.equal(slots.slots.length, 4);
  assert.ok(slots.slots.every(x => x.available && x.remaining === 1));
  const b1 = await O.createBooking({ slug: 'test-clinic', date, time: '09:00', ...customer() }, { ...meta, ip: '203.0.113.33' });
  assert.equal(b1.status, 'confirmed');
  assert.match(b1.ref, /^ORB-R-/);
  const after = await O.bookingSlots('test-clinic', date);
  assert.equal(after.slots[0].available, false);
  await assert.rejects(() => O.createBooking({ slug: 'test-clinic', date, time: '09:00', ...customer() }, { ...meta, ip: '203.0.113.36' }),
    /filled up/);
  const list = await O.listBookings(sys, { status: 'confirmed' });
  const mine = list.items.find(x => x.id === b1.booking_id);
  assert.ok(mine);
  await O.updateBookingStatus(sys, b1.booking_id, 'cancelled');
  const freed = await O.bookingSlots('test-clinic', date);
  assert.equal(freed.slots[0].available, true);
  const closed = await O.bookingSlots('test-clinic', '2099-01-01');
  assert.equal(closed.closed, true);
  assert.equal(closed.slots.length, 0);
});

test('SEO endpoints: sitemap, robots, llms, injected meta + JSON-LD', async () => {
  /* Platform surfaces describe the platform (modules, sectors, Google
     reputation, plans, FAQ) — never a tenant catalogue. */
  const sm = await (await fetch(base + '/sitemap.xml')).text();
  assert.match(sm, /<urlset/);
  assert.match(sm, /\/solutions\/clinics/);
  assert.doesNotMatch(sm, /\/services\/demo-service/);
  assert.doesNotMatch(sm, /<loc>[^<]*\/booking<\/loc>/);
  const robots = await (await fetch(base + '/robots.txt')).text();
  assert.match(robots, /Sitemap:/);
  const llms = await (await fetch(base + '/llms.txt')).text();
  assert.match(llms, /## Modules/);
  assert.match(llms, /#reputation/);
  assert.doesNotMatch(llms, /## Catalogue/);
  assert.doesNotMatch(llms, /demo-service/);
  const home = await (await fetch(base + '/')).text();
  assert.match(home, /application\/ld\+json/);
  assert.match(home, /rel="canonical"/);
  assert.match(home, /hreflang="en"/);
  const plans = await (await fetch(base + '/api/orbit/plans')).json();
  assert.ok(plans.items.some(p => p.slug === 'test-plan'));
  const booking = await (await fetch(base + '/api/orbit/booking-services')).json();
  assert.ok(booking.items.some(b => b.slug === 'test-clinic'));
});
