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
    `SELECT id, email, name, role, status, last_login_at, created_at
       FROM saas_tenant_users WHERE tenant_id=$1 ORDER BY id`, [tenant.id])).rows;
  const invites = (await query(
    `SELECT id, email, role, expires_at, accepted_at, revoked_at, invited_by, created_at
       FROM saas_tenant_invites WHERE tenant_id=$1 ORDER BY id DESC LIMIT 50`,
    [tenant.id])).rows;
  return { ok: true,
    users: users.map(u => ({ id: Number(u.id), email: u.email, name: u.name, role: u.role,
      status: u.status, last_login_at: u.last_login_at, created_at: u.created_at })),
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
    await S.auditSaas(db, `tenant:${inviter.email}`, tenant.id, 'team.invite', { email, role });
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
    { invite_id: Number(row.id) });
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
      const session = await S.newSession(db, user.id, input.remember ? 60 : S.SESSION_DAYS);
      await S.auditSaas(db, `tenant:${invite.email}`, invite.tenant_id, 'team.invite_accept',
        { role: invite.role });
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
  if (!['owner', 'admin', 'staff'].includes(role)) S.fail(400, 'role must be owner, admin or staff');
  if (!['active', 'disabled'].includes(status)) S.fail(400, 'status must be active or disabled');
  if (Number(member.id) === Number(actor.id) && (role !== member.role || status !== 'active')) {
    S.fail(409, 'you cannot change your own role or disable yourself', 'self_change');
  }
  if (member.role === 'owner' && (role !== 'owner' || status !== 'active')) {
    const owners = (await query(
      `SELECT count(*)::int AS n FROM saas_tenant_users
        WHERE tenant_id=$1 AND role='owner' AND status='active'`, [tenant.id])).rows[0].n;
    if (owners <= 1) S.fail(409, 'the business must keep at least one active owner', 'last_owner');
  }
  const row = await tx(async (db) => {
    const r = (await db.query(
      `UPDATE saas_tenant_users SET role=$3, status=$4, updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [tenant.id, member.id, role, status])).rows[0];
    if (status === 'disabled') {
      await db.query('DELETE FROM saas_tenant_sessions WHERE tenant_user_id=$1', [member.id]);
    }
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'team.member_update',
      { member: member.email, role, status });
    return r;
  });
  return { ok: true, user: S.presentUser(row) };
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
    await S.auditSaas(db, `tenant:${row.email}`, row.tenant_id, 'account.password_reset', {});
  });
  return { ok: true };
}
async function changePassword(tenant, user, input = {}) {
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
  await tx(async (db) => {
    await db.query('UPDATE saas_tenant_users SET password_hash=$2, updated_at=now() WHERE id=$1',
      [row.id, hash]);
    await S.auditSaas(db, `tenant:${row.email}`, tenant.id, 'account.password_change', {});
  });
  return { ok: true };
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
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'domain.set', { domain });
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
      found ? 'domain.verified' : 'domain.verify_failed', { domain: fresh.custom_domain });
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
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'domain.remove', {});
    return r;
  });
  return { ok: true, tenant: S.presentTenant(row) };
}

// ---------- assistant (MCP/API) tokens ----------
const TOKEN_SCOPES = ['read', 'content.write', 'design.write'];
async function listApiTokens(tenant) {
  const rows = (await query(
    `SELECT id, name, scopes, last_used_at, expires_at, revoked_at, created_by, created_at
       FROM saas_tenant_api_tokens WHERE tenant_id=$1 ORDER BY id DESC LIMIT 50`,
    [tenant.id])).rows;
  return { ok: true, mcp_url: `${siteUrl()}/mcp/tenant`,
    items: rows.map(r => ({ id: Number(r.id), name: r.name, scopes: r.scopes,
      last_used_at: r.last_used_at, expires_at: r.expires_at, revoked_at: r.revoked_at,
      created_by: r.created_by, created_at: r.created_at })) };
}
async function createApiToken(tenant, actor, ent, input = {}) {
  const name = S.clean(input.name, 80);
  if (!name) S.fail(400, 'name the assistant connection, e.g. "Claude" or "ChatGPT"');
  const scopes = [...new Set((Array.isArray(input.scopes) ? input.scopes : ['read'])
    .filter(s => TOKEN_SCOPES.includes(s)))];
  if (!scopes.length) scopes.push('read');
  const usage = await S.usageFor(tenant.id);
  S.assertLimit(ent, usage, 'api_tokens');
  const token = `orb_tenant_${newToken()}`;
  const days = Number.isInteger(input.expires_days) && input.expires_days > 0
    ? Math.min(365, input.expires_days) : null;
  const row = await tx(async (db) => {
    const r = (await db.query(
      `INSERT INTO saas_tenant_api_tokens(tenant_id, name, token_hash, scopes, expires_at, created_by)
       VALUES ($1,$2,$3,$4, CASE WHEN $5::int IS NULL THEN NULL
         ELSE now() + make_interval(days => $5) END, $6) RETURNING *`,
      [tenant.id, name, S.sha256(token), scopes, days, actor.email])).rows[0];
    await S.auditSaas(db, `tenant:${actor.email}`, tenant.id, 'mcp.token_create',
      { name, scopes });
    return r;
  });
  return { ok: true, id: Number(row.id), name, scopes, token,
    mcp_url: `${siteUrl()}/mcp/tenant`,
    note_ar: 'انسخ المفتاح الآن؛ لن يظهر مرة أخرى. الصقه في مساعدك الذكي كرمز اتصال MCP.' };
}
async function revokeApiToken(tenant, actor, tokenId) {
  const row = (await query(
    `UPDATE saas_tenant_api_tokens SET revoked_at=now()
      WHERE tenant_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING id, name`,
    [tenant.id, Number(tokenId) || 0])).rows[0];
  if (!row) S.fail(404, 'token not found', 'not_found');
  await S.auditSaas({ query }, `tenant:${actor.email}`, tenant.id, 'mcp.token_revoke',
    { name: row.name });
  return { ok: true };
}
/** Bearer token -> {tenant, token} or null. Suspended tenants and tenants
 *  whose plan dropped the MCP module are refused by the caller. */
async function tenantByApiToken(token) {
  if (!token || !String(token).startsWith('orb_tenant_')) return null;
  const row = (await query(
    `SELECT k.id AS token_id, k.name AS token_name, k.scopes, t.*
       FROM saas_tenant_api_tokens k JOIN saas_tenants t ON t.id=k.tenant_id
      WHERE k.token_hash=$1 AND k.revoked_at IS NULL
        AND (k.expires_at IS NULL OR k.expires_at > now())`,
    [S.sha256(token)])).rows[0];
  if (!row) return null;
  await query('UPDATE saas_tenant_api_tokens SET last_used_at=now() WHERE id=$1', [row.token_id]);
  const { token_id, token_name, scopes, ...tenant } = row;
  return { tenant, token: { id: Number(token_id), name: token_name, scopes } };
}

module.exports = { mailConfigured, listTeam, inviteUser, revokeInvite, acceptInvite,
  updateMember, forgotPassword, resetPassword, changePassword,
  domainInstructions, setDomain, verifyDomain, removeDomain,
  listApiTokens, createApiToken, revokeApiToken, tenantByApiToken, TOKEN_SCOPES };
