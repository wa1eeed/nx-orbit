'use strict';
/* NX Orbit SaaS HTTP API.
 *   /api/saas/*       tenant register/login/logout/me, public plan list,
 *                     host resolution for storefronts. Cookie: orbit_tenant
 *                     (httpOnly, sameSite=strict).
 *   /api/app/*        the tenant's own dashboard API. Session required;
 *                     every query is scoped to the session tenant and a
 *                     foreign id answers 404. Suspended tenants are blocked.
 *   /api/hub/saas/*   super-admin (hub session nx_hub + super_admin role or
 *                     settings.manage). Mounted before the hub admin router
 *                     in app.js. Every mutation is written to saas_audit.
 *                     No impersonation endpoint exists, by design.
 * Origin guard + global rate limit run in app.js before this router; the
 * guard is repeated here so the router stays safe if mount order changes. */
const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../../config');
const { query, tx } = require('../../db/pool');
const { asyncH, HttpError } = require('../../lib/http');
const { hashPassword } = require('../../lib/auth');
const mw = require('../../middleware');
const users = require('../../core/users');
const { userActor } = require('../../core/actor');
const SEC = require('../../core/security');
const S = require('./service');
const B = require('./billing');
const ACC = require('./accounts');
const PANEL = require('./panel');
const CONTENT_PANEL = require('./content-panel');
const REQUESTS_PANEL = require('./requests-panel');
const LEADS_PANEL = require('./leads-panel');
const EMAILS_PANEL = require('./emails-panel');
const FORMS_PANEL = require('./forms-panel');
const CUSTOMERS_PANEL = require('./customers-panel');
const MARKETING_PANEL = require('./marketing-panel');
const FINANCE_PANEL = require('./finance-panel');
const DESIGN = require('./design');

const COOKIE = 'orbit_tenant';
const router = express.Router();
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(mw.originGuard);
const authLimit = rateLimit({ windowMs: 15 * 60e3, max: 30, standardHeaders: true, legacyHeaders: false });
const registerLimit = rateLimit({ windowMs: 60 * 60e3, max: 30, standardHeaders: true, legacyHeaders: false });
const setCookie = (res, token) => res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict',
  secure: config.secureCookies, path: '/', maxAge: S.SESSION_DAYS * 24 * 3600e3 });
const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const slugOf = (v) => {
  const slug = S.clean(v, 80);
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) S.fail(400, 'slug must be lowercase-hyphenated');
  return slug;
};

// ---------- /api/saas: tenant auth + public helpers ----------
router.get(['/api/saas/plans', '/api/saas/plans-public'], asyncH(async (_req, res) => {
  const rows = (await query(
    "SELECT * FROM saas_plans WHERE status='active' ORDER BY sort, id")).rows;
  res.json({ ok: true, items: rows.map(S.presentPlan),
    modules: S.MODULES, limit_keys: S.LIMIT_KEYS, trial_days: S.TRIAL_DAYS });
}));
router.get('/api/saas/resolve', asyncH(async (req, res) => {
  const host = String(req.query.host || req.get('host') || '');
  const t = await S.resolveTenantByHost(host);
  if (!t) throw new HttpError(404, 'no tenant for this host', 'tenant_not_found');
  res.json({ ok: true, tenant: { slug: t.slug, name: t.name, status: t.status,
    branding: t.branding || {}, is_platform: S.isPlatform(t) } });
}));
router.post('/api/saas/register', registerLimit, asyncH(async (req, res) => {
  const out = await S.registerTenant(req.body || {});
  setCookie(res, out.token);
  res.status(201).json(await S.mePayload(out));
}));
router.post('/api/saas/login', authLimit, asyncH(async (req, res) => {
  const out = await S.loginTenant(req.body || {});
  setCookie(res, out.token);
  res.json(await S.mePayload(out));
}));
router.post('/api/saas/logout', asyncH(async (req, res) => {
  await S.logoutTenant(req.cookies && req.cookies[COOKIE]);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}));
// Live username availability for onboarding (orbit.nx.sa/{username}).
router.get('/api/saas/username-available', rateLimit({ windowMs: 60e3, max: 120 }),
  asyncH(async (req, res) => {
    res.json({ ok: true, ...(await S.usernameAvailability(req.query.username || req.query.slug)) });
  }));
router.post('/api/saas/forgot-password', authLimit, asyncH(async (req, res) => {
  res.json(await ACC.forgotPassword(req.body || {}));
}));
router.post('/api/saas/reset-password', authLimit, asyncH(async (req, res) => {
  res.json(await ACC.resetPassword(req.body || {}));
}));
router.post('/api/saas/invite/accept', authLimit, asyncH(async (req, res) => {
  const out = await ACC.acceptInvite(req.body || {});
  if (out.preview) return res.json(out);
  setCookie(res, out.token);
  res.status(201).json(await S.mePayload(out));
}));
// SaaS billing Tap webhook: signature verified with the platform secret,
// then the charge is re-read from Tap; that answer counts. Same trust
// model as the storefront and finance webhooks.
router.post('/api/saas/billing/webhooks/tap', asyncH(async (req, res) => {
  const TAP = require('../finance/tap');
  const body = req.body || {};
  const id = String(body.id || '');
  if (!/^chg_[A-Za-z0-9]{6,80}$/.test(id)) {
    return res.status(400).json({ ok: false, error: 'charge id required' });
  }
  const row = (await query('SELECT * FROM saas_billing_payments WHERE provider=$1 AND charge_id=$2',
    ['tap', id])).rows[0];
  if (!row) return res.status(200).json({ ok: true, ignored: true });
  const s = await TAP.raw();
  const secret = TAP.secretOf(s, row.mode);
  if (!TAP.validHash(body, req.get('hashstring'), secret)) {
    return res.status(401).json({ ok: false, error: 'bad signature' });
  }
  let fresh;
  try {
    fresh = await TAP.tapFetch(secret, 'GET', `/charges/${encodeURIComponent(id)}`);
    if (fresh.id !== id) throw new Error('charge lookup mismatch');
  } catch (e) { return res.status(502).json({ ok: false, error: e.message }); }
  const eventId = `saas-billing:${id}:${String(fresh.status || '').toUpperCase()}`;
  const ins = await query(
    `INSERT INTO inbound_webhooks(provider, event_id, event_type, payload)
     VALUES ('tap',$1,$2,$3) ON CONFLICT (provider, event_id) DO NOTHING RETURNING id`,
    [eventId, `saas.charge.${String(fresh.status || '').toLowerCase()}`, body]);
  if (!ins.rows[0]) return res.json({ ok: true, duplicate: true });
  try {
    const outcome = await B.applyCharge(row, fresh);
    await query('UPDATE inbound_webhooks SET outcome=$2, detail=$3 WHERE id=$1',
      [ins.rows[0].id, ['paid', 'test_captured', 'failed'].includes(outcome) ? 'processed' : 'ignored', outcome]);
    res.json({ ok: true, outcome });
  } catch (e) {
    await query('UPDATE inbound_webhooks SET outcome=$2, detail=$3 WHERE id=$1',
      [ins.rows[0].id, 'error', String(e.message).slice(0, 500)]);
    res.status(e.status && e.status < 500 ? 200 : 500).json({ ok: false, error: e.message });
  }
}));
router.get('/api/saas/me', asyncH(async (req, res) => {
  const session = await S.tenantBySession(req.cookies && req.cookies[COOKIE]);
  if (!session) throw new HttpError(401, 'sign in required', 'unauthorized');
  res.json(await S.mePayload(session));
}));

// ---------- /api/app: tenant dashboard ----------
const app = express.Router();
app.use(asyncH(async (req, _res, next) => {
  const session = await S.tenantBySession(req.cookies && req.cookies[COOKIE]);
  if (!session) throw new HttpError(401, 'sign in required', 'unauthorized');
  req.tenant = session.tenant;
  req.tenantUser = session.user;
  // Advance the billing lifecycle when a date has passed (trial end,
  // period end, grace end) so status is never stale in the panel.
  const t = req.tenant;
  const due = (t.status === 'trial' && t.trial_ends_at && new Date(t.trial_ends_at) <= new Date())
    || (t.status === 'active' && t.current_period_end && new Date(t.current_period_end) <= new Date())
    || (t.status === 'past_due' && t.grace_ends_at && new Date(t.grace_ends_at) <= new Date());
  if (due) {
    await B.cycleTenant(t.id).catch(() => null);
    const fresh = await S.tenantById(t.id).catch(() => null);
    if (fresh) req.tenant = fresh;
  }
  // Suspended tenants keep exactly what they need to recover: billing
  // (view + pay + subscribe), entitlements and read-only settings/domain.
  const recoveryPath = /^\/billing(\/|$)/.test(req.path) || req.path === '/entitlements'
    || (['GET', 'HEAD'].includes(req.method) && ['/settings', '/domain'].includes(req.path));
  if (req.tenant.status === 'suspended' && !recoveryPath) {
    throw new HttpError(403, 'this business account is suspended; pay the outstanding invoice from billing to reactivate', 'tenant_suspended');
  }
  const trialExpired = req.tenant.status === 'trial' && req.tenant.trial_ends_at
    && new Date(req.tenant.trial_ends_at) < new Date();
  if (trialExpired && !['GET', 'HEAD'].includes(req.method) && !recoveryPath) {
    throw new HttpError(403, 'the trial has ended; choose a plan to continue', 'trial_expired');
  }
  req.ent = await S.entitlementsFor(req.tenant);
  next();
}));
const A = (fn) => asyncH(async (req, res) => res.json(await fn(req)));
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
// Admin-shape content API first, so /content/overview etc. win over the
// legacy /content/:id below and the thin panel surfaces.
CONTENT_PANEL.mount(app, A);
// Admin-shape requests inbox (orders + inquiries) next, so it wins over the
// legacy thin request/order handlers in panel/panel-parity below.
REQUESTS_PANEL.mount(app, A);
// Admin-shape leads pipeline next, so it wins over the legacy thin
// lead handlers in panel/panel-parity.
LEADS_PANEL.mount(app, A);
// Admin-shape email center next, so it wins over the legacy thin email
// handlers that used to live in panel-parity.
EMAILS_PANEL.mount(app, A);
// Admin-shape customers list/detail next, so it wins over the legacy
// thin customer handlers in panel/panel-parity.
CUSTOMERS_PANEL.mount(app, A);
// Admin-shape forms editor next, so it wins over the legacy thin form
// handlers that used to live in panel-parity.
FORMS_PANEL.mount(app, A);
// Admin-shape marketing API (tracking/campaigns/analytics/verification/
// marketers/referrals/program) next, so it wins over the legacy thin
// marketing handlers in panel/panel-parity.
MARKETING_PANEL.mount(app, A);
// Admin-shape finance (invoices/entries, payments, commissions,
// payouts/withdrawals, commission rules) next, so it wins over the
// legacy thin finance handlers in panel/panel-parity.
FINANCE_PANEL.mount(app, A);

app.get('/dashboard', A(async (req) => PANEL.overview(req)));
app.get('/entitlements', A(async (req) => ({ ok: true, plan: req.ent.plan,
  modules: req.ent.modules, limits: req.ent.limits, usage: await S.usageFor(req.tenant.id) })));

// Products (services / digital / physical by kind)
const presentProduct = (p, addons = []) => ({ id: Number(p.id), slug: p.slug, kind: p.kind,
  name_ar: p.name_ar, name_en: p.name_en, summary_ar: p.summary_ar, summary_en: p.summary_en,
  description_ar: p.description_ar, description_en: p.description_en,
  requirements_ar: p.requirements_ar, requirements_en: p.requirements_en,
  price_amount: Number(p.price_amount), currency: p.currency, vat_included: !!p.vat_included,
  delivery_days: p.delivery_days, image_url: p.image_url, status: p.status, sort: p.sort,
  stock_qty: p.stock_qty, weight_grams: p.weight_grams,
  shipping_fee: p.shipping_fee == null ? null : Number(p.shipping_fee),
  addons: addons.map(a => ({ id: Number(a.id), name_ar: a.name_ar, name_en: a.name_en,
    price_amount: Number(a.price_amount) })),
  created_at: p.created_at, updated_at: p.updated_at });
async function productWithAddons(tenantId, id) {
  const p = (await query('SELECT * FROM orbit_products WHERE tenant_id=$1 AND id=$2',
    [tenantId, id])).rows[0];
  if (!p) return null;
  const addons = (await query(
    'SELECT * FROM orbit_product_addons WHERE product_id=$1 ORDER BY sort, id', [p.id])).rows;
  return presentProduct(p, addons);
}
app.get('/products', A(async (req) => {
  const rows = (await query(
    'SELECT * FROM orbit_products WHERE tenant_id=$1 ORDER BY sort, id', [req.tenant.id])).rows;
  const items = [];
  for (const p of rows) items.push(await productWithAddons(req.tenant.id, p.id));
  return { ok: true, items };
}));
app.get('/products/:id', A(async (req) => {
  const item = idOf(req.params.id) && await productWithAddons(req.tenant.id, idOf(req.params.id));
  if (!item) notFound('product');
  return { ok: true, item };
}));
app.put('/products', A(async (req) => {
  const b = req.body || {};
  const kind = ['service', 'digital', 'physical'].includes(b.kind) ? b.kind : 'service';
  S.assertModule(req.ent, S.KIND_MODULE[kind]);
  const slug = slugOf(b.slug);
  const nameAr = S.clean(b.name_ar, 160);
  if (!nameAr) S.fail(400, 'name_ar is required');
  const price = S.money(b.price_amount);
  if (!(price >= 0)) S.fail(400, 'price_amount must be zero or more');
  const status = ['draft', 'published', 'archived'].includes(b.status) ? b.status : 'draft';
  if (status === 'published' && price <= 0) S.fail(400, 'a published product needs a price above zero');
  const addons = (Array.isArray(b.addons) ? b.addons : []).slice(0, 20)
    .map(a => ({ name_ar: S.clean(a && a.name_ar, 160), name_en: S.clean(a && a.name_en, 160),
      price_amount: S.money(a && a.price_amount) }))
    .filter(a => a.name_ar && a.price_amount >= 0);
  const wantedId = b.id == null ? null : idOf(b.id);
  if (b.id != null && !wantedId) notFound('product');
  const usage = await S.usageFor(req.tenant.id);
  return tx(async (db) => {
    let existing = null;
    if (wantedId) {
      existing = (await db.query(
        'SELECT * FROM orbit_products WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
        [req.tenant.id, wantedId])).rows[0];
      if (!existing) notFound('product'); // foreign id: same answer as missing
    } else {
      existing = (await db.query(
        'SELECT * FROM orbit_products WHERE tenant_id=$1 AND slug=$2 FOR UPDATE',
        [req.tenant.id, slug])).rows[0];
    }
    if (!existing) S.assertLimit(req.ent, usage, 'products');
    const stockQty = kind === 'physical' ? Math.max(0, parseInt(b.stock_qty, 10) || 0) : null;
    const weight = kind === 'physical' && parseInt(b.weight_grams, 10) > 0
      ? parseInt(b.weight_grams, 10) : null;
    const shipping = kind === 'physical' && b.shipping_fee != null && b.shipping_fee !== ''
      ? Math.max(0, S.money(b.shipping_fee)) : null;
    const p = (await db.query(
      `INSERT INTO orbit_products(tenant_id, slug, name_ar, name_en, summary_ar, summary_en,
         description_ar, description_en, requirements_ar, requirements_en, price_amount,
         currency, vat_included, delivery_days, image_url, status, sort, created_by,
         kind, stock_qty, weight_grams, shipping_fee)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'SAR',$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT (tenant_id, slug) DO UPDATE SET name_ar=$3, name_en=$4, summary_ar=$5,
         summary_en=$6, description_ar=$7, description_en=$8, requirements_ar=$9,
         requirements_en=$10, price_amount=$11, vat_included=$12, delivery_days=$13,
         image_url=$14, status=$15, sort=$16, kind=$18, stock_qty=$19, weight_grams=$20,
         shipping_fee=$21, updated_at=now()
       RETURNING *`,
      [req.tenant.id, slug, nameAr, S.clean(b.name_en, 160), S.clean(b.summary_ar, 400),
       S.clean(b.summary_en, 400), S.clean(b.description_ar, 6000), S.clean(b.description_en, 6000),
       S.clean(b.requirements_ar, 2000), S.clean(b.requirements_en, 2000), price,
       b.vat_included !== false,
       Number.isInteger(b.delivery_days) && b.delivery_days > 0 ? b.delivery_days : null,
       S.clean(b.image_url, 500), status, Number.isInteger(b.sort) ? b.sort : 0,
       `tenant:${req.tenantUser.email}`, kind, stockQty, weight, shipping])).rows[0];
    if (existing && Number(existing.id) !== Number(p.id)) notFound('product');
    await db.query('DELETE FROM orbit_product_addons WHERE product_id=$1', [p.id]);
    for (let i = 0; i < addons.length; i++) {
      await db.query(
        'INSERT INTO orbit_product_addons(product_id, name_ar, name_en, price_amount, sort) VALUES ($1,$2,$3,$4,$5)',
        [p.id, addons[i].name_ar, addons[i].name_en, addons[i].price_amount, i]);
    }
    const rows = (await db.query(
      'SELECT * FROM orbit_product_addons WHERE product_id=$1 ORDER BY sort, id', [p.id])).rows;
    return { ok: true, item: presentProduct(p, rows) };
  });
}));

// Orders + bookings (read-only in this foundation)
const orderSelect = `SELECT o.submission_id AS id, s.ref_code, o.kind, o.item_kind,
    o.fulfillment_status, o.subtotal::float AS subtotal, o.vat_amount::float AS vat_amount,
    o.total::float AS total, o.currency, o.shipping_fee::float AS shipping_fee,
    o.paid_at, o.invoice_ref, o.created_at, o.updated_at,
    s.data->>'name' AS customer_name, s.data->>'email' AS customer_email,
    s.data->>'phone' AS customer_phone,
    (SELECT string_agg(i.name_ar, '، ' ORDER BY i.id) FROM orbit_order_items i
      WHERE i.submission_id=o.submission_id AND i.kind IN ('product','subscription')) AS items_ar
  FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id`;
app.get('/orders', A(async (req) => {
  const items = (await query(
    `${orderSelect} WHERE o.tenant_id=$1 ORDER BY o.created_at DESC LIMIT 200`,
    [req.tenant.id])).rows;
  return { ok: true, items };
}));
app.get('/orders/:id', A(async (req) => {
  const id = idOf(req.params.id);
  const item = id && (await query(
    `${orderSelect} WHERE o.tenant_id=$1 AND o.submission_id=$2`, [req.tenant.id, id])).rows[0];
  if (!item) notFound('order');
  return { ok: true, item };
}));
const bookingSelect = `SELECT b.id, b.service_id, bs.name_ar AS service_ar, bs.name_en AS service_en,
    b.starts_at, b.ends_at, b.status, b.customer_name, b.customer_email, b.customer_phone,
    b.notes, b.price_amount::float AS price_amount, s.ref_code, b.created_at
  FROM orbit_bookings b JOIN orbit_booking_services bs ON bs.id=b.service_id
  LEFT JOIN form_submissions s ON s.id=b.submission_id`;
app.get('/bookings', A(async (req) => {
  const items = (await query(
    `${bookingSelect} WHERE b.tenant_id=$1 ORDER BY b.starts_at DESC LIMIT 200`,
    [req.tenant.id])).rows;
  return { ok: true, items: items.map(x => ({ ...x, id: Number(x.id), service_id: Number(x.service_id) })) };
}));
app.get('/bookings/:id', A(async (req) => {
  const id = idOf(req.params.id);
  const item = id && (await query(
    `${bookingSelect} WHERE b.tenant_id=$1 AND b.id=$2`, [req.tenant.id, id])).rows[0];
  if (!item) notFound('booking');
  return { ok: true, item: { ...item, id: Number(item.id), service_id: Number(item.service_id) } };
}));

// Booking services (bookings module)
const presentBookingService = (b) => ({ id: Number(b.id), slug: b.slug, name_ar: b.name_ar,
  name_en: b.name_en, description_ar: b.description_ar, description_en: b.description_en,
  duration_min: b.duration_min, slot_interval_min: b.slot_interval_min, buffer_min: b.buffer_min,
  capacity: b.capacity, working_days: b.working_days, start_time: b.start_time, end_time: b.end_time,
  blackout_dates: b.blackout_dates, price_amount: Number(b.price_amount), currency: 'SAR',
  vat_included: !!b.vat_included, cancel_free_hours: b.cancel_free_hours, status: b.status,
  sort: b.sort, created_at: b.created_at, updated_at: b.updated_at });
app.get('/booking-services', A(async (req) => {
  const rows = (await query(
    'SELECT * FROM orbit_booking_services WHERE tenant_id=$1 ORDER BY sort, id',
    [req.tenant.id])).rows;
  return { ok: true, items: rows.map(presentBookingService) };
}));
app.get('/booking-services/:id', A(async (req) => {
  const id = idOf(req.params.id);
  const row = id && (await query(
    'SELECT * FROM orbit_booking_services WHERE tenant_id=$1 AND id=$2',
    [req.tenant.id, id])).rows[0];
  if (!row) notFound('booking service');
  return { ok: true, item: presentBookingService(row) };
}));
app.put('/booking-services', A(async (req) => {
  S.assertModule(req.ent, 'bookings');
  const b = req.body || {};
  const slug = slugOf(b.slug);
  const nameAr = S.clean(b.name_ar, 160);
  if (!nameAr) S.fail(400, 'name_ar is required');
  const duration = Math.min(1440, Math.max(5, parseInt(b.duration_min, 10) || 30));
  const interval = Math.min(1440, Math.max(5, parseInt(b.slot_interval_min, 10) || duration));
  const buffer = Math.min(720, Math.max(0, parseInt(b.buffer_min, 10) || 0));
  const capacity = Math.min(500, Math.max(1, parseInt(b.capacity, 10) || 1));
  const days = [...new Set((Array.isArray(b.working_days) ? b.working_days : [0, 1, 2, 3, 4])
    .map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!days.length) S.fail(400, 'working_days must include at least one day');
  const hhmm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : d);
  const start = hhmm(b.start_time, '09:00'); const end = hhmm(b.end_time, '17:00');
  if (end <= start) S.fail(400, 'end_time must be after start_time');
  const blackouts = [...new Set((Array.isArray(b.blackout_dates) ? b.blackout_dates : [])
    .map(x => S.clean(x, 10)).filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x)))].sort();
  const status = ['draft', 'published', 'archived'].includes(b.status) ? b.status : 'draft';
  const wantedId = b.id == null ? null : idOf(b.id);
  if (b.id != null && !wantedId) notFound('booking service');
  const usage = await S.usageFor(req.tenant.id);
  return tx(async (db) => {
    const existing = wantedId
      ? (await db.query('SELECT * FROM orbit_booking_services WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
          [req.tenant.id, wantedId])).rows[0]
      : (await db.query('SELECT * FROM orbit_booking_services WHERE tenant_id=$1 AND slug=$2 FOR UPDATE',
          [req.tenant.id, slug])).rows[0];
    if (wantedId && !existing) notFound('booking service');
    if (!existing) S.assertLimit(req.ent, usage, 'booking_services');
    const row = (await db.query(
      `INSERT INTO orbit_booking_services(tenant_id, slug, name_ar, name_en, description_ar,
         description_en, duration_min, slot_interval_min, buffer_min, capacity, working_days,
         start_time, end_time, blackout_dates, price_amount, vat_included, cancel_free_hours,
         status, sort, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       ON CONFLICT (tenant_id, slug) DO UPDATE SET name_ar=$3, name_en=$4, description_ar=$5,
         description_en=$6, duration_min=$7, slot_interval_min=$8, buffer_min=$9, capacity=$10,
         working_days=$11, start_time=$12, end_time=$13, blackout_dates=$14, price_amount=$15,
         vat_included=$16, cancel_free_hours=$17, status=$18, sort=$19, updated_at=now()
       RETURNING *`,
      [req.tenant.id, slug, nameAr, S.clean(b.name_en, 160), S.clean(b.description_ar, 4000),
       S.clean(b.description_en, 4000), duration, interval, buffer, capacity,
       JSON.stringify(days), start, end, JSON.stringify(blackouts),
       Math.max(0, S.money(b.price_amount)), b.vat_included !== false,
       Math.max(0, parseInt(b.cancel_free_hours, 10) || 0), status,
       Number.isInteger(b.sort) ? b.sort : 0, `tenant:${req.tenantUser.email}`])).rows[0];
    if (existing && Number(existing.id) !== Number(row.id)) notFound('booking service');
    return { ok: true, item: presentBookingService(row) };
  });
}));

// Selling plans (subscriptions module): the tenant's own orbit_plans.
const presentSellingPlan = (p) => ({ id: Number(p.id), slug: p.slug, name_ar: p.name_ar,
  name_en: p.name_en, description_ar: p.description_ar, description_en: p.description_en,
  features_ar: p.features_ar, features_en: p.features_en,
  price_monthly: Number(p.price_monthly), currency: p.currency, vat_included: !!p.vat_included,
  status: p.status, sort: p.sort, created_at: p.created_at, updated_at: p.updated_at });
app.get('/plans', A(async (req) => {
  const rows = (await query(
    'SELECT * FROM orbit_plans WHERE tenant_id=$1 ORDER BY sort, id', [req.tenant.id])).rows;
  return { ok: true, items: rows.map(presentSellingPlan) };
}));
app.get('/plans/:id', A(async (req) => {
  const id = idOf(req.params.id);
  const row = id && (await query(
    'SELECT * FROM orbit_plans WHERE tenant_id=$1 AND id=$2', [req.tenant.id, id])).rows[0];
  if (!row) notFound('plan');
  return { ok: true, item: presentSellingPlan(row) };
}));
app.put('/plans', A(async (req) => {
  S.assertModule(req.ent, 'subscriptions');
  const b = req.body || {};
  const slug = slugOf(b.slug);
  const nameAr = S.clean(b.name_ar, 160);
  if (!nameAr) S.fail(400, 'name_ar is required');
  const price = S.money(b.price_monthly);
  if (!(price >= 0)) S.fail(400, 'price_monthly must be zero or more');
  const status = ['draft', 'published', 'archived'].includes(b.status) ? b.status : 'draft';
  if (status === 'published' && price <= 0) S.fail(400, 'a published plan needs a monthly price above zero');
  const wantedId = b.id == null ? null : idOf(b.id);
  if (b.id != null && !wantedId) notFound('plan');
  const usage = await S.usageFor(req.tenant.id);
  return tx(async (db) => {
    const existing = wantedId
      ? (await db.query('SELECT * FROM orbit_plans WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
          [req.tenant.id, wantedId])).rows[0]
      : (await db.query('SELECT * FROM orbit_plans WHERE tenant_id=$1 AND slug=$2 FOR UPDATE',
          [req.tenant.id, slug])).rows[0];
    if (wantedId && !existing) notFound('plan');
    if (!existing) S.assertLimit(req.ent, usage, 'selling_plans');
    const row = (await db.query(
      `INSERT INTO orbit_plans(tenant_id, slug, name_ar, name_en, description_ar, description_en,
         features_ar, features_en, price_monthly, currency, vat_included, status, sort, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'SAR',$10,$11,$12,$13)
       ON CONFLICT (tenant_id, slug) DO UPDATE SET name_ar=$3, name_en=$4, description_ar=$5,
         description_en=$6, features_ar=$7, features_en=$8, price_monthly=$9, vat_included=$10,
         status=$11, sort=$12, updated_at=now()
       RETURNING *`,
      [req.tenant.id, slug, nameAr, S.clean(b.name_en, 160), S.clean(b.description_ar, 4000),
       S.clean(b.description_en, 4000), S.clean(b.features_ar, 4000), S.clean(b.features_en, 4000),
       price, b.vat_included !== false, status, Number.isInteger(b.sort) ? b.sort : 0,
       `tenant:${req.tenantUser.email}`])).rows[0];
    if (existing && Number(existing.id) !== Number(row.id)) notFound('plan');
    return { ok: true, item: presentSellingPlan(row) };
  });
}));

// Content calendar items (blog / content-calendar / social by stream)
const presentContent = (c) => ({ id: Number(c.id), stream: c.stream, kind: c.kind,
  status: c.status, title: c.title, planned_for: c.planned_for, publish_at: c.publish_at,
  slug: c.slug, channel: c.channel, text: c.text, data: c.data || {},
  media: c.media || [], buffer_id: c.buffer_id || null, url: c.external_url || null,
  external_url: c.external_url || null, error: c.error || null, note: c.note || null,
  origin: c.origin || null, run_id: c.run_id == null ? null : Number(c.run_id),
  approved_by: c.approved_by || null, created_by: c.created_by || null,
  created_at: c.created_at, updated_at: c.updated_at });
app.get('/content', A(async (req) => {
  if (!req.ent.modules.blog.enabled && !req.ent.modules['content-calendar'].enabled
      && !req.ent.modules.social.enabled) S.assertModule(req.ent, 'blog');
  const rows = (await query(
    `SELECT * FROM content_items WHERE tenant_id=$1 AND status <> 'cancelled'
      ORDER BY planned_for NULLS LAST, id LIMIT 200`, [req.tenant.id])).rows;
  return { ok: true, items: rows.map(presentContent) };
}));
app.get('/content/:id(\\d+)', A(async (req) => {
  const id = idOf(req.params.id);
  const row = id && (await query(
    'SELECT * FROM content_items WHERE tenant_id=$1 AND id=$2', [req.tenant.id, id])).rows[0];
  if (!row) notFound('content item');
  return { ok: true, item: presentContent(row) };
}));
app.put('/content', A(async (req) => {
  const b = req.body || {};
  const stream = ['blog', 'social'].includes(b.stream) ? b.stream : 'blog';
  // Blog items need the blog (or calendar) module; social items need social
  // (or calendar). Nothing here publishes: items stay 'planned'.
  if (stream === 'blog' && !req.ent.modules.blog.enabled
      && !req.ent.modules['content-calendar'].enabled) S.assertModule(req.ent, 'blog');
  if (stream === 'social' && !req.ent.modules.social.enabled
      && !req.ent.modules['content-calendar'].enabled) S.assertModule(req.ent, 'social');
  const title = S.clean(b.title, 300);
  if (!title) S.fail(400, 'title is required');
  const kind = stream === 'blog' ? 'article' : 'post';
  const plannedFor = /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null;
  const wantedId = b.id == null ? null : idOf(b.id);
  if (b.id != null && !wantedId) notFound('content item');
  const usage = await S.usageFor(req.tenant.id);
  return tx(async (db) => {
    if (wantedId) {
      const row = (await db.query(
        `UPDATE content_items SET title=$3, planned_for=$4, text=$5, updated_at=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING *`,
        [req.tenant.id, wantedId, title, plannedFor, S.clean(b.text, 6000)])).rows[0];
      if (!row) notFound('content item');
      return { ok: true, item: presentContent(row) };
    }
    S.assertLimit(req.ent, usage, 'content_items');
    const row = (await db.query(
      `INSERT INTO content_items(tenant_id, stream, kind, status, title, planned_for, text, data, created_by)
       VALUES ($1,$2,$3,'planned',$4,$5,$6,$7,$8) RETURNING *`,
      [req.tenant.id, stream, kind, title, plannedFor, S.clean(b.text, 6000),
       (() => { const d = S.sanitizeJsonObject(b.data || {}, { name: 'data' });
         delete d.command; return d; })(),
       `tenant:${req.tenantUser.email}`])).rows[0];
    return { ok: true, item: presentContent(row) };
  });
}));

// Tenant settings: name + branding + storefront settings JSON. Slug and
// custom domain are not tenant-editable (domain needs verification first).
app.get('/settings', A(async (req) => ({ ok: true, tenant: S.presentTenant(req.tenant) })));
app.put('/settings', A(async (req) => {
  PANEL.requireManager(req);
  const b = req.body || {};
  const name = b.name == null ? req.tenant.name : S.clean(b.name, 120);
  if (!name || name.length < 2) S.fail(400, 'name is too short');
  const branding = b.branding == null ? req.tenant.branding
    : S.sanitizeJsonObject(b.branding, { name: 'branding' });
  const settings = b.settings == null ? req.tenant.settings
    : S.sanitizeJsonObject(b.settings, { name: 'settings' });
  const activity = b.activity === undefined ? req.tenant.activity
    : (S.ACTIVITIES.includes(b.activity) ? b.activity : S.fail(400, 'unknown activity'));
  const row = (await query(
    `UPDATE saas_tenants SET name=$2, branding=$3, settings=$4, activity=$5, updated_at=now()
      WHERE id=$1 RETURNING *`, [req.tenant.id, name, branding, settings, activity])).rows[0];
  return { ok: true, tenant: S.presentTenant(row) };
}));

// Radical AI design: draft/publish/rollback + custom sections. Manager
// role for writes; the design module gates the whole surface.
const designActor = (req) => `tenant:${req.tenantUser.email}`;
app.get('/design', A(async (req) => {
  S.assertModule(req.ent, 'design');
  return { ...(await DESIGN.getDesign(req.tenant)), options: DESIGN.designOptions() };
}));
app.put('/design', A(async (req) => {
  S.assertModule(req.ent, 'design'); PANEL.requireManager(req);
  return DESIGN.saveDraft(req.tenant, req.body || {}, designActor(req), 'panel');
}));
app.post('/design/publish', A(async (req) => {
  S.assertModule(req.ent, 'design'); PANEL.requireManager(req);
  return DESIGN.publishDesign(req.tenant, designActor(req), 'panel', (req.body || {}).note);
}));
app.post('/design/rollback', A(async (req) => {
  S.assertModule(req.ent, 'design'); PANEL.requireManager(req);
  return DESIGN.rollbackDesign(req.tenant, (req.body || {}).version, designActor(req), 'panel');
}));
app.post('/design/preview', A(async (req) => {
  S.assertModule(req.ent, 'design'); PANEL.requireManager(req);
  return DESIGN.previewDesign(req.tenant, designActor(req));
}));
app.post('/design/custom-section', A(async (req) => {
  S.assertModule(req.ent, 'design'); PANEL.requireManager(req);
  return DESIGN.createCustomSection(req.tenant, req.body || {}, designActor(req), 'panel');
}));
// Design v2: full custom pages, background/hero-media/header/motion blocks,
// the tenant's own sealed AI key, and chat-design (draft-first, preview link).
const designWrite = (fn) => A(async (req) => {
  S.assertModule(req.ent, 'design'); PANEL.requireManager(req);
  return fn(req);
});
app.post('/design/page', designWrite((req) =>
  DESIGN.setPageDesign(req.tenant, (req.body || {}).page, req.body || {}, designActor(req), 'panel')));
app.get('/design/page/:page', A(async (req) => {
  S.assertModule(req.ent, 'design');
  return DESIGN.getPageDesign(req.tenant, req.params.page);
}));
app.post('/design/background', designWrite((req) =>
  DESIGN.setBackground(req.tenant, req.body || {}, designActor(req), 'panel')));
app.post('/design/hero-media', designWrite((req) =>
  DESIGN.setHeroMedia(req.tenant, req.body || {}, designActor(req), 'panel')));
app.post('/design/header', designWrite((req) =>
  DESIGN.setHeaderDesign(req.tenant, req.body || {}, designActor(req), 'panel')));
app.post('/design/motion', designWrite((req) =>
  DESIGN.setMotion(req.tenant, req.body || {}, designActor(req), 'panel')));
app.put('/design/ai-key', designWrite((req) =>
  DESIGN.setAiKey(req.tenant, req.body || {}, designActor(req))));
app.delete('/design/ai-key', designWrite((req) =>
  DESIGN.deleteAiKey(req.tenant, designActor(req))));
const designChatLimit = rateLimit({ windowMs: 10 * 60e3, max: 30,
  standardHeaders: true, legacyHeaders: false });
app.post('/design/chat', designChatLimit, designWrite((req) =>
  DESIGN.chatDesign(req.tenant, req.body || {}, designActor(req))));

// Wider panel parity surfaces (blog, social, media, customers, finance,
// affiliates, analytics, verification, MCP, billing, team, domain, audit).
PANEL.mount(app, A);
router.use('/api/app', app);
// /api/v1/* aliases are rewritten to /api/* in app.js (same handlers).

// ---------- /api/hub/saas: super admin ----------
const hub = express.Router();
hub.use(asyncH(async (req, _res, next) => {
  const u = await users.sessionUser(req.cookies && req.cookies.nx_hub);
  if (!u) throw new HttpError(401, 'Login required', 'unauthorized');
  req.actor = await userActor({ query }, u, 'admin');
  if (!req.actor.roles.includes('super_admin') && !req.actor.permissions.has('settings.manage')
      && !req.actor.permissions.has('*')) {
    throw new HttpError(403, 'super admin required', 'forbidden');
  }
  if (!u.totp_enabled_at && (await SEC.policy()).require_2fa_admin) {
    throw new HttpError(403, 'Two-factor authentication must be turned on for your account first',
      'mfa_enrollment_required');
  }
  next();
}));
const H = (fn) => asyncH(async (req, res) => res.json(await fn(req)));
async function tenantOr404(id) {
  const t = idOf(id) && await S.tenantById(idOf(id));
  if (!t) notFound('tenant');
  return t;
}
hub.get('/tenants', H(async () => {
  const rows = (await query(
    `SELECT t.*, p.slug AS plan_slug, p.name_ar AS plan_name_ar,
       (SELECT count(*)::int FROM saas_tenant_users u WHERE u.tenant_id=t.id AND u.status='active') AS users_count,
       (SELECT count(*)::int FROM orbit_products x WHERE x.tenant_id=t.id AND x.status <> 'archived') AS products_count,
       (SELECT count(*)::int FROM orbit_orders x WHERE x.tenant_id=t.id) AS orders_count
     FROM saas_tenants t LEFT JOIN saas_plans p ON p.id=t.plan_id
     ORDER BY t.id`)).rows;
  return { ok: true, items: rows.map(r => ({ ...S.presentTenant(r), plan_slug: r.plan_slug,
    plan_name_ar: r.plan_name_ar, users_count: r.users_count,
    products_count: r.products_count, orders_count: r.orders_count })) };
}));
hub.get('/tenants/:id', H(async (req) => {
  const t = await tenantOr404(req.params.id);
  const ent = await S.entitlementsFor(t);
  return { ok: true, tenant: S.presentTenant(t), plan: ent.plan,
    entitlements: { modules: ent.modules, limits: ent.limits }, overrides: ent.overrides,
    usage: await S.usageFor(t.id) };
}));
const setStatus = (status, action) => H(async (req) => {
  const t = await tenantOr404(req.params.id);
  if (S.isPlatform(t)) S.fail(409, 'the platform tenant cannot be suspended', 'platform_tenant');
  return tx(async (db) => {
    const row = (await db.query(
      'UPDATE saas_tenants SET status=$2, updated_at=now() WHERE id=$1 RETURNING *',
      [t.id, status])).rows[0];
    // Sessions are kept so /api/app can answer 403 tenant_suspended (and
    // /api/saas/me can explain) instead of a bare 401.
    await S.auditSaas(db, req.actor.label, t.id, action, { from: t.status, to: status });
    return { ok: true, tenant: S.presentTenant(row) };
  });
});
hub.post('/tenants/:id/suspend', setStatus('suspended', 'tenant.suspend'));
hub.post('/tenants/:id/activate', setStatus('active', 'tenant.activate'));
hub.put('/tenants/:id/plan', H(async (req) => {
  const t = await tenantOr404(req.params.id);
  if (S.isPlatform(t)) S.fail(409, 'the platform tenant has full entitlements and no plan', 'platform_tenant');
  const b = req.body || {};
  let plan = null;
  if (b.plan_id != null) {
    plan = idOf(b.plan_id) && (await query('SELECT * FROM saas_plans WHERE id=$1', [idOf(b.plan_id)])).rows[0];
  } else if (b.plan_slug || b.plan) {
    plan = (await query('SELECT * FROM saas_plans WHERE slug=$1', [String(b.plan_slug || b.plan)])).rows[0];
  }
  if (!plan) S.fail(400, 'plan_id or plan_slug of an existing plan is required');
  return tx(async (db) => {
    const row = (await db.query(
      `UPDATE saas_tenants SET plan_id=$2, status=CASE WHEN status='trial' THEN 'active' ELSE status END,
         trial_ends_at=NULL, updated_at=now() WHERE id=$1 RETURNING *`, [t.id, plan.id])).rows[0];
    await S.auditSaas(db, req.actor.label, t.id, 'tenant.plan', { plan: plan.slug });
    return { ok: true, tenant: S.presentTenant(row), plan: S.presentPlan(plan) };
  });
}));
hub.put('/tenants/:id/overrides', H(async (req) => {
  const t = await tenantOr404(req.params.id);
  let list = (req.body || {}).overrides;
  if (!Array.isArray(list) && (req.body || {}).modules && typeof req.body.modules === 'object') {
    list = Object.entries(req.body.modules).map(([module, enabled]) => ({ module, enabled }));
  }
  if (!Array.isArray(list)) S.fail(400, 'overrides must be a list (it replaces the current set)');
  const cleaned = list.map(o => {
    if (!o || !S.MODULE_KEYS.includes(o.module)) S.fail(400, `unknown module: ${o && o.module}`, 'unknown_module');
    if (o.enabled != null && typeof o.enabled !== 'boolean') S.fail(400, 'enabled must be true, false or null');
    return { module: o.module, enabled: o.enabled == null ? null : o.enabled,
      limits: S.validateLimits(o.limits || {}) };
  });
  return tx(async (db) => {
    await db.query('DELETE FROM saas_entitlement_overrides WHERE tenant_id=$1', [t.id]);
    for (const o of cleaned) {
      await db.query(
        `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled, limits)
         VALUES ($1,$2,$3,$4)`, [t.id, o.module, o.enabled, o.limits]);
    }
    await S.auditSaas(db, req.actor.label, t.id, 'tenant.overrides', { overrides: cleaned });
    const ent = await S.entitlementsFor(t, db);
    return { ok: true, overrides: ent.overrides,
      entitlements: { modules: ent.modules, limits: ent.limits } };
  });
}));
// Owner password reset (e.g. the demo tenant, whose password is random and
// unknown by design). Sets a new password and ends the tenant's sessions.
hub.post('/tenants/:id/reset-owner-password', H(async (req) => {
  const t = await tenantOr404(req.params.id);
  const password = String((req.body || {}).password || '');
  const owner = (await query(
    `SELECT * FROM saas_tenant_users WHERE tenant_id=$1 AND role='owner' ORDER BY id LIMIT 1`,
    [t.id])).rows[0];
  if (!owner) notFound('tenant owner');
  const problem = SEC.passwordProblem(password, owner.email);
  if (problem) S.fail(400, problem, 'weak_password');
  const hash = await hashPassword(password);
  return tx(async (db) => {
    await db.query(
      'UPDATE saas_tenant_users SET password_hash=$2, updated_at=now() WHERE id=$1',
      [owner.id, hash]);
    await db.query('DELETE FROM saas_tenant_sessions WHERE tenant_user_id=$1', [owner.id]);
    await S.auditSaas(db, req.actor.label, t.id, 'tenant.owner_password_reset', { email: owner.email });
    return { ok: true };
  });
}));
hub.get('/plans', H(async () => {
  const rows = (await query('SELECT * FROM saas_plans ORDER BY sort, id')).rows;
  return { ok: true, items: rows.map(S.presentPlan), modules: S.MODULES, limit_keys: S.LIMIT_KEYS };
}));
hub.put('/plans', H(async (req) => {
  const b = req.body || {};
  const slug = slugOf(b.slug);
  const nameAr = S.clean(b.name_ar, 160);
  if (!nameAr) S.fail(400, 'name_ar is required');
  const price = S.money(b.price_monthly);
  if (!(price >= 0)) S.fail(400, 'price_monthly must be zero or more');
  const modules = S.validateModules(b.modules || {});
  const limits = S.validateLimits(b.limits || {});
  const status = ['active', 'archived'].includes(b.status) ? b.status : 'active';
  return tx(async (db) => {
    const row = (await db.query(
      `INSERT INTO saas_plans(slug, name_ar, name_en, price_monthly, modules, limits, status, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (slug) DO UPDATE SET name_ar=$2, name_en=$3, price_monthly=$4, modules=$5,
         limits=$6, status=$7, sort=$8, updated_at=now()
       RETURNING *`,
      [slug, nameAr, S.clean(b.name_en, 160), price, modules, limits, status,
       Number.isInteger(b.sort) ? b.sort : 0])).rows[0];
    await S.auditSaas(db, req.actor.label, null, 'plan.upsert', { slug, price_monthly: price });
    return { ok: true, item: S.presentPlan(row) };
  });
}));
// Super-admin billing view: every tenant's subscription state, open and
// paid invoices, platform Tap readiness, manual mark-paid/void for offline
// payments, and a manual lifecycle cycle run.
hub.get('/billing', H(async () => B.superAdminBilling()));
hub.post('/billing/run-cycle', H(async (req) => {
  const out = await B.runBillingCycle();
  await S.auditSaas({ query }, req.actor.label, null, 'billing.cycle_run',
    { checked: out.checked });
  return out;
}));
hub.post('/billing/invoices/:id/mark-paid', H(async (req) =>
  B.markInvoicePaid(req.params.id, req.actor.label)));
hub.post('/billing/invoices/:id/void', H(async (req) =>
  B.voidInvoice(req.params.id, req.actor.label)));
hub.get('/audit', H(async (req) => {
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const tenantId = idOf(req.query.tenant_id);
  const rows = (await query(
    `SELECT a.*, t.slug AS tenant_slug FROM saas_audit a
       LEFT JOIN saas_tenants t ON t.id=a.tenant_id
      ${tenantId ? 'WHERE a.tenant_id=$2' : ''} ORDER BY a.at DESC, a.id DESC LIMIT $1`,
    tenantId ? [limit, tenantId] : [limit])).rows;
  return { ok: true, items: rows.map(r => ({ id: Number(r.id), actor: r.actor,
    tenant_id: r.tenant_id ? Number(r.tenant_id) : null, tenant_slug: r.tenant_slug,
    action: r.action, detail: r.detail, at: r.at })) };
}));
router.use('/api/hub/saas', hub);

// ---------- /mcp/tenant: the tenant's own assistant connection ----------
// Minimal MCP (JSON-RPC 2.0 over HTTP) authenticated by the tenant's named
// assistant token (panel → ربط الذكاء الاصطناعي). Every tool is scoped to
// that tenant and gated by the same entitlements as the panel; a token
// whose plan dropped the MCP module stops working immediately.
const TENANT_MCP_TOOLS = [
  { name: 'get_overview', description: 'Business overview: visits, orders, revenue, bookings, inquiries, usage vs plan limits (last 30 days + 14-day series).', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_products', description: 'List the business catalogue (services, digital and physical products) with prices and status.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_orders', description: 'List recent customer orders with payment and fulfilment status.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } } } },
  { name: 'list_bookings', description: 'List recent bookings with customer and status.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } } } },
  { name: 'list_blog_articles', description: 'List blog articles (draft, scheduled, published). Requires the blog module.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_leads', description: 'List leads/customers who contacted the business. Requires the customers module.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } } } },
  { name: 'get_billing', description: 'Subscription plan, period, grace and billing invoices for this business.', inputSchema: { type: 'object', properties: {} } },
  { name: 'create_blog_draft', description: 'Create a blog article draft (never published automatically). Requires the blog module and a content.write token.', inputSchema: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, slug: { type: 'string' }, body_ar: { type: 'string' }, excerpt_ar: { type: 'string' } } } },
  { name: 'get_design_guide', description: 'How to design this page radically with AI, including inspiration-based design: translate a screenshot/link/description of a liked site into an original design spec (style only, never copy text/images/logo/assets). Call first.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_design', description: 'Current page design: draft + published spec (tokens, layout, hero, ordered sections), versions. Requires the design module.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_design_options', description: 'Everything designable: starter templates per activity, hero/navbar/footer variants, section types/variants, token schema, limits and custom-section safety rules. Call this before designing.', inputSchema: { type: 'object', properties: {} } },
  { name: 'apply_design', description: 'Apply a full or partial design spec as a DRAFT (tokens/layout/hero/sections; template key optional). Set publish:true only when the owner asked to go live. Requires design.write scope.', inputSchema: { type: 'object', properties: { design: { type: 'object' }, template: { type: 'string' }, publish: { type: 'boolean' }, note: { type: 'string' } } } },
  { name: 'create_custom_section', description: 'Add a radical custom HTML/CSS section to the draft. Sanitized: no scripts/iframes/forms/handlers/external URLs; CSS auto-scoped. Requires design.write scope.', inputSchema: { type: 'object', required: ['html'], properties: { id: { type: 'string' }, title_ar: { type: 'string' }, html: { type: 'string' }, css: { type: 'string' }, position: { type: 'integer' }, publish: { type: 'boolean' } } } },
  { name: 'preview_design', description: 'Create a private 2-hour preview link showing the current draft design on the real page.', inputSchema: { type: 'object', properties: {} } },
  { name: 'publish_design', description: 'Publish the current draft design live immediately (no deploy). Requires design.write scope.', inputSchema: { type: 'object', properties: { note: { type: 'string' } } } },
  { name: 'rollback_design', description: 'Roll the live design back to an earlier published version (omit version for the previous one). Requires design.write scope.', inputSchema: { type: 'object', properties: { version: { type: 'integer' } } } },
  { name: 'get_page_design', description: 'One full custom page from the draft (home/services/products/bookings/blog/inquiry/login): enabled, html, css, scope_class, placeholders. Requires the design module.', inputSchema: { type: 'object', required: ['page'], properties: { page: { type: 'string', enum: DESIGN.PAGE_KEYS } } } },
  { name: 'set_page_design', description: 'Replace a FULL page with custom HTML/CSS as a DRAFT (radical redesign). CSS auto-scoped, @keyframes allowed; commerce MUST use placeholders ({{products}}, {{booking_form}}, ...). publish:true only when the owner asked to go live. Requires design.write scope.', inputSchema: { type: 'object', required: ['page'], properties: { page: { type: 'string', enum: DESIGN.PAGE_KEYS }, html: { type: 'string' }, css: { type: 'string' }, enabled: { type: 'boolean' }, publish: { type: 'boolean' } } } },
  { name: 'set_background', description: 'Set the page background block (color/gradient/image + overlay/blur/position/fixed) on the draft. Requires design.write scope.', inputSchema: { type: 'object', properties: { background: { type: 'object' }, publish: { type: 'boolean' } } } },
  { name: 'set_hero_media', description: 'Set the hero media block (image/poster, fit, focal position, overlay, height, show) on the draft. Requires design.write scope.', inputSchema: { type: 'object', properties: { hero_media: { type: 'object' }, publish: { type: 'boolean' } } } },
  { name: 'set_header_design', description: 'Set the header block (variant synced with layout.navbar, logo size, nav align, button style/size/radius harmonized per variant, sticky/transparent/glass, mobile menu, login/register/language, CTA) on the draft. Requires design.write scope.', inputSchema: { type: 'object', properties: { header: { type: 'object' }, publish: { type: 'boolean' } } } },
  { name: 'set_motion', description: 'Set the motion block (preset none/subtle/lively/cinematic/playful, hero entrance, reveal, marquee, counters, hover, parallax, speed 0.5-2) on the draft. Requires design.write scope.', inputSchema: { type: 'object', properties: { motion: { type: 'object' }, publish: { type: 'boolean' } } } },
  { name: 'list_placeholders', description: 'Placeholder tokens for custom pages/sections ({{products}}, {{booking_form}}, ...) with what each renders. Call before writing a custom page.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_content_overview', description: 'Blog and social at a glance for THIS business: each section on/off, timing, next/last run, waiting counts, missing setup.', inputSchema: { type: 'object', properties: { stream: { type: 'string', enum: ['blog', 'blog_social', 'social'] } } } },
  { name: 'list_content_items', description: 'Content plan/calendar of this business: articles and social posts with status, time, channel and link.', inputSchema: { type: 'object', properties: { stream: { type: 'string' }, kind: { type: 'string', enum: ['article', 'post'] }, status: { type: 'string' }, channel: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, q: { type: 'string' }, limit: { type: 'integer' } } } },
  { name: 'get_executor_status', description: 'CALL FIRST at every scheduled pass: pinned executor, your mode (active/standby), pass/standby times, due runs, STOP/START order. Standby: stop at once, read nothing.', inputSchema: { type: 'object', properties: {} } },
  { name: 'register_executor_pass', description: 'Register how YOU pass: method scheduled|instant|standby with pass_times/standby_times HH:MM Asia/Riyadh. Only your own connection.', inputSchema: { type: 'object', required: ['method'], properties: { method: { type: 'string', enum: ['scheduled', 'instant', 'standby'] }, pass_times: { type: 'array', items: { type: 'string' } }, standby_times: { type: 'array', items: { type: 'string' } } } } },
  { name: 'claim_content_run', description: 'Take ONE waiting run of this business. Returns work, rules, guides and exact steps plus run_id and claim. claimed:false means stop.', inputSchema: { type: 'object', properties: { run_id: { type: 'integer' }, stream: { type: 'string', enum: ['blog', 'blog_social', 'social', 'command'] } } } },
  { name: 'get_content_instructions', description: 'Read this business live instructions one part at a time: blog-guide, blog-run, blog-social-run, social-playbook, social-run. Inside a run pass run_id and claim and read EVERY part.', inputSchema: { type: 'object', required: ['key'], properties: { key: { type: 'string', enum: ['blog-guide', 'blog-run', 'blog-social-run', 'social-playbook', 'social-run'] }, part: { type: 'integer', minimum: 1 }, run_id: { type: 'integer' }, claim: { type: 'string' } } } },
  { name: 'propose_content_instructions', description: 'Propose new full text for one instruction. Waits for the owner in the panel; live text unchanged.', inputSchema: { type: 'object', required: ['key', 'body'], properties: { key: { type: 'string' }, body: { type: 'string' }, note: { type: 'string' } } } },
  { name: 'submit_blog_article', description: 'Hand over the finished article of your run: BOTH languages under ONE slug as langs.ar/langs.en {fields, body}. Checked, then published at its time or sent for approval.', inputSchema: { type: 'object', required: ['run_id', 'claim', 'slug'], properties: { run_id: { type: 'integer' }, claim: { type: 'string' }, slug: { type: 'string' }, langs: { type: 'object' } } } },
  { name: 'submit_social_posts', description: 'Hand over finished posts of your run. Checked, then scheduled through this business Buffer account or sent for approval. All or nothing.', inputSchema: { type: 'object', required: ['run_id', 'claim', 'posts'], properties: { run_id: { type: 'integer' }, claim: { type: 'string' }, posts: { type: 'array', items: { type: 'object' } } } } },
  { name: 'submit_article_edit', description: 'Hand over an article edit a person asked for. Saved as a proposal; nothing changes until accepted in the panel.', inputSchema: { type: 'object', required: ['run_id', 'claim', 'edits'], properties: { run_id: { type: 'integer' }, claim: { type: 'string' }, edits: { type: 'array', items: { type: 'object' } } } } },
  { name: 'complete_content_run', description: 'Close your run with a short Arabic report. status failed with the reason when it could not be finished.', inputSchema: { type: 'object', required: ['run_id', 'claim', 'status', 'report'], properties: { run_id: { type: 'integer' }, claim: { type: 'string' }, status: { type: 'string', enum: ['done', 'failed'] }, report: { type: 'string' } } } },
  { name: 'approve_content_item', description: 'Pass on the owner explicit approval of a review item. Only when chat approval is on for the section and never for your own open run.', inputSchema: { type: 'object', required: ['item'], properties: { item: { type: 'integer' } } } },
  { name: 'get_marketing_knowledge', description: 'This business knowledge base. Only status=approved entries are facts.', inputSchema: { type: 'object', properties: { kind: { type: 'string' }, status: { type: 'string' }, lang: { type: 'string' }, q: { type: 'string' }, key: { type: 'string' } } } },
  { name: 'propose_knowledge_entry', description: 'Add/edit a knowledge entry of this business. Saved as needs_confirmation until a person approves it.', inputSchema: { type: 'object', required: ['key', 'kind', 'title'], properties: { key: { type: 'string' }, kind: { type: 'string' }, lang: { type: 'string' }, title: { type: 'string' }, body: { type: 'string' }, data: { type: 'object' }, source: { type: 'string' } } } },
];
async function tenantMcpCall(tenant, token, ent, name, args = {}) {
  const tid = tenant.id;
  const limit = Math.min(100, Math.max(1, parseInt(args.limit, 10) || 20));
  switch (name) {
    case 'get_overview': {
      const req = { tenant, ent, tenantUser: { email: `mcp:${token.name}`, role: 'admin' } };
      return PANEL.overview(req);
    }
    case 'list_products': {
      const rows = (await query(
        'SELECT id, slug, kind, name_ar, name_en, price_amount::float AS price_amount, status, stock_qty FROM orbit_products WHERE tenant_id=$1 ORDER BY sort, id LIMIT 200',
        [tid])).rows;
      return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id) })) };
    }
    case 'list_orders': {
      const rows = (await query(
        `SELECT s.ref_code, o.kind, o.fulfillment_status, o.total::float AS total,
           o.currency, o.paid_at, o.invoice_ref, o.created_at, s.data->>'name' AS customer_name
         FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
         WHERE o.tenant_id=$1 ORDER BY o.created_at DESC LIMIT $2`, [tid, limit])).rows;
      return { ok: true, items: rows };
    }
    case 'list_bookings': {
      S.assertModule(ent, 'bookings');
      const rows = (await query(
        `SELECT b.id, bs.name_ar AS service_ar, b.starts_at, b.ends_at, b.status,
           b.customer_name, b.customer_email, b.customer_phone
         FROM orbit_bookings b JOIN orbit_booking_services bs ON bs.id=b.service_id
         WHERE b.tenant_id=$1 ORDER BY b.starts_at DESC LIMIT $2`, [tid, limit])).rows;
      return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id) })) };
    }
    case 'list_blog_articles': {
      S.assertModule(ent, 'blog');
      const rows = (await query(
        `SELECT id, title, slug, status, publish_at, planned_for, created_at
           FROM content_items WHERE tenant_id=$1 AND stream='blog' AND kind='article'
             AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 100`, [tid])).rows;
      return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id),
        status: r.status === 'planned' ? 'draft' : r.status })) };
    }
    case 'list_leads': {
      S.assertModule(ent, 'customers');
      const rows = (await query(
        `SELECT id, ref_code, status, name, email, phone, interest, created_at
           FROM hub_leads WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT $2`,
        [tid, limit])).rows;
      return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id) })) };
    }
    case 'get_billing':
      return B.billingOverview(tenant);
    case 'create_blog_draft': {
      S.assertModule(ent, 'blog');
      if (!(token.scopes || []).includes('content.write')) {
        S.fail(403, 'this token is read-only; create a token with content.write scope', 'forbidden_scope');
      }
      const title = S.clean(args.title, 300);
      if (!title) S.fail(400, 'title is required');
      // Slug optional: derive from an ASCII title, else a unique draft slug.
      const derived = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
      const slug = args.slug ? slugOf(args.slug)
        : (derived.length >= 3 ? derived : `draft-${Date.now().toString(36)}`);
      const usage = await S.usageFor(tid);
      S.assertLimit(ent, usage, 'content_items');
      const clash = (await query(
        `SELECT id FROM content_items WHERE tenant_id=$1 AND slug=$2 AND kind='article'
           AND status <> 'cancelled'`, [tid, slug])).rows[0];
      if (clash) S.fail(409, 'an article with this slug already exists', 'slug_taken');
      const row = (await query(
        `INSERT INTO content_items(tenant_id, stream, kind, status, title, slug, text, data, created_by)
         VALUES ($1,'blog','article','planned',$2,$3,$4,$5,$6) RETURNING id, title, slug, status`,
        [tid, title, slug, S.clean(args.excerpt_ar, 600),
         { body_ar: S.clean(args.body_ar, 60000) || '', excerpt_ar: S.clean(args.excerpt_ar, 600) || '' },
         `mcp:${token.name}`])).rows[0];
      return { ok: true, item: { id: Number(row.id), title: row.title, slug: row.slug, status: 'draft' } };
    }
    case 'get_design_guide': {
      S.assertModule(ent, 'design');
      return DESIGN.designGuide();
    }
    case 'get_design': {
      S.assertModule(ent, 'design');
      return DESIGN.getDesign(tenant);
    }
    case 'list_design_options': {
      S.assertModule(ent, 'design');
      return { ok: true, options: DESIGN.designOptions() };
    }
    case 'get_page_design': {
      S.assertModule(ent, 'design');
      return DESIGN.getPageDesign(tenant, args.page);
    }
    case 'list_placeholders': {
      S.assertModule(ent, 'design');
      return { ok: true, placeholders: DESIGN.PLACEHOLDERS,
        placeholder_info: DESIGN.PLACEHOLDER_INFO, page_keys: DESIGN.PAGE_KEYS };
    }
    case 'apply_design': case 'create_custom_section':
    case 'publish_design': case 'rollback_design':
    case 'set_page_design': case 'set_background': case 'set_hero_media':
    case 'set_header_design': case 'set_motion': {
      S.assertModule(ent, 'design');
      const scopes = token.scopes || [];
      if (!scopes.includes('design.write') && !scopes.includes('content.write')) {
        S.fail(403, 'this token cannot design; create a token with design.write scope', 'forbidden_scope');
      }
      const actor = `mcp:${token.name}`;
      if (name === 'apply_design') return DESIGN.applyDesign(tenant, args, actor, 'mcp');
      if (name === 'create_custom_section') return DESIGN.createCustomSection(tenant, args, actor, 'mcp');
      if (name === 'publish_design') return DESIGN.publishDesign(tenant, actor, 'mcp', args.note);
      if (name === 'set_page_design') return DESIGN.setPageDesign(tenant, args.page, args, actor, 'mcp');
      if (name === 'set_background') return DESIGN.setBackground(tenant, args, actor, 'mcp');
      if (name === 'set_hero_media') return DESIGN.setHeroMedia(tenant, args, actor, 'mcp');
      if (name === 'set_header_design') return DESIGN.setHeaderDesign(tenant, args, actor, 'mcp');
      if (name === 'set_motion') return DESIGN.setMotion(tenant, args, actor, 'mcp');
      return DESIGN.rollbackDesign(tenant, args.version, actor, 'mcp');
    }
    case 'preview_design': {
      S.assertModule(ent, 'design');
      return DESIGN.previewDesign(tenant, `mcp:${token.name}`);
    }
    case 'get_content_overview': case 'list_content_items': case 'get_executor_status':
    case 'register_executor_pass': case 'claim_content_run': case 'get_content_instructions':
    case 'propose_content_instructions': case 'submit_blog_article': case 'submit_social_posts':
    case 'submit_article_edit': case 'complete_content_run': case 'approve_content_item':
    case 'get_marketing_knowledge': case 'propose_knowledge_entry': {
      const CT = require('../content/service');
      const CTC = require('../content/connections');
      const K = require('../knowledge/service');
      const SC = require('../content/scope');
      await SC.ensureTenantContent({ query }, tid);
      const scopes = token.scopes || [];
      const write = scopes.includes('content.write');
      const perms = ['content.read', 'knowledge.read'];
      if (write) perms.push('content.write', 'knowledge.write', 'content.approve');
      const a = { type: 'api_token', id: `tenant-token:${token.id}`, tokenId: Number(token.id),
        label: `mcp:${token.name}`, channel: 'tenant-mcp', roles: [],
        permissions: new Set(perms), tenant_id: Number(tid), tenantAudit: true };
      const contentGate = () => {
        if (!ent.modules.blog.enabled && !ent.modules['content-calendar'].enabled
            && !ent.modules.social.enabled) S.assertModule(ent, 'blog');
      };
      switch (name) {
        case 'get_content_overview': contentGate(); return CT.overview(a, args.stream);
        case 'list_content_items': contentGate(); return CT.listItems(a, args);
        case 'get_executor_status': contentGate(); return CT.executorStatus(a);
        case 'register_executor_pass': contentGate(); return CTC.registerPass(a, args);
        case 'claim_content_run': contentGate(); return CT.claimRun(a, args);
        case 'get_content_instructions': contentGate(); return CT.readGuide(a, args);
        case 'propose_content_instructions': contentGate(); return CT.proposeGuide(a, args.key, args);
        case 'submit_blog_article': S.assertModule(ent, 'blog'); return CT.submitArticle(a, args);
        case 'submit_social_posts': S.assertModule(ent, 'social'); return CT.submitPosts(a, args);
        case 'submit_article_edit': S.assertModule(ent, 'blog'); return CT.submitEdit(a, args);
        case 'complete_content_run': contentGate(); return CT.completeRun(a, args);
        case 'approve_content_item': contentGate(); return CT.approveItem(a, args.item);
        case 'get_marketing_knowledge': contentGate(); return args.key ? K.get(a, args.key) : K.list(a, args);
        case 'propose_knowledge_entry': contentGate(); return K.upsert(a, { ...args, approve: false });
        default: S.fail(404, `unknown tool: ${name}`, 'unknown_tool');
      }
    }
    default:
      S.fail(404, `unknown tool: ${name}`, 'unknown_tool');
  }
}
router.post('/mcp/tenant', rateLimit({ windowMs: 60e3, max: 120 }), asyncH(async (req, res) => {
  const rpc = req.body || {};
  const id = rpc.id === undefined ? null : rpc.id;
  const reply = (result) => res.json({ jsonrpc: '2.0', id, result });
  const rpcError = (code, message, data) =>
    res.json({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } });
  const bearer = (/^Bearer\s+(.+)$/i.exec(req.get('authorization') || '') || [])[1];
  const auth = await ACC.tenantByApiToken(bearer).catch(() => null);
  if (!auth) return res.status(401).json({ jsonrpc: '2.0', id,
    error: { code: -32001, message: 'a valid tenant assistant token is required' } });
  const { tenant, token } = auth;
  if (tenant.status === 'suspended') {
    return rpcError(-32003, 'this business account is suspended', { code: 'tenant_suspended' });
  }
  const ent = await S.entitlementsFor(tenant);
  if (!ent.modules.mcp.enabled) {
    return rpcError(-32003, 'the MCP module is not included in this plan',
      { code: 'upgrade_required', module: 'mcp' });
  }
  try {
    if (rpc.method === 'initialize') {
      return reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} },
        serverInfo: { name: 'nx-orbit-tenant', version: '1.0.0' },
        instructions: `Assistant connection for ${tenant.name} (orbit.nx.sa/${tenant.slug}). All data is scoped to this business.` });
    }
    if (rpc.method === 'notifications/initialized' || rpc.method === 'ping') return reply({});
    if (rpc.method === 'tools/list') return reply({ tools: TENANT_MCP_TOOLS });
    if (rpc.method === 'tools/call') {
      const params = rpc.params || {};
      const out = await tenantMcpCall(tenant, token, ent, params.name, params.arguments || {});
      return reply({ content: [{ type: 'text', text: JSON.stringify(out) }],
        structuredContent: out, isError: false });
    }
    return rpcError(-32601, `method not found: ${rpc.method}`);
  } catch (e) {
    return reply({ content: [{ type: 'text', text: e.message || 'tool failed' }],
      isError: true, ...(e.code ? { code: e.code } : {}) });
  }
}));

module.exports = router;
