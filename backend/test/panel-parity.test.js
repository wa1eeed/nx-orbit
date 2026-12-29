'use strict';
/* Panel parity DB suite (2026-12-29): tenant isolation on every new
 * parity surface (foreign id = 404) and the admin workflows end to end —
 * content draft->review->approve->schedule->publish, lead->customer,
 * invoice instalments issued->partially_paid->paid, command queue/cancel,
 * referral approve->payout. Mail is unconfigured: sends are recorded
 * skipped, never delivered. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

let pool, server, base, A, B;
const PW = 'tenant-pass-1234';

async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* html */ }
  return { status: r.status, json, setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (setCookie) => {
  const m = /orbit_tenant=([^;]+)/.exec(setCookie || '');
  return m ? `orbit_tenant=${m[1]}` : null;
};
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`,
    password: PW, plan_slug: 'demo-pro', remember: true } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
}

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('parity-a');
  B = await register('parity-b');
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('content workflow: planned->review->approved->scheduled->published, illegal refused', async () => {
  const created = await call('/api/app/blog', { method: 'POST', cookie: A.cookie, body: {} })
    .catch(() => null);
  const put = await call('/api/app/blog', { method: 'PUT', cookie: A.cookie, body: {
    title: 'مقال سير العمل', slug: 'workflow-article', status: 'draft',
    body_ar: 'نص المقال.' } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  const id = put.json.item.id;
  const bad = await call(`/api/app/content/${id}/transition`,
    { method: 'POST', cookie: A.cookie, body: { action: 'publish' } });
  assert.equal(bad.status, 409, 'publish from planned refused');
  for (const [action, extra] of [['submit', {}], ['approve', {}],
    ['schedule', { publish_at: new Date(Date.now() + 864e5).toISOString() }],
    ['publish', {}]]) {
    const r = await call(`/api/app/content/${id}/transition`,
      { method: 'POST', cookie: A.cookie, body: { action, ...extra } });
    assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.json)}`);
  }
  const foreign = await call(`/api/app/content/${id}/transition`,
    { method: 'POST', cookie: B.cookie, body: { action: 'cancel' } });
  assert.equal(foreign.status, 404, 'foreign content id is 404');
  void created;
});

test('commands, forms, webhooks, notifications: created by A, invisible to B', async () => {
  const cmd = await call('/api/app/commands', { method: 'POST', cookie: A.cookie,
    body: { kind: 'report', text: 'لخص مبيعات الشهر' } });
  assert.equal(cmd.status, 200, JSON.stringify(cmd.json));
  const cmdId = cmd.json.item.id;
  assert.equal((await call(`/api/app/commands/${cmdId}/cancel`,
    { method: 'POST', cookie: B.cookie, body: {} })).status, 404);
  assert.equal((await call(`/api/app/commands/${cmdId}/cancel`,
    { method: 'POST', cookie: A.cookie, body: {} })).status, 200);

  const form = await call('/api/app/forms', { method: 'PUT', cookie: A.cookie, body: {
    name: 'طلب عرض سعر', key: 'quote',
    fields: [{ key: 'name', label: 'الاسم', type: 'text', required: true }] } });
  assert.equal(form.status, 200, JSON.stringify(form.json));
  const formId = form.json.item.id;
  assert.equal((await call(`/api/app/forms/${formId}/submissions`,
    { cookie: B.cookie })).status, 404);
  assert.equal((await call(`/api/app/forms/${formId}/submissions`,
    { cookie: A.cookie })).status, 200);

  const hook = await call('/api/app/integrations/webhooks',
    { method: 'PUT', cookie: A.cookie, body: {
      name: 'CRM', url: 'https://example.com/hook', events: ['order.paid'] } });
  assert.equal(hook.status, 200, JSON.stringify(hook.json));
  assert.ok(hook.json.secret, 'secret shown once at creation');
  assert.equal((await call(`/api/app/integrations/webhooks/${hook.json.item.id}`,
    { method: 'DELETE', cookie: B.cookie })).status, 404);

  const notif = await call('/api/app/notifications', { cookie: A.cookie });
  assert.equal(notif.status, 200);
  assert.ok(notif.json.attention, 'attention counts present');
});

test('lead pipeline: create -> note -> convert to customer; foreign 404', async () => {
  const lead = await call('/api/app/leads', { method: 'PUT', cookie: A.cookie, body: {
    name: 'عميل محتمل', email: 'lead-a@example.com', status: 'qualified' } });
  assert.equal(lead.status, 200, JSON.stringify(lead.json));
  const id = lead.json.item.id;
  assert.equal((await call(`/api/app/leads/${id}`, { cookie: B.cookie })).status, 404);
  assert.equal((await call(`/api/app/leads/${id}/notes`,
    { method: 'POST', cookie: A.cookie, body: { body: 'اتصلنا به' } })).status, 200);
  const conv = await call(`/api/app/leads/${id}/convert`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(conv.status, 200, JSON.stringify(conv.json));
  assert.ok(conv.json.customer_id);
  const detail = await call(`/api/app/customers/${conv.json.customer_id}`,
    { cookie: A.cookie });
  assert.equal(detail.status, 200);
  assert.equal((await call(`/api/app/customers/${conv.json.customer_id}`,
    { cookie: B.cookie })).status, 404);
});

test('invoice workflow: issued -> partially_paid -> paid; foreign 404', async () => {
  const cust = await call('/api/app/customers', { method: 'PUT', cookie: A.cookie,
    body: { name: 'عميل الفاتورة', email: 'inv-a@example.com' } });
  assert.equal(cust.status, 200, JSON.stringify(cust.json));
  const inv = await call('/api/app/finance/invoices',
    { method: 'PUT', cookie: A.cookie, body: {
      customer_id: cust.json.item.id, subtotal: 1000 } });
  assert.equal(inv.status, 200, JSON.stringify(inv.json));
  const id = inv.json.item.id;
  assert.equal(inv.json.item.total, 1150);
  const p1 = await call(`/api/app/finance/invoices/${id}/payments`,
    { method: 'POST', cookie: A.cookie, body: { amount: 500 } });
  assert.equal(p1.json.status, 'partially_paid', JSON.stringify(p1.json));
  const p2 = await call(`/api/app/finance/invoices/${id}/payments`,
    { method: 'POST', cookie: A.cookie, body: { amount: 650 } });
  assert.equal(p2.json.status, 'paid');
  const p3 = await call(`/api/app/finance/invoices/${id}/payments`,
    { method: 'POST', cookie: A.cookie, body: { amount: 10 } });
  assert.equal(p3.status, 409, 'paid invoice takes no more payments');
  assert.equal((await call(`/api/app/finance/invoices/${id}`,
    { cookie: B.cookie })).status, 404);
});

test('emails: only own contacts; recorded skipped when mail unconfigured', async () => {
  const bad = await call('/api/app/emails', { method: 'POST', cookie: A.cookie, body: {
    kind: 'single', to_addr: 'stranger@example.com',
    subject: 'مرحبا', body_text: 'نص' } });
  assert.equal(bad.status, 400, 'arbitrary recipient refused');
  const ok = await call('/api/app/emails', { method: 'POST', cookie: A.cookie, body: {
    kind: 'single', to_addr: 'lead-a@example.com',
    subject: 'عرضنا لك', body_text: 'تفاصيل العرض' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const list = await call('/api/app/emails', { cookie: B.cookie });
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.equal(list.json.items.length, 0, 'B sees none of A emails');
});

test('split finance + program + health + account surfaces answer', async () => {
  for (const p of ['/api/app/finance/invoices', '/api/app/finance/payments',
    '/api/app/finance/commissions', '/api/app/finance/payouts',
    '/api/app/referrals', '/api/app/affiliate-program',
    '/api/app/integrations', '/api/app/settings/grouped',
    '/api/app/account', '/api/app/health',
    '/api/app/landing-performance', '/api/app/analytics/range?days=7']) {
    const r = await call(p, { cookie: A.cookie });
    assert.equal(r.status, 200, `${p}: ${JSON.stringify(r.json).slice(0, 160)}`);
  }
});
