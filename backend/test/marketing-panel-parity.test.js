'use strict';
/* Marketing panel parity DB suite (2026-12-29): tenant tracking links,
 * campaigns, analytics, landing performance, verification center,
 * marketers, referrals and the affiliate program mirror the super-admin
 * pages on tenant data only. Foreign ids answer 404, locked modules
 * answer 403 upgrade_required, commission approval needs a confirmed
 * collected payment, verification is free-only under the plan quota,
 * and platform-admin services read platform data only. Isolated
 * throwaway PostgreSQL; no live mail/payment/external call (Monid is
 * stubbed through the verify service test hook). */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

let pool, server, base, A, B, platformId;
const PW = 'tenant-pass-1234';
const state = {};

async function call(p, { method = 'GET', cookie, body, headers = {} } = {}) {
  const r = await fetch(base + p, { method, redirect: 'manual',
    headers: { 'content-type': 'application/json',
      ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* not json */ }
  return { status: r.status, json, text,
    setCookie: r.headers.get('set-cookie') || '',
    location: r.headers.get('location') };
}
const cookieOf = (setCookie) => {
  const m = /orbit_tenant=([^;]+)/.exec(setCookie || '');
  return m ? `orbit_tenant=${m[1]}` : null;
};
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`,
    password: PW, activity: 'general', plan_slug: 'demo-pro' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
}
const override = (tenantId, module, enabled) => pool.query(
  `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
   VALUES ($1,$2,$3)
   ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=$3`,
  [tenantId, module, enabled]);

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('mkt-a');
  B = await register('mkt-b');
  platformId = (await pool.query(
    "SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0].id;
  // Tenant A product + visits (human + bot) + lead + collected order.
  await pool.query(
    `INSERT INTO orbit_products(tenant_id, slug, kind, name_ar, price_amount, status)
     VALUES ($1,'svc-a','service','خدمة أ',500,'published'),
            ($2,'svc-b','service','خدمة ب',900,'published')`,
    [A.tenant.id, B.tenant.id]);
  state.visitor = crypto.randomUUID();
  state.botVisitor = crypto.randomUUID();
  await pool.query('INSERT INTO visitors(id) VALUES ($1),($2)',
    [state.visitor, state.botVisitor]);
  const v = await pool.query(
    `INSERT INTO visits(tenant_id, visitor_id, landing_path, utm_source,
       utm_medium, utm_campaign, ua, country)
     VALUES ($1,$2,'/mkt-a/','google','cpc','launch','Mozilla/5.0 (iPhone)','SA')
     RETURNING id`, [A.tenant.id, state.visitor]);
  state.visitId = v.rows[0].id;
  await pool.query(
    `INSERT INTO visits(tenant_id, visitor_id, landing_path, is_bot, ua)
     VALUES ($1,$2,'/mkt-a/',true,'Googlebot'),($3,$2,'/mkt-b/',false,'Mozilla/5.0')`,
    [A.tenant.id, state.botVisitor, B.tenant.id]);
  const lead = await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name, visit_id, visitor_id)
     VALUES ($1,'MKT-LEAD-1','form','qualified','عميل محتمل',$2,$3) RETURNING id`,
    [A.tenant.id, state.visitId, state.visitor]);
  state.leadId = lead.rows[0].id;
  const form = await pool.query(
    `INSERT INTO forms(tenant_id, key, name, status)
     VALUES ($1,'mkt-form','نموذج تسويق','active') RETURNING id`, [A.tenant.id]);
  const sub = await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, ref_code, source_path, data)
     VALUES ($1,$2,1,'MKT-SUB-1','/mkt-a/','{}') RETURNING id`,
    [A.tenant.id, form.rows[0].id]);
  state.submissionId = sub.rows[0].id;
  await pool.query(
    `INSERT INTO orbit_orders(tenant_id, submission_id, total, paid_at)
     VALUES ($1,$2,1000,now())`, [A.tenant.id, state.submissionId]);
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('marketers: manual create, approval issues code, suspension/closure need reasons, code alias + retire', async () => {
  const created = await call('/api/app/affiliates', { method: 'POST',
    cookie: A.cookie, body: { display_name: 'مسوق أ', phone: '0555000222',
      account_type: 'individual', channels: ['social_media'] } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  assert.equal(created.json.status, 'pending_approval');
  state.marketer = created.json.id;
  const noReason = await call(`/api/app/affiliates/${state.marketer}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'rejected' } });
  assert.equal(noReason.status, 400);
  const active = await call(`/api/app/affiliates/${state.marketer}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'active' } });
  assert.equal(active.status, 200, JSON.stringify(active.json));
  assert.ok(active.json.code, 'code issued on activation');
  state.code = active.json.code;
  const changed = await call(`/api/app/affiliates/${state.marketer}/code`,
    { method: 'POST', cookie: A.cookie, body: { code: 'MKTA-NEW1' } });
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  assert.equal(changed.json.code, 'MKTA-NEW1');
  assert.ok(changed.json.codes.some(c => c.code === state.code && c.status === 'alias'));
  const retired = await call(`/api/app/affiliates/${state.marketer}/retire-code`,
    { method: 'POST', cookie: A.cookie, body: { code: state.code } });
  assert.equal(retired.status, 200, JSON.stringify(retired.json));
  assert.ok(retired.json.codes.some(c => c.code === state.code && c.status === 'retired'));
  state.code = 'MKTA-NEW1';
  const foreign = await call(`/api/app/affiliates/${state.marketer}`,
    { cookie: B.cookie });
  assert.equal(foreign.status, 404);
  const listB = await call('/api/app/affiliates', { cookie: B.cookie });
  assert.equal(listB.json.items.length, 0);
});

test('tracking links: destination picker data, preset channel params, marketer binding, isolation, history', async () => {
  const dests = await call('/api/app/tracking/destinations', { cookie: A.cookie });
  assert.equal(dests.status, 200);
  const paths = dests.json.groups.flatMap(g => g.pages.map(p => p.path));
  assert.ok(paths.includes('/mkt-a/'));
  assert.ok(paths.includes('/mkt-a/services/svc-a'));
  assert.ok(!paths.some(p => p.startsWith('/mkt-b')));
  const outside = await call('/api/app/tracking/links', { method: 'POST',
    cookie: A.cookie, body: { name: 'خارجي', destination: '/mkt-b/',
      channel: 'x', params: { utm_source: 'x', utm_medium: 'social' } } });
  assert.equal(outside.status, 400);
  const created = await call('/api/app/tracking/links', { method: 'POST',
    cookie: A.cookie, body: { name: 'منشور إكس', destination: '/mkt-a/',
      channel: 'x', affiliate_code: state.code,
      params: { utm_source: 'x', utm_medium: 'social', utm_campaign: 'launch' } } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  assert.equal(created.json.affiliate_code, state.code);
  state.link = created.json;
  const foreign = await call(`/api/app/tracking/links/${state.link.id}`,
    { cookie: B.cookie });
  assert.equal(foreign.status, 404);
  const patched = await call(`/api/app/tracking/links/${state.link.id}`,
    { method: 'PATCH', cookie: A.cookie,
      body: { destination: '/mkt-a/products', status: 'paused' } });
  assert.equal(patched.status, 200, JSON.stringify(patched.json));
  const detail = await call(`/api/app/tracking/links/${state.link.id}`,
    { cookie: A.cookie });
  assert.equal(detail.json.history.length, 1);
  assert.equal(detail.json.history[0].after.destination, '/mkt-a/products');
  await call(`/api/app/tracking/links/${state.link.id}`,
    { method: 'PATCH', cookie: A.cookie, body: { status: 'active' } });
});

test('short link click records the visit under the link tenant, human/bot split in stats', async () => {
  const go = await call(`/go/${state.link.code}`,
    { headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' } });
  assert.equal(go.status, 302);
  assert.match(go.location, /\/mkt-a\/products/);
  const visit = await pool.query(
    'SELECT tenant_id FROM visits WHERE link_id=$1 ORDER BY id DESC LIMIT 1',
    [state.link.id]);
  assert.equal(Number(visit.rows[0].tenant_id), Number(A.tenant.id));
  const stats = await call(
    `/api/app/tracking/stats?link=${state.link.id}&days=90`, { cookie: A.cookie });
  assert.equal(stats.status, 200, JSON.stringify(stats.json));
  assert.equal(stats.json.days, 90);
  const clicks = stats.json.events.find(e => e.type === 'short_link_click');
  assert.ok(clicks && clicks.n >= 1);
  const foreignStats = await call(
    `/api/app/tracking/stats?link=${state.link.id}&days=90`, { cookie: B.cookie });
  assert.equal(foreignStats.status, 404);
});

test('campaigns: tenant page/product pickers, foreign product rejected, slug fixed, ROI funnel', async () => {
  const pick = await call('/api/app/campaigns/pickers', { cookie: A.cookie });
  assert.equal(pick.status, 200);
  assert.ok(pick.json.pages.some(p => p.id === '/mkt-a/'));
  assert.ok(pick.json.products.some(p => p.slug === 'svc-a'));
  assert.ok(!pick.json.products.some(p => p.slug === 'svc-b'));
  const bad = await call('/api/app/campaigns', { method: 'POST', cookie: A.cookie,
    body: { name: 'حملة', slug: 'launch', status: 'active', cost_amount: 200,
      page_ids: ['/mkt-a/'], product_ids: ['svc-b'] } });
  assert.equal(bad.status, 400);
  const created = await call('/api/app/campaigns', { method: 'POST',
    cookie: A.cookie, body: { name: 'إطلاق', slug: 'launch', status: 'active',
      cost_amount: 200, page_ids: ['/mkt-a/'], product_ids: ['svc-a'] } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  state.campaign = created.json.id;
  assert.equal(created.json.pages[0].id, '/mkt-a/');
  assert.equal(created.json.products[0].slug, 'svc-a');
  const edited = await call(`/api/app/campaigns/${state.campaign}`,
    { method: 'PUT', cookie: A.cookie,
      body: { name: 'إطلاق محدث', slug: 'other', status: 'active',
        cost_amount: 200, page_ids: ['/mkt-a/'], product_ids: ['svc-a'] } });
  assert.equal(edited.json.slug, 'launch', 'slug is fixed on edit');
  const foreign = await call(`/api/app/campaigns/${state.campaign}`,
    { cookie: B.cookie });
  assert.equal(foreign.status, 404);
  const funnel = await call(
    `/api/app/analytics/funnel?campaign=${state.campaign}`, { cookie: A.cookie });
  assert.equal(funnel.status, 200, JSON.stringify(funnel.json));
  assert.ok(funnel.json.roi, 'ROI computed from real cost + collected orders');
  assert.equal(Number(funnel.json.roi.cost), 200);
});

test('analytics: overview/filters/heatmap/journey/landing performance are tenant-only', async () => {
  const ov = await call('/api/app/analytics/overview', { cookie: A.cookie });
  assert.equal(ov.status, 200, JSON.stringify(ov.json).slice(0, 300));
  assert.ok(ov.json.kpis.visits >= 1);
  assert.ok(ov.json.heatmap.length >= 1);
  assert.ok(ov.json.channels.some(c => c.key === 'paid'));
  const filtered = await call('/api/app/analytics/overview?source=google',
    { cookie: A.cookie });
  assert.ok(filtered.json.kpis.visits >= 1);
  const none = await call('/api/app/analytics/overview?source=nope',
    { cookie: A.cookie });
  assert.equal(none.json.kpis.visits, 0);
  const journey = await call(`/api/app/analytics/visitors/${state.visitor}`,
    { cookie: A.cookie });
  assert.equal(journey.status, 200);
  assert.ok(journey.json.visits.length >= 1);
  const foreignJourney = await call(
    `/api/app/analytics/visitors/${state.visitor}`, { cookie: B.cookie });
  assert.equal(foreignJourney.status, 404);
  const lp = await call('/api/app/analytics/landing-performance',
    { cookie: A.cookie });
  assert.equal(lp.status, 200, JSON.stringify(lp.json).slice(0, 300));
  const home = lp.json.items.find(i => i.path === '/mkt-a/');
  assert.ok(home && home.visits >= 1);
  assert.ok(!lp.json.items.some(i => i.path.startsWith('/mkt-b')));
  const br = await call('/api/app/analytics/breakdown?by=campaign',
    { cookie: A.cookie });
  assert.ok(br.json.items.some(i => i.label === 'إطلاق محدث'));
});

test('referrals: mandatory reason, richer stage, no approval before collected payment, paid from approved', async () => {
  const ref = await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, code, order_total,
       commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,1000,15,150,'pending') RETURNING id`,
    [A.tenant.id, state.marketer, state.code]);
  state.referral = ref.rows[0].id;
  const noReason = await call(`/api/app/referrals/${state.referral}/review`,
    { method: 'POST', cookie: A.cookie, body: { status: 'qualified' } });
  assert.equal(noReason.status, 400);
  const approveEarly = await call(`/api/app/referrals/${state.referral}/review`,
    { method: 'POST', cookie: A.cookie,
      body: { status: 'paid', reason: 'محاولة مبكرة' } });
  assert.equal(approveEarly.status, 409);
  const staged = await call(`/api/app/referrals/${state.referral}/review`,
    { method: 'POST', cookie: A.cookie,
      body: { status: 'awaiting_payment', reason: 'العميل أكد الطلب' } });
  assert.equal(staged.status, 200, JSON.stringify(staged.json));
  assert.equal(staged.json.stage, 'awaiting_payment');
  assert.equal(staged.json.status, 'pending');
  // Confirmed collected payment approves it (applyCharge does this in prod).
  await pool.query(
    "UPDATE saas_tenant_referrals SET status='approved' WHERE id=$1",
    [state.referral]);
  const paid = await call(`/api/app/referrals/${state.referral}/review`,
    { method: 'POST', cookie: A.cookie,
      body: { status: 'paid', reason: 'حُوّلت العمولة' } });
  assert.equal(paid.status, 200, JSON.stringify(paid.json));
  assert.equal(paid.json.status, 'paid');
  const foreign = await call(`/api/app/referrals/${state.referral}/review`,
    { method: 'POST', cookie: B.cookie,
      body: { status: 'rejected', reason: 'x' } });
  assert.equal(foreign.status, 404);
  const list = await call('/api/app/referrals?status=paid', { cookie: A.cookie });
  assert.ok(list.json.items.some(r => r.id === Number(state.referral)));
});

test('program: page texts, versioned terms/contract, tenant groups', async () => {
  const saved = await call('/api/app/affiliate-program', { method: 'PUT',
    cookie: A.cookie, body: { approval_mode: 'manual',
      max_links_per_affiliate: 20, allow_account_types: ['individual'],
      page: { ar: { hero_headline: 'سوّق معنا', commission_text: 'عمولة على الدفع المحصل' },
        en: { hero_headline: 'Market with us' } } } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.page.ar.hero_headline, 'سوّق معنا');
  const v1 = await call('/api/app/affiliate-program/terms', { method: 'POST',
    cookie: A.cookie, body: { version: '1', lang_ar: 'شروط أ', lang_en: 'Terms A',
      contract_ar: 'عقد أ', contract_en: 'Contract A' } });
  assert.equal(v1.status, 200, JSON.stringify(v1.json));
  const dup = await call('/api/app/affiliate-program/terms', { method: 'POST',
    cookie: A.cookie, body: { version: '1', lang_ar: 'x', lang_en: 'y' } });
  assert.equal(dup.status, 409);
  const v2 = await call('/api/app/affiliate-program/terms', { method: 'POST',
    cookie: A.cookie, body: { version: '2', lang_ar: 'شروط ب', lang_en: 'Terms B',
      contract_ar: 'عقد ب', contract_en: 'Contract B' } });
  assert.equal(v2.status, 200);
  assert.equal(v2.json.terms.length, 2);
  assert.equal(v2.json.terms.find(t => t.is_current).version, '2');
  const page = await call('/api/app/affiliate-page', { cookie: A.cookie });
  assert.equal(page.json.page.ar.hero_headline, 'سوّق معنا');
  assert.equal(page.json.terms_version, '2');
  const group = await call('/api/app/affiliate-groups', { method: 'PUT',
    cookie: A.cookie, body: { key: 'vip', name: 'المميزون',
      members: [state.marketer] } });
  assert.equal(group.status, 200, JSON.stringify(group.json));
  const groupsB = await call('/api/app/affiliate-groups', { cookie: B.cookie });
  assert.equal(groupsB.json.items.length, 0);
  const foreignMember = await call('/api/app/affiliate-groups', { method: 'PUT',
    cookie: B.cookie, body: { key: 'vip', name: 'x', members: [state.marketer] } });
  assert.equal(foreignMember.status, 404);
});

test('verification: free catalog, plan preview free, quota blocks execution, watchlist isolation', async () => {
  const cat = await call('/api/app/verify/catalog', { cookie: A.cookie });
  assert.equal(cat.status, 200, JSON.stringify(cat.json).slice(0, 200));
  assert.ok(cat.json.items.length > 0);
  assert.ok(cat.json.items.filter(i => i.enabled)
    .every(i => Number(i.price_usd) === 0));
  const plan = await call('/api/app/verify/claim', { method: 'POST',
    cookie: A.cookie, body: { claim: 'خبر منتشر', kind: 'claim', plan_only: true } });
  assert.equal(plan.status, 200, JSON.stringify(plan.json));
  assert.ok(plan.json.plan.total_quota >= 1);
  // Exhaust the plan quota, then execution must be blocked before Monid.
  await pool.query(
    `UPDATE saas_plans SET limits = limits || '{"verify_runs_month":1}'
      WHERE slug='demo-pro'`);
  await pool.query(
    `INSERT INTO verify_runs(tenant_id, cache_key, operation, ref, provider, endpoint, platform, grp,
       status, quota_units, actor_type, actor_label, channel)
     VALUES ($1,'test-cache-key','search','VR-TEST1','sft','/free/tiktok/search','tiktok','social',
       'committed',1,'tenant','test','app')`, [A.tenant.id]);
  const blocked = await call('/api/app/verify/claim', { method: 'POST',
    cookie: A.cookie, body: { claim: 'خبر منتشر', kind: 'claim' } });
  assert.equal(blocked.status, 403, JSON.stringify(blocked.json));
  assert.equal(blocked.json.code, 'limit_reached');
  const ov = await call('/api/app/verify/overview', { cookie: A.cookie });
  assert.equal(ov.json.tenant_quota.used, 1);
  assert.equal(ov.json.tenant_quota.remaining, 0);
  assert.ok(!('last4' in ov.json.monid_key));
  const watch = await call('/api/app/verify/watchlists', { method: 'POST',
    cookie: A.cookie, body: { query: 'منافس', name: 'منافس' } });
  assert.equal(watch.status, 200, JSON.stringify(watch.json));
  const watchB = await call('/api/app/verify/watchlists', { cookie: B.cookie });
  assert.equal(watchB.json.items.length, 0);
  const delForeign = await call(
    `/api/app/verify/watchlists/${watch.json.item.id}`,
    { method: 'DELETE', cookie: B.cookie });
  assert.equal(delForeign.status, 200);
  const stillThere = await call('/api/app/verify/watchlists', { cookie: A.cookie });
  assert.equal(stillThere.json.items.length, 1, 'foreign delete removed nothing');
  await pool.query(
    `UPDATE saas_plans SET limits = limits || '{"verify_runs_month":null}'
      WHERE slug='demo-pro'`);
});

test('locked modules answer 403 upgrade_required', async () => {
  await override(B.tenant.id, 'tracking', false);
  await override(B.tenant.id, 'analytics', false);
  await override(B.tenant.id, 'affiliate', false);
  await override(B.tenant.id, 'verification', false);
  await override(B.tenant.id, 'campaigns', false);
  for (const p of ['/api/app/tracking/links', '/api/app/analytics/overview',
    '/api/app/affiliates', '/api/app/referrals', '/api/app/affiliate-program',
    '/api/app/verify/overview', '/api/app/campaigns']) {
    const r = await call(p, { cookie: B.cookie });
    assert.equal(r.status, 403, `${p} -> ${r.status}`);
    assert.equal(r.json.code, 'upgrade_required', p);
  }
});

test('platform admin services read platform data only', async () => {
  const actor = { type: 'user', id: '1', label: 'admin@test', channel: 'admin',
    roles: ['super_admin'], permissions: new Set(['*']) };
  const TR = require('../src/modules/tracking/service');
  const CP = require('../src/modules/campaigns/service');
  const AF = require('../src/modules/affiliates/service');
  const EX = require('../src/modules/analytics/explorer');
  const VS = require('../src/modules/verify/service');
  const links = await TR.listLinks(actor, {});
  assert.ok(!links.items.some(l => l.id === Number(state.link.id)));
  await assert.rejects(() => TR.getLink(actor, state.link.id),
    (e) => e.status === 404);
  const camps = await CP.listCampaigns(actor, {});
  assert.ok(!camps.items.some(c => c.id === Number(state.campaign)));
  const affs = await AF.listAffiliates(actor, {});
  assert.ok(!affs.items.some(a => a.id === Number(state.marketer)));
  const refs = await AF.listReferrals(actor, {});
  assert.ok(!refs.items.some(r => r.id === Number(state.referral)));
  const groups = await AF.listGroups(actor);
  assert.ok(!groups.items.some(g => g.key === 'vip'
    && Number(g.tenant_id) === Number(A.tenant.id)));
  const ov = await EX.overview(actor, {});
  assert.ok(!ov.pages.some(p => (p.path || '').startsWith('/mkt-a')));
  const vov = await VS.overview(actor);
  assert.ok(!vov.recent_runs.some(r => r.ref === 'VR-TEST1'));
  assert.ok(!vov.watchlists.some(w => Number(w.tenant_id) === Number(A.tenant.id)));
  void platformId;
});
