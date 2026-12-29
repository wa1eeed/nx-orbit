'use strict';
/* Requests panel parity DB suite (2026-12-29): the tenant orders/inquiries
 * inbox mirrors the admin workflow on tenant data only — list chips/search/
 * filters/pagination, stats, bulk, CSV, rich detail, status/assignee/
 * follow-up/note, convert inquiry -> order, payment link honesty (tenant
 * Tap unconfigured), fulfilment transitions with unpaid confirmation,
 * email reply recorded skipped when mail is unconfigured, delete/restore
 * trash, spam release, locked-module 403. Foreign ids answer 404.
 * Isolated throwaway PostgreSQL; no external service is reachable
 * (helpers blank Resend; Tap has no keys). */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

let pool, server, base, A, B, inquiryId, orderId, productSlug;
const PW = 'tenant-pass-1234';

async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* csv/html */ }
  return { status: r.status, json, text, setCookie: r.headers.get('set-cookie') || '' };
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
  A = await register('req-a');
  B = await register('req-b');
  // A publishes a service, then a customer inquires and another buys.
  const prod = await call('/api/app/products', { method: 'PUT', cookie: A.cookie, body: {
    name_ar: 'خدمة الطلبات', name_en: 'Requests service', slug: 'req-service',
    kind: 'service', price_amount: 1000, vat_included: true, status: 'published' } });
  assert.equal(prod.status, 200, JSON.stringify(prod.json));
  productSlug = prod.json.item.slug;
  const inq = await call('/api/orbit/inquiries?tenant=req-a', { method: 'POST', body: {
    name: 'سارة المستفسرة', email: 'sara@example.com', phone: '0555000111',
    interest: 'خدمة الطلبات', message: 'أبغى تفاصيل الخدمة ومدتها' } });
  assert.equal(inq.status, 201, JSON.stringify(inq.json));
  const buy = await call('/api/orbit/checkout?tenant=req-a', { method: 'POST', body: {
    slug: productSlug, qty: 2, name: 'خالد المشتري', email: 'khaled@example.com',
    phone: '0555000222', requirements: 'تسليم خلال أسبوع' } });
  assert.equal(buy.status, 201, JSON.stringify(buy.json));
  assert.equal(buy.json.payment_status, 'awaiting_payment');
  assert.equal(buy.json.payment_error, 'payment_not_configured',
    'no Tap keys: checkout is honest, never paid');
  const list = await call('/api/app/requests', { cookie: A.cookie });
  assert.equal(list.status, 200, JSON.stringify(list.json));
  inquiryId = list.json.items.find((i) => i.kind === 'inquiry').id;
  orderId = list.json.items.find((i) => i.kind === 'purchase').id;
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('list: admin shape, kind/status chips, search, filters, pagination', async () => {
  const all = await call('/api/app/requests', { cookie: A.cookie });
  assert.equal(all.json.total, 2);
  assert.ok(Array.isArray(all.json.forms) && all.json.forms.length >= 2, 'form filter options');
  const inq = await call('/api/app/requests?kind=inquiry', { cookie: A.cookie });
  assert.deepEqual(inq.json.items.map((i) => i.id), [inquiryId]);
  assert.equal(inq.json.items[0].customer.name, 'سارة المستفسرة');
  assert.equal(inq.json.items[0].status, 'new');
  const buy = await call('/api/app/requests?kind=purchase', { cookie: A.cookie });
  assert.deepEqual(buy.json.items.map((i) => i.id), [orderId]);
  assert.equal(buy.json.items[0].order.paid, false);
  assert.equal(buy.json.items[0].order.fulfillment_status, 'awaiting_payment');
  assert.equal(buy.json.items[0].order.total, 2000);
  const sub = await call('/api/app/requests?kind=subscription', { cookie: A.cookie });
  assert.equal(sub.json.total, 0);
  const open = await call('/api/app/requests?status=open', { cookie: A.cookie });
  assert.equal(open.json.total, 2);
  const done = await call('/api/app/requests?status=done', { cookie: A.cookie });
  assert.equal(done.json.total, 0);
  const q = await call('/api/app/requests?q=' + encodeURIComponent('سارة'), { cookie: A.cookie });
  assert.deepEqual(q.json.items.map((i) => i.id), [inquiryId], 'search by name');
  const qMail = await call('/api/app/requests?q=khaled@example.com', { cookie: A.cookie });
  assert.deepEqual(qMail.json.items.map((i) => i.id), [orderId], 'search by email');
  const page1 = await call('/api/app/requests?limit=1&offset=0', { cookie: A.cookie });
  const page2 = await call('/api/app/requests?limit=1&offset=1', { cookie: A.cookie });
  assert.equal(page1.json.items.length, 1);
  assert.equal(page2.json.items.length, 1);
  assert.notEqual(page1.json.items[0].id, page2.json.items[0].id, 'pagination moves');
  assert.equal(page1.json.total, 2);
  const assignedNone = await call('/api/app/requests?assigned=none', { cookie: A.cookie });
  assert.equal(assignedNone.json.total, 2);
  const today = await call('/api/app/requests?age=today', { cookie: A.cookie });
  assert.equal(today.json.total, 2);
});

test('stats: admin KPI shape with honest notify state', async () => {
  const st = await call('/api/app/requests/stats?days=30', { cookie: A.cookie });
  assert.equal(st.status, 200, JSON.stringify(st.json));
  assert.equal(st.json.total, 2);
  assert.equal(st.json.new, 2);
  assert.equal(st.json.open, 2);
  assert.ok(Array.isArray(st.json.by_form));
  assert.equal(st.json.notify.mail_configured, false, 'mail unconfigured in tests');
  assert.ok(st.json.notify.recipients.includes('req-a@example.com'));
  const stb = await call('/api/app/requests/stats?days=30', { cookie: B.cookie });
  assert.equal(stb.json.total, 0, 'B stats see none of A');
});

test('isolation: B sees nothing of A, foreign id is 404 everywhere', async () => {
  const listB = await call('/api/app/requests', { cookie: B.cookie });
  assert.equal(listB.json.total, 0);
  for (const [method, p, body] of [
    ['GET', `/api/app/requests/${inquiryId}`],
    ['PATCH', `/api/app/requests/${inquiryId}`, { status: 'done' }],
    ['POST', `/api/app/requests/${inquiryId}/notes`, { body: 'x' }],
    ['POST', `/api/app/requests/${inquiryId}/email`, { body: 'x' }],
    ['POST', `/api/app/requests/${inquiryId}/seen`, {}],
    ['POST', `/api/app/requests/${inquiryId}/convert-to-order`, { product_slug: productSlug }],
    ['POST', `/api/app/requests/${orderId}/payment-link`, {}],
    ['PATCH', `/api/app/requests/${orderId}/order`, { fulfillment_status: 'delivered' }],
    ['POST', `/api/app/requests/${inquiryId}/delete`, { reason: 'x' }],
    ['POST', `/api/app/requests/${inquiryId}/restore`, {}],
    ['POST', `/api/app/requests/${inquiryId}/release-spam`, {}],
  ]) {
    const r = await call(p, { method, cookie: B.cookie, body });
    assert.equal(r.status, 404, `${method} ${p} -> ${r.status}`);
  }
  const bulk = await call('/api/app/requests/bulk', { method: 'POST', cookie: B.cookie,
    body: { ids: [inquiryId, orderId], status: 'done' } });
  assert.equal(bulk.json.updated, 0, 'bulk never touches foreign rows');
  assert.equal(bulk.json.skipped, 2);
  const csvB = await call('/api/app/requests/export.csv', { cookie: B.cookie });
  assert.ok(!csvB.text.includes('سارة'), 'B CSV has none of A rows');
});

test('detail: rich admin shape (hero facts, order, visit, thread, timeline)', async () => {
  const d = await call(`/api/app/requests/${orderId}`, { cookie: A.cookie });
  assert.equal(d.status, 200, JSON.stringify(d.json).slice(0, 300));
  assert.equal(d.json.kind, 'purchase');
  assert.equal(d.json.customer.email, 'khaled@example.com');
  assert.ok(d.json.ref_code && d.json.form && d.json.source && d.json.type);
  assert.equal(d.json.order.items.length, 1);
  assert.equal(d.json.order.items[0].qty, 2);
  assert.equal(d.json.order.total, 2000);
  assert.equal(d.json.order.paid, false);
  assert.equal(d.json.payment_enabled, false, 'tenant Tap unconfigured, said honestly');
  assert.equal(d.json.mail_configured, false);
  assert.equal(d.json.can_email, false);
  assert.ok(d.json.visit && 'channel' in d.json.visit, 'visit journey present');
  assert.ok(Array.isArray(d.json.answers) && Array.isArray(d.json.messages));
  assert.ok(d.json.events.length >= 1, 'timeline has the order event');
  assert.ok(Array.isArray(d.json.other_requests) && Array.isArray(d.json.person_requests));
  assert.deepEqual(d.json.statuses,
    ['new', 'in_progress', 'replied', 'waiting', 'done', 'closed', 'spam']);
  const di = await call(`/api/app/requests/${inquiryId}`, { cookie: A.cookie });
  assert.equal(di.json.kind, 'inquiry');
  assert.equal(di.json.order, null);
  assert.ok(di.json.message.includes('تفاصيل الخدمة'));
});

test('status workflow + assignee + follow-up + note, lead syncs contacted', async () => {
  const people = await call('/api/app/requests/assignees', { cookie: A.cookie });
  assert.equal(people.json.items.length, 1);
  const me = people.json.items[0].id;
  const peopleB = await call('/api/app/requests/assignees', { cookie: B.cookie });
  const foreignUser = peopleB.json.items[0].id;
  const badAssign = await call(`/api/app/requests/${inquiryId}`, { method: 'PATCH',
    cookie: A.cookie, body: { assigned_to: foreignUser } });
  assert.equal(badAssign.status, 400, 'cannot assign to another tenant user');
  const badStatus = await call(`/api/app/requests/${inquiryId}`, { method: 'PATCH',
    cookie: A.cookie, body: { status: 'waiting_customer' } });
  assert.equal(badStatus.status, 400, 'admin status vocabulary only');
  const upd = await call(`/api/app/requests/${inquiryId}`, { method: 'PATCH',
    cookie: A.cookie, body: { status: 'waiting', note: 'بانتظار ردها',
      assigned_to: me, next_follow_up_at: new Date(Date.now() + 864e5).toISOString() } });
  assert.equal(upd.status, 200, JSON.stringify(upd.json));
  assert.equal(upd.json.status, 'waiting');
  assert.equal(upd.json.assigned_to, me);
  assert.equal(upd.json.assigned_email, 'req-a@example.com');
  assert.ok(upd.json.next_follow_up_at);
  assert.ok(upd.json.events.some((e) => e.kind === 'status' && e.data.to === 'waiting'));
  assert.ok(upd.json.events.some((e) => e.kind === 'assign'));
  assert.ok(upd.json.events.some((e) => e.kind === 'follow_up'));
  const lead = (await pool.query(
    'SELECT l.status FROM hub_leads l JOIN form_submissions s ON s.lead_id=l.id WHERE s.id=$1',
    [inquiryId])).rows[0];
  assert.notEqual(lead.status, 'new', 'handled request syncs the lead out of new');
  const mine = await call('/api/app/requests?assigned=me', { cookie: A.cookie });
  assert.deepEqual(mine.json.items.map((i) => i.id), [inquiryId]);
  const note = await call(`/api/app/requests/${inquiryId}/notes`, { method: 'POST',
    cookie: A.cookie, body: { body: 'ملاحظة داخلية للفريق' } });
  assert.equal(note.status, 200);
  assert.ok(note.json.events.some((e) => e.kind === 'note' && e.body.includes('ملاحظة داخلية')));
  const audit = (await pool.query(
    "SELECT count(*)::int AS n FROM saas_audit WHERE tenant_id=$1 AND action LIKE 'request.%'",
    [A.tenant.id])).rows[0];
  assert.ok(audit.n >= 2, 'tenant audit rows written');
});

test('bulk + CSV on tenant rows only', async () => {
  const bulk = await call('/api/app/requests/bulk', { method: 'POST', cookie: A.cookie,
    body: { ids: [inquiryId, orderId], status: 'in_progress' } });
  assert.equal(bulk.status, 200, JSON.stringify(bulk.json));
  assert.equal(bulk.json.updated, 2);
  const list = await call('/api/app/requests?status=in_progress', { cookie: A.cookie });
  assert.equal(list.json.total, 2);
  const csv = await call('/api/app/requests/export.csv?kind=purchase', { cookie: A.cookie });
  assert.equal(csv.status, 200);
  assert.ok(csv.text.includes('خالد المشتري') && csv.text.includes('2000'), 'CSV row for the order');
  assert.ok(!csv.text.includes('سارة'), 'CSV respects the kind filter');
  const csvAll = await call('/api/app/requests/export.csv', { cookie: A.cookie });
  assert.ok(csvAll.text.includes('سارة المستفسرة') && csvAll.text.includes('المرجع'));
});

test('convert inquiry to order + payment link honesty', async () => {
  const conv = await call(`/api/app/requests/${inquiryId}/convert-to-order`,
    { method: 'POST', cookie: A.cookie, body: { product_slug: productSlug, qty: 1 } });
  assert.equal(conv.status, 200, JSON.stringify(conv.json));
  assert.ok(conv.json.pay_url.includes('/pay-order/'), 'pay-order link minted');
  assert.equal(conv.json.payment_enabled, false, 'Tap state said honestly');
  assert.equal(conv.json.order.converted, true);
  assert.equal(conv.json.order.total, 1000);
  const again = await call(`/api/app/requests/${inquiryId}/convert-to-order`,
    { method: 'POST', cookie: A.cookie, body: { product_slug: productSlug } });
  assert.equal(again.status, 409, 'already an order');
  const d = await call(`/api/app/requests/${inquiryId}`, { cookie: A.cookie });
  assert.equal(d.json.kind, 'purchase', 'same record became the order');
  assert.ok(d.json.events.some((e) => e.kind === 'order'), 'conversion on timeline');
  const link = await call(`/api/app/requests/${inquiryId}/payment-link`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(link.status, 503, 'no dead payment link while Tap unconfigured');
  assert.equal(link.json.code, 'payment_not_configured');
});

test('fulfilment transitions: unpaid needs explicit confirmation', async () => {
  const noConfirm = await call(`/api/app/requests/${orderId}/order`, { method: 'PATCH',
    cookie: A.cookie, body: { fulfillment_status: 'in_progress' } });
  assert.equal(noConfirm.status, 400);
  assert.equal(noConfirm.json.code, 'unpaid_confirmation_required');
  const refund = await call(`/api/app/requests/${orderId}/order`, { method: 'PATCH',
    cookie: A.cookie, body: { fulfillment_status: 'refunded', allow_unpaid: true } });
  assert.equal(refund.status, 400, 'only a paid order can be refunded');
  const ok = await call(`/api/app/requests/${orderId}/order`, { method: 'PATCH',
    cookie: A.cookie, body: { fulfillment_status: 'in_progress', allow_unpaid: true,
      delivery_note: 'بدأ التنفيذ', delivery_url: 'https://example.com/deliver' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.order.fulfillment_status, 'in_progress');
  assert.equal(ok.json.order.delivery_note, 'بدأ التنفيذ');
  for (const st of ['waiting_customer', 'shipped', 'delivered']) {
    const r = await call(`/api/app/requests/${orderId}/order`, { method: 'PATCH',
      cookie: A.cookie, body: { fulfillment_status: st } });
    assert.equal(r.status, 200, `${st}: ${JSON.stringify(r.json)}`);
    assert.equal(r.json.order.fulfillment_status, st);
  }
  const d = await call(`/api/app/requests/${orderId}`, { cookie: A.cookie });
  assert.ok(d.json.events.filter((e) => e.kind === 'order').length >= 4,
    'every fulfilment change is on the timeline');
});

test('email reply: recorded skipped while mail unconfigured, status unmoved', async () => {
  const before = await call(`/api/app/requests/${inquiryId}`, { cookie: A.cookie });
  const r = await call(`/api/app/requests/${inquiryId}/email`, { method: 'POST',
    cookie: A.cookie, body: { body: 'شكرًا لتواصلك، هذه التفاصيل' } });
  assert.equal(r.status, 502, JSON.stringify(r.json));
  assert.equal(r.json.code, 'mail_not_configured');
  const after = await call(`/api/app/requests/${inquiryId}`, { cookie: A.cookie });
  assert.equal(after.json.status, before.json.status, 'no replied claim without a send');
  const msg = after.json.messages[after.json.messages.length - 1];
  assert.equal(msg.direction, 'out');
  assert.equal(msg.status, 'skipped', 'skipped is recorded in the thread');
  assert.ok(after.json.events.some((e) => e.kind === 'email_out'));
});

test('delete/restore trash + spam release, tenant-scoped', async () => {
  const noReason = await call(`/api/app/requests/${orderId}/delete`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(noReason.status, 400, 'reason required like admin');
  const del = await call(`/api/app/requests/${orderId}/delete`,
    { method: 'POST', cookie: A.cookie, body: { reason: 'طلب تجريبي' } });
  assert.equal(del.status, 200, JSON.stringify(del.json));
  const list = await call('/api/app/requests', { cookie: A.cookie });
  assert.ok(!list.json.items.some((i) => i.id === orderId), 'deleted leaves the list');
  const trash = await call('/api/app/requests?deleted=1', { cookie: A.cookie });
  assert.ok(trash.json.items.some((i) => i.id === orderId), 'trash shows it');
  const gone = await call(`/api/app/requests/${orderId}`, { cookie: B.cookie });
  assert.equal(gone.status, 404);
  const restore = await call(`/api/app/requests/${orderId}/restore`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(restore.status, 200, JSON.stringify(restore.json));
  assert.equal(restore.json.deleted_at, null);

  // A spam-held submission for A (no lead), released into A's inbox.
  const form = (await pool.query("SELECT id FROM forms WHERE key='orbit-inquiry'")).rows[0];
  const spam = (await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, data, status,
       is_spam, spam_reason, ref_code, source_path)
     VALUES ($1,$2,1,$3,'spam',true,'filter','ORB-R-SPAM01','/inquiry') RETURNING id`,
    [A.tenant.id, form.id,
     { name: 'زائر حقيقي', email: 'real@example.com', phone: '0555000333',
       message: 'استفسار حقيقي التقطه الفلتر' }])).rows[0];
  const spamList = await call('/api/app/requests?status=spam', { cookie: A.cookie });
  assert.ok(spamList.json.items.some((i) => i.id === Number(spam.id)));
  const foreignRelease = await call(`/api/app/requests/${spam.id}/release-spam`,
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(foreignRelease.status, 404);
  const released = await call(`/api/app/requests/${spam.id}/release-spam`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(released.status, 200, JSON.stringify(released.json));
  assert.equal(released.json.status, 'new');
  assert.ok(released.json.lead && released.json.lead.ref_code, 'tenant lead created');
  const leadTenant = (await pool.query(
    'SELECT tenant_id FROM hub_leads WHERE id=$1', [released.json.lead.id])).rows[0];
  assert.equal(Number(leadTenant.tenant_id), Number(A.tenant.id));
});

test('locked services module: convert refused 403 upgrade_required', async () => {
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
     VALUES ($1,'services',false)
     ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=false`, [A.tenant.id]);
  try {
    const inq = await call('/api/orbit/inquiries?tenant=req-a', { method: 'POST', body: {
      name: 'مستفسر ثانٍ', email: 'second@example.com', phone: '0555000444',
      message: 'استفسار آخر' } });
    assert.equal(inq.status, 201);
    const list = await call('/api/app/requests?kind=inquiry&q=second@example.com',
      { cookie: A.cookie });
    const id = list.json.items[0].id;
    const conv = await call(`/api/app/requests/${id}/convert-to-order`,
      { method: 'POST', cookie: A.cookie, body: { product_slug: productSlug } });
    assert.equal(conv.status, 403, JSON.stringify(conv.json));
    assert.equal(conv.json.code, 'upgrade_required');
  } finally {
    await pool.query(
      "DELETE FROM saas_entitlement_overrides WHERE tenant_id=$1 AND module='services'",
      [A.tenant.id]);
  }
});
