'use strict';
/* Settings & integrations parity (2026-12-29): tenant webhooks (sealed
 * secrets, isolation, real events), 9-field pixels injected on the
 * tenant page with consent + CSP, live settings contracts, tracking
 * policy versions, secret reveal, team/security enforcement and the
 * admin health contract. Every external send is stubbed: webhook HTTP
 * goes to a fake fetch, email to an injected sender. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

let pool, server, base, A, B, C;
const PW = 'tenant-pass-1234';
const hookCalls = [];
const realFetch = global.fetch;

async function call(p, { method = 'GET', cookie, body, headers = {} } = {}) {
  const r = await realFetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* html/text */ }
  return { status: r.status, json, text, headers: r.headers,
    setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (setCookie) => {
  const m = /orbit_tenant=([^;]+)/.exec(setCookie || '');
  return m ? `orbit_tenant=${m[1]}` : null;
};
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`, password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
}

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  // Stub webhook HTTP: example.com hooks are recorded, never sent live.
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
  A = await register('setint-a');
  B = await register('setint-b');
  C = await register('setint-c');
  for (const t of [A, B, C]) {
    for (const m of ['integrations', 'tracking']) {
      await pool.query(
        `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled, limits)
         VALUES ($1,$2,true,'{"users":10}'::jsonb)
         ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=true,
           limits='{"users":10}'::jsonb`, [t.tenant.id, m]);
    }
  }
});
test.after(async () => {
  global.fetch = realFetch;
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('webhooks: sealed secret shown once, isolation, rotate, test, counters', async () => {
  const created = await call('/api/app/integrations/webhooks', { method: 'POST',
    cookie: A.cookie, body: { name: 'طلباتي', url: 'https://example.com/hook-a',
      events: ['order.created', 'order.paid'], active: true } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = created.json.item.id;
  assert.ok(created.json.secret, 'secret shown once on create');
  const row = (await pool.query(
    'SELECT secret, secret_sealed, tenant_id FROM webhook_endpoints WHERE id=$1', [id])).rows[0];
  assert.equal(row.secret, null, 'plaintext never stored');
  assert.ok(row.secret_sealed && !row.secret_sealed.includes(created.json.secret),
    'secret sealed at rest');
  assert.equal(Number(row.tenant_id), A.tenant.id);

  const listA = await call('/api/app/integrations', { cookie: A.cookie });
  assert.ok(listA.json.events.includes('booking.created'));
  assert.ok(listA.json.events.includes('request.received'));
  const mine = listA.json.webhooks.find(w => w.id === id);
  assert.equal(mine.secret, undefined, 'list never returns the secret');
  assert.equal(mine.sent, 0); assert.equal(mine.failed, 0);
  const listB = await call('/api/app/integrations', { cookie: B.cookie });
  assert.ok(!listB.json.webhooks.some(w => w.id === id), 'foreign endpoint invisible');

  for (const [method, p, body] of [
    ['DELETE', `/api/app/integrations/webhooks/${id}`],
    ['POST', `/api/app/integrations/webhooks/${id}/test`, {}],
    ['GET', `/api/app/integrations/webhooks/${id}/deliveries`],
    ['PUT', '/api/app/integrations/webhooks',
      { id, name: 'x', url: 'https://example.com/x', events: ['order.paid'] }],
  ]) {
    const r = await call(p, { method, cookie: B.cookie, body });
    assert.equal(r.status, 404, `${method} ${p} foreign = 404`);
  }

  const t = await call(`/api/app/integrations/webhooks/${id}/test`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(t.status, 200, JSON.stringify(t.json));
  assert.equal(t.json.response_code, 200);
  const sentCall = hookCalls.find(h => h.url.includes('hook-a'));
  assert.ok(sentCall, 'test ping delivered via stub');
  const sigM = /^t=(\d+),v1=([a-f0-9]+)$/.exec(sentCall.headers['x-nx-signature']);
  assert.ok(sigM, 'timestamped signature header');
  assert.equal(sigM[2], crypto.createHmac('sha256', created.json.secret)
    .update(`${sigM[1]}.${sentCall.body}`).digest('hex'),
    'signed with the unsealed secret');

  const rotated = await call('/api/app/integrations/webhooks', { method: 'PUT',
    cookie: A.cookie, body: { id, name: 'طلباتي', url: 'https://example.com/hook-a',
      events: ['order.created'], active: true, rotate_secret: true } });
  assert.ok(rotated.json.secret && rotated.json.secret !== created.json.secret,
    'rotate returns a fresh secret once');
  const after = await call('/api/app/integrations', { cookie: A.cookie });
  assert.equal(after.json.webhooks.find(w => w.id === id).sent, 1, 'sent counter');
  const deliveries = await call(`/api/app/integrations/webhooks/${id}/deliveries`,
    { cookie: A.cookie });
  assert.ok(deliveries.json.items.length >= 1 && deliveries.json.items.length <= 100);
  const audit = (await pool.query(
    `SELECT action FROM saas_audit WHERE tenant_id=$1 AND action LIKE 'webhook.%'`,
    [A.tenant.id])).rows.map(r => r.action);
  assert.ok(audit.includes('webhook.create') && audit.includes('webhook.test'));
  A.hookId = id;
});

test('webhooks: event allowlist, SSRF guard, tenant-filtered delivery, active', async () => {
  const badEvent = await call('/api/app/integrations/webhooks', { method: 'POST',
    cookie: A.cookie, body: { name: 'x', url: 'https://example.com/x',
      events: ['campaign.sent'] } });
  assert.equal(badEvent.status, 400, 'unapproved event refused');
  const INT = require('../src/modules/integrations/service');
  INT._setUrlCheck(null); // real SSRF guard
  const ssrf = await call('/api/app/integrations/webhooks', { method: 'POST',
    cookie: A.cookie, body: { name: 'x', url: 'https://127.0.0.1/hook',
      events: ['order.paid'] } });
  assert.equal(ssrf.status, 400, 'private URL refused');
  const http = await call('/api/app/integrations/webhooks', { method: 'POST',
    cookie: A.cookie, body: { name: 'x', url: 'http://example.com/hook',
      events: ['order.paid'] } });
  assert.equal(http.status, 400, 'http refused');
  INT._setUrlCheck(async () => true);

  // B endpoint + inactive A endpoint; an A event reaches A only.
  await call('/api/app/integrations/webhooks', { method: 'POST', cookie: B.cookie,
    body: { name: 'b', url: 'https://example.com/hook-b', events: ['order.created'] } });
  await call('/api/app/integrations/webhooks', { method: 'POST', cookie: A.cookie,
    body: { name: 'off', url: 'https://example.com/hook-off',
      events: ['order.created'], active: false } });
  hookCalls.length = 0;
  await INT.deliver({ id: crypto.randomUUID(), type: 'order.created', payload: { tenant_id: A.tenant.id, order_id: 1 } });
  const urls = hookCalls.map(h => h.url);
  assert.ok(urls.some(u => u.includes('hook-a')), 'own endpoint received');
  assert.ok(!urls.some(u => u.includes('hook-b')), 'other tenant not reached');
  assert.ok(!urls.some(u => u.includes('hook-off')), 'inactive skipped');
  hookCalls.length = 0;
  await INT.deliver({ id: crypto.randomUUID(), type: 'order.created', payload: { order_id: 2 } }); // platform event
  assert.ok(!hookCalls.some(h => h.url.includes('hook-a')),
    'platform event never reaches tenant endpoints');
});

test('webhooks: legacy plaintext secret sealed on delivery', async () => {
  const ins = await pool.query(
    `INSERT INTO webhook_endpoints(tenant_id, name, url, events, secret, active, created_by)
     VALUES ($1,'legacy','https://example.com/hook-legacy',ARRAY['order.paid'],'legacy-secret',true,'test')
     RETURNING id`, [A.tenant.id]);
  const INT = require('../src/modules/integrations/service');
  hookCalls.length = 0;
  await INT.deliver({ id: crypto.randomUUID(), type: 'order.paid', payload: { tenant_id: A.tenant.id, order_id: 3 } });
  const row = (await pool.query(
    'SELECT secret, secret_sealed FROM webhook_endpoints WHERE id=$1',
    [ins.rows[0].id])).rows[0];
  assert.equal(row.secret, null, 'plaintext cleared after sealing');
  assert.ok(row.secret_sealed);
  const sentCall = hookCalls.find(h => h.url.includes('hook-legacy'));
  const sigM = /^t=(\d+),v1=([a-f0-9]+)$/.exec(sentCall.headers['x-nx-signature']);
  assert.equal(sigM[2], crypto.createHmac('sha256', 'legacy-secret')
    .update(`${sigM[1]}.${sentCall.body}`).digest('hex'),
    'legacy secret still signs correctly');
});

test('pixels: 9 fields, format validation, meta extraction, merge keeps tracking', async () => {
  await call('/api/app/tracking/settings', { method: 'PUT', cookie: A.cookie,
    body: { session_minutes: 45 } });
  await pool.query(
    `UPDATE saas_tenants SET settings = jsonb_set(settings, '{tracking}',
       COALESCE(settings->'tracking','{}'::jsonb) || '{"parameters":[{"key":"partner"}]}'::jsonb)
      WHERE id=$1`, [A.tenant.id]);
  const put = await call('/api/app/integrations/pixels', { method: 'PUT', cookie: A.cookie,
    body: { ga4: 'G-ABC123XYZ', gtm: 'GTM-ABC123', meta: '123456789012345',
      tiktok: 'CABC123DEF456', snapchat: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      x: 'abc12', linkedin: '1234567',
      google_verification: '<meta name="google-site-verification" content="gtoken1234567890abcd" />',
      bing_verification: '0123456789abcdef0123456789abcdef' } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  assert.equal(put.json.pixels.google_verification, 'gtoken1234567890abcd', 'content extracted');
  assert.equal(put.json.pixels.bing_verification, '0123456789abcdef0123456789abcdef');
  assert.equal(put.json.pixels.attribution_days, undefined, 'no attribution in pixels API');
  const bad = await call('/api/app/integrations/pixels', { method: 'PUT', cookie: A.cookie,
    body: { ga4: 'not-a-ga4' } });
  assert.equal(bad.status, 400, 'bad format refused');
  const t = (await pool.query('SELECT settings FROM saas_tenants WHERE id=$1',
    [A.tenant.id])).rows[0].settings;
  assert.equal(t.tracking.parameters[0].key, 'partner', 'tracking parameters preserved');
  assert.equal(t.pixels.ga4, 'G-ABC123XYZ', 'failed save did not wipe pixels');
});

test('public tenant page: own verification + pixels script + CSP, not another tenant', async () => {
  const pageA = await call(`/${A.slug}`);
  assert.equal(pageA.status, 200);
  assert.ok(pageA.text.includes('google-site-verification" content="gtoken1234567890abcd"'));
  assert.ok(pageA.text.includes('msvalidate.01" content="0123456789abcdef0123456789abcdef"'));
  assert.ok(pageA.text.includes(`/api/orbit/pixels.js?tenant=${A.slug}`));
  const csp = pageA.headers.get('content-security-policy') || '';
  assert.ok(csp.includes('connect.facebook.net'), 'CSP allows configured pixel host');
  assert.ok(csp.includes('googletagmanager.com'));
  const pageB = await call(`/${B.slug}`);
  assert.ok(!pageB.text.includes('gtoken1234567890abcd'), 'no foreign verification tag');
  assert.ok(!pageB.text.includes('pixels.js'), 'no pixel script without pixels');
  const cspB = pageB.headers.get('content-security-policy') || '';
  assert.ok(!cspB.includes('facebook'), 'CSP not weakened without pixels');
  const js = await call(`/api/orbit/pixels.js?tenant=${A.slug}`);
  assert.ok(js.text.includes('G-ABC123XYZ') && js.text.includes('nx_consent'),
    'consent-gated loader with own ids');
  const jsB = await call(`/api/orbit/pixels.js?tenant=${B.slug}`);
  assert.ok(!jsB.text.includes('G-ABC123XYZ'), 'foreign ids never in script');
});

test('settings: storefront merge + contrast + shipping, general whatsapp, activity, seo', async () => {
  const sf = await call('/api/app/settings/storefront', { method: 'PUT', cookie: A.cookie,
    body: { theme: 'teal', shipping_flat: 25,
      brand: { accent: '#e8c476', secondary: '#5fd4c4', primary: '#0d2b33' },
      site: { name_ar: 'متجر ألف', name_en: 'Alpha Store' } } });
  assert.equal(sf.status, 200, JSON.stringify(sf.json));
  assert.equal(sf.json.store.shipping_flat, 25);
  const merge = await call('/api/app/settings/storefront', { method: 'PUT', cookie: A.cookie,
    body: { brand: { radius: 'lg' } } });
  assert.equal(merge.json.store.brand.accent, '#e8c476', 'partial save keeps siblings');
  assert.equal(merge.json.store.site.name_ar, 'متجر ألف');
  const pale = await call('/api/app/settings/storefront', { method: 'PUT', cookie: A.cookie,
    body: { theme: 'light', brand: { accent: '#f5f5f0' } } });
  assert.equal(pale.status, 400, 'contrast guard refuses pale accent');

  const gen = await call('/api/app/settings/general', { method: 'PUT', cookie: A.cookie,
    body: { whatsapp: '+966500000001', email: 'hello@alpha.example' } });
  assert.equal(gen.status, 200, JSON.stringify(gen.json));
  assert.equal(gen.json.contact.whatsapp, '966500000001');
  assert.ok(Array.isArray(gen.json.sections) && gen.json.sections.length >= 5);
  assert.ok(gen.json.quality && typeof gen.json.quality.score === 'number');
  const cfg = await call(`/api/orbit/config?tenant=${A.slug}`);
  assert.equal(cfg.json.whatsapp, '966500000001', 'page buttons use tenant whatsapp');
  assert.equal(cfg.json.store.shipping_flat, 25, 'checkout shipping source');
  assert.equal(cfg.json.store.site.name_ar, 'متجر ألف');
  const cfgB = await call(`/api/orbit/config?tenant=${B.slug}`);
  assert.notEqual(cfgB.json.whatsapp, '966500000001', 'whatsapp never leaks');

  const act = await call('/api/app/settings/activity', { method: 'PUT', cookie: A.cookie,
    body: { apply_preset: 'store', hero: { title_ar: 'عنوان ألف', title_en: 'Alpha' },
      featured: ['no-such-slug'] } });
  assert.equal(act.status, 200, JSON.stringify(act.json));
  assert.deepEqual(act.json.unknown_featured, ['no-such-slug']);
  const cfg2 = await call(`/api/orbit/config?tenant=${A.slug}`);
  assert.equal(cfg2.json.store.hero.title_ar, 'عنوان ألف', 'hero consumed');

  const seoBad = await call('/api/app/settings/seo', { method: 'PUT', cookie: A.cookie,
    body: { canonical: 'https://evil.example/' } });
  assert.equal(seoBad.status, 400, 'foreign canonical refused');
  const seo = await call('/api/app/settings/seo', { method: 'PUT', cookie: A.cookie,
    body: { title_ar: 'ألف | متجر', description_ar: 'وصف ألف',
      faq: [{ q_ar: 'س؟', a_ar: 'ج.', q_en: 'Q?', a_en: 'A.' }] } });
  assert.equal(seo.status, 200, JSON.stringify(seo.json));
  assert.ok(seo.json.urls.sitemap.includes(`/${A.slug}/sitemap.xml`));
  const page = await call(`/${A.slug}`);
  assert.ok(page.text.includes('ألف | متجر'), 'tenant title injected');
  assert.ok(page.text.includes('FAQPage'), 'tenant FAQ JSON-LD');
  const sm = await call(`/${A.slug}/sitemap.xml`);
  assert.ok(sm.text.includes(`orbit.nx.sa/${A.slug}/`), 'tenant sitemap urls');
  const robots = await call(`/${A.slug}/robots.txt`);
  assert.ok(robots.text.includes(`Sitemap: https://orbit.nx.sa/${A.slug}/sitemap.xml`));
  const llms = await call(`/${A.slug}/llms.txt`);
  assert.ok(llms.text.includes('متجر ألف') || llms.text.includes('Alpha'));
});

test('settings: storage policy without R2 secrets; grouped merge never wipes', async () => {
  const st = await call('/api/app/settings/storage', { cookie: A.cookie });
  assert.equal(st.status, 200, JSON.stringify(st.json));
  assert.ok(!JSON.stringify(st.json).match(/r2_|secret|access_key/i),
    'no storage keys exposed');
  assert.ok(st.json.usage && 'items' in st.json.usage);
  const pol = await call('/api/app/settings/storage', { method: 'PUT', cookie: A.cookie,
    body: { auto_delete_days: 45, notice_days: 5, grace_hours: 24 } });
  assert.equal(pol.json.policy.auto_delete_days, 45);

  const before = (await pool.query('SELECT settings FROM saas_tenants WHERE id=$1',
    [A.tenant.id])).rows[0].settings;
  const grouped = await call('/api/app/settings/grouped', { method: 'PUT', cookie: A.cookie,
    body: { identity: { city: 'الرياض' } } });
  assert.equal(grouped.status, 200, JSON.stringify(grouped.json));
  const after = (await pool.query('SELECT settings FROM saas_tenants WHERE id=$1',
    [A.tenant.id])).rows[0].settings;
  assert.equal(after.pixels.ga4, before.pixels.ga4, 'grouped save keeps pixels');
  assert.equal(after.store.shipping_flat, 25, 'grouped save keeps storefront');
  assert.equal(after.city, 'الرياض');
});

test('email settings: domain honesty, alert rule, events filter, test stub', async () => {
  const bad = await call('/api/app/settings/email', { method: 'PUT', cookie: A.cookie,
    body: { customer_from: 'hello@unverified.example' } });
  assert.equal(bad.status, 400, 'unverified sender domain refused honestly');
  const ok = await call('/api/app/settings/email', { method: 'PUT', cookie: A.cookie,
    body: { sender_name: 'متجر ألف', reply_to: 'support@alpha.example',
      new_order_alert: true } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.new_order_alert.enabled, true);
  assert.ok(ok.json.sender.domain_note_ar, 'domain honesty note present');
  const read = await call('/api/app/settings/email', { cookie: A.cookie });
  assert.equal(read.json.new_order_alert.enabled, true, 'alert rule persisted');
  assert.equal(read.json.sender.reply_to, 'support@alpha.example');

  await pool.query(
    `INSERT INTO email_events(type, tenant_id, recipient, subject, occurred_at)
     VALUES ('email.delivered',$1,'c@example.com','طلبك',now()),
            ('email.bounced',$2,'x@example.com','غيرك',now())`,
    [A.tenant.id, B.tenant.id]);
  const events = await call('/api/app/settings/email-events', { cookie: A.cookie });
  assert.ok(events.json.items.some(e => e.subject === 'طلبك'));
  assert.ok(!events.json.items.some(e => e.subject === 'غيرك'), 'events tenant-filtered');

  const SP = require('../src/modules/saas/settings-panel');
  let sent = null;
  SP._setSendForTest(async (msg) => { sent = msg; return { ok: true, id: 'stub-1' }; });
  const t = await call('/api/app/settings/email/test', { method: 'POST',
    cookie: A.cookie, body: {} });
  assert.equal(t.status, 200, JSON.stringify(t.json));
  assert.equal(sent.replyTo, 'support@alpha.example', 'saved reply_to used');
  SP._setSendForTest(async () => ({ ok: false, error: 'domain not verified' }));
  const t2 = await call('/api/app/settings/email/test', { method: 'POST',
    cookie: A.cookie, body: {} });
  assert.equal(t2.status, 502);
  assert.ok(String(t2.json.error).includes('domain not verified'), 'real error surfaced');
  SP._setSendForTest(null);
});

test('leads-intake: per-tenant duplicate window consumed', async () => {
  const put = await call('/api/app/settings/leads-intake', { method: 'PUT', cookie: A.cookie,
    body: { duplicate_window_days: 1, max_submissions_per_10min: 3,
      min_fill_ms: 1000, whatsapp_ref_days: 7 } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  assert.equal(put.json.duplicate_window_days, 1);
  const LD = require('../src/modules/leads/service');
  const { tx } = require('../src/db/pool');
  const first = await tx(db => LD.intake(db,
    { tenantId: A.tenant.id, source: 'manual', name: 'عميل', email: 'dup@example.com' },
    'test'));
  await pool.query(`UPDATE hub_leads SET created_at=now()-interval '2 days', updated_at=now()-interval '2 days' WHERE id=$1`,
    [first.lead.id]);
  const again = await tx(db => LD.intake(db,
    { tenantId: A.tenant.id, source: 'manual', name: 'عميل', email: 'dup@example.com' },
    'test'));
  assert.equal(again.duplicate, false, 'outside A window (1d) = new lead');
  const bFirst = await tx(db => LD.intake(db,
    { tenantId: B.tenant.id, source: 'manual', name: 'عميل', email: 'dup@example.com' },
    'test'));
  await pool.query(`UPDATE hub_leads SET created_at=now()-interval '2 days', updated_at=now()-interval '2 days' WHERE id=$1`,
    [bFirst.lead.id]);
  const bAgain = await tx(db => LD.intake(db,
    { tenantId: B.tenant.id, source: 'manual', name: 'عميل', email: 'dup@example.com' },
    'test'));
  assert.equal(bAgain.duplicate, true, 'B keeps default 30d window');
});

test('tracking: merge writer, policy versions, tenant consumption', async () => {
  const put = await call('/api/app/tracking/settings', { method: 'PUT', cookie: A.cookie,
    body: { attribution_days: 45, suspicious_clicks_per_hour: 50 } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  assert.equal(put.json.settings.session_minutes, 45, 'earlier value kept (merge)');
  assert.equal(put.json.settings.attribution_days, 45);
  const t = (await pool.query('SELECT settings FROM saas_tenants WHERE id=$1',
    [A.tenant.id])).rows[0].settings;
  assert.equal(t.tracking.parameters[0].key, 'partner', 'parameters preserved');
  assert.equal(t.affiliate.cookie_days, 45, 'attribution mirrored');

  const p1 = await call('/api/app/tracking/policy', { method: 'POST', cookie: A.cookie,
    body: { window_days: 45 } });
  assert.equal(p1.status, 200, JSON.stringify(p1.json));
  const p2 = await call('/api/app/tracking/policy', { method: 'POST', cookie: A.cookie,
    body: { window_days: 60 } });
  assert.ok(p2.json.policy.version > p1.json.policy.version, 'versions append');
  const t2 = (await pool.query('SELECT settings FROM saas_tenants WHERE id=$1',
    [A.tenant.id])).rows[0].settings;
  const policies = t2.tracking.policies;
  assert.equal(policies.filter(p => p.is_current).length, 1, 'one current policy');
  assert.equal(policies.find(p => p.is_current).window_days, 60);
  const last = await call('/api/app/tracking/policy', { method: 'POST', cookie: A.cookie,
    body: { model: 'last_touch', window_days: 30 } });
  assert.equal(last.status, 200, JSON.stringify(last.json));
  assert.equal(last.json.analytical_only, true, 'last_touch is analytical only');
  assert.equal(last.json.policy.window_days, 60, 'policy/window unchanged');
});

test('secret reveal: tap/buffer/blog/instant, password, audit, attempt limit', async () => {
  const { seal } = require('../src/core/secrets');
  await pool.query(
    `UPDATE saas_tenants SET tap_test_secret_sealed=$2, tap_live_secret_sealed=$3 WHERE id=$1`,
    [A.tenant.id, seal('sk_test_123'), seal('sk_live_456')]);
  await pool.query(
    `INSERT INTO tenant_content_connections(tenant_id, buffer_api_key_sealed)
     VALUES ($1,$2) ON CONFLICT (tenant_id) DO UPDATE SET buffer_api_key_sealed=$2`,
    [A.tenant.id, seal('buffer-key-789')]);
  const reveal = (cookie, id, password = PW) => call('/api/app/settings/secrets/reveal',
    { method: 'POST', cookie, body: { id, password } });
  assert.equal((await reveal(A.cookie, 'tap.test.secret_key')).json.value, 'sk_test_123');
  assert.equal((await reveal(A.cookie, 'tap.live.secret_key')).json.value, 'sk_live_456');
  assert.equal((await reveal(A.cookie, 'content.buffer.api_key')).json.value, 'buffer-key-789');
  assert.equal((await reveal(A.cookie, 'buffer')).json.value, 'buffer-key-789');
  const blog = await reveal(A.cookie, 'content.blog.token');
  assert.equal(blog.status, 404, 'tenant blog token honestly not configured');
  assert.equal((await reveal(B.cookie, 'tap.test.secret_key')).status, 404,
    'foreign tenant has no tap secret to reveal');
  const wrong = await reveal(A.cookie, 'tap.test.secret_key', 'wrong-password');
  assert.equal(wrong.status, 401, 'wrong password denied');
  const audit = (await pool.query(
    `SELECT action FROM saas_audit WHERE tenant_id=$1 AND action LIKE 'secret.%'`,
    [A.tenant.id])).rows.map(r => r.action);
  assert.ok(audit.includes('secret.reveal') && audit.includes('secret.reveal_denied'));
  // Attempt limit on C (isolated from A).
  let limited = null;
  for (let i = 0; i < 11; i += 1) {
    limited = await reveal(C.cookie, 'tap.test.secret_key', 'wrong-password');
  }
  assert.equal(limited.status, 429, 'reveal attempts limited');
});

test('team/security: member edit, lock + unlock, login lock, idle, sessions', async () => {
  const invite = await call('/api/app/team/invites', { method: 'POST', cookie: A.cookie,
    body: { email: 'member@alpha.example', role: 'staff' } });
  assert.equal(invite.status, 200, JSON.stringify(invite.json));
  const accept = await call('/api/saas/invite/accept', { method: 'POST',
    body: { token: (invite.json.token
        || (/token=([^&\s]+)/.exec(invite.json.invite_link || '') || [])[1]),
      name: 'عضو', password: 'staff-pass-1234' } });
  assert.equal(accept.status, 201, JSON.stringify(accept.json));
  const team = await call('/api/app/team', { cookie: A.cookie });
  const member = team.json.users.find(u => u.email === 'member@alpha.example');
  assert.ok(member && member.locked === false);
  const foreign = await call(`/api/app/team/members/${member.id}`, { method: 'PUT',
    cookie: B.cookie, body: { name: 'مخترق' } });
  assert.equal(foreign.status, 404, 'foreign member = 404');
  const edit = await call(`/api/app/team/members/${member.id}`, { method: 'PUT',
    cookie: A.cookie, body: { name: 'عضو جديد', password: 'staff-pass-5678' } });
  assert.equal(edit.status, 200, JSON.stringify(edit.json));
  assert.equal(edit.json.user.name, 'عضو جديد');

  const sec = await call('/api/app/settings/security', { method: 'PUT', cookie: A.cookie,
    body: { idle_minutes: 30, lock_after: 3, lock_minutes: 10 } });
  assert.equal(sec.status, 200, JSON.stringify(sec.json));
  assert.equal(sec.json.two_factor.available, true, '2FA available (final sweep)');
  for (let i = 0; i < 3; i += 1) {
    await call('/api/saas/login', { method: 'POST',
      body: { email: 'member@alpha.example', password: 'wrong-pass-123', slug: A.slug } });
  }
  const lockedLogin = await call('/api/saas/login', { method: 'POST',
    body: { email: 'member@alpha.example', password: 'staff-pass-5678', slug: A.slug } });
  assert.equal(lockedLogin.status, 423, 'locked after tenant lock_after attempts');
  const team2 = await call('/api/app/team', { cookie: A.cookie });
  assert.equal(team2.json.users.find(u => u.id === member.id).locked, true);
  const unlock = await call(`/api/app/team/members/${member.id}`, { method: 'PUT',
    cookie: A.cookie, body: { unlock: true } });
  assert.equal(unlock.json.user.locked, false, 'owner unlocks');
  const login = await call('/api/saas/login', { method: 'POST',
    headers: { 'user-agent': 'Mozilla/5.0 (iPhone) Safari/604.1' },
    body: { email: 'member@alpha.example', password: 'staff-pass-5678', slug: A.slug } });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  const memberCookie = cookieOf(login.setCookie);
  const account = await call('/api/app/account', { cookie: memberCookie });
  const current = account.json.sessions.find(s => s.current);
  assert.ok(current && /iPhone/.test(current.device), 'device + current session');
  await call('/api/saas/login', { method: 'POST',
    body: { email: 'member@alpha.example', password: 'staff-pass-5678', slug: A.slug } });
  const revoke = await call('/api/app/account/sessions/revoke-others',
    { method: 'POST', cookie: memberCookie, body: {} });
  assert.ok(revoke.json.revoked >= 1, 'other sessions ended, current kept');
  assert.equal((await call('/api/app/account', { cookie: memberCookie })).status, 200);
  // Idle timeout: backdate last_seen beyond 30 minutes.
  await pool.query(
    `UPDATE saas_tenant_sessions SET last_seen_at=now()-interval '31 minutes'
      WHERE tenant_user_id=$1`, [member.id]);
  assert.equal((await call('/api/app/account', { cookie: memberCookie })).status, 401,
    'idle session expired by tenant policy');
});

test('health: admin contract, arabic details, tenant-scoped errors', async () => {
  const h = await call('/api/app/health', { cookie: A.cookie });
  assert.equal(h.status, 200, JSON.stringify(h.json));
  assert.ok(Array.isArray(h.json.checks) && h.json.checks.length >= 5);
  for (const c of h.json.checks) {
    assert.ok(['ok', 'warn', 'bad', 'todo'].includes(c.state), `state ${c.state}`);
    assert.ok(c.key && c.label && c.detail, 'key/label/detail present');
  }
  assert.equal(typeof h.json.summary.problems, 'number');
  assert.equal(typeof h.json.summary.attention, 'number');
  assert.ok(h.json.checked_at && Array.isArray(h.json.last_runs)
    && Array.isArray(h.json.recent_errors));
  const page = h.json.checks.find(c => c.key === 'page');
  assert.equal(page.state, 'ok', 'published page ok');
});

test('locked module: integrations 403 upgrade_required', async () => {
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
     VALUES ($1,'integrations',false)
     ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=false`, [C.tenant.id]);
  const r = await call('/api/app/integrations', { cookie: C.cookie });
  assert.equal(r.status, 403);
  assert.equal(r.json.code || (r.json.error && r.json.error.code), 'upgrade_required',
    JSON.stringify(r.json));
});
