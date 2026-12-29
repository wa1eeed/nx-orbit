'use strict';
/* Radical AI design end-to-end on a real DB: panel draft/publish/preview/
 * rollback, MCP design tools with scope gating, tenant isolation, audit. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

let pool, server, base, cookie, cookieB, token, readToken;
async function call(path, { method = 'GET', cookie: c, body, headers = {} } = {}) {
  const r = await fetch(base + path, { method,
    headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null),
    setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (sc) => { const m = /orbit_tenant=([^;]+)/.exec(sc || ''); return m && `orbit_tenant=${m[1]}`; };
const mcp = (tok, name, args = {}) => call('/mcp/tenant', { method: 'POST',
  headers: { authorization: `Bearer ${tok}` },
  body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } });

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  server = require('../src/app').listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const reg = await call('/api/saas/register', { method: 'POST', body: {
    business_name: 'عيادة التصميم', slug: 'design-clinic', email: 'd@example.com',
    password: 'tenant-pass-1234', name: 'مالك', activity: 'clinic' } });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  cookie = cookieOf(reg.setCookie);
  const regB = await call('/api/saas/register', { method: 'POST', body: {
    business_name: 'متجر آخر', slug: 'other-shop', email: 'o@example.com',
    password: 'tenant-pass-1234', name: 'مالك' } });
  cookieB = cookieOf(regB.setCookie);
  // Pro plan carries the MCP module; design ships on every plan (071).
  await pool.query(`UPDATE saas_tenants SET plan_id=(SELECT id FROM saas_plans WHERE slug='demo-pro')
    WHERE slug='design-clinic'`);
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('panel design: template draft, preview token shows draft, publish goes live', async () => {
  const got = await call('/api/app/design', { cookie });
  assert.equal(got.status, 200, JSON.stringify(got.json));
  assert.equal(got.json.options.templates.length, 4);
  const saved = await call('/api/app/design', { method: 'PUT', cookie,
    body: { design: { template: 'store', hero: { title_ar: 'عنوان جذري' } } } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.draft.layout.hero, 'product-showcase');
  assert.equal(saved.json.has_unpublished, true);
  // Public page still shows the old published design without a token.
  const pub = await call('/api/orbit/config?tenant=design-clinic');
  assert.notEqual(pub.json.tenant.design.hero.title_ar, 'عنوان جذري');
  const prev = await call('/api/app/design/preview', { method: 'POST', cookie, body: {} });
  assert.equal(prev.status, 200);
  const tokenQ = new URL(prev.json.preview_url).searchParams.get('design_preview');
  const draftView = await call(`/api/orbit/config?tenant=design-clinic&design_preview=${tokenQ}`);
  assert.equal(draftView.json.tenant.design.hero.title_ar, 'عنوان جذري');
  assert.equal(draftView.json.tenant.design.preview, true);
  const badView = await call('/api/orbit/config?tenant=design-clinic&design_preview=wrong');
  assert.notEqual(badView.json.tenant.design.hero.title_ar, 'عنوان جذري');
  const published = await call('/api/app/design/publish', { method: 'POST', cookie, body: {} });
  assert.equal(published.json.published_version, 2);
  const live = await call('/api/orbit/config?tenant=design-clinic');
  assert.equal(live.json.tenant.design.hero.title_ar, 'عنوان جذري');
  assert.equal(live.json.tenant.design.tokens.mode, 'dark');
});

test('MCP design tools: guide, scope gating, custom section sanitized, rollback', async () => {
  const t1 = await call('/api/app/mcp/tokens', { method: 'POST', cookie,
    body: { name: 'مساعدي', scopes: ['read', 'design.write'] } });
  assert.equal(t1.status, 200, JSON.stringify(t1.json));
  token = t1.json.token;
  const t2 = await call('/api/app/mcp/tokens', { method: 'POST', cookie,
    body: { name: 'قارئ', scopes: ['read'] } });
  readToken = t2.json.token;
  const guide = await mcp(token, 'get_design_guide');
  assert.match(guide.json.result.content[0].text, /copyright_boundary/);
  const denied = await mcp(readToken, 'apply_design', { design: { template: 'clinic' } });
  assert.equal(denied.json.result.isError, true);
  const custom = await mcp(token, 'create_custom_section', { id: 'hero-x',
    html: '<div class="x" onclick="evil()"><script>alert(1)</script><h2>قسم جذري</h2></div>',
    css: '.x{padding:40px;background:#123332;color:#fff} body{margin:0}', publish: true });
  assert.equal(custom.json.result.isError, false, JSON.stringify(custom.json));
  const live = await call('/api/orbit/config?tenant=design-clinic');
  const sec = live.json.tenant.design.sections.find(s => s.id === 'hero-x');
  assert.ok(sec);
  assert.doesNotMatch(sec.html, /script|onclick/);
  assert.match(sec.css, /\.orbit-custom-hero-x \.x/);
  const rolled = await mcp(token, 'rollback_design', { version: 2 });
  assert.equal(rolled.json.result.isError, false);
  const after = await call('/api/orbit/config?tenant=design-clinic');
  assert.equal(after.json.tenant.design.sections.some(s => s.id === 'hero-x'), false);
  const audit = await pool.query(
    "SELECT action FROM saas_audit WHERE action LIKE 'design.%' ORDER BY id");
  assert.ok(audit.rows.length >= 5, JSON.stringify(audit.rows));
});

test('tenant isolation: other tenant design is separate and untouched', async () => {
  const other = await call('/api/app/design', { cookie: cookieB });
  assert.equal(other.status, 200);
  assert.notEqual(other.json.published.hero.title_ar, 'عنوان جذري');
  const pub = await call('/api/orbit/config?tenant=other-shop');
  assert.notEqual(pub.json.tenant.design.hero.title_ar, 'عنوان جذري');
  assert.equal(pub.json.tenant.design.sections.some(s => s.id === 'hero-x'), false);
});
