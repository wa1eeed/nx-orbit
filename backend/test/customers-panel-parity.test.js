'use strict';
/* Customers panel parity DB suite (2026-12-29): the tenant customers
 * list/detail mirror the super-admin page (status chips with counts,
 * trash, search, admin columns, full detail, opportunity status,
 * delete/restore under the admin money guards) on tenant data only.
 * Manual create stays (tenant-only, for manual invoices) with the
 * legacy PUT upsert; foreign ids answer 404; a locked customers
 * module answers 403 upgrade_required; payments hide when finance is
 * locked (admin: payments.read). Isolated throwaway PostgreSQL. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

let pool, server, base, A, B, converted, oppId;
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
  `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
   VALUES ($1,$2,$3)
   ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=$3`,
  [tenantId, module, enabled]);
const listOf = async (t, qs = '') => {
  const r = await call(`/api/app/customers${qs}`, { cookie: t.cookie });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json;
};

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('cust-a');
  B = await register('cust-b');
  await override(A.tenant.id, 'finance', true);
  // A real inquiry -> lead -> convert, exactly the admin path in.
  const inq = await call('/api/orbit/inquiries?tenant=cust-a',
    { method: 'POST', body: { name: 'عميل التحويل',
      email: 'converted@example.com', phone: '0555000111',
      interest: 'خدمة', message: 'أبغى عرض سعر' } });
  assert.equal(inq.status, 201, JSON.stringify(inq.json));
  const leads = await call('/api/app/leads', { cookie: A.cookie });
  const lead = leads.json.items[0];
  const conv = await call(`/api/app/leads/${lead.id}/convert`,
    { method: 'POST', cookie: A.cookie,
      body: { opportunity_title: 'صفقة التحويل', opportunity_value: 7000 } });
  assert.equal(conv.status, 200, JSON.stringify(conv.json));
  converted = conv.json.customer_id;
  const detail = await call(`/api/app/customers/${converted}`,
    { cookie: A.cookie });
  oppId = detail.json.opportunities[0].id;
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('list: admin shape, counts, search, status filter, isolation', async () => {
  const d = await listOf(A);
  assert.ok(Array.isArray(d.items) && d.counts && typeof d.counts === 'object');
  assert.ok(!('accounts' in d) && !('buyers' in d),
    'old accounts/buyers sections are gone');
  const row = d.items.find((c) => c.id === converted);
  assert.ok(row, 'converted customer in list');
  assert.equal(row.status, 'active');
  assert.equal(row.opportunities, 1);
  assert.equal(row.open_opportunities, 1);
  assert.equal(row.requests, 1);
  assert.equal(row.affiliate_name, null);
  assert.ok(d.counts.active >= 1);
  assert.ok(d.manual.some((c) => c.id === converted),
    'manual compat rows for the finance picker');
  // Search + status filter behave like admin.
  assert.equal((await listOf(A, '?q=converted@example.com')).items.length, 1);
  assert.equal((await listOf(A, '?q=لا-يوجد-هذا')).items.length, 0);
  assert.equal((await listOf(A, '?status=blocked')).items.length, 0);
  assert.ok((await listOf(A, '?status=active')).items
    .every((c) => c.status === 'active'));
  // B sees none of A's customers, by list or by search.
  assert.equal((await listOf(B)).items.length, 0);
  assert.equal((await listOf(B, '?q=converted@example.com')).items.length, 0);
});

test('manual create + legacy PUT upsert + validation', async () => {
  const made = await call('/api/app/customers', { method: 'POST',
    cookie: A.cookie, body: { name: 'عميل يدوي', kind: 'company',
      company_name: 'شركة يدوية', email: 'manual-cust@example.com',
      phone: '0555000222', status: 'inactive' } });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.equal(made.json.item.id, made.json.id);
  assert.equal(made.json.phone, '+966555000222');
  const id = made.json.id;
  assert.equal((await listOf(A, '?status=inactive')).items.length, 1);
  assert.ok((await listOf(A)).counts.inactive >= 1);
  // Legacy PUT upsert still updates the same row.
  const put = await call('/api/app/customers', { method: 'PUT',
    cookie: A.cookie, body: { id, name: 'عميل يدوي محدث',
      email: 'manual-cust@example.com' } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  assert.equal(put.json.item.name, 'عميل يدوي محدث');
  // Foreign upsert id is 404, never an edit across tenants.
  assert.equal((await call('/api/app/customers', { method: 'PUT',
    cookie: B.cookie, body: { id, name: 'اختراق' } })).status, 404);
  // Validation mirrors the admin edit form.
  for (const body of [{ email: 'x@example.com' },
    { name: 'x', email: 'not-an-email' },
    { name: 'x', phone: '123' },
    { name: 'x', kind: 'alien' },
    { name: 'x', status: 'weird' }]) {
    const r = await call('/api/app/customers',
      { method: 'POST', cookie: A.cookie, body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
});

test('detail: admin sections, edit, opportunity status, isolation', async () => {
  const d = await call(`/api/app/customers/${converted}`, { cookie: A.cookie });
  assert.equal(d.status, 200, JSON.stringify(d.json));
  for (const k of ['opportunities', 'leads', 'requests', 'payments']) {
    assert.ok(Array.isArray(d.json[k]), `detail.${k} is an array`);
  }
  assert.equal(d.json.leads.length, 1);
  assert.equal(d.json.requests.length, 1);
  assert.ok(d.json.opportunities[0].title.includes('عميل التحويل'));
  // Foreign detail/edit/delete/restore/opportunity are all 404.
  for (const [method, p, body] of [
    ['GET', `/api/app/customers/${converted}`],
    ['PATCH', `/api/app/customers/${converted}`, { name: 'x' }],
    ['POST', `/api/app/customers/${converted}/delete`, { reason: 'x' }],
    ['POST', `/api/app/customers/${converted}/restore`, {}],
    ['POST', `/api/app/opportunities/${oppId}/status`, { status: 'lost' }],
  ]) {
    const r = await call(p, { method, cookie: B.cookie, body });
    assert.equal(r.status, 404, `${method} ${p} -> ${r.status}`);
  }
  // Full edit like the admin form.
  const edit = await call(`/api/app/customers/${converted}`,
    { method: 'PATCH', cookie: A.cookie, body: {
      name: 'عميل التحويل المعدل', company_name: 'منشأة التحويل',
      kind: 'company', status: 'active', notes: 'ملاحظة داخلية',
      email: 'Converted@Example.com', phone: '0555000333' } });
  assert.equal(edit.status, 200, JSON.stringify(edit.json));
  assert.equal(edit.json.name, 'عميل التحويل المعدل');
  assert.equal(edit.json.email, 'converted@example.com');
  assert.equal(edit.json.phone, '+966555000333');
  assert.equal(edit.json.notes, 'ملاحظة داخلية');
  assert.equal((await call(`/api/app/customers/${converted}`,
    { method: 'PATCH', cookie: A.cookie, body: { status: 'weird' } }))
    .status, 400);
  // Opportunity status moves like admin; invalid status refused.
  assert.equal((await call(`/api/app/opportunities/${oppId}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'won' } }))
    .status, 200);
  assert.equal((await call(`/api/app/opportunities/${oppId}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'maybe' } }))
    .status, 400);
  assert.equal((await call(`/api/app/opportunities/${oppId}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'open' } }))
    .status, 200);
});

test('payments hide when finance is locked (admin payments.read)', async () => {
  await override(A.tenant.id, 'finance', false);
  try {
    const d = await call(`/api/app/customers/${converted}`,
      { cookie: A.cookie });
    assert.equal(d.status, 200);
    assert.equal(d.json.payments, null);
  } finally {
    await override(A.tenant.id, 'finance', true);
  }
  const d2 = await call(`/api/app/customers/${converted}`,
    { cookie: A.cookie });
  assert.ok(Array.isArray(d2.json.payments));
});

test('delete guards, trash, restore clash, staff limits', async () => {
  // Reason required; open opportunity blocks (admin money guard).
  assert.equal((await call(`/api/app/customers/${converted}/delete`,
    { method: 'POST', cookie: A.cookie, body: {} })).status, 400);
  const blocked = await call(`/api/app/customers/${converted}/delete`,
    { method: 'POST', cookie: A.cookie, body: { reason: 'تجريبي' } });
  assert.equal(blocked.status, 409, JSON.stringify(blocked.json));
  assert.equal(blocked.json.code, 'money_attached');
  // Outstanding manual invoice blocks too.
  const invCust = await call('/api/app/customers', { method: 'POST',
    cookie: A.cookie, body: { name: 'عميل فاتورة',
      email: 'inv-cust@example.com' } });
  const inv = await call('/api/app/finance/invoices', { method: 'POST',
    cookie: A.cookie,
    body: { customer_id: invCust.json.id, subtotal: 1000 } });
  assert.equal(inv.status, 200, JSON.stringify(inv.json));
  assert.equal((await call(`/api/app/customers/${invCust.json.id}/delete`,
    { method: 'POST', cookie: A.cookie, body: { reason: 'تجريبي' } }))
    .status, 409);
  // Plain manual customer: delete -> trash -> clash -> restore.
  const m = await call('/api/app/customers', { method: 'POST',
    cookie: A.cookie, body: { name: 'عميل الحذف',
      email: 'trash-cust@example.com' } });
  const mid = m.json.id;
  assert.equal((await call(`/api/app/customers/${mid}/delete`,
    { method: 'POST', cookie: A.cookie, body: { reason: 'مكرر' } }))
    .status, 200);
  assert.ok(!(await listOf(A)).items.some((c) => c.id === mid));
  assert.ok((await listOf(A, '?deleted=1')).items.some((c) => c.id === mid));
  const dead = await call(`/api/app/customers/${mid}`, { cookie: A.cookie });
  assert.equal(dead.status, 200);
  assert.ok(dead.json.deleted_at && dead.json.delete_reason === 'مكرر');
  // Legacy PUT must not edit/resurrect the deleted row.
  assert.equal((await call('/api/app/customers', { method: 'PUT',
    cookie: A.cookie, body: { id: mid, name: 'عودة' } })).status, 404);
  const clash = await call('/api/app/customers', { method: 'POST',
    cookie: A.cookie, body: { name: 'عميل متصادم',
      email: 'trash-cust@example.com' } });
  assert.equal((await call(`/api/app/customers/${mid}/restore`,
    { method: 'POST', cookie: A.cookie, body: {} })).status, 409);
  assert.equal((await call(`/api/app/customers/${clash.json.id}/delete`,
    { method: 'POST', cookie: A.cookie, body: { reason: 'مكرر' } }))
    .status, 200);
  const restored = await call(`/api/app/customers/${mid}/restore`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(restored.status, 200, JSON.stringify(restored.json));
  assert.equal(restored.json.deleted_at, null);
  // Staff: no trash, no delete, deleted detail hidden (admin
  // settings.manage analogue), live list still works.
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, limits)
     VALUES ($1,'customers','{"users":5}'::jsonb)
     ON CONFLICT (tenant_id, module)
     DO UPDATE SET limits='{"users":5}'::jsonb`, [A.tenant.id]);
  const invite = await call('/api/app/team/invites', { method: 'POST',
    cookie: A.cookie,
    body: { email: 'cust-staff@example.com', role: 'staff' } });
  assert.equal(invite.status, 200, JSON.stringify(invite.json));
  const token = new URL(invite.json.invite_link).hash.split('token=')[1];
  const accept = await call('/api/saas/invite/accept', { method: 'POST',
    body: { token, name: 'موظف العملاء', password: PW } });
  assert.equal(accept.status, 201, JSON.stringify(accept.json));
  const staff = cookieOf(accept.setCookie);
  assert.equal((await call('/api/app/customers',
    { cookie: staff })).status, 200);
  assert.equal((await call('/api/app/customers?deleted=1',
    { cookie: staff })).status, 403);
  assert.equal((await call(`/api/app/customers/${mid}/delete`,
    { method: 'POST', cookie: staff, body: { reason: 'x' } })).status, 403);
  assert.equal((await call(`/api/app/customers/${clash.json.id}`,
    { cookie: staff })).status, 404);
});

test('locked customers module: 403 upgrade_required everywhere', async () => {
  await override(A.tenant.id, 'customers', false);
  try {
    for (const [method, p, body] of [
      ['GET', '/api/app/customers'],
      ['POST', '/api/app/customers', { name: 'x' }],
      ['PUT', '/api/app/customers', { name: 'x' }],
      ['GET', `/api/app/customers/${converted}`],
      ['PATCH', `/api/app/customers/${converted}`, { name: 'x' }],
      ['POST', `/api/app/customers/${converted}/delete`, { reason: 'x' }],
      ['POST', `/api/app/customers/${converted}/restore`, {}],
      ['POST', `/api/app/opportunities/${oppId}/status`, { status: 'won' }],
    ]) {
      const r = await call(p, { method, cookie: A.cookie, body });
      assert.equal(r.status, 403, `${method} ${p} -> ${r.status}`);
      assert.equal(r.json.code, 'upgrade_required', `${method} ${p}`);
    }
  } finally {
    await pool.query(
      "DELETE FROM saas_entitlement_overrides WHERE tenant_id=$1 AND module='customers'",
      [A.tenant.id]);
  }
  assert.equal((await call('/api/app/customers',
    { cookie: A.cookie })).status, 200);
});
