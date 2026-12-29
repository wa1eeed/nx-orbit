'use strict';
/* Marketing/finance/emails final sweep (2026-12-29): the eight named
 * remaining gaps — tenant public affiliate program page + applications,
 * group commission rate in the math with rule precedence, one net
 * commission base, legacy paid commissions shown without an invented
 * payout reference, marketer column on leads/customers from real tenant
 * attribution, sender-domain honesty, analytics toolbar padding parity,
 * campaign funnel money by proven attribution + admin ROI formula.
 * Isolated throwaway PostgreSQL; mail/Tap never called live. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let pool, server, base, A, B;
const PW = 'tenant-pass-1234';
const st = {};

async function call(p, { method = 'GET', cookie, body, headers = {} } = {}) {
  const r = await fetch(base + p, { method, redirect: 'manual',
    headers: { 'content-type': 'application/json',
      ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* html */ }
  return { status: r.status, json, text,
    setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (sc) => {
  const m = /orbit_tenant=([^;]+)/.exec(sc || '');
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

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('sweep-a');
  B = await register('sweep-b');
  for (const T of [A, B]) {
    for (const m of ['affiliate', 'campaigns', 'analytics', 'finance',
      'customers', 'leads', 'emails', 'tracking']) {
      await override(T.tenant.id, m, true).catch(() => null);
    }
    await pool.query(
      `UPDATE saas_entitlement_overrides
          SET limits = limits || '{"affiliate_partners":50}'::jsonb
        WHERE tenant_id=$1 AND module='affiliate'`, [T.tenant.id]);
  }
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('1: tenant public program page shows own texts + versioned terms; applications land in that tenant only', async () => {
  const put = await call('/api/app/affiliate-program', { method: 'PUT',
    cookie: A.cookie, body: { enabled: true, cookie_days: 45,
      page: { ar: { hero_headline: 'سوّق مع منشأة أ',
          commission_text: 'عمولة أ المعتمدة نصيًا',
          payout_text: 'صرف أ الشهري' },
        en: { hero_headline: 'Promote with A',
          commission_text: 'A approved commission text' } } } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  assert.match(put.json.program_url, /\/sweep-a\/affiliate$/);
  for (const [version, ar] of [['1', 'شروط الإصدار الأول'],
      ['2', 'شروط الإصدار الثاني']]) {
    const t = await call('/api/app/affiliate-program/terms',
      { method: 'POST', cookie: A.cookie, body: {
        version, lang_ar: ar, lang_en: `Terms version ${version}`,
        contract_ar: `عقد ${version}`, contract_en: `Contract ${version}` } });
    assert.equal(t.status, 200, JSON.stringify(t.json));
  }
  const page = await call('/sweep-a/affiliate');
  assert.equal(page.status, 200);
  assert.match(page.text, /سوّق مع منشأة أ/);
  assert.match(page.text, /عمولة أ المعتمدة نصيًا/);
  assert.match(page.text, /شروط الإصدار الأول/);
  assert.match(page.text, /شروط الإصدار الثاني/);
  assert.match(page.text, /45 يومًا/);
  assert.match(page.text, /name="accept_terms"/);
  const en = await call('/sweep-a/affiliate/en');
  assert.match(en.text, /Promote with A/);
  assert.match(en.text, /Terms version 2/);
  const terms = await call('/sweep-a/affiliate/terms');
  assert.match(terms.text, /شروط الإصدار الأول/);
  assert.match(terms.text, /عقد 2/);
  assert.equal((await call('/no-such-tenant/affiliate')).status, 404);
  assert.equal((await call('/orbit/affiliate')).status, 404,
    'platform program never served under a username');

  const apply = await call('/api/orbit/affiliate/apply?tenant=sweep-a',
    { method: 'POST', body: { full_name: 'مسوق جديد',
      email: 'marketer@example.com', phone: '0500000000',
      account_type: 'individual', channels: ['social_media'],
      accept_terms: true } });
  assert.equal(apply.status, 201, JSON.stringify(apply.json));
  assert.equal(apply.json.status, 'pending_approval');
  const listA = await call('/api/app/affiliates', { cookie: A.cookie });
  const mine = listA.json.items.find((x) => x.email === 'marketer@example.com');
  assert.ok(mine, 'application visible with its contact email');
  assert.equal(mine.status, 'pending_approval');
  assert.equal(mine.terms_version, '2');
  st.applicant = mine.id;
  const listB = await call('/api/app/affiliates', { cookie: B.cookie });
  assert.ok(!listB.json.items.some((x) => x.email === 'marketer@example.com'),
    'application never lands in another tenant');
  assert.equal((await call(`/api/app/affiliates/${st.applicant}`,
    { cookie: B.cookie })).status, 404, 'foreign marketer id 404');

  const dup = await call('/api/orbit/affiliate/apply?tenant=sweep-a',
    { method: 'POST', body: { full_name: 'مسوق جديد',
      email: 'marketer@example.com', phone: '0500000000',
      account_type: 'individual', channels: ['social_media'],
      accept_terms: true } });
  assert.equal(dup.status, 201);
  const n = (await pool.query(
    `SELECT count(*)::int AS n FROM affiliate_profiles
      WHERE tenant_id=$1 AND contact_email='marketer@example.com'`,
    [A.tenant.id])).rows[0].n;
  assert.equal(n, 1, 'duplicate application creates no second profile');

  const closed = await call('/api/orbit/affiliate/apply?tenant=sweep-b',
    { method: 'POST', body: { full_name: 'مسوق ب',
      email: 'b-marketer@example.com', phone: '0500000000',
      account_type: 'individual', channels: ['social_media'],
      accept_terms: true } });
  assert.equal(closed.status, 403, 'closed program refuses applications');
  const noTerms = await call('/api/orbit/affiliate/apply?tenant=sweep-a',
    { method: 'POST', body: { full_name: 'بدون موافقة',
      email: 'no-terms@example.com', phone: '0500000000',
      account_type: 'individual', channels: ['social_media'] } });
  assert.equal(noTerms.status, 422, 'terms acceptance is mandatory');

  await override(A.tenant.id, 'affiliate', false);
  const locked = await call('/api/orbit/affiliate/apply?tenant=sweep-a',
    { method: 'POST', body: { full_name: 'مسوق مقفل',
      email: 'locked@example.com', phone: '0500000000',
      account_type: 'individual', channels: ['social_media'],
      accept_terms: true } });
  assert.equal(locked.status, 403);
  assert.equal(locked.json.code, 'upgrade_required');
  await override(A.tenant.id, 'affiliate', true);
});

async function marketerWithReferral({ slug, rate, groupRate, ruleRate }) {
  const T = slug === 'sweep-a' ? A : B;
  const created = await call('/api/app/affiliates', { method: 'POST',
    cookie: T.cookie, body: { display_name: `مسوق ${slug}-${rate}-${groupRate}-${ruleRate}`,
      account_type: 'individual', channels: ['social_media'] } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = created.json.id;
  const active = await call(`/api/app/affiliates/${id}/status`,
    { method: 'POST', cookie: T.cookie, body: { status: 'active' } });
  assert.equal(active.status, 200, JSON.stringify(active.json));
  if (groupRate != null) {
    const key = `g-${id}`;
    const g = await call('/api/app/affiliate-groups', { method: 'PUT',
      cookie: T.cookie, body: { key, name: `مجموعة ${id}`,
        members: [id], rate: groupRate } });
    assert.equal(g.status, 200, JSON.stringify(g.json));
  }
  if (ruleRate != null) {
    const r = await call('/api/app/finance/commission-rules',
      { method: 'POST', cookie: T.cookie, body: {
        name: `قاعدة ${id}`, kind: 'percentage', rate: ruleRate,
        profile_id: id, status: 'active' } });
    assert.ok([200, 201].includes(r.status), JSON.stringify(r.json));
    const ruleId = r.json.id || (r.json.item && r.json.item.id);
    if (ruleId) {
      await call(`/api/app/finance/commission-rules/${ruleId}/status`,
        { method: 'POST', cookie: T.cookie, body: { status: 'active' } });
    }
  }
  const sub = (await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, data,
       status, ref_code, source_path)
     SELECT $1, id, 1, '{}'::jsonb, 'in_progress', $2, '/inquiry'
       FROM forms WHERE key='orbit-inquiry' RETURNING id`,
    [T.tenant.id, `SWEEP-${id}`])).rows[0];
  const tr = (await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, submission_id,
       code, order_total, commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,$4,1150,$5,$6,'approved') RETURNING *`,
    [T.tenant.id, id, sub.id, active.json.code || `SW${id}`,
     rate, Math.round(1150 * rate) / 100])).rows[0];
  const FN = require('../src/modules/finance/service');
  const { tx } = require('../src/db/pool');
  const out = await tx((db) => FN.createOrderCommission(db, {
    tenantId: T.tenant.id, referral: tr,
    order: { total: '1150.00', subtotal: '1000.00', currency: 'SAR',
      invoice_ref: `ORB-INV-SW${id}` } }));
  assert.ok(out.commission, 'commission created');
  const detail = await call(`/api/app/finance/commissions/${out.commission}`,
    { cookie: T.cookie });
  assert.equal(detail.status, 200, JSON.stringify(detail.json));
  return { T, id, tr, commission: detail.json };
}

test('2+3: group rate enters the math after rules, before program rate; one net base everywhere', async () => {
  // Program rate only: 10% of NET 1000 = 100 (not 115 gross).
  const prog = await marketerWithReferral(
    { slug: 'sweep-a', rate: 10, groupRate: null, ruleRate: null });
  assert.equal(prog.commission.amount, '100.00');
  assert.equal(prog.commission.base_amount, '1000.00');
  assert.equal(prog.commission.rule_snapshot.source, 'tenant_program_rate');
  assert.equal(prog.commission.status, 'payable');
  const trAfter = (await pool.query(
    'SELECT commission_amount FROM saas_tenant_referrals WHERE id=$1',
    [prog.tr.id])).rows[0];
  assert.equal(String(trAfter.commission_amount), '100.00',
    'referral due amount matches the commission, no gross figure');

  // Group rate 20 beats program 10: 20% of net = 200.
  const grp = await marketerWithReferral(
    { slug: 'sweep-a', rate: 10, groupRate: 20, ruleRate: null });
  assert.equal(grp.commission.amount, '200.00');
  assert.equal(grp.commission.base_amount, '1000.00');
  assert.equal(grp.commission.rule_snapshot.source, 'tenant_group_rate');
  assert.equal(Number(grp.commission.rule_snapshot.rate), 20);
  assert.ok(grp.commission.rule_snapshot.scope.group_id);

  // Active scoped rule 5 beats group 20: 5% of net = 50, pending.
  const ruled = await marketerWithReferral(
    { slug: 'sweep-a', rate: 10, groupRate: 20, ruleRate: 5 });
  assert.equal(ruled.commission.amount, '50.00');
  assert.equal(ruled.commission.base_amount, '1000.00');
  assert.equal(ruled.commission.status, 'pending');
  st.grpMarketer = grp.id;
});

test('4: legacy paid commission is shown honestly with no invented payout reference', async () => {
  const legacy = (await pool.query(
    `INSERT INTO commission_records(tenant_id, ref, profile_id,
       base_amount, amount, currency, status)
     VALUES ($1,'COM-LEGACY1',$2,1000,100,'SAR','paid')
     RETURNING id`, [A.tenant.id, st.grpMarketer])).rows[0];
  const detail = await call(`/api/app/finance/commissions/${legacy.id}`,
    { cookie: A.cookie });
  assert.equal(detail.json.status, 'paid');
  assert.equal(detail.json.payout_ref, null);
  assert.equal(detail.json.legacy_paid_no_reference, true);
  const payouts = await call('/api/app/finance/payouts', { cookie: A.cookie });
  const row = (payouts.json.legacy_paid || [])
    .find((x) => x.id === Number(legacy.id));
  assert.ok(row, 'legacy paid listed on the payouts page data');
  assert.equal(row.payout_ref, null);
  assert.equal((await call(`/api/app/finance/commissions/${legacy.id}`,
    { cookie: B.cookie })).status, 404);
});

test('5: marketer column on leads and customers reads real tenant attribution', async () => {
  const cust = (await pool.query(
    `INSERT INTO customers(tenant_id, name, email, status)
     VALUES ($1,'عميل منسوب','attributed@example.com','active')
     RETURNING id`, [A.tenant.id])).rows[0];
  const lead = (await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name,
       customer_id) VALUES ($1,'SWEEP-LEAD-1','form','converted',
       'محتمل منسوب',$2) RETURNING id`, [A.tenant.id, cust.id])).rows[0];
  const sub = (await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, data,
       status, ref_code, source_path, lead_id)
     SELECT $1, id, 1, '{}'::jsonb, 'in_progress', 'SWEEP-SUB-ATTR',
       '/inquiry', $2 FROM forms WHERE key='orbit-inquiry' RETURNING id`,
    [A.tenant.id, lead.id])).rows[0];
  await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, submission_id,
       code, order_total, commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,'SWEEPATTR',0,10,0,'pending')`,
    [A.tenant.id, st.grpMarketer, sub.id]);
  const leads = await call('/api/app/leads?affiliate=yes', { cookie: A.cookie });
  assert.equal(leads.status, 200, JSON.stringify(leads.json));
  const row = (leads.json.items || leads.json.leads || [])
    .find((x) => Number(x.id) === Number(lead.id));
  assert.ok(row, 'attributed lead passes the affiliate filter');
  assert.ok(row.affiliate_name, 'marketer name present, not بدون مسوق');
  const detail = await call(`/api/app/leads/${lead.id}`, { cookie: A.cookie });
  assert.equal(detail.status, 200, JSON.stringify(detail.json));
  assert.ok(detail.json.referral && detail.json.referral.affiliate_name,
    'lead detail referral names the marketer');
  const customers = await call('/api/app/customers', { cookie: A.cookie });
  const crow = customers.json.items
    .find((x) => Number(x.id) === Number(cust.id));
  assert.ok(crow && crow.affiliate_name,
    'customer marketer column names the marketer, not —');
  const customersB = await call('/api/app/customers', { cookie: B.cookie });
  assert.ok(!customersB.json.items
    .some((x) => Number(x.id) === Number(cust.id)));
});

test('6: sender domain kind is named honestly (platform vs tenant vs other)', async () => {
  const EM = require('../src/modules/saas/emails-panel');
  const tenant = (await pool.query(
    'SELECT * FROM saas_tenants WHERE id=$1', [A.tenant.id])).rows[0];
  const platform = await EM.senderOf({ ...tenant, settings: {} });
  assert.ok(['platform', null].includes(platform.from_domain_kind));
  assert.equal(platform.sender_domain_note_ar, null);
  const own = await EM.senderOf({ ...tenant,
    custom_domain: 'shop-a.example.sa', domain_status: 'verified',
    settings: { email: { customer_from: 'منشأة أ <hello@shop-a.example.sa>' } } });
  assert.equal(own.from_domain_kind, 'tenant');
  assert.match(own.sender_domain_note_ar, /DKIM\/SPF/);
  const other = await EM.senderOf({ ...tenant,
    settings: { email: { customer_from: 'x <hello@random.example>' } } });
  assert.equal(other.from_domain_kind, 'other');
  assert.match(other.sender_domain_note_ar, /غير موثّق/);
});

test('7: analytics toolbar padding parity (subscriber.css cannot outrank admin.css)', () => {
  const css = fs.readFileSync(path.join(__dirname,
    '../../frontend/subscriber.css'), 'utf8');
  assert.match(css, /\.card\.raw\.an-toolbar\{padding:\.75rem 1rem\}/);
  assert.match(css,
    /@media \(max-width:860px\)\{\.card\.raw\.an-toolbar\{padding:\.7rem\}\}/);
  const admin = fs.readFileSync(path.join(__dirname,
    '../src/admin/public/admin.css'), 'utf8');
  assert.match(admin, /\.an-toolbar\{[^}]*padding:\.75rem 1rem/);
});

test('8: campaign funnel money is proven attribution only; ROI is the admin formula on net', async () => {
  const camp = await call('/api/app/campaigns', { method: 'POST',
    cookie: A.cookie, body: { slug: 'sweep-launch', name: 'إطلاق',
      status: 'active', cost_amount: 100, currency: 'SAR',
      page_ids: ['/sweep-a/products'] } });
  assert.ok([200, 201].includes(camp.status), JSON.stringify(camp.json));
  const campId = camp.json.id;
  const visitor = crypto.randomUUID();
  await pool.query('INSERT INTO visitors(id) VALUES ($1)', [visitor]);
  const visit = (await pool.query(
    `INSERT INTO visits(tenant_id, visitor_id, landing_path, utm_source,
       utm_campaign, ua) VALUES ($1,$2,'/sweep-a/products','google',
       'sweep-launch','Mozilla/5.0') RETURNING id`,
    [A.tenant.id, visitor])).rows[0];
  const lead = (await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name,
       visit_id, visitor_id) VALUES ($1,'SWEEP-CAMP-LEAD','form',
       'converted','عميل حملة',$2,$3) RETURNING id`,
    [A.tenant.id, visit.id, visitor])).rows[0];
  const mkOrder = async (ref, leadId, subtotal, total, path_) => {
    const sub = (await pool.query(
      `INSERT INTO form_submissions(tenant_id, form_id, form_version, data,
         status, ref_code, source_path, lead_id)
       SELECT $1, id, 1, '{}'::jsonb, 'in_progress', $2, $3, $4
         FROM forms WHERE key='orbit-inquiry' RETURNING id`,
      [A.tenant.id, ref, path_, leadId])).rows[0];
    await pool.query(
      `INSERT INTO orbit_orders(tenant_id, submission_id, subtotal,
         vat_amount, total, paid_at) VALUES ($1,$2,$3,$4,$5,now())`,
      [A.tenant.id, sub.id, subtotal, total - subtotal, total]);
    return sub.id;
  };
  // Attributed: subtotal 1000 / total 1150. Unattributed: 5000/5750.
  await mkOrder('SWEEP-ORD-CAMP', lead.id, 1000, 1150, '/sweep-a/products');
  const otherLead = (await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name)
     VALUES ($1,'SWEEP-OTHER-LEAD','form','converted','عميل آخر')
     RETURNING id`, [A.tenant.id])).rows[0];
  await mkOrder('SWEEP-ORD-OTHER', otherLead.id, 5000, 5750, '/sweep-a/');
  const fun = await call(`/api/app/analytics/funnel?campaign=${campId}`,
    { cookie: A.cookie });
  assert.equal(fun.status, 200, JSON.stringify(fun.json));
  const money = fun.json.money[0];
  assert.equal(Number(money.collected), 1150,
    'only the campaign-attributed collected order counts');
  assert.equal(Number(money.net_collected), 1000);
  assert.equal(fun.json.roi.net_revenue, '1000');
  // (1000 net − 0 commissions − 100 cost) / 100 = 900%
  assert.equal(fun.json.roi.roi_percent, 900);
  const foreign = await call(`/api/app/analytics/funnel?campaign=${campId}`,
    { cookie: B.cookie });
  assert.equal(foreign.status, 404, 'foreign campaign 404');
});
