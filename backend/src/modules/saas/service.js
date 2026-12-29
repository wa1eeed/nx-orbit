'use strict';
/* NX Orbit multi-tenant SaaS: tenant accounts, plans, entitlements.
 *
 * Model: a tenant is a business selling through Orbit (own subdomain
 * {slug}.orbit.nx.sa or a custom domain). The existing storefront is the
 * platform tenant (slug 'orbit', full entitlements, never suspended).
 * A tenant's plan (saas_plans) enables modules and sets limits; a super
 * admin may override either per tenant (saas_entitlement_overrides).
 * Tenant users sign in with their own cookie (orbit_tenant), separate from
 * the hub admin session (nx_hub) and storefront client accounts.
 *
 * Isolation rule: every tenant-scoped query filters by the session's
 * tenant_id; an id belonging to another tenant answers 404, never 403,
 * so ids cannot be probed across tenants.
 *
 * The tenant slug is the subscriber's username: their page lives at
 * orbit.nx.sa/{username} (path form, works today) and at
 * {username}.orbit.nx.sa once wildcard DNS exists; a verified custom
 * domain is the third form. Billing lives in ./billing, the wider panel
 * surfaces in ./panel, invites/resets/tokens in ./accounts.
 * Deliberately NOT built: impersonation (a super admin cannot sign in
 * as a tenant). */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const { HttpError } = require('../../lib/http');
const { hashPassword, verifyPassword } = require('../../lib/auth');
const SEC = require('../../core/security');

const fail = (s, m, c = 'bad_request', details) => {
  const e = new HttpError(s, m, c);
  if (details) e.details = details;
  throw e;
};
const clean = (v, max) => {
  if (v == null) return null;
  const s = String(v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim();
  return s ? s.slice(0, max) : null;
};
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sha256 = (t) => crypto.createHash('sha256').update(String(t || '')).digest('hex');
const BASE_DOMAIN = () => String(process.env.SAAS_BASE_DOMAIN || 'orbit.nx.sa').toLowerCase();
const TRIAL_DAYS = 14;
const SESSION_DAYS = 14;

// ---------- module + limit registry ----------
const MODULES = {
  services:           { name_ar: 'الخدمات', name_en: 'Services' },
  digital:            { name_ar: 'المنتجات الرقمية', name_en: 'Digital products' },
  physical:           { name_ar: 'المنتجات الملموسة', name_en: 'Physical products' },
  subscriptions:      { name_ar: 'الاشتراكات', name_en: 'Subscriptions' },
  bookings:           { name_ar: 'الحجوزات', name_en: 'Bookings' },
  blog:               { name_ar: 'المدونة', name_en: 'Blog' },
  'content-calendar': { name_ar: 'تقويم المحتوى', name_en: 'Content calendar' },
  social:             { name_ar: 'السوشال ميديا', name_en: 'Social media' },
  affiliate:          { name_ar: 'شركاء التسويق', name_en: 'Affiliate marketing' },
  mcp:                { name_ar: 'ربط الذكاء الاصطناعي (MCP)', name_en: 'AI connection (MCP)' },
  design:             { name_ar: 'تصميم الصفحة بالذكاء', name_en: 'AI page design' },
  verification:       { name_ar: 'مركز التحقق والرصد', name_en: 'Verification center' },
  analytics:          { name_ar: 'التحليلات والإحصاءات', name_en: 'Analytics & statistics' },
  media:              { name_ar: 'مكتبة الصور والمقاطع', name_en: 'Media library' },
  customers:          { name_ar: 'العملاء والعملاء المحتملون', name_en: 'Customers & leads' },
  finance:            { name_ar: 'المالية والفواتير', name_en: 'Finance & invoices' },
  tracking:           { name_ar: 'روابط التتبع', name_en: 'Tracking links' },
  campaigns:          { name_ar: 'الحملات التسويقية', name_en: 'Marketing campaigns' },
  emails:             { name_ar: 'المراسلات', name_en: 'Email center' },
  forms:              { name_ar: 'النماذج', name_en: 'Forms' },
  integrations:       { name_ar: 'التكاملات والبكسلات', name_en: 'Integrations & pixels' },
  commands:           { name_ar: 'الأوامر', name_en: 'Commands' },
};
const MODULE_KEYS = Object.keys(MODULES);
const LIMIT_KEYS = ['products', 'selling_plans', 'booking_services',
  'orders_per_month', 'bookings_per_month', 'users', 'content_items',
  'media_items', 'affiliate_partners', 'api_tokens', 'verify_runs_month'];
const ACTIVITIES = ['general', 'services', 'store', 'clinic', 'subscriptions'];
// Product kind -> the module that must be enabled to sell it.
const KIND_MODULE = { service: 'services', digital: 'digital', physical: 'physical' };

// Reserved usernames: every first path segment the platform itself serves
// (storefront, panel, admin, API, blog, assets) plus obvious system words.
// A username is orbit.nx.sa/{username}, so it can never shadow a platform page.
const RESERVED_SLUGS = new Set(['admin', 'app', 'api', 'www', 'blog', 'orbit', 'nx',
  'mail', 'support', 'help', 'login', 'register', 'signup', 'account', 'dashboard',
  'hub', 'mcp', 'assets', 'static', 'cdn', 'pay', 'checkout', 'en', 'ar', 'demo',
  'system', 'root', 'test', 'saas', 'tenants', 'plans', 'pricing', 'affiliate',
  'services', 'products', 'subscriptions', 'subscribe', 'booking', 'bookings',
  'inquiry', 'thanks', 'pay-order', 'orbit-assets', 'landing', 'legal', 't', 'go',
  'sitemap', 'robots', 'llms', 'favicon', 'settings', 'billing', 'team', 'domain',
  'orders', 'requests', 'leads', 'customers', 'forms', 'emails', 'media', 'content',
  'links', 'campaigns', 'analytics', 'verification-center', 'affiliates', 'referrals',
  'affiliate-program', 'invoices', 'payments', 'commissions', 'payouts', 'ai',
  'health', 'audit', 'commands', 'pages', 'social', 'calendar', 'verification',
  'invite', 'reset', 'forgot', 'onboarding', 'start', 'join', 'nx-orbit', 'orbit-nx']);
const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,30}$/; // username: 3-31 chars

function validateSlug(raw) {
  const slug = String(raw || '').trim().toLowerCase();
  if (!SLUG_RE.test(slug)) fail(400, 'username must be 3-31 chars: lowercase English letters, digits and hyphens, starting with a letter or digit', 'invalid_slug');
  if (slug.endsWith('-') || slug.includes('--')) fail(400, 'username must not end with a hyphen or contain double hyphens', 'invalid_slug');
  if (RESERVED_SLUGS.has(slug)) fail(400, 'this username is reserved', 'reserved_slug');
  return slug;
}
/** Live availability for the onboarding username field. Never throws for a
 *  malformed name: it answers why, so the field can explain as they type. */
async function usernameAvailability(raw) {
  const slug = String(raw || '').trim().toLowerCase();
  const base = { username: slug, url: `https://${BASE_DOMAIN()}/${slug}`,
    subdomain_url: `https://${slug}.${BASE_DOMAIN()}` };
  if (!slug) return { ...base, available: false, reason: 'empty' };
  if (!SLUG_RE.test(slug) || slug.endsWith('-') || slug.includes('--')) {
    return { ...base, available: false, reason: 'invalid' };
  }
  if (RESERVED_SLUGS.has(slug)) return { ...base, available: false, reason: 'reserved' };
  const taken = await tenantBySlug(slug);
  return { ...base, available: !taken, reason: taken ? 'taken' : 'available' };
}
const storefrontUrl = (tenant) => tenant
  ? (tenant.custom_domain && tenant.domain_status === 'verified'
      ? `https://${tenant.custom_domain}` : `https://${BASE_DOMAIN()}/${tenant.slug}`)
  : null;
function validateEmail(raw) {
  const email = clean(raw, 200);
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'a valid email is required', 'invalid_email');
  return email.toLowerCase();
}
// Plain JSON object, size-capped, prototype-polluting keys dropped.
function sanitizeJsonObject(v, { maxBytes = 20000, name = 'settings' } = {}) {
  if (v == null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) fail(400, `${name} must be a JSON object`);
  const walk = (x, depth) => {
    if (depth > 6) fail(400, `${name} is nested too deeply`);
    if (Array.isArray(x)) return x.slice(0, 100).map(i => walk(i, depth + 1));
    if (x && typeof x === 'object') {
      const out = {};
      for (const [k, val] of Object.entries(x)) {
        if (['__proto__', 'constructor', 'prototype'].includes(k)) continue;
        out[String(k).slice(0, 80)] = walk(val, depth + 1);
      }
      return out;
    }
    if (typeof x === 'string') return x.slice(0, 2000);
    if (typeof x === 'number' && !Number.isFinite(x)) return null;
    return x;
  };
  const out = walk(v, 0);
  if (Buffer.byteLength(JSON.stringify(out)) > maxBytes) fail(400, `${name} is too large`);
  return out;
}
function validateModules(input) {
  // Accept {"services":true} or ["services"]; store the object form.
  const out = {};
  if (Array.isArray(input)) {
    for (const k of input) {
      if (!MODULE_KEYS.includes(k)) fail(400, `unknown module: ${k}`, 'unknown_module');
      out[k] = true;
    }
    return out;
  }
  if (!input || typeof input !== 'object') fail(400, 'modules must be an object or a list');
  for (const [k, v] of Object.entries(input)) {
    if (!MODULE_KEYS.includes(k)) fail(400, `unknown module: ${k}`, 'unknown_module');
    out[k] = v === true || (v && typeof v === 'object' && v.enabled === true);
  }
  return out;
}
function validateLimits(input) {
  if (input == null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) fail(400, 'limits must be an object');
  const out = {};
  for (const [k0, v] of Object.entries(input)) {
    const k = { orders_month: 'orders_per_month', bookings: 'bookings_per_month' }[k0] || k0;
    if (!LIMIT_KEYS.includes(k)) fail(400, `unknown limit: ${k}`, 'unknown_limit');
    if (v === null) { out[k] = null; continue; } // null = unlimited
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 1000000) fail(400, `limit ${k} must be a whole number >= 0 or null (unlimited)`);
    out[k] = n;
  }
  return out;
}

// ---------- presentation ----------
const isPlatform = (t) => !!t && t.slug === 'orbit';
function presentTenant(t) {
  if (!t) return null;
  return { id: Number(t.id), slug: t.slug, username: t.slug, name: t.name,
    owner_email: t.owner_email, activity: t.activity || null,
    custom_domain: t.custom_domain, domain_status: t.domain_status || 'none',
    domain_verified_at: t.domain_verified_at || null, status: t.status,
    plan_id: t.plan_id ? Number(t.plan_id) : null,
    pending_plan_id: t.pending_plan_id ? Number(t.pending_plan_id) : null,
    trial_ends_at: t.trial_ends_at,
    current_period_start: t.current_period_start || null,
    current_period_end: t.current_period_end || null,
    grace_ends_at: t.grace_ends_at || null, auto_renew: t.auto_renew !== false,
    storefront_url: storefrontUrl(t),
    page_url: `https://${BASE_DOMAIN()}/${t.slug}`,
    branding: t.branding || {}, settings: t.settings || {},
    is_platform: isPlatform(t), created_at: t.created_at, updated_at: t.updated_at };
}
const presentPlan = (p) => p ? { id: Number(p.id), slug: p.slug, name_ar: p.name_ar,
  name_en: p.name_en, price_monthly: Number(p.price_monthly), currency: p.currency,
  modules: p.modules || {}, limits: p.limits || {}, status: p.status, sort: p.sort,
  created_at: p.created_at, updated_at: p.updated_at } : null;
const presentUser = (u) => u ? { id: Number(u.id), tenant_id: Number(u.tenant_id),
  email: u.email, name: u.name, role: u.role, status: u.status } : null;

async function tenantById(id, db = { query }) {
  return (await db.query('SELECT * FROM saas_tenants WHERE id=$1', [Number(id) || 0])).rows[0] || null;
}
async function tenantBySlug(slug, db = { query }) {
  return (await db.query('SELECT * FROM saas_tenants WHERE slug=$1',
    [String(slug || '').trim().toLowerCase()])).rows[0] || null;
}
let platformCache = null;
async function platformTenant(db = { query }) {
  if (platformCache && db.query === query) return platformCache;
  const t = await tenantBySlug('orbit', db);
  if (t && db.query === query) platformCache = t;
  return t;
}

/** Host -> tenant: {slug}.orbit.nx.sa, a custom domain, or the platform
 *  host itself. Unknown hosts resolve to null (caller decides the default). */
async function resolveTenantByHost(host) {
  const h = String(host || '').trim().toLowerCase().split(':')[0].replace(/\.$/, '');
  if (!h) return null;
  const base = BASE_DOMAIN();
  if (h === base || h === `www.${base}`) return platformTenant();
  if (h.endsWith(`.${base}`)) {
    const sub = h.slice(0, -(base.length + 1));
    if (sub && !sub.includes('.') && !RESERVED_SLUGS.has(sub)) {
      const t = await tenantBySlug(sub);
      if (t) return t;
    }
    return null; // reserved/unknown subdomain is not a tenant storefront
  }
  // A custom domain only serves the storefront once ownership is verified
  // (DNS TXT); grandfathered domains were marked verified in migration 070.
  const t = (await query(
    "SELECT * FROM saas_tenants WHERE custom_domain=$1 AND domain_status='verified'", [h])).rows[0];
  return t || null;
}
/** Public storefront resolution: explicit ?tenant=slug wins, then the Host
 *  header, then the platform tenant (current behaviour). An explicitly
 *  named unknown tenant is a 404; a suspended tenant storefront is closed. */
async function resolvePublicTenant({ slug, host } = {}) {
  let t = null;
  if (slug) {
    t = await tenantBySlug(slug);
    if (!t) fail(404, 'tenant not found', 'tenant_not_found');
  } else {
    t = await resolveTenantByHost(host);
  }
  if (!t) t = await platformTenant();
  if (!t) fail(503, 'platform tenant is not seeded', 'not_configured');
  if (t.status === 'suspended' && !isPlatform(t)) fail(403, 'this store is suspended', 'tenant_suspended');
  return t;
}

// ---------- entitlements + usage ----------
async function entitlementsFor(tenant, db = { query }) {
  const plan = tenant.plan_id
    ? (await db.query('SELECT * FROM saas_plans WHERE id=$1', [tenant.plan_id])).rows[0] || null
    : null;
  const overrides = (await db.query(
    'SELECT * FROM saas_entitlement_overrides WHERE tenant_id=$1', [tenant.id])).rows;
  const full = isPlatform(tenant); // platform: everything on, no limits
  const modules = {};
  for (const k of MODULE_KEYS) {
    modules[k] = { enabled: full || !!(plan && plan.modules && plan.modules[k] === true),
      name_ar: MODULES[k].name_ar, name_en: MODULES[k].name_en, source: full ? 'platform' : 'plan' };
  }
  const limits = {};
  for (const k of LIMIT_KEYS) {
    limits[k] = full ? null : (plan && plan.limits && k in plan.limits ? plan.limits[k] : 0);
  }
  for (const o of overrides) {
    if (!MODULE_KEYS.includes(o.module)) continue;
    if (o.enabled !== null && o.enabled !== undefined) {
      modules[o.module].enabled = o.enabled === true;
      modules[o.module].source = 'override';
    }
    for (const [k, v] of Object.entries(o.limits || {})) {
      if (LIMIT_KEYS.includes(k)) limits[k] = v;
    }
  }
  return { plan: presentPlan(plan), modules, limits,
    overrides: overrides.map(o => ({ module: o.module, enabled: o.enabled, limits: o.limits || {} })) };
}
async function usageFor(tenantId, db = { query }) {
  const r = (await db.query(`SELECT
    (SELECT count(*)::int FROM orbit_products WHERE tenant_id=$1 AND status <> 'archived') AS products,
    (SELECT count(*)::int FROM orbit_plans WHERE tenant_id=$1 AND status <> 'archived') AS selling_plans,
    (SELECT count(*)::int FROM orbit_booking_services WHERE tenant_id=$1 AND status <> 'archived') AS booking_services,
    (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
       AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh') AS orders_per_month,
    (SELECT count(*)::int FROM orbit_bookings WHERE tenant_id=$1
       AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh') AS bookings_per_month,
    (SELECT count(*)::int FROM orbit_bookings WHERE tenant_id=$1) AS bookings_total,
    (SELECT count(*)::int FROM saas_tenant_users WHERE tenant_id=$1 AND status='active') AS users,
    (SELECT count(*)::int FROM content_items WHERE tenant_id=$1 AND status <> 'cancelled') AS content_items,
    (SELECT count(*)::int FROM media_assets WHERE tenant_id=$1 AND deleted_at IS NULL) AS media_items,
    (SELECT count(*)::int FROM affiliate_profiles WHERE tenant_id=$1 AND status <> 'closed') AS affiliate_partners,
    (SELECT count(*)::int FROM saas_tenant_api_tokens WHERE tenant_id=$1 AND revoked_at IS NULL) AS api_tokens,
    (SELECT count(*)::int FROM verify_runs WHERE tenant_id=$1
       AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh') AS verify_runs_month`,
  [tenantId])).rows[0];
  return r;
}
function assertModule(ent, module) {
  if (!ent.modules[module] || !ent.modules[module].enabled) {
    fail(403, `module "${module}" is not included in this plan`, 'upgrade_required', { module });
  }
}
function assertLimit(ent, usage, key) {
  const limit = ent.limits[key];
  if (limit === null || limit === undefined) return; // unlimited
  if (Number(usage[key] || 0) >= Number(limit)) {
    fail(403, `plan limit reached: ${key} (${usage[key]}/${limit})`, 'limit_reached',
      { limit: key, used: Number(usage[key] || 0), max: Number(limit) });
  }
}
async function auditSaas(db, actor, tenantId, action, detail = {}) {
  await db.query('INSERT INTO saas_audit(actor, tenant_id, action, detail) VALUES ($1,$2,$3,$4)',
    [String(actor || 'system').slice(0, 200), tenantId || null, action, detail]);
}

// ---------- tenant auth ----------
async function newSession(db, userId, days = SESSION_DAYS) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.query(`INSERT INTO saas_tenant_sessions(token_hash, tenant_user_id, expires_at)
    VALUES ($1,$2, now() + make_interval(days => $3))`,
  [sha256(token), userId, Math.min(90, Math.max(1, days))]);
  return token;
}
async function defaultPlan(db = { query }) {
  return (await db.query(
    "SELECT * FROM saas_plans WHERE status='active' ORDER BY sort, id LIMIT 1")).rows[0] || null;
}
async function registerTenant(input = {}) {
  const businessName = clean(input.business_name || input.name, 120);
  if (!businessName || businessName.length < 2) fail(400, 'business_name is required');
  const slug = validateSlug(input.slug);
  const email = validateEmail(input.email);
  const name = clean(input.owner_name || input.contact_name, 120) || businessName;
  const password = String(input.password || '');
  const problem = SEC.passwordProblem(password, email);
  if (problem) fail(400, problem, 'weak_password');
  const hash = await hashPassword(password);
  const activity = ACTIVITIES.includes(input.activity) ? input.activity : 'general';
  try {
    return await tx(async (db) => {
      // Onboarding may pick a plan up front; the trial still runs first and
      // billing converts it (see ./billing). Unknown/archived plan = default.
      let plan = null;
      if (input.plan_slug || input.plan) {
        plan = (await db.query(
          "SELECT * FROM saas_plans WHERE slug=$1 AND status='active'",
          [String(input.plan_slug || input.plan)])).rows[0] || null;
      }
      if (!plan) plan = await defaultPlan(db);
      const tenant = (await db.query(
        `INSERT INTO saas_tenants(slug, name, owner_email, status, plan_id, trial_ends_at, activity)
         VALUES ($1,$2,$3,'trial',$4, now() + make_interval(days => $5),$6) RETURNING *`,
        [slug, businessName, email, plan ? plan.id : null, TRIAL_DAYS, activity])).rows[0];
      const user = (await db.query(
        `INSERT INTO saas_tenant_users(tenant_id, email, password_hash, name, role)
         VALUES ($1,$2,$3,$4,'owner') RETURNING *`, [tenant.id, email, hash, name])).rows[0];
      await require('../content/scope').ensureTenantContent(db, tenant.id);
      const token = await newSession(db, user.id, input.remember ? 60 : SESSION_DAYS);
      await auditSaas(db, `tenant:${email}`, tenant.id, 'tenant.register',
        { slug, plan: plan ? plan.slug : null, trial_days: TRIAL_DAYS, activity });
      return { tenant, user, token };
    });
  } catch (e) {
    if (e && e.code === '23505') fail(409, 'this username is already taken', 'slug_taken');
    throw e;
  }
}
async function loginTenant(input = {}) {
  const email = validateEmail(input.email);
  const password = String(input.password || '');
  const slug = input.slug ? String(input.slug).trim().toLowerCase() : null;
  const rows = (await query(
    `SELECT u.*, t.slug AS tenant_slug FROM saas_tenant_users u
       JOIN saas_tenants t ON t.id = u.tenant_id
      WHERE lower(u.email)=$1 AND u.status='active' ${slug ? 'AND t.slug=$2' : ''}
      ORDER BY u.id LIMIT 10`, slug ? [email, slug] : [email])).rows;
  // Verify against every candidate (same email may own several tenants);
  // unknown email still pays one bcrypt so timing does not enumerate.
  const matches = [];
  if (!rows.length) await verifyPassword(password, await SEC.dummyHash()).catch(() => false);
  for (const u of rows) {
    if (await verifyPassword(password, u.password_hash).catch(() => false)) matches.push(u);
  }
  if (!matches.length) fail(401, 'email or password is incorrect', 'bad_credentials');
  if (matches.length > 1) {
    fail(409, 'this email belongs to more than one business; send its slug to sign in',
      'tenant_required', { slugs: matches.map(m => m.tenant_slug) });
  }
  const user = matches[0];
  const token = await tx(async (db) => {
    await db.query('UPDATE saas_tenant_users SET last_login_at=now() WHERE id=$1', [user.id]);
    return newSession(db, user.id, input.remember ? 60 : SESSION_DAYS);
  });
  const tenant = await tenantById(user.tenant_id);
  return { tenant, user, token };
}
/** Session cookie -> {user, tenant} or null. Suspended tenants still
 *  resolve here (so /me can say why); /api/app blocks them. */
async function tenantBySession(token) {
  if (!token) return null;
  const row = (await query(
    `SELECT u.id AS user_id, u.tenant_id, u.email, u.name, u.role, u.status AS user_status,
            t.*
       FROM saas_tenant_sessions s
       JOIN saas_tenant_users u ON u.id = s.tenant_user_id
       JOIN saas_tenants t ON t.id = u.tenant_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND u.status='active'`,
    [sha256(token)])).rows[0];
  if (!row) return null;
  const tenant = { id: row.id, slug: row.slug, name: row.name, owner_email: row.owner_email,
    activity: row.activity, custom_domain: row.custom_domain,
    domain_status: row.domain_status, domain_verified_at: row.domain_verified_at,
    status: row.status, plan_id: row.plan_id, pending_plan_id: row.pending_plan_id,
    trial_ends_at: row.trial_ends_at, current_period_start: row.current_period_start,
    current_period_end: row.current_period_end, grace_ends_at: row.grace_ends_at,
    auto_renew: row.auto_renew, branding: row.branding, settings: row.settings,
    created_at: row.created_at, updated_at: row.updated_at };
  const user = { id: row.user_id, tenant_id: row.tenant_id, email: row.email,
    name: row.name, role: row.role, status: row.user_status };
  return { user, tenant };
}
async function logoutTenant(token) {
  if (token) await query('DELETE FROM saas_tenant_sessions WHERE token_hash=$1', [sha256(token)]);
  return { ok: true };
}
async function mePayload({ user, tenant }) {
  const [ent, usage] = await Promise.all([entitlementsFor(tenant), usageFor(tenant.id)]);
  return { ok: true, user: presentUser(user), tenant: presentTenant(tenant),
    plan: ent.plan, entitlements: { modules: ent.modules, limits: ent.limits }, usage };
}

module.exports = { MODULES, MODULE_KEYS, LIMIT_KEYS, KIND_MODULE, RESERVED_SLUGS,
  ACTIVITIES, BASE_DOMAIN, TRIAL_DAYS, SESSION_DAYS, GRACE_DAYS: 7,
  fail, clean, money, sha256, validateSlug, validateEmail, usernameAvailability,
  storefrontUrl, sanitizeJsonObject, validateModules, validateLimits, isPlatform,
  presentTenant, presentPlan, presentUser, tenantById, tenantBySlug, platformTenant,
  resolveTenantByHost, resolvePublicTenant, entitlementsFor, usageFor,
  assertModule, assertLimit, auditSaas, defaultPlan, newSession,
  registerTenant, loginTenant, tenantBySession, logoutTenant, mePayload };
