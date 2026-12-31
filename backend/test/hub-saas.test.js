'use strict';
/* NX Orbit SaaS multi-tenancy: registration, tenant isolation (a foreign id
 * is a 404 everywhere), entitlements + limits + overrides, slug rules,
 * suspension, super-admin auth, and tenant-scoped public catalogue. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

let pool, app, server, base;
let cookieA, cookieB, tenantA, tenantB, productA, productB, adminCookie;

async function call(path, { method = 'GET', cookie, body, headers = {} } = {}) {
  const r = await fetch(base + path, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await r.json().catch(() => null);
  const setCookie = r.headers.get('set-cookie') || '';
  return { status: r.status, json, setCookie };
}
const cookieOf = (setCookie, name) => {
  const m = new RegExp(`${name}=([^;]+)`).exec(setCookie || '');
  return m ? `${name}=${m[1]}` : null;
};
const register = (slug, email) => call('/api/saas/register', { method: 'POST', body: {
  business_name: `منشأة ${slug}`, slug, email, password: 'tenant-pass-1234', name: 'مالك' } });

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('migration seeds platform tenant + labelled demo plans; defaults scope to platform', async () => {
  const t = (await pool.query("SELECT * FROM saas_tenants WHERE slug='orbit'")).rows[0];
  assert.ok(t);
  assert.equal(t.status, 'active');
  const plans = (await pool.query('SELECT * FROM saas_plans ORDER BY sort')).rows;
  assert.equal(plans.length, 3);
  assert.ok(plans.every(p => p.name_ar.includes('تجريبي')));
  const cols = (await pool.query(
    `SELECT table_name FROM information_schema.columns WHERE column_name='tenant_id'
      AND table_name = ANY($1)`,
    [['orbit_products', 'orbit_plans', 'orbit_booking_services', 'orbit_bookings',
      'orbit_orders', 'orbit_clients', 'orbit_client_subscriptions',
      'content_items', 'form_submissions']])).rows;
  assert.equal(cols.length, 9);
});

test('slug validation: format, reserved, duplicate', async () => {
  for (const slug of ['A', 'a_b', '-abc', 'abc-', 'a'.repeat(40)]) {
    const r = await register(slug, `bad-${Math.random()}@example.com`);
    assert.equal(r.status, 400, slug);
  }
  for (const slug of ['admin', 'api', 'www', 'blog', 'orbit', 'app']) {
    const r = await register(slug, `res-${slug}@example.com`);
    assert.equal(r.status, 400, slug);
    assert.equal(r.json.code, 'reserved_slug');
  }
  const weak = await call('/api/saas/register', { method: 'POST', body: {
    business_name: 'منشأة', slug: 'weak-pw', email: 'weak@example.com', password: 'short' } });
  assert.equal(weak.status, 400);
});

test('register two tenants: trial, lowest demo plan, hashed password, cookie flags', async () => {
  const a = await register('alpha-shop', 'alpha@example.com');
  assert.equal(a.status, 201, JSON.stringify(a.json));
  assert.equal(a.json.tenant.slug, 'alpha-shop');
  assert.equal(a.json.tenant.status, 'trial');
  assert.ok(new Date(a.json.tenant.trial_ends_at) > new Date(Date.now() + 13 * 864e5));
  assert.equal(a.json.plan.slug, 'demo-starter');
  assert.equal(a.json.entitlements.modules.services.enabled, true);
  assert.equal(a.json.entitlements.modules.bookings.enabled, false);
  assert.match(a.setCookie, /orbit_tenant=/);
  assert.match(a.setCookie, /HttpOnly/i);
  assert.match(a.setCookie, /SameSite=Strict/i);
  cookieA = cookieOf(a.setCookie, 'orbit_tenant');
  tenantA = a.json.tenant;

  const dup = await register('alpha-shop', 'other@example.com');
  assert.equal(dup.status, 409);
  assert.equal(dup.json.code, 'slug_taken');

  const b = await register('beta-shop', 'beta@example.com');
  assert.equal(b.status, 201);
  cookieB = cookieOf(b.setCookie, 'orbit_tenant');
  tenantB = b.json.tenant;

  const row = (await pool.query(
    'SELECT password_hash FROM saas_tenant_users WHERE tenant_id=$1', [tenantA.id])).rows[0];
  assert.match(row.password_hash, /^\$2[aby]\$/);
  assert.ok(!row.password_hash.includes('tenant-pass'));

  const me = await call('/api/saas/me', { cookie: cookieA });
  assert.equal(me.status, 200);
  assert.equal(me.json.tenant.slug, 'alpha-shop');
  assert.equal((await call('/api/saas/me')).status, 401);
  const badLogin = await call('/api/saas/login', { method: 'POST',
    body: { email: 'alpha@example.com', password: 'wrong-password-1' } });
  assert.equal(badLogin.status, 401);
});

test('tenant products: create, same slug allowed per tenant, isolation by id', async () => {
  const put = (cookie, body) => call('/api/app/products', { method: 'PUT', cookie, body });
  const a = await put(cookieA, { slug: 'consulting', name_ar: 'استشارة ألفا',
    price_amount: 500, status: 'published', kind: 'service' });
  assert.equal(a.status, 200, JSON.stringify(a.json));
  productA = a.json.item;
  const b = await put(cookieB, { slug: 'consulting', name_ar: 'استشارة بيتا',
    price_amount: 700, status: 'published', kind: 'service' });
  assert.equal(b.status, 200, JSON.stringify(b.json));
  productB = b.json.item;
  assert.notEqual(productA.id, productB.id);

  const listA = await call('/api/app/products', { cookie: cookieA });
  assert.deepEqual(listA.json.items.map(i => i.name_ar), ['استشارة ألفا']);
  // Tampered / foreign ids: 404 on read and on update, B's row untouched.
  assert.equal((await call(`/api/app/products/${productB.id}`, { cookie: cookieA })).status, 404);
  const tamper = await put(cookieA, { id: productB.id, slug: 'consulting',
    name_ar: 'اختراق', price_amount: 1, status: 'published', kind: 'service' });
  assert.equal(tamper.status, 404);
  const stillB = await call(`/api/app/products/${productB.id}`, { cookie: cookieB });
  assert.equal(stillB.json.item.name_ar, 'استشارة بيتا');
  assert.equal(stillB.json.item.price_amount, 700);
  assert.equal((await call('/api/app/products')).status, 401);
});

test('entitlement: locked modules 403 upgrade_required; limit enforced', async () => {
  const physical = await call('/api/app/products', { method: 'PUT', cookie: cookieA, body: {
    slug: 'box', name_ar: 'صندوق', price_amount: 100, status: 'published',
    kind: 'physical', stock_qty: 3 } });
  assert.equal(physical.status, 403);
  assert.equal(physical.json.code, 'upgrade_required');
  assert.equal(physical.json.details.module, 'physical');

  const bookingSvc = await call('/api/app/booking-services', { method: 'PUT', cookie: cookieA,
    body: { slug: 'session', name_ar: 'جلسة', status: 'published' } });
  assert.equal(bookingSvc.status, 403);
  assert.equal(bookingSvc.json.details.module, 'bookings');

  const plan = await call('/api/app/plans', { method: 'PUT', cookie: cookieA, body: {
    slug: 'monthly', name_ar: 'شهري', price_monthly: 99, status: 'published' } });
  assert.equal(plan.status, 403);
  assert.equal(plan.json.details.module, 'subscriptions');

  // Starter limit is 5 products; A has 1. Fill to the limit, then refuse.
  for (let i = 2; i <= 5; i++) {
    const r = await call('/api/app/products', { method: 'PUT', cookie: cookieA, body: {
      slug: `svc-${i}`, name_ar: `خدمة ${i}`, price_amount: 100, status: 'draft', kind: 'service' } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
  }
  const over = await call('/api/app/products', { method: 'PUT', cookie: cookieA, body: {
    slug: 'svc-6', name_ar: 'خدمة ٦', price_amount: 100, status: 'draft', kind: 'service' } });
  assert.equal(over.status, 403);
  assert.equal(over.json.code, 'limit_reached');
  // Updating an existing product at the limit still works.
  const upd = await call('/api/app/products', { method: 'PUT', cookie: cookieA, body: {
    slug: 'consulting', name_ar: 'استشارة ألفا المحدثة', price_amount: 550,
    status: 'published', kind: 'service' } });
  assert.equal(upd.status, 200);
});

test('orders, bookings, content, settings are tenant-scoped', async () => {
  // Seed an order + booking + content for B directly (checkout paths are
  // covered by hub-orbit; here only the scoping of reads matters).
  const form = (await pool.query("SELECT id FROM forms WHERE key='orbit-order'")).rows[0];
  const sub = (await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, data, ref_code)
     VALUES ($1,$2,1,$3,$4) RETURNING id`,
    [tenantB.id, form.id, { name: 'عميل بيتا', email: 'c@example.com', phone: '0550000000' },
     'ORB-R-TESTB1'])).rows[0];
  await pool.query(
    `INSERT INTO orbit_orders(tenant_id, submission_id, total, subtotal, vat_amount)
     VALUES ($1,$2,700,609,91)`, [tenantB.id, sub.id]);
  const svc = (await pool.query(
    `INSERT INTO orbit_booking_services(tenant_id, slug, name_ar, status)
     VALUES ($1,'beta-session','جلسة بيتا','published') RETURNING id`, [tenantB.id])).rows[0];
  const booking = (await pool.query(
    `INSERT INTO orbit_bookings(tenant_id, service_id, starts_at, ends_at,
       customer_name, customer_email, customer_phone)
     VALUES ($1,$2, now() + interval '1 day', now() + interval '1 day 30 minutes',
       'عميل','c@example.com','0550000000') RETURNING id`, [tenantB.id, svc.id])).rows[0];
  const content = await call('/api/app/content', { method: 'PUT', cookie: cookieB, body: {
    stream: 'blog', title: 'موضوع بيتا', planned_for: '2027-01-05' } });
  assert.equal(content.status, 200, JSON.stringify(content.json));

  assert.equal((await call('/api/app/orders', { cookie: cookieA })).json.items.length, 0);
  assert.equal((await call(`/api/app/orders/${sub.id}`, { cookie: cookieA })).status, 404);
  assert.equal((await call(`/api/app/orders/${sub.id}`, { cookie: cookieB })).status, 200);
  const bookingsA = await call('/api/app/bookings', { cookie: cookieA });
  assert.equal(bookingsA.status, 403); // bookings module locked on starter
  assert.equal(bookingsA.json.code, 'upgrade_required');
  assert.equal((await call(`/api/app/bookings/${booking.id}`, { cookie: cookieA })).status, 404);
  assert.equal((await call(`/api/app/content/${content.json.item.id}`, { cookie: cookieA })).status, 404);
  const tamperContent = await call('/api/app/content', { method: 'PUT', cookie: cookieA,
    body: { id: content.json.item.id, stream: 'blog', title: 'اختراق' } });
  assert.equal(tamperContent.status, 404);

  const setB = await call('/api/app/settings', { method: 'PUT', cookie: cookieB, body: {
    name: 'بيتا المحدثة', branding: { primary: '#123456' }, settings: { theme: 'teal' } } });
  assert.equal(setB.status, 200);
  const setA = await call('/api/app/settings', { cookie: cookieA });
  assert.notEqual(setA.json.tenant.name, 'بيتا المحدثة');
  assert.deepEqual(setA.json.tenant.branding, {});

  const dashA = await call('/api/app/dashboard', { cookie: cookieA });
  assert.equal(dashA.json.stats.orders_total, 0);
  const dashB = await call('/api/app/dashboard', { cookie: cookieB });
  assert.equal(dashB.json.stats.orders_total, 1);
});

test('public catalogue resolves by ?tenant and by host; default stays platform', async () => {
  const catA = await call('/api/orbit/catalog?tenant=alpha-shop');
  assert.ok(catA.json.items.some(i => i.slug === 'consulting' && i.name_ar.includes('ألفا')));
  assert.ok(!catA.json.items.some(i => i.name_ar.includes('بيتا')));
  // fetch() will not override Host; use a raw request for subdomain routing.
  const http = require('http');
  const catHost = await new Promise((resolve, reject) => {
    const u = new URL(base);
    http.get({ host: u.hostname, port: u.port, path: '/api/orbit/catalog',
      headers: { host: 'beta-shop.orbit.nx.sa' } }, (r) => {
      let body = ''; r.on('data', c => body += c);
      r.on('end', () => resolve({ status: r.statusCode, json: JSON.parse(body) }));
    }).on('error', reject);
  });
  assert.ok(catHost.json.items.some(i => i.name_ar.includes('بيتا')));
  const catDefault = await call('/api/orbit/catalog');
  assert.ok(!catDefault.json.items.some(i => i.slug === 'consulting'));
  assert.equal((await call('/api/orbit/catalog?tenant=no-such-shop')).status, 404);
  const cfg = await call('/api/orbit/config?tenant=beta-shop');
  assert.equal(cfg.json.tenant.slug, 'beta-shop');
  assert.equal(cfg.json.site_name, 'بيتا المحدثة');
  const resolved = await call('/api/saas/resolve?host=alpha-shop.orbit.nx.sa');
  assert.equal(resolved.json.tenant.slug, 'alpha-shop');
  assert.equal((await call('/api/saas/resolve?host=unknown.example.com')).status, 404);
});

test('super-admin API requires hub auth; override enables a locked module; audit written', async () => {
  assert.equal((await call('/api/hub/saas/tenants')).status, 401);
  assert.equal((await call('/api/hub/saas/tenants', { cookie: cookieA })).status, 401);

  const users = require('../src/core/users');
  await users.createUser({ email: 'root@nx.test', full_name: 'Root',
    password: 'root-pass-1234', roles: ['super_admin'] });
  await users.createUser({ email: 'plain@nx.test', full_name: 'Plain',
    password: 'plain-pass-1234', roles: ['marketing_manager'] });
  const plain = await call('/api/hub/auth/login', { method: 'POST',
    body: { email: 'plain@nx.test', password: 'plain-pass-1234' } });
  const plainCookie = cookieOf(plain.setCookie, 'nx_hub');
  assert.equal((await call('/api/hub/saas/tenants', { cookie: plainCookie })).status, 403);

  const login = await call('/api/hub/auth/login', { method: 'POST',
    body: { email: 'root@nx.test', password: 'root-pass-1234' } });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  adminCookie = cookieOf(login.setCookie, 'nx_hub');

  const tenants = await call('/api/hub/saas/tenants', { cookie: adminCookie });
  assert.equal(tenants.status, 200);
  assert.ok(tenants.json.items.some(t => t.slug === 'alpha-shop'));
  assert.ok(tenants.json.items.some(t => t.slug === 'orbit' && t.is_platform));

  const ov = await call(`/api/hub/saas/tenants/${tenantA.id}/overrides`,
    { method: 'PUT', cookie: adminCookie, body: { overrides: [
      { module: 'physical', enabled: true, limits: { products: 10 } }] } });
  assert.equal(ov.status, 200, JSON.stringify(ov.json));
  assert.equal(ov.json.entitlements.modules.physical.enabled, true);
  assert.equal(ov.json.entitlements.limits.products, 10);

  const physical = await call('/api/app/products', { method: 'PUT', cookie: cookieA, body: {
    slug: 'box', name_ar: 'صندوق ألفا', price_amount: 100, status: 'published',
    kind: 'physical', stock_qty: 3 } });
  assert.equal(physical.status, 200, JSON.stringify(physical.json));

  const audit = await call(`/api/hub/saas/audit?tenant_id=${tenantA.id}`, { cookie: adminCookie });
  assert.ok(audit.json.items.some(x => x.action === 'tenant.overrides'));
  assert.ok(audit.json.items.some(x => x.action === 'tenant.register'));
});

test('plan module toggle applies instantly; tenant override beats plan; tenant cannot self-edit', async () => {
  // Tenant A sits on demo-starter: reputation locked, preview only.
  assert.equal((await call('/api/app/reputation/overview', { cookie: cookieA })).status, 403);
  assert.equal((await call('/api/app/reputation/preview', { cookie: cookieA })).status, 200);
  // A tenant cannot change its own entitlements or plans.
  assert.equal((await call(`/api/hub/saas/tenants/${tenantA.id}/overrides`,
    { method: 'PUT', cookie: cookieA, body: { modules: { reputation: true } } })).status, 401);
  assert.equal((await call('/api/hub/saas/plans',
    { method: 'PUT', cookie: cookieA, body: { slug: 'demo-starter', name_ar: 'x' } })).status, 401);
  // Super admin opens reputation on the starter plan: applies at once.
  const plans = await call('/api/hub/saas/plans', { cookie: adminCookie });
  const starter = plans.json.items.find(p => p.slug === 'demo-starter');
  assert.ok(starter && starter.modules.reputation !== true);
  const put = (modules) => call('/api/hub/saas/plans', { method: 'PUT', cookie: adminCookie,
    body: { slug: starter.slug, name_ar: starter.name_ar, name_en: starter.name_en,
      price_monthly: starter.price_monthly, modules, limits: starter.limits,
      status: starter.status, sort: starter.sort } });
  assert.equal((await put({ ...starter.modules, reputation: true })).status, 200);
  assert.equal((await call('/api/app/reputation/overview', { cookie: cookieA })).status, 200);
  // Closing it on the plan locks again...
  assert.equal((await put({ ...starter.modules, reputation: false })).status, 200);
  assert.equal((await call('/api/app/reputation/overview', { cookie: cookieA })).status, 403);
  // ...until a per-tenant exception opens it for this tenant only.
  const ov = await call(`/api/hub/saas/tenants/${tenantA.id}/overrides`,
    { method: 'PUT', cookie: adminCookie, body: { modules: { reputation: true } } });
  assert.equal(ov.status, 200, JSON.stringify(ov.json));
  assert.equal(ov.json.entitlements.modules.reputation.enabled, true);
  assert.equal(ov.json.entitlements.modules.reputation.source, 'override');
  assert.equal((await call('/api/app/reputation/overview', { cookie: cookieA })).status, 200);
  const audit = await call('/api/hub/saas/audit', { cookie: adminCookie });
  assert.ok(audit.json.items.some(x => x.action === 'plan.upsert'));
});

test('plan change via super admin unlocks bookings + subscriptions', async () => {
  const r = await call(`/api/hub/saas/tenants/${tenantB.id}/plan`,
    { method: 'PUT', cookie: adminCookie, body: { plan_slug: 'demo-growth' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.tenant.status, 'active');
  const svc = await call('/api/app/booking-services', { method: 'PUT', cookie: cookieB, body: {
    slug: 'beta-session', name_ar: 'جلسة بيتا', status: 'published', duration_min: 30 } });
  assert.equal(svc.status, 200, JSON.stringify(svc.json));
  const plan = await call('/api/app/plans', { method: 'PUT', cookie: cookieB, body: {
    slug: 'beta-monthly', name_ar: 'باقة بيتا', price_monthly: 149, status: 'published' } });
  assert.equal(plan.status, 200, JSON.stringify(plan.json));
  // A still cannot read B's selling plan or booking service.
  assert.equal((await call(`/api/app/plans/${plan.json.item.id}`, { cookie: cookieA })).status, 404);
  assert.equal((await call(`/api/app/booking-services/${svc.json.item.id}`, { cookie: cookieA })).status, 404);
});

test('suspended tenant is blocked from /api/app and its storefront; platform cannot suspend', async () => {
  const platform = (await pool.query("SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0];
  const noSuspend = await call(`/api/hub/saas/tenants/${platform.id}/suspend`,
    { method: 'POST', cookie: adminCookie, body: {} });
  assert.equal(noSuspend.status, 409);

  const s = await call(`/api/hub/saas/tenants/${tenantB.id}/suspend`,
    { method: 'POST', cookie: adminCookie, body: {} });
  assert.equal(s.status, 200);
  const dash = await call('/api/app/dashboard', { cookie: cookieB });
  assert.equal(dash.status, 403);
  assert.equal(dash.json.code, 'tenant_suspended');
  const me = await call('/api/saas/me', { cookie: cookieB });
  assert.equal(me.json.tenant.status, 'suspended');
  assert.equal((await call('/api/orbit/catalog?tenant=beta-shop')).status, 403);
  // A is unaffected.
  assert.equal((await call('/api/app/dashboard', { cookie: cookieA })).status, 200);

  const back = await call(`/api/hub/saas/tenants/${tenantB.id}/activate`,
    { method: 'POST', cookie: adminCookie, body: {} });
  assert.equal(back.status, 200);
  assert.equal((await call('/api/app/dashboard', { cookie: cookieB })).status, 200);
});

test('login/logout round-trip; cross-origin mutation refused', async () => {
  const login = await call('/api/saas/login', { method: 'POST',
    body: { email: 'alpha@example.com', password: 'tenant-pass-1234' } });
  assert.equal(login.status, 200);
  const c = cookieOf(login.setCookie, 'orbit_tenant');
  assert.equal((await call('/api/app/dashboard', { cookie: c })).status, 200);
  await call('/api/saas/logout', { method: 'POST', cookie: c, body: {} });
  assert.equal((await call('/api/app/dashboard', { cookie: c })).status, 401);

  const evil = await call('/api/app/settings', { method: 'PUT', cookie: cookieA,
    headers: { origin: 'https://evil.example.com' }, body: { name: 'اختراق' } });
  assert.equal(evil.status, 403);
});
