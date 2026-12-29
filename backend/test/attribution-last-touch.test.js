'use strict';
/* Last source before purchase, analytical only (owner decision 2026-12-30):
 * commission stays with the first referral exactly as before (first valid
 * touch, 90-day window); analytics sources & campaigns additionally read
 * the last recorded source before the purchase. Scenario: visitor arrives
 * via marketer one, returns via a second source/marketer, then buys —
 * commission/referral stay with the first, the analytical reading shows
 * both. Tenant isolation and platform-admin isolation included.
 * Isolated throwaway PostgreSQL; no live data, no external services. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

let pool, server, base, A, B, platformId;
const PW = 'tenant-pass-1234';
const state = {};
async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* not json */ }
  return { status: r.status, json, setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (s) => { const m = /orbit_tenant=([^;]+)/.exec(s || ''); return m ? `orbit_tenant=${m[1]}` : null; };
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`, password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
}
async function marketer(tenantId, name, code) {
  const p = (await pool.query(
    `INSERT INTO affiliate_profiles(tenant_id, display_name, status)
     VALUES ($1,$2,'active') RETURNING id`, [tenantId, name])).rows[0];
  await pool.query(
    `INSERT INTO affiliate_codes(profile_id, code, status) VALUES ($1,$2,'active')`,
    [p.id, code]);
  return Number(p.id);
}

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('last-touch-a');
  B = await register('last-touch-b');
  platformId = Number((await pool.query(
    "SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0].id);
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
     VALUES ($1,'analytics',true),($2,'analytics',true),
            ($1,'tracking',true),($2,'tracking',true)
     ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=true`,
    [A.tenant.id, B.tenant.id]);
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('tenant: first referral keeps commission, last source read analytically', async () => {
  const T = require('../src/modules/tracking/service');
  state.first = await marketer(A.tenant.id, 'مسوّق أول تجريبي', 'FIRST1');
  state.second = await marketer(A.tenant.id, 'مسوّق ثانٍ تجريبي', 'SECOND1');
  const vid = crypto.randomUUID();
  state.vid = vid;
  const meta = { ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537',
    ip: '203.0.113.21', tenantId: A.tenant.id, path: '/last-touch-a/' };
  // 1) first arrival via marketer one (newsletter campaign)
  const r1 = await T.record({ ...meta, visitorId: vid,
    query: { ref: 'FIRST1', utm_source: 'newsletter', utm_medium: 'email',
      utm_campaign: 'launch' } });
  assert.equal(r1.affiliate.outcome, 'attributed');
  assert.equal(Number(r1.affiliate.profile_id), state.first);
  // 2) return via a second source + second marketer: kept_existing, no switch
  const r2 = await T.record({ ...meta, visitorId: vid,
    query: { ref: 'SECOND1', utm_source: 'google', utm_medium: 'cpc',
      utm_campaign: 'brand-return' } });
  assert.equal(r2.affiliate.outcome, 'kept_existing',
    'second marketer does not take the attribution');
  const attr = (await pool.query(
    `SELECT profile_id, window_days, expires_at, touched_at
       FROM affiliate_attributions WHERE visitor_id=$1 AND status='active'`,
    [vid])).rows;
  assert.equal(attr.length, 1, 'exactly one active attribution');
  assert.equal(Number(attr[0].profile_id), state.first, 'still the first marketer');
  assert.equal(attr[0].window_days, 90, '90-day window unchanged');
  const spanDays = (new Date(attr[0].expires_at) - new Date(attr[0].touched_at)) / 864e5;
  assert.ok(Math.abs(spanDays - 90) < 0.01, `window spans 90 days, got ${spanDays}`);

  // 3) purchase: lead + submission + paid order + referral to the FIRST
  //    marketer with its recorded commission (10% of 1000).
  const lead = (await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name,
       visitor_id, visit_id, affiliate_profile_id)
     VALUES ($1,'LT-LEAD-1','form','converted','مشتري تجريبي',$2,$3,$4)
     RETURNING id`, [A.tenant.id, vid, r2.visitId, state.first])).rows[0];
  const form = (await pool.query(
    `INSERT INTO forms(tenant_id, key, name, status)
     VALUES ($1,'lt-form','نموذج تجريبي','active') RETURNING id`,
    [A.tenant.id])).rows[0];
  const sub = (await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, ref_code,
       source_path, data, lead_id, visitor_id, visit_id)
     VALUES ($1,$2,1,'LT-SUB-1','/last-touch-a/','{}',$3,$4,$5) RETURNING id`,
    [A.tenant.id, form.id, lead.id, vid, r2.visitId])).rows[0];
  await pool.query(
    `INSERT INTO orbit_orders(tenant_id, submission_id, subtotal, total, paid_at)
     VALUES ($1,$2,1000,1000,now())`, [A.tenant.id, sub.id]);
  await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, submission_id,
       code, order_total, commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,'FIRST1',1000,10,100,'approved')`,
    [A.tenant.id, state.first, sub.id]);

  const ov = await call('/api/app/analytics/overview', { cookie: A.cookie });
  assert.equal(ov.status, 200, JSON.stringify(ov.json));
  const reading = ov.json.attribution_reading;
  assert.ok(reading, 'attribution_reading present in tenant overview');
  assert.equal(reading.commission_model, 'first_valid_touch');
  assert.equal(reading.last_touch_analytical_only, true);
  assert.equal(reading.totals.purchases, 1);
  assert.equal(reading.totals.with_first_referral, 1);
  assert.equal(reading.totals.with_last_source, 1);
  assert.equal(reading.totals.last_marketer_differs, 1,
    'last marketer differs from first, analytically');
  const firstRow = reading.first_referral.find(x => x.profile_id === state.first);
  assert.ok(firstRow, 'first marketer row present');
  assert.equal(firstRow.purchases, 1);
  assert.equal(Number(firstRow.collected), 1000);
  assert.equal(Number(firstRow.commissions), 100,
    'recorded commission stays with the first marketer');
  assert.ok(!reading.first_referral.some(x => x.profile_id === state.second),
    'second marketer gets no commission row');
  const lastRow = reading.last_touch.find(x => x.source === 'google');
  assert.ok(lastRow, 'last source google shown');
  assert.equal(lastRow.campaign, 'brand-return');
  assert.equal(lastRow.last_profile_id, state.second,
    'last marketer touch is the second marketer, analytically');
  assert.equal(lastRow.purchases, 1);
  assert.equal(Number(lastRow.collected), 1000);

  // Reading changed nothing: referral + commission rows untouched.
  const ref = (await pool.query(
    `SELECT profile_id, commission_amount, status FROM saas_tenant_referrals
      WHERE tenant_id=$1`, [A.tenant.id])).rows;
  assert.equal(ref.length, 1);
  assert.equal(Number(ref[0].profile_id), state.first);
  assert.equal(Number(ref[0].commission_amount), 100);
});

test('tenant isolation: other tenant reads none of it; foreign visitor 404', async () => {
  const ov = await call('/api/app/analytics/overview', { cookie: B.cookie });
  assert.equal(ov.status, 200, JSON.stringify(ov.json));
  assert.equal(ov.json.attribution_reading.totals.purchases, 0,
    'tenant B sees no purchases of tenant A');
  assert.deepEqual(ov.json.attribution_reading.first_referral, []);
  assert.deepEqual(ov.json.attribution_reading.last_touch, []);
  const foreign = await call(`/api/app/analytics/visitors/${state.vid}`,
    { cookie: B.cookie });
  assert.equal(foreign.status, 404, 'foreign tenant visitor is 404');
});

test('last_touch policy request: analytical only, no version/window change (tenant + admin)', async () => {
  const r = await call('/api/app/tracking/policy', { method: 'POST',
    cookie: A.cookie, body: { model: 'last_touch', window_days: 30 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.analytical_only, true);
  assert.equal(r.json.commission_model, 'first_valid_touch');
  assert.equal(r.json.policy.window_days, 90, 'tenant window stays 90');
  const t = (await pool.query('SELECT settings FROM saas_tenants WHERE id=$1',
    [A.tenant.id])).rows[0].settings;
  assert.ok(!(t.tracking && (t.tracking.policies || []).length),
    'no tenant policy version was created');

  const TR = require('../src/modules/tracking/service');
  const actor = { label: 'test', permissions: new Set(['settings.manage']) };
  const before = (await pool.query(
    'SELECT version, window_days, model FROM attribution_policies WHERE is_current')).rows[0];
  const out = await TR.setPolicy(actor, { model: 'last_touch', window_days: 30 });
  assert.equal(out.analytical_only, true);
  assert.equal(out.commission_model, 'first_valid_touch');
  const after = (await pool.query(
    'SELECT version, window_days, model FROM attribution_policies WHERE is_current')).rows[0];
  assert.deepEqual(after, before, 'platform policy row unchanged');
  assert.equal(after.window_days, 90);
  assert.equal(after.model, 'first_valid_touch');
  const versions = (await pool.query(
    'SELECT count(*)::int AS n FROM attribution_policies')).rows[0].n;
  assert.equal(versions, 1, 'no new policy version created');
});

test('platform admin: same reading on platform data only', async () => {
  const T = require('../src/modules/tracking/service');
  const first = await marketer(platformId, 'مسوّق منصة أول تجريبي', 'PFIRST1');
  const second = await marketer(platformId, 'مسوّق منصة ثانٍ تجريبي', 'PSECOND1');
  const vid = crypto.randomUUID();
  const meta = { ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537',
    ip: '203.0.113.22', path: '/ar/' };
  const r1 = await T.record({ ...meta, visitorId: vid,
    query: { ref: 'PFIRST1', utm_source: 'partner', utm_campaign: 'p-launch' } });
  assert.equal(r1.affiliate.outcome, 'attributed');
  const r2 = await T.record({ ...meta, visitorId: vid,
    query: { ref: 'PSECOND1', utm_source: 'x', utm_medium: 'social',
      utm_campaign: 'p-return' } });
  assert.equal(r2.affiliate.outcome, 'kept_existing');

  const cust = (await pool.query(
    `INSERT INTO customers(tenant_id, kind, name) VALUES ($1,'person','عميل منصة تجريبي')
     RETURNING id`, [platformId])).rows[0];
  const lead = (await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name,
       visitor_id, visit_id, affiliate_profile_id, customer_id)
     VALUES ($1,'LT-P-LEAD-1','form','converted','عميل منصة تجريبي',$2,$3,$4,$5)
     RETURNING id`, [platformId, vid, r2.visitId, first, cust.id])).rows[0];
  const attrId = (await pool.query(
    `SELECT id FROM affiliate_attributions WHERE visitor_id=$1 AND status='active'`,
    [vid])).rows[0].id;
  const referral = (await pool.query(
    `INSERT INTO referrals(profile_id, attribution_id, lead_id, customer_id,
       policy_version, status)
     VALUES ($1,$2,$3,$4,1,'successful') RETURNING id`,
    [first, attrId, lead.id, cust.id])).rows[0];
  const pay = (await pool.query(
    `INSERT INTO payment_records(ref, customer_id, lead_id, referral_id,
       amount, tax_amount, eligible_net_amount, currency, method, paid_at,
       status, recorded_by)
     VALUES ('PAY-LT-1',$1,$2,$3,2000,0,2000,'SAR','bank_transfer',
       (now() AT TIME ZONE 'Asia/Riyadh')::date,'confirmed','test') RETURNING id`,
    [cust.id, lead.id, referral.id])).rows[0];
  await pool.query(
    `INSERT INTO commission_records(ref, payment_id, referral_id, profile_id,
       base_amount, amount, currency, status, rule_snapshot)
     VALUES ('COM-LT-1',$1,$2,$3,2000,300,'SAR','approved','{}')`,
[pay.id, referral.id, first]);

  const EX = require('../src/modules/analytics/explorer');
  const actor = { label: 'test',
    permissions: new Set(['analytics.read', 'leads.read', 'commissions.read']) };
  const ov = await EX.overview(actor, {});
  const reading = ov.attribution_reading;
  assert.ok(reading, 'attribution_reading present in admin overview');
  assert.equal(reading.totals.purchases, 1,
    'platform reading counts platform purchases only (tenant order excluded)');
  const firstRow = reading.first_referral.find(x => x.profile_id === first);
  assert.ok(firstRow, 'platform first marketer row');
  assert.equal(Number(firstRow.collected), 2000);
  assert.equal(Number(firstRow.commissions), 300,
    'platform commission stays with first marketer');
  assert.ok(!reading.first_referral.some(x => x.profile_id === second));
  const lastRow = reading.last_touch.find(x => x.source === 'x');
  assert.ok(lastRow, 'platform last source shown');
  assert.equal(lastRow.campaign, 'p-return');
  assert.equal(lastRow.last_profile_id, second);
  assert.equal(reading.totals.last_marketer_differs, 1);

  // Without commissions.read the commission column is withheld, not zeroed.
  const noCom = await EX.overview(
    { label: 'test', permissions: new Set(['analytics.read']) }, {});
  assert.equal(noCom.attribution_reading.first_referral[0].commissions, null);
});
