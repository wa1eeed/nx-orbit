'use strict';
/* Emails panel parity DB suite (2026-12-29): the tenant email center
 * mirrors the admin one (overview KPIs/daily, audience, campaigns,
 * message detail + tracking, compose single/segment/all) on tenant data
 * only. Same email at two tenants = two separate audiences; foreign
 * campaign/message/lead ids answer 404; opt-outs are per tenant; the
 * sender identity is the tenant's own settings; unconfigured mail is
 * recorded 'skipped' and a provider refusal 'failed' with the real
 * reason — never claimed sent. Isolated throwaway PostgreSQL; the
 * mailer is stubbed, so no live mail ever leaves. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

let pool, server, base, A, B, mailer, events, EM, RQ;
const sent = [];
let mailMode = 'ok';
const PW = 'tenant-pass-1234';
const drain = async () => { while (await events.runOnce(pool)) { /* until empty */ } };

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
async function lead(tenantId, ref, name, email, status = 'new', extra = '') {
  const r = await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name, email,
       created_by${extra ? ', email_opt_out_at' : ''})
     VALUES ($1,$2,'manual',$3,$4,$5,'test'${extra ? ', now()' : ''}) RETURNING id`,
    [tenantId, ref, status, name, email]);
  return Number(r.rows[0].id);
}
let leadA1, leadA2, leadB1;

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  mailer = require('../src/services/mailer');
  mailer.send = async (m) => {
    sent.push(m);
    if (mailMode === 'skipped') return { ok: false, skipped: true };
    if (mailMode === 'fail') {
      return { ok: false, status: 403, error: 'domain is not verified' };
    }
    return { ok: true, id: 'em_t' + sent.length };
  };
  events = require('../src/core/events');
  EM = require('../src/modules/email/service');
  RQ = require('../src/modules/requests/service');
  server = require('../src/app').listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('mail-a');
  B = await register('mail-b');
  // The trial plan does not carry the emails module; enable it for both
  // tenants (the locked-module test turns it back off for A).
  for (const t of [A, B]) {
    await pool.query(
      `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
       VALUES ($1,'emails',true)
       ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=true`,
      [t.tenant.id]);
  }
  // Same address at both tenants, plus one more each; A's second lead
  // and B's first have opted out of THEIR tenant only.
  leadA1 = await lead(A.tenant.id, 'ORB-L-MA0001', 'سارة', 'same@example.com');
  leadA2 = await lead(A.tenant.id, 'ORB-L-MA0002', 'محمد', 'm-a@example.com',
    'qualified');
  await lead(A.tenant.id, 'ORB-L-MA0003', 'ألغى عند أ', 'gone-a@example.com',
    'new', 'optout');
  leadB1 = await lead(B.tenant.id, 'ORB-L-MB0001', 'سارة ب', 'same@example.com');
  await lead(B.tenant.id, 'ORB-L-MB0002', 'خالد', 'k-b@example.com', 'qualified');
  // Tenant A's own sender identity in their settings.
  await pool.query(
    `UPDATE saas_tenants SET settings = settings ||
       '{"contact_email":"hello@a.example","contact_phone":"0555000111",
         "email":{"sender_name":"متجر أ","reply_to":"reply@a.example"}}'::jsonb
      WHERE id=$1`, [A.tenant.id]);
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('overview + audience: admin shapes, tenant data only', async () => {
  const o = await call('/api/app/emails/overview?days=30', { cookie: A.cookie });
  assert.equal(o.status, 200, JSON.stringify(o.json));
  for (const k of ['sent', 'delivered', 'opened', 'clicked', 'replies',
    'delayed', 'bounced', 'complained', 'suppressed', 'scheduled', 'failed',
    'unsubscribed', 'opens']) {
    assert.ok(k in o.json.totals, `totals missing ${k}`);
  }
  assert.ok(Array.isArray(o.json.daily));
  assert.equal(o.json.sender.sender_name, 'متجر أ');
  assert.equal(o.json.sender.reply_to, 'reply@a.example');

  const all = await call('/api/app/emails/audience?kind=all', { cookie: A.cookie });
  assert.equal(all.json.count, 2, 'own leads only, opted-out excluded');
  assert.equal(all.json.opted_out, 1);
  const seg = await call(
    '/api/app/emails/audience?kind=segment&statuses=qualified',
    { cookie: A.cookie });
  assert.equal(seg.json.count, 1);
  const allB = await call('/api/app/emails/audience?kind=all', { cookie: B.cookie });
  assert.equal(allB.json.count, 2, "A's opt-out does not block B's audience");
  // Foreign single lead is 404, never a recipient.
  const foreign = await call(
    `/api/app/emails/audience?kind=single&lead_id=${leadB1}`, { cookie: A.cookie });
  assert.equal(foreign.status, 404);
});

test('single send: tenant identity, detail, foreign ids 404', async () => {
  const r = await call('/api/app/emails', { method: 'POST', cookie: A.cookie,
    body: { kind: 'single', lead_id: leadA1, subject: 'عرضك جاهز',
      body: 'مرحباً {{name}}،\n\nأرفقنا لك العرض.' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.stats.sent, 1);
  assert.ok(r.json.single, 'single message id returned like admin');
  const m = sent[sent.length - 1];
  assert.equal(m.to, 'same@example.com');
  assert.match(m.from, /^متجر أ </, 'sender name from tenant settings');
  assert.equal(m.replyTo, 'reply@a.example');
  assert.match(m.html, /مرحباً سارة،/);
  assert.doesNotMatch(m.html, /فريق NX Orbit/, 'tenant brand, not platform');
  assert.doesNotMatch(m.html, /إلغاء الاشتراك/, 'personal mail: no unsubscribe');

  const key = `e${r.json.single}`;
  const detail = await call(`/api/app/emails/${key}`, { cookie: A.cookie });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.lead.id, leadA1);
  assert.deepEqual(detail.json.events, [], 'no events yet: honest empty list');
  const html = await call(`/api/app/emails/${key}/html`, { cookie: A.cookie });
  assert.equal(html.status, 200);
  assert.match(html.text, /عرضك جاهز/);
  const preview = await call(
    '/api/app/emails/preview?subject=مسودة&body=نص&kind=all', { cookie: A.cookie });
  assert.match(preview.text, /مسودة/);
  assert.match(preview.text, /إلغاء الاشتراك/, 'bulk preview shows unsubscribe');

  for (const p of [`/api/app/emails/${key}`, `/api/app/emails/${key}/html`,
    `/api/app/emails/campaigns/${r.json.id}`,
    `/api/app/emails?campaign=${r.json.id}`, `/api/app/emails?lead=${leadA1}`]) {
    const f = await call(p, { cookie: B.cookie });
    assert.equal(f.status, 404, `${p} foreign -> ${f.status}`);
  }
  const listB = await call('/api/app/emails?limit=100', { cookie: B.cookie });
  assert.equal(listB.json.total, 0, "B never sees A's messages");
});

test('bulk send via outbox, campaign detail, tracking events tenant-only', async () => {
  const before = sent.length;
  const r = await call('/api/app/emails', { method: 'POST', cookie: A.cookie,
    body: { kind: 'all', subject: 'جديدنا', body: 'أهلاً {{name}}',
      cta: { url: 'https://example.com/offer', label: 'شوف العرض' } } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.recipients, 2);
  assert.equal(sent.length, before, 'bulk waits for the outbox like admin');
  await drain();
  const c = await call(`/api/app/emails/campaigns/${r.json.id}`,
    { cookie: A.cookie });
  assert.equal(c.json.status, 'sent');
  assert.equal(c.json.stats.sent, 2);
  const rows = await call(`/api/app/emails?campaign=${r.json.id}&limit=200`,
    { cookie: A.cookie });
  assert.equal(rows.json.items.length, 2);
  const bulkMail = sent[sent.length - 1];
  assert.match(bulkMail.headers['List-Unsubscribe'], /\/t\/u\/\d+\./);
  assert.equal(bulkMail.headers['List-Unsubscribe-Post'],
    'List-Unsubscribe=One-Click');

  // Open + click events land on A's message only.
  const first = rows.json.items[0];
  const prov = (await pool.query(
    'SELECT provider_id FROM outbound_emails WHERE id=$1', [first.id])).rows[0];
  for (const [type, extra] of [['email.delivered', {}], ['email.opened', {}],
    ['email.clicked', { click: { link: 'https://example.com/offer' } }]]) {
    const out = await RQ.trackEvent({ type, created_at: new Date().toISOString(),
      data: { email_id: prov.provider_id, to: [first.to], ...extra } },
      'svix-' + type + '-' + first.id);
    assert.equal(out.outcome, 'tracked');
  }
  const detail = await call(`/api/app/emails/${first.key}`, { cookie: A.cookie });
  assert.equal(detail.json.delivery.opens, 1);
  assert.equal(detail.json.delivery.clicks[0].link, 'https://example.com/offer');
  assert.deepEqual(detail.json.events.map((e) => e.type),
    ['email.delivered', 'email.opened', 'email.clicked']);
  const evTenant = (await pool.query(
    'SELECT DISTINCT tenant_id FROM email_events WHERE email_id=$1',
    [prov.provider_id])).rows;
  assert.deepEqual(evTenant.map((x) => Number(x.tenant_id)), [Number(A.tenant.id)]);
  const opened = await call('/api/app/emails?state=opened', { cookie: A.cookie });
  assert.equal(opened.json.total, 1);
  const oB = await call('/api/app/emails/overview?days=30', { cookie: B.cookie });
  assert.equal(oB.json.totals.opened, 0, "A's opens never count for B");
});

test('unsubscribe is per tenant: A opt-out never blocks B', async () => {
  const tok = EM.unsubToken(leadA1);
  const out = await EM.unsubscribe(tok);
  assert.equal(out.ok, true);
  const allA = await call('/api/app/emails/audience?kind=all', { cookie: A.cookie });
  assert.equal(allA.json.count, 1, 'same@example.com out of A audience');
  const allB = await call('/api/app/emails/audience?kind=all', { cookie: B.cookie });
  assert.equal(allB.json.count, 2, 'same address still in B audience');
  const opt = (await pool.query(
    'SELECT tenant_id FROM email_optouts WHERE email=$1', ['same@example.com'])).rows;
  assert.deepEqual(opt.map((x) => Number(x.tenant_id)), [Number(A.tenant.id)]);
});

test('request replies appear in the tenant list; foreign detail 404', async () => {
  const form = (await pool.query(
    "SELECT id FROM forms WHERE key='orbit-inquiry'")).rows[0];
  const sub = (await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, data,
       status, ref_code, lead_id, source_path)
     VALUES ($1,$2,1,$3,'replied','ORB-R-MAIL01',$4,'/inquiry') RETURNING id`,
    [A.tenant.id, form.id, { name: 'سارة', email: 'same@example.com' },
      leadA1])).rows[0];
  const msg = (await pool.query(
    `INSERT INTO request_messages(submission_id, direction, to_addr, subject,
       body_text, status, sent_by)
     VALUES ($1,'out','same@example.com','رد على طلبك','تم الاستلام','sent','فريق أ')
     RETURNING id`, [sub.id])).rows[0];
  const list = await call('/api/app/emails?src=request', { cookie: A.cookie });
  assert.equal(list.json.total, 1);
  assert.equal(list.json.items[0].key, `r${msg.id}`);
  assert.equal(list.json.items[0].request.ref_code, 'ORB-R-MAIL01');
  const detail = await call(`/api/app/emails/r${msg.id}`, { cookie: A.cookie });
  assert.equal(detail.json.body, 'تم الاستلام');
  const foreign = await call(`/api/app/emails/r${msg.id}`, { cookie: B.cookie });
  assert.equal(foreign.status, 404);
});

test('unconfigured mail: skipped honestly, single answers 502', async () => {
  mailMode = 'skipped';
  try {
    const r = await call('/api/app/emails', { method: 'POST', cookie: A.cookie,
      body: { kind: 'single', lead_id: leadA2, subject: 'تنبيه', body: 'نص' } });
    assert.equal(r.status, 502, JSON.stringify(r.json));
    assert.equal(r.json.code, 'mail_not_configured');
    const row = (await pool.query(
      `SELECT status, error FROM outbound_emails
        WHERE tenant_id=$1 AND subject='تنبيه'`, [A.tenant.id])).rows[0];
    assert.equal(row.status, 'skipped');
    assert.match(row.error, /not configured/);

    const bulk = await call('/api/app/emails', { method: 'POST',
      cookie: A.cookie,
      body: { kind: 'segment', statuses: ['qualified'], subject: 'جماعية',
        body: 'نص جماعي' } });
    assert.equal(bulk.status, 200, JSON.stringify(bulk.json));
    await drain();
    const c = await call(`/api/app/emails/campaigns/${bulk.json.id}`,
      { cookie: A.cookie });
    assert.equal(c.json.status, 'skipped', 'never attempted != failed');
    assert.equal(c.json.stats.skipped, 1);
    assert.equal(c.json.stats.sent, 0);
  } finally { mailMode = 'ok'; }
});

test('provider refusal: failed with the real reason, 502 to the UI', async () => {
  mailMode = 'fail';
  try {
    const r = await call('/api/app/emails', { method: 'POST', cookie: A.cookie,
      body: { kind: 'single', lead_id: leadA2, subject: 'سيفشل', body: 'نص' } });
    assert.equal(r.status, 502, JSON.stringify(r.json));
    assert.equal(r.json.code, 'mail_failed');
    assert.match(r.json.error, /domain is not verified/);
    const row = (await pool.query(
      `SELECT status, error FROM outbound_emails
        WHERE tenant_id=$1 AND subject='سيفشل'`, [A.tenant.id])).rows[0];
    assert.equal(row.status, 'failed');
    assert.match(row.error, /domain is not verified/);
  } finally { mailMode = 'ok'; }
});

test('admin email center never sees tenant mail', async () => {
  const actor = require('../src/core/actor').systemActor('tester');
  const o = await EM.overview(actor, {});
  assert.equal(o.totals.sent, 0, 'platform overview excludes tenant sends');
  const a = await EM.audience(actor, { kind: 'all' });
  assert.equal(a.count, 0, 'platform audience excludes tenant leads');
  const l = await EM.list(actor, {});
  assert.equal(l.total, 0);
});

test('locked emails module: 403 upgrade_required', async () => {
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
     VALUES ($1,'emails',false)
     ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=false`,
    [A.tenant.id]);
  try {
    for (const [method, p, body] of [['GET', '/api/app/emails/overview'],
      ['GET', '/api/app/emails'], ['GET', '/api/app/emails/campaigns'],
      ['POST', '/api/app/emails', { kind: 'all', subject: 'x', body: 'y' }]]) {
      const r = await call(p, { method, cookie: A.cookie, body });
      assert.equal(r.status, 403, `${method} ${p} -> ${r.status}`);
      assert.equal(r.json.code, 'upgrade_required');
    }
  } finally {
    await pool.query(
      `UPDATE saas_entitlement_overrides SET enabled=true
        WHERE tenant_id=$1 AND module='emails'`, [A.tenant.id]);
  }
});
