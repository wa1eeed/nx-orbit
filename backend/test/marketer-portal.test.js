'use strict';
/* Tenant marketer portal DB suite (2026-12-30, migration 096): a tenant's
 * marketer signs in to their own business only and sees their link,
 * referrals, commissions and payout state — no customer identity, no
 * other marketer, no other business (foreign ids/tenants answer 404).
 * Approval/suspension stay with the tenant; suspension kills sessions at
 * once; failed logins lock; TOTP two-factor mirrors tenant accounts;
 * commission money appears only from confirmed collected payments.
 * Isolated throwaway PostgreSQL; mail/payment/external services stubbed
 * by the harness (RESEND_API_KEY blanked, no Tap keys). */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

let pool, server, base, A, B;
const PW = 'tenant-pass-1234';
const MPW = 'marketer-pass-99';
const IBAN = 'SA0380000000608010167519';
const state = {};

async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method, redirect: 'manual',
    headers: { 'content-type': 'application/json',
      ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* html */ }
  return { status: r.status, json, text,
    setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (setCookie, name) => {
  const m = new RegExp(`${name}=([^;]+)`).exec(setCookie || '');
  return m ? `${name}=${m[1]}` : null;
};
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`,
    password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie, 'orbit_tenant'),
    tenant: r.json.tenant, slug };
}
const override = (tenantId, module, enabled) => pool.query(
  `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
   VALUES ($1,$2,$3)
   ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=$3`,
  [tenantId, module, enabled]);
async function openProgram(t) {
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled, limits)
     VALUES ($1,'affiliate',true,'{"affiliate_partners":null}'::jsonb)
     ON CONFLICT (tenant_id, module) DO UPDATE
       SET enabled=true, limits='{"affiliate_partners":null}'::jsonb`,
    [t.tenant.id]);
  await override(t.tenant.id, 'finance', true);
  const put = await call('/api/app/affiliate-program', { method: 'PUT',
    cookie: t.cookie, body: { enabled: true, default_rate: 15 } });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  const terms = await call('/api/app/affiliate-program/terms', { method: 'POST',
    cookie: t.cookie, body: { version: '1', lang_ar: 'شروط تجريبية',
      lang_en: 'Demo terms' } });
  assert.equal(terms.status, 200, JSON.stringify(terms.json));
}
async function apply(t, email, name) {
  return call(`/api/orbit/affiliate/apply?tenant=${t.slug}`, { method: 'POST',
    body: { full_name: name, email, phone: '0550000000',
      account_type: 'individual', channels: ['social_media'],
      accept_terms: true, password: MPW } });
}
const portalLogin = (t, email, password = MPW) =>
  call(`/api/orbit/marketer/login?tenant=${t.slug}`,
    { method: 'POST', body: { email, password } });

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('portal-a');
  B = await register('portal-b');
  await openProgram(A);
  await openProgram(B);
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('apply with portal password, blocked before approval, tenant approves, marketer signs in to own data only', async () => {
  const applied = await apply(A, 'marketer-a@example.com', 'مسوق أ');
  assert.equal(applied.status, 201, JSON.stringify(applied.json));
  state.profileA = applied.json.id;
  // Password is hashed at rest, never stored or returned in plain text.
  const acc = (await pool.query(
    'SELECT * FROM tenant_marketer_accounts WHERE profile_id=$1',
    [state.profileA])).rows[0];
  assert.ok(acc.password_hash.startsWith('$2'), 'bcrypt hash');
  assert.ok(!acc.password_hash.includes(MPW));
  // Pending approval: correct password still cannot sign in.
  const early = await portalLogin(A, 'marketer-a@example.com');
  assert.equal(early.status, 403, JSON.stringify(early.json));
  assert.equal(early.json.code, 'marketer_not_active');
  // Wrong password is a generic 401 (no status leak).
  const wrong = await portalLogin(A, 'marketer-a@example.com', 'wrong-pass-123');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.code, 'bad_credentials');
  // Tenant approves from its panel; code is issued as before.
  const active = await call(`/api/app/affiliates/${state.profileA}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'active' } });
  assert.equal(active.status, 200, JSON.stringify(active.json));
  state.codeA = active.json.code;
  assert.ok(state.codeA);
  assert.equal(active.json.portal.account.email, 'marketer-a@example.com');
  assert.equal(active.json.portal.account.has_password, true);
  const login = await portalLogin(A, 'marketer-a@example.com');
  assert.equal(login.status, 200, JSON.stringify(login.json));
  state.cookieA = cookieOf(login.setCookie, 'orbit_marketer');
  assert.ok(state.cookieA);
  assert.match(login.setCookie, /HttpOnly/i);
  assert.match(login.setCookie, /SameSite=Strict/i);
  assert.equal(login.json.marketer.code, state.codeA);
  assert.ok(login.json.marketer.link.includes(`ref=${state.codeA}`));
  assert.equal(login.json.business.slug, 'portal-a');
  assert.deepEqual(login.json.referrals, []);
  // The portal page itself serves for this tenant, 404s for unknown.
  const page = await call('/portal-a/affiliate/portal');
  assert.equal(page.status, 200);
  assert.match(page.text, /بوابة المسوق/);
  const noPage = await call('/no-such-biz/affiliate/portal');
  assert.equal(noPage.status, 404);
  const noAuth = await call('/api/orbit/marketer/me?tenant=portal-a');
  assert.equal(noAuth.status, 401);
});

test('isolation: other business, other marketer and foreign ids answer 404; no customer identity leaks', async () => {
  // Second marketer in A and a marketer in B, both approved.
  const applied2 = await apply(A, 'marketer-a2@example.com', 'مسوق أ٢');
  state.profileA2 = applied2.json.id;
  await call(`/api/app/affiliates/${state.profileA2}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'active' } });
  const appliedB = await apply(B, 'marketer-b@example.com', 'مسوق ب');
  state.profileB = appliedB.json.id;
  await call(`/api/app/affiliates/${state.profileB}/status`,
    { method: 'POST', cookie: B.cookie, body: { status: 'active' } });
  const loginB = await portalLogin(B, 'marketer-b@example.com');
  assert.equal(loginB.status, 200, JSON.stringify(loginB.json));
  state.cookieB = cookieOf(loginB.setCookie, 'orbit_marketer');

  // Referral + confirmed commission for marketer A only, with customer
  // identity in the submission that must never reach the portal.
  const form = (await pool.query(
    `INSERT INTO forms(tenant_id, key, name, status)
     VALUES ($1,'portal-form','نموذج','active') RETURNING id`,
    [A.tenant.id])).rows[0];
  const sub = (await pool.query(
    `INSERT INTO form_submissions(tenant_id, form_id, form_version, ref_code,
       source_path, data)
     VALUES ($1,$2,1,'PORTAL-SUB-1','/portal-a/',$3) RETURNING id`,
    [A.tenant.id, form.id, JSON.stringify({ name: 'عميل سري',
      email: 'secret-customer@example.com', phone: '0551111111',
      interest: 'خدمة تجريبية' })])).rows[0];
  const ref = (await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, submission_id,
       code, order_total, commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,$4,1000,15,150,'approved') RETURNING id`,
    [A.tenant.id, state.profileA, sub.id, state.codeA])).rows[0];
  state.referralA = ref.id;
  const com = (await pool.query(
    `INSERT INTO commission_records(tenant_id, ref, profile_id,
       tenant_referral_id, base_amount, amount, currency, status,
       rule_snapshot, approved_at)
     VALUES ($1,'COM-PORTAL1',$2,$3,869.57,130.43,'SAR','payable',$4,now())
     RETURNING id`,
    [A.tenant.id, state.profileA, ref.id,
      JSON.stringify({ kind: 'percentage', rate: 15 })])).rows[0];
  state.commissionA = com.id;
  await pool.query(
    `INSERT INTO commission_ledger(tenant_id, profile_id, commission_id,
       entry_type, payable_delta, currency, actor_label)
     VALUES ($1,$2,$3,'payable',130.43,'SAR','test')`,
    [A.tenant.id, state.profileA, com.id]);

  const me = await call('/api/orbit/marketer/me?tenant=portal-a',
    { cookie: state.cookieA });
  assert.equal(me.status, 200, JSON.stringify(me.json));
  assert.equal(me.json.referrals.length, 1);
  assert.equal(me.json.referrals[0].interest, 'خدمة تجريبية');
  assert.equal(me.json.commissions.length, 1);
  assert.equal(Number(me.json.wallet.earnings.available), 130.43);
  const raw = JSON.stringify(me.json);
  assert.ok(!raw.includes('عميل سري'), 'customer name must not leak');
  assert.ok(!raw.includes('secret-customer@example.com'));
  assert.ok(!raw.includes('0551111111'));
  assert.ok(!raw.includes('marketer-a2@example.com'), 'other marketer hidden');
  assert.ok(!raw.includes('marketer-b@example.com'));

  // Signed in to A, naming B: 404 everywhere.
  for (const p of ['me', 'referrals', 'commissions', 'wallet']) {
    const r = await call(`/api/orbit/marketer/${p}?tenant=portal-b`,
      { cookie: state.cookieA });
    assert.equal(r.status, 404, `${p} cross-tenant`);
  }
  // B's marketer sees none of A's money.
  const meB = await call('/api/orbit/marketer/me?tenant=portal-b',
    { cookie: state.cookieB });
  assert.equal(meB.json.referrals.length, 0);
  assert.equal(meB.json.commissions.length, 0);
  // Foreign commission id in a withdrawal: 404, not 403.
  const foreign = await call('/api/orbit/marketer/withdrawals?tenant=portal-b',
    { method: 'POST', cookie: state.cookieB,
      body: { commission_ids: [state.commissionA] } });
  assert.equal(foreign.status, 404, JSON.stringify(foreign.json));
  // Tenant panel: B cannot read or manage A's marketer portal account.
  const foreignPanel = await call(
    `/api/app/affiliates/${state.profileA}/portal`, { cookie: B.cookie });
  assert.equal(foreignPanel.status, 404);
  const foreignLink = await call(
    `/api/app/affiliates/${state.profileA}/portal/link`,
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(foreignLink.status, 404);
  // Platform admin reads platform marketers only (A's marketer is foreign).
  const actor = { type: 'user', id: '1', label: 'admin@test', channel: 'admin',
    roles: ['super_admin'], permissions: new Set(['*']) };
  const AF = require('../src/modules/affiliates/service');
  const affs = await AF.listAffiliates(actor, {});
  assert.ok(!affs.items.some(a => a.id === Number(state.profileA)),
    'platform admin must not list tenant marketers');
  await assert.rejects(() => AF.getAffiliate(actor, state.profileA),
    (e) => e.status === 404);
});

test('commission only on confirmed collected payment: pending referral pays nothing and cannot be marked paid', async () => {
  const ref = (await pool.query(
    `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, code,
       order_total, commission_rate, commission_amount, status)
     VALUES ($1,$2,$3,2000,15,300,'pending') RETURNING id`,
    [A.tenant.id, state.profileA, state.codeA])).rows[0];
  const review = await call(`/api/app/referrals/${ref.id}/review`,
    { method: 'POST', cookie: A.cookie,
      body: { status: 'paid', reason: 'محاولة' } });
  assert.equal(review.status, 409, JSON.stringify(review.json));
  const me = await call('/api/orbit/marketer/me?tenant=portal-a',
    { cookie: state.cookieA });
  // Still only the confirmed 130.43 available; the pending 300 is not money.
  assert.equal(Number(me.json.wallet.earnings.available), 130.43);
  assert.equal(me.json.commissions.length, 1);
  const pendingRef = me.json.referrals.find(r => r.id === Number(ref.id));
  assert.equal(pendingRef.status, 'pending');
});

test('payout details, withdrawal request and cancel stay inside his own money', async () => {
  const saved = await call('/api/orbit/marketer/payout-details?tenant=portal-a',
    { method: 'PUT', cookie: state.cookieA, body: {
      beneficiary_name: 'مسوق أ', bank_name: 'مصرف الراجحي', iban: IBAN } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.payout_details.iban_last4, '7519');
  assert.ok(!JSON.stringify(saved.json).includes(IBAN), 'full IBAN never returned');
  const wd = await call('/api/orbit/marketer/withdrawals?tenant=portal-a',
    { method: 'POST', cookie: state.cookieA, body: {} });
  assert.equal(wd.status, 200, JSON.stringify(wd.json));
  assert.equal(Number(wd.json.withdrawal.amount), 130.43);
  state.withdrawalA = wd.json.withdrawal.id;
  // Another marketer cannot cancel it (404).
  const login2 = await portalLogin(A, 'marketer-a2@example.com');
  const cookie2 = cookieOf(login2.setCookie, 'orbit_marketer');
  const foreignCancel = await call(
    `/api/orbit/marketer/withdrawals/${state.withdrawalA}/cancel?tenant=portal-a`,
    { method: 'POST', cookie: cookie2, body: {} });
  assert.equal(foreignCancel.status, 404);
  const cancel = await call(
    `/api/orbit/marketer/withdrawals/${state.withdrawalA}/cancel?tenant=portal-a`,
    { method: 'POST', cookie: state.cookieA, body: {} });
  assert.equal(cancel.status, 200, JSON.stringify(cancel.json));
  assert.equal(cancel.json.withdrawal.status, 'cancelled');
});

test('suspension by the tenant kills the session immediately and blocks sign-in; reactivation restores it', async () => {
  const suspended = await call(`/api/app/affiliates/${state.profileA}/status`,
    { method: 'POST', cookie: A.cookie,
      body: { status: 'suspended', reason: 'مراجعة' } });
  assert.equal(suspended.status, 200, JSON.stringify(suspended.json));
  const me = await call('/api/orbit/marketer/me?tenant=portal-a',
    { cookie: state.cookieA });
  assert.equal(me.status, 401, 'live session must die on suspension');
  const sessions = (await pool.query(
    `SELECT count(*)::int AS n FROM tenant_marketer_sessions s
       JOIN tenant_marketer_accounts a ON a.id = s.account_id
      WHERE a.profile_id=$1`, [state.profileA])).rows[0].n;
  assert.equal(sessions, 0);
  const login = await portalLogin(A, 'marketer-a@example.com');
  assert.equal(login.status, 403);
  assert.equal(login.json.details.status, 'suspended');
  const back = await call(`/api/app/affiliates/${state.profileA}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'active' } });
  assert.equal(back.status, 200);
  const login2 = await portalLogin(A, 'marketer-a@example.com');
  assert.equal(login2.status, 200, JSON.stringify(login2.json));
  state.cookieA = cookieOf(login2.setCookie, 'orbit_marketer');
});

test('failed logins lock the account; tenant unlock restores sign-in', async () => {
  for (let i = 0; i < 5; i++) {
    const r = await portalLogin(A, 'marketer-a2@example.com', 'wrong-pass-123');
    assert.equal(r.status, 401);
  }
  const locked = await portalLogin(A, 'marketer-a2@example.com');
  assert.equal(locked.status, 423, JSON.stringify(locked.json));
  assert.equal(locked.json.code, 'account_locked');
  const unlock = await call(
    `/api/app/affiliates/${state.profileA2}/portal/unlock`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(unlock.status, 200, JSON.stringify(unlock.json));
  const login = await portalLogin(A, 'marketer-a2@example.com');
  assert.equal(login.status, 200, JSON.stringify(login.json));
});

test('tenant-issued activation link: manual marketer sets password once, link dies, sessions end on reset', async () => {
  const created = await call('/api/app/affiliates', { method: 'POST',
    cookie: A.cookie, body: { display_name: 'مسوق يدوي',
      email: 'manual-a@example.com', account_type: 'individual',
      channels: ['social_media'] } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const profileId = created.json.id;
  assert.equal(created.json.portal.account.has_password, false);
  await call(`/api/app/affiliates/${profileId}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'active' } });
  const link = await call(`/api/app/affiliates/${profileId}/portal/link`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(link.status, 200, JSON.stringify(link.json));
  const token = new URL(link.json.url).searchParams.get('set_password');
  assert.ok(token);
  // Only the hash is stored.
  const stored = (await pool.query(
    'SELECT token_hash FROM tenant_marketer_tokens WHERE used_at IS NULL'))
    .rows.map(r => r.token_hash);
  assert.ok(!stored.includes(token));
  const set = await call('/api/orbit/marketer/set-password?tenant=portal-a',
    { method: 'POST', body: { token, password: 'manual-pass-123' } });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.equal(set.json.can_sign_in, true);
  const reuse = await call('/api/orbit/marketer/set-password?tenant=portal-a',
    { method: 'POST', body: { token, password: 'manual-pass-456' } });
  assert.equal(reuse.status, 404, 'link is single-use');
  const login = await portalLogin(A, 'manual-a@example.com', 'manual-pass-123');
  assert.equal(login.status, 200, JSON.stringify(login.json));
  const cookie = cookieOf(login.setCookie, 'orbit_marketer');
  // A fresh reset link + password set ends that live session.
  const link2 = await call(`/api/app/affiliates/${profileId}/portal/link`,
    { method: 'POST', cookie: A.cookie, body: {} });
  const token2 = new URL(link2.json.url).searchParams.get('set_password');
  const set2 = await call('/api/orbit/marketer/set-password?tenant=portal-a',
    { method: 'POST', body: { token: token2, password: 'manual-pass-789' } });
  assert.equal(set2.status, 200);
  const me = await call('/api/orbit/marketer/me?tenant=portal-a', { cookie });
  assert.equal(me.status, 401, 'password reset ends existing sessions');
  // Forgot password answers generically and reveals nothing.
  const forgot = await call('/api/orbit/marketer/forgot?tenant=portal-a',
    { method: 'POST', body: { email: 'nobody@example.com' } });
  assert.equal(forgot.status, 200);
  assert.equal(forgot.json.mail_configured, false);
});

test('two-factor: enrol, pending session, wrong codes counted, recovery code works once', async () => {
  const setup = await call('/api/orbit/marketer/mfa/setup?tenant=portal-a',
    { method: 'POST', cookie: state.cookieA, body: {} });
  assert.equal(setup.status, 200, JSON.stringify(setup.json));
  const SEC = require('../src/core/security');
  const code = SEC.totpAt(setup.json.secret, SEC.currentStep());
  const enable = await call('/api/orbit/marketer/mfa/enable?tenant=portal-a',
    { method: 'POST', cookie: state.cookieA, body: { code } });
  assert.equal(enable.status, 200, JSON.stringify(enable.json));
  assert.equal(enable.json.recovery_codes.length, 10);
  state.recovery = enable.json.recovery_codes[0];
  // Secret is sealed at rest.
  const acc = (await pool.query(
    'SELECT totp_secret FROM tenant_marketer_accounts WHERE profile_id=$1',
    [state.profileA])).rows[0];
  assert.ok(acc.totp_secret && !acc.totp_secret.includes(setup.json.secret));
  // Next login needs the second factor; pending session opens nothing.
  const login = await portalLogin(A, 'marketer-a@example.com');
  assert.equal(login.status, 200);
  assert.equal(login.json.mfa_required, true);
  const pending = cookieOf(login.setCookie, 'orbit_marketer');
  const mePending = await call('/api/orbit/marketer/me?tenant=portal-a',
    { cookie: pending });
  assert.equal(mePending.status, 401);
  const bad = await call('/api/orbit/marketer/mfa?tenant=portal-a',
    { method: 'POST', cookie: pending, body: { code: '000000' } });
  assert.equal(bad.status, 401);
  const good = await call('/api/orbit/marketer/mfa?tenant=portal-a',
    { method: 'POST', cookie: pending, body: { code: state.recovery } });
  assert.equal(good.status, 200, JSON.stringify(good.json));
  state.cookieA = cookieOf(good.setCookie, 'orbit_marketer');
  // Recovery code is single-use; tenant MFA reset restores plain login.
  const login2 = await portalLogin(A, 'marketer-a@example.com');
  const pending2 = cookieOf(login2.setCookie, 'orbit_marketer');
  const reuse = await call('/api/orbit/marketer/mfa?tenant=portal-a',
    { method: 'POST', cookie: pending2, body: { code: state.recovery } });
  assert.equal(reuse.status, 401);
  const reset = await call(`/api/app/affiliates/${state.profileA}/portal/mfa-reset`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(reset.status, 200, JSON.stringify(reset.json));
  const meAfterReset = await call('/api/orbit/marketer/me?tenant=portal-a',
    { cookie: state.cookieA });
  assert.equal(meAfterReset.status, 401, 'MFA reset ends sessions');
  const login3 = await portalLogin(A, 'marketer-a@example.com');
  assert.equal(login3.status, 200);
  assert.ok(!login3.json.mfa_required);
  state.cookieA = cookieOf(login3.setCookie, 'orbit_marketer');
});

test('password change ends other sessions; logout ends the current one', async () => {
  const other = await portalLogin(A, 'marketer-a@example.com');
  const otherCookie = cookieOf(other.setCookie, 'orbit_marketer');
  const change = await call('/api/orbit/marketer/password?tenant=portal-a',
    { method: 'POST', cookie: state.cookieA, body: {
      current_password: MPW, new_password: 'marketer-pass-100' } });
  assert.equal(change.status, 200, JSON.stringify(change.json));
  assert.ok(change.json.other_sessions_ended >= 1);
  const meOther = await call('/api/orbit/marketer/me?tenant=portal-a',
    { cookie: otherCookie });
  assert.equal(meOther.status, 401);
  const meMine = await call('/api/orbit/marketer/me?tenant=portal-a',
    { cookie: state.cookieA });
  assert.equal(meMine.status, 200);
  const out = await call('/api/orbit/marketer/logout?tenant=portal-a',
    { method: 'POST', cookie: state.cookieA, body: {} });
  assert.equal(out.status, 200);
  const meOut = await call('/api/orbit/marketer/me?tenant=portal-a',
    { cookie: state.cookieA });
  assert.equal(meOut.status, 401);
});
