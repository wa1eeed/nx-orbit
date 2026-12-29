'use strict';
/* Final-sweep sales/content/settings parity (2026-12-29): tenant request
 * reminders (stale + follow-up due, incl. a lead-less request, tenant
 * rules/settings, honest skipped mail), deep-link data (message key,
 * order invoice id shape), one-click WhatsApp reference, orders CSV =
 * admin behaviour (all leads, unfiltered), visit-journey totals over the
 * tenant's own visits + events, last_touch analytical only like admin, campaign
 * webhook events listed and actually delivered tenant-scoped, and the
 * named visual diffs (no password eyes, blog card after Buffer, Arabic
 * webhook labels with the raw key beside them).
 * Isolated throwaway PostgreSQL; webhook HTTP and mail are stubbed /
 * unconfigured — nothing external is reached. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

let pool, server, base, A, B, inquiryId, orderId, leadId;
const PW = 'tenant-pass-1234';
const realFetch = global.fetch;
const hookCalls = [];

async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await realFetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* csv */ }
  return { status: r.status, json, text, setCookie: r.headers.get('set-cookie') || '' };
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
const drain = async () => {
  const events = require('../src/core/events');
  for (let i = 0; i < 10 && await events.runOnce(pool); i++) { /* drain */ }
};

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  global.fetch = async (url, opts) => {
    if (String(url).includes('example.com')) {
      hookCalls.push({ url: String(url), headers: opts.headers, body: opts.body });
      return { status: 200, text: async () => 'ok' };
    }
    return realFetch(url, opts);
  };
  require('../src/modules/integrations/service')._setUrlCheck(async () => true);
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('sweep-a');
  B = await register('sweep-b');
  for (const t of [A, B]) {
    for (const m of ['integrations', 'tracking', 'campaigns', 'customers',
      'finance', 'emails', 'services']) {
      await pool.query(
        `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled, limits)
         VALUES ($1,$2,true,'{"users":10}'::jsonb)
         ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=true,
           limits='{"users":10}'::jsonb`, [t.tenant.id, m]);
    }
  }
  const prod = await call('/api/app/products', { method: 'PUT', cookie: A.cookie, body: {
    name_ar: 'خدمة المسح', name_en: 'Sweep service', slug: 'sweep-service',
    kind: 'service', price_amount: 1000, vat_included: true, status: 'published' } });
  assert.equal(prod.status, 200, JSON.stringify(prod.json));
  const inq = await call('/api/orbit/inquiries?tenant=sweep-a', { method: 'POST', body: {
    name: 'سارة المستفسرة', email: 'sara@example.com', phone: '0555000111',
    interest: 'خدمة المسح', message: 'أبغى تفاصيل' } });
  assert.equal(inq.status, 201, JSON.stringify(inq.json));
  const buy = await call('/api/orbit/checkout?tenant=sweep-a', { method: 'POST', body: {
    slug: 'sweep-service', qty: 1, name: 'خالد المشتري',
    email: 'khaled@example.com', phone: '0555000222' } });
  assert.equal(buy.status, 201, JSON.stringify(buy.json));
  const list = await call('/api/app/requests', { cookie: A.cookie });
  inquiryId = list.json.items.find((i) => i.kind === 'inquiry').id;
  orderId = list.json.items.find((i) => i.kind === 'purchase').id;
  const leads = await call('/api/app/leads', { cookie: A.cookie });
  leadId = leads.json.items.find((l) => l.email === 'sara@example.com').id;
  await drain();
});
test.after(async () => {
  global.fetch = realFetch;
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('reminders: stale + follow-up due + lead-less, tenant rules, skipped mail, idempotent', async () => {
  const form = (await pool.query(
    'SELECT form_id, form_version FROM form_submissions WHERE id=$1', [inquiryId])).rows[0];
  // A lead-less stale request for A, and one for B with reminders OFF.
  const mkLeadless = async (tenantId, ref) => (await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, lead_id,
       ref_code, status, data, created_at)
     VALUES ($1,$2,$5,NULL,$3,'new',$4,'2026-12-20T08:00:00+03:00') RETURNING id`,
    [tenantId, form.form_id, ref,
     JSON.stringify({ name: 'بلا عميل محتمل', email: 'nolead@example.com',
       phone: '0555000333', message: 'طلب قديم' }), form.form_version])).rows[0].id;
  const leadlessA = await mkLeadless(A.tenant.id, 'ORB-R-LEADL1');
  await mkLeadless(B.tenant.id, 'ORB-R-LEADL2');
  await pool.query(
    `UPDATE saas_tenants SET notification_reminder_settings='{"enabled":false}'
      WHERE id=$1`, [B.tenant.id]);
  // Follow-up due on the inquiry (handled, so only the date can remind).
  await pool.query(
    `UPDATE form_submissions SET status='in_progress',
       next_follow_up_at='2026-12-28T09:00:00+03:00' WHERE id=$1`, [inquiryId]);
  const RQ = require('../src/modules/requests/service');
  const monday = new Date('2026-12-28T10:00:00+03:00'); // business day
  const raised = await RQ.remindStale(monday);
  assert.ok(raised >= 2, `lead-less + follow-up reminders raised (${raised})`);
  assert.equal(await RQ.remindStale(monday), 0, 'same day: no repeat');
  await drain();
  const notesA = (await pool.query(
    `SELECT title, link FROM notifications
      WHERE tenant_id=$1 AND type='request.stale'`, [A.tenant.id])).rows;
  assert.ok(notesA.some((n) => n.link === `#/orders/${leadlessA}`),
    'lead-less reminder notice deep-links the request');
  assert.ok(notesA.some((n) => n.link === `#/orders/${inquiryId}`),
    'follow-up-due reminder notice');
  const notesB = (await pool.query(
    `SELECT id FROM notifications WHERE tenant_id=$1 AND type='request.stale'`,
    [B.tenant.id])).rows;
  assert.equal(notesB.length, 0, 'reminders off: B gets nothing');
  const mail = (await pool.query(
    `SELECT status FROM notification_deliveries
      WHERE channel='email' AND recipient LIKE $1`,
    [`tenant:${A.tenant.id}:%`])).rows;
  assert.ok(mail.every((m) => m.status === 'skipped'),
    'unconfigured mail is recorded skipped, never sent');
  // The lead-less request opens by deep link for its tenant, 404 for B.
  const open = await call(`/api/app/requests/${leadlessA}`, { cookie: A.cookie });
  assert.equal(open.status, 200, JSON.stringify(open.json));
  assert.equal(open.json.lead, null);
  const foreign = await call(`/api/app/requests/${leadlessA}`, { cookie: B.cookie });
  assert.equal(foreign.status, 404, 'foreign tenant id 404');
});

test('deep links: message key + order invoice shape', async () => {
  const reply = await call(`/api/app/requests/${inquiryId}/email`,
    { method: 'POST', cookie: A.cookie, body: { body: 'رد تجريبي' } });
  assert.equal(reply.status, 502, 'unconfigured mail: honest refusal');
  assert.equal(reply.json.error && reply.json.error.code || reply.json.code,
    'mail_not_configured');
  const detail = await call(`/api/app/requests/${inquiryId}`, { cookie: A.cookie });
  const msg = detail.json.messages.find((m) => m.direction === 'out');
  assert.ok(msg && /^r\d+$/.test(msg.key), 'message carries its email key');
  const tracked = await call(`/api/app/emails/${msg.key}`, { cookie: A.cookie });
  assert.equal(tracked.status, 200, 'deep link opens that exact message');
  const foreignMsg = await call(`/api/app/emails/${msg.key}`, { cookie: B.cookie });
  assert.equal(foreignMsg.status, 404, 'foreign message 404');
  // Paid order invoice deep link target exists in finance shape o<id>.
  await pool.query(
    `UPDATE orbit_orders SET paid_at=now(), invoice_ref='ORB-INV-SWEEP1'
      WHERE submission_id=$1`, [orderId]);
  const inv = await call(`/api/app/finance/invoices/o${orderId}`, { cookie: A.cookie });
  assert.equal(inv.status, 200, JSON.stringify(inv.json));
  assert.equal(inv.json.kind, 'order');
  const foreignInv = await call(`/api/app/finance/invoices/o${orderId}`,
    { cookie: B.cookie });
  assert.equal(foreignInv.status, 404, 'foreign invoice 404');
});

test('whatsapp reference: one click, linked, lookup, isolation', async () => {
  const r = await call(`/api/app/leads/${leadId}/whatsapp-ref`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.match(r.json.code, /^ORB-WA-[A-Z0-9]{6}$/);
  assert.ok(r.json.url.startsWith('https://wa.me/966555000111?text='),
    'wa.me link to the lead with the reference');
  assert.ok(decodeURIComponent(r.json.url).includes(r.json.code));
  const look = await call(`/api/app/interaction-refs/${r.json.code}`, { cookie: A.cookie });
  assert.equal(look.status, 200, JSON.stringify(look.json));
  assert.equal(look.json.lead_id, leadId, 'reference linked to the lead');
  const foreignGen = await call(`/api/app/leads/${leadId}/whatsapp-ref`,
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(foreignGen.status, 404, 'foreign lead 404');
  const foreignLook = await call(`/api/app/interaction-refs/${r.json.code}`,
    { cookie: B.cookie });
  assert.equal(foreignLook.status, 404, 'foreign reference 404');
});

test('orders CSV matches admin: all leads, unfiltered', async () => {
  const csv = await call('/api/app/leads/export.csv', { cookie: A.cookie });
  assert.equal(csv.status, 200);
  const lines = csv.text.trim().split(/\r?\n/);
  assert.ok(lines[0].startsWith('ref_code,created_at,status,source,name'),
    'admin lead columns');
  assert.ok(csv.text.includes('sara@example.com')
    && csv.text.includes('khaled@example.com'), 'every lead, no filter');
  const sub = fs.readFileSync(path.join(__dirname,
    '../../frontend/subscriber.js'), 'utf8');
  assert.ok(sub.includes("href: '/api/app/leads/export.csv', download: ''"),
    'orders button points at the unfiltered leads export like admin');
});

test('visit journey: tenant visit totals + events, other tenant excluded', async () => {
  const visitor = crypto.randomUUID();
  await pool.query('INSERT INTO visitors(id) VALUES ($1)', [visitor]);
  const mkVisit = async (tenantId, at, utm) => (await pool.query(
    `INSERT INTO visits(tenant_id, visitor_id, started_at, landing_path,
       utm_source, referrer_host)
     VALUES ($1,$2,$3,'/sweep-a',$4,NULL) RETURNING id`,
    [tenantId, visitor, at, utm])).rows[0].id;
  const v1 = await mkVisit(A.tenant.id, '2026-12-20T08:00:00+03:00', 'google');
  const v2 = await mkVisit(A.tenant.id, '2026-12-27T08:00:00+03:00', 'x');
  await mkVisit(B.tenant.id, '2026-12-19T08:00:00+03:00', 'other-tenant');
  await pool.query(
    `UPDATE form_submissions SET visitor_id=$2, visit_id=$3,
       created_at='2026-12-27T09:00:00+03:00' WHERE id=$1`,
    [inquiryId, visitor, v2]);
  await pool.query(
    `INSERT INTO tracking_events(at, type, visitor_id, visit_id, path, data)
     VALUES ('2026-12-27T08:05:00+03:00','page_view',$1,$2,'/sweep-a','{}'),
            ('2026-12-27T08:06:00+03:00','cta_click',$1,$2,'/sweep-a',
             '{"label":"اطلب"}')`, [visitor, v2]);
  const detail = await call(`/api/app/requests/${inquiryId}`, { cookie: A.cookie });
  const j = detail.json.visit;
  assert.equal(j.visitor.visits, 2, 'only this tenant visits count');
  assert.equal(j.visitor.first_source, 'google', 'first tenant source');
  assert.ok(String(j.visitor.first_seen_at).startsWith('2026-12-20'));
  assert.equal(j.events.length, 2, 'tenant tracked events in the journey');
  assert.equal(j.events[1].label, 'اطلب');
  assert.ok(v1 && j.visit, 'exact visit present');
});

test('last_touch: analytical only, exactly like admin (owner 2026-12-30)', async () => {
  const r = await call('/api/app/tracking/policy', { method: 'POST',
    cookie: A.cookie, body: { window_days: 30, model: 'last_touch' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.analytical_only, true);
  assert.equal(r.json.commission_model, 'first_valid_touch');
  assert.notEqual(r.json.policy.window_days, 30, 'window unchanged');
});

test('campaign webhook events: listed, delivered tenant-scoped', async () => {
  const list = await call('/api/app/integrations', { cookie: A.cookie });
  assert.ok(list.json.events.includes('campaign.activated'));
  assert.ok(list.json.events.includes('campaign.expired'));
  const hook = await call('/api/app/integrations/webhooks', { method: 'POST',
    cookie: A.cookie, body: { name: 'حملات', url: 'https://example.com/hook',
      events: ['campaign.activated', 'campaign.expired'], active: true } });
  assert.equal(hook.status, 200, JSON.stringify(hook.json));
  const hookB = await call('/api/app/integrations/webhooks', { method: 'POST',
    cookie: B.cookie, body: { name: 'حملات ب', url: 'https://example.com/hook-b',
      events: ['campaign.activated'], active: true } });
  assert.equal(hookB.status, 200, JSON.stringify(hookB.json));
  hookCalls.length = 0;
  const camp = await call('/api/app/campaigns', { method: 'POST', cookie: A.cookie,
    body: { slug: 'sweep-camp', name: 'حملة المسح', status: 'active' } });
  assert.ok([200, 201].includes(camp.status), JSON.stringify(camp.json));
  await drain();
  const acts = hookCalls.filter((c) => c.headers['x-nx-event'] === 'campaign.activated');
  assert.equal(acts.length, 1, 'delivered once, to A only');
  assert.ok(acts[0].url.includes('/hook') && !acts[0].url.includes('hook-b'));
  const payload = JSON.parse(acts[0].body);
  assert.equal(payload.data.tenant_id, A.tenant.id);
  assert.equal(payload.data.slug, 'sweep-camp');
  const end = await call(`/api/app/campaigns/${camp.json.id}`, { method: 'PUT',
    cookie: A.cookie, body: { status: 'ended' } });
  assert.equal(end.status, 200, JSON.stringify(end.json));
  await drain();
  assert.ok(hookCalls.some((c) => c.headers['x-nx-event'] === 'campaign.expired'),
    'ending the campaign broadcasts campaign.expired');
});

test('visual diffs: no password eyes, blog card after Buffer, Arabic labels', () => {
  const sub = fs.readFileSync(path.join(__dirname,
    '../../frontend/subscriber.js'), 'utf8');
  assert.ok(!sub.includes('pwEye'),
    'tenant-only password eyes removed (admin has none)');
  assert.equal((sub.match(/إظهار كلمة المرور/g) || []).length, 2,
    'only the auth (login/register) password toggle remains');
  const bufAt = sub.indexOf("await ctConnections(main, ['buffer'])");
  const blogAt = sub.indexOf("'داخل لوحتك'");
  assert.ok(bufAt > 0 && blogAt > bufAt, 'blog card after the Buffer card');
  assert.ok(sub.includes("fld('حد المنشورات المجدولة لكل قناة في باقتك'"),
    'Buffer queue limit label matches admin');
  assert.ok(sub.includes("'campaign.activated': 'تفعيل حملة'"),
    'Arabic webhook label with raw key beside it in the dialog');
});
