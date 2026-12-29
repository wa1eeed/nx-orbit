'use strict';
/* Tenant account operations: team invites, password reset/change, custom
 * domain ownership verification (DNS TXT), and named assistant (MCP/API)
 * tokens. Every token here is stored hashed, expires, and is single-use
 * where it grants access. Mail is honest: when Resend is not configured
 * the invite link is returned to the inviter to copy, and password reset
 * answers generically (the super-admin reset remains the fallback) —
 * a reset link is never shown to an unauthenticated caller. */
const crypto = require('crypto');
const dns = require('dns').promises;
const { query, tx } = require('../../db/pool');
const S = require('./service');
const { hashPassword, verifyPassword } = require('../../lib/auth');
const SEC = require('../../core/security');
const { seal, open } = require('../../core/secrets');

const siteUrl = () => (process.env.SITE_URL || process.env.PUBLIC_ORIGIN || 'https://orbit.nx.sa').replace(/\/$/, '');
const newToken = () => crypto.randomBytes(32).toString('hex');
async function mailConfigured() {
  try {
    const mailer = require('../../services/mailer');
    await mailer.effective();
    return !!mailer.status().configured;
  } catch (_) { return false; }
}
async function sendMail(to, subject, text) {
  try {
    const mailer = require('../../services/mailer');
    const out = await mailer.send({ to, subject, text });
    return !!(out && out.ok);
  } catch (_) { return false; }
}

// ---------- team ----------
async function listTeam(tenant) {
  const users = (await query(
    `SELECT id, email, name, role, status, last_login_at, created_at,
       failed_logins, locked_until, (totp_enabled_at IS NOT NULL) AS mfa_enabled
       FROM saas_tenant_users WHERE tenant_id=$1 ORDER BY id`, [tenant.id])).rows;
  const invites = (await query(
    `SELECT id, email, role, expires_at, accepted_at, revoked_at, invited_by, created_at
       FROM saas_tenant_invites WHERE tenant_id=$1 ORDER BY id DESC LIMIT 50`,
    [tenant.id])).rows;
  return { ok: true,
    users: users.map(u => ({ id: Number(u.id), email: u.email, name: u.name, role: u.role,
      status: u.status, last_login_at: u.last_login_at, created_at: u.created_at,
      failed_logins: Number(u.failed_logins || 0),
      locked: !!(u.locked_until && new Date(u.locked_until) > new Date()),
      locked_until: u.locked_until || null, mfa_enabled: !!u.mfa_enabled })),
    invites: invites.map(i => ({ id: Number(i.id), email: i.email, role: i.role,
      expires_at: i.expires_at, accepted_at: i.accepted_at, revoked_at: i.revoked_at,
      invited_by: i.invited_by, created_at: i.created_at,
      state: i.accepted_at ? 'accepted' : i.revoked_at ? 'revoked'
        : new Date(i.expires_at) <= new Date() ? 'expired' : 'pending' })) };
}
async function inviteUser(tenant, inviter, ent, input = {}) {
  const email = S.validateEmail(input.email);
  const role = ['admin', 'staff'].includes(input.role) ? input.role : 'staff';
  const existing = (await query(
    'SELECT id FROM saas_tenant_users WHERE tenant_id=$1 AND lower(email)=$2',
    [tenant.id, email])).rows[0];
  if (existing) S.fail(409, 'this email is already a member of the business', 'already_member');
  const usage = await S.usageFor(tenant.id);
  S.assertLimit(ent, usage, 'users');
  const token = newToken();
  const invite = await tx(async (db) => {
    await db.query(`UPDATE saas_tenant_invites SET revoked_at=now()
      WHERE tenant_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND revoked_at IS NULL`,
    [tenant.id, email]);
    const row = (await db.query(
      `INSERT INTO saas_tenant_invites(tenant_id, email, role, token_hash, invited_by, expires_at)
       VALUES ($1,$2,$3,$4,$5, now() + interval '7 days') RETURNING *`,
      [tenant.id, email, role, S.sha256(token), inviter.email])).rows[0];
    await S.auditSaas(db, `tenant:${inviter.email}`, tenant.id, 'team.invite', { email, role, entity_type: 'team_invite', entity_id: row.id });
    return row;
  });
  const link = `${siteUrl()}/app/#/invite?token=${token}`;
  const configured = await mailConfigured();
  const sent = configured && await sendMail(email,
    `دعوة للانضمام إلى «${tenant.name}» على NX Orbit`,
    `دعاك ${inviter.name || inviter.email} للانضمام إلى لوحة «${tenant.name}» بدور ${role === 'admin' ? 'مدير' : 'موظف'}. أكمل إنشاء حسابك من هذا الرابط خلال 7 أيام:\n${link}`);
  return { ok: true, invite: { id: Number(invite.id), email, role,
      expires_at: invite.expires_at },
    invite_link: link, mail_configured: configured, mail_sent: sent,
    note_ar: sent ? 'أُرسلت الدعوة بالبريد، ويمكنك أيضًا نسخ الرابط وإرساله بنفسك.'
      : 'البريد غير مهيأ للإرسال من المنصة حاليًا؛ انسخ رابط الدعوة وأرسله بنفسك. الرابط صالح 7 أيام.' };
}
async function revokeInvite(tenant, inviter, inviteId) {
  const row = (await query(
    `UPDATE saas_tenant_invites SET revoked_at=now()
      WHERE tenant_id=$1 AND id=$2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id`,
    [tenant.id, Number(inviteId) || 0])).rows[0];
  if (!row) S.fail(404, 'invite not found', 'not_found');
  await S.auditSaas({ query }, `tenant:${inviter.email}`, tenant.id, 'team.invite_revoke',
    { entity_type: 'team_invite', entity_id: row.id });
  return { ok: true };
}
async function acceptInvite(input = {}) {
  const token = String(input.token || '');
  if (!token) S.fail(400, 'invite token is required', 'bad_token');
  const invite = (await query(
    `SELECT i.*, t.name AS tenant_name, t.slug AS tenant_slug, t.status AS tenant_status
       FROM saas_tenant_invites i JOIN saas_tenants t ON t.id=i.tenant_id
      WHERE i.token_hash=$1`, [S.sha256(token)])).rows[0];
  if (!invite || invite.revoked_at || invite.accepted_at) {
    S.fail(404, 'this invite is not valid', 'invite_invalid');
  }
  if (new Date(invite.expires_at) <= new Date()) {
    S.fail(410, 'this invite has expired; ask the business owner for a new one', 'invite_expired');
  }
  if (input.preview) {
    return { ok: true, preview: true, email: invite.email, role: invite.role,
      tenant: { name: invite.tenant_name, slug: invite.tenant_slug },
      expires_at: invite.expires_at };
  }
  const name = S.clean(input.name, 120);
  if (!name) S.fail(400, 'name is required');
  const password = String(input.password || '');
  const problem = SEC.passwordProblem(password, invite.email);
  if (problem) S.fail(400, problem, 'weak_password');
  const hash = await hashPassword(password);
  try {
    return await tx(async (db) => {
      const claimed = (await db.query(
        `UPDATE saas_tenant_invites SET accepted_at=now()
          WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING *`,
        [invite.id])).rows[0];
      if (!claimed) S.fail(409, 'this invite was already used', 'invite_used');
      const user = (await db.query(
        `INSERT INTO saas_tenant_users(tenant_id, email, password_hash, name, role)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [invite.tenant_id, invite.email, hash, name, invite.role])).rows[0];
      const session = await S.newSession(db, user.id, input.remember ? 60 : S.SESSION_DAYS, input._ua);
      await S.auditSaas(db, `tenant:${invite.email}`, invite.tenant_id, 'team.invite_accept',
        { role: invite.role, entity_type: 'team_member', entity_id: user.id });
      const tenant = await S.tenantById(invite.tenant_id, db);
      return { tenant, user, token: session };
    });
  } catch (e) {
    if (e && e.code === '23505') S.fail(409, 'this email is already a member', 'already_member');
    throw e;
  }
}
async function updateMember(tenant, actor, memberId, input = {}) {
  const member = (await query(
    'SELECT * FROM saas_tenant_users WHERE tenant_id=$1 AND id=$2',
    [tenant.id, Number(memberId) || 0])).rows[0];
  if (!member) S.fail(404, 'member not found', 'not_found');
  const role = input.role === undefined ? member.role : input.role;
  const status = input.status === undefined ? member.status : input.status;
  const name = input.name === undefined ? member.name : S.clean(input.name, 120);
  if (!['owner', 'admin', 'staff'].includes(role)) S.fail(400, 'role must be owner, admin or staff');
  // An admin manages the team like admin users.manage, but only the owner
  // touches an owner account or grants the owner role.
  if (actor.role !== 'owner' && (member.role === 'owner' || role === 'owner')) {
    S.fail(403, 'only the business owner can change an owner account', 'forbidden_role');
  }
  if (!['active', 'disabled'].includes(status)) S.fail(400, 'status must be active or disabled');
  if (!name) S.fail(400, 'name is required');
  if (Number(member.id) === Number(actor.id) && (role !== member.role || status !== 'active')) {
    S.fail(409, 'you cannot change your own role or disable yourself', 'self_change');
  }
  if (member.role === 'owner' && (role !== 'owner' || status !== 'active')) {
    const owners = (await query(
      `SELECT count(*)::int AS n FROM saas_tenant_users
        WHERE tenant_id=$1 AND role='owner' AND status='active'`, [tenant.id])).rows[0].n;
    if (owners <= 1) S.fail(409, 'the business must keep at least one active owner', 'last_owner');
  }
  // Owner-set password (team parity): validated like any password, and
  // the member's sessions end so the old password stops working at once.
  let passwordHash = null;
  const newPassword = input.password ?? input.new_password;
  if (newPassword !== undefined && newPassword !== '') {
    const problem = SEC.passwordProblem(String(newPassword), member.email);
    if (problem) S.fail(400, problem, 'weak_password');
    passwordHash = await hashPassword(String(newPassword));
  }
  const unlock = input.unlock === true;
  const row = await tx(async (db) => {
    const r = (await db.query(
      `UPDATE saas_tenant_users SET role=$3, status=$4, name=$5,
         password_hash=COALESCE($6, password_hash),
         failed_logins=CASE WHEN $7 THEN 0 ELSE failed_logins END,
         locked_until=CASE WHEN $7 THEN NULL ELSE locked_until END,
         updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [tenant.id, member.id, role, status, name, passwordHash, unlock])).rows[0];
    if (status === 'disabled' || passwordHash) {
      await db.query('DELETE FROM saas_tenant_sessions WHERE tenant_user_id=$1', [member.id]);
    }
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'team.member_update',
      { member: member.email, role, status, name_changed: name !== member.name,
        password_set: !!passwordHash, unlocked: unlock });
    return r;
  });
  return { ok: true, user: { ...S.presentUser(row),
    failed_logins: Number(row.failed_logins || 0),
    locked: !!(row.locked_until && new Date(row.locked_until) > new Date()),
    locked_until: row.locked_until || null } };
}

// ---------- password reset / change ----------
async function forgotPassword(input = {}) {
  const email = String(input.email || '').trim().toLowerCase();
  const slug = input.slug ? String(input.slug).trim().toLowerCase() : null;
  const configured = await mailConfigured();
  // Generic answer either way: this endpoint must not reveal who has an
  // account. A reset link only ever travels by email.
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    const rows = (await query(
      `SELECT u.id, u.email, u.name, t.name AS tenant_name, t.slug AS tenant_slug
         FROM saas_tenant_users u JOIN saas_tenants t ON t.id=u.tenant_id
        WHERE lower(u.email)=$1 AND u.status='active' ${slug ? 'AND t.slug=$2' : ''} LIMIT 5`,
      slug ? [email, slug] : [email])).rows;
    for (const u of rows) {
      const token = newToken();
      await query(
        `INSERT INTO saas_password_resets(tenant_user_id, token_hash, expires_at)
         VALUES ($1,$2, now() + interval '1 hour')`, [u.id, S.sha256(token)]);
      if (configured) {
        await sendMail(u.email, 'إعادة تعيين كلمة مرور لوحة NX Orbit',
          `طلبت إعادة تعيين كلمة مرور حسابك في «${u.tenant_name}». الرابط صالح ساعة واحدة:\n${siteUrl()}/app/#/reset?token=${token}\nإن لم تطلب ذلك فتجاهل هذه الرسالة.`);
      }
    }
  }
  return { ok: true, mail_configured: configured,
    note_ar: configured
      ? 'إن كان البريد مسجلًا لدينا فستصلك رسالة إعادة تعيين خلال دقائق. تحقق من مجلد الرسائل غير المرغوبة أيضًا.'
      : 'إرسال البريد غير مهيأ من المنصة حاليًا، فلا يمكن إرسال رابط إعادة التعيين تلقائيًا. تواصل مع إدارة المنصة لإعادة تعيين كلمة مرورك.' };
}
async function resetPassword(input = {}) {
  const token = String(input.token || '');
  if (!token) S.fail(400, 'reset token is required', 'bad_token');
  const row = (await query(
    `SELECT r.*, u.email, u.tenant_id FROM saas_password_resets r
       JOIN saas_tenant_users u ON u.id=r.tenant_user_id WHERE r.token_hash=$1`,
    [S.sha256(token)])).rows[0];
  if (!row || row.used_at) S.fail(404, 'this reset link is not valid', 'reset_invalid');
  if (new Date(row.expires_at) <= new Date()) {
    S.fail(410, 'this reset link has expired; request a new one', 'reset_expired');
  }
  const password = String(input.password || '');
  const problem = SEC.passwordProblem(password, row.email);
  if (problem) S.fail(400, problem, 'weak_password');
  const hash = await hashPassword(password);
  await tx(async (db) => {
    const claimed = (await db.query(
      `UPDATE saas_password_resets SET used_at=now()
        WHERE id=$1 AND used_at IS NULL RETURNING id`, [row.id])).rows[0];
    if (!claimed) S.fail(409, 'this reset link was already used', 'reset_used');
    await db.query('UPDATE saas_tenant_users SET password_hash=$2, updated_at=now() WHERE id=$1',
      [row.tenant_user_id, hash]);
    await db.query('DELETE FROM saas_tenant_sessions WHERE tenant_user_id=$1',
      [row.tenant_user_id]);
    await S.auditSaas(db, `tenant:${row.email}`, row.tenant_id, 'account.password_reset', { entity_type: 'tenant_user', entity_id: row.tenant_user_id });
  });
  return { ok: true };
}
async function changePassword(tenant, user, input = {}, currentToken = null) {
  const row = (await query('SELECT * FROM saas_tenant_users WHERE id=$1 AND tenant_id=$2',
    [user.id, tenant.id])).rows[0];
  if (!row) S.fail(404, 'user not found', 'not_found');
  const ok = await verifyPassword(String(input.current_password || ''), row.password_hash)
    .catch(() => false);
  if (!ok) S.fail(401, 'current password is incorrect', 'bad_credentials');
  const password = String(input.new_password || '');
  const problem = SEC.passwordProblem(password, row.email);
  if (problem) S.fail(400, problem, 'weak_password');
  const hash = await hashPassword(password);
  const ended = await tx(async (db) => {
    await db.query('UPDATE saas_tenant_users SET password_hash=$2, updated_at=now() WHERE id=$1',
      [row.id, hash]);
    // Admin parity: changing the password ends every other session.
    const r = currentToken
      ? await db.query('DELETE FROM saas_tenant_sessions WHERE tenant_user_id=$1 AND token_hash<>$2',
        [row.id, S.sha256(currentToken)])
      : await db.query('DELETE FROM saas_tenant_sessions WHERE tenant_user_id=$1', [row.id]);
    await S.auditSaas(db, `tenant:${row.email}`, tenant.id, 'account.password_change',
      { entity_type: 'tenant_user', entity_id: row.id, other_sessions_ended: r.rowCount });
    return r.rowCount;
  });
  return { ok: true, other_sessions_ended: ended };
}


// ---------- two-factor authentication (admin parity, migration 093) ----------
// Same mechanism and contract shapes as the admin panel (core/users):
// sealed TOTP secret, QR enrolment, replay protection, hashed single-use
// recovery codes, password+code to disable/regenerate, manager reset for
// a member who lost their phone. No tenant-wide require-2FA policy exists
// in admin for tenants, so `required` is false and enrolment is voluntary.
async function mfaStatus(tenant, user) {
  const u = (await query(
    'SELECT totp_enabled_at FROM saas_tenant_users WHERE tenant_id=$1 AND id=$2',
    [tenant.id, user.id])).rows[0] || {};
  const left = (await query(
    'SELECT count(*)::int AS n FROM saas_tenant_recovery_codes WHERE tenant_user_id=$1 AND used_at IS NULL',
    [user.id])).rows[0].n;
  return { enabled: !!u.totp_enabled_at, enabled_at: u.totp_enabled_at || null,
    recovery_codes_left: left, required: false };
}
async function mfaSetup(tenant, user) {
  const QR = require('qrcode');
  const u = (await query(
    'SELECT email, totp_enabled_at FROM saas_tenant_users WHERE tenant_id=$1 AND id=$2',
    [tenant.id, user.id])).rows[0];
  if (!u) S.fail(404, 'user not found', 'not_found');
  if (u.totp_enabled_at) S.fail(409, 'two-factor is already on', 'conflict');
  const secret = SEC.newTotpSecret();
  await query('UPDATE saas_tenant_users SET totp_pending_secret=$3 WHERE tenant_id=$1 AND id=$2',
    [tenant.id, user.id, seal(secret)]);
  const uri = SEC.otpauthUri(secret, u.email, 'NX Orbit');
  return { secret, otpauth_uri: uri,
    qr: await QR.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: 'M' }) };
}
async function issueRecoveryCodes(db, userId) {
  const codes = SEC.newRecoveryCodes();
  await db.query('DELETE FROM saas_tenant_recovery_codes WHERE tenant_user_id=$1', [userId]);
  for (const c of codes) {
    await db.query('INSERT INTO saas_tenant_recovery_codes(tenant_user_id, code_hash) VALUES ($1,$2)',
      [userId, SEC.hashCode(c)]);
  }
  return codes;
}
async function mfaEnable(tenant, user, input = {}) {
  return tx(async (db) => {
    const u = (await db.query(
      'SELECT * FROM saas_tenant_users WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
      [tenant.id, user.id])).rows[0];
    if (!u) S.fail(404, 'user not found', 'not_found');
    if (u.totp_enabled_at) S.fail(409, 'two-factor is already on', 'conflict');
    const secret = open(u.totp_pending_secret);
    if (!secret) S.fail(400, 'start the setup first', 'bad_request');
    const st = SEC.verifyTotp(secret, input.code);
    if (st == null) S.fail(400, 'invalid code: check the time on your phone and try again', 'invalid_code');
    await db.query(`UPDATE saas_tenant_users SET totp_secret=$3, totp_pending_secret=NULL,
        totp_enabled_at=now(), totp_last_step=$4 WHERE tenant_id=$1 AND id=$2`,
    [tenant.id, user.id, seal(secret), st]);
    const codes = await issueRecoveryCodes(db, u.id);
    await S.auditSaas(db, `tenant:${u.email}`, tenant.id, 'auth.mfa_enable',
      { entity_type: 'tenant_user', entity_id: u.id });
    return { ok: true, recovery_codes: codes };
  });
}
async function verifyOwnSecondFactor(db, tenant, u, input = {}) {
  if (!(await verifyPassword(String(input.password || ''), u.password_hash).catch(() => false))) {
    S.fail(400, 'password is wrong', 'bad_request');
  }
  const st = SEC.verifyTotp(open(u.totp_secret), input.code, u.totp_last_step);
  if (st == null) S.fail(400, 'invalid code', 'invalid_code');
  await db.query('UPDATE saas_tenant_users SET totp_last_step=$3 WHERE tenant_id=$1 AND id=$2',
    [tenant.id, u.id, st]);
}
async function mfaDisable(tenant, user, input = {}) {
  return tx(async (db) => {
    const u = (await db.query(
      'SELECT * FROM saas_tenant_users WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
      [tenant.id, user.id])).rows[0];
    if (!u) S.fail(404, 'user not found', 'not_found');
    if (!u.totp_enabled_at) S.fail(409, 'two-factor is off', 'conflict');
    await verifyOwnSecondFactor(db, tenant, u, input);
    await db.query(`UPDATE saas_tenant_users SET totp_secret=NULL, totp_pending_secret=NULL,
        totp_enabled_at=NULL, totp_last_step=NULL WHERE tenant_id=$1 AND id=$2`,
    [tenant.id, user.id]);
    await db.query('DELETE FROM saas_tenant_recovery_codes WHERE tenant_user_id=$1', [u.id]);
    await S.auditSaas(db, `tenant:${u.email}`, tenant.id, 'auth.mfa_disable',
      { entity_type: 'tenant_user', entity_id: u.id });
    return { ok: true };
  });
}
async function mfaNewRecoveryCodes(tenant, user, input = {}) {
  return tx(async (db) => {
    const u = (await db.query(
      'SELECT * FROM saas_tenant_users WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
      [tenant.id, user.id])).rows[0];
    if (!u) S.fail(404, 'user not found', 'not_found');
    if (!u.totp_enabled_at) S.fail(409, 'two-factor is off', 'conflict');
    await verifyOwnSecondFactor(db, tenant, u, input);
    const codes = await issueRecoveryCodes(db, u.id);
    await S.auditSaas(db, `tenant:${u.email}`, tenant.id, 'auth.mfa_recovery_codes',
      { entity_type: 'tenant_user', entity_id: u.id });
    return { ok: true, recovery_codes: codes };
  });
}
/** A manager resets another member's two-factor (lost phone), like admin.
 *  Foreign member id answers 404; resetting your own is refused. */
async function resetMemberMfa(tenant, actor, memberId) {
  if (Number(memberId) === Number(actor.id)) {
    S.fail(400, 'use your own account page for your two-factor', 'bad_request');
  }
  return tx(async (db) => {
    const r = await db.query(`UPDATE saas_tenant_users SET totp_secret=NULL,
        totp_pending_secret=NULL, totp_enabled_at=NULL, totp_last_step=NULL,
        failed_logins=0, locked_until=NULL
        WHERE tenant_id=$1 AND id=$2 RETURNING id, email`,
    [tenant.id, Number(memberId) || 0]);
    if (!r.rows[0]) S.fail(404, 'member not found', 'not_found');
    await db.query('DELETE FROM saas_tenant_recovery_codes WHERE tenant_user_id=$1', [r.rows[0].id]);
    await db.query('DELETE FROM saas_tenant_sessions WHERE tenant_user_id=$1', [r.rows[0].id]);
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'auth.mfa_reset',
      { entity_type: 'tenant_user', entity_id: r.rows[0].id, member: r.rows[0].email });
    return { ok: true };
  });
}

// ---------- custom domain ----------
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
function domainInstructions(tenant) {
  if (!tenant.custom_domain) return null;
  return {
    domain: tenant.custom_domain, status: tenant.domain_status || 'none',
    verified_at: tenant.domain_verified_at || null,
    txt: { host: `_orbit-verify.${tenant.custom_domain}`, type: 'TXT',
      value: tenant.domain_verify_token ? `orbit-verify=${tenant.domain_verify_token}` : null },
    point: { type: 'CNAME', host: tenant.custom_domain, value: S.BASE_DOMAIN(),
      note_ar: 'وجّه الدومين (أو www) بسجل CNAME إلى orbit.nx.sa. للدومين الرئيسي بدون www استخدم ALIAS/ANAME إن أتاحه مزود DNS لديك، أو وجّه www وحوّل الرئيسي إليه.' },
    wildcard_note_ar: 'رابطك الحالي orbit.nx.sa/' + tenant.slug + ' يعمل دائمًا. النطاق الفرعي ' +
      tenant.slug + '.orbit.nx.sa يحتاج سجل DNS عامًا من إدارة المنصة (انظر التوثيق) ولا يتطلب منك شيئًا.',
  };
}
async function setDomain(tenant, actor, input = {}) {
  const domain = String(input.domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!DOMAIN_RE.test(domain)) S.fail(400, 'enter a valid domain like shop.example.sa', 'invalid_domain');
  const base = S.BASE_DOMAIN();
  if (domain === base || domain.endsWith(`.${base}`)) {
    S.fail(400, 'this domain belongs to the platform; choose your own domain', 'platform_domain');
  }
  const taken = (await query(
    'SELECT id FROM saas_tenants WHERE custom_domain=$1 AND id <> $2', [domain, tenant.id])).rows[0];
  if (taken) S.fail(409, 'this domain is already connected to another business', 'domain_taken');
  const token = crypto.randomBytes(16).toString('hex');
  const row = await tx(async (db) => {
    const r = (await db.query(
      `UPDATE saas_tenants SET custom_domain=$2, domain_status='pending',
         domain_verify_token=$3, domain_verified_at=NULL, updated_at=now()
        WHERE id=$1 RETURNING *`, [tenant.id, domain, token])).rows[0];
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'domain.set', { domain, entity_type: 'domain', entity_id: domain });
    return r;
  });
  return { ok: true, tenant: S.presentTenant(row), instructions: domainInstructions(row) };
}
async function verifyDomain(tenant, actor, resolver = dns) {
  const fresh = await S.tenantById(tenant.id);
  if (!fresh.custom_domain || !fresh.domain_verify_token) {
    S.fail(400, 'set a custom domain first', 'no_domain');
  }
  const expected = `orbit-verify=${fresh.domain_verify_token}`;
  let found = false; let error = null;
  for (const host of [`_orbit-verify.${fresh.custom_domain}`, fresh.custom_domain]) {
    try {
      const records = await resolver.resolveTxt(host);
      if (records.some(parts => parts.join('').trim() === expected)) { found = true; break; }
    } catch (e) { error = e.code || e.message; }
  }
  const row = await tx(async (db) => {
    const r = (await db.query(
      `UPDATE saas_tenants SET domain_status=$2,
         domain_verified_at=CASE WHEN $2='verified' THEN now() ELSE domain_verified_at END,
         domain_checked_at=now(), updated_at=now() WHERE id=$1 RETURNING *`,
      [tenant.id, found ? 'verified' : 'failed'])).rows[0];
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id,
      found ? 'domain.verified' : 'domain.verify_failed', { domain: fresh.custom_domain, entity_type: 'domain', entity_id: fresh.custom_domain });
    return r;
  });
  return { ok: true, verified: found, tenant: S.presentTenant(row),
    instructions: domainInstructions(row),
    note_ar: found
      ? 'تم التحقق من ملكية الدومين. وجّه سجل CNAME كما هو موضح وسيعمل متجرك على دومينك بعد انتشار DNS وإصدار الشهادة.'
      : 'لم نجد سجل TXT المطلوب بعد. تأكد من إضافته كما هو موضح تمامًا، وانتظر انتشار DNS (قد يستغرق حتى ساعات) ثم أعد التحقق.',
    dns_error: found ? null : error };
}
async function removeDomain(tenant, actor) {
  const row = await tx(async (db) => {
    const r = (await db.query(
      `UPDATE saas_tenants SET custom_domain=NULL, domain_status='none',
         domain_verify_token=NULL, domain_verified_at=NULL, updated_at=now()
        WHERE id=$1 RETURNING *`, [tenant.id])).rows[0];
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'domain.remove', { entity_type: 'domain' });
    return r;
  });
  return { ok: true, tenant: S.presentTenant(row) };
}

// ---------- assistant (MCP/API) tokens ----------
// Admin-parity contracts (core/users connector keys, tenant-scoped): one
// named key per assistant with its client type, permission preset, expiry
// and revocation. Presets derive the stored scopes; the connector link
// carries the token itself and is shown once, at creation — the list only
// ever shows the template, because tokens are stored hashed.
const TOKEN_SCOPES = ['read', 'content.write', 'design.write'];
const MCP_CLIENT_TYPES = [
  { key: 'muse', label_ar: 'Muse', label_en: 'Muse',
    how_ar: 'في Muse: الصق جزء المفتاح بعد ‎/mcp/tenant/‎ فقط في صفحة الإدخال الآمنة التي يجهزها لك، ولا ترسل الرابط كاملاً في المحادثة.' },
  { key: 'claude', label_ar: 'Claude', label_en: 'Claude',
    how_ar: 'في Claude: Settings ← Connectors ← Add custom connector، والصق رابط الموصل كاملاً.' },
  { key: 'chatgpt', label_ar: 'ChatGPT', label_en: 'ChatGPT',
    how_ar: 'في ChatGPT: أضف خادم MCP مخصصاً والصق رابط الموصل كاملاً. أدوات التعديل والنشر حسب حزمة الصلاحيات وباقتك.' },
  { key: 'custom', label_ar: 'مساعد آخر', label_en: 'Other assistant',
    how_ar: 'في أي مساعد يدعم MCP: أضف خادم MCP بعيداً (Streamable HTTP) برابط الموصل كاملاً، أو بالرابط الأساسي مع ترويسة Authorization: Bearer ثم المفتاح.' },
];
const MCP_PRESETS = {
  full: { scopes: ['read', 'content.write', 'design.write'], label_ar: 'كاملة',
    description_ar: 'كل ما يقدر عليه مساعدك على منشأتك: يقرأ الطلبات والعملاء والمالية، ويكتب المحتوى وينفذ العمل المجدول، ويصمم صفحتك وينشرها. اخترها فقط لمساعد تثق به تماماً.' },
  content: { scopes: ['read', 'content.write'], label_ar: 'المحتوى والمدونة والسوشال',
    description_ar: 'يقرأ بيانات منشأتك ويكتب المحتوى والمدونة والسوشال وينفذ العمل المجدول، بدون تصميم الصفحة أو نشرها.' },
  landing: { scopes: ['read', 'design.write'], label_ar: 'تصميم الصفحة والتسويق',
    description_ar: 'يقرأ بيانات منشأتك ويصمم صفحتك وينشر التصميم، بدون كتابة محتوى المدونة والسوشال أو تنفيذ العمل المجدول.' },
  read_only: { scopes: ['read'], label_ar: 'قراءة فقط',
    description_ar: 'يقرأ فقط ولا يغيّر شيئاً: نظرة عامة وطلبات وعملاء وفواتير حسب وحدات باقتك.' },
};
const MCP_EXPIRY_DAYS = [30, 90, 180, 365, 0]; // 0 = no expiry
const mcpUrl = () => `${siteUrl()}/mcp/tenant`;
const normaliseClientType = (v) => {
  const raw = String(v || 'custom').trim().toLowerCase();
  if (raw === 'fares') return 'muse'; // legacy name, as in admin
  if (raw === 'tenant' || raw === 'env') return 'custom'; // pre-091 default
  return MCP_CLIENT_TYPES.some((t) => t.key === raw) ? raw : null;
};
const presetOfScopes = (scopes) => {
  const set = new Set(scopes || []);
  for (const [key, preset] of Object.entries(MCP_PRESETS)) {
    if (preset.scopes.length === set.size && preset.scopes.every((x) => set.has(x))) return key;
  }
  return 'custom';
};
const tokenState = (r) => (r.revoked_at ? 'revoked'
  : r.expires_at && new Date(r.expires_at) <= new Date() ? 'expired' : 'active');
function presentApiToken(r) {
  const clientType = normaliseClientType(r.client_type) || 'custom';
  const type = MCP_CLIENT_TYPES.find((t) => t.key === clientType);
  const preset = presetOfScopes(r.scopes);
  const state = tokenState(r);
  return { id: Number(r.id), name: r.name, client_type: clientType,
    client_type_label_ar: type.label_ar, preset, permission_preset: preset,
    preset_label_ar: MCP_PRESETS[preset] ? MCP_PRESETS[preset].label_ar : 'مخصصة',
    scopes: r.scopes || [], state, active: state === 'active',
    created_at: r.created_at, created_by: r.created_by || null,
    last_used_at: r.last_used_at, expires_at: r.expires_at,
    revoked_at: r.revoked_at,
    // The real link embeds the token and is shown once at creation; the
    // stored hash can never reproduce it, so the list shows the template.
    connector_url: `${mcpUrl()}/<token>`, mcp_url: mcpUrl() };
}
function parseExpiryDays(v, { required = false } = {}) {
  if (v === undefined) return required ? 0 : undefined; // undefined = keep
  if (v === null || v === '' || Number(v) === 0) return 0;
  const days = Number(v);
  if (!MCP_EXPIRY_DAYS.includes(days)) {
    S.fail(400, `expires_days must be one of ${MCP_EXPIRY_DAYS.join(', ')} (0 = no expiry)`);
  }
  return days;
}
function parsePreset(input) {
  const raw = input.preset ?? input.permission_preset;
  if (raw === undefined) return undefined;
  const preset = String(raw || '').trim().toLowerCase();
  if (!(preset in MCP_PRESETS)) {
    S.fail(400, `preset must be one of ${Object.keys(MCP_PRESETS).join(', ')}`);
  }
  return preset;
}
async function listApiTokens(tenant) {
  const rows = (await query(
    `SELECT id, name, client_type, scopes, last_used_at, expires_at, revoked_at, created_by, created_at
       FROM saas_tenant_api_tokens WHERE tenant_id=$1 ORDER BY created_at DESC, id DESC LIMIT 100`,
    [tenant.id])).rows;
  const tokens = rows.map(presentApiToken);
  // Executor pass registry + pinned worker, same payload the admin MCP page
  // merges in from content connections; absent content setup is not an error.
  let passRegistry = []; let worker = null;
  try {
    const CTC = require('../content/connections');
    const conf = await CTC.raw({ query }, tenant.id);
    passRegistry = await CTC.passRegistry(conf, tenant.id);
    const info = await CTC.workerInfo(conf, tenant.id);
    worker = { token_id: CTC.workerTokenId(conf),
      poll_times: CTC.pollTimes(conf), standby_times: CTC.standbyTimes(conf),
      connection_id: info.connection_id, name: info.name,
      client_type: normaliseClientType(info.client_type), eligible: info.eligible };
  } catch (_) { /* registry is enrichment, never blocks the token list */ }
  return { ok: true, mcp_url: mcpUrl(), connector_url_template: `${mcpUrl()}/<token>`,
    tokens, items: tokens,
    client_types: MCP_CLIENT_TYPES,
    client_type_keys: MCP_CLIENT_TYPES.map((t) => t.key),
    permission_presets: Object.entries(MCP_PRESETS).map(([key, p]) => ({
      key, label_ar: p.label_ar, description_ar: p.description_ar, scopes: p.scopes })),
    permission_preset_keys: Object.keys(MCP_PRESETS),
    expiry_days_options: MCP_EXPIRY_DAYS,
    pass_registry: passRegistry, worker };
}
async function createApiToken(tenant, actor, ent, input = {}) {
  const name = S.clean(input.name, 80);
  if (!name) S.fail(400, 'name the assistant connection, e.g. "Claude" or "ChatGPT"');
  const clientType = normaliseClientType(input.client_type);
  if (!clientType) {
    S.fail(400, `client_type must be one of ${MCP_CLIENT_TYPES.map((t) => t.key).join(', ')}`);
  }
  let preset = parsePreset(input);
  let scopes;
  if (Array.isArray(input.scopes)) { // legacy explicit scopes stay accepted
    scopes = [...new Set(input.scopes.filter((s) => TOKEN_SCOPES.includes(s)))];
    if (!scopes.length) S.fail(400, `scopes must include one of ${TOKEN_SCOPES.join(', ')}`);
    // A writing assistant must read its work first (executor status, run
    // instructions): write scopes imply read, as migration 091 backfilled.
    if (!scopes.includes('read')) scopes.unshift('read');
    preset = presetOfScopes(scopes);
  } else {
    preset = preset || 'full';
    scopes = MCP_PRESETS[preset].scopes;
  }
  const days = parseExpiryDays(input.expires_days, { required: true });
  const token = `orb_tenant_${newToken()}`;
  const row = await tx(async (db) => {
    if (input.revoke_others) {
      // Rotation is per client type, as in admin: replacing a Claude key
      // never stops Muse or ChatGPT.
      const old = (await db.query(
        `UPDATE saas_tenant_api_tokens SET revoked_at=now()
          WHERE tenant_id=$1 AND client_type=$2 AND revoked_at IS NULL
          RETURNING id, name`, [tenant.id, clientType])).rows;
      for (const o of old) {
        await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'mcp.token_revoke',
          { name: o.name, client_type: clientType, reason: 'rotated',
            entity_type: 'api_token', entity_id: o.id });
      }
    }
    const usage = await S.usageFor(tenant.id, db);
    S.assertLimit(ent, usage, 'api_tokens');
    const r = (await db.query(
      `INSERT INTO saas_tenant_api_tokens(tenant_id, name, client_type, token_hash, scopes, expires_at, created_by)
       VALUES ($1,$2,$3,$4,$5, CASE WHEN $6::int = 0 THEN NULL
         ELSE now() + make_interval(days => $6) END, $7) RETURNING *`,
      [tenant.id, name, clientType, S.sha256(token), scopes, days, actor.email])).rows[0];
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'mcp.token_create',
      { name, client_type: clientType, preset, scopes, expires_days: days || null,
        entity_type: 'api_token', entity_id: r.id,
        after: { name, client_type: clientType, preset, scopes, expires_at: r.expires_at } });
    return r;
  });
  return { ok: true, ...presentApiToken(row), token,
    connector_url: `${mcpUrl()}/${token}`,
    note_ar: 'انسخ المفتاح ورابط الموصل الآن؛ لن يظهرا مرة أخرى. الرابط فيه المفتاح، فعامله ككلمة مرور ولا تصوّره ولا ترسله في محادثة.' };
}
async function apiTokenRow(tenant, tokenId) {
  const row = (await query(
    'SELECT * FROM saas_tenant_api_tokens WHERE tenant_id=$1 AND id=$2',
    [tenant.id, Number(tokenId) || 0])).rows[0];
  if (!row) S.fail(404, 'token not found', 'not_found'); // foreign = missing
  return row;
}
async function updateApiToken(tenant, actor, tokenId, input = {}) {
  const before = await apiTokenRow(tenant, tokenId);
  let name = before.name;
  if (input.name !== undefined) {
    name = S.clean(input.name, 80);
    if (!name) S.fail(400, 'name must not be empty');
  }
  const preset = parsePreset(input);
  const scopes = preset ? MCP_PRESETS[preset].scopes : before.scopes;
  const days = parseExpiryDays(input.expires_days);
  const row = await tx(async (db) => {
    const r = (await db.query(
      `UPDATE saas_tenant_api_tokens SET name=$3, scopes=$4,
         expires_at=CASE WHEN $5::int IS NULL THEN expires_at
           WHEN $5 = 0 THEN NULL ELSE now() + make_interval(days => $5) END
        WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [tenant.id, before.id, name, scopes, days === undefined ? null : days])).rows[0];
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'mcp.token_update',
      { entity_type: 'api_token', entity_id: before.id,
        before: { name: before.name, preset: presetOfScopes(before.scopes),
          scopes: before.scopes, expires_at: before.expires_at },
        after: { name: r.name, preset: presetOfScopes(r.scopes),
          scopes: r.scopes, expires_at: r.expires_at } });
    return r;
  });
  return { ok: true, ...presentApiToken(row), item: presentApiToken(row) };
}
async function testApiToken(tenant, tokenId) {
  const r = await apiTokenRow(tenant, tokenId);
  const item = presentApiToken(r);
  const eligible = item.state === 'active' && item.scopes.includes('content.write');
  return { ok: item.state === 'active', status: item.state, state: item.state,
    id: item.id, name: item.name, client_type: item.client_type,
    client_type_label_ar: item.client_type_label_ar,
    preset: item.preset, permission_preset: item.preset, scopes: item.scopes,
    eligible, executor_eligible: eligible,
    created_at: item.created_at, last_used_at: item.last_used_at,
    expires_at: item.expires_at, mcp_url: mcpUrl() };
}
async function revokeApiToken(tenant, actor, tokenId) {
  const row = (await query(
    `UPDATE saas_tenant_api_tokens SET revoked_at=now()
      WHERE tenant_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING id, name, client_type`,
    [tenant.id, Number(tokenId) || 0])).rows[0];
  if (!row) S.fail(404, 'token not found', 'not_found');
  await S.auditSaas({ query }, `tenant:${actor.email}`, tenant.id, 'mcp.token_revoke',
    { name: row.name, client_type: normaliseClientType(row.client_type),
      entity_type: 'api_token', entity_id: row.id });
  return { ok: true, id: Number(row.id), state: 'revoked' };
}
/** Bearer/connector-link token -> {tenant, token} or null. Suspended tenants
 *  and tenants whose plan dropped the MCP module are refused by the caller. */
async function tenantByApiToken(token) {
  if (!token || !String(token).startsWith('orb_tenant_')) return null;
  const row = (await query(
    `SELECT k.id AS token_id, k.name AS token_name, k.client_type, k.scopes, t.*
       FROM saas_tenant_api_tokens k JOIN saas_tenants t ON t.id=k.tenant_id
      WHERE k.token_hash=$1 AND k.revoked_at IS NULL
        AND (k.expires_at IS NULL OR k.expires_at > now())`,
    [S.sha256(token)])).rows[0];
  if (!row) return null;
  await query('UPDATE saas_tenant_api_tokens SET last_used_at=now() WHERE id=$1', [row.token_id]);
  const { token_id, token_name, client_type, scopes, ...tenant } = row;
  return { tenant, token: { id: Number(token_id), name: token_name,
    client_type: normaliseClientType(client_type) || 'custom',
    preset: presetOfScopes(scopes), scopes: scopes || [] } };
}

module.exports = { mailConfigured, listTeam, inviteUser, revokeInvite, acceptInvite,
  updateMember, forgotPassword, resetPassword, changePassword,
  mfaStatus, mfaSetup, mfaEnable, mfaDisable, mfaNewRecoveryCodes, resetMemberMfa,
  domainInstructions, setDomain, verifyDomain, removeDomain,
  listApiTokens, createApiToken, updateApiToken, testApiToken, revokeApiToken,
  tenantByApiToken, TOKEN_SCOPES, MCP_CLIENT_TYPES, MCP_PRESETS, presentApiToken };
