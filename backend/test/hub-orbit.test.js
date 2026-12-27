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
