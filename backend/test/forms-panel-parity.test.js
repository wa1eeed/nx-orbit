'use strict';
/* Forms panel parity DB suite (2026-12-29): the tenant forms page mirrors
 * the super-admin editor (list shape + schemas, create, versioned save
 * with expected_version conflict, archive/activate, preview, replies) on
 * the tenant's own forms only. Key isolation: the same slug at two
 * tenants is two forms; a foreign key answers 404; tenant forms never
 * appear in or get overwritten from the platform admin service. A public
 * submission on the tenant's page lands as request + lead + notification
 * inside that business only — never for another tenant or the platform.
 * Isolated throwaway PostgreSQL; mail unconfigured (helpers blank
 * Resend), so notification email is recorded skipped, never claimed sent. */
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

/* Every admin field type, in order, with options/width/show_if/consent. */
const FIELDS = [
  { key: 'name', type: 'text', label: 'الاسم', required: true, width: 'half' },
  { key: 'phone', type: 'phone', label: 'رقم الجوال', required: true,
    width: 'half', placeholder: '05XXXXXXXX' },
  { key: 'email', type: 'email', label: 'البريد الإلكتروني', required: true, width: 'full' },
  { key: 'company', type: 'text', label: 'اسم المنشأة', width: 'half' },
  { key: 'service', type: 'select', label: 'الخدمة', required: true, options: [
    { value: 'cleaning', label: 'تنظيف' }, { value: 'moving', label: 'نقل' }] },
  { key: 'extras', type: 'multi_select', label: 'إضافات', options: [
    { value: 'urgent', label: 'مستعجل' }, { value: 'weekend', label: 'نهاية أسبوع' }] },
  { key: 'contact_by', type: 'radio', label: 'التواصل عبر', options: [
    { value: 'phone', label: 'جوال' }, { value: 'email', label: 'بريد' }] },
  { key: 'budget', type: 'number', label: 'الميزانية', min: 100, max: 100000 },
  { key: 'notes', type: 'textarea', label: 'ملاحظات', max_length: 500,
    show_if: { field: 'service', equals: 'moving' } },
  { key: 'offers', type: 'checkbox', label: 'أرسلوا لي العروض' },
  { key: 'privacy', type: 'consent', label: 'الخصوصية', required: true,
    consent_text: 'أوافق على معالجة بياناتي للتواصل بشأن طلبي فقط.' },
];
const formBody = (name, extra = {}) => ({ key: 'quote-request', name,
  lang: 'ar', fields: FIELDS,
  settings: { submit_label: 'أرسل الطلب', success_title: 'تم استلام طلبك',
    success_message: 'وصلنا طلبك، سنتواصل معك قريبًا.', interest: name,
    notify_emails: ['alerts-a@example.com'] }, ...extra });

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('form-a');
  B = await register('form-b');
  // The starter demo plan does not include forms; enable it (and the CRM
  // surface the replies land in) for both tenants, like a paid plan.
  for (const t of [A, B]) {
    for (const mod of ['forms', 'customers']) {
      await pool.query(
        `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
         VALUES ($1,$2,true)
         ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=true`,
        [t.tenant.id, mod]);
    }
  }
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('create + list: admin shape, schemas, same slug at two tenants', async () => {
  const ra = await call('/api/app/forms', { method: 'POST', cookie: A.cookie,
    body: formBody('طلب عرض سعر أ') });
  assert.equal(ra.status, 200, JSON.stringify(ra.json));
  assert.equal(ra.json.key, 'quote-request');
  assert.equal(ra.json.version, 1);
  assert.equal(ra.json.status, 'active');
  assert.match(ra.json.public_url, /\/form-a\/forms\/quote-request$/);
  assert.deepEqual(ra.json.fields.map((f) => f.type),
    FIELDS.map((f) => f.type));

  const rb = await call('/api/app/forms', { method: 'POST', cookie: B.cookie,
    body: formBody('طلب عرض سعر ب') });
  assert.equal(rb.status, 200, JSON.stringify(rb.json));
  assert.notEqual(rb.json.id, ra.json.id);

  const list = await call('/api/app/forms', { cookie: A.cookie });
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.equal(list.json.items.length, 1);
  assert.equal(list.json.items[0].name, 'طلب عرض سعر أ');
  assert.equal(list.json.items[0].submissions, 0);
  assert.deepEqual(list.json.field_types,
    ['text', 'email', 'phone', 'number', 'select', 'multi_select',
     'checkbox', 'radio', 'textarea', 'consent']);
  assert.deepEqual(list.json.lead_keys,
    ['name', 'email', 'phone', 'company', 'message', 'interest']);
  assert.deepEqual(list.json.field_schema.properties.type.enum,
    list.json.field_types);
  assert.ok(list.json.settings_schema.properties.notify_emails);
  // Internal prefixed keys never leak to the tenant surface.
  assert.ok(!JSON.stringify(list.json).includes(`t${A.tenant.id}-`));
});

test('foreign key answers 404 everywhere; platform admin cannot see it', async () => {
  const rb = await call('/api/app/forms', { method: 'POST', cookie: B.cookie,
    body: { ...formBody('نموذج ب السري'), key: 'secret-form' } });
  assert.equal(rb.status, 200, JSON.stringify(rb.json));
  for (const [method, p, body] of [
    ['GET', '/api/app/forms/secret-form'],
    ['GET', '/api/app/forms/secret-form/submissions'],
    ['GET', '/api/app/forms/secret-form/preview'],
    ['POST', '/api/app/forms/secret-form/archive', {}],
    ['POST', '/api/app/forms/secret-form/activate', {}],
    ['GET', '/api/orbit/forms/secret-form?tenant=form-a'],
    ['POST', '/api/orbit/forms/secret-form/submissions?tenant=form-a',
      { name: 'x', phone: '0555000111', email: 'x@example.com' }],
  ]) {
    const r = await call(p, { method, cookie: A.cookie, body });
    assert.equal(r.status, 404, `${method} ${p} -> ${r.status}`);
  }
  // B's form is untouched by A's attempts.
  const bForm = await call('/api/app/forms/secret-form', { cookie: B.cookie });
  assert.equal(bForm.json.status, 'active');
  assert.equal(bForm.json.version, 1);

  // Super-admin service: tenant forms are invisible and unoverwritable,
  // even by their internal prefixed key.
  const FM = require('../src/modules/forms/service');
  const actor = { label: 'test-admin',
    permissions: new Set(['forms.read', 'forms.write']) };
  const internal = `t${A.tenant.id}-quote-request`;
  const adminList = await FM.listForms(actor);
  assert.ok(!adminList.items.some((f) => f.key === internal
    || f.name === 'طلب عرض سعر أ'));
  await assert.rejects(() => FM.getForm(actor, internal),
    (e) => e.status === 404);
  await assert.rejects(() => FM.archiveForm(actor, internal),
    (e) => e.status === 404);
  await assert.rejects(() => FM.saveForm(actor,
    { ...formBody('اختراق'), key: internal }), (e) => e.status === 404);
  const still = await call('/api/app/forms/quote-request', { cookie: A.cookie });
  assert.equal(still.json.name, 'طلب عرض سعر أ');
  assert.equal(still.json.status, 'active');

  // The platform landing endpoint refuses a tenant form's internal key.
  const landing = await call(`/landing/_form/${internal}`,
    { method: 'POST', body: { name: 'x', phone: '0555000111',
      email: 'x@example.com', service: 'cleaning', privacy: true } });
  assert.equal(landing.status, 404, landing.text);
});

test('versioned save: expected_version conflict, invalid definitions', async () => {
  const cur = await call('/api/app/forms/quote-request', { cookie: A.cookie });
  const stale = await call('/api/app/forms/quote-request',
    { method: 'PUT', cookie: A.cookie,
      body: { ...formBody('طلب عرض سعر أ محدث'),
        expected_version: cur.json.version + 5 } });
  assert.equal(stale.status, 409, JSON.stringify(stale.json));
  assert.equal(stale.json.code, 'version_conflict');

  const ok = await call('/api/app/forms/quote-request',
    { method: 'PUT', cookie: A.cookie,
      body: { ...formBody('طلب عرض سعر أ محدث'),
        expected_version: cur.json.version } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.version, cur.json.version + 1);
  assert.equal(ok.json.name, 'طلب عرض سعر أ محدث');

  for (const fields of [
    [...FIELDS, FIELDS[0]], // duplicate key
    FIELDS.map((f) => f.key === 'service' ? { ...f, options: [] } : f),
    FIELDS.map((f) => f.key === 'privacy'
      ? { key: 'privacy', type: 'consent', label: 'الخصوصية', required: true } : f),
    FIELDS.map((f) => ({ ...f, required: false })), // no required contact
    FIELDS.map((f) => f.key === 'notes'
      ? { ...f, show_if: { field: 'nope', equals: 'x' } } : f),
  ]) {
    const r = await call('/api/app/forms/quote-request',
      { method: 'PUT', cookie: A.cookie,
        body: { name: 'x', lang: 'ar', fields, settings: {} } });
    assert.equal(r.status, 400, JSON.stringify(r.json));
    assert.equal(r.json.code, 'invalid_form');
  }
});

test('archive hides the public page; activate restores it; preview', async () => {
  const prev = await call('/api/app/forms/quote-request/preview',
    { cookie: A.cookie });
  assert.equal(prev.status, 200, JSON.stringify(prev.json));
  assert.match(prev.json.public_url, /\/form-a\/forms\/quote-request$/);
  assert.equal(prev.json.item.fields.length, FIELDS.length);

  const arch = await call('/api/app/forms/quote-request/archive',
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(arch.json.status, 'archived');
  const gone = await call('/api/orbit/forms/quote-request?tenant=form-a');
  assert.equal(gone.status, 404);
  const post = await call(
    '/api/orbit/forms/quote-request/submissions?tenant=form-a',
    { method: 'POST', body: { name: 'x', phone: '0555000111',
      email: 'x@example.com', service: 'cleaning', privacy: true } });
  assert.equal(post.status, 404);

  const act = await call('/api/app/forms/quote-request/activate',
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(act.json.status, 'active');
  const pub = await call('/api/orbit/forms/quote-request?tenant=form-a');
  assert.equal(pub.status, 200, JSON.stringify(pub.json));
  assert.equal(pub.json.item.fields.length, FIELDS.length);
  // Public definition never exposes notification addresses.
  assert.ok(!JSON.stringify(pub.json).includes('alerts-a@example.com'));
  assert.equal(pub.json.item.settings.submit_label, 'أرسل الطلب');
});

test('public submission lands only in its tenant: replies, request, lead, notice', async () => {
  const bad = await call(
    '/api/orbit/forms/quote-request/submissions?tenant=form-a',
    { method: 'POST', body: { name: 'زائر', _t: 60000 } });
  assert.equal(bad.status, 422, JSON.stringify(bad.json));
  assert.ok(bad.json.details.fields.email || bad.json.details.fields.phone);

  const r = await call(
    '/api/orbit/forms/quote-request/submissions?tenant=form-a',
    { method: 'POST', body: { name: 'زائر النموذج', phone: '0555000222',
      email: 'visitor-a@example.com', company: 'شركة الزائر',
      service: 'moving', extras: ['urgent'], contact_by: 'phone',
      budget: 5000, notes: 'نقل مكتب', offers: true, privacy: true,
      _t: 60000, _idem: 'forms-parity-1' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.ok(r.json.ref);

  // Retry with the same idempotency key is the same request, not a copy.
  const again = await call(
    '/api/orbit/forms/quote-request/submissions?tenant=form-a',
    { method: 'POST', body: { name: 'زائر النموذج', phone: '0555000222',
      email: 'visitor-a@example.com', service: 'moving', privacy: true,
      _t: 60000, _idem: 'forms-parity-1' } });
  assert.equal(again.json.ref, r.json.ref);

  const subsA = await call('/api/app/forms/quote-request/submissions',
    { cookie: A.cookie });
  assert.equal(subsA.json.total, 1);
  assert.equal(subsA.json.items[0].ref_code, r.json.ref);
  assert.equal(subsA.json.items[0].data.service, 'moving');
  assert.ok(subsA.json.items[0].lead_id);
  assert.ok(subsA.json.items[0].consent.privacy);

  // Same slug at B: no reply, no request, no lead there.
  const subsB = await call('/api/app/forms/quote-request/submissions',
    { cookie: B.cookie });
  assert.equal(subsB.json.total, 0);
  const reqB = await call('/api/app/requests', { cookie: B.cookie });
  assert.ok(!(reqB.json.items || []).some((x) => x.ref_code === r.json.ref));
  const leadsB = await call('/api/app/leads', { cookie: B.cookie });
  assert.ok(!(leadsB.json.items || [])
    .some((x) => x.email === 'visitor-a@example.com'));

  // A's requests inbox and leads pipeline carry it.
  const reqA = await call('/api/app/requests', { cookie: A.cookie });
  assert.ok((reqA.json.items || []).some((x) => x.ref_code === r.json.ref),
    JSON.stringify(reqA.json).slice(0, 400));
  const leadsA = await call('/api/app/leads', { cookie: A.cookie });
  assert.ok((leadsA.json.items || [])
    .some((x) => x.email === 'visitor-a@example.com'));

  // Stored rows belong to A; the platform tenant has neither.
  const platform = (await pool.query(
    "SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0].id;
  const stored = (await pool.query(
    `SELECT s.tenant_id, l.tenant_id AS lead_tenant FROM form_submissions s
       JOIN hub_leads l ON l.id=s.lead_id WHERE s.ref_code=$1`,
    [r.json.ref])).rows[0];
  assert.equal(Number(stored.tenant_id), Number(A.tenant.id));
  assert.equal(Number(stored.lead_tenant), Number(A.tenant.id));
  assert.notEqual(Number(stored.tenant_id), Number(platform));

  // Notification: A's bell + skipped email (incl. the form's own
  // notify_emails); nothing on the platform bell or B's.
  const { runOnce } = require('../src/core/events');
  await runOnce(pool, { limit: 50 });
  const bellA = (await pool.query(
    `SELECT title, link FROM notifications
      WHERE tenant_id=$1 AND type='request.received'`, [A.tenant.id])).rows;
  assert.ok(bellA.some((n) => n.title.includes(r.json.ref)),
    JSON.stringify(bellA));
  assert.ok(bellA.every((n) => String(n.link).startsWith('#/orders/')));
  const bellB = (await pool.query(
    `SELECT count(*)::int AS n FROM notifications
      WHERE tenant_id=$1 AND type='request.received'`, [B.tenant.id])).rows[0].n;
  assert.equal(bellB, 0);
  const bellPlatform = (await pool.query(
    `SELECT count(*)::int AS n FROM notifications
      WHERE user_id IS NOT NULL AND title LIKE $1`,
    [`%${r.json.ref}%`])).rows[0].n;
  assert.equal(bellPlatform, 0);
  const deliveries = (await pool.query(
    `SELECT recipient, status FROM notification_deliveries
      WHERE recipient LIKE $1 OR recipient LIKE $2`,
    [`tenant:${A.tenant.id}:%`, '%alerts-a@example.com%'])).rows;
  assert.ok(deliveries.some((d) => d.recipient.includes('alerts-a@example.com')),
    JSON.stringify(deliveries));
});

test('legacy thin-editor options present in admin option shape', async () => {
  await pool.query(
    `INSERT INTO forms(tenant_id, tenant_key, key, name, lang, fields, settings)
     VALUES ($1,'legacy',$2,'قديم','ar',$3,'{}')`,
    [A.tenant.id, `t${A.tenant.id}-legacy`, JSON.stringify([
      { key: 'name', type: 'text', label: 'الاسم', required: true },
      { key: 'email', type: 'email', label: 'البريد', required: true },
      { key: 'choice', type: 'select', label: 'اختيار',
        options: ['أول', 'ثاني'] }])]);
  const r = await call('/api/app/forms/legacy', { cookie: A.cookie });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.fields[2].options,
    [{ value: 'option_1', label: 'أول' }, { value: 'option_2', label: 'ثاني' }]);
  // Pre-parity numeric reply link still resolves inside the tenant.
  const byId = await call(`/api/app/forms/${r.json.id}/submissions`,
    { cookie: A.cookie });
  assert.equal(byId.status, 200, JSON.stringify(byId.json));
  const foreignById = await call(`/api/app/forms/${r.json.id}/submissions`,
    { cookie: B.cookie });
  assert.equal(foreignById.status, 404);
});

test('locked forms module: 403 upgrade_required', async () => {
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
     VALUES ($1,'forms',false)
     ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=false`,
    [A.tenant.id]);
  try {
    for (const [method, p, body] of [
      ['GET', '/api/app/forms'],
      ['POST', '/api/app/forms', formBody('x')],
      ['GET', '/api/app/forms/quote-request'],
      ['GET', '/api/app/forms/quote-request/submissions'],
    ]) {
      const r = await call(p, { method, cookie: A.cookie, body });
      assert.equal(r.status, 403, `${method} ${p} -> ${r.status}`);
      assert.equal(r.json.code, 'upgrade_required');
    }
  } finally {
    await pool.query(
      `UPDATE saas_entitlement_overrides SET enabled=true
        WHERE tenant_id=$1 AND module='forms'`, [A.tenant.id]);
  }
});
