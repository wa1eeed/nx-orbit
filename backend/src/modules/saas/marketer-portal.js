'use strict';
/* Tenant marketer portal (2026-12-30, migration 096): the marketer of a
 * tenant business signs in at /{username}/affiliate/portal and sees their
 * own link, referrals, commissions and payout state — nothing else.
 *
 * Isolation is structural, not a filter someone can forget:
 *   - the account row carries tenant_id + profile_id, the session resolves
 *     to exactly that pair, and every read below is keyed by that pair;
 *   - a request naming another tenant answers 404 (ids cannot be probed);
 *   - customer identity never leaves: referrals carry reference, stage,
 *     interest and money only — no name, phone, email or message;
 *   - money moves only through the finance engine (portalWallet /
 *     createWithdrawal / cancelWithdrawal), which is tenant-scoped and
 *     only ever pays confirmed collected commissions.
 *
 * Auth mirrors tenant accounts (service.js loginTenant + accounts.js MFA):
 * bcrypt cost 12, hashed session tokens in an httpOnly strict cookie,
 * failed-login lockout under the tenant's own security policy, optional
 * TOTP two-factor (sealed secret, replay protection, hashed single-use
 * recovery codes, 10-minute pending session, five wrong codes kill it).
 * Only an ACTIVE marketer can sign in or keep a session: suspension,
 * rejection or closure by the tenant deletes the sessions in the same
 * transaction (marketing-panel) and session resolution re-checks status.
 */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const S = require('./service');
const SEC = require('../../core/security');
const { seal, open } = require('../../core/secrets');
const { hashPassword, verifyPassword } = require('../../lib/auth');

const COOKIE = 'orbit_marketer';
const SESSION_DAYS = 14;
const siteUrl = () => (process.env.SITE_URL || process.env.PUBLIC_ORIGIN
  || 'https://orbit.nx.sa').replace(/\/$/, '');
const portalUrl = (tenant) => `${siteUrl()}/${tenant.slug}/affiliate/portal`;
const newToken = () => crypto.randomBytes(32).toString('hex');
const actorOf = (account) => `marketer:${account.profile_id}`;

async function assertPortalOpen(tenant) {
  if (!tenant || S.isPlatform(tenant)) S.fail(404, 'program not found', 'not_found');
  if (tenant.status === 'suspended') {
    S.fail(403, 'this business account is suspended', 'tenant_suspended');
  }
  const ent = await S.entitlementsFor(tenant);
  if (!ent.modules.affiliate || !ent.modules.affiliate.enabled) {
    S.fail(403, 'the affiliate program is not included in this plan',
      'upgrade_required', { module: 'affiliate' });
  }
}

/** Create the portal account for a profile if missing (application with a
 *  password, tenant manual create with an email, or tenant-issued link).
 *  Runs inside the caller's transaction when db is given. */
async function ensureAccount(db, tenantId, profileId, email, passwordHash = null) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return null;
  const existing = (await db.query(
    'SELECT * FROM tenant_marketer_accounts WHERE profile_id=$1', [profileId])).rows[0];
  if (existing) {
    if (passwordHash && !existing.password_hash) {
      await db.query(
        'UPDATE tenant_marketer_accounts SET password_hash=$2, updated_at=now() WHERE id=$1',
        [existing.id, passwordHash]);
      existing.password_hash = passwordHash;
    }
    return existing;
  }
  const clash = (await db.query(
    `SELECT id FROM tenant_marketer_accounts
      WHERE tenant_id=$1 AND lower(email)=$2`, [tenantId, cleanEmail])).rows[0];
  if (clash) {
    S.fail(409, 'this email already has a marketer account with this business',
      'email_taken');
  }
  return (await db.query(
    `INSERT INTO tenant_marketer_accounts(tenant_id, profile_id, email, password_hash)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [tenantId, profileId, cleanEmail, passwordHash])).rows[0];
}

/** One-time set-password link. Tenant-issued links live 7 days (the tenant
 *  copies and sends it themselves); forgot-password email links 1 hour.
 *  Issuing a new link kills earlier unused ones for the same purpose. */
async function issueSetPasswordLink(db, account, tenant, purpose = 'set_password') {
  const token = newToken();
  const interval = purpose === 'reset_password' ? "interval '1 hour'" : "interval '7 days'";
  await db.query(
    `UPDATE tenant_marketer_tokens SET used_at=now()
      WHERE account_id=$1 AND purpose=$2 AND used_at IS NULL`, [account.id, purpose]);
  const row = (await db.query(
    `INSERT INTO tenant_marketer_tokens(token_hash, account_id, purpose, expires_at)
     VALUES ($1,$2,$3, now() + ${interval}) RETURNING expires_at`,
    [S.sha256(token), account.id, purpose])).rows[0];
  return { url: `${portalUrl(tenant)}?set_password=${token}`,
    expires_at: row.expires_at };
}

async function setPasswordWithToken(tenant, input = {}) {
  await assertPortalOpen(tenant);
  const token = String(input.token || '');
  if (!token) S.fail(400, 'link token is required', 'bad_token');
  const row = (await query(
    `SELECT t.*, a.email, a.tenant_id, a.profile_id, p.status AS profile_status
       FROM tenant_marketer_tokens t
       JOIN tenant_marketer_accounts a ON a.id = t.account_id
       JOIN affiliate_profiles p ON p.id = a.profile_id
      WHERE t.token_hash=$1 AND a.tenant_id=$2`, [S.sha256(token), tenant.id])).rows[0];
  if (!row || row.used_at) S.fail(404, 'this link is not valid', 'link_invalid');
  if (new Date(row.expires_at) <= new Date()) {
    S.fail(410, 'this link has expired; ask the business for a new one', 'link_expired');
  }
  const password = String(input.password || '');
  const problem = SEC.passwordProblem(password, row.email);
  if (problem) S.fail(400, problem, 'weak_password');
  const hash = await hashPassword(password);
  await tx(async (db) => {
    const claimed = (await db.query(
      `UPDATE tenant_marketer_tokens SET used_at=now()
        WHERE token_hash=$1 AND used_at IS NULL RETURNING account_id`,
      [S.sha256(token)])).rows[0];
    if (!claimed) S.fail(409, 'this link was already used', 'link_used');
    await db.query(
      `UPDATE tenant_marketer_accounts
          SET password_hash=$2, failed_logins=0, locked_until=NULL, updated_at=now()
        WHERE id=$1`, [row.account_id, hash]);
    // A password set through a link ends every existing session.
    await db.query('DELETE FROM tenant_marketer_sessions WHERE account_id=$1',
      [row.account_id]);
    await db.query(
      `UPDATE tenant_marketer_tokens SET used_at=now()
        WHERE account_id=$1 AND used_at IS NULL`, [row.account_id]);
    await S.auditSaas(db, actorOf(row), tenant.id, 'marketer_portal.password_set',
      { entity_type: 'affiliate', entity_id: row.profile_id, purpose: row.purpose });
  });
  return { ok: true, profile_status: row.profile_status,
    can_sign_in: row.profile_status === 'active' };
}

async function newSession(db, accountId, userAgent, { mfaPending = false } = {}) {
  const token = newToken();
  if (mfaPending) {
    await db.query(
      `INSERT INTO tenant_marketer_sessions(token_hash, account_id, expires_at, user_agent, mfa_pending)
       VALUES ($1,$2, now() + interval '10 minutes', $3, true)`,
      [S.sha256(token), accountId,
        userAgent ? String(userAgent).slice(0, 300) : null]);
    return token;
  }
  await db.query(
    `INSERT INTO tenant_marketer_sessions(token_hash, account_id, expires_at, user_agent)
     VALUES ($1,$2, now() + make_interval(days => $3), $4)`,
    [S.sha256(token), accountId, SESSION_DAYS,
      userAgent ? String(userAgent).slice(0, 300) : null]);
  return token;
}

/** Sign in. Wrong email/password is one generic 401 (unknown email still
 *  pays one bcrypt); the profile status is revealed only after the correct
 *  password, so the endpoint cannot enumerate who applied. */
async function login(tenant, input = {}) {
  await assertPortalOpen(tenant);
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const account = (await query(
    `SELECT a.*, p.status AS profile_status, p.display_name
       FROM tenant_marketer_accounts a
       JOIN affiliate_profiles p ON p.id = a.profile_id AND p.tenant_id = a.tenant_id
      WHERE a.tenant_id=$1 AND lower(a.email)=$2`, [tenant.id, email])).rows[0];
  const ok = account && account.password_hash
    ? await verifyPassword(password, account.password_hash).catch(() => false)
    : (await verifyPassword(password, await SEC.dummyHash()).catch(() => false), false);
  if (!ok) {
    if (account) {
      const pol = S.tenantSecurityPolicy(tenant.settings);
      const failures = Number(account.failed_logins || 0) + 1;
      const lockMins = SEC.lockMinutesFor(failures, pol);
      await query(
        `UPDATE tenant_marketer_accounts SET failed_logins=$2,
           locked_until=CASE WHEN $3::int > 0
             THEN now() + make_interval(mins => $3::int) ELSE locked_until END,
           updated_at=now()
         WHERE id=$1`, [account.id, failures, lockMins]).catch(() => null);
    }
    S.fail(401, 'email or password is incorrect', 'bad_credentials');
  }
  if (account.locked_until && new Date(account.locked_until) > new Date()) {
    S.fail(423, 'this account is temporarily locked after failed sign-in attempts; try again later or ask the business to unlock it',
      'account_locked', { locked_until: account.locked_until });
  }
  if (account.profile_status !== 'active') {
    const why = {
      pending_verification: 'your application is still being reviewed by this business',
      pending_approval: 'your application is still waiting for this business to approve it',
      suspended: 'your marketer account with this business is suspended',
      rejected: 'your application was not approved by this business',
      closed: 'your marketer account with this business is closed',
    }[account.profile_status] || 'your marketer account is not active';
    S.fail(403, why, 'marketer_not_active', { status: account.profile_status });
  }
  const mfaRequired = !!account.totp_enabled_at;
  const token = await tx(async (db) => {
    await db.query(
      `UPDATE tenant_marketer_accounts SET failed_logins=0, locked_until=NULL,
         updated_at=now() ${mfaRequired ? '' : ', last_login_at=now()'} WHERE id=$1`,
      [account.id]);
    const t = await newSession(db, account.id, input._ua, { mfaPending: mfaRequired });
    if (!mfaRequired) {
      await S.auditSaas(db, actorOf(account), tenant.id, 'marketer_portal.login',
        { entity_type: 'affiliate', entity_id: account.profile_id });
    }
    return t;
  });
  return { token, mfa_required: mfaRequired, account };
}

/** Second step on the pending session (tenant-account parity): TOTP or a
 *  recovery code; five wrong codes kill the pending session. A wrong code
 *  must COMMIT its attempt count, so failure throws after the tx. */
async function completeMfaLogin(tenant, pendingToken, code, userAgent = null) {
  await assertPortalOpen(tenant);
  const out = await tx(async (db) => {
    const row = (await db.query(
      `SELECT s.token_hash, s.mfa_attempts, a.*, p.status AS profile_status
         FROM tenant_marketer_sessions s
         JOIN tenant_marketer_accounts a ON a.id = s.account_id
         JOIN affiliate_profiles p ON p.id = a.profile_id
        WHERE s.token_hash=$1 AND s.mfa_pending AND s.expires_at > now()
          AND a.tenant_id=$2 AND p.status='active' FOR UPDATE OF s, a`,
      [S.sha256(pendingToken || ''), tenant.id])).rows[0];
    if (!row) S.fail(401, 'sign in again to continue', 'mfa_session_expired');
    let ok = false; let method = 'totp';
    const st = SEC.verifyTotp(open(row.totp_secret), code, row.totp_last_step);
    if (st != null) {
      ok = true;
      await db.query('UPDATE tenant_marketer_accounts SET totp_last_step=$2 WHERE id=$1',
        [row.id, st]);
    } else {
      const r = await db.query(
        `UPDATE tenant_marketer_recovery_codes SET used_at=now()
          WHERE account_id=$1 AND code_hash=$2 AND used_at IS NULL RETURNING id`,
        [row.id, SEC.hashCode(code || '')]);
      if (r.rows[0]) { ok = true; method = 'recovery_code'; }
    }
    if (!ok) {
      const n = Number(row.mfa_attempts || 0) + 1;
      if (n >= 5) {
        await db.query('DELETE FROM tenant_marketer_sessions WHERE token_hash=$1',
          [row.token_hash]);
      } else {
        await db.query(
          'UPDATE tenant_marketer_sessions SET mfa_attempts=$2 WHERE token_hash=$1',
          [row.token_hash, n]);
      }
      await S.auditSaas(db, actorOf(row), tenant.id, 'marketer_portal.mfa_failed',
        { entity_type: 'affiliate', entity_id: row.profile_id, attempts: n });
      return { mfaError: n >= 5 ? 'too many wrong codes; sign in again' : 'invalid code' };
    }
    await db.query('DELETE FROM tenant_marketer_sessions WHERE token_hash=$1',
      [row.token_hash]);
    await db.query(
      'UPDATE tenant_marketer_accounts SET last_login_at=now(), updated_at=now() WHERE id=$1',
      [row.id]);
    const token = await newSession(db, row.id, userAgent);
    await S.auditSaas(db, actorOf(row), tenant.id, 'marketer_portal.login',
      { entity_type: 'affiliate', entity_id: row.profile_id, mfa: method });
    return { token, account: row };
  });
  if (out && out.mfaError) S.fail(401, out.mfaError, 'invalid_code');
  return out;
}

/** Session cookie -> {account, profile, tenant} or null. The session is
 *  valid only for its own tenant: naming another tenant answers 404 in
 *  the route layer, and a suspended/closed profile resolves to null. */
async function bySession(token, tenant) {
  if (!token || !tenant) return null;
  const row = (await query(
    `SELECT a.id AS account_id, a.tenant_id, a.profile_id, a.email,
            a.totp_enabled_at, a.last_login_at,
            p.display_name, p.status AS profile_status, p.lang,
            p.terms_version, p.terms_accepted_at, p.account_type, p.company_name,
            s.last_seen_at AS session_last_seen_at,
            (SELECT code FROM affiliate_codes c
              WHERE c.profile_id = p.id AND c.status='active') AS code
       FROM tenant_marketer_sessions s
       JOIN tenant_marketer_accounts a ON a.id = s.account_id
       JOIN affiliate_profiles p ON p.id = a.profile_id AND p.tenant_id = a.tenant_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND NOT s.mfa_pending
        AND a.tenant_id=$2 AND p.status='active'`,
    [S.sha256(token), tenant.id])).rows[0];
  if (!row) return null;
  const idleMs = S.tenantSecurityPolicy(tenant.settings).idle_minutes * 60e3;
  const lastSeen = row.session_last_seen_at
    ? new Date(row.session_last_seen_at).getTime() : Date.now();
  if (Date.now() - lastSeen > idleMs) {
    await query('DELETE FROM tenant_marketer_sessions WHERE token_hash=$1',
      [S.sha256(token)]).catch(() => null);
    return null;
  }
  if (Date.now() - lastSeen > 60e3) {
    await query(
      'UPDATE tenant_marketer_sessions SET last_seen_at=now() WHERE token_hash=$1',
      [S.sha256(token)]).catch(() => null);
  }
  return { tenant, account: { id: row.account_id, tenant_id: row.tenant_id,
      profile_id: row.profile_id, email: row.email,
      totp_enabled_at: row.totp_enabled_at || null,
      last_login_at: row.last_login_at },
    profile: { id: row.profile_id, display_name: row.display_name,
      status: row.profile_status, lang: row.lang, code: row.code || null,
      account_type: row.account_type, company_name: row.company_name,
      terms_version: row.terms_version, terms_accepted_at: row.terms_accepted_at } };
}

/** Which tenant a session token belongs to (any status), so the route
 *  layer can answer 404 — not 401 — when a signed-in marketer of one
 *  business names another business. */
async function sessionTenantId(token) {
  if (!token) return null;
  const row = (await query(
    `SELECT a.tenant_id FROM tenant_marketer_sessions s
       JOIN tenant_marketer_accounts a ON a.id = s.account_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND NOT s.mfa_pending`,
    [S.sha256(token)])).rows[0];
  return row ? Number(row.tenant_id) : null;
}

async function logout(token) {
  if (token) {
    await query('DELETE FROM tenant_marketer_sessions WHERE token_hash=$1',
      [S.sha256(token)]);
  }
  return { ok: true };
}

/** Forgot password: generic answer either way (no enumeration). The link
 *  travels by email only, through the existing platform mailer as-is;
 *  when mail is unconfigured the tenant can issue a link from its panel. */
async function forgotPassword(tenant, input = {}) {
  await assertPortalOpen(tenant);
  const email = String(input.email || '').trim().toLowerCase();
  let configured = false;
  try {
    const mailer = require('../../services/mailer');
    await mailer.effective();
    configured = !!mailer.status().configured;
  } catch (_) { configured = false; }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const account = (await query(
      `SELECT a.* FROM tenant_marketer_accounts a
         JOIN affiliate_profiles p ON p.id = a.profile_id
        WHERE a.tenant_id=$1 AND lower(a.email)=$2 AND p.status='active'`,
      [tenant.id, email])).rows[0];
    if (account) {
      const link = await tx((db) => issueSetPasswordLink(db, account, tenant,
        'reset_password'));
      if (configured) {
        try {
          await require('../../services/mailer').send({ to: account.email,
            subject: `إعادة تعيين كلمة مرور بوابة المسوق لدى ${tenant.name}`,
            text: `طلبت إعادة تعيين كلمة مرور حسابك كمسوق لدى «${tenant.name}». الرابط صالح ساعة واحدة:\n${link.url}\nإن لم تطلب ذلك فتجاهل هذه الرسالة.` });
        } catch (_) { /* generic answer stands */ }
      }
    }
  }
  return { ok: true, mail_configured: configured,
    note_ar: configured
      ? 'إن كان البريد مسجلًا لدى هذه المنشأة فستصلك رسالة إعادة تعيين خلال دقائق.'
      : 'إرسال البريد غير مهيأ حاليًا، فلا يمكن إرسال رابط إعادة التعيين تلقائيًا. تواصل مع المنشأة لتصدر لك رابطًا من لوحتها.' };
}

/* ---------------- the marketer's own data ---------------- */

async function stats(tenantId, profileId) {
  const [tp, active, ref] = await Promise.all([
    query(`SELECT count(*)::int AS clicks, count(DISTINCT visitor_id)::int AS visitors
             FROM attribution_touchpoints WHERE profile_id=$1
              AND outcome IN ('attributed','repeat','kept_existing')
              AND at > now() - interval '90 days'`, [profileId]),
    query(`SELECT count(*)::int AS n FROM affiliate_attributions
            WHERE profile_id=$1 AND status='active'`, [profileId]),
    query(`SELECT count(*) FILTER (WHERE status <> 'rejected')::int AS leads,
             count(*) FILTER (WHERE status IN ('approved','paid'))::int AS successful,
             count(*) FILTER (WHERE status='pending')::int AS in_progress,
             count(*)::int AS total
            FROM saas_tenant_referrals WHERE tenant_id=$1 AND profile_id=$2`,
      [tenantId, profileId]),
  ]);
  const clicks = tp.rows[0].clicks; const visitors = tp.rows[0].visitors;
  return { days: 90, clicks, unique_visitors: visitors,
    active_attributions: active.rows[0].n,
    referrals_total: ref.rows[0].total,
    interested_leads: ref.rows[0].leads,
    referrals_in_progress: ref.rows[0].in_progress,
    successful_referrals: ref.rows[0].successful,
    conversion_rate: visitors
      ? Math.round((ref.rows[0].leads / visitors) * 1000) / 10 : 0 };
}

/** His referrals only, with no customer identity: reference, stage/money
 *  status, what they were interested in, and the money. */
async function referrals(tenantId, profileId) {
  const rows = (await query(
    `SELECT r.id, r.status, r.stage, r.order_total::float AS order_total,
       r.commission_rate::float AS commission_rate,
       r.commission_amount::float AS commission_amount,
       r.created_at, r.updated_at, s.data->>'interest' AS interest, s.source_path
     FROM saas_tenant_referrals r
     LEFT JOIN form_submissions s ON s.id = r.submission_id AND s.tenant_id = $1
    WHERE r.tenant_id=$1 AND r.profile_id=$2
    ORDER BY r.created_at DESC LIMIT 500`, [tenantId, profileId])).rows;
  return rows.map(r => ({ id: Number(r.id),
    reference: `R-${String(r.id).padStart(5, '0')}`,
    status: r.status, stage: r.stage, interest: r.interest || null,
    page_path: r.source_path || null, order_total: r.order_total,
    commission_rate: r.commission_rate, commission_amount: r.commission_amount,
    created_at: r.created_at, updated_at: r.updated_at }));
}

/** His commissions only: reference, amount, state, dates. No invoice,
 *  payment or customer fields. */
async function commissions(tenantId, profileId) {
  const rows = (await query(
    `SELECT c.id, c.ref, c.amount, c.currency, c.status, c.base_amount,
       c.rule_snapshot, c.created_at, c.approved_at, c.hold_until,
       c.payout_hold_at, po.ref AS payout_ref, po.paid_at AS payout_date,
       tr.id AS tenant_referral_id
     FROM commission_records c
     LEFT JOIN payout_records po ON po.id = c.payout_id
     LEFT JOIN saas_tenant_referrals tr ON tr.id = c.tenant_referral_id
       AND tr.tenant_id = $1 AND tr.profile_id = $2
    WHERE c.tenant_id=$1 AND c.profile_id=$2
    ORDER BY c.created_at DESC LIMIT 500`, [tenantId, profileId])).rows;
  const d10 = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : null);
  return rows.map(c => ({ id: Number(c.id), ref: c.ref, amount: c.amount,
    currency: c.currency, status: c.status,
    display_status: c.status === 'reversed' ? 'rejected' : c.status,
    base_amount: c.base_amount,
    rate: c.rule_snapshot && c.rule_snapshot.kind === 'percentage'
      ? c.rule_snapshot.rate : null,
    referral_reference: c.tenant_referral_id
      ? `R-${String(c.tenant_referral_id).padStart(5, '0')}` : null,
    held: !!c.payout_hold_at, created_at: c.created_at,
    approved_at: c.approved_at, expected_payable: d10(c.hold_until),
    paid_date: d10(c.payout_date), payout_ref: c.payout_ref || null }));
}

/** Tracking links the tenant bound to this marketer, with their clicks. */
async function links(tenant, profileId) {
  const rows = (await query(
    `SELECT l.id, l.code, l.name, l.destination, l.channel, l.status,
       l.created_at,
       (SELECT count(*)::int FROM visits v
         WHERE v.tenant_id=$1 AND v.link_id=l.id AND NOT v.is_bot) AS clicks
     FROM tracking_links l
     JOIN affiliate_codes ac ON ac.id = l.affiliate_code_id
    WHERE l.tenant_id=$1 AND ac.profile_id=$2
    ORDER BY l.created_at DESC LIMIT 200`, [tenant.id, profileId])).rows;
  const origin = siteUrl();
  return rows.map(l => ({ id: Number(l.id), name: l.name,
    url: `${origin}/go/${l.code}`, destination: l.destination,
    channel: l.channel, status: l.status, clicks: l.clicks,
    created_at: l.created_at }));
}

async function overview(session) {
  const { tenant, account, profile } = session;
  const FIN = require('../finance/service');
  const [st, refs, coms, wallet, lnks, terms] = await Promise.all([
    stats(tenant.id, profile.id),
    referrals(tenant.id, profile.id),
    commissions(tenant.id, profile.id),
    FIN.portalWallet(profile.id, profile.status),
    links(tenant, profile.id),
    query(`SELECT version FROM tenant_affiliate_terms
            WHERE tenant_id=$1 AND is_current`, [tenant.id])
      .then(r => r.rows[0] || null).catch(() => null),
  ]);
  const storefront = S.storefrontUrl(tenant);
  return { ok: true,
    business: { name: tenant.name, slug: tenant.slug,
      logo_url: (tenant.branding && tenant.branding.logo_url) || null,
      storefront_url: storefront,
      program_url: `${storefront}/affiliate` },
    marketer: { name: profile.display_name, email: account.email,
      code: profile.code, status: profile.status,
      link: profile.code ? `${storefront}/?ref=${encodeURIComponent(profile.code)}` : null,
      terms_version: profile.terms_version,
      terms_current: terms ? terms.version : null,
      needs_terms: !!terms && terms.version !== profile.terms_version,
      mfa_enabled: !!account.totp_enabled_at,
      last_login_at: account.last_login_at },
    stats: st, referrals: refs, commissions: coms, wallet, links: lnks };
}

/* ---------------- account self-service ---------------- */

const finActor = (session) => ({ type: 'user',
  id: String(session.account.id), label: actorOf(session.account),
  channel: 'marketer-portal', tenant_id: Number(session.tenant.id) });

async function savePayoutDetails(session, input = {}) {
  const FIN = require('../finance/service');
  const payout_details = await FIN.savePayoutDetails(finActor(session),
    session.profile.id, input);
  return { ok: true, payout_details, payout_details_set: true,
    wallet: await FIN.portalWallet(session.profile.id, session.profile.status) };
}

async function createWithdrawal(session, input = {}) {
  // Foreign commission ids answer 404 here, before the finance engine
  // (which would say 403): ids of another marketer/business are unprobeable.
  const wanted = [...new Set((input.commission_ids || [])
    .map(Number).filter(Number.isInteger))];
  if (wanted.length) {
    const n = Number((await query(
      `SELECT count(*) FROM commission_records
        WHERE tenant_id=$1 AND profile_id=$2 AND id = ANY($3::bigint[])`,
      [session.tenant.id, session.profile.id, wanted])).rows[0].count);
    if (n !== wanted.length) S.fail(404, 'commission not found', 'not_found');
  }
  const out = await require('../finance/service').createWithdrawal(
    finActor(session), session.profile.id, session.profile.status, input);
  return { ok: true, withdrawal: out };
}

async function cancelWithdrawal(session, id) {
  const out = await require('../finance/service').cancelWithdrawal(
    finActor(session), session.profile.id, id);
  return { ok: true, withdrawal: out };
}

async function changePassword(session, input = {}, currentToken = '') {
  const account = (await query(
    'SELECT * FROM tenant_marketer_accounts WHERE id=$1 AND tenant_id=$2',
    [session.account.id, session.tenant.id])).rows[0];
  if (!account) S.fail(404, 'account not found', 'not_found');
  const ok = account.password_hash && await verifyPassword(
    String(input.current_password || ''), account.password_hash).catch(() => false);
  if (!ok) S.fail(401, 'current password is incorrect', 'bad_credentials');
  const password = String(input.new_password || '');
  const problem = SEC.passwordProblem(password, account.email);
  if (problem) S.fail(400, problem, 'weak_password');
  if (await verifyPassword(password, account.password_hash).catch(() => false)) {
    S.fail(400, 'choose a password you have not used here', 'weak_password');
  }
  const hash = await hashPassword(password);
  const ended = await tx(async (db) => {
    await db.query(
      'UPDATE tenant_marketer_accounts SET password_hash=$2, updated_at=now() WHERE id=$1',
      [account.id, hash]);
    await db.query(
      `UPDATE tenant_marketer_tokens SET used_at=now()
        WHERE account_id=$1 AND used_at IS NULL`, [account.id]);
    const r = await db.query(
      `DELETE FROM tenant_marketer_sessions
        WHERE account_id=$1 AND token_hash<>$2`,
      [account.id, S.sha256(currentToken || '')]);
    await S.auditSaas(db, actorOf(account), session.tenant.id,
      'marketer_portal.password_change',
      { entity_type: 'affiliate', entity_id: account.profile_id,
        other_sessions_ended: r.rowCount });
    return r.rowCount;
  });
  return { ok: true, other_sessions_ended: ended };
}

/* Two-factor self-service: the tenant-account mechanism verbatim
 * (accounts.js mfa*), on the marketer account tables. */
async function mfaStatus(session) {
  const left = (await query(
    `SELECT count(*)::int AS n FROM tenant_marketer_recovery_codes
      WHERE account_id=$1 AND used_at IS NULL`, [session.account.id])).rows[0].n;
  return { ok: true, enabled: !!session.account.totp_enabled_at,
    enabled_at: session.account.totp_enabled_at, recovery_codes_left: left,
    required: false };
}
async function mfaSetup(session) {
  const QR = require('qrcode');
  const account = (await query(
    'SELECT email, totp_enabled_at FROM tenant_marketer_accounts WHERE id=$1 AND tenant_id=$2',
    [session.account.id, session.tenant.id])).rows[0];
  if (!account) S.fail(404, 'account not found', 'not_found');
  if (account.totp_enabled_at) S.fail(409, 'two-factor is already on', 'conflict');
  const secret = SEC.newTotpSecret();
  await query(
    'UPDATE tenant_marketer_accounts SET totp_pending_secret=$3, updated_at=now() WHERE id=$1 AND tenant_id=$2',
    [session.account.id, session.tenant.id, seal(secret)]);
  const uri = SEC.otpauthUri(secret, account.email,
    `NX Orbit · ${session.tenant.name}`);
  return { ok: true, secret, otpauth_uri: uri,
    qr: await QR.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: 'M' }) };
}
async function issueRecoveryCodes(db, accountId) {
  const codes = SEC.newRecoveryCodes();
  await db.query('DELETE FROM tenant_marketer_recovery_codes WHERE account_id=$1',
    [accountId]);
  for (const c of codes) {
    await db.query(
      'INSERT INTO tenant_marketer_recovery_codes(account_id, code_hash) VALUES ($1,$2)',
      [accountId, SEC.hashCode(c)]);
  }
  return codes;
}
async function mfaEnable(session, input = {}) {
  return tx(async (db) => {
    const account = (await db.query(
      'SELECT * FROM tenant_marketer_accounts WHERE id=$1 AND tenant_id=$2 FOR UPDATE',
      [session.account.id, session.tenant.id])).rows[0];
    if (!account) S.fail(404, 'account not found', 'not_found');
    if (account.totp_enabled_at) S.fail(409, 'two-factor is already on', 'conflict');
    const secret = open(account.totp_pending_secret);
    if (!secret) S.fail(400, 'start the setup first', 'bad_request');
    const st = SEC.verifyTotp(secret, input.code);
    if (st == null) {
      S.fail(400, 'invalid code: check the time on your phone and try again',
        'invalid_code');
    }
    await db.query(
      `UPDATE tenant_marketer_accounts SET totp_secret=$3,
         totp_pending_secret=NULL, totp_enabled_at=now(), totp_last_step=$4,
         updated_at=now() WHERE id=$1 AND tenant_id=$2`,
      [session.account.id, session.tenant.id, seal(secret), st]);
    const codes = await issueRecoveryCodes(db, account.id);
    await S.auditSaas(db, actorOf(account), session.tenant.id,
      'marketer_portal.mfa_enable',
      { entity_type: 'affiliate', entity_id: account.profile_id });
    return { ok: true, recovery_codes: codes };
  });
}
async function verifyOwnSecondFactor(db, session, account, input = {}) {
  const ok = account.password_hash && await verifyPassword(
    String(input.password || ''), account.password_hash).catch(() => false);
  if (!ok) S.fail(400, 'password is wrong', 'bad_request');
  const st = SEC.verifyTotp(open(account.totp_secret), input.code,
    account.totp_last_step);
  if (st == null) S.fail(400, 'invalid code', 'invalid_code');
  await db.query('UPDATE tenant_marketer_accounts SET totp_last_step=$2 WHERE id=$1',
    [account.id, st]);
}
async function mfaDisable(session, input = {}) {
  return tx(async (db) => {
    const account = (await db.query(
      'SELECT * FROM tenant_marketer_accounts WHERE id=$1 AND tenant_id=$2 FOR UPDATE',
      [session.account.id, session.tenant.id])).rows[0];
    if (!account) S.fail(404, 'account not found', 'not_found');
    if (!account.totp_enabled_at) S.fail(409, 'two-factor is off', 'conflict');
    await verifyOwnSecondFactor(db, session, account, input);
    await db.query(
      `UPDATE tenant_marketer_accounts SET totp_secret=NULL,
         totp_pending_secret=NULL, totp_enabled_at=NULL, totp_last_step=NULL,
         updated_at=now() WHERE id=$1 AND tenant_id=$2`,
      [session.account.id, session.tenant.id]);
    await db.query('DELETE FROM tenant_marketer_recovery_codes WHERE account_id=$1',
      [account.id]);
    await S.auditSaas(db, actorOf(account), session.tenant.id,
      'marketer_portal.mfa_disable',
      { entity_type: 'affiliate', entity_id: account.profile_id });
    return { ok: true };
  });
}
async function mfaNewRecoveryCodes(session, input = {}) {
  return tx(async (db) => {
    const account = (await db.query(
      'SELECT * FROM tenant_marketer_accounts WHERE id=$1 AND tenant_id=$2 FOR UPDATE',
      [session.account.id, session.tenant.id])).rows[0];
    if (!account) S.fail(404, 'account not found', 'not_found');
    if (!account.totp_enabled_at) S.fail(409, 'two-factor is off', 'conflict');
    await verifyOwnSecondFactor(db, session, account, input);
    const codes = await issueRecoveryCodes(db, account.id);
    await S.auditSaas(db, actorOf(account), session.tenant.id,
      'marketer_portal.mfa_recovery_codes',
      { entity_type: 'affiliate', entity_id: account.profile_id });
    return { ok: true, recovery_codes: codes };
  });
}

/* ---------------- tenant-panel management ----------------
 * Called from marketing-panel with the tenant session already resolved;
 * every function re-scopes by tenant_id so a foreign profile id is 404. */

async function accountForProfile(tenantId, profileId) {
  return (await query(
    'SELECT * FROM tenant_marketer_accounts WHERE tenant_id=$1 AND profile_id=$2',
    [tenantId, profileId])).rows[0] || null;
}
async function portalState(tenant, profile) {
  const account = await accountForProfile(tenant.id, profile.id);
  const sessions = account ? Number((await query(
    `SELECT count(*) FROM tenant_marketer_sessions
      WHERE account_id=$1 AND NOT mfa_pending AND expires_at > now()`,
    [account.id])).rows[0].count) : 0;
  return { portal_url: portalUrl(tenant),
    account: account ? { email: account.email,
      has_password: !!account.password_hash,
      mfa_enabled: !!account.totp_enabled_at,
      last_login_at: account.last_login_at,
      locked: !!(account.locked_until
        && new Date(account.locked_until) > new Date()),
      locked_until: account.locked_until || null,
      failed_logins: Number(account.failed_logins || 0),
      active_sessions: sessions } : null };
}
/** Tenant issues (or re-issues) the activation/reset link. Creates the
 *  account from the profile's contact email when needed. The link is
 *  returned once to the tenant to copy and send; it is never emailed by
 *  this endpoint and never shown again. */
async function issueLink(tenant, actorLabel, profile, emailOverride = null) {
  const email = emailOverride || profile.email || profile.contact_email;
  if (!email) {
    S.fail(400, 'this marketer has no email on file; add one to issue a portal link',
      'email_required');
  }
  return tx(async (db) => {
    const account = await ensureAccount(db, tenant.id, profile.id, email);
    const link = await issueSetPasswordLink(db, account, tenant, 'set_password');
    await S.auditSaas(db, actorLabel, tenant.id, 'marketer_portal.link_issued',
      { entity_type: 'affiliate', entity_id: profile.id, email: account.email });
    return { ok: true, email: account.email, ...link,
      portal_url: portalUrl(tenant) };
  });
}
async function endSessions(tenant, actorLabel, profile) {
  const account = await accountForProfile(tenant.id, profile.id);
  if (!account) return { ok: true, ended: 0 };
  const r = await query(
    'DELETE FROM tenant_marketer_sessions WHERE account_id=$1', [account.id]);
  await tx((db) => S.auditSaas(db, actorLabel, tenant.id,
    'marketer_portal.sessions_ended',
    { entity_type: 'affiliate', entity_id: profile.id, ended: r.rowCount }));
  return { ok: true, ended: r.rowCount };
}
async function resetMfa(tenant, actorLabel, profile) {
  const account = await accountForProfile(tenant.id, profile.id);
  if (!account) S.fail(404, 'portal account not found', 'not_found');
  await tx(async (db) => {
    await db.query(
      `UPDATE tenant_marketer_accounts SET totp_secret=NULL,
         totp_pending_secret=NULL, totp_enabled_at=NULL, totp_last_step=NULL,
         failed_logins=0, locked_until=NULL, updated_at=now()
       WHERE id=$1 AND tenant_id=$2`, [account.id, tenant.id]);
    await db.query('DELETE FROM tenant_marketer_recovery_codes WHERE account_id=$1',
      [account.id]);
    await db.query('DELETE FROM tenant_marketer_sessions WHERE account_id=$1',
      [account.id]);
    await S.auditSaas(db, actorLabel, tenant.id, 'marketer_portal.mfa_reset',
      { entity_type: 'affiliate', entity_id: profile.id });
  });
  return { ok: true };
}
async function unlock(tenant, actorLabel, profile) {
  const account = await accountForProfile(tenant.id, profile.id);
  if (!account) S.fail(404, 'portal account not found', 'not_found');
  await query(
    `UPDATE tenant_marketer_accounts SET failed_logins=0, locked_until=NULL,
       updated_at=now() WHERE id=$1 AND tenant_id=$2`, [account.id, tenant.id]);
  await tx((db) => S.auditSaas(db, actorLabel, tenant.id,
    'marketer_portal.unlocked',
    { entity_type: 'affiliate', entity_id: profile.id }));
  return { ok: true };
}
/** Kill every portal session of a profile (suspension/rejection/closure).
 *  Runs inside the caller's status-change transaction. */
async function killSessionsTx(db, profileId) {
  await db.query(
    `DELETE FROM tenant_marketer_sessions
      WHERE account_id IN (SELECT id FROM tenant_marketer_accounts
                            WHERE profile_id=$1)`, [profileId]);
}

module.exports = { COOKIE, SESSION_DAYS, portalUrl, assertPortalOpen,
  ensureAccount, issueSetPasswordLink, setPasswordWithToken, login,
  completeMfaLogin, bySession, sessionTenantId, logout, forgotPassword, overview,
  referrals, commissions, links, savePayoutDetails, createWithdrawal,
  cancelWithdrawal, changePassword, mfaStatus, mfaSetup, mfaEnable,
  mfaDisable, mfaNewRecoveryCodes, portalState, issueLink, endSessions,
  resetMfa, unlock, killSessionsTx };
