'use strict';
/* Finance panel parity DB suite (2026-12-29): the tenant finance pages
 * (summary, invoices & accounting entries, payments, commissions,
 * payouts/withdrawals, commission rules in settings) run the super-admin
 * finance engine tenant-scoped. A manual payment starts pending and
 * earns nothing until confirmed collected; commission only on confirmed
 * collected money with a frozen rule snapshot and append-only ledger;
 * hold/release, adjust and reverse carry reasons; a withdrawal reserves
 * payable commissions, is approved, then the bank transfer is recorded
 * with reference and date (the panel never claims it moved money); Tap
 * links issue from the tenant's own keys and unconfigured Tap refuses
 * clearly. Foreign ids answer 404 on every endpoint; locked modules
 * answer 403 upgrade_required; platform admin reads platform money
 * only. Isolated throwaway PostgreSQL; Tap is a local fake, mail is
 * stubbed — no live payment or mail ever leaves. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');

let pool, server, base, A, B, tapServer;
const charges = new Map();
let seq = 0;
const PW = 'tenant-pass-1234';
const IBAN = 'SA0380000000608010167519';
const TEST_SK = 'sk_test_' + 'a'.repeat(24);
const LIVE_SK = 'sk_live_' + 'b'.repeat(24);

async function call(p, { method = 'GET', cookie, body, headers } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json',
      ...(cookie ? { cookie } : {}), ...(headers || {}) },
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
const fin = (t, method, p, body) =>
  call(`/api/app/finance${p}`, { method, cookie: t.cookie, body });
function hashFor(c, sk) {
  const s = `x_id${c.id}x_amount${Number(c.amount).toFixed(2)}x_currency${c.currency}x_gateway_reference${c.reference.gateway}x_payment_reference${c.reference.payment}x_status${c.status}x_created${c.transaction.created}`;
  return crypto.createHmac('sha256', sk).update(s).digest('hex');
}

let custA, leadA, subA, profA, profB, prodA, campA, groupA;

test.before(async () => {
  tapServer = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => { raw += d; }); req.on('end', () => {
      const auth = req.headers.authorization || '';
      if (!/^Bearer sk_(test|live)_/.test(auth)) {
        res.writeHead(401);
        return res.end('{"errors":[{"code":"1","description":"auth"}]}');
      }
      if (req.method === 'POST' && req.url === '/v2/charges') {
        const b = JSON.parse(raw);
        const id = `chg_FIN${String(++seq).padStart(8, '0')}`;
        const c = { id, live_mode: auth.includes('sk_live_'),
          status: 'INITIATED', amount: b.amount, currency: b.currency,
          reference: { gateway: '', payment: `P${seq}`, ...b.reference },
          transaction: { created: String(1765500000000 + seq),
            url: `https://checkout.tap.test/${id}` },
          customer: b.customer, redirect: b.redirect, post: b.post };
        charges.set(id, c);
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(c));
      }
      const m = /^\/v2\/charges\/(chg_\w+)$/.exec(req.url);
      if (req.method === 'GET' && m && charges.has(m[1])) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(charges.get(m[1])));
      }
      res.writeHead(404); res.end('{}');
    });
  }).listen(0);
  process.env.TAP_API_BASE = `http://127.0.0.1:${tapServer.address().port}/v2`;
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  require('../src/services/mailer').send = async () => ({ ok: true });
  server = require('../src/app').listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('fin-a');
  B = await register('fin-b');
  for (const t of [A, B]) {
    for (const mod of ['finance', 'affiliate']) {
      await pool.query(
        `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
         VALUES ($1,$2,true)
         ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=true`,
        [t.tenant.id, mod]);
    }
  }
  custA = Number((await pool.query(
    `INSERT INTO customers(tenant_id, name, email, phone)
     VALUES ($1,'عميل أ','cust-a@example.com','0551234567') RETURNING id`,
    [A.tenant.id])).rows[0].id);
  leadA = Number((await pool.query(
    `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name, email,
       customer_id, created_by)
     VALUES ($1,'ORB-L-FIN001','manual','qualified','عميل أ',
       'cust-a@example.com',$2,'test') RETURNING id`,
    [A.tenant.id, custA])).rows[0].id);
  const form = (await pool.query(
    "SELECT id FROM forms WHERE key='orbit-inquiry'")).rows[0];
  subA = Number((await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, data,
       status, ref_code, lead_id, source_path)
     VALUES ($1,$2,1,$3,'in_progress','ORB-R-FIN001',$4,'/inquiry')
     RETURNING id`,
    [A.tenant.id, form.id,
     { name: 'عميل أ', email: 'cust-a@example.com' }, leadA])).rows[0].id);
  profA = Number((await pool.query(
    `INSERT INTO affiliate_profiles(tenant_id, display_name, status)
     VALUES ($1,'مسوق أ','active') RETURNING id`, [A.tenant.id])).rows[0].id);
  profB = Number((await pool.query(
    `INSERT INTO affiliate_profiles(tenant_id, display_name, status)
     VALUES ($1,'مسوق ب','active') RETURNING id`, [B.tenant.id])).rows[0].id);
  await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, submission_id,
       code, order_total, commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,'FINA',0,10,0,'pending')`,
    [A.tenant.id, profA, subA]);
  prodA = Number((await pool.query(
    `INSERT INTO orbit_products(tenant_id, slug, name_ar, price_amount,
       currency, status) VALUES ($1,'fin-prod','منتج أ',1000,'SAR','published')
     RETURNING id`, [A.tenant.id])).rows[0].id);
  campA = Number((await pool.query(
    `INSERT INTO campaigns(tenant_id, slug, name, status)
     VALUES ($1,'fin-camp','حملة أ','active') RETURNING id`,
    [A.tenant.id])).rows[0].id);
  groupA = Number((await pool.query(
    `INSERT INTO affiliate_groups(tenant_id, key, name)
     VALUES ($1,'fin-group','مجموعة أ') RETURNING id`,
    [A.tenant.id])).rows[0].id);
  await pool.query(
    'INSERT INTO affiliate_group_members(group_id, profile_id) VALUES ($1,$2)',
    [groupA, profA]);
});
test.after(async () => {
  if (server) server.close();
  if (tapServer) tapServer.close();
  if (pool) await pool.end();
  await H.dropDb();
});

let invId, payId, comId, ruleId;

test('invoice: issued -> partially paid -> paid, entries, void rules', async () => {
  const inv = await fin(A, 'POST', '/invoices',
    { customer_id: custA, subtotal: 1000, number: 'FIN-1' });
  assert.equal(inv.status, 200, JSON.stringify(inv.json));
  invId = inv.json.id;
  assert.equal(inv.json.status, 'issued');
  assert.equal(inv.json.total, '1150.00');
  assert.ok(inv.json.opportunity_id, 'customer invoice auto-links opportunity');
  const entries = await fin(A, 'GET', '/accounting-entries');
  assert.ok(entries.json.items.some((e) => e.entry_type === 'invoice_issued'));
  assert.ok(entries.json.items.some((e) => e.entry_type === 'vat_output'));

  const p1 = await fin(A, 'POST', `/invoices/${invId}/payments`,
    { amount: 500, confirm: true, external_reference: 'TRX-1' });
  assert.equal(p1.status, 200, JSON.stringify(p1.json));
  assert.equal(p1.json.invoice.status, 'partially_paid');
  assert.equal(p1.json.payment.status, 'confirmed');
  const p2 = await fin(A, 'POST', `/invoices/${invId}/payments`,
    { amount: 650, confirm: true, external_reference: 'TRX-2' });
  assert.equal(p2.json.invoice.status, 'paid');
  const over = await fin(A, 'POST', `/invoices/${invId}/payments`,
    { amount: 10, confirm: true });
  assert.equal(over.status, 422, 'overpayment refused');
  const voidPaid = await fin(A, 'POST', `/invoices/${invId}/void`,
    { reason: 'خطأ' });
  assert.equal(voidPaid.status, 409, 'collected invoice cannot void');

  const inv2 = await fin(A, 'POST', '/invoices',
    { customer_id: custA, subtotal: 100 });
  const voided = await fin(A, 'POST', `/invoices/${inv2.json.id}/void`,
    { reason: 'أُلغيت بطلب العميل' });
  assert.equal(voided.status, 200, JSON.stringify(voided.json));
  assert.equal(voided.json.status, 'void');
  assert.equal(voided.json.void_reason, 'أُلغيت بطلب العميل');
});

test('manual payment: pending earns nothing; confirm with rule earns', async () => {
  // No rule yet: confirm -> commission under_review with no amount.
  const pay = await fin(A, 'POST', '/payments', {
    customer_id: custA, lead_id: leadA, amount: '1150.00',
    tax_amount: '150.00', method: 'bank_transfer',
    external_reference: 'MAN-1' });
  assert.equal(pay.status, 200, JSON.stringify(pay.json));
  payId = pay.json.id;
  assert.equal(pay.json.status, 'pending');
  let coms = await fin(A, 'GET', '/commissions');
  assert.equal(coms.json.items.length, 0, 'pending payment earns nothing');

  const conf = await fin(A, 'POST', `/payments/${payId}/confirm`, {});
  assert.equal(conf.status, 200, JSON.stringify(conf.json));
  coms = await fin(A, 'GET', '/commissions');
  assert.equal(coms.json.items.length, 1);
  comId = coms.json.items[0].id;
  assert.equal(coms.json.items[0].status, 'under_review');
  assert.equal(coms.json.items[0].amount, null, 'no rule, no invented amount');

  // Multiple scoped rules: general 5%, group 8%, marketer 10% (wins).
  const mk = async (body) => {
    const r = await fin(A, 'POST', '/commission-rules', body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const on = await fin(A, 'POST',
      `/commission-rules/${r.json.id}/status`, { status: 'active' });
    assert.equal(on.status, 200, JSON.stringify(on.json));
    return r.json.id;
  };
  await mk({ name: 'عامة', kind: 'percentage', rate: 5, holding_days: 0,
    effective_from: '2020-01-01' });
  await mk({ name: 'مجموعة', kind: 'percentage', rate: 8, group_id: groupA,
    holding_days: 0, effective_from: '2020-01-01' });
  await mk({ name: 'منتج', kind: 'percentage', rate: 7, product_id: prodA,
    holding_days: 0, effective_from: '2020-01-01' });
  await mk({ name: 'حملة', kind: 'percentage', rate: 6, campaign_id: campA,
    holding_days: 0, effective_from: '2020-01-01' });
  ruleId = await mk({ name: 'مسوق أ', kind: 'percentage', rate: 10,
    profile_id: profA, holding_days: 0, effective_from: '2020-01-01' });
  const rules = await fin(A, 'GET', '/commission-rules');
  assert.equal(rules.json.items.length, 5, 'multiple scoped rules coexist');

  const recalc = await fin(A, 'POST', `/commissions/${comId}/recalculate`, {});
  assert.equal(recalc.status, 200, JSON.stringify(recalc.json));
  assert.equal(recalc.json.amount, '100.00', '10% of net 1000, marketer rule wins');
  assert.equal(Number(recalc.json.rule_snapshot.rate), 10);
  assert.ok(recalc.json.ledger.some((l) => l.entry_type === 'earned'));

  // Active rule terms are immutable except until/note.
  const edit = await fin(A, 'PATCH', `/commission-rules/${ruleId}`,
    { rate: 99 });
  assert.equal(edit.status, 409, 'active rule terms immutable');
  const note = await fin(A, 'PATCH', `/commission-rules/${ruleId}`,
    { public_note: 'ملاحظة' });
  assert.equal(note.status, 200, JSON.stringify(note.json));
  assert.equal(Number(note.json.rate), 10, 'active rate unchanged');
});

test('commission workflow: approve, hold blocks payout, adjust, release', async () => {
  const appr = await fin(A, 'POST', `/commissions/${comId}/approve`, {});
  assert.equal(appr.status, 200, JSON.stringify(appr.json));
  assert.ok(['approved', 'payable'].includes(appr.json.status));

  const hold = await fin(A, 'POST', `/commissions/${comId}/hold`,
    { reason: 'مراجعة' });
  assert.equal(hold.status, 200, JSON.stringify(hold.json));
  assert.ok(hold.json.payout_hold && hold.json.payout_hold.held);
  const payout = await fin(A, 'POST', '/payouts', {
    commission_ids: [comId], reference: 'BANK-1' });
  assert.notEqual(payout.status, 200, 'held commission cannot be paid');

  const adj = await fin(A, 'POST', `/commissions/${comId}/adjust`,
    { delta: '-10', reason: 'تصحيح' });
  assert.equal(adj.status, 200, JSON.stringify(adj.json));
  assert.equal(adj.json.amount, '90.00');
  assert.ok(adj.json.ledger.some((l) => l.entry_type === 'adjusted'));

  const rel = await fin(A, 'POST', `/commissions/${comId}/release`,
    { reason: 'انتهت المراجعة' });
  assert.equal(rel.status, 200, JSON.stringify(rel.json));
  assert.ok(!(rel.json.payout_hold && rel.json.payout_hold.held));
});

test('withdrawal: details, create, approve, pay with bank reference/date', async () => {
  // Minimum withdrawal default may block 90; set tenant finance settings.
  const set = await fin(A, 'PUT', '/settings', { min_withdrawal: '10' });
  assert.equal(set.status, 200, JSON.stringify(set.json));

  const noDetails = await fin(A, 'POST', `/affiliates/${profA}/withdrawals`,
    { reason: 'طلب المسوق' });
  assert.equal(noDetails.status, 422, 'bank details required first');

  const details = await fin(A, 'PUT', `/affiliates/${profA}/payout-details`,
    { beneficiary_name: 'مسوق أ', bank_name: 'مصرف الراجحي', iban: IBAN });
  assert.equal(details.status, 200, JSON.stringify(details.json));
  assert.equal(details.json.payout_details.iban_last4, '7519');
  assert.ok(!JSON.stringify(details.json).includes(IBAN),
    'full IBAN never returned in list shape');

  const wd = await fin(A, 'POST', `/affiliates/${profA}/withdrawals`,
    { reason: 'طلب المسوق' });
  assert.equal(wd.status, 200, JSON.stringify(wd.json));
  assert.equal(wd.json.status, 'pending');
  assert.equal(wd.json.amount, '90.00');
  const wdId = wd.json.id;

  const payEarly = await fin(A, 'POST', `/withdrawals/${wdId}/pay`,
    { reference: 'BANK-9' });
  assert.equal(payEarly.status, 409, 'approve before pay');
  const appr = await fin(A, 'POST', `/withdrawals/${wdId}/approve`, {});
  assert.equal(appr.status, 200, JSON.stringify(appr.json));
  const noRef = await fin(A, 'POST', `/withdrawals/${wdId}/pay`, {});
  assert.equal(noRef.status, 400, 'bank reference required');
  const paid = await fin(A, 'POST', `/withdrawals/${wdId}/pay`,
    { reference: 'BANK-9', paid_at: '2026-12-29' });
  assert.equal(paid.status, 200, JSON.stringify(paid.json));
  assert.equal(paid.json.status, 'paid');
  assert.equal(paid.json.payout_reference, 'BANK-9');
  assert.equal(paid.json.paid_at, '2026-12-29');

  const com = await fin(A, 'GET', `/commissions/${comId}`);
  assert.equal(com.json.status, 'paid');
  assert.ok(com.json.ledger.some((l) => l.entry_type === 'paid'));
  const payouts = await fin(A, 'GET', '/payouts');
  assert.ok(payouts.json.items.some((p) => p.reference === 'BANK-9'));
  const st = await fin(A, 'GET', '/affiliate-statements');
  assert.ok(st.json.marketers.some((m) => m.affiliate_id === profA));
});

test('refund and reverse reduce commission with audit history', async () => {
  const pay = await fin(A, 'POST', '/payments', {
    customer_id: custA, lead_id: leadA, amount: '575.00',
    tax_amount: '75.00', method: 'bank_transfer',
    external_reference: 'MAN-2' });
  const conf2 = await fin(A, 'POST', `/payments/${pay.json.id}/confirm`, {});
  assert.equal(conf2.status, 200, JSON.stringify(conf2.json));
  let coms = await fin(A, 'GET', '/commissions');
  const c2 = coms.json.items.find((c) => c.payment_id === pay.json.id);
  assert.ok(c2, 'commission on second confirmed payment: ' + JSON.stringify(coms.json.items.map(c=>[c.id,c.payment_id,c.status,c.amount])));
  assert.equal(c2.amount, '50.00');

  const refund = await fin(A, 'POST', `/payments/${pay.json.id}/refund`,
    { amount: '287.50', reason: 'استرداد جزئي', external_reference: 'RF-1' });
  assert.equal(refund.status, 200, JSON.stringify(refund.json));
  const after = await fin(A, 'GET', `/commissions/${c2.id}`);
  assert.equal(after.json.amount, '25.00', 'commission reduced by refund share');

  const rev = await fin(A, 'POST', `/commissions/${c2.id}/reverse`,
    { reason: 'إلغاء الاتفاق' });
  assert.equal(rev.status, 200, JSON.stringify(rev.json));
  assert.equal(rev.json.status, 'reversed');
  const detail = await fin(A, 'GET', `/payments/${pay.json.id}`);
  assert.ok(detail.json.history.length >= 3, 'audit history recorded');
  assert.ok(detail.json.refunds.length >= 1);
});

test('Tap: unconfigured refuses; tenant keys issue link; webhook confirms live only', async () => {
  const pay = await fin(A, 'POST', '/payments', {
    customer_id: custA, amount: '230.00', tax_amount: '30.00',
    method: 'payment_gateway' });
  const refused = await fin(A, 'POST', `/payments/${pay.json.id}/tap-charge`, {});
  assert.equal(refused.status, 409, JSON.stringify(refused.json));
  assert.equal(refused.json.code, 'tap_not_configured');
  const detail = await fin(A, 'GET', `/payments/${pay.json.id}`);
  assert.equal(detail.json.tap.ready, false);

  const save = await fin(A, 'PUT', '/tap', { enabled: true, mode: 'test',
    test: { public_key: 'pk_test_' + 'c'.repeat(24), secret_key: TEST_SK },
    live: { public_key: 'pk_live_' + 'd'.repeat(24), secret_key: LIVE_SK } });
  assert.equal(save.status, 200, JSON.stringify(save.json));
  assert.ok(!JSON.stringify(save.json).includes(TEST_SK), 'secret never returned');

  const link = await fin(A, 'POST', `/payments/${pay.json.id}/tap-charge`, {});
  assert.equal(link.status, 200, JSON.stringify(link.json));
  assert.equal(link.json.mode, 'test');
  const c = charges.get(link.json.charge_id);
  assert.match(c.post.url, /\/api\/orbit\/payments\/webhooks\/tap$/);
  c.status = 'CAPTURED';
  let w = await call('/api/orbit/payments/webhooks/tap', { method: 'POST',
    headers: { hashstring: hashFor(c, TEST_SK) }, body: c });
  assert.equal(w.status, 200, JSON.stringify(w.json));
  assert.equal(w.json.outcome, 'test_captured');
  let p = await fin(A, 'GET', `/payments/${pay.json.id}`);
  assert.equal(p.json.status, 'pending', 'test mode never confirms');

  await fin(A, 'PUT', '/tap', { mode: 'live' });
  const pay2 = await fin(A, 'POST', '/payments', {
    customer_id: custA, amount: '230.00', tax_amount: '30.00',
    method: 'payment_gateway' });
  const link2 = await fin(A, 'POST', `/payments/${pay2.json.id}/tap-charge`, {});
  assert.equal(link2.json.mode, 'live');
  const c2 = charges.get(link2.json.charge_id);
  c2.status = 'CAPTURED';
  w = await call('/api/orbit/payments/webhooks/tap', { method: 'POST',
    headers: { hashstring: hashFor(c2, LIVE_SK) }, body: c2 });
  assert.equal(w.json.outcome, 'confirmed', JSON.stringify(w.json));
  p = await fin(A, 'GET', `/payments/${pay2.json.id}`);
  assert.equal(p.json.status, 'confirmed');
  assert.equal(p.json.provider, 'tap');
});

test('order commission: program fallback payable; rule path pending', async () => {
  const FN = require('../src/modules/finance/service');
  const { tx } = require('../src/db/pool');
  // Tenant B: no scoped rule -> program rate frozen, payable directly.
  const subB = Number((await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, data,
       status, ref_code, source_path)
     SELECT $1, id, 1, '{"name":"ب"}'::jsonb, 'in_progress',
       'ORB-R-FINB01', '/inquiry' FROM forms WHERE key='orbit-inquiry'
     RETURNING id`, [B.tenant.id])).rows[0].id);
  const trB = (await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, submission_id,
       code, order_total, commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,'FINB',1150,10,115,'approved') RETURNING *`,
    [B.tenant.id, profB, subB])).rows[0];
  const out = await tx((db) => FN.createOrderCommission(db, {
    tenantId: B.tenant.id, referral: trB,
    order: { total: '1150.00', subtotal: '1000.00', currency: 'SAR',
      invoice_ref: 'ORB-INV-TEST1' } }));
  assert.ok(out.commission);
  const comsB = await fin(B, 'GET', '/commissions');
  const oc = comsB.json.items.find((c) => c.id === out.commission);
  assert.equal(oc.status, 'payable');
  // Final sweep: one net base in every branch (admin base) — 10% of the
  // 1000 subtotal, not of the 1150 gross total.
  assert.equal(oc.amount, '100.00');
  assert.equal(oc.base_amount, '1000.00');
  const ocDetail = await fin(B, 'GET', `/commissions/${oc.id}`);
  assert.equal(ocDetail.json.rule_snapshot.source, 'tenant_program_rate');
  // Idempotent replay.
  const again = await tx((db) => FN.createOrderCommission(db, {
    tenantId: B.tenant.id, referral: trB,
    order: { total: '1150.00', subtotal: '1000.00', currency: 'SAR' } }));
  assert.equal(again.commission, out.commission);
  assert.equal(again.replay, true);
});

test('isolation: foreign ids 404 everywhere; lists tenant-only', async () => {
  const paths = [
    `/invoices/${invId}`, `/payments/${payId}`, `/commissions/${comId}`,
    `/affiliates/${profA}/finance`,
  ];
  for (const p of paths) {
    const r = await fin(B, 'GET', p);
    assert.equal(r.status, 404, `${p} foreign -> ${r.status}`);
  }
  const wd = await fin(A, 'GET', '/withdrawals');
  const wdId = wd.json.items[0].id;
  assert.equal((await fin(B, 'GET', `/withdrawals/${wdId}`)).status, 404);
  assert.equal((await fin(B, 'POST', `/withdrawals/${wdId}/approve`, {})).status, 404);
  assert.equal((await fin(B, 'POST', `/commissions/${comId}/approve`, {})).status, 404);
  assert.equal((await fin(B, 'POST', `/payments/${payId}/confirm`, {})).status, 404);
  assert.equal((await fin(B, 'POST', `/invoices/${invId}/void`,
    { reason: 'x' })).status, 404);
  assert.equal((await fin(B, 'PATCH', `/commission-rules/${ruleId}`,
    { public_note: 'x' })).status, 404);
  assert.equal((await fin(B, 'POST', `/affiliates/${profA}/withdrawals`,
    { reason: 'x' })).status, 404);
  const listB = await fin(B, 'GET', '/invoices');
  assert.ok(!listB.json.items.some((i) => i.id === invId));
  const sumB = await fin(B, 'GET', '');
  assert.equal(sumB.status, 200);
  assert.ok(sumB.json.overview);
});

test('locked module: 403 upgrade_required', async () => {
  await pool.query(
    `UPDATE saas_entitlement_overrides SET enabled=false
      WHERE tenant_id=$1 AND module='finance'`, [B.tenant.id]);
  const r = await fin(B, 'GET', '/invoices');
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'upgrade_required');
  await pool.query(
    `UPDATE saas_entitlement_overrides SET enabled=true
      WHERE tenant_id=$1 AND module='finance'`, [B.tenant.id]);
});

test('platform admin reads platform money only', async () => {
  const users = require('../src/core/users');
  await users.createUser({ email: 'fin-owner@nx.test', full_name: 'Owner',
    password: 'owner-pass-123', roles: ['super_admin'] });
  await pool.query("UPDATE users SET status='active' WHERE email='fin-owner@nx.test'");
  const login = await call('/api/hub/auth/login', { method: 'POST',
    body: { email: 'fin-owner@nx.test', password: 'owner-pass-123' } });
  const cookie = (login.setCookie || '').split(';')[0];
  const invs = await call('/api/hub/invoices', { cookie });
  assert.equal(invs.status, 200, JSON.stringify(invs.json));
  assert.ok(!invs.json.items.some((i) => i.id === invId),
    'tenant invoice invisible to platform admin');
  const pays = await call('/api/hub/payments', { cookie });
  assert.ok(!pays.json.items.some((p) => p.id === payId));
  const coms = await call('/api/hub/commissions', { cookie });
  assert.ok(!coms.json.items.some((c) => c.id === comId));
});
