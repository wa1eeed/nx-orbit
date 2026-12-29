'use strict';
/* MCP / audit / notifications tenant parity (migration 091): rich token
 * contracts with presets and connector links, scope+module filtered
 * tools/list, admin-shape tenant audit (append-only), per-tenant
 * notification rules that actually govern delivery, per-tenant stale
 * reminder settings read by both producers, and tenant finance events.
 * Isolated throwaway DB; mail is stubbed and captured, never sent. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

let pool, server, base, A, B, staff, NT, LD, RQ;
const sent = [];
const PW = 'tenant-pass-1234';
const ev = (type, payload) => ({ id: crypto.randomUUID(), type, payload, occurred_at: new Date() });

async function call(p, { method = 'GET', cookie, body, headers = {} } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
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
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`, password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug,
    email: `${slug}@example.com` };
}
async function setModule(tenantId, module, enabled) {
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled, limits)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=$3, limits=$4`,
    [tenantId, module, enabled,
     module === 'mcp' ? { api_tokens: 20 } : {}]);
}
const rpc = (token, method, params, viaLink = false) => call(
  viaLink ? `/mcp/tenant/${token}` : '/mcp/tenant',
  { method: 'POST', headers: viaLink ? {} : { authorization: `Bearer ${token}` },
    body: { jsonrpc: '2.0', id: 1, method, params } });
const toolNames = async (token, viaLink) => {
  const r = await rpc(token, 'tools/list', {}, viaLink);
  assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 300));
  return r.json.result.tools.map((t) => t.name);
};

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const mailer = require('../src/services/mailer');
  mailer.send = async (m) => { sent.push(m); return { ok: true, id: 'em_stub' }; };
  NT = require('../src/modules/notifications/service');
  LD = require('../src/modules/leads/service');
  RQ = require('../src/modules/requests/service');
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('mcp-a');
  B = await register('mcp-b');
  for (const m of ['mcp', 'blog', 'design', 'customers', 'social', 'content-calendar']) {
    await setModule(A.tenant.id, m, true);
  }
  await setModule(B.tenant.id, 'mcp', false);
  // Staff member of A (role staff) with a live session.
  const { hashPassword } = require('../src/lib/auth');
  const S = require('../src/modules/saas/service');
  const user = (await pool.query(
    `INSERT INTO saas_tenant_users(tenant_id, email, password_hash, name, role)
     VALUES ($1,'staff-a@example.com',$2,'موظف ألفا','staff') RETURNING *`,
    [A.tenant.id, await hashPassword(PW)])).rows[0];
  const session = crypto.randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO saas_tenant_sessions(token_hash, tenant_user_id, expires_at)
     VALUES ($1,$2, now() + interval '1 day')`, [S.sha256(session), user.id]);
  staff = { cookie: `orbit_tenant=${session}`, user, email: 'staff-a@example.com' };
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('MCP tokens: rich contract, presets, expiry, edit/test, isolation, locked 403', async () => {
  // Locked module refuses with 403 upgrade_required.
  let r = await call('/api/app/mcp', { cookie: B.cookie });
  assert.equal(r.status, 403, JSON.stringify(r.json));
  // Name is required; expiry must be one of the admin options.
  r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(r.status, 400);
  r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie,
    body: { name: 'x', expires_days: 45 } });
  assert.equal(r.status, 400);
  // Staff cannot manage tokens.
  r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: staff.cookie,
    body: { name: 'موظف' } });
  assert.equal(r.status, 403);

  r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie,
    body: { name: 'Claude ألفا', client_type: 'claude', preset: 'content', expires_days: 90 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.match(r.json.token, /^orb_tenant_/);
  assert.equal(r.json.connector_url, `https://orbit.nx.sa/mcp/tenant/${r.json.token}`);
  assert.equal(r.json.client_type, 'claude');
  assert.equal(r.json.preset, 'content');
  assert.deepEqual(r.json.scopes, ['read', 'content.write']);
  assert.equal(r.json.state, 'active');
  A.contentToken = r.json.token; A.contentTokenId = r.json.id;

  const list = await call('/api/app/mcp', { cookie: A.cookie });
  assert.equal(list.status, 200);
  assert.equal(list.json.mcp_url, 'https://orbit.nx.sa/mcp/tenant');
  assert.deepEqual(list.json.client_types.map((t) => t.key),
    ['muse', 'claude', 'chatgpt', 'custom']);
  assert.ok(list.json.client_types.every((t) => t.label_ar && t.how_ar));
  assert.deepEqual(list.json.permission_presets.map((p) => p.key),
    ['full', 'content', 'landing', 'read_only']);
  assert.ok(list.json.permission_presets.every((p) => p.label_ar && p.description_ar
    && Array.isArray(p.scopes)));
  assert.ok(Array.isArray(list.json.pass_registry));
  assert.ok(list.json.worker && 'poll_times' in list.json.worker);
  const row = list.json.tokens.find((t) => t.id === A.contentTokenId);
  assert.equal(row.client_type_label_ar, 'Claude');
  assert.equal(row.state, 'active');
  assert.ok(row.created_at && row.expires_at && 'last_used_at' in row);
  assert.equal(row.connector_url, 'https://orbit.nx.sa/mcp/tenant/<token>');
  assert.ok(!JSON.stringify(list.json).includes(A.contentToken), 'token never listed');

  // Test + edit (name/preset/expiry), then back to content.
  r = await call(`/api/app/mcp/tokens/${A.contentTokenId}/test`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.eligible, true, 'content.write token is executor-eligible');
  r = await call(`/api/app/mcp/tokens/${A.contentTokenId}`,
    { method: 'POST', cookie: A.cookie,
      body: { name: 'Claude ألفا ٢', preset: 'read_only', expires_days: 0 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.preset, 'read_only');
  assert.equal(r.json.expires_at, null);
  r = await call(`/api/app/mcp/tokens/${A.contentTokenId}`,
    { method: 'POST', cookie: A.cookie, body: { preset: 'content', expires_days: 90 } });
  assert.equal(r.json.preset, 'content');

  // Expired tokens never present as active and cannot connect.
  await pool.query(`UPDATE saas_tenant_api_tokens SET expires_at = now() - interval '1 day'
    WHERE id=$1`, [A.contentTokenId]);
  const list2 = await call('/api/app/mcp', { cookie: A.cookie });
  const expired = list2.json.tokens.find((t) => t.id === A.contentTokenId);
  assert.equal(expired.state, 'expired');
  assert.equal(expired.active, false);
  r = await rpc(A.contentToken, 'tools/list', {});
  assert.equal(r.status, 401);
  await pool.query(`UPDATE saas_tenant_api_tokens SET expires_at = now() + interval '90 days'
    WHERE id=$1`, [A.contentTokenId]);

  // Foreign token id = 404 once B has the module.
  await setModule(B.tenant.id, 'mcp', true);
  r = await call(`/api/app/mcp/tokens/${A.contentTokenId}/test`,
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(r.status, 404);
  r = await call(`/api/app/mcp/tokens/${A.contentTokenId}`,
    { method: 'DELETE', cookie: B.cookie });
  assert.equal(r.status, 404);
  const bList = await call('/api/app/mcp', { cookie: B.cookie });
  assert.ok(!bList.json.tokens.some((t) => t.id === A.contentTokenId));
});

test('MCP connector: link form, scope/module filtered tools, catalog, actions', async () => {
  let r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie,
    body: { name: 'قارئ', client_type: 'custom', preset: 'read_only', expires_days: 0 } });
  const readToken = r.json.token;
  assert.equal(r.json.client_type_label_ar, 'مساعد آخر');
  r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie,
    body: { name: 'مصمم', client_type: 'chatgpt', preset: 'landing' } });
  const designToken = r.json.token;

  // Connector-link form works and filters by scope.
  const readTools = await toolNames(readToken, true);
  assert.ok(readTools.includes('get_overview'));
  assert.ok(readTools.includes('list_blog_articles'));
  assert.ok(!readTools.includes('create_blog_draft'), 'read-only sees no write tools');
  assert.ok(!readTools.includes('apply_design'));
  const contentTools = await toolNames(A.contentToken);
  assert.ok(contentTools.includes('create_blog_draft'));
  assert.ok(!contentTools.includes('apply_design'), 'content preset cannot design');
  const designTools = await toolNames(designToken);
  assert.ok(designTools.includes('apply_design'));
  assert.ok(!designTools.includes('create_blog_draft'), 'landing preset cannot write content');

  // Scope is enforced on call, not just hidden.
  r = await rpc(readToken, 'tools/call',
    { name: 'create_blog_draft', arguments: { title: 'ممنوعة' } });
  assert.equal(r.json.result.isError, true);
  assert.match(JSON.stringify(r.json), /scope/);
  r = await rpc(designToken, 'tools/call',
    { name: 'create_blog_draft', arguments: { title: 'ممنوعة' } });
  assert.equal(r.json.result.isError, true);

  // Module leaving the plan hides its tools and refuses calls.
  await setModule(A.tenant.id, 'design', false);
  const noDesign = await toolNames(designToken);
  assert.ok(!noDesign.includes('get_design'));
  r = await rpc(designToken, 'tools/call', { name: 'get_design', arguments: {} });
  assert.equal(r.json.result.isError, true);
  assert.match(JSON.stringify(r.json), /not included|upgrade/);
  await setModule(A.tenant.id, 'design', true);

  // Catalogue carries scope + modules + plan availability, grouped too.
  const catalog = await call('/api/app/mcp/catalog', { cookie: A.cookie });
  assert.equal(catalog.status, 200);
  assert.equal(catalog.json.tool_count, catalog.json.items.length);
  const draft = catalog.json.items.find((t) => t.name === 'create_blog_draft');
  assert.equal(draft.scope, 'content.write');
  assert.deepEqual(draft.modules, ['blog']);
  assert.equal(draft.enabled, true);
  assert.ok(catalog.json.groups.some((g) => g.permission === 'design.write'
    && g.tools.some((t) => t.name === 'apply_design')));

  // Assistant actions come from the audit log (last 8, tenant-mcp channel).
  r = await rpc(A.contentToken, 'tools/call',
    { name: 'create_blog_draft', arguments: { title: 'مسودة تدقيق', body_ar: 'نص' } });
  assert.equal(r.json.result.isError, false, JSON.stringify(r.json).slice(0, 300));
  const actions = await call('/api/app/mcp/actions', { cookie: A.cookie });
  assert.equal(actions.status, 200);
  assert.ok(actions.json.items.length <= 8);
  assert.ok(actions.json.items.some((a) => a.action === 'mcp.create_blog_draft'
    && a.channel === 'tenant-mcp' && a.entity_type === 'content_item'));
  const bActions = await call('/api/app/mcp/actions', { cookie: B.cookie });
  assert.ok(!bActions.json.items.some((a) => a.action === 'mcp.create_blog_draft'));

  // Rotation revokes only the same client type.
  r = await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie,
    body: { name: 'Claude جديد', client_type: 'claude', preset: 'content',
      revoke_others: true } });
  assert.equal(r.status, 200);
  const list = await call('/api/app/mcp', { cookie: A.cookie });
  assert.equal(list.json.tokens.find((t) => t.id === A.contentTokenId).state, 'revoked');
  assert.equal(list.json.tokens.find((t) => t.name === 'قارئ').state, 'active');
  A.contentToken = r.json.token; A.contentTokenId = r.json.id;
});

test('tenant audit: admin shape, filters, isolation, staff 403, append-only', async () => {
  const all = await call('/api/app/audit', { cookie: A.cookie });
  assert.equal(all.status, 200);
  assert.ok(all.json.items.length > 0 && all.json.items.length <= 200);
  const created = all.json.items.find((a) => a.action === 'mcp.token_create');
  assert.ok(created, 'token creation audited');
  assert.equal(created.channel, 'tenant-panel');
  assert.equal(created.entity_type, 'api_token');
  assert.ok(created.actor_label.includes(A.email));
  assert.ok(created.after && created.after.preset);
  assert.ok('before' in created && 'meta' in created && created.at);

  const byEntity = await call('/api/app/audit?entity_type=api_token', { cookie: A.cookie });
  assert.ok(byEntity.json.items.every((a) => a.entity_type === 'api_token'));
  const byChannel = await call('/api/app/audit?channel=tenant-mcp', { cookie: A.cookie });
  assert.ok(byChannel.json.items.length > 0);
  assert.ok(byChannel.json.items.every((a) => a.channel === 'tenant-mcp'));
  const byQ = await call('/api/app/audit?q=token_revoke', { cookie: A.cookie });
  assert.ok(byQ.json.items.some((a) => a.action === 'mcp.token_revoke'));
  const byId = await call(
    `/api/app/audit?entity_type=api_token&entity_id=${A.contentTokenId}`, { cookie: A.cookie });
  assert.ok(byId.json.items.length > 0);
  assert.ok(byId.json.items.every((a) => String(a.entity_id) === String(A.contentTokenId)));

  const bAudit = await call('/api/app/audit', { cookie: B.cookie });
  assert.ok(!bAudit.json.items.some((a) => a.actor_label.includes(A.email)),
    'tenant isolation');
  const staffAudit = await call('/api/app/audit', { cookie: staff.cookie });
  assert.equal(staffAudit.status, 403);

  await assert.rejects(
    pool.query(`UPDATE saas_audit SET action='tampered' WHERE tenant_id=$1`, [A.tenant.id]),
    /append-only/);
  await assert.rejects(
    pool.query('DELETE FROM saas_audit WHERE tenant_id=$1', [A.tenant.id]),
    /append-only/);
});

test('notifications list: limit 50, total unread, attention, mark read', async () => {
  for (let i = 0; i < 55; i++) {
    await pool.query(
      `INSERT INTO notifications(tenant_id, tenant_user_id, type, title, body, link)
       VALUES ($1,$2,'test.notice',$3,'نص','#/notifications')`,
      [A.tenant.id, (await pool.query(
        'SELECT id FROM saas_tenant_users WHERE tenant_id=$1 AND role=$2',
        [A.tenant.id, 'owner'])).rows[0].id, `إشعار ${i}`]);
  }
  let r = await call('/api/app/notifications', { cookie: A.cookie });
  assert.equal(r.status, 200);
  assert.equal(r.json.items.length, 50);
  assert.ok(r.json.unread >= 55, 'unread is the total, not the page');
  assert.ok(r.json.attention && 'new_leads' in r.json.attention);
  assert.equal(r.json.items[0].read, false);

  const first = r.json.items[0].id;
  r = await call('/api/app/notifications/read', { method: 'POST', cookie: A.cookie,
    body: { ids: [first] } });
  assert.equal(r.status, 200);
  const unreadAfterOne = r.json.unread;
  r = await call(`/api/app/notifications/${first}/read`,
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(r.status, 404, 'foreign notification is 404');
  r = await call('/api/app/notifications/read', { method: 'POST', cookie: A.cookie,
    body: { all: true } });
  assert.equal(r.json.unread, 0);
  assert.ok(unreadAfterOne > 0);
});

test('notification rules: lazy seed, isolation, delivery actually governed', async () => {
  let r = await call('/api/app/notification-rules', { cookie: A.cookie });
  assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 200));
  assert.ok(!r.json.event_types.includes('health.problem'));
  assert.ok(!r.json.event_types.includes('backup.problem'));
  assert.deepEqual(r.json.roles, ['owner', 'manager', 'staff']);
  assert.equal(r.json.rules.length, r.json.event_types.length * 2);
  assert.ok(r.json.rules.every((x) => x.label_ar));
  assert.ok(r.json.reminder_settings && r.json.email);
  const leadEmail = r.json.rules.find(
    (x) => x.event_type === 'lead.created' && x.channel === 'email');
  assert.equal(leadEmail.active, true, 'core tenant event seeded active');
  assert.ok(!leadEmail.emails.length, 'platform addresses never copied');

  const bRules = await call('/api/app/notification-rules', { cookie: B.cookie });
  assert.ok(bRules.json.rules.every((x) => x.id !== leadEmail.id), 'rules are per tenant');
  r = await call('/api/app/notification-rules', { cookie: staff.cookie });
  assert.equal(r.status, 403, 'staff cannot manage rules');

  // Tenant lead assigned to staff.
  const lead = (await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name, email,
       assigned_tenant_user_id)
     VALUES ($1,'ORB-L-RULE1','manual','new','عميل قواعد','lead-rules@example.com',$2)
     RETURNING *`, [A.tenant.id, staff.user.id])).rows[0];

  // Email off, bell only for staff + assigned: owner hears nothing.
  r = await call('/api/app/notification-rules', { method: 'PUT', cookie: A.cookie, body: {
    rules: [
      { event_type: 'lead.created', channel: 'email', roles: ['owner'], active: false },
      { event_type: 'lead.created', channel: 'in_app', roles: ['staff'],
        to_assigned: true, active: true },
    ] } });
  assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 200));
  const sentBefore = sent.length;
  await NT.handle(ev('lead.created', { lead_id: Number(lead.id), tenant_id: A.tenant.id }));
  assert.equal(sent.length, sentBefore, 'disabled email channel sends nothing');
  const bells = (await pool.query(
    `SELECT tenant_user_id FROM notifications WHERE tenant_id=$1 AND type='lead.created'`,
    [A.tenant.id])).rows;
  assert.deepEqual(bells.map((b) => Number(b.tenant_user_id)), [Number(staff.user.id)]);

  // Email on for owner + an extra address, summary detail; bell off.
  r = await call('/api/app/notification-rules', { method: 'PUT', cookie: A.cookie, body: {
    rules: [
      { event_type: 'lead.created', channel: 'email', roles: ['owner'],
        emails: ['extra-a@example.com'], active: true, detail_level: 'summary' },
      { event_type: 'lead.created', channel: 'in_app', roles: ['owner'], active: false },
    ] } });
  assert.equal(r.status, 200);
  await NT.handle(ev('lead.created', { lead_id: Number(lead.id), tenant_id: A.tenant.id }));
  const mails = sent.slice(sentBefore);
  assert.deepEqual(mails.map((m) => m.to).sort(), [A.email, 'extra-a@example.com'].sort());
  assert.ok(mails.every((m) => !m.html.includes('/admin/')), 'no admin links for tenants');
  const bells2 = (await pool.query(
    `SELECT count(*)::int AS n FROM notifications
      WHERE tenant_id=$1 AND type='lead.created'`, [A.tenant.id])).rows[0].n;
  assert.equal(bells2, 1, 'disabled in-app channel adds no bell');

  // Delivery log is tenant-scoped and shows the stubbed sends.
  const deliveries = await call('/api/app/notification-deliveries', { cookie: A.cookie });
  assert.equal(deliveries.status, 200);
  assert.ok(deliveries.json.items.some((d) => d.recipient === 'extra-a@example.com'
    && d.status === 'sent'));
  assert.ok(deliveries.json.email);
  const bDeliveries = await call('/api/app/notification-deliveries', { cookie: B.cookie });
  assert.ok(!bDeliveries.json.items.some((d) => d.recipient === 'extra-a@example.com'));

  // Invalid rule shapes are refused.
  r = await call('/api/app/notification-rules', { method: 'PUT', cookie: A.cookie,
    body: { event_type: 'health.problem', channel: 'email', roles: ['owner'] } });
  assert.equal(r.status, 400);
  r = await call('/api/app/notification-rules', { method: 'PUT', cookie: A.cookie,
    body: { event_type: 'lead.created', channel: 'in_app', roles: ['owner'],
      emails: ['x@example.com'] } });
  assert.equal(r.status, 400);
});

test('tenant finance event notifies the business, never the platform', async () => {
  const customer = (await pool.query(
    `INSERT INTO customers(tenant_id, kind, name, email)
     VALUES ($1,'person','عميل مالية','fin@example.com') RETURNING id`,
    [A.tenant.id])).rows[0];
  const payment = (await pool.query(
    `INSERT INTO payment_records(tenant_id, ref, customer_id, amount,
       eligible_net_amount, method, paid_at, recorded_by)
     VALUES ($1,'PAY-TENANT1',$2,500,500,'bank_transfer',CURRENT_DATE,'test')
     RETURNING id`, [A.tenant.id, customer.id])).rows[0];
  const sentBefore = sent.length;
  await NT.handle(ev('payment.recorded', { payment_id: Number(payment.id) }));
  const bells = (await pool.query(
    `SELECT tenant_id, user_id, link FROM notifications WHERE type='payment.recorded'`)).rows;
  assert.equal(bells.length, 1);
  assert.equal(Number(bells[0].tenant_id), A.tenant.id);
  assert.equal(bells[0].user_id, null, 'no platform bell');
  assert.equal(bells[0].link, `#/payments/${payment.id}`);
  assert.equal(sent.length, sentBefore, 'seeded email rule for payments is off until enabled');
});

test('per-tenant reminder settings drive lead + request stale producers', async () => {
  let r = await call('/api/app/notification-reminder-settings',
    { method: 'PUT', cookie: A.cookie, body: { enabled: true, lead_idle_days: 0,
      request_new_business_days: 1, repeat_days: 1, max_reminders: 0 } });
  assert.equal(r.status, 400, 'out-of-range values refused');
  r = await call('/api/app/notification-reminder-settings',
    { method: 'PUT', cookie: A.cookie, body: { enabled: true, lead_idle_days: 2,
      request_new_business_days: 1, repeat_days: 1, max_reminders: 0 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.reminder_settings.lead_idle_days, 2);
  const rules = await call('/api/app/notification-rules', { cookie: A.cookie });
  assert.equal(rules.json.reminder_settings.lead_idle_days, 2);

  // Tuesday 2026-12-29 09:00 Riyadh; lead idle 3 days > tenant threshold 2
  // (platform default is 7, so only the tenant setting can raise this).
  const now = new Date('2026-12-29T06:00:00Z');
  const lead = (await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name, email, updated_at)
     VALUES ($1,'ORB-L-STALE1','manual','new','عميل خامل','stale@example.com',
       $2::timestamptz - interval '3 days') RETURNING id`,
    [A.tenant.id, now.toISOString()])).rows[0];
  await LD.remindStaleLeads(now);
  const leadEvents = (await pool.query(
    `SELECT payload FROM domain_events WHERE type='lead.stale' AND aggregate_id=$1`,
    [String(lead.id)])).rows;
  assert.equal(leadEvents.length, 1);
  assert.equal(leadEvents[0].payload.idle_days, 2);
  assert.equal(leadEvents[0].payload.tenant_id, A.tenant.id);

  // Disabling the tenant reminders stops its producer.
  await call('/api/app/notification-reminder-settings',
    { method: 'PUT', cookie: A.cookie, body: { enabled: false, lead_idle_days: 2,
      request_new_business_days: 1, repeat_days: 1, max_reminders: 0 } });
  const lead2 = (await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name, email, updated_at)
     VALUES ($1,'ORB-L-STALE2','manual','new','عميل خامل ٢','stale2@example.com',
       $2::timestamptz - interval '3 days') RETURNING id`,
    [A.tenant.id, now.toISOString()])).rows[0];
  await LD.remindStaleLeads(now);
  const lead2Events = (await pool.query(
    `SELECT count(*)::int AS n FROM domain_events
      WHERE type='lead.stale' AND aggregate_id=$1`, [String(lead2.id)])).rows[0].n;
  assert.equal(lead2Events, 0);

  // Request stale: tenant submission past its tenant deadline.
  await call('/api/app/notification-reminder-settings',
    { method: 'PUT', cookie: A.cookie, body: { enabled: true, lead_idle_days: 2,
      request_new_business_days: 1, repeat_days: 1, max_reminders: 0 } });
  const form = (await pool.query(
    `SELECT id FROM forms WHERE key='orbit-inquiry' ORDER BY id LIMIT 1`)).rows[0];
  assert.ok(form, 'orbit inquiry form seeded');
  const sub = (await pool.query(
    `INSERT INTO form_submissions(form_id, form_version, tenant_id, lead_id, data,
       ref_code, status, created_at)
     VALUES ($1,1,$2,$3,$4,'ORB-R-STALE1','new',$5::timestamptz - interval '4 days')
     RETURNING id`,
    [form.id, A.tenant.id, lead.id,
     { name: 'عميل خامل', email: 'stale@example.com' }, now.toISOString()])).rows[0];
  await RQ.remindStale(now);
  const reqEvents = (await pool.query(
    `SELECT payload FROM domain_events WHERE type='request.stale' AND aggregate_id=$1`,
    [String(sub.id)])).rows;
  assert.equal(reqEvents.length, 1, 'tenant request raised by producer');
  assert.equal(reqEvents[0].payload.tenant_id, A.tenant.id);
  // Delivery goes to the tenant with a tenant-panel link.
  await NT.handle(ev('request.stale', reqEvents[0].payload));
  const bells = (await pool.query(
    `SELECT link FROM notifications WHERE tenant_id=$1 AND type='request.stale'`,
    [A.tenant.id])).rows;
  assert.ok(bells.some((b) => b.link === `#/orders/${sub.id}`));
});
