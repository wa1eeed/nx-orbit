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
  if (req.tenant.status === 'suspended') {
    throw new HttpError(403, 'this business account is suspended', 'tenant_suspended');
  }
  const trialExpired = req.tenant.status === 'trial' && req.tenant.trial_ends_at
    && new Date(req.tenant.trial_ends_at) < new Date();
  if (trialExpired && !['GET', 'HEAD'].includes(req.method)) {
    throw new HttpError(403, 'the trial has ended; choose a plan to continue', 'trial_expired');
  }
  req.ent = await S.entitlementsFor(req.tenant);
  next();
}));
const A = (fn) => asyncH(async (req, res) => res.json(await fn(req)));
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');

app.get('/dashboard', A(async (req) => {
  const tid = req.tenant.id;
  const stats = (await query(`SELECT
    (SELECT count(*)::int FROM orbit_products WHERE tenant_id=$1 AND status='published') AS products_published,
    (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1) AS orders_total,
    (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1 AND fulfillment_status='awaiting_payment') AS orders_awaiting_payment,
    (SELECT coalesce(sum(total),0)::float FROM orbit_orders WHERE tenant_id=$1 AND paid_at IS NOT NULL) AS revenue_paid_total,
    (SELECT coalesce(sum(total),0)::float FROM orbit_orders WHERE tenant_id=$1 AND paid_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh') AS revenue_paid_month,
    (SELECT count(*)::int FROM orbit_bookings WHERE tenant_id=$1 AND status='confirmed' AND starts_at >= now()) AS bookings_upcoming,
    (SELECT count(*)::int FROM orbit_client_subscriptions WHERE tenant_id=$1 AND status='active') AS subscriptions_active,
    (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
       WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.deleted_at IS NULL) AS inquiries_total`,
  [tid])).rows[0];
  const recentOrders = (await query(
    `SELECT o.submission_id AS id, s.ref_code, o.kind, o.item_kind, o.fulfillment_status,
            o.total::float AS total, o.currency, o.paid_at, o.created_at,
            s.data->>'name' AS customer_name
       FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
      WHERE o.tenant_id=$1 ORDER BY o.created_at DESC LIMIT 10`, [tid])).rows;
  return { ok: true, tenant: S.presentTenant(req.tenant), stats,
    usage: await S.usageFor(tid), recent_orders: recentOrders };
}));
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
  created_at: c.created_at, updated_at: c.updated_at });
app.get('/content', A(async (req) => {
  if (!req.ent.modules.blog.enabled && !req.ent.modules['content-calendar'].enabled
      && !req.ent.modules.social.enabled) S.assertModule(req.ent, 'blog');
  const rows = (await query(
    `SELECT * FROM content_items WHERE tenant_id=$1 AND status <> 'cancelled'
      ORDER BY planned_for NULLS LAST, id LIMIT 200`, [req.tenant.id])).rows;
  return { ok: true, items: rows.map(presentContent) };
}));
app.get('/content/:id', A(async (req) => {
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
       S.sanitizeJsonObject(b.data || {}, { name: 'data' }),
       `tenant:${req.tenantUser.email}`])).rows[0];
    return { ok: true, item: presentContent(row) };
  });
}));

// Tenant settings: name + branding + storefront settings JSON. Slug and
// custom domain are not tenant-editable (domain needs verification first).
app.get('/settings', A(async (req) => ({ ok: true, tenant: S.presentTenant(req.tenant) })));
app.put('/settings', A(async (req) => {
  const b = req.body || {};
  const name = b.name == null ? req.tenant.name : S.clean(b.name, 120);
  if (!name || name.length < 2) S.fail(400, 'name is too short');
  const branding = b.branding == null ? req.tenant.branding
    : S.sanitizeJsonObject(b.branding, { name: 'branding' });
  const settings = b.settings == null ? req.tenant.settings
    : S.sanitizeJsonObject(b.settings, { name: 'settings' });
  const row = (await query(
    `UPDATE saas_tenants SET name=$2, branding=$3, settings=$4, updated_at=now()
      WHERE id=$1 RETURNING *`, [req.tenant.id, name, branding, settings])).rows[0];
  return { ok: true, tenant: S.presentTenant(row) };
}));
router.use('/api/app', app);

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

module.exports = router;
