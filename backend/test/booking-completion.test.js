'use strict';
/* Booking completion (2026-12-30, migration 097): branches with their own
 * hours/services/capacity, card hold (Tap authorize/capture/void),
 * deposit, policy-driven automatic refund inside/outside the deadline,
 * WhatsApp reminders on the business's own integration with an honest
 * email/panel fallback, and strict tenant isolation (foreign branch /
 * booking ids answer 404). Isolated throwaway PostgreSQL; Tap and
 * WhatsApp are local fakes — nothing live is touched. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

let pool, server, base, O, TAP, sys, A, B;
let fakeTap, fakeWa, charges, authorizes, refunds, waSent;
const PW = 'tenant-pass-1234';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
let seq = 0;
const customer = (email) => ({ name: 'عميل حجز اختبار',
  email: email || `booking${++seq}@example.com`,
  phone: `055${String(2000000 + (++seq))}` });
const metaFor = (tenant) => ({ ip: `203.0.113.${10 + (seq % 200)}`, ua: UA,
  acceptLanguage: 'ar', tenant_id: tenant.id });
const futureDate = (days) => new Date(Date.now() + days * 86400e3).toISOString().slice(0, 10);

async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method, redirect: 'manual',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* html */ }
  return { status: r.status, json, text, setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (setCookie, name) => {
  const m = new RegExp(`${name}=([^;]+)`).exec(setCookie || '');
  return m ? `${name}=${m[1]}` : null;
};
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`, password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const tenant = r.json.tenant;
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled, limits)
     VALUES ($1,'bookings',true,'{"booking_services":null}'::jsonb)
     ON CONFLICT (tenant_id, module) DO UPDATE
       SET enabled=true, limits='{"booking_services":null}'::jsonb`, [tenant.id]);
  return { cookie: cookieOf(r.setCookie, 'orbit_tenant'), tenant, slug,
    id: tenant.id };
}
async function setTenantTap(tenant, secret) {
  const { seal } = require('../src/core/secrets');
  await pool.query(`UPDATE saas_tenants SET tap_enabled=true, tap_mode='live',
      tap_live_public_key='pk_live_bookingtest123', tap_live_secret_sealed=$2
    WHERE id=$1`, [tenant.id, seal(secret)]);
}
async function tapWebhook(obj, secret) {
  const hash = crypto.createHmac('sha256', secret).update(TAP.hashString(obj)).digest('hex');
  const r = await fetch(base + '/api/orbit/payments/webhooks/tap', { method: 'POST',
    headers: { 'content-type': 'application/json', hashstring: hash },
    body: JSON.stringify(obj) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const bookingRow = async (id) => (await pool.query(
  'SELECT * FROM orbit_bookings WHERE id=$1', [id])).rows[0];

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  O = require('../src/modules/orbit/service');
  TAP = require('../src/modules/finance/tap');
  sys = require('../src/core/actor').systemActor('test');
  charges = new Map(); authorizes = new Map(); refunds = []; waSent = [];
  fakeTap = http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      const b = body ? JSON.parse(body) : {};
      if (req.method === 'POST' && req.url === '/charges') {
        const id = 'chg_' + crypto.randomBytes(6).toString('hex');
        const fromHold = String((b.source && b.source.id) || '').startsWith('auth_');
        const ch = { id, status: fromHold ? 'CAPTURED' : 'INITIATED',
          amount: b.amount, currency: b.currency,
          reference: { transaction: b.reference.transaction, order: b.reference.order,
            gateway: 'gw1', payment: 'pay1' },
          transaction: { url: `https://tap.example/pay/${id}`, created: '1700000000000' } };
        charges.set(id, ch);
        return res.end(JSON.stringify(ch));
      }
      if (req.method === 'POST' && req.url === '/authorize') {
        const id = 'auth_' + crypto.randomBytes(6).toString('hex');
        const failed = String(b.customer && b.customer.email || '').startsWith('fail-hold');
        const auth = { id, status: failed ? 'DECLINED' : 'INITIATED',
          amount: b.amount, currency: b.currency,
          customer: { id: 'cus_bookingtest1' },
          reference: { transaction: b.reference.transaction, order: b.reference.order,
            gateway: 'gw1', payment: 'pay1' },
          transaction: { url: `https://tap.example/hold/${id}`, created: '1700000000000' } };
        authorizes.set(id, auth);
        return res.end(JSON.stringify(auth));
      }
      const voidM = /^\/authorize\/(auth_[A-Za-z0-9]+)\/void$/.exec(req.url);
      if (req.method === 'POST' && voidM && authorizes.has(voidM[1])) {
        const auth = authorizes.get(voidM[1]);
        auth.status = 'VOID';
        return res.end(JSON.stringify(auth));
      }
      if (req.method === 'POST' && req.url === '/refunds') {
        const refund = { id: 'ref_' + crypto.randomBytes(6).toString('hex'),
          status: 'REFUNDED', charge_id: b.charge_id, amount: b.amount,
          currency: b.currency, reason: b.reason };
        refunds.push(refund);
        return res.end(JSON.stringify(refund));
      }
      const chM = /^\/charges\/(chg_[A-Za-z0-9]+)$/.exec(req.url);
      if (req.method === 'GET' && chM && charges.has(chM[1])) {
        return res.end(JSON.stringify(charges.get(chM[1])));
      }
      const auM = /^\/authorize\/(auth_[A-Za-z0-9]+)$/.exec(req.url);
      if (req.method === 'GET' && auM && authorizes.has(auM[1])) {
        return res.end(JSON.stringify(authorizes.get(auM[1])));
      }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise(r => fakeTap.listen(0, '127.0.0.1', r));
  process.env.TAP_API_BASE = `http://127.0.0.1:${fakeTap.address().port}`;
  fakeWa = http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      waSent.push({ url: req.url, auth: req.headers.authorization,
        body: body ? JSON.parse(body) : {} });
      res.end(JSON.stringify({ messages: [{ id: 'wamid.test' + waSent.length }] }));
    });
  });
  await new Promise(r => fakeWa.listen(0, '127.0.0.1', r));
  process.env.WHATSAPP_API_BASE = `http://127.0.0.1:${fakeWa.address().port}`;
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('booking-a');
  B = await register('booking-b');
  await setTenantTap(A, 'sk_live_bookingtenantA123');
  // B deliberately has no Tap keys and no WhatsApp integration.
});
test.after(async () => {
  if (server) server.close();
  if (fakeTap) fakeTap.close();
  if (fakeWa) fakeWa.close();
  if (pool) await pool.end();
  await H.dropDb();
});

let branchNorth; let branchSouth; let branchB;
test('branches: own hours/services, capacity isolated per branch, foreign branch 404', async () => {
  branchNorth = await O.saveBranchFor(A.id, { slug: 'north', name_ar: 'فرع الشمال',
    address_ar: 'حي الشمال', working_days: [0, 1, 2, 3, 4, 5, 6],
    start_time: '09:00', end_time: '11:00', status: 'published' }, 'test');
  branchSouth = await O.saveBranchFor(A.id, { slug: 'south', name_ar: 'فرع الجنوب',
    address_ar: 'حي الجنوب', working_days: [0, 1, 2, 3, 4, 5, 6],
    start_time: '16:00', end_time: '18:00', status: 'published' }, 'test');
  branchB = await O.saveBranchFor(B.id, { slug: 'b-main', name_ar: 'فرع ب',
    working_days: [0, 1, 2, 3, 4, 5, 6], start_time: '09:00', end_time: '17:00',
    status: 'published' }, 'test');
  await O.saveBookingServiceFor(A.id, { slug: 'clinic', name_ar: 'كشف تجريبي',
    duration_min: 30, slot_interval_min: 30, capacity: 1,
    working_days: [0, 1, 2, 3, 4, 5, 6], start_time: '09:00', end_time: '17:00',
    price_amount: 200, vat_included: true, payment_mode: 'deposit',
    deposit_percent: 25, status: 'published',
    branch_ids: [branchNorth.id, branchSouth.id] }, 'test');
  const date = futureDate(7);
  const north = await O.bookingSlots('clinic', date, { tenant_id: A.id }, branchNorth.id);
  assert.deepEqual(north.slots.map(s => s.time), ['09:00', '09:30', '10:00', '10:30']);
  const south = await O.bookingSlots('clinic', date, { tenant_id: A.id }, branchSouth.id);
  assert.deepEqual(south.slots.map(s => s.time), ['16:00', '16:30', '17:00', '17:30']);
  const noBranch = await O.bookingSlots('clinic', date, { tenant_id: A.id });
  assert.equal(noBranch.needs_branch, true);
  assert.equal(noBranch.branches.length, 2);
  await assert.rejects(
    () => O.bookingSlots('clinic', date, { tenant_id: A.id }, branchB.id),
    (e) => e.status === 404);
  await assert.rejects(
    () => O.createBooking({ slug: 'clinic', date, time: '09:00', ...customer() },
      metaFor(A)),
    (e) => e.code === 'branch_required');
  // Foreign branch/booking ids through the tenant API answer 404.
  const foreignBranch = await call('/api/app/booking-branches', { method: 'PUT',
    cookie: A.cookie, body: { id: branchB.id, slug: 'stolen', name_ar: 'مسروق' } });
  assert.equal(foreignBranch.status, 404);
});

test('unconfigured Tap: public state disabled with Arabic explanation, server refuses deposit', async () => {
  await O.saveBookingServiceFor(B.id, { slug: 'b-clinic', name_ar: 'كشف ب',
    duration_min: 30, slot_interval_min: 30, capacity: 2,
    working_days: [0, 1, 2, 3, 4, 5, 6], start_time: '09:00', end_time: '17:00',
    price_amount: 200, vat_included: true, payment_mode: 'deposit',
    deposit_percent: 50, status: 'published', branch_ids: [branchB.id] }, 'test');
  const pub = await O.publicBookingServices({ tenant_id: B.id });
  assert.equal(pub.payment_configured, false);
  assert.equal(pub.items[0].payment_configured, false);
  const page = await O.bookingPageFor(B.id);
  assert.equal(page.integration.tap.configured, false);
  assert.match(page.integration.tap.explanation_ar, /مفاتيح Tap الخاصة بالمنشأة غير مهيأة/);
  assert.match(page.integration.whatsapp.explanation_ar, /واتساب/);
  await assert.rejects(
    () => O.createBooking({ slug: 'b-clinic', date: futureDate(7), time: '09:00',
      branch_id: branchB.id, ...customer() }, metaFor(B)),
    (e) => e.status === 503 && e.code === 'payment_not_configured' &&
      /غير مهيأة/.test(e.message));
  assert.equal((await pool.query(
    'SELECT count(*)::int AS n FROM orbit_bookings WHERE tenant_id=$1', [B.id])).rows[0].n, 0);
});

async function paidDepositBooking(time) {
  const out = await O.createBooking({ slug: 'clinic', date: futureDate(7), time,
    branch_id: branchNorth.id, ...customer() }, metaFor(A));
  assert.equal(out.payment_mode, 'deposit');
  assert.equal(out.due_amount, 50); // 25% of 200
  assert.ok(out.payment_url);
  const pay = (await pool.query(
    `SELECT * FROM orbit_order_payments WHERE submission_id=
       (SELECT submission_id FROM orbit_bookings WHERE id=$1) ORDER BY id DESC LIMIT 1`,
    [out.booking_id])).rows[0];
  const charge = charges.get(pay.charge_id);
  charge.status = 'CAPTURED';
  const wh = await tapWebhook(charge, 'sk_live_bookingtenantA123');
  assert.equal(wh.json.outcome, 'paid', JSON.stringify(wh.json));
  const row = await bookingRow(out.booking_id);
  assert.equal(Number(row.paid_amount), 50);
  return out;
}

test('deposit: paid through tenant Tap, cancel inside policy auto-refunds in full', async () => {
  await O.saveBookingSettingsFor(A.id, { refund_deadline_hours: 24,
    refund_percent: 100, late_refund_percent: 0, reminder_hours_before: 24,
    reminder_enabled: true }, 'test');
  const out = await paidDepositBooking('09:00');
  const before = refunds.length;
  const cancelled = await O.updateBookingStatusFor(A.id, out.booking_id, 'cancelled', 'test');
  assert.equal(cancelled.money.refunded, true, JSON.stringify(cancelled.money));
  assert.equal(cancelled.money.amount, 50);
  assert.equal(refunds.length, before + 1);
  assert.equal(refunds[refunds.length - 1].amount, 50);
  const row = await bookingRow(out.booking_id);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.refund_status, 'refunded');
  assert.equal(Number(row.refund_amount), 50);
  // Capacity freed at that branch.
  const slots = await O.bookingSlots('clinic', futureDate(7), { tenant_id: A.id }, branchNorth.id);
  assert.equal(slots.slots[0].available, true);
});

test('cancel outside policy: no automatic refund and the reason is shown', async () => {
  await O.saveBookingSettingsFor(A.id, { refund_deadline_hours: 1000,
    refund_percent: 100, late_refund_percent: 0 }, 'test');
  const out = await paidDepositBooking('09:30');
  const before = refunds.length;
  const cancelled = await O.updateBookingStatusFor(A.id, out.booking_id, 'cancelled', 'test');
  assert.equal(cancelled.money.refunded, false);
  assert.equal(cancelled.money.refund_status, 'not_eligible');
  assert.match(cancelled.money.message_ar, /خارج مهلة السياسة/);
  assert.equal(refunds.length, before, 'no refund call outside policy');
  const row = await bookingRow(out.booking_id);
  assert.equal(Number(row.refund_amount), 0);
  assert.match(row.refund_reason, /خارج مهلة السياسة/);
  await O.saveBookingSettingsFor(A.id, { refund_deadline_hours: 24,
    refund_percent: 100, late_refund_percent: 0 }, 'test');
});

test('card hold: authorize webhook holds, capture collects through tenant Tap', async () => {
  await O.saveBookingServiceFor(A.id, { slug: 'hold-clinic', name_ar: 'كشف بحجز بطاقة',
    duration_min: 30, slot_interval_min: 30, capacity: 1,
    working_days: [0, 1, 2, 3, 4, 5, 6], start_time: '09:00', end_time: '17:00',
    price_amount: 300, vat_included: true, payment_mode: 'card_hold',
    hold_amount: 150, status: 'published', branch_ids: [branchNorth.id] }, 'test');
  const out = await O.createBooking({ slug: 'hold-clinic', date: futureDate(7),
    time: '10:00', branch_id: branchNorth.id, ...customer() }, metaFor(A));
  assert.equal(out.hold_status, 'pending');
  assert.equal(out.hold_amount, 150);
  assert.ok(out.payment_url);
  const pay = (await pool.query(
    `SELECT * FROM orbit_order_payments WHERE kind='card_hold' AND submission_id=
       (SELECT submission_id FROM orbit_bookings WHERE id=$1)`, [out.booking_id])).rows[0];
  const auth = authorizes.get(pay.authorize_id);
  auth.status = 'AUTHORIZED';
  const wh = await tapWebhook(auth, 'sk_live_bookingtenantA123');
  assert.equal(wh.json.outcome, 'authorized', JSON.stringify(wh.json));
  let row = await bookingRow(out.booking_id);
  assert.equal(row.hold_status, 'authorized');
  assert.equal(Number(row.paid_amount), 0, 'a hold is not a payment');
  const captured = await O.captureHoldFor(A.id, out.booking_id, {}, 'test');
  assert.equal(captured.captured, true, JSON.stringify(captured));
  row = await bookingRow(out.booking_id);
  assert.equal(row.hold_status, 'captured');
  assert.equal(Number(row.paid_amount), 150);
});

test('card hold failed: booking cancelled, slot freed, nothing claimed held', async () => {
  const out = await O.createBooking({ slug: 'hold-clinic', date: futureDate(7),
    time: '10:30', branch_id: branchNorth.id,
    ...customer('fail-hold@example.com') }, metaFor(A));
  assert.equal(out.status, 'cancelled');
  assert.equal(out.hold_status, 'failed');
  assert.equal(out.payment_error, 'card_hold_failed');
  const row = await bookingRow(out.booking_id);
  assert.equal(row.status, 'cancelled');
  assert.equal(Number(row.paid_amount), 0);
  const slots = await O.bookingSlots('clinic', futureDate(7), { tenant_id: A.id }, branchNorth.id);
  assert.ok(slots.slots.every(s => s.time !== '10:30' || s.available));
  const holdSlots = await O.bookingSlots('hold-clinic', futureDate(7),
    { tenant_id: A.id }, branchNorth.id);
  assert.equal(holdSlots.slots.find(s => s.time === '10:30').available, true);
});

test('cancel with an authorized hold voids it instead of refunding', async () => {
  const out = await O.createBooking({ slug: 'hold-clinic', date: futureDate(8),
    time: '09:00', branch_id: branchNorth.id, ...customer() }, metaFor(A));
  const pay = (await pool.query(
    `SELECT * FROM orbit_order_payments WHERE kind='card_hold' AND submission_id=
       (SELECT submission_id FROM orbit_bookings WHERE id=$1)`, [out.booking_id])).rows[0];
  const auth = authorizes.get(pay.authorize_id);
  auth.status = 'AUTHORIZED';
  await tapWebhook(auth, 'sk_live_bookingtenantA123');
  const before = refunds.length;
  const cancelled = await O.updateBookingStatusFor(A.id, out.booking_id, 'cancelled', 'test');
  assert.equal(cancelled.money.voided, true, JSON.stringify(cancelled.money));
  assert.equal(refunds.length, before);
  const row = await bookingRow(out.booking_id);
  assert.equal(row.hold_status, 'voided');
});

test('whatsapp reminder: scheduled, sent only through the tenant fake integration', async () => {
  const saved = await call('/api/app/booking-settings', { method: 'PUT',
    cookie: A.cookie, body: { whatsapp_enabled: true,
      whatsapp_phone_number_id: '1234567890', whatsapp_template: 'booking_reminder',
      whatsapp_language: 'ar', whatsapp_token: 'tenant-wa-token-test' } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.settings.whatsapp_token.set, true);
  assert.ok(!JSON.stringify(saved.json).includes('tenant-wa-token-test'),
    'token never returned');
  const out = await O.createBooking({ slug: 'clinic', date: futureDate(7),
    time: '16:00', branch_id: branchSouth.id, ...customer() }, metaFor(A));
  assert.equal(out.reminder, 'whatsapp');
  assert.ok(out.reminder_scheduled_at);
  await pool.query(`UPDATE orbit_bookings
    SET reminder_scheduled_at=now() - interval '1 minute' WHERE id=$1`, [out.booking_id]);
  const before = waSent.length;
  const processed = await O.processDueBookingReminders();
  const mine = processed.find(x => x.booking_id === out.booking_id);
  assert.equal(mine.status, 'sent', JSON.stringify(mine));
  assert.equal(mine.channel, 'whatsapp');
  assert.equal(waSent.length, before + 1);
  const sent = waSent[waSent.length - 1];
  assert.match(sent.url, /\/1234567890\/messages$/);
  assert.equal(sent.body.template.name, 'booking_reminder');
  const row = await bookingRow(out.booking_id);
  assert.equal(row.reminder_status, 'sent');
  assert.equal(row.reminder_channel, 'whatsapp');
  assert.ok(row.whatsapp_message_id);
});

test('reminder unconfigured: honest skipped state, panel notice, no whatsapp send', async () => {
  await O.saveBookingServiceFor(B.id, { slug: 'b-free', name_ar: 'استشارة مجانية ب',
    duration_min: 30, slot_interval_min: 30, capacity: 2,
    working_days: [0, 1, 2, 3, 4, 5, 6], start_time: '09:00', end_time: '17:00',
    price_amount: 0, payment_mode: 'none', status: 'published',
    branch_ids: [branchB.id] }, 'test');
  const out = await O.createBooking({ slug: 'b-free', date: futureDate(7),
    time: '10:00', branch_id: branchB.id, ...customer() }, metaFor(B));
  assert.equal(out.reminder, 'panel');
  await pool.query(`UPDATE orbit_bookings
    SET reminder_scheduled_at=now() - interval '1 minute' WHERE id=$1`, [out.booking_id]);
  const before = waSent.length;
  const processed = await O.processDueBookingReminders();
  const mine = processed.find(x => x.booking_id === out.booking_id);
  assert.equal(mine.status, 'skipped_not_configured', JSON.stringify(mine));
  assert.equal(mine.channel, null);
  assert.equal(waSent.length, before, 'nothing sent from a platform number');
  const row = await bookingRow(out.booking_id);
  assert.equal(row.reminder_status, 'skipped_not_configured');
  assert.match(row.reminder_error, /غير مهيأ/);
  const notices = (await pool.query(
    `SELECT count(*)::int AS n FROM notifications
     WHERE tenant_id=$1 AND type='booking.reminder'`, [B.id])).rows[0].n;
  assert.ok(notices >= 1, 'panel notice landed for the business');
  // Foreign booking through the tenant API answers 404.
  const foreign = await call(`/api/app/bookings/${out.booking_id}`, { cookie: A.cookie });
  assert.equal(foreign.status, 404);
  const foreignRefund = await call(`/api/app/bookings/${out.booking_id}/refund`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(foreignRefund.status, 404);
});

test('panel parity payload: admin and tenant booking page share one shape', async () => {
  const tenantPage = await call('/api/app/booking-page', { cookie: A.cookie });
  assert.equal(tenantPage.status, 200, JSON.stringify(tenantPage.json));
  const platformPage = await O.bookingPageFor(await O.platformTenantId());
  assert.deepEqual(Object.keys(tenantPage.json).sort(),
    Object.keys(platformPage).sort());
  for (const key of ['services', 'branches', 'bookings', 'settings', 'integration']) {
    assert.ok(key in tenantPage.json, key);
  }
  assert.deepEqual(Object.keys(tenantPage.json.settings).sort(),
    Object.keys(platformPage.settings).sort());
  assert.ok(tenantPage.json.branches.some(b => b.slug === 'north'));
  assert.ok(tenantPage.json.bookings.every(b => b.branch_ar !== undefined &&
    b.hold_status_label && b.reminder_status_label));
  // Public page data carries branch choice + policy.
  const pub = await call(`/api/orbit/booking-services?tenant=${A.slug}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.branches.length, 2);
  assert.equal(pub.json.policy.refund_percent, 100);
  assert.equal(pub.json.whatsapp_configured, true);
  const slots = await call(
    `/api/orbit/booking-services/clinic/slots?tenant=${A.slug}&date=${futureDate(7)}&branch_id=${branchSouth.id}`);
  assert.equal(slots.status, 200);
  assert.equal(slots.json.branch.slug, 'south');
  assert.equal(slots.json.slots[0].time, '16:00');
});
