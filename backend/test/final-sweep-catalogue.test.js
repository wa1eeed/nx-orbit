'use strict';
/* Final panel-parity sweep, catalogue/account area (2026-12-29):
 * catalogue + bookings module gates and tenant isolation, booking
 * admin shape/status filter/PATCH, tenant 2FA lifecycle (setup ->
 * enable -> pending login session -> recovery code single use ->
 * disable/regenerate guards -> manager reset), team owner guards,
 * password change ending other sessions, overview real numbers.
 * Isolated throwaway PostgreSQL, no external services. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { totpAt, currentStep } = require('../src/core/security');

let pool, server, base, A, B, svcId, physId, planId, bsId, bookingId;
let secret, recoveryCodes, adminCookie, adminId;
const PW = 'tenant-pass-1234';

async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json',
      ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* not json */ }
  return { status: r.status, json, text,
    setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (setCookie) => {
  const m = /orbit_tenant=([^;]+)/.exec(setCookie || '');
  return m ? `orbit_tenant=${m[1]}` : null;
};
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`,
    password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
}
const override = (tenantId, module, enabled) => pool.query(
  `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled, limits)
   VALUES ($1,$2,$3,$4::jsonb)
   ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=$3, limits=$4::jsonb`,
  [tenantId, module, enabled,
    JSON.stringify({ products: 50, selling_plans: 50,
      booking_services: 50, users: 50 })]);
const login = (email) => call('/api/saas/login',
  { method: 'POST', body: { email, password: PW } });

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('sweep-a');
  B = await register('sweep-b');
  for (const m of ['services', 'digital', 'physical', 'subscriptions',
    'bookings', 'customers', 'finance']) {
    await override(A.tenant.id, m, true);
    await override(B.tenant.id, m, true);
  }
  const svc = await call('/api/app/products', { method: 'PUT',
    cookie: A.cookie, body: { kind: 'service', slug: 'svc-a',
      name_ar: 'خدمة أ', name_en: 'Service A', summary_ar: 'ملخص',
      price_amount: 500, vat_included: true, delivery_days: 3,
      requirements_ar: 'متطلبات', status: 'published',
      addons: [{ name_ar: 'إضافة', price_amount: 50 }] } });
  assert.equal(svc.status, 200, JSON.stringify(svc.json));
  svcId = svc.json.item.id;
  const phys = await call('/api/app/products', { method: 'PUT',
    cookie: A.cookie, body: { kind: 'physical', slug: 'phys-a',
      name_ar: 'منتج أ', price_amount: 200, stock_qty: 5,
      weight_grams: 800, shipping_fee: 30, status: 'published' } });
  assert.equal(phys.status, 200, JSON.stringify(phys.json));
  physId = phys.json.item.id;
  const plan = await call('/api/app/plans', { method: 'PUT',
    cookie: A.cookie, body: { slug: 'plan-a', name_ar: 'باقة أ',
      name_en: 'Plan A', price_monthly: 99, features_ar: ['ميزة'],
      features_en: ['Feature'], status: 'published' } });
  assert.equal(plan.status, 200, JSON.stringify(plan.json));
  planId = (plan.json.item || plan.json).id;
  const bs = await call('/api/app/booking-services', { method: 'PUT',
    cookie: A.cookie, body: { slug: 'bs-a', name_ar: 'استشارة',
      duration_min: 60, slot_interval_min: 60, buffer_min: 15,
      capacity: 2, working_days: [0, 1, 2, 3, 4],
      start_time: '09:00', end_time: '17:00', blackout_dates: [],
      price_amount: 300, cancel_free_hours: 24, status: 'published' } });
  assert.equal(bs.status, 200, JSON.stringify(bs.json));
  bsId = bs.json.item.id;
  const bk = await pool.query(
    `INSERT INTO orbit_bookings(tenant_id, service_id, starts_at, ends_at,
       status, customer_name, customer_email, customer_phone, price_amount)
     VALUES ($1,$2, now() + interval '1 day', now() + interval '1 day 1 hour',
       'confirmed','عميل الحجز','bk@example.com','0555000444',300) RETURNING id`,
    [A.tenant.id, bsId]);
  bookingId = bk.rows[0].id;
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('catalogue: full admin fields, isolation 404s', async () => {
  const list = await call('/api/app/products', { cookie: A.cookie });
  assert.equal(list.status, 200);
  const svc = list.json.items.find((x) => x.id === svcId);
  assert.equal(svc.delivery_days, 3);
  assert.equal(svc.requirements_ar, 'متطلبات');
  assert.equal(svc.addons.length, 1);
  const phys = list.json.items.find((x) => x.id === physId);
  assert.equal(phys.weight_grams, 800);
  assert.equal(phys.shipping_fee, 30);
  for (const p of [`/api/app/products/${svcId}`, `/api/app/plans/${planId}`,
    `/api/app/booking-services/${bsId}`, `/api/app/bookings/${bookingId}`]) {
    const r = await call(p, { cookie: B.cookie });
    assert.equal(r.status, 404, `${p} foreign id must 404, got ${r.status}`);
  }
  const bList = await call('/api/app/products', { cookie: B.cookie });
  assert.equal(bList.json.items.length, 0);
});

test('catalogue: locked modules 403 upgrade_required, no kind leak', async () => {
  await override(A.tenant.id, 'physical', false);
  let list = await call('/api/app/products', { cookie: A.cookie });
  assert.equal(list.status, 200);
  assert.ok(list.json.items.every((x) => x.kind !== 'physical'),
    'locked physical items must not leak through the list');
  const one = await call(`/api/app/products/${physId}`, { cookie: A.cookie });
  assert.equal(one.status, 403);
  assert.equal(one.json.code || one.json.error, 'upgrade_required');
  await override(A.tenant.id, 'physical', true);
  await override(A.tenant.id, 'subscriptions', false);
  const plans = await call('/api/app/plans', { cookie: A.cookie });
  assert.equal(plans.status, 403);
  assert.equal(plans.json.code || plans.json.error, 'upgrade_required');
  await override(A.tenant.id, 'subscriptions', true);
  await override(A.tenant.id, 'bookings', false);
  for (const p of ['/api/app/bookings', '/api/app/booking-services']) {
    const r = await call(p, { cookie: A.cookie });
    assert.equal(r.status, 403, p);
    assert.equal(r.json.code || r.json.error, 'upgrade_required');
  }
  await override(A.tenant.id, 'bookings', true);
});

test('bookings: admin shape, status filter, PATCH scoped', async () => {
  const all = await call('/api/app/bookings', { cookie: A.cookie });
  assert.equal(all.status, 200);
  const bk = all.json.items.find((x) => x.id === Number(bookingId));
  assert.ok(bk);
  assert.ok('ref' in bk);
  assert.equal(bk.status_label, 'مؤكد');
  const conf = await call('/api/app/bookings?status=confirmed',
    { cookie: A.cookie });
  assert.ok(conf.json.items.every((x) => x.status === 'confirmed'));
  const canc = await call('/api/app/bookings?status=cancelled',
    { cookie: A.cookie });
  assert.ok(!canc.json.items.some((x) => x.id === Number(bookingId)));
  const foreign = await call(`/api/app/bookings/${bookingId}`,
    { method: 'PATCH', cookie: B.cookie, body: { status: 'cancelled' } });
  assert.equal(foreign.status, 404);
  const patch = await call(`/api/app/bookings/${bookingId}`,
    { method: 'PATCH', cookie: A.cookie, body: { status: 'attended' } });
  assert.equal(patch.status, 200, JSON.stringify(patch.json));
  const after = await call(`/api/app/bookings/${bookingId}`,
    { cookie: A.cookie });
  assert.equal(after.json.item.status, 'attended');
  assert.equal(after.json.item.status_label, 'تم الحضور');
});

test('overview: real unassigned/knowledge/finance numbers, scoped', async () => {
  const inq = await call('/api/orbit/inquiries?tenant=sweep-a',
    { method: 'POST', body: { name: 'عميل نظرة', email: 'ov@example.com',
      phone: '0555000333', interest: 'خدمة', message: 'استفسار' } });
  assert.equal(inq.status, 201, JSON.stringify(inq.json));
  const o = await call('/api/app/overview', { cookie: A.cookie });
  assert.equal(o.status, 200, JSON.stringify(o.json).slice(0, 400));
  assert.ok(o.json.leads.unassigned >= 1,
    `unassigned must be real, got ${o.json.leads.unassigned}`);
  assert.equal(typeof o.json.knowledge_pending, 'number');
  assert.equal(typeof Number(o.json.finance.pending_amount), 'number');
  assert.ok(o.json.recent_activity.length <= 10);
  const ob = await call('/api/app/overview', { cookie: B.cookie });
  assert.equal(ob.json.leads.unassigned, 0);
});

test('password change ends other sessions, keeps current', async () => {
  const second = await login('sweep-a@example.com');
  const cookie2 = cookieOf(second.setCookie);
  assert.ok(cookie2);
  const ch = await call('/api/app/settings/password', { method: 'POST',
    cookie: A.cookie, body: { current_password: PW,
      new_password: 'tenant-pass-5678' } });
  assert.equal(ch.status, 200, JSON.stringify(ch.json));
  assert.ok(ch.json.other_sessions_ended >= 1);
  assert.equal((await call('/api/saas/me', { cookie: cookie2 })).status, 401);
  assert.equal((await call('/api/saas/me', { cookie: A.cookie })).status, 200);
  // restore the shared password for later tests
  const back = await call('/api/app/settings/password', { method: 'POST',
    cookie: A.cookie, body: { current_password: 'tenant-pass-5678',
      new_password: PW } });
  assert.equal(back.status, 200, JSON.stringify(back.json));
});

test('team: invite admin, owner guard, mfa flag in list', async () => {
  const inv = await call('/api/app/team/invites', { method: 'POST',
    cookie: A.cookie, body: { email: 'admin-a@example.com', role: 'admin' } });
  assert.equal(inv.status, 200, JSON.stringify(inv.json));
  const token = /token=([^&\s]+)/.exec(inv.json.invite_link)[1];
  const acc = await call('/api/saas/invite/accept', { method: 'POST',
    body: { token, name: 'مدير أ', password: PW, remember: false } });
  assert.equal(acc.status, 201, JSON.stringify(acc.json));
  adminCookie = cookieOf(acc.setCookie);
  const team = await call('/api/app/team', { cookie: A.cookie });
  const members = team.json.users || team.json.members;
  const owner = members.find((m) => m.role === 'owner');
  const admin = members.find((m) => m.email === 'admin-a@example.com');
  adminId = admin.id;
  assert.equal(owner.mfa_enabled, false);
  // admin cannot edit the owner nor grant owner role
  const editOwner = await call(`/api/app/team/members/${owner.id}`,
    { method: 'PUT', cookie: adminCookie, body: { name: 'x' } });
  assert.equal(editOwner.status, 403);
  const grant = await call(`/api/app/team/members/${adminId}`,
    { method: 'PUT', cookie: adminCookie, body: { role: 'owner' } });
  assert.equal(grant.status, 403);
});

test('2FA: setup/enable, hashed recovery codes, pending login', async () => {
  const setup = await call('/api/app/account/2fa/setup',
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(setup.status, 200, JSON.stringify(setup.json));
  secret = setup.json.secret;
  assert.ok(secret && setup.json.qr && setup.json.otpauth_uri);
  const bad = await call('/api/app/account/2fa/enable',
    { method: 'POST', cookie: A.cookie, body: { code: '000000' } });
  assert.notEqual(bad.status, 200);
  const en = await call('/api/app/account/2fa/enable', { method: 'POST',
    cookie: A.cookie, body: { code: totpAt(secret, currentStep()) } });
  assert.equal(en.status, 200, JSON.stringify(en.json));
  recoveryCodes = en.json.recovery_codes;
  assert.equal(recoveryCodes.length, 10);
  const stored = await pool.query(
    'SELECT code_hash FROM saas_tenant_recovery_codes');
  assert.equal(stored.rows.length, 10);
  for (const row of stored.rows) {
    assert.ok(!recoveryCodes.includes(row.code_hash),
      'recovery codes stored hashed, never plaintext');
  }
  const sec = await call('/api/app/account/security', { cookie: A.cookie });
  assert.equal(sec.json.mfa.enabled, true);
  assert.equal(sec.json.mfa.recovery_codes_left, 10);
  assert.ok(sec.json.sessions.every((s) => !s.mfa_pending));
  const team = await call('/api/app/team', { cookie: A.cookie });
  const owner = (team.json.users || team.json.members)
    .find((m) => m.role === 'owner');
  assert.equal(owner.mfa_enabled, true);
  // login now stops at the pending step; pending cookie opens nothing
  const li = await login('sweep-a@example.com');
  assert.equal(li.json.mfa_required, true);
  const pending = cookieOf(li.setCookie);
  assert.equal((await call('/api/saas/me', { cookie: pending })).status, 401);
  assert.equal((await call('/api/app/overview',
    { cookie: pending })).status, 401);
  const wrong = await call('/api/saas/mfa', { method: 'POST',
    cookie: pending, body: { code: '000000' } });
  assert.notEqual(wrong.status, 200);
  const ok = await call('/api/saas/mfa', { method: 'POST', cookie: pending,
    body: { code: recoveryCodes[9] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const full = cookieOf(ok.setCookie);
  assert.equal((await call('/api/saas/me', { cookie: full })).status, 200);
});

test('2FA: recovery code works once; five wrong codes kill pending', async () => {
  const li = await login('sweep-a@example.com');
  const pending = cookieOf(li.setCookie);
  const ok = await call('/api/saas/mfa', { method: 'POST', cookie: pending,
    body: { code: recoveryCodes[0] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const li2 = await login('sweep-a@example.com');
  const pending2 = cookieOf(li2.setCookie);
  const reuse = await call('/api/saas/mfa', { method: 'POST',
    cookie: pending2, body: { code: recoveryCodes[0] } });
  assert.notEqual(reuse.status, 200, 'recovery code is single-use');
  for (let i = 0; i < 4; i += 1) {
    await call('/api/saas/mfa', { method: 'POST', cookie: pending2,
      body: { code: '000000' } });
  }
  const dead = await call('/api/saas/mfa', { method: 'POST',
    cookie: pending2, body: { code: recoveryCodes[1] } });
  assert.notEqual(dead.status, 200,
    'pending session dies after five wrong codes');
});

test('2FA: regenerate/disable guards and manager reset', async () => {
  const noPw = await call('/api/app/account/2fa/recovery-codes',
    { method: 'POST', cookie: A.cookie,
      body: { password: 'wrong-pass-123', code: totpAt(secret, currentStep() + 1) } });
  assert.notEqual(noPw.status, 200);
  const regen = await call('/api/app/account/2fa/recovery-codes',
    { method: 'POST', cookie: A.cookie,
      body: { password: PW, code: totpAt(secret, currentStep() + 1) } });
  assert.equal(regen.status, 200, JSON.stringify(regen.json));
  assert.equal(regen.json.recovery_codes.length, 10);
  // manager reset: foreign member 404, self refused, other member ok
  const bTeam = await call('/api/app/team', { cookie: B.cookie });
  const bOwner = (bTeam.json.users || bTeam.json.members)[0];
  const foreign = await call(`/api/app/team/members/${bOwner.id}/reset-2fa`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(foreign.status, 404);
  const aTeam = await call('/api/app/team', { cookie: A.cookie });
  const aOwner = (aTeam.json.users || aTeam.json.members)
    .find((m) => m.role === 'owner');
  const self = await call(`/api/app/team/members/${aOwner.id}/reset-2fa`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.notEqual(self.status, 200);
  const reset = await call(`/api/app/team/members/${aOwner.id}/reset-2fa`,
    { method: 'POST', cookie: adminCookie, body: {} });
  assert.equal(reset.status, 200, JSON.stringify(reset.json));
  const sec = await call('/api/app/account/security',
    { cookie: adminCookie });
  assert.equal(sec.status, 200);
  // owner 2FA is gone: plain login works again
  const li = await login('sweep-a@example.com');
  assert.notEqual(li.json.mfa_required, true);
  A.cookie = cookieOf(li.setCookie);
  const secA = await call('/api/app/account/security', { cookie: A.cookie });
  assert.equal(secA.json.mfa.enabled, false);
});
