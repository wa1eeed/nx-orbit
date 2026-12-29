'use strict';
/* NX Orbit SaaS parity: username pages + onboarding API, subscriber panel
 * surfaces (blog/calendar/social/media/customers/leads/finance/affiliates/
 * links/campaigns/verification/MCP) with tenant isolation proven per
 * surface, entitlement gates, subscription billing lifecycle with a local
 * fake Tap (trial -> pay -> grace -> suspend -> recover, upgrade prorate,
 * downgrade scheduled, free plan, honest no-keys state), per-tenant store
 * Tap keys, invite/reset tokens, custom-domain verification state, tenant
 * client accounts, /api/v1 alias and the OpenAPI document. Nothing live:
 * Tap is a local fake and mail is unconfigured. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let pool, app, server, base, fakeTap, charges, TAP;
let A, B, C; // {cookie, tenant, slug}
const PW = 'tenant-pass-1234';

async function call(p, { method = 'GET', cookie, body, headers = {} } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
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
async function register(slug, planSlug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`,
    password: PW, owner_name: 'المالك', activity: 'services',
    plan_slug: planSlug, remember: true } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie, 'orbit_tenant'), tenant: r.json.tenant,
    plan: r.json.plan, slug, me: r.json };
}
async function setPlatformTap(mode) {
  const { seal } = require('../src/core/secrets');
  const { putSetting } = require('../src/core/settings');
  if (!mode) {
    await putSetting({ query: pool.query.bind(pool) }, 'tap', { enabled: false });
    return null;
  }
  await putSetting({ query: pool.query.bind(pool) }, 'tap', { enabled: true, mode,
    test: { public_key: 'pk_test_parity123456', secret_key: seal('sk_test_parity123456') },
    live: { public_key: 'pk_live_parity123456', secret_key: seal('sk_live_parity123456') } });
  return mode === 'live' ? 'sk_live_parity123456' : 'sk_test_parity123456';
}
function lastCharge() { return [...charges.values()].at(-1); }
async function tapWebhook(urlPath, charge, secret) {
  const hash = crypto.createHmac('sha256', secret).update(TAP.hashString(charge)).digest('hex');
  return call(urlPath, { method: 'POST', headers: { hashstring: hash }, body: charge });
}
const capture = (charge) => { charge.status = 'CAPTURED'; return charge; };

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  TAP = require('../src/modules/finance/tap');
  charges = new Map();
  fakeTap = http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.method === 'POST' && req.url === '/charges') {
        const b = JSON.parse(body || '{}');
        const id = 'chg_' + crypto.randomBytes(6).toString('hex');
        const ch = { id, status: 'INITIATED', amount: b.amount, currency: b.currency,
          reference: { transaction: b.reference.transaction, order: b.reference.order,
            gateway: 'gw1', payment: 'pay1' },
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

test('username availability: valid, reserved, invalid; onboarding register', async () => {
  let r = await call('/api/saas/username-available?username=alpha-pro');
  assert.equal(r.json.available, true);
  assert.equal(r.json.url, 'https://orbit.nx.sa/alpha-pro');
  for (const u of ['admin', 'app', 'api', 'blog', 'services', 'billing', 'mcp']) {
    r = await call(`/api/saas/username-available?username=${u}`);
    assert.equal(r.json.available, false, u);
    assert.equal(r.json.reason, 'reserved', u);
  }
  for (const u of ['ab', 'a--b', '-abc', 'abc-', 'a'.repeat(32)]) {
    r = await call(`/api/saas/username-available?username=${encodeURIComponent(u)}`);
    assert.equal(r.json.available, false, u);
  }
  A = await register('alpha-pro', 'demo-pro');
  B = await register('beta-start', 'demo-starter');
  C = await register('gamma-pro', 'demo-pro');
  assert.equal(A.tenant.page_url, 'https://orbit.nx.sa/alpha-pro');
  assert.equal(A.tenant.activity, 'services');
  assert.equal(A.plan.slug, 'demo-pro');
  r = await call('/api/saas/username-available?username=alpha-pro');
  assert.equal(r.json.available, false);
  assert.equal(r.json.reason, 'taken');
  // remember-me: long-lived cookie
  assert.match(A.cookie, /^orbit_tenant=/);
});

test('storefront resolves by username URL; unknown username 404; catalogue scoped', async () => {
  let r = await call('/alpha-pro');
  assert.equal(r.status, 200);
  assert.match(r.text, /<html/i);
  r = await call('/alpha-pro/blog');
  assert.equal(r.status, 200);
  r = await call('/alpha-pro/en/blog');
  assert.equal(r.status, 200);
  r = await call('/no-such-user-xyz');
  assert.equal(r.status, 404);
  r = await call('/app');
  assert.equal(r.status, 200);
  // catalogue isolation by tenant context
  await call('/api/app/products', { method: 'PUT', cookie: A.cookie, body: {
    slug: 'alpha-service', name_ar: 'خدمة ألفا', kind: 'service',
    price_amount: 500, status: 'published' } });
  await call('/api/app/products', { method: 'PUT', cookie: B.cookie, body: {
    slug: 'beta-service', name_ar: 'خدمة بيتا', kind: 'service',
    price_amount: 300, status: 'published' } });
  r = await call('/api/orbit/catalog?tenant=alpha-pro');
  const slugs = (r.json.items || []).map(i => i.slug);
  assert.ok(slugs.includes('alpha-service'));
  assert.ok(!slugs.includes('beta-service'));
});

test('blog: publish, public tenant blog, cross-tenant 404', async () => {
  const created = await call('/api/app/blog', { method: 'PUT', cookie: A.cookie, body: {
    title: 'مقال ألفا', title_en: 'Alpha article', slug: 'alpha-article',
    body_ar: 'نص المقال المنشور.', status: 'published', category: 'أخبار' } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = created.json.item.id;
  let r = await call('/api/app/blog', { cookie: B.cookie });
  assert.equal((r.json.items || []).length, 0);
  r = await call('/api/app/blog', { method: 'PUT', cookie: C.cookie, body: {
    id, title: 'اختطاف', slug: 'hijack', body_ar: 'x', status: 'draft' } });
  assert.equal(r.status, 404);
  r = await call(`/api/app/blog/${id}`, { method: 'DELETE', cookie: C.cookie });
  assert.equal(r.status, 404);
  r = await call('/api/orbit/blog?tenant=alpha-pro');
  assert.ok((r.json.items || []).some(a => a.slug === 'alpha-article'));
  r = await call('/api/orbit/blog/alpha-article?tenant=alpha-pro');
  assert.equal(r.status, 200);
  assert.match(r.json.item.body_ar, /نص المقال/);
  r = await call('/api/orbit/blog?tenant=beta-start');
  assert.equal((r.json.items || []).length, 0);
  // draft stays private
  await call('/api/app/blog', { method: 'PUT', cookie: A.cookie, body: {
    title: 'مسودة سرية', slug: 'secret-draft', body_ar: 'سر', status: 'draft' } });
  r = await call('/api/orbit/blog/secret-draft?tenant=alpha-pro');
  assert.equal(r.status, 404);
});

test('entitlement gates: locked modules visible server-side as upgrade_required', async () => {
  for (const p of ['/api/app/analytics', '/api/app/finance', '/api/app/social',
                   '/api/app/mcp', '/api/app/affiliates', '/api/app/verification',
                   '/api/app/links', '/api/app/campaigns', '/api/app/calendar']) {
    const r = await call(p, { cookie: B.cookie });
    assert.equal(r.status, 403, p);
    assert.equal(r.json.code, 'upgrade_required', p);
  }
  for (const p of ['/api/app/analytics', '/api/app/finance', '/api/app/social',
                   '/api/app/mcp', '/api/app/affiliates', '/api/app/verification',
                   '/api/app/links', '/api/app/campaigns', '/api/app/calendar',
                   '/api/app/dashboard', '/api/app/media', '/api/app/customers',
                   '/api/app/leads', '/api/app/billing', '/api/app/team',
                   '/api/app/domain', '/api/app/audit']) {
    const r = await call(p, { cookie: A.cookie });
    assert.equal(r.status, 200, `${p}: ${JSON.stringify(r.json).slice(0, 200)}`);
  }
  const dash = await call('/api/app/dashboard', { cookie: A.cookie });
  assert.ok(dash.json.stats && Array.isArray(dash.json.series) && dash.json.funnel);
  assert.equal(dash.json.series.length, 14);
});

test('isolation: media, customers, leads, finance, social, links, campaigns', async () => {
  // media
  const media = await call('/api/app/media', { method: 'PUT', cookie: A.cookie, body: {
    url: 'https://example.com/alpha.jpg', alt_ar: 'صورة ألفا' } });
  assert.equal(media.status, 200, JSON.stringify(media.json));
  let r = await call('/api/app/media', { cookie: C.cookie });
  assert.equal((r.json.items || []).length, 0);
  r = await call(`/api/app/media/${media.json.item.id}`, { method: 'DELETE', cookie: C.cookie });
  assert.equal(r.status, 404);
  // manual customer + finance invoice isolation
  const cust = await call('/api/app/customers', { method: 'PUT', cookie: A.cookie, body: {
    name: 'عميل ألفا اليدوي', email: 'manual-a@example.com' } });
  assert.equal(cust.status, 200, JSON.stringify(cust.json));
  // Finance parity (090): admin-shape invoice; a foreign customer id is
  // refused and a foreign invoice id answers 404.
  r = await call('/api/app/finance/invoices', { method: 'POST', cookie: C.cookie, body: {
    customer_id: cust.json.item.id, subtotal: 100 } });
  assert.equal(r.status, 400);
  const inv = await call('/api/app/finance/invoices', { method: 'POST', cookie: A.cookie, body: {
    customer_id: cust.json.item.id, subtotal: 1000, notes: 'خدمة' } });
  assert.equal(inv.status, 200, JSON.stringify(inv.json));
  assert.equal(inv.json.total, '1150.00'); // +15% VAT
  r = await call(`/api/app/finance/invoices/${inv.json.id}`,
    { cookie: C.cookie });
  assert.equal(r.status, 404);
  // leads
  const lead = await call('/api/app/leads', { method: 'PUT', cookie: A.cookie, body: {
    name: 'محتمل ألفا', email: 'lead-a@example.com' } });
  assert.equal(lead.status, 200, JSON.stringify(lead.json));
  r = await call('/api/app/leads', { cookie: C.cookie });
  assert.equal((r.json.items || []).length, 0);
  r = await call('/api/app/leads', { method: 'PUT', cookie: C.cookie, body: {
    id: lead.json.item.id, status: 'converted' } });
  assert.equal(r.status, 404);
  // social accounts + posts
  await call('/api/app/social/accounts', { method: 'PUT', cookie: A.cookie, body: {
    platform: 'x', handle: '@alpha', url: 'https://x.com/alpha' } });
  const post = await call('/api/app/social/posts', { method: 'PUT', cookie: A.cookie, body: {
    text: 'منشور ألفا', channel: 'x', status: 'planned' } });
  assert.equal(post.status, 200, JSON.stringify(post.json));
  r = await call('/api/app/social', { cookie: C.cookie });
  assert.equal((r.json.accounts || []).length, 0);
  assert.equal((r.json.posts || []).length, 0);
  r = await call(`/api/app/social/posts/${post.json.item.id}`, { method: 'DELETE', cookie: C.cookie });
  assert.equal(r.status, 404);
  // calendar shows own content only
  r = await call('/api/app/calendar', { cookie: A.cookie });
  assert.ok((r.json.items || []).length >= 2);
  r = await call('/api/app/calendar', { cookie: C.cookie });
  assert.equal((r.json.items || []).length, 0);
  // tracking links + campaigns
  const link = await call('/api/app/links', { method: 'PUT', cookie: A.cookie, body: {
    name: 'حملة ألفا', destination: '/services' } });
  assert.equal(link.status, 200, JSON.stringify(link.json));
  r = await call('/api/app/links', { method: 'PUT', cookie: C.cookie, body: {
    id: link.json.item.id, name: 'اختطاف', destination: '/' } });
  assert.equal(r.status, 404);
  const camp = await call('/api/app/campaigns', { method: 'PUT', cookie: A.cookie, body: {
    name: 'حملة إطلاق', slug: 'launch', status: 'active', cost_amount: 500 } });
  assert.equal(camp.status, 200, JSON.stringify(camp.json));
  r = await call('/api/app/campaigns', { cookie: C.cookie });
  assert.equal((r.json.items || []).length, 0);
  r = await call('/api/app/campaigns', { method: 'PUT', cookie: C.cookie, body: {
    id: camp.json.item.id, name: 'اختطاف', slug: 'launch' } });
  assert.equal(r.status, 404);
});

test('isolation: affiliates + verification results', async () => {
  const partner = await call('/api/app/affiliates', { method: 'PUT', cookie: A.cookie, body: {
    display_name: 'مسوق ألفا', status: 'active' } });
  assert.equal(partner.status, 200, JSON.stringify(partner.json));
  assert.ok(partner.json.item.code);
  assert.match(partner.json.item.link, /ref=/);
  let r = await call('/api/app/affiliates', { cookie: C.cookie });
  assert.equal((r.json.partners || []).length, 0);
  // seed a referral for A; C must not touch it
  const ref = (await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, code, order_total,
       commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,1000,10,100,'pending') RETURNING id`,
    [A.tenant.id, partner.json.item.id, partner.json.item.code])).rows[0];
  r = await call(`/api/app/affiliates/referrals/${ref.id}/status`,
    { method: 'PUT', cookie: C.cookie, body: { status: 'paid' } });
  assert.equal(r.status, 404);
  r = await call(`/api/app/affiliates/referrals/${ref.id}/status`,
    { method: 'PUT', cookie: A.cookie, body: { status: 'approved' } });
  assert.equal(r.status, 200);
  // verification result isolation (seeded rows; no external call)
  const vr = (await pool.query(
    `INSERT INTO verify_results(tenant_id, ref, provider, endpoint, platform, grp, payload)
     VALUES ($1,'vr-alpha','test','test','test','test','{"secret":"alpha"}'::jsonb) RETURNING id`,
    [A.tenant.id])).rows[0];
  r = await call(`/api/app/verification/results/${vr.id}`, { cookie: C.cookie });
  assert.equal(r.status, 404);
  r = await call(`/api/app/verification/results/${vr.id}`, { cookie: A.cookie });
  assert.equal(r.status, 200);
  A.partnerCode = partner.json.item.code;
});

test('MCP tenant tokens: gate, scopes, isolation, revoke, expiry', async () => {
  let r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: B.cookie,
    body: { name: 'مساعد بيتا' } });
  assert.equal(r.status, 403);
  r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie,
    body: { name: 'مساعد ألفا', scopes: ['read'] } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const readToken = r.json.token;
  assert.match(readToken, /^orb_tenant_/);
  const rpc = (token, method, params) => call('/mcp/tenant', { method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: { jsonrpc: '2.0', id: 1, method, params } });
  r = await rpc(readToken, 'tools/list', {});
  assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 300));
  r = await rpc(readToken, 'tools/call', { name: 'get_overview', arguments: {} });
  const text = JSON.stringify(r.json);
  assert.match(text, /alpha-pro/);
  assert.ok(!text.includes('gamma-pro'));
  // read-only token cannot write drafts
  r = await rpc(readToken, 'tools/call',
    { name: 'create_blog_draft', arguments: { title: 'مسودة ممنوعة', body_ar: 'x' } });
  assert.match(JSON.stringify(r.json), /scope|forbidden|not allowed|error/i);
  // write token creates a draft that stays unpublished
  r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie,
    body: { name: 'كاتب ألفا', scopes: ['read', 'content.write'] } });
  const writeToken = r.json.token;
  const writeId = r.json.item ? r.json.item.id : r.json.id;
  r = await rpc(writeToken, 'tools/call',
    { name: 'create_blog_draft', arguments: { title: 'مسودة المساعد', body_ar: 'نص' } });
  assert.ok(r.json.result && r.json.result.isError !== true, JSON.stringify(r.json).slice(0, 300));
  r = await call('/api/orbit/blog?tenant=alpha-pro');
  assert.ok(!(r.json.items || []).some(a => a.title === 'مسودة المساعد'));
  // revoke -> refused
  const list = await call('/api/app/mcp', { cookie: A.cookie });
  const writeRow = (list.json.items || []).find(t => t.name === 'كاتب ألفا');
  r = await call(`/api/app/mcp/tokens/${writeRow.id}`, { method: 'DELETE', cookie: A.cookie });
  assert.equal(r.status, 200);
  r = await rpc(writeToken, 'tools/list', {});
  assert.ok(r.status === 401 || /error/i.test(JSON.stringify(r.json)));
  // expired token refused
  await pool.query(`UPDATE saas_tenant_api_tokens SET expires_at = now() - interval '1 day'
    WHERE tenant_id=$1 AND name='مساعد ألفا'`, [A.tenant.id]);
  r = await rpc(readToken, 'tools/list', {});
  assert.ok(r.status === 401 || /error/i.test(JSON.stringify(r.json)));
  assert.ok(writeId === undefined || writeId > 0);
});

test('billing: trial subscribe, test capture confirms nothing, live capture activates', async () => {
  const secret = await setPlatformTap('test');
  let r = await call('/api/app/billing/subscribe', { method: 'POST', cookie: A.cookie,
    body: { plan_slug: 'demo-growth' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.invoice && r.json.invoice.ref.startsWith('ORB-SUB-'));
  assert.equal(r.json.invoice.total, 113.85); // 99 + 15% VAT
  assert.ok(r.json.payment_url);
  const invoiceId = r.json.invoice.id;
  // test-mode capture: recorded, confirms nothing
  let ch = capture(lastCharge());
  r = await tapWebhook('/api/saas/billing/webhooks/tap', ch, secret);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('/api/app/billing', { cookie: A.cookie });
  assert.equal(r.json.subscription.status, 'trial');
  assert.equal(r.json.invoices.find(i => i.id === invoiceId).status, 'issued');
  // switch to live keys and pay the same invoice
  const liveSecret = await setPlatformTap('live');
  r = await call(`/api/app/billing/invoices/${invoiceId}/pay`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.payment_url);
  ch = capture(lastCharge());
  r = await tapWebhook('/api/saas/billing/webhooks/tap', ch, liveSecret);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('/api/app/billing', { cookie: A.cookie });
  assert.equal(r.json.invoices.find(i => i.id === invoiceId).status, 'paid');
  assert.equal(r.json.subscription.status, 'active');
  // paid month starts at trial end (trial conversion), plan applied
  const tenant = (await pool.query('SELECT * FROM saas_tenants WHERE id=$1', [A.tenant.id])).rows[0];
  assert.ok(new Date(tenant.current_period_end) > new Date(tenant.trial_ends_at));
  const plan = (await pool.query('SELECT slug FROM saas_plans WHERE id=$1', [tenant.plan_id])).rows[0];
  assert.equal(plan.slug, 'demo-growth');
});

test('billing: amount mismatch never pays; no-keys state is honest', async () => {
  const liveSecret = 'sk_live_parity123456';
  let r = await call('/api/app/billing/subscribe', { method: 'POST', cookie: C.cookie,
    body: { plan_slug: 'demo-growth' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const invId = r.json.invoice.id;
  const ch = capture(lastCharge());
  ch.amount = 1; // tampered amount re-read from gateway
  r = await tapWebhook('/api/saas/billing/webhooks/tap', ch, liveSecret);
  assert.equal(r.status, 200);
  r = await call('/api/app/billing', { cookie: C.cookie });
  assert.equal(r.json.invoices.find(i => i.id === invId).status, 'issued');
  assert.equal(r.json.subscription.status, 'trial');
  // no platform keys: invoice issued, payment honestly not configured
  await setPlatformTap(null);
  r = await call('/api/app/billing/subscribe', { method: 'POST', cookie: B.cookie,
    body: { plan_slug: 'demo-growth' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.payment_error, 'payment_not_configured');
  assert.ok(!r.json.payment_url);
  assert.ok(r.json.invoice.id);
  r = await call('/api/app/billing', { cookie: B.cookie });
  assert.equal(r.json.payment_enabled, false);
  await setPlatformTap('live');
});

test('billing: grace, suspension, recovery by paying; upgrade prorate; downgrade scheduled', async () => {
  // force period end into the past -> past_due + renewal invoice on read
  await pool.query(`UPDATE saas_tenants SET current_period_end = now() - interval '1 day',
    trial_ends_at = now() - interval '31 days' WHERE id=$1`, [A.tenant.id]);
  let r = await call('/api/app/billing', { cookie: A.cookie });
  assert.equal(r.json.subscription.status, 'past_due', JSON.stringify(r.json.subscription));
  const renewal = r.json.invoices.find(i => i.status === 'issued');
  assert.ok(renewal, 'renewal invoice issued');
  // grace expiry -> suspended; dashboard blocked, billing open
  await pool.query(`UPDATE saas_tenants SET grace_ends_at = now() - interval '1 hour'
    WHERE id=$1`, [A.tenant.id]);
  r = await call('/api/app/dashboard', { cookie: A.cookie });
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'tenant_suspended');
  r = await call('/alpha-pro');
  assert.equal(r.status, 403); // storefront closed while suspended
  r = await call('/api/app/billing', { cookie: A.cookie });
  assert.equal(r.status, 200);
  assert.equal(r.json.subscription.status, 'suspended');
  // pay renewal -> active again
  r = await call(`/api/app/billing/invoices/${renewal.id}/pay`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.ok(r.json.payment_url, JSON.stringify(r.json));
  const ch = capture(lastCharge());
  r = await tapWebhook('/api/saas/billing/webhooks/tap', ch, 'sk_live_parity123456');
  assert.equal(r.status, 200);
  r = await call('/api/app/billing', { cookie: A.cookie });
  assert.equal(r.json.subscription.status, 'active');
  // upgrade mid-period: prorated below full price
  r = await call('/api/app/billing/subscribe', { method: 'POST', cookie: A.cookie,
    body: { plan_slug: 'demo-pro' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.invoice.total < 249 * 1.15, `prorated ${r.json.invoice.total}`);
  assert.ok(r.json.invoice.total > 0);
  const upCh = capture(lastCharge());
  await tapWebhook('/api/saas/billing/webhooks/tap', upCh, 'sk_live_parity123456');
  let tenant = (await pool.query(
    `SELECT p.slug FROM saas_tenants t JOIN saas_plans p ON p.id=t.plan_id WHERE t.id=$1`,
    [A.tenant.id])).rows[0];
  assert.equal(tenant.slug, 'demo-pro');
  // downgrade: scheduled, no immediate switch
  r = await call('/api/app/billing/subscribe', { method: 'POST', cookie: A.cookie,
    body: { plan_slug: 'demo-growth' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call('/api/app/billing', { cookie: A.cookie });
  assert.ok(r.json.subscription.pending_plan_name);
  tenant = (await pool.query(
    `SELECT p.slug FROM saas_tenants t JOIN saas_plans p ON p.id=t.plan_id WHERE t.id=$1`,
    [A.tenant.id])).rows[0];
  assert.equal(tenant.slug, 'demo-pro');
  // clear pending for later tests
  await pool.query('UPDATE saas_tenants SET pending_plan_id=NULL WHERE id=$1', [A.tenant.id]);
  // free plan activates immediately
  r = await call('/api/app/billing/subscribe', { method: 'POST', cookie: B.cookie,
    body: { plan_slug: 'demo-starter' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.payment_status, 'paid');
});

test('tenant store Tap keys: sealed, checkout uses tenant keys, referral approved on pay', async () => {
  let r = await call('/api/app/settings/payments', { method: 'PUT', cookie: A.cookie, body: {
    enabled: true, mode: 'live',
    live: { public_key: 'pk_live_alpha123456', secret_key: 'sk_live_alpha123456' },
    test: { public_key: 'pk_test_alpha123456', secret_key: 'sk_test_alpha123456' } } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(!JSON.stringify(r.json).includes('sk_live_alpha'));
  r = await call('/api/app/settings/payments', { cookie: A.cookie });
  assert.ok(!JSON.stringify(r.json).includes('sk_live_alpha'));
  assert.equal(r.json.tap.live.secret_key.last4, '3456');
  // checkout on A storefront with affiliate ref
  r = await call('/api/orbit/checkout?tenant=alpha-pro', { method: 'POST', body: {
    slug: 'alpha-service', name: 'مشتري', email: 'buyer@example.com',
    phone: '0551234567', ref: A.partnerCode } });
  assert.equal(r.status, 201, JSON.stringify(r.json).slice(0, 300));
  assert.ok(r.json.payment_url, JSON.stringify(r.json).slice(0, 300));
  const ch = capture(lastCharge());
  r = await tapWebhook('/api/orbit/payments/webhooks/tap', ch, 'sk_live_alpha123456');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const order = (await pool.query(
    `SELECT paid_at FROM orbit_orders WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 1`,
    [A.tenant.id])).rows[0];
  assert.ok(order.paid_at, 'order paid via tenant keys');
  const referral = (await pool.query(
    `SELECT status, commission_amount FROM saas_tenant_referrals
      WHERE tenant_id=$1 AND code=$2 ORDER BY created_at DESC LIMIT 1`,
    [A.tenant.id, A.partnerCode])).rows[0];
  assert.equal(referral.status, 'approved');
  assert.ok(Number(referral.commission_amount) > 0);
  // B store has no keys: honest no payment url, order still saved
  r = await call('/api/orbit/checkout?tenant=beta-start', { method: 'POST', body: {
    slug: 'beta-service', name: 'مشتري بيتا', email: 'buyer-b@example.com', phone: '0551234568' } });
  assert.equal(r.status, 201, JSON.stringify(r.json).slice(0, 300));
  assert.ok(!r.json.payment_url);
});

test('team invite: link shown when mail unconfigured, accept, staff limits, expiry', async () => {
  let r = await call('/api/app/team/invites', { method: 'POST', cookie: A.cookie,
    body: { email: 'staff-a@example.com', role: 'staff' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.mail_configured, false);
  assert.ok(r.json.invite_link.includes('/app/#/invite?token='));
  const token = new URL(r.json.invite_link).hash.split('token=')[1];
  r = await call('/api/saas/invite/accept', { method: 'POST', body: { token, preview: true } });
  assert.equal(r.status, 200);
  assert.equal(r.json.tenant.slug, 'alpha-pro');
  assert.equal(r.json.role, 'staff');
  r = await call('/api/saas/invite/accept', { method: 'POST',
    body: { token, name: 'موظف ألفا', password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const staffCookie = cookieOf(r.setCookie, 'orbit_tenant');
  assert.ok(staffCookie);
  // staff cannot bill or change settings/team/domain/tokens
  r = await call('/api/app/billing/subscribe', { method: 'POST', cookie: staffCookie,
    body: { plan_slug: 'demo-pro' } });
  assert.equal(r.status, 403);
  r = await call('/api/app/settings', { method: 'PUT', cookie: staffCookie, body: { name: 'x' } });
  assert.equal(r.status, 403);
  r = await call('/api/app/team/invites', { method: 'POST', cookie: staffCookie,
    body: { email: 'x@example.com', role: 'staff' } });
  assert.equal(r.status, 403);
  r = await call('/api/app/dashboard', { cookie: staffCookie });
  assert.equal(r.status, 200);
  // used invite cannot be reused
  r = await call('/api/saas/invite/accept', { method: 'POST',
    body: { token, name: 'آخر', password: PW } });
  assert.ok(r.status >= 400);
  // expired invite refused
  r = await call('/api/app/team/invites', { method: 'POST', cookie: A.cookie,
    body: { email: 'late@example.com', role: 'admin' } });
  const lateToken = new URL(r.json.invite_link).hash.split('token=')[1];
  await pool.query(`UPDATE saas_tenant_invites SET expires_at = now() - interval '1 day'
    WHERE email='late@example.com'`);
  r = await call('/api/saas/invite/accept', { method: 'POST',
    body: { token: lateToken, name: 'متأخر', password: PW } });
  assert.equal(r.status, 410);
  assert.equal(r.json.code, 'invite_expired');
});

test('password reset: generic forgot, token single-use + expiry, sessions killed', async () => {
  let r = await call('/api/saas/forgot-password', { method: 'POST',
    body: { email: 'alpha-pro@example.com' } });
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.json).includes('token='));
  const r2 = await call('/api/saas/forgot-password', { method: 'POST',
    body: { email: 'nobody-here@example.com' } });
  assert.equal(r2.status, 200);
  assert.equal(r2.json.message_ar, r.json.message_ar);
  // known token inserted directly (the real one only travels by email)
  const S = require('../src/modules/saas/service');
  const user = (await pool.query(
    `SELECT u.id FROM saas_tenant_users u JOIN saas_tenants t ON t.id=u.tenant_id
      WHERE t.slug='alpha-pro' AND u.role='owner'`)).rows[0];
  const token = 'reset-token-for-test-1234567890';
  await pool.query(`INSERT INTO saas_password_resets(tenant_user_id, token_hash, expires_at)
    VALUES ($1,$2, now() + interval '1 hour')`, [user.id, S.sha256(token)]);
  r = await call('/api/saas/reset-password', { method: 'POST',
    body: { token, password: 'new-tenant-pass-5678' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  // old session killed
  r = await call('/api/saas/me', { cookie: A.cookie });
  assert.equal(r.status, 401);
  // reuse refused
  r = await call('/api/saas/reset-password', { method: 'POST',
    body: { token, password: 'another-pass-9012' } });
  assert.ok(r.status >= 400);
  // expired refused
  const old = 'expired-reset-token-1234567890';
  await pool.query(`INSERT INTO saas_password_resets(tenant_user_id, token_hash, expires_at)
    VALUES ($1,$2, now() - interval '1 hour')`, [user.id, S.sha256(old)]);
  r = await call('/api/saas/reset-password', { method: 'POST',
    body: { token: old, password: 'another-pass-9012' } });
  assert.ok(r.status >= 400);
  // login with the new password restores A cookie
  r = await call('/api/saas/login', { method: 'POST',
    body: { email: 'alpha-pro@example.com', password: 'new-tenant-pass-5678', remember: true } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  A.cookie = cookieOf(r.setCookie, 'orbit_tenant');
});

test('custom domain: TXT instructions, unverified does not resolve, verified does', async () => {
  let r = await call('/api/app/domain', { method: 'PUT', cookie: A.cookie,
    body: { domain: 'shop.alpha.example.sa' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.instructions.txt.host, '_orbit-verify.shop.alpha.example.sa');
  assert.match(r.json.instructions.txt.value, /^orbit-verify=/);
  assert.equal(r.json.instructions.point.value, 'orbit.nx.sa');
  const S = require('../src/modules/saas/service');
  let resolved = await S.resolveTenantByHost('shop.alpha.example.sa');
  assert.ok(!resolved || resolved.slug !== 'alpha-pro');
  // another tenant cannot claim it
  r = await call('/api/app/domain', { method: 'PUT', cookie: C.cookie,
    body: { domain: 'shop.alpha.example.sa' } });
  assert.equal(r.status, 409);
  // verified state resolves (DNS check itself is covered by service stub below)
  await pool.query(`UPDATE saas_tenants SET domain_status='verified',
    domain_verified_at=now() WHERE id=$1`, [A.tenant.id]);
  resolved = await S.resolveTenantByHost('shop.alpha.example.sa');
  assert.equal(resolved.slug, 'alpha-pro');
  // verify flow with a stubbed resolver through the service
  const ACC = require('../src/modules/saas/accounts');
  const tenantRow = await S.tenantById(A.tenant.id);
  const okResolver = { resolveTxt: async (host) => {
    if (host.startsWith('_orbit-verify.')) return [[`orbit-verify=${tenantRow.domain_verify_token}`]];
    throw Object.assign(new Error('no'), { code: 'ENODATA' });
  } };
  const out = await ACC.verifyDomain(tenantRow, { email: 'alpha-pro@example.com' }, okResolver);
  assert.equal(out.verified, true);
  const badResolver = { resolveTxt: async () => { throw Object.assign(new Error('no'), { code: 'ENOTFOUND' }); } };
  await pool.query(`UPDATE saas_tenants SET domain_status='pending' WHERE id=$1`, [A.tenant.id]);
  const out2 = await ACC.verifyDomain(await S.tenantById(A.tenant.id),
    { email: 'alpha-pro@example.com' }, badResolver);
  assert.equal(out2.verified, false);
  await pool.query(`UPDATE saas_tenants SET domain_status='verified' WHERE id=$1`, [A.tenant.id]);
});

test('tenant client accounts: same email, isolated per store', async () => {
  let r = await call('/api/orbit/auth/register?tenant=alpha-pro', { method: 'POST', body: {
    name: 'عميل مشترك', email: 'shared@example.com', password: 'client-pass-123' } });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.json));
  const clientA = cookieOf(r.setCookie, 'nx_orbit_client');
  assert.ok(clientA);
  r = await call('/api/orbit/auth/register?tenant=beta-start', { method: 'POST', body: {
    name: 'عميل مشترك', email: 'shared@example.com', password: 'client-pass-456' } });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.json));
  // A session does not authenticate on B store
  r = await call('/api/orbit/auth/me?tenant=beta-start', { cookie: clientA });
  assert.ok(!r.json || !r.json.client);
  r = await call('/api/orbit/auth/me?tenant=alpha-pro', { cookie: clientA });
  assert.equal(r.json.client.email, 'shared@example.com');
  // B password does not log into A store
  r = await call('/api/orbit/auth/login?tenant=alpha-pro', { method: 'POST', body: {
    email: 'shared@example.com', password: 'client-pass-456' } });
  assert.equal(r.status, 401);
});

test('/api/v1 alias + OpenAPI document parses and covers public + tenant APIs', async () => {
  let r = await call('/api/v1/saas/plans-public');
  assert.equal(r.status, 200);
  assert.ok((r.json.items || []).length >= 3);
  r = await call('/api/v1/app/dashboard', { cookie: A.cookie });
  assert.equal(r.status, 200);
  r = await call('/api/v1/orbit/catalog?tenant=alpha-pro');
  assert.equal(r.status, 200);
  const specPath = path.join(__dirname, '..', '..', 'docs', 'openapi.json');
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  assert.match(spec.openapi, /^3\./);
  const paths = Object.keys(spec.paths || {});
  assert.ok(paths.length >= 40, `only ${paths.length} paths`);
  for (const p of ['/api/orbit/catalog', '/api/saas/register', '/api/app/dashboard',
                   '/api/app/billing', '/api/app/blog', '/mcp/tenant']) {
    assert.ok(paths.includes(p), `missing ${p}`);
  }
});
