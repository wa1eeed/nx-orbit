'use strict';
/* NX Orbit storefront: digital-services catalogue, checkout and the purchase
 * module inside the requests inbox. One inbox, two kinds — an inquiry is a
 * plain form submission and shows as-is; a purchase order adds an
 * orbit_orders row (snapshot items, Tap payment attempts, fulfilment,
 * invoice) beside the same request. An inquiry converts to a purchase order
 * in place: same record, same conversation, a payment link goes to the
 * customer. Unpaid orders sit quietly as awaiting_payment.
 *
 * Money honesty: a Tap charge row is an attempt, never proof. Only a
 * verified live CAPTURED webhook for the exact amount marks an order paid.
 * Test-mode captures are recorded on the timeline and confirm nothing. With
 * no Tap keys the order is still created and the customer is told payment is
 * not enabled yet — nothing pretends to be paid. */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const { requirePerm } = require('../../core/actor');
const { audit } = require('../../core/audit');
const { HttpError } = require('../../lib/http');
const { emit } = require('../../core/events');

const fail = (s, m, c = 'bad_request') => { throw new HttpError(s, m, c); };
const clean = (v, max) => { if (v == null) return null; const s = String(v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim(); return s ? s.slice(0, max) : null; };
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const siteUrl = () => (process.env.SITE_URL || process.env.PUBLIC_ORIGIN || 'https://orbit.nx.sa').replace(/\/$/, '');
const blogUrl = () => (process.env.BLOG_URL || 'https://blog.orbit.nx.sa').replace(/\/$/, '');
const VAT_RATE = 15;
const FULFILLMENT = ['awaiting_payment', 'in_progress', 'waiting_customer', 'shipped', 'delivered', 'cancelled', 'refunded'];
const FULFILLMENT_AR = { awaiting_payment: 'بانتظار الدفع', in_progress: 'قيد التنفيذ', waiting_customer: 'بانتظار العميل', shipped: 'تم الشحن', delivered: 'تم التسليم', cancelled: 'ملغي', refunded: 'مسترجع' };
/* Physical orders reuse the same statuses with shipping words:
   in_progress = قيد التجهيز, shipped = تم الشحن, delivered = تم التسليم. */
const FULFILLMENT_AR_PHYSICAL = { ...FULFILLMENT_AR, in_progress: 'قيد التجهيز' };
const PRODUCT_KINDS = ['service', 'digital', 'physical'];
// Multi-tenancy (069): catalogue/order/booking rows carry tenant_id. Public
// calls resolve a tenant (subdomain/custom domain/?tenant=slug) in
// modules/orbit/public; everything else defaults to the platform tenant, so
// the existing storefront and dashboard behaviour is unchanged.
let platformTenantIdCache = null;
async function platformTenantId() {
  if (platformTenantIdCache) return platformTenantIdCache;
  const r = (await query("SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0];
  if (r) platformTenantIdCache = r.id;
  return platformTenantIdCache;
}
async function tenantIdOf(opts) {
  if (opts && (opts.tenant_id || opts.tenantId)) return opts.tenant_id || opts.tenantId;
  if (opts && opts.id && opts.slug && opts.status) return opts.id; // a tenant row
  return platformTenantId();
}
const THEMES = ['orbital', 'light', 'teal', 'sand'];

// ---------- storefront settings: «إعدادات الواجهة» ----------
// One settings record (orbit_store) drives the whole storefront so Orbit can
// run any activity: theme preset, activity preset + module toggles, brand
// colours/radius/font/logo, site name/tagline, homepage hero + section
// order/visibility + featured items, and SEO/AEO/GEO. Defaults = current look.
const ACTIVITIES = ['general', 'services', 'store', 'clinic', 'subscriptions'];
const MODULES = ['services', 'products', 'subscriptions', 'bookings', 'blog'];
const SECTIONS = ['services', 'products', 'subscriptions', 'booking', 'how', 'faq', 'inquiry'];
const ACTIVITY_PRESETS = {
  general:       { modules: { services: true, products: true, subscriptions: true, bookings: true, blog: true },
                   sections: ['services', 'products', 'subscriptions', 'booking', 'how', 'faq', 'inquiry'] },
  services:      { modules: { services: true, products: false, subscriptions: true, bookings: true, blog: true },
                   sections: ['services', 'booking', 'subscriptions', 'how', 'faq', 'inquiry'] },
  store:         { modules: { services: true, products: true, subscriptions: false, bookings: false, blog: true },
                   sections: ['products', 'services', 'how', 'faq', 'inquiry'] },
  clinic:        { modules: { services: true, products: false, subscriptions: true, bookings: true, blog: true },
                   sections: ['booking', 'services', 'subscriptions', 'how', 'faq', 'inquiry'] },
  subscriptions: { modules: { services: true, products: false, subscriptions: true, bookings: false, blog: true },
                   sections: ['subscriptions', 'services', 'how', 'faq', 'inquiry'] },
};
const THEME_BG = { orbital: '#fbfaff', light: '#fbfaff', teal: '#170b33', sand: '#fdf9f2' };
const FONTS = ['tajawal', 'system', 'segoe', 'tahoma', 'serif']; // legacy values resolve to Tajawal in the storefront
function storeDefaults() {
  return { theme: 'orbital', shipping_flat: 0, activity: 'general',
    modules: { ...ACTIVITY_PRESETS.general.modules },
    brand: { primary: '', secondary: '', accent: '', radius: 'md', font: 'tajawal', logo_url: '' },
    site: { name_ar: '', name_en: '', tagline_ar: '', tagline_en: '' },
    hero: { title_ar: '', title_en: '', subtitle_ar: '', subtitle_en: '', cta_ar: '', cta_en: '' },
    sections: [...ACTIVITY_PRESETS.general.sections], hidden_sections: [], featured: [],
    seo: { title_ar: '', title_en: '', description_ar: '', description_en: '', og_image: '',
      canonical: '', robots_index: true, faq: [] } };
}
const hexColor = (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toLowerCase() : '');
function luminance(hex) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrastRatio(a, b) {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function sanitizeStore(input = {}, cur = storeDefaults()) {
  const d = storeDefaults();
  const pick = (obj, keys, max = 300) => Object.fromEntries(keys.map(k =>
    [k, clean((obj || {})[k], max) || '']));
  const out = { ...d, ...cur };
  if (THEMES.includes(input.theme)) out.theme = input.theme;
  if (input.shipping_flat !== undefined) out.shipping_flat = Math.max(0, money(input.shipping_flat));
  if (ACTIVITIES.includes(input.activity)) out.activity = input.activity;
  if (input.modules && typeof input.modules === 'object') {
    out.modules = { ...out.modules };
    for (const m of MODULES) if (typeof input.modules[m] === 'boolean') out.modules[m] = input.modules[m];
  }
  if (input.brand && typeof input.brand === 'object') {
    out.brand = { ...out.brand,
      primary: hexColor(input.brand.primary), secondary: hexColor(input.brand.secondary),
      accent: hexColor(input.brand.accent),
      radius: ['sm', 'md', 'lg'].includes(input.brand.radius) ? input.brand.radius : out.brand.radius,
      font: FONTS.includes(input.brand.font) ? input.brand.font : out.brand.font,
      logo_url: clean(input.brand.logo_url, 500) || '' };
    if (out.brand.logo_url && !/^https?:\/\//.test(out.brand.logo_url)) out.brand.logo_url = '';
  }
  if (input.site) out.site = { ...out.site, ...pick(input.site, ['name_ar', 'name_en', 'tagline_ar', 'tagline_en'], 160) };
  if (input.hero) out.hero = { ...out.hero, ...pick(input.hero,
    ['title_ar', 'title_en', 'subtitle_ar', 'subtitle_en', 'cta_ar', 'cta_en'], 300) };
  if (Array.isArray(input.sections)) {
    const seen = [...new Set(input.sections.filter(x => SECTIONS.includes(x)))];
    out.sections = [...seen, ...SECTIONS.filter(x => !seen.includes(x))];
  }
  if (Array.isArray(input.hidden_sections)) {
    out.hidden_sections = [...new Set(input.hidden_sections.filter(x => SECTIONS.includes(x)))];
  }
  if (Array.isArray(input.featured)) {
    out.featured = [...new Set(input.featured.map(x => clean(x, 80)).filter(Boolean))].slice(0, 24);
  }
  if (input.seo && typeof input.seo === 'object') {
    out.seo = { ...out.seo, ...pick(input.seo,
      ['title_ar', 'title_en', 'description_ar', 'description_en', 'og_image', 'canonical'], 500),
      robots_index: input.seo.robots_index !== false,
      faq: (Array.isArray(input.seo.faq) ? input.seo.faq : out.seo.faq).slice(0, 20)
        .map(f => ({ q_ar: clean(f.q_ar, 300) || '', a_ar: clean(f.a_ar, 1500) || '',
          q_en: clean(f.q_en, 300) || '', a_en: clean(f.a_en, 1500) || '' }))
        .filter(f => (f.q_ar && f.a_ar) || (f.q_en && f.a_en)) };
    if (out.seo.og_image && !/^https?:\/\//.test(out.seo.og_image)) out.seo.og_image = '';
    if (out.seo.canonical && !/^https?:\/\//.test(out.seo.canonical)) out.seo.canonical = '';
  }
  return out;
}
async function storeSettings() {
  const { getSetting } = require('../../core/settings');
  const v = await getSetting({ query }, 'orbit_store').catch(() => ({}));
  return sanitizeStore(v || {}, storeDefaults());
}
async function updateStoreSettings(actor, input = {}) {
  requirePerm(actor, 'settings.manage');
  const cur = await storeSettings();
  // Applying an activity preset reorders sections + toggles modules, unless
  // the owner also sent explicit overrides in the same save.
  let merged = { ...input };
  if (ACTIVITIES.includes(input.activity) && input.activity !== cur.activity && input.apply_preset) {
    const preset = ACTIVITY_PRESETS[input.activity];
    merged = { ...merged,
      modules: { ...preset.modules, ...(input.modules || {}) },
      sections: input.sections || preset.sections };
  }
  const next = sanitizeStore(merged, cur);
  // Contrast guard: accent/secondary are text colours on the theme
  // background; below 4.5:1 the save is blocked with the computed ratio.
  const bg = THEME_BG[next.theme];
  for (const [key, label] of [['accent', 'اللون المميز'], ['secondary', 'اللون الثانوي']]) {
    const c = next.brand[key];
    if (c && contrastRatio(c, bg) < 4.5) {
      fail(400, `${label} ${c} تباينه ${contrastRatio(c, bg).toFixed(2)}:1 على خلفية القالب، أقل من 4.5:1 — اختر لونًا أوضح`, 'contrast');
    }
  }
  const { putSetting } = require('../../core/settings');
  await tx(async (db) => {
    await putSetting(db, 'orbit_store', next);
    await audit(db, actor, 'orbit.store_settings', { entityType: 'setting', entityId: 'orbit_store',
      before: { theme: cur.theme, activity: cur.activity }, after: { theme: next.theme, activity: next.activity } });
  });
  return next;
}

/* Tenant storefront settings (settings parity): the tenant's own store
 * record lives in saas_tenants.settings.store, sanitized by the same
 * sanitizeStore as the platform record, merged over platform defaults —
 * never over another tenant's values. The platform tenant keeps the
 * orbit_store settings record. */
function tenantStoreOf(tenant) {
  if (!tenant || tenant.slug === 'orbit') return null;
  const saved = (tenant.settings && tenant.settings.store) || {};
  const store = sanitizeStore(saved, storeDefaults());
  if (!store.site.name_ar) store.site.name_ar = tenant.name || '';
  if (tenant.activity && !saved.activity) store.activity = tenant.activity;
  return store;
}
async function storeForTenant(tenant) {
  return tenantStoreOf(tenant) || storeSettings();
}

// ---------- catalogue ----------
const presentAddon = (a) => ({ id: Number(a.id), name_ar: a.name_ar, name_en: a.name_en, price_amount: Number(a.price_amount) });
function presentProduct(p, addons = []) {
  return { id: Number(p.id), slug: p.slug, name_ar: p.name_ar, name_en: p.name_en,
    summary_ar: p.summary_ar, summary_en: p.summary_en,
    description_ar: p.description_ar, description_en: p.description_en,
    requirements_ar: p.requirements_ar, requirements_en: p.requirements_en,
    price_amount: Number(p.price_amount), currency: p.currency, vat_included: !!p.vat_included,
    delivery_days: p.delivery_days, image_url: p.image_url, status: p.status, sort: p.sort,
    kind: p.kind || 'service', stock_qty: p.stock_qty, weight_grams: p.weight_grams,
    shipping_fee: p.shipping_fee == null ? null : Number(p.shipping_fee),
    in_stock: (p.kind || 'service') !== 'physical' || Number(p.stock_qty || 0) > 0,
    addons: addons.map(presentAddon), created_at: p.created_at, updated_at: p.updated_at };
}
async function addonsFor(ids) {
  if (!ids.length) return new Map();
  const rows = (await query('SELECT * FROM orbit_product_addons WHERE product_id = ANY($1::bigint[]) ORDER BY sort, id', [ids])).rows;
  const m = new Map();
  for (const a of rows) { if (!m.has(String(a.product_id))) m.set(String(a.product_id), []); m.get(String(a.product_id)).push(a); }
  return m;
}
async function catalog(tenant) {
  const tid = await tenantIdOf(tenant);
  const rows = (await query(`SELECT * FROM orbit_products WHERE tenant_id=$1 AND status='published' ORDER BY sort, id`, [tid])).rows;
  const m = await addonsFor(rows.map(r => r.id));
  return { items: rows.map(p => presentProduct(p, m.get(String(p.id)) || [])) };
}
async function productBySlug(slug, { publishedOnly = true, tenant } = {}) {
  const tid = await tenantIdOf(tenant);
  const p = (await query(`SELECT * FROM orbit_products WHERE tenant_id=$1 AND slug=$2 ${publishedOnly ? "AND status='published'" : ''}`, [tid, String(slug || '')])).rows[0];
  if (!p) fail(404, 'service not found', 'not_found');
  const m = await addonsFor([p.id]);
  return { item: presentProduct(p, m.get(String(p.id)) || []) };
}
async function listProducts(actor) {
  requirePerm(actor, 'pricing.read');
  const tid = await platformTenantId();
  const rows = (await query('SELECT * FROM orbit_products WHERE tenant_id=$1 ORDER BY sort, id', [tid])).rows;
  const m = await addonsFor(rows.map(r => r.id));
  return { items: rows.map(p => presentProduct(p, m.get(String(p.id)) || [])) };
}
async function saveProduct(actor, input = {}) {
  requirePerm(actor, 'pricing.write');
  const slug = clean(input.slug, 80);
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(400, 'slug must be lowercase-hyphenated');
  const nameAr = clean(input.name_ar, 160);
  if (!nameAr) fail(400, 'name_ar is required');
  const price = money(input.price_amount);
  if (!(price >= 0)) fail(400, 'price_amount must be zero or more');
  const status = ['draft', 'published', 'archived'].includes(input.status) ? input.status : 'draft';
  const kind = PRODUCT_KINDS.includes(input.kind) ? input.kind : 'service';
  const stockQty = kind === 'physical'
    ? Math.max(0, parseInt(input.stock_qty, 10) || 0) : null;
  const weightGrams = kind === 'physical' && parseInt(input.weight_grams, 10) > 0
    ? parseInt(input.weight_grams, 10) : null;
  const shippingFee = kind === 'physical' && input.shipping_fee !== null && input.shipping_fee !== undefined && input.shipping_fee !== ''
    ? Math.max(0, money(input.shipping_fee)) : null;
  if (status === 'published' && price <= 0) fail(400, 'a published service needs a price above zero');
  const addons = (Array.isArray(input.addons) ? input.addons : []).slice(0, 20)
    .map(a => ({ name_ar: clean(a.name_ar, 160), name_en: clean(a.name_en, 160), price_amount: money(a.price_amount) }))
    .filter(a => a.name_ar && a.price_amount >= 0);
  const tid = await platformTenantId();
  return tx(async (db) => {
    const before = (await db.query('SELECT * FROM orbit_products WHERE tenant_id=$1 AND slug=$2 FOR UPDATE', [tid, slug])).rows[0];
    const p = (await db.query(`INSERT INTO orbit_products(tenant_id, slug, name_ar, name_en, summary_ar, summary_en, description_ar, description_en,
        requirements_ar, requirements_en, price_amount, currency, vat_included, delivery_days, image_url, status, sort, created_by,
        kind, stock_qty, weight_grams, shipping_fee)
      VALUES ($21,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'SAR',$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
      ON CONFLICT (tenant_id, slug) DO UPDATE SET name_ar=$2, name_en=$3, summary_ar=$4, summary_en=$5, description_ar=$6, description_en=$7,
        requirements_ar=$8, requirements_en=$9, price_amount=$10, vat_included=$11, delivery_days=$12, image_url=$13,
        status=$14, sort=$15, kind=$17, stock_qty=$18, weight_grams=$19, shipping_fee=$20, updated_at=now()
      RETURNING *`,
    [slug, nameAr, clean(input.name_en, 160), clean(input.summary_ar, 400), clean(input.summary_en, 400),
      clean(input.description_ar, 6000), clean(input.description_en, 6000), clean(input.requirements_ar, 2000),
      clean(input.requirements_en, 2000), price, input.vat_included !== false,
      Number.isInteger(input.delivery_days) && input.delivery_days > 0 ? input.delivery_days : null,
      clean(input.image_url, 500), status, Number.isInteger(input.sort) ? input.sort : 0, actor.label,
      kind, stockQty, weightGrams, shippingFee, tid])).rows[0];
    // Addons are replaced wholesale; sold orders keep their snapshots, and
    // order items pointing at removed addons fall back to NULL, never break.
    await db.query('DELETE FROM orbit_product_addons WHERE product_id=$1', [p.id]);
    for (let i = 0; i < addons.length; i++) {
      await db.query('INSERT INTO orbit_product_addons(product_id, name_ar, name_en, price_amount, sort) VALUES ($1,$2,$3,$4,$5)',
        [p.id, addons[i].name_ar, addons[i].name_en, addons[i].price_amount, i]);
    }
    await audit(db, actor, before ? 'orbit.product_update' : 'orbit.product_create',
      { entityType: 'orbit_product', entityId: p.id, before: before ? { slug: before.slug, price_amount: before.price_amount, status: before.status } : null,
        after: { slug, price_amount: price, status } });
    const rows = (await db.query('SELECT * FROM orbit_product_addons WHERE product_id=$1 ORDER BY sort, id', [p.id])).rows;
    return presentProduct(p, rows);
  });
}

// ---------- subscription plans ----------
const presentPlan = (pl) => ({ id: Number(pl.id), slug: pl.slug, name_ar: pl.name_ar, name_en: pl.name_en,
  description_ar: pl.description_ar, description_en: pl.description_en,
  features_ar: pl.features_ar, features_en: pl.features_en,
  price_monthly: Number(pl.price_monthly), currency: pl.currency, vat_included: !!pl.vat_included,
  status: pl.status, sort: pl.sort, created_at: pl.created_at, updated_at: pl.updated_at });
async function publicPlans(tenant) {
  const tid = await tenantIdOf(tenant);
  const rows = (await query(`SELECT * FROM orbit_plans WHERE tenant_id=$1 AND status='published' ORDER BY sort, id`, [tid])).rows;
  return { items: rows.map(presentPlan) };
}
async function listPlans(actor) {
  requirePerm(actor, 'pricing.read');
  const rows = (await query('SELECT * FROM orbit_plans WHERE tenant_id=$1 ORDER BY sort, id', [await platformTenantId()])).rows;
  return { items: rows.map(presentPlan) };
}
async function savePlan(actor, input = {}) {
  requirePerm(actor, 'pricing.write');
  const slug = clean(input.slug, 80);
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(400, 'slug must be lowercase-hyphenated');
  const nameAr = clean(input.name_ar, 160);
  if (!nameAr) fail(400, 'name_ar is required');
  const price = money(input.price_monthly);
  if (!(price >= 0)) fail(400, 'price_monthly must be zero or more');
  const status = ['draft', 'published', 'archived'].includes(input.status) ? input.status : 'draft';
  if (status === 'published' && price <= 0) fail(400, 'a published plan needs a monthly price above zero');
  const tid = await platformTenantId();
  return tx(async (db) => {
    const before = (await db.query('SELECT * FROM orbit_plans WHERE tenant_id=$1 AND slug=$2 FOR UPDATE', [tid, slug])).rows[0];
    const pl = (await db.query(`INSERT INTO orbit_plans(tenant_id, slug, name_ar, name_en, description_ar, description_en,
        features_ar, features_en, price_monthly, currency, vat_included, status, sort, created_by)
      VALUES ($13,$1,$2,$3,$4,$5,$6,$7,$8,'SAR',$9,$10,$11,$12)
      ON CONFLICT (tenant_id, slug) DO UPDATE SET name_ar=$2, name_en=$3, description_ar=$4, description_en=$5,
        features_ar=$6, features_en=$7, price_monthly=$8, vat_included=$9, status=$10, sort=$11, updated_at=now()
      RETURNING *`,
    [slug, nameAr, clean(input.name_en, 160), clean(input.description_ar, 4000), clean(input.description_en, 4000),
      clean(input.features_ar, 4000), clean(input.features_en, 4000), price,
      input.vat_included !== false, status, Number.isInteger(input.sort) ? input.sort : 0, actor.label, tid])).rows[0];
    await audit(db, actor, before ? 'orbit.plan_update' : 'orbit.plan_create',
      { entityType: 'orbit_plan', entityId: pl.id, after: { slug, price_monthly: price, status } });
    return presentPlan(pl);
  });
}

// ---------- client accounts (separate from dashboard users) ----------
const presentClient = (c) => c ? { id: Number(c.id), email: c.email, name: c.name, phone: c.phone,
  tenant_id: c.tenant_id ? Number(c.tenant_id) : null } : null;
async function newClientSession(db, clientId) {
  const token = newToken();
  await db.query(`INSERT INTO orbit_client_sessions(token_hash, client_id, expires_at)
    VALUES ($1,$2, now() + interval '30 days')`, [hashToken(token), clientId]);
  return token;
}
async function registerClient(input = {}, tenant = null) {
  const tid = await tenantIdOf(tenant);
  const email = clean(input.email, 160);
  const name = clean(input.name, 160);
  const phone = clean(input.phone, 40);
  const password = String(input.password || '');
  if (!name) fail(400, 'name is required');
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'a valid email is required');
  if (password.length < 8) fail(400, 'password must be at least 8 characters');
  const { hashPassword } = require('../../lib/auth');
  const hash = await hashPassword(password);
  try {
    return await tx(async (db) => {
      const c = (await db.query(`INSERT INTO orbit_clients(tenant_id, email, name, phone, password_hash)
        VALUES ($5,lower($1),$2,$3,$4) RETURNING *`, [email, name, phone, hash, tid])).rows[0];
      const token = await newClientSession(db, c.id);
      return { client: presentClient(c), token };
    });
  } catch (e) {
    if (e && e.code === '23505') fail(409, 'an account with this email already exists; sign in instead', 'email_taken');
    throw e;
  }
}
async function loginClient(input = {}, tenant = null) {
  const email = clean(input.email, 160) || '';
  const password = String(input.password || '');
  const tid = await tenantIdOf(tenant);
  const c = (await query('SELECT * FROM orbit_clients WHERE tenant_id=$3 AND lower(email)=lower($1) AND status=$2', [email, 'active', tid])).rows[0];
  const { verifyPassword } = require('../../lib/auth');
  // Same bcrypt cost for unknown emails, so timing does not enumerate accounts.
  const dummy = '$2a$12$C6UzMDM.H6dfI/f/IKcEe.7ZBpZkB0y0y0y0y0y0y0y0y0y0y0y0y';
  const ok = await verifyPassword(password, c ? c.password_hash : dummy).catch(() => false);
  if (!c || !ok) fail(401, 'email or password is incorrect', 'bad_credentials');
  const token = await tx((db) => newClientSession(db, c.id));
  return { client: presentClient(c), token };
}
async function clientBySession(token) {
  if (!token) return null;
  const c = (await query(`SELECT c.* FROM orbit_client_sessions s JOIN orbit_clients c ON c.id=s.client_id
    WHERE s.token_hash=$1 AND s.expires_at > now() AND c.status='active'`, [hashToken(token)])).rows[0];
  return c ? presentClient(c) : null;
}
async function logoutClient(token) {
  if (token) await query('DELETE FROM orbit_client_sessions WHERE token_hash=$1', [hashToken(token)]);
  return { ok: true };
}
/** The client's own orders, subscriptions and bookings. Orders link by
 *  account id at checkout, or by matching email for guest orders placed
 *  with the same address (no email verification in this MVP — stated). */
async function clientProfile(client, tenant = null) {
  if (!client) fail(401, 'sign in required', 'unauthorized');
  const tid = tenant ? await tenantIdOf(tenant) : (client.tenant_id || await platformTenantId());
  if (client.tenant_id && Number(client.tenant_id) !== Number(tid)) {
    fail(403, 'this account belongs to another store', 'wrong_tenant');
  }
  const rows = (await query(`SELECT s.id, s.ref_code, s.created_at, o.kind, o.item_kind,
      o.fulfillment_status, o.total, o.currency, o.paid_at, o.invoice_ref, o.shipping_fee,
      (SELECT string_agg(i.name_ar, '، ' ORDER BY i.id) FROM orbit_order_items i
        WHERE i.submission_id=o.submission_id AND i.kind IN ('product','subscription')) AS names_ar,
      (SELECT string_agg(i.name_en, ', ' ORDER BY i.id) FROM orbit_order_items i
        WHERE i.submission_id=o.submission_id AND i.kind IN ('product','subscription')) AS names_en
    FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
    WHERE s.deleted_at IS NULL AND o.tenant_id=$3
      AND (o.client_id=$1 OR lower(s.data->>'email')=lower($2))
    ORDER BY s.created_at DESC LIMIT 100`, [client.id, client.email, tid])).rows;
  const subs = (await query(`SELECT cs.status, cs.current_period_start, cs.current_period_end,
      s.ref_code, p.name_ar, p.name_en, o.total, o.currency, o.paid_at, cs.created_at
    FROM orbit_client_subscriptions cs
    JOIN form_submissions s ON s.id=cs.submission_id
    JOIN orbit_orders o ON o.submission_id=cs.submission_id
    LEFT JOIN orbit_plans p ON p.id=cs.plan_id
    WHERE cs.tenant_id=$3 AND (cs.client_id=$1 OR lower(s.data->>'email')=lower($2))
    ORDER BY cs.created_at DESC LIMIT 100`, [client.id, client.email, tid])).rows;
  const bookings = (await query(`SELECT b.id, b.starts_at, b.ends_at, b.status, b.price_amount,
      s.ref_code, bs.name_ar, bs.name_en
    FROM orbit_bookings b JOIN orbit_booking_services bs ON bs.id=b.service_id
    LEFT JOIN form_submissions s ON s.id=b.submission_id
    WHERE b.tenant_id=$3 AND (b.client_id=$1 OR lower(b.customer_email)=lower($2))
    ORDER BY b.starts_at DESC LIMIT 100`, [client.id, client.email, tid])).rows;
  return { ok: true, client,
    orders: rows.map(r => ({ ref: r.ref_code, kind: r.kind, item_kind: r.item_kind,
      names_ar: r.names_ar, names_en: r.names_en, fulfillment_status: r.fulfillment_status,
      fulfillment_label: (r.item_kind === 'physical' ? FULFILLMENT_AR_PHYSICAL : FULFILLMENT_AR)[r.fulfillment_status] || r.fulfillment_status,
      payment_status: r.paid_at ? 'paid' : 'awaiting_payment', paid: !!r.paid_at,
      total: Number(r.total), currency: r.currency, shipping_fee: Number(r.shipping_fee || 0),
      invoice_ref: r.invoice_ref, created_at: r.created_at })),
    subscriptions: subs.map(r => ({ ref: r.ref_code, name_ar: r.name_ar, name_en: r.name_en,
      status: r.status, current_period_start: r.current_period_start, current_period_end: r.current_period_end,
      total: Number(r.total), currency: r.currency, paid: !!r.paid_at, created_at: r.created_at })),
    bookings: bookings.map(r => ({ id: Number(r.id), ref: r.ref_code, name_ar: r.name_ar, name_en: r.name_en,
      starts_at: r.starts_at, ends_at: r.ends_at, status: r.status, price_amount: Number(r.price_amount) })) };
}

// ---------- totals ----------
/* Shipping (physical only) is a VAT-inclusive fee added after the goods
   VAT split; it is snapshotted on the order and shown as its own line. */
function totalsFor(lines, vatIncluded, shippingFee = 0) {
  const listed = money(lines.reduce((s, l) => s + l.line_total, 0));
  const shipping = Math.max(0, money(shippingFee));
  if (vatIncluded) {
    const vat = money(listed - listed / (1 + VAT_RATE / 100));
    return { subtotal: money(listed - vat), vat_amount: vat, shipping_fee: shipping,
      total: money(listed + shipping), vat_rate: VAT_RATE };
  }
  const vat = money(listed * VAT_RATE / 100);
  return { subtotal: listed, vat_amount: vat, shipping_fee: shipping,
    total: money(listed + vat + shipping), vat_rate: VAT_RATE };
}
const newToken = () => crypto.randomBytes(24).toString('hex');
const hashToken = (t) => crypto.createHash('sha256').update(String(t || '')).digest('hex');

// ---------- order presentation ----------
function presentOrder(o, items = [], payments = [], subscription = null) {
  if (!o) return null;
  const latest = payments[0] || null;
  const labels = o.item_kind === 'physical' ? FULFILLMENT_AR_PHYSICAL : FULFILLMENT_AR;
  return { kind: o.kind || 'purchase', item_kind: o.item_kind || 'service',
    client_id: o.client_id ? Number(o.client_id) : null,
    shipping_fee: Number(o.shipping_fee || 0), delivery_address: o.delivery_address || null,
    subscription: subscription ? { status: subscription.status,
      current_period_start: subscription.current_period_start,
      current_period_end: subscription.current_period_end } : null,
    fulfillment_status: o.fulfillment_status,
    fulfillment_label: labels[o.fulfillment_status] || o.fulfillment_status,
    payment_status: o.paid_at ? 'paid' : 'awaiting_payment',
    paid: !!o.paid_at, paid_at: o.paid_at,
    subtotal: Number(o.subtotal), vat_amount: Number(o.vat_amount), total: Number(o.total),
    currency: o.currency, vat_rate: Number(o.vat_rate),
    requirements: o.requirements, delivery_note: o.delivery_note, delivery_url: o.delivery_url,
    invoice_ref: o.invoice_ref, invoice_issued_at: o.invoice_issued_at,
    converted: !!o.converted, created_at: o.created_at, updated_at: o.updated_at,
    items: items.map(i => ({ id: Number(i.id), kind: i.kind, plan_id: i.plan_id ? Number(i.plan_id) : null, name_ar: i.name_ar, name_en: i.name_en,
      unit_price: Number(i.unit_price), qty: i.qty, line_total: Number(i.line_total) })),
    payments: payments.map(p => ({ id: Number(p.id), provider: p.provider, mode: p.mode, charge_id: p.charge_id,
      status: p.status, amount: Number(p.amount), currency: p.currency, payment_url: p.payment_url, created_at: p.created_at })),
    latest_charge: latest ? { charge_id: latest.charge_id, status: latest.status, mode: latest.mode } : null };
}
async function orderBundle(submissionId) {
  const o = (await query('SELECT * FROM orbit_orders WHERE submission_id=$1', [submissionId])).rows[0];
  if (!o) return null;
  const items = (await query('SELECT * FROM orbit_order_items WHERE submission_id=$1 ORDER BY id', [submissionId])).rows;
  const payments = (await query('SELECT * FROM orbit_order_payments WHERE submission_id=$1 ORDER BY id DESC', [submissionId])).rows;
  const sub = (await query('SELECT * FROM orbit_client_subscriptions WHERE submission_id=$1', [submissionId])).rows[0] || null;
  return presentOrder(o, items, payments, sub);
}
/** Compact order summary for inbox list rows, keyed by submission id. */
async function orderSummaries(ids) {
  if (!ids.length) return new Map();
  const rows = (await query(`SELECT o.submission_id, o.kind, o.item_kind, o.fulfillment_status, o.total, o.currency, o.paid_at, o.invoice_ref,
      (SELECT string_agg(i.name_ar, '، ' ORDER BY i.id) FROM orbit_order_items i WHERE i.submission_id=o.submission_id AND i.kind IN ('product','subscription')) AS product_names
    FROM orbit_orders o WHERE o.submission_id = ANY($1::bigint[])`, [ids])).rows;
  return new Map(rows.map(r => [String(r.submission_id), { kind: r.kind || 'purchase', item_kind: r.item_kind || 'service',
    fulfillment_status: r.fulfillment_status,
    fulfillment_label: (r.item_kind === 'physical' ? FULFILLMENT_AR_PHYSICAL : FULFILLMENT_AR)[r.fulfillment_status] || r.fulfillment_status,
    paid: !!r.paid_at, payment_status: r.paid_at ? 'paid' : 'awaiting_payment',
    total: Number(r.total), currency: r.currency, invoice_ref: r.invoice_ref, product_names: r.product_names }]));
}

// ---------- creating orders ----------
async function buildLines(product, qty, addonIds) {
  const q = Math.min(Math.max(parseInt(qty, 10) || 1, 1), 20);
  const lines = [{ product_id: product.id, addon_id: null, kind: 'product', name_ar: product.name_ar,
    name_en: product.name_en, unit_price: money(product.price_amount), qty: q,
    line_total: money(product.price_amount * q) }];
  const wanted = [...new Set((Array.isArray(addonIds) ? addonIds : []).map(Number).filter(Number.isInteger))].slice(0, 20);
  if (wanted.length) {
    const addons = (await query('SELECT * FROM orbit_product_addons WHERE product_id=$1 AND id = ANY($2::bigint[]) ORDER BY sort, id',
      [product.id, wanted])).rows;
    if (addons.length !== wanted.length) fail(400, 'one of the selected addons does not belong to this service');
    for (const a of addons) lines.push({ product_id: product.id, addon_id: a.id, kind: 'addon', name_ar: a.name_ar,
      name_en: a.name_en, unit_price: money(a.price_amount), qty: 1, line_total: money(a.price_amount) });
  }
  return lines;
}
async function insertOrder(db, submissionId, lines, totals, opts = {}) {
  const { requirements, converted, actorLabel } = opts;
  const token = newToken();
  await db.query(`INSERT INTO orbit_orders(tenant_id, submission_id, subtotal, vat_amount, total, currency, vat_rate, requirements, converted,
      pay_token_hash, pay_token_expires, kind, item_kind, client_id, plan_id, shipping_fee, delivery_address)
    VALUES (COALESCE($15, (SELECT id FROM saas_tenants WHERE slug='orbit')),$1,$2,$3,$4,'SAR',$5,$6,$7,$8, now() + interval '30 days',$9,$10,$11,$12,$13,$14)`,
  [submissionId, totals.subtotal, totals.vat_amount, totals.total, totals.vat_rate, clean(requirements, 4000), !!converted,
    hashToken(token), opts.kind || 'purchase', opts.itemKind || 'service',
    opts.clientId || null, opts.planId || null, totals.shipping_fee || 0,
    opts.deliveryAddress ? JSON.stringify(opts.deliveryAddress) : null, opts.tenantId || null]);
  for (const l of lines) {
    await db.query(`INSERT INTO orbit_order_items(submission_id, product_id, addon_id, plan_id, kind, name_ar, name_en, unit_price, qty, line_total)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [submissionId, l.product_id || null, l.addon_id || null, l.plan_id || null, l.kind, l.name_ar, l.name_en, l.unit_price, l.qty, l.line_total]);
  }
  if ((opts.kind || 'purchase') === 'subscription') {
    await db.query(`INSERT INTO orbit_client_subscriptions(tenant_id, submission_id, client_id, plan_id)
      VALUES (COALESCE($4, (SELECT id FROM saas_tenants WHERE slug='orbit')),$1,$2,$3) ON CONFLICT (submission_id) DO NOTHING`,
    [submissionId, opts.clientId || null, opts.planId || null, opts.tenantId || null]);
  }
  await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,$2,'order',$3,$4)`,
    [submissionId, actorLabel, converted ? 'حُوّل الاستفسار إلى طلب شراء وأُنشئ رابط دفع للعميل.'
      : (opts.kind === 'subscription' ? 'طلب اشتراك شهري جديد بانتظار الدفع.' : 'طلب شراء جديد بانتظار الدفع.'),
      { total: totals.total, currency: 'SAR', converted: !!converted, kind: opts.kind || 'purchase', item_kind: opts.itemKind || 'service' }]);
  return token;
}
/** Decrement physical stock once, when paid or confirmed into fulfilment.
 *  Never at unpaid checkout. A shortfall is recorded on the timeline for
 *  the admin instead of silently going negative. */
async function decrementStock(db, submissionId) {
  const o = (await db.query('SELECT stock_decremented, item_kind FROM orbit_orders WHERE submission_id=$1 FOR UPDATE', [submissionId])).rows[0];
  if (!o || o.stock_decremented || o.item_kind !== 'physical') return;
  const items = (await db.query(`SELECT i.product_id, i.qty, i.name_ar FROM orbit_order_items i
    WHERE i.submission_id=$1 AND i.kind='product' AND i.product_id IS NOT NULL`, [submissionId])).rows;
  for (const it of items) {
    const r = await db.query(`UPDATE orbit_products SET stock_qty = stock_qty - $2, updated_at=now()
      WHERE id=$1 AND kind='physical' AND stock_qty >= $2`, [it.product_id, it.qty]);
    if (!r.rowCount) {
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,'system','order',$2,$3)`,
        [submissionId, `تنبيه مخزون: الكمية المتاحة من «${it.name_ar}» أقل من كمية الطلب، فلم يُخصم المخزون تلقائيًا. راجع المخزون يدويًا.`,
          { product_id: Number(it.product_id), qty: it.qty }]);
    }
  }
  await db.query('UPDATE orbit_orders SET stock_decremented=true WHERE submission_id=$1', [submissionId]);
}
async function activateSubscription(db, submissionId) {
  await db.query(`UPDATE orbit_client_subscriptions SET status='active',
      current_period_start=now(), current_period_end=now() + interval '1 month', updated_at=now()
    WHERE submission_id=$1 AND status='awaiting_payment'`, [submissionId]);
}
const contactOf = (input) => ({ name: clean(input.name, 160), email: clean(input.email, 160), phone: clean(input.phone, 40),
  company: clean(input.company, 160) });
function requireContact(c) {
  if (!c.name) fail(400, 'name is required');
  if (!c.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) fail(400, 'a valid email is required');
  if (!c.phone) fail(400, 'phone is required');
}
async function submitToInbox(formKey, data, meta, path) {
  const LD = require('../leads/service');
  // The tenant travels INTO the intake (2026-12-29 leads parity): the
  // submission and its lead are created inside this tenant, and the
  // duplicate/customer match only ever sees this tenant's records. The
  // old shape created both on the platform tenant and re-attributed
  // them afterwards, which merged a repeat contact into whichever
  // business they had contacted last.
  const tenantId = meta.tenant_id || await tenantIdOf(meta);
  const out = await LD.submitForm({ key: formKey, body: data, ip: meta.ip, ua: meta.ua, tenantId,
    acceptLanguage: meta.acceptLanguage, path, query: meta.query || {}, referrer: meta.referrer, ownHost: meta.ownHost });
  if (!out.ref) fail(400, 'the submission was not accepted');
  const sub = (await query('SELECT id, ref_code, lead_id, data, tenant_id FROM form_submissions WHERE ref_code=$1 AND tenant_id=$2', [out.ref, tenantId])).rows[0];
  if (!sub) fail(500, 'submission stored without a reference', 'internal');
  return sub;
}
/** Tenant affiliate referral: a partner code (?ref=CODE) on a tenant order
 *  or inquiry. Commission is snapshotted from the tenant's rate and only
 *  approved when the order is actually paid (see applyCharge). */
async function recordReferral(tenantId, submissionId, code, orderTotal) {
  const cleanCode = clean(code, 40);
  if (!tenantId || !submissionId || !cleanCode) return null;
  try {
    const partner = (await query(
      `SELECT p.id, c.code FROM affiliate_profiles p
         JOIN affiliate_codes c ON c.profile_id=p.id AND c.status='active'
        WHERE p.tenant_id=$1 AND upper(c.code)=upper($2) AND p.status='active'`,
      [tenantId, cleanCode])).rows[0];
    if (!partner) return null;
    const tenant = await tenantRowById(tenantId);
    const rate = Math.min(100, Math.max(0,
      Number(((tenant.settings || {}).affiliate || {}).commission_rate ?? 10) || 0));
    const total = money(orderTotal || 0);
    const row = (await query(
      `INSERT INTO saas_tenant_referrals(tenant_id, profile_id, submission_id, code,
         order_total, commission_rate, commission_amount, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending')
       ON CONFLICT (tenant_id, submission_id) DO NOTHING RETURNING *`,
      [tenantId, partner.id, submissionId, partner.code, total, rate,
       money(total * rate / 100)])).rows[0];
    if (row) {
      /* Stamp the lead with its marketer (first referral wins) so the
       * leads/customers marketer column reads the real attribution. */
      await query(
        `UPDATE hub_leads l SET affiliate_profile_id = $2, updated_at = now()
           FROM form_submissions s
          WHERE s.id = $1 AND l.id = s.lead_id AND l.tenant_id = $3
            AND l.affiliate_profile_id IS NULL`,
        [submissionId, partner.id, tenantId]).catch(() => null);
    }
    if (row) await emit({ query }, 'referral.registered', { aggregateType: 'referral', aggregateId: row.id,
      payload: { referral_id: Number(row.id), tenant_id: Number(tenantId), profile_id: Number(partner.id),
        submission_id: Number(submissionId) },
      idempotencyKey: `referral.registered:tenant:${row.id}` }).catch(() => null);
    return row || null;
  } catch (_) { return null; } // a bad ref code never blocks a customer order
}
async function inquiry(input = {}, meta = {}) {
  const c = contactOf(input); requireContact(c);
  const message = clean(input.message, 4000);
  if (!message) fail(400, 'message is required');
  const sub = await submitToInbox('orbit-inquiry',
    { ...c, interest: clean(input.interest, 160) || 'استفسار', message }, meta, input.lang === 'en' ? '/en/inquiry' : '/inquiry');
  await recordReferral(meta.tenant_id, sub.id, input.ref || input.affiliate_code, 0);
  await emit({ query }, 'inquiry.created', { aggregateType: 'request', aggregateId: sub.id,
    payload: { submission_id: Number(sub.id), ref_code: sub.ref_code, tenant_id: Number(sub.tenant_id) },
    idempotencyKey: `inquiry.created:${sub.id}` }).catch(() => null);
  return { ok: true, ref: sub.ref_code, kind: 'inquiry' };
}
function deliveryAddressOf(input = {}) {
  const a = input.delivery_address || input.address || {};
  const addr = { city: clean(a.city, 120), district: clean(a.district, 120),
    street: clean(a.street, 200), building: clean(a.building, 60),
    postal_code: clean(a.postal_code, 20), notes: clean(a.notes, 500) };
  if (!addr.city || !addr.district || !addr.street || !addr.building) {
    fail(400, 'delivery address needs city, district, street and building', 'address_required');
  }
  if (addr.postal_code && !/^\d{5}$/.test(addr.postal_code)) fail(400, 'postal code must be 5 digits');
  return addr;
}
async function checkout(input = {}, meta = {}, client = null) {
  const c = contactOf(input); requireContact(c);
  const tid = await tenantIdOf(meta);
  const product = (await query(`SELECT * FROM orbit_products WHERE tenant_id=$1 AND slug=$2 AND status='published'`, [tid, String(input.slug || '')])).rows[0];
  if (!product) fail(404, 'service not found or not published', 'not_found');
  const kind = product.kind || 'service';
  const qty = Math.min(Math.max(parseInt(input.qty, 10) || 1, 1), 20);
  let address = null; let shippingFee = 0;
  if (kind === 'physical') {
    address = deliveryAddressOf(input);
    // Oversell guard at checkout; the stock itself is only decremented
    // when the order is paid/confirmed, so abandoned checkouts hold nothing.
    if (Number(product.stock_qty || 0) < qty) {
      fail(409, Number(product.stock_qty || 0) <= 0 ? 'this product is out of stock' : 'quantity exceeds the stock available', 'out_of_stock');
    }
    shippingFee = product.shipping_fee == null ? (await storeForTenant(await tenantRowById(tid))).shipping_flat : Number(product.shipping_fee);
  }
  const lines = await buildLines(product, qty, input.addon_ids);
  const totals = totalsFor(lines, !!product.vat_included, shippingFee);
  if (totals.total <= 0) fail(400, 'this service has no payable price yet');
  const requirements = clean(input.requirements, 4000);
  const addrText = address ? `عنوان التوصيل: ${address.city}، ${address.district}، ${address.street}، مبنى ${address.building}${address.postal_code ? `، ${address.postal_code}` : ''}${address.notes ? ` — ${address.notes}` : ''}` : '';
  const sub = await submitToInbox('orbit-order',
    { ...c, interest: product.name_ar, message: [requirements, addrText].filter(Boolean).join('\n') || `طلب شراء: ${product.name_ar}` },
    meta, `/checkout/${product.slug}`);
  const existing = await orderBundle(sub.id);
  let token = null;
  if (!existing) token = await tx((db) => insertOrder(db, sub.id, lines, totals,
    { requirements, converted: false, actorLabel: 'public:checkout', itemKind: kind, tenantId: tid,
      clientId: client ? client.id : null, deliveryAddress: address }));
  await recordReferral(tid, sub.id, input.ref || input.affiliate_code, totals.total);
  if (!existing) await emit({ query }, 'order.created', { aggregateType: 'order', aggregateId: sub.id,
    payload: { submission_id: Number(sub.id), ref_code: sub.ref_code, tenant_id: Number(tid),
      total: totals.total, currency: 'SAR', item_kind: kind },
    idempotencyKey: `order.created:${sub.id}` }).catch(() => null);
  let paymentUrl = null; let paymentError = null;
  try { paymentUrl = (await createCharge(sub.id, input.lang)).payment_url; }
  catch (e) { paymentError = e.code === 'payment_not_configured' ? 'payment_not_configured' : 'payment_unavailable'; }
  return { ok: true, ref: sub.ref_code, kind: 'purchase', item_kind: kind, total: totals.total,
    shipping_fee: totals.shipping_fee, currency: 'SAR',
    payment_status: 'awaiting_payment', payment_url: paymentUrl, payment_error: paymentError, token };
}
/** Subscribe to a monthly plan: same checkout/order inbox, kind
 *  'subscription', snapshot line, monthly note. Tap exactly as checkout;
 *  with no keys the subscription waits as awaiting_payment, never active. */
async function subscribe(input = {}, meta = {}, client = null) {
  const c = contactOf(input); requireContact(c);
  const tid = await tenantIdOf(meta);
  const plan = (await query(`SELECT * FROM orbit_plans WHERE tenant_id=$1 AND slug=$2 AND status='published'`, [tid, String(input.slug || '')])).rows[0];
  if (!plan) fail(404, 'plan not found or not published', 'not_found');
  const lines = [{ product_id: null, addon_id: null, plan_id: plan.id, kind: 'subscription',
    name_ar: `${plan.name_ar} — اشتراك شهري`, name_en: plan.name_en ? `${plan.name_en} — monthly subscription` : null,
    unit_price: money(plan.price_monthly), qty: 1, line_total: money(plan.price_monthly) }];
  const totals = totalsFor(lines, !!plan.vat_included);
  if (totals.total <= 0) fail(400, 'this plan has no payable price yet');
  const requirements = clean(input.requirements, 4000);
  const sub = await submitToInbox('orbit-order',
    { ...c, interest: `اشتراك: ${plan.name_ar}`,
      message: requirements || `طلب اشتراك شهري: ${plan.name_ar} (${totals.total} ر.س شهريًا)` },
    meta, `/subscribe/${plan.slug}`);
  const existing = await orderBundle(sub.id);
  let token = null;
  if (!existing) token = await tx((db) => insertOrder(db, sub.id, lines, totals,
    { requirements, converted: false, actorLabel: 'public:subscribe', kind: 'subscription', tenantId: tid,
      itemKind: 'subscription', clientId: client ? client.id : null, planId: plan.id }));
  await recordReferral(tid, sub.id, input.ref || input.affiliate_code, totals.total);
  if (!existing) await emit({ query }, 'order.created', { aggregateType: 'order', aggregateId: sub.id,
    payload: { submission_id: Number(sub.id), ref_code: sub.ref_code, tenant_id: Number(tid),
      total: totals.total, currency: 'SAR', item_kind: 'subscription' },
    idempotencyKey: `order.created:${sub.id}` }).catch(() => null);
  let paymentUrl = null; let paymentError = null;
  try { paymentUrl = (await createCharge(sub.id, input.lang)).payment_url; }
  catch (e) { paymentError = e.code === 'payment_not_configured' ? 'payment_not_configured' : 'payment_unavailable'; }
  return { ok: true, ref: sub.ref_code, kind: 'subscription', item_kind: 'subscription',
    total: totals.total, currency: 'SAR', billing: 'monthly',
    payment_status: 'awaiting_payment', payment_url: paymentUrl, payment_error: paymentError, token };
}

// ---------- Tap payment ----------
// Platform tenant: platform Tap settings. Any other tenant: only their own
// Tap keys (panel → الإعدادات → الدفع), so store revenue lands in their
// Tap account. No keys = honest payment_not_configured, never a fallback
// to the platform's money.
async function tapState(tenantRow) {
  return require('../saas/billing').storeTapFor(tenantRow || null);
}
async function tenantRowById(id) {
  if (!id) return null;
  return (await query('SELECT * FROM saas_tenants WHERE id=$1', [id])).rows[0] || null;
}
async function publicConfig(tenant, previewToken) {
  const tn = tenant && tenant.slug ? tenant : null;
  const t = await tapState(tn).catch(() => ({ enabled: false, mode: 'test', secret: null }));
  const store = await storeForTenant(tn).catch(() => storeDefaults());
  const { getSetting } = require('../../core/settings');
  const platformContact = await getSetting({ query }, 'hub_contact').catch(() => ({}));
  // Tenant contact is the tenant's own (settings/general); the platform
  // contact never leaks onto a tenant page as its WhatsApp/email.
  const ts = (tn && tn.settings) || {};
  const contact = tn && tn.slug !== 'orbit'
    ? { whatsapp: ts.whatsapp || '', email: ts.contact_email || '', phone: ts.contact_phone || '' }
    : platformContact;
  let mailConfigured = false;
  try { mailConfigured = !!require('../../services/mailer').status().configured; } catch (_) { /* honest false */ }
  let modulesEnabled = null;
  if (tn && tn.slug !== 'orbit') {
    try {
      const ent = await require('../saas/service').entitlementsFor(tn);
      modulesEnabled = Object.fromEntries(
        Object.entries(ent.modules).map(([k, v]) => [k, !!v.enabled]));
    } catch (_) { modulesEnabled = null; }
  }
  const SAAS = require('../saas/service');
  return { site_name: tn && tn.slug !== 'orbit' ? tn.name : 'NX Orbit',
    blog_url: tn && tn.slug !== 'orbit' ? `${SAAS.storefrontUrl(tn)}/blog` : blogUrl(),
    tenant: tn ? { slug: tn.slug, username: tn.slug, name: tn.name, status: tn.status,
      activity: tn.activity || null, branding: tn.branding || {},
      settings: tn.settings || {}, is_platform: tn.slug === 'orbit',
      page_url: SAAS.storefrontUrl(tn), modules_enabled: modulesEnabled,
      design: tn.slug !== 'orbit'
        ? await require('../saas/design').publicDesign(tn, previewToken).catch(() => null)
        : null } : null,
    payment_enabled: !!(t.enabled && t.secret), payment_mode: t.mode,
    theme: store.theme, shipping_flat: store.shipping_flat, store,
    contact_email: contact && contact.email ? contact.email : null,
    contact: { whatsapp: (contact && contact.whatsapp) || '', email: (contact && contact.email) || '',
      phone: (contact && contact.phone) || '' },
    whatsapp: (contact && contact.whatsapp) || '',
    pixels: tn && tn.slug !== 'orbit' ? (ts.pixels || {}) : {},
    mail_configured: mailConfigured };
}
async function createCharge(submissionId, lang) {
  const row = (await query(`SELECT o.*, s.ref_code, s.data FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id WHERE o.submission_id=$1`,
    [submissionId])).rows[0];
  if (!row) fail(404, 'order not found', 'not_found');
  const { TAP, mode, enabled, secret } = await tapState(await tenantRowById(row.tenant_id));
  if (!enabled || !secret) fail(503, 'Tap payments are not enabled yet for this store', 'payment_not_configured');
  if (row.paid_at) fail(409, 'this order is already paid', 'already_paid');
  if (['cancelled', 'refunded'].includes(row.fulfillment_status)) fail(409, 'this order is closed', 'conflict');
  const d = row.data || {};
  if (!d.email) fail(400, 'the customer needs an email address for a Tap payment link');
  const [first, ...rest] = String(d.name || 'Customer').trim().split(/\s+/);
  const phone = String(d.phone || '').replace(/\D/g, '');
  const sa = /^(?:966|0)?(5\d{8})$/.exec(phone);
  const body = { amount: Number(row.total), currency: row.currency, threeDSecure: true, save_card: false,
    description: `NX Orbit ${row.ref_code}`.slice(0, 200),
    customer: { first_name: first.slice(0, 60), last_name: rest.join(' ').slice(0, 60) || undefined, email: d.email,
      ...(sa ? { phone: { country_code: '966', number: sa[1] } } : {}) },
    source: { id: 'src_all' },
    reference: { transaction: row.ref_code, order: row.ref_code },
    metadata: { orbit_ref: row.ref_code, hub: 'nx-orbit' },
    redirect: { url: `${siteUrl()}${lang === 'en' ? '/en' : ''}/thanks/${row.ref_code}` },
    post: { url: `${siteUrl()}/api/orbit/payments/webhooks/tap` } };
  const ch = await TAP.tapFetch(secret, 'POST', '/charges', body);
  if (!ch.id || !ch.transaction || !ch.transaction.url) fail(502, 'Tap did not return a payment link', 'gateway_error');
  const pay = (await query(`INSERT INTO orbit_order_payments(submission_id, provider, mode, charge_id, status, amount, currency, payment_url, last_payload, created_by)
    VALUES ($1,'tap',$2,$3,$4,$5,$6,$7,$8,'orbit') RETURNING *`,
  [submissionId, mode, ch.id, ch.status || 'INITIATED', String(row.total), row.currency, ch.transaction.url, ch])).rows[0];
  await query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,'system','payment',$2,$3)`,
    [submissionId, mode === 'test' ? 'أُنشئ رابط دفع تجريبي عبر Tap (لا يؤكد دفعًا).' : 'أُنشئ رابط دفع عبر Tap وبانتظار إتمام العميل.',
      { charge_id: ch.id, mode, amount: Number(row.total) }]);
  return { payment_url: pay.payment_url, charge_id: pay.charge_id, mode };
}
/** Apply the gateway's re-read charge. Returns an outcome string. */
async function applyCharge(payRow, ch) {
  const status = String(ch.status || '').toUpperCase();
  await query('UPDATE orbit_order_payments SET status=$2, last_payload=$3, updated_at=now() WHERE id=$1', [payRow.id, status, ch]);
  const o = (await query('SELECT * FROM orbit_orders WHERE submission_id=$1', [payRow.submission_id])).rows[0];
  if (!o) return 'no_order';
  const note = (body, data) => query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,'webhook:tap','payment',$2,$3)`,
    [payRow.submission_id, body, data]);
  if (status === 'CAPTURED') {
    if (payRow.mode !== 'live') { await note('دفعة تجريبية عبر Tap سُجلت فقط، ولم تؤكد دفع الطلب.', { charge_id: payRow.charge_id, mode: 'test' }); return 'test_captured'; }
    if (o.paid_at) return 'already_paid';
    const { fmtAmount } = require('../finance/tap');
    if (fmtAmount(ch.amount, ch.currency) !== fmtAmount(o.total, o.currency) || String(ch.currency).toUpperCase() !== o.currency) {
      await note('وصل تأكيد دفع بمبلغ لا يطابق إجمالي الطلب، فلم يُعتمد. راجع العملية في Tap.', { charge_id: payRow.charge_id, charged: `${ch.amount} ${ch.currency}`, expected: `${o.total} ${o.currency}` });
      return 'amount_mismatch';
    }
    const invoiceRef = 'ORB-INV-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    await tx(async (db) => {
      await db.query(`UPDATE orbit_orders SET paid_at=now(), invoice_ref=COALESCE(invoice_ref,$2), invoice_issued_at=COALESCE(invoice_issued_at, now()),
          fulfillment_status=CASE WHEN fulfillment_status='awaiting_payment' THEN 'in_progress' ELSE fulfillment_status END, updated_at=now()
        WHERE submission_id=$1 AND paid_at IS NULL`, [payRow.submission_id, invoiceRef]);
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,'webhook:tap','payment',$2,$3)`,
        [payRow.submission_id, `تم الدفع عبر Tap (${payRow.charge_id}) وأصبح الطلب قيد التنفيذ.`, { charge_id: payRow.charge_id, amount: Number(o.total), invoice_ref: invoiceRef }]);
      await db.query(`UPDATE form_submissions SET status=CASE WHEN status='new' THEN 'in_progress' ELSE status END, updated_at=now() WHERE id=$1`, [payRow.submission_id]);
      await decrementStock(db, payRow.submission_id);
      await activateSubscription(db, payRow.submission_id);
      await db.query(`UPDATE saas_tenant_referrals
          SET status='approved', order_total=$2,
              commission_amount=round($2 * commission_rate / 100, 2), updated_at=now()
        WHERE submission_id=$1 AND status='pending'`, [payRow.submission_id, Number(o.total)]);
      // Finance parity (090): the partner commission for this confirmed
      // collected order joins the commission ledger workflow (rules,
      // hold/approve/payable, withdrawals) in the same transaction.
      const tr = (await db.query(
        `SELECT * FROM saas_tenant_referrals WHERE submission_id=$1 AND tenant_id=$2`,
        [payRow.submission_id, o.tenant_id])).rows[0];
      if (tr && tr.status !== 'rejected') {
        const item = (await db.query(
          `SELECT product_id FROM orbit_order_items
            WHERE submission_id=$1 AND kind='product' AND product_id IS NOT NULL
            ORDER BY id LIMIT 1`, [payRow.submission_id])).rows[0];
        await require('../finance/service').createOrderCommission(db, {
          tenantId: o.tenant_id, referral: tr,
          order: { total: o.total, subtotal: o.subtotal, currency: o.currency,
            invoice_ref: invoiceRef, orbit_product_id: item && item.product_id },
        });
      }
      await emit(db, 'order.paid', { aggregateType: 'order', aggregateId: payRow.submission_id,
        payload: { submission_id: Number(payRow.submission_id), tenant_id: Number(o.tenant_id),
          total: Number(o.total), currency: o.currency, invoice_ref: invoiceRef },
        idempotencyKey: `order.paid:${payRow.submission_id}` });
      if (tr) await emit(db, 'referral.successful', { aggregateType: 'referral', aggregateId: tr.id,
        payload: { referral_id: Number(tr.id), tenant_id: Number(o.tenant_id),
          profile_id: Number(tr.profile_id), submission_id: Number(payRow.submission_id) },
        idempotencyKey: `referral.successful:tenant:${tr.id}` });
    });
    return 'paid';
  }
  if (['FAILED', 'DECLINED', 'CANCELLED', 'ABANDONED', 'VOID', 'TIMEDOUT', 'RESTRICTED', 'UNKNOWN', 'REVERSED'].includes(status)) {
    await note(`لم تكتمل عملية الدفع عبر Tap (${status}). يبقى الطلب بانتظار الدفع ويمكن إرسال رابط جديد.`, { charge_id: payRow.charge_id, status });
    return 'failed';
  }
  return 'status_' + status.toLowerCase();
}

// ---------- customer payment link (converted inquiries, retries) ----------
async function orderRowByRef(ref) {
  return (await query(`SELECT s.id, s.ref_code, s.data, s.tenant_id AS submission_tenant_id, o.* FROM form_submissions s
    LEFT JOIN orbit_orders o ON o.submission_id=s.id WHERE s.ref_code=upper($1) AND s.deleted_at IS NULL`, [String(ref || '')])).rows[0];
}
function checkToken(row, token) {
  if (!row || !row.submission_id) fail(404, 'order not found', 'not_found');
  if (!token || !row.pay_token_hash || hashToken(token) !== row.pay_token_hash) fail(403, 'invalid payment link', 'bad_token');
  if (row.pay_token_expires && new Date(row.pay_token_expires) <= new Date()) fail(410, 'this payment link has expired', 'link_expired');
}
async function orderByToken(ref, token) {
  const row = await orderRowByRef(ref);
  checkToken(row, token);
  const bundle = await orderBundle(row.id);
  return { ok: true, ref: row.ref_code, ...bundle };
}
async function payWithToken(ref, token, lang) {
  const row = await orderRowByRef(ref);
  checkToken(row, token);
  if (row.paid_at) return { ok: true, already_paid: true, ref: row.ref_code };
  const charge = await createCharge(row.id, lang);
  return { ok: true, ref: row.ref_code, ...charge };
}

// ---------- admin order operations ----------
async function convertInquiry(actor, ref, input = {}) {
  requirePerm(actor, 'leads.write');
  const row = await orderRowByRef(ref);
  if (!row) fail(404, 'request not found', 'not_found');
  if (row.submission_id) fail(409, 'this request is already a purchase order', 'already_order');
  const product = (await query('SELECT * FROM orbit_products WHERE tenant_id=$1 AND slug=$2',
    [row.submission_tenant_id || await platformTenantId(), String(input.product_slug || input.slug || '')])).rows[0];
  if (!product) fail(404, 'service not found', 'not_found');
  const lines = await buildLines(product, input.qty, input.addon_ids);
  const totals = totalsFor(lines, !!product.vat_included);
  if (totals.total <= 0) fail(400, 'this service has no payable price yet');
  const token = await tx(async (db) => {
    const t = await insertOrder(db, row.id, lines, totals, { requirements: clean(input.requirements, 4000), converted: true, actorLabel: actor.label, itemKind: product.kind || 'service', tenantId: product.tenant_id });
    await audit(db, actor, 'orbit.order_convert', { entityType: 'request', entityId: row.id, after: { product: product.slug, total: totals.total } });
    return t;
  });
  return { ok: true, ref: row.ref_code, total: totals.total, currency: 'SAR',
    pay_url: `${siteUrl()}/pay-order/${row.ref_code}?token=${token}`,
    order: await orderBundle(row.id) };
}
async function newPaymentLink(actor, ref) {
  requirePerm(actor, 'leads.write');
  const row = await orderRowByRef(ref);
  if (!row || !row.submission_id) fail(404, 'purchase order not found', 'not_found');
  if (row.paid_at) fail(409, 'this order is already paid', 'already_paid');
  const token = newToken();
  await query(`UPDATE orbit_orders SET pay_token_hash=$2, pay_token_expires=now() + interval '30 days', updated_at=now() WHERE submission_id=$1`,
    [row.id, hashToken(token)]);
  await query(`INSERT INTO request_events(submission_id, actor_label, kind, body) VALUES ($1,$2,'payment','أُنشئ رابط دفع جديد للعميل.')`, [row.id, actor.label]);
  return { ok: true, ref: row.ref_code, pay_url: `${siteUrl()}/pay-order/${row.ref_code}?token=${token}` };
}
async function updateOrder(actor, ref, input = {}) {
  requirePerm(actor, 'leads.write');
  const row = await orderRowByRef(ref);
  if (!row || !row.submission_id) fail(404, 'purchase order not found', 'not_found');
  const next = input.fulfillment_status;
  if (next !== undefined && !FULFILLMENT.includes(next)) fail(400, `fulfillment_status must be one of ${FULFILLMENT.join(', ')}`);
  if (next === 'refunded' && !row.paid_at) fail(400, 'only a paid order can be marked refunded');
  if (['in_progress', 'shipped'].includes(next) && !row.paid_at && row.fulfillment_status === 'awaiting_payment' && !input.allow_unpaid) {
    fail(400, 'this order is not paid yet; confirm payment first or pass allow_unpaid');
  }
  await tx(async (db) => {
    await db.query(`UPDATE orbit_orders SET fulfillment_status=COALESCE($2, fulfillment_status),
        delivery_note=CASE WHEN $3::text IS NULL THEN delivery_note ELSE $3 END,
        delivery_url=CASE WHEN $4::text IS NULL THEN delivery_url ELSE $4 END, updated_at=now()
      WHERE submission_id=$1`,
    [row.id, next || null, input.delivery_note === undefined ? null : clean(input.delivery_note, 2000) || '',
      input.delivery_url === undefined ? null : clean(input.delivery_url, 500) || '']);
    if (next && next !== row.fulfillment_status) {
      const labels = row.item_kind === 'physical' ? FULFILLMENT_AR_PHYSICAL : FULFILLMENT_AR;
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,$2,'order',$3,$4)`,
        [row.id, actor.label, `حالة تنفيذ الطلب: ${labels[next] || next}.`, { from: row.fulfillment_status, to: next }]);
    }
    // Confirming into fulfilment decrements physical stock / activates a
    // subscription exactly like a verified payment does (once only).
    if (next && ['in_progress', 'shipped', 'delivered'].includes(next) && (row.paid_at || input.allow_unpaid)) {
      await decrementStock(db, row.id);
      await activateSubscription(db, row.id);
    }
    if (next && ['cancelled', 'refunded'].includes(next)) {
      await db.query(`UPDATE orbit_client_subscriptions SET status='cancelled', updated_at=now()
        WHERE submission_id=$1 AND status <> 'cancelled'`, [row.id]);
    }
    await audit(db, actor, 'orbit.order_update', { entityType: 'request', entityId: row.id,
      before: { fulfillment_status: row.fulfillment_status }, after: { fulfillment_status: next || row.fulfillment_status } });
  });
  return orderBundle(row.id);
}


// ---------- bookings / appointments ----------
// Asia/Riyadh is UTC+3 year-round; slots are Riyadh wall time.
const RIYADH_OFFSET_MIN = 180;
const presentBookingService = (b) => ({ id: Number(b.id), slug: b.slug, name_ar: b.name_ar, name_en: b.name_en,
  description_ar: b.description_ar, description_en: b.description_en,
  duration_min: b.duration_min, slot_interval_min: b.slot_interval_min, buffer_min: b.buffer_min,
  capacity: b.capacity, working_days: b.working_days, start_time: b.start_time, end_time: b.end_time,
  blackout_dates: b.blackout_dates, price_amount: Number(b.price_amount), currency: 'SAR',
  vat_included: !!b.vat_included, cancel_free_hours: b.cancel_free_hours,
  status: b.status, sort: b.sort, created_at: b.created_at, updated_at: b.updated_at });
async function publicBookingServices(tenant) {
  const tid = await tenantIdOf(tenant);
  const rows = (await query(`SELECT * FROM orbit_booking_services WHERE tenant_id=$1 AND status='published' ORDER BY sort, id`, [tid])).rows;
  return { items: rows.map(presentBookingService) };
}
async function listBookingServices(actor) {
  requirePerm(actor, 'pricing.read');
  const rows = (await query('SELECT * FROM orbit_booking_services WHERE tenant_id=$1 ORDER BY sort, id', [await platformTenantId()])).rows;
  return { items: rows.map(presentBookingService) };
}
const hhmm = (v, dflt) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : dflt);
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
async function saveBookingService(actor, input = {}) {
  requirePerm(actor, 'pricing.write');
  const slug = clean(input.slug, 80);
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(400, 'slug must be lowercase-hyphenated');
  const nameAr = clean(input.name_ar, 160);
  if (!nameAr) fail(400, 'name_ar is required');
  const duration = Math.min(1440, Math.max(5, parseInt(input.duration_min, 10) || 30));
  const interval = Math.min(1440, Math.max(5, parseInt(input.slot_interval_min, 10) || duration));
  const buffer = Math.min(720, Math.max(0, parseInt(input.buffer_min, 10) || 0));
  const capacity = Math.min(500, Math.max(1, parseInt(input.capacity, 10) || 1));
  const days = [...new Set((Array.isArray(input.working_days) ? input.working_days : [0, 1, 2, 3, 4])
    .map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!days.length) fail(400, 'working_days must include at least one day');
  const start = hhmm(input.start_time, '09:00'); const end = hhmm(input.end_time, '17:00');
  if (toMin(end) <= toMin(start)) fail(400, 'end_time must be after start_time');
  const blackouts = [...new Set((Array.isArray(input.blackout_dates) ? input.blackout_dates : [])
    .map(x => clean(x, 10)).filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x)))].sort();
  const price = Math.max(0, money(input.price_amount));
  const status = ['draft', 'published', 'archived'].includes(input.status) ? input.status : 'draft';
  const tid = await platformTenantId();
  return tx(async (db) => {
    const before = (await db.query('SELECT * FROM orbit_booking_services WHERE tenant_id=$1 AND slug=$2 FOR UPDATE', [tid, slug])).rows[0];
    const b = (await db.query(`INSERT INTO orbit_booking_services(tenant_id, slug, name_ar, name_en, description_ar, description_en,
        duration_min, slot_interval_min, buffer_min, capacity, working_days, start_time, end_time,
        blackout_dates, price_amount, vat_included, cancel_free_hours, status, sort, created_by)
      VALUES ($20,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
      ON CONFLICT (tenant_id, slug) DO UPDATE SET name_ar=$2, name_en=$3, description_ar=$4, description_en=$5,
        duration_min=$6, slot_interval_min=$7, buffer_min=$8, capacity=$9, working_days=$10,
        start_time=$11, end_time=$12, blackout_dates=$13, price_amount=$14, vat_included=$15,
        cancel_free_hours=$16, status=$17, sort=$18, updated_at=now()
      RETURNING *`,
    [slug, nameAr, clean(input.name_en, 160), clean(input.description_ar, 4000), clean(input.description_en, 4000),
      duration, interval, buffer, capacity, JSON.stringify(days), start, end,
      JSON.stringify(blackouts), price, input.vat_included !== false,
      Math.max(0, parseInt(input.cancel_free_hours, 10) || 0), status,
      Number.isInteger(input.sort) ? input.sort : 0, actor.label, tid])).rows[0];
    await audit(db, actor, before ? 'orbit.booking_service_update' : 'orbit.booking_service_create',
      { entityType: 'orbit_booking_service', entityId: b.id, after: { slug, status, capacity } });
    return presentBookingService(b);
  });
}
function riyadhToday() {
  return new Date(Date.now() + RIYADH_OFFSET_MIN * 60e3).toISOString().slice(0, 10);
}
function slotStarts(svc, dateStr) {
  // dateStr is a Riyadh calendar date; weekday from the UTC date is the same.
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  if (!(svc.working_days || []).includes(day)) return [];
  if ((svc.blackout_dates || []).includes(dateStr)) return [];
  const out = [];
  for (let t = toMin(svc.start_time); t + svc.duration_min <= toMin(svc.end_time); t += svc.slot_interval_min) {
    out.push(t);
  }
  return out;
}
const slotInstant = (dateStr, startMin) =>
  new Date(Date.parse(`${dateStr}T00:00:00Z`) + (startMin - RIYADH_OFFSET_MIN) * 60e3);
async function bookingServiceBySlug(slug, publishedOnly = true, tenant) {
  const tid = await tenantIdOf(tenant);
  const b = (await query(`SELECT * FROM orbit_booking_services WHERE tenant_id=$1 AND slug=$2 ${publishedOnly ? "AND status='published'" : ''}`,
    [tid, String(slug || '')])).rows[0];
  if (!b) fail(404, 'booking service not found', 'not_found');
  return b;
}
/** Server-computed availability for one Riyadh date: every slot with its
 *  remaining capacity; full and past slots are returned disabled. */
async function bookingSlots(slug, dateStr, tenant) {
  const svc = await bookingServiceBySlug(slug, true, tenant);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) ? String(dateStr) : riyadhToday();
  if (date < riyadhToday()) return { date, service: presentBookingService(svc), slots: [], closed: true };
  const starts = slotStarts(svc, date);
  const dayStart = slotInstant(date, 0); const dayEnd = slotInstant(date, 1440);
  const taken = starts.length ? (await query(`SELECT starts_at, ends_at FROM orbit_bookings
    WHERE service_id=$1 AND status='confirmed' AND starts_at < $3 AND ends_at > $2`,
  [svc.id, dayStart, dayEnd])).rows : [];
  const now = Date.now();
  const slots = starts.map((t) => {
    const start = slotInstant(date, t);
    const occupyEnd = new Date(start.getTime() + (svc.duration_min + svc.buffer_min) * 60e3);
    const used = taken.filter(b => new Date(b.starts_at) < occupyEnd &&
      new Date(new Date(b.ends_at).getTime() + svc.buffer_min * 60e3) > start).length;
    const remaining = Math.max(0, svc.capacity - used);
    return { time: toHHMM(t), starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + svc.duration_min * 60e3).toISOString(),
      capacity: svc.capacity, remaining,
      past: start.getTime() <= now, available: remaining > 0 && start.getTime() > now };
  });
  return { date, service: presentBookingService(svc), slots, closed: starts.length === 0 };
}
/** Confirm a booking: inbox record + booking row, capacity re-counted
 *  atomically under an advisory lock so concurrent confirms cannot
 *  double-book past capacity. A priced booking also gets the order module
 *  (snapshot + Tap attempt); a free booking is simply confirmed. */
async function createBooking(input = {}, meta = {}, client = null) {
  const c = contactOf(input); requireContact(c);
  const tid = await tenantIdOf(meta);
  const svc = await bookingServiceBySlug(input.slug, true, { tenant_id: tid });
  const date = String(input.date || '');
  const time = hhmm(input.time, '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !time) fail(400, 'date and time are required');
  if (date < riyadhToday()) fail(400, 'that date has passed');
  if (!slotStarts(svc, date).includes(toMin(time))) fail(400, 'that time is not an available slot', 'bad_slot');
  const start = slotInstant(date, toMin(time));
  if (start.getTime() <= Date.now()) fail(400, 'that time has passed', 'bad_slot');
  const end = new Date(start.getTime() + svc.duration_min * 60e3);
  const notes = clean(input.notes, 2000);
  const whenAr = `${date} الساعة ${time} (بتوقيت الرياض)`;
  const sub = await submitToInbox('orbit-booking',
    { ...c, interest: `حجز: ${svc.name_ar}`,
      message: [`موعد الحجز: ${svc.name_ar} — ${whenAr}، المدة ${svc.duration_min} دقيقة.`, notes].filter(Boolean).join('\n') },
    meta, `/booking/${svc.slug}`);
  const price = money(svc.price_amount);
  let booking;
  try {
    booking = await tx(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`orbit-booking:${svc.id}:${start.toISOString()}`]);
      const occupyEnd = new Date(end.getTime() + svc.buffer_min * 60e3);
      const used = Number((await db.query(`SELECT count(*) AS n FROM orbit_bookings
        WHERE service_id=$1 AND status='confirmed' AND starts_at < $3
          AND ends_at + ($4 || ' minutes')::interval > $2`,
      [svc.id, start, occupyEnd, String(svc.buffer_min)])).rows[0].n);
      if (used >= svc.capacity) fail(409, 'this slot just filled up; please pick another time', 'slot_full');
      const b = (await db.query(`INSERT INTO orbit_bookings(tenant_id, submission_id, service_id, client_id,
          starts_at, ends_at, customer_name, customer_email, customer_phone, notes, price_amount)
        VALUES ($11,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [sub.id, svc.id, client ? client.id : null, start, end, c.name, c.email, c.phone, notes, price, tid])).rows[0];
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
        VALUES ($1,'public:booking','order',$2,$3)`,
      [sub.id, `حجز مؤكد: ${svc.name_ar} — ${whenAr}.`, { booking_id: Number(b.id), starts_at: start.toISOString() }]);
      await emit(db, 'booking.created', { aggregateType: 'booking', aggregateId: b.id,
        payload: { booking_id: Number(b.id), submission_id: Number(sub.id), tenant_id: Number(tid),
          service_slug: svc.slug, starts_at: start.toISOString() },
        idempotencyKey: `booking.created:${b.id}` });
      return b;
    });
  } catch (e) {
    // A slot that filled in the race leaves no orphan inbox record behind.
    await query('DELETE FROM form_submissions WHERE id=$1', [sub.id]).catch(() => {});
    throw e;
  }
  let token = null; let paymentUrl = null; let paymentError = null; let total = 0;
  if (price > 0) {
    const lines = [{ product_id: null, addon_id: null, kind: 'product',
      name_ar: `${svc.name_ar} — حجز ${date} ${time}`, name_en: svc.name_en ? `${svc.name_en} — booking ${date} ${time}` : null,
      unit_price: price, qty: 1, line_total: price }];
    const totals = totalsFor(lines, !!svc.vat_included);
    total = totals.total;
    token = await tx((db) => insertOrder(db, sub.id, lines, totals,
      { requirements: notes, converted: false, actorLabel: 'public:booking', itemKind: 'booking', tenantId: tid,
        clientId: client ? client.id : null }));
    try { paymentUrl = (await createCharge(sub.id, input.lang)).payment_url; }
    catch (e) { paymentError = e.code === 'payment_not_configured' ? 'payment_not_configured' : 'payment_unavailable'; }
  }
  await recordReferral(tid, sub.id, input.ref || input.affiliate_code, total);
  let mailConfigured = false;
  try { mailConfigured = !!require('../../services/mailer').status().configured; } catch (_) { /* honest false */ }
  return { ok: true, ref: sub.ref_code, booking_id: Number(booking.id), status: 'confirmed',
    service: presentBookingService(svc), date, time, starts_at: start.toISOString(), ends_at: end.toISOString(),
    price_amount: price, total, currency: 'SAR', payment_url: paymentUrl, payment_error: paymentError, token,
    reminder: mailConfigured ? 'email' : 'none' };
}
const BOOKING_STATUSES = ['confirmed', 'cancelled', 'attended', 'no_show'];
const BOOKING_AR = { confirmed: 'مؤكد', cancelled: 'ملغي', attended: 'تم الحضور', no_show: 'لم يحضر' };
async function listBookings(actor, f = {}) {
  requirePerm(actor, 'leads.read');
  const args = [await platformTenantId()]; const where = ['b.tenant_id=$1'];
  if (BOOKING_STATUSES.includes(f.status)) { args.push(f.status); where.push(`b.status=$${args.length}`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(f.date || ''))) {
    args.push(slotInstant(f.date, 0), slotInstant(f.date, 1440));
    where.push(`b.starts_at >= $${args.length - 1} AND b.starts_at < $${args.length}`);
  }
  const rows = (await query(`SELECT b.*, s.ref_code, bs.name_ar AS service_ar, bs.name_en AS service_en,
      bs.capacity, bs.duration_min
    FROM orbit_bookings b JOIN orbit_booking_services bs ON bs.id=b.service_id
    LEFT JOIN form_submissions s ON s.id=b.submission_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY b.starts_at DESC LIMIT 200`, args)).rows;
  return { items: rows.map(r => ({ id: Number(r.id), ref: r.ref_code, service_ar: r.service_ar,
    service_en: r.service_en, starts_at: r.starts_at, ends_at: r.ends_at, status: r.status,
    status_label: BOOKING_AR[r.status] || r.status, customer_name: r.customer_name,
    customer_email: r.customer_email, customer_phone: r.customer_phone, notes: r.notes,
    price_amount: Number(r.price_amount), submission_id: r.submission_id ? Number(r.submission_id) : null })) };
}
async function updateBookingStatus(actor, id, status) {
  requirePerm(actor, 'leads.write');
  if (!BOOKING_STATUSES.includes(status)) fail(400, `status must be one of ${BOOKING_STATUSES.join(', ')}`);
  const b = (await query('SELECT * FROM orbit_bookings WHERE tenant_id=$1 AND id=$2',
    [await platformTenantId(), Number(id) || 0])).rows[0];
  if (!b) fail(404, 'booking not found', 'not_found');
  await tx(async (db) => {
    await db.query('UPDATE orbit_bookings SET status=$2, updated_at=now() WHERE id=$1', [b.id, status]);
    if (b.submission_id) {
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
        VALUES ($1,$2,'order',$3,$4)`,
      [b.submission_id, actor.label, `حالة الحجز: ${BOOKING_AR[status]}${status === 'cancelled' ? ' — تحرّرت سعة الموعد.' : ''}`,
        { booking_id: Number(b.id), from: b.status, to: status }]);
    }
    await audit(db, actor, 'orbit.booking_status', { entityType: 'orbit_booking', entityId: b.id,
      before: { status: b.status }, after: { status } });
  });
  return { ok: true, id: Number(b.id), status, status_label: BOOKING_AR[status] };
}

// ---------- tenant blog (served on the tenant storefront) ----------
const presentPublicArticle = (c, full = false) => ({ id: Number(c.id), slug: c.slug,
  title: c.title, title_en: (c.data || {}).title_en || '',
  excerpt_ar: (c.data || {}).excerpt_ar || c.text || '',
  excerpt_en: (c.data || {}).excerpt_en || '',
  category: (c.data || {}).category || '', cover_url: (c.data || {}).cover_url || '',
  published_at: c.publish_at || c.created_at,
  ...(full ? { body_ar: (c.data || {}).body_ar || '', body_en: (c.data || {}).body_en || '' } : {}) });
async function tenantBlog(tenant) {
  const tid = await tenantIdOf(tenant);
  const rows = (await query(
    `SELECT * FROM content_items WHERE tenant_id=$1 AND stream='blog' AND kind='article'
       AND status='published' AND (publish_at IS NULL OR publish_at <= now())
      ORDER BY COALESCE(publish_at, created_at) DESC LIMIT 100`, [tid])).rows;
  return { ok: true, items: rows.map(r => presentPublicArticle(r)) };
}
async function tenantBlogArticle(tenant, slug, previewToken = null) {
  const tid = await tenantIdOf(tenant);
  const row = (await query(
    `SELECT * FROM content_items WHERE tenant_id=$1 AND stream='blog' AND kind='article'
       AND slug=$2 AND status='published' AND (publish_at IS NULL OR publish_at <= now())`,
    [tid, String(slug || '')])).rows[0];
  if (row) return { ok: true, item: presentPublicArticle(row, true) };
  // Signed draft preview (panel article editor): token hash + expiry stored
  // on the item; renders the unsaved preview payload, nothing else.
  if (previewToken) {
    const draft = (await query(
      `SELECT * FROM content_items WHERE tenant_id=$1 AND stream='blog' AND kind='article'
         AND slug=$2`, [tid, String(slug || '')])).rows[0];
    const pv = draft && draft.data && draft.data.preview_draft;
    if (pv && pv.token_hash && new Date(pv.expires_at) > new Date()) {
      const hash = crypto.createHash('sha256').update(String(previewToken)).digest('hex');
      if (hash === pv.token_hash) {
        const f = pv.fields || {};
        const item = presentPublicArticle({ ...draft,
          title: f.title || draft.title,
          data: { ...(draft.data || {}),
            title_en: pv.lang === 'en' ? f.title : (draft.data || {}).title_en,
            excerpt_ar: pv.lang === 'ar' ? f.description : (draft.data || {}).excerpt_ar,
            excerpt_en: pv.lang === 'en' ? f.description : (draft.data || {}).excerpt_en,
            category: f.category || (draft.data || {}).category,
            cover_url: f.cover || (draft.data || {}).cover_url,
            body_ar: pv.lang === 'ar' ? pv.body : (draft.data || {}).body_ar,
            body_en: pv.lang === 'en' ? pv.body : (draft.data || {}).body_en } }, true);
        return { ok: true, item, preview: true };
      }
    }
  }
  fail(404, 'article not found', 'not_found');
}
/** First-party storefront visit for tenant statistics. No fingerprinting:
 *  a random visitor id the browser keeps, path, referrer host and UTM.
 *  Recorded through the shared tracking engine, so a session is one visit
 *  row with a page_view event per page — the same model as the platform
 *  site. (The old code inserted one visit per page view, which inflated
 *  visit counts and made every duration zero.) */
async function recordVisit(tenant, input = {}, meta = {}) {
  const tid = await tenantIdOf(tenant);
  const path = clean(input.path, 300) || '/';
  if (!path.startsWith('/')) return { ok: true, recorded: false };
  const visitorId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    .test(String(input.visitor_id || '')) ? input.visitor_id : null;
  const query_ = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id',
    'gclid', 'fbclid', 'ttclid', 'msclkid', 'twclid']) {
    const v = clean(input[k], 120); if (v) query_[k] = v;
  }
  const TR = require('../tracking/service');
  const r = await TR.record({ visitorId, query: query_, path,
    referrer: meta.referrer || null, ownHost: meta.ownHost || null,
    eventType: 'page_view', eventData: { title: clean(input.title, 200) },
    ip: meta.ip, ua: meta.ua, tenantId: tid, navigation: false });
  return { ok: true, recorded: true, visit_id: r.visitId };
}

module.exports = { FULFILLMENT, FULFILLMENT_AR, FULFILLMENT_AR_PHYSICAL, THEMES, PRODUCT_KINDS,
  BOOKING_STATUSES, BOOKING_AR, ACTIVITIES, ACTIVITY_PRESETS, MODULES, SECTIONS, contrastRatio,
  publicConfig, storeSettings, updateStoreSettings, storeDefaults, platformTenantId, sanitizeStore, tenantStoreOf, storeForTenant, THEME_BG,
  catalog, productBySlug, listProducts, saveProduct,
  publicPlans, listPlans, savePlan,
  registerClient, loginClient, clientBySession, logoutClient, clientProfile,
  publicBookingServices, listBookingServices, saveBookingService, bookingSlots,
  createBooking, listBookings, updateBookingStatus,
  inquiry, checkout, subscribe, createCharge, applyCharge, orderByToken, payWithToken, convertInquiry, newPaymentLink,
  updateOrder, orderBundle, orderSummaries, totalsFor, siteUrl, blogUrl,
  // shared with the tenant requests panel (same convert/link/fulfilment core)
  buildLines, insertOrder, decrementStock, activateSubscription, newToken, hashToken,
  tenantBlog, tenantBlogArticle, recordVisit, recordReferral, tapState };
