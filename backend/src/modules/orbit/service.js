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
      await db.query(`UPDATE orbit_bookings SET paid_amount=$2, updated_at=now()
        WHERE submission_id=$1 AND payment_mode IN ('full','deposit')`,
        [payRow.submission_id, Number(o.total)]);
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
// Completion (097): branches with their own hours/services, card hold
// (Tap authorize), deposit, policy-driven automatic refund on cancel and
// WhatsApp reminders — one shared core for the platform admin panel and
// every tenant panel, so both surfaces behave identically and only the
// business data / plan permissions differ. Money honesty: deposit, hold,
// capture, void and refund run only on the business's own Tap keys (the
// platform tenant uses the platform keys); unconfigured refuses with an
// Arabic explanation and claims nothing. WhatsApp runs only on the
// business's own Cloud API credentials; unconfigured falls back to the
// existing email sender and a panel notification, stated honestly.
const RIYADH_OFFSET_MIN = 180;
const PAYMENT_MODES = ['none', 'full', 'deposit', 'card_hold'];
const PAYMENT_MODE_AR = { none: 'بدون دفع إلكتروني', full: 'دفع كامل', deposit: 'عربون', card_hold: 'حجز بطاقة' };
const HOLD_AR = { none: 'لا حجز بطاقة', pending: 'بانتظار إتمام حجز البطاقة', authorized: 'البطاقة محجوزة',
  test_authorized: 'حجز بطاقة تجريبي (لا يحجز فعليًا)', failed: 'فشل حجز البطاقة',
  captured: 'تم تحصيل مبلغ الحجز', voided: 'أُلغي حجز البطاقة وحُرّر المبلغ', not_configured: 'حجز البطاقة غير مهيأ' };
const REFUND_AR = { none: 'لا استرداد', refunded: 'تم الاسترداد', refund_pending: 'الاسترداد قيد التنفيذ عند Tap',
  not_eligible: 'لا استرداد حسب السياسة', failed: 'فشل الاسترداد', failed_not_configured: 'لم يتم الاسترداد: Tap غير مهيأ' };
const REMINDER_AR = { none: 'لا تذكير', scheduled: 'تذكير مجدول', sending: 'جارٍ إرسال التذكير',
  sent: 'أُرسل التذكير', panel_only: 'تنبيه داخل اللوحة فقط', skipped_not_configured: 'لم يُرسل: واتساب والبريد غير مهيأين',
  failed: 'فشل إرسال التذكير', cancelled: 'أُلغي التذكير' };
const bookingServiceSelect = `SELECT s.*,
    COALESCE((SELECT array_agg(sb.branch_id ORDER BY sb.branch_id)
      FROM orbit_booking_service_branches sb WHERE sb.service_id=s.id), '{}') AS branch_ids
  FROM orbit_booking_services s`;
const presentBookingService = (b) => ({ id: Number(b.id), slug: b.slug, name_ar: b.name_ar, name_en: b.name_en,
  description_ar: b.description_ar, description_en: b.description_en,
  duration_min: b.duration_min, slot_interval_min: b.slot_interval_min, buffer_min: b.buffer_min,
  capacity: b.capacity, working_days: b.working_days, start_time: String(b.start_time || '').slice(0, 5),
  end_time: String(b.end_time || '').slice(0, 5),
  blackout_dates: b.blackout_dates, price_amount: Number(b.price_amount), currency: 'SAR',
  vat_included: !!b.vat_included, cancel_free_hours: b.cancel_free_hours,
  payment_mode: b.payment_mode || (Number(b.price_amount) > 0 ? 'full' : 'none'),
  payment_mode_label: PAYMENT_MODE_AR[b.payment_mode] || b.payment_mode,
  deposit_percent: b.deposit_percent == null ? 30 : Number(b.deposit_percent),
  deposit_amount: b.deposit_amount == null ? null : Number(b.deposit_amount),
  hold_amount: b.hold_amount == null ? null : Number(b.hold_amount),
  branch_ids: (b.branch_ids || []).map(Number),
  status: b.status, sort: b.sort, created_at: b.created_at, updated_at: b.updated_at });
const presentBranch = (b) => ({ id: Number(b.id), slug: b.slug, name_ar: b.name_ar, name_en: b.name_en,
  address_ar: b.address_ar, address_en: b.address_en, phone: b.phone,
  working_days: b.working_days, start_time: String(b.start_time || '').slice(0, 5),
  end_time: String(b.end_time || '').slice(0, 5), blackout_dates: b.blackout_dates,
  status: b.status, sort: b.sort, created_at: b.created_at, updated_at: b.updated_at });
const BOOKING_SETTINGS_DEFAULTS = { refund_deadline_hours: 24, refund_percent: 100,
  late_refund_percent: 0, reminder_hours_before: 24, reminder_enabled: true,
  whatsapp_enabled: false, whatsapp_phone_number_id: '', whatsapp_template: '',
  whatsapp_language: 'ar' };
async function rawBookingSettings(tid) {
  const row = (await query('SELECT * FROM orbit_booking_settings WHERE tenant_id=$1', [tid])).rows[0];
  return row || { tenant_id: tid, ...BOOKING_SETTINGS_DEFAULTS, whatsapp_token_sealed: null };
}
function whatsappConfiguredOf(s) {
  const { open } = require('../../core/secrets');
  return !!(s && s.whatsapp_enabled && s.whatsapp_phone_number_id &&
    s.whatsapp_template && open(s.whatsapp_token_sealed));
}
async function bookingIntegrationState(tid) {
  const t = await tapState(await tenantRowById(tid)).catch(() => ({ enabled: false, secret: null, mode: 'test', source: 'tenant' }));
  const s = await rawBookingSettings(tid);
  let mailConfigured = false;
  try {
    const mailer = require('../../services/mailer');
    await mailer.effective().catch(() => null);
    mailConfigured = !!mailer.status().configured;
  } catch (_) { /* honest false */ }
  return { tap: { configured: !!(t.enabled && t.secret), mode: t.mode, source: t.source || 'tenant',
      explanation_ar: t.enabled && t.secret ? null
        : 'الدفع والعربون وحجز البطاقة والاسترداد معطلة لأن مفاتيح Tap الخاصة بالمنشأة غير مهيأة. أضف مفاتيحك من الإعدادات ثم الدفع، ولا تُستخدم مفاتيح المنصة لعملاء المنشأة.' },
    whatsapp: { configured: whatsappConfiguredOf(s),
      explanation_ar: whatsappConfiguredOf(s) ? null
        : 'تذكير واتساب معطل لأن تكامل واتساب الخاص بالمنشأة غير مهيأ (رقم الهاتف التعريفي والتوكن وقالب الرسالة). البديل الحالي: البريد إن كان مهيأ، وتنبيه داخل اللوحة، ولا يُرسل شيء من رقم المنصة.' },
    mail: { configured: mailConfigured } };
}
function presentBookingSettings(s, integration) {
  const { describe } = require('../../core/secrets');
  return { refund_deadline_hours: Number(s.refund_deadline_hours),
    refund_percent: Number(s.refund_percent), late_refund_percent: Number(s.late_refund_percent),
    reminder_hours_before: Number(s.reminder_hours_before), reminder_enabled: !!s.reminder_enabled,
    whatsapp_enabled: !!s.whatsapp_enabled,
    whatsapp_phone_number_id: s.whatsapp_phone_number_id || '',
    whatsapp_template: s.whatsapp_template || '', whatsapp_language: s.whatsapp_language || 'ar',
    whatsapp_token: describe(s.whatsapp_token_sealed),
    integration: integration || null, updated_at: s.updated_at || null };
}
async function bookingSettingsFor(tid) {
  return presentBookingSettings(await rawBookingSettings(tid), await bookingIntegrationState(tid));
}
async function saveBookingSettingsFor(tid, input = {}, label) {
  const cur = await rawBookingSettings(tid);
  const intIn = (v, curV, min, max) => v === undefined ? curV
    : Math.min(max, Math.max(min, parseInt(v, 10) || 0));
  const next = { ...cur,
    refund_deadline_hours: intIn(input.refund_deadline_hours, cur.refund_deadline_hours, 0, 8760),
    refund_percent: intIn(input.refund_percent, cur.refund_percent, 0, 100),
    late_refund_percent: intIn(input.late_refund_percent, cur.late_refund_percent, 0, 100),
    reminder_hours_before: intIn(input.reminder_hours_before, cur.reminder_hours_before, 0, 720),
    reminder_enabled: input.reminder_enabled === undefined ? !!cur.reminder_enabled : !!input.reminder_enabled,
    whatsapp_enabled: input.whatsapp_enabled === undefined ? !!cur.whatsapp_enabled : !!input.whatsapp_enabled,
    whatsapp_phone_number_id: input.whatsapp_phone_number_id === undefined
      ? (cur.whatsapp_phone_number_id || '') : (clean(input.whatsapp_phone_number_id, 40) || ''),
    whatsapp_template: input.whatsapp_template === undefined
      ? (cur.whatsapp_template || '') : (clean(input.whatsapp_template, 120) || ''),
    whatsapp_language: input.whatsapp_language === undefined
      ? (cur.whatsapp_language || 'ar') : (clean(input.whatsapp_language, 10) || 'ar'),
    whatsapp_token_sealed: cur.whatsapp_token_sealed || null };
  if (next.whatsapp_phone_number_id && !/^\d{5,30}$/.test(next.whatsapp_phone_number_id)) {
    fail(400, 'whatsapp_phone_number_id must be digits (Meta phone number ID)');
  }
  if (input.whatsapp_token) {
    next.whatsapp_token_sealed = require('../../core/secrets').seal(String(input.whatsapp_token).trim());
  }
  if (input.clear_whatsapp_token) next.whatsapp_token_sealed = null;
  if (next.whatsapp_enabled && !whatsappConfiguredOf(next)) {
    fail(400, 'لتفعيل تذكير واتساب أضف رقم الهاتف التعريفي والتوكن واسم قالب الرسالة المعتمد عند Meta أولًا', 'whatsapp_not_configured');
  }
  const row = (await query(`INSERT INTO orbit_booking_settings(tenant_id, refund_deadline_hours,
      refund_percent, late_refund_percent, reminder_hours_before, reminder_enabled,
      whatsapp_enabled, whatsapp_phone_number_id, whatsapp_token_sealed, whatsapp_template,
      whatsapp_language, updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT (tenant_id) DO UPDATE SET refund_deadline_hours=$2, refund_percent=$3,
      late_refund_percent=$4, reminder_hours_before=$5, reminder_enabled=$6,
      whatsapp_enabled=$7, whatsapp_phone_number_id=$8, whatsapp_token_sealed=$9,
      whatsapp_template=$10, whatsapp_language=$11, updated_by=$12, updated_at=now()
    RETURNING *`,
  [tid, next.refund_deadline_hours, next.refund_percent, next.late_refund_percent,
    next.reminder_hours_before, next.reminder_enabled, next.whatsapp_enabled,
    next.whatsapp_phone_number_id || null, next.whatsapp_token_sealed,
    next.whatsapp_template || null, next.whatsapp_language, label])).rows[0];
  return presentBookingSettings(row, await bookingIntegrationState(tid));
}
// ---------- branches ----------
async function listBranchesFor(tid, { publishedOnly = false } = {}) {
  const rows = (await query(`SELECT * FROM orbit_booking_branches WHERE tenant_id=$1
    ${publishedOnly ? "AND status='published'" : ''} ORDER BY sort, id`, [tid])).rows;
  return { items: rows.map(presentBranch) };
}
async function saveBranchFor(tid, input = {}, label) {
  const slug = clean(input.slug, 80);
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(400, 'slug must be lowercase-hyphenated');
  const nameAr = clean(input.name_ar, 160);
  if (!nameAr) fail(400, 'name_ar is required');
  const days = [...new Set((Array.isArray(input.working_days) ? input.working_days : [0, 1, 2, 3, 4])
    .map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!days.length) fail(400, 'working_days must include at least one day');
  const start = hhmm(input.start_time, '09:00'); const end = hhmm(input.end_time, '17:00');
  if (toMin(end) <= toMin(start)) fail(400, 'end_time must be after start_time');
  const blackouts = [...new Set((Array.isArray(input.blackout_dates) ? input.blackout_dates : [])
    .map(x => clean(x, 10)).filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x)))].sort();
  const status = ['draft', 'published', 'archived'].includes(input.status) ? input.status : 'published';
  const wantedId = input.id == null ? null : (Number.isInteger(Number(input.id)) && Number(input.id) > 0 ? Number(input.id) : 0);
  if (input.id != null && !wantedId) fail(404, 'branch not found', 'not_found');
  return tx(async (db) => {
    const existing = wantedId
      ? (await db.query('SELECT * FROM orbit_booking_branches WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [tid, wantedId])).rows[0]
      : (await db.query('SELECT * FROM orbit_booking_branches WHERE tenant_id=$1 AND slug=$2 FOR UPDATE', [tid, slug])).rows[0];
    if (wantedId && !existing) fail(404, 'branch not found', 'not_found');
    const row = (await db.query(`INSERT INTO orbit_booking_branches(tenant_id, slug, name_ar, name_en,
        address_ar, address_en, phone, working_days, start_time, end_time, blackout_dates,
        status, sort, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      ON CONFLICT (tenant_id, slug) DO UPDATE SET name_ar=$3, name_en=$4, address_ar=$5,
        address_en=$6, phone=$7, working_days=$8, start_time=$9, end_time=$10,
        blackout_dates=$11, status=$12, sort=$13, updated_at=now()
      RETURNING *`,
    [tid, slug, nameAr, clean(input.name_en, 160), clean(input.address_ar, 400),
      clean(input.address_en, 400), clean(input.phone, 40), JSON.stringify(days), start, end,
      JSON.stringify(blackouts), status, Number.isInteger(input.sort) ? input.sort : 0, label])).rows[0];
    if (existing && Number(existing.id) !== Number(row.id)) fail(404, 'branch not found', 'not_found');
    return presentBranch(row);
  });
}
/** Branches a service can be booked at: its assigned branches, or every
 *  published branch when it has no assignments. */
async function branchesForService(tid, svc) {
  const assigned = (svc.branch_ids || []).map(Number);
  const rows = (await query(`SELECT * FROM orbit_booking_branches
    WHERE tenant_id=$1 AND status='published' ${assigned.length ? 'AND id = ANY($2::bigint[])' : ''}
    ORDER BY sort, id`, assigned.length ? [tid, assigned] : [tid])).rows;
  return rows;
}
async function resolveBranch(tid, svc, ref) {
  const available = await branchesForService(tid, svc);
  if (ref == null || ref === '') return { branch: null, available };
  const row = /^\d+$/.test(String(ref))
    ? (await query('SELECT * FROM orbit_booking_branches WHERE tenant_id=$1 AND id=$2', [tid, Number(ref)])).rows[0]
    : (await query('SELECT * FROM orbit_booking_branches WHERE tenant_id=$1 AND slug=$2', [tid, String(ref)])).rows[0];
  // A branch of another business, an unpublished branch, or a branch this
  // service is not offered at all answer 404 (isolation rule).
  if (!row || !available.some(b => Number(b.id) === Number(row.id))) {
    fail(404, 'branch not found', 'not_found');
  }
  return { branch: row, available };
}
async function publicBookingServices(tenant) {
  const tid = await tenantIdOf(tenant);
  const rows = (await query(`${bookingServiceSelect} WHERE s.tenant_id=$1 AND s.status='published' ORDER BY s.sort, s.id`, [tid])).rows;
  const branches = await listBranchesFor(tid, { publishedOnly: true });
  const settings = await rawBookingSettings(tid);
  const integration = await bookingIntegrationState(tid);
  return { items: rows.map(r => ({ ...presentBookingService(r),
      payment_configured: integration.tap.configured })),
    branches: branches.items,
    policy: { refund_deadline_hours: Number(settings.refund_deadline_hours),
      refund_percent: Number(settings.refund_percent),
      late_refund_percent: Number(settings.late_refund_percent),
      reminder_hours_before: Number(settings.reminder_hours_before),
      reminder_enabled: !!settings.reminder_enabled },
    payment_configured: integration.tap.configured,
    whatsapp_configured: integration.whatsapp.configured,
    mail_configured: integration.mail.configured };
}
async function listBookingServicesFor(tid) {
  const rows = (await query(`${bookingServiceSelect} WHERE s.tenant_id=$1 ORDER BY s.sort, s.id`, [tid])).rows;
  return { items: rows.map(presentBookingService) };
}
async function listBookingServices(actor) {
  requirePerm(actor, 'pricing.read');
  return listBookingServicesFor(await platformTenantId());
}
const hhmm = (v, dflt) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : dflt);
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
async function saveBookingServiceFor(tid, input = {}, label) {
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
  let paymentMode = PAYMENT_MODES.includes(input.payment_mode) ? input.payment_mode
    : (price > 0 ? 'full' : 'none');
  if (price <= 0) paymentMode = 'none';
  const depositPercent = Math.min(100, Math.max(1, parseInt(input.deposit_percent, 10) || 30));
  const depositAmount = input.deposit_amount === null || input.deposit_amount === undefined || input.deposit_amount === ''
    ? null : Math.max(0, money(input.deposit_amount));
  const holdAmount = input.hold_amount === null || input.hold_amount === undefined || input.hold_amount === ''
    ? null : Math.max(0, money(input.hold_amount));
  if (paymentMode === 'deposit' && depositAmount !== null && depositAmount <= 0) {
    fail(400, 'deposit_amount must be above zero');
  }
  if (paymentMode === 'card_hold' && holdAmount !== null && holdAmount <= 0) {
    fail(400, 'hold_amount must be above zero');
  }
  const branchIds = [...new Set((Array.isArray(input.branch_ids) ? input.branch_ids : [])
    .map(Number).filter(n => Number.isInteger(n) && n > 0))];
  if (branchIds.length) {
    const found = (await query('SELECT id FROM orbit_booking_branches WHERE tenant_id=$1 AND id = ANY($2::bigint[])',
      [tid, branchIds])).rows;
    if (found.length !== branchIds.length) fail(404, 'branch not found', 'not_found');
  }
  const wantedId = input.id == null ? null : (Number.isInteger(Number(input.id)) && Number(input.id) > 0 ? Number(input.id) : 0);
  if (input.id != null && !wantedId) fail(404, 'booking service not found', 'not_found');
  return tx(async (db) => {
    const before = wantedId
      ? (await db.query('SELECT * FROM orbit_booking_services WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [tid, wantedId])).rows[0]
      : (await db.query('SELECT * FROM orbit_booking_services WHERE tenant_id=$1 AND slug=$2 FOR UPDATE', [tid, slug])).rows[0];
    if (wantedId && !before) fail(404, 'booking service not found', 'not_found');
    const b = (await db.query(`INSERT INTO orbit_booking_services(tenant_id, slug, name_ar, name_en, description_ar, description_en,
        duration_min, slot_interval_min, buffer_min, capacity, working_days, start_time, end_time,
        blackout_dates, price_amount, vat_included, cancel_free_hours, status, sort, created_by,
        payment_mode, deposit_percent, deposit_amount, hold_amount)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
      ON CONFLICT (tenant_id, slug) DO UPDATE SET name_ar=$3, name_en=$4, description_ar=$5,
        description_en=$6, duration_min=$7, slot_interval_min=$8, buffer_min=$9, capacity=$10,
        working_days=$11, start_time=$12, end_time=$13, blackout_dates=$14, price_amount=$15,
        vat_included=$16, cancel_free_hours=$17, status=$18, sort=$19, payment_mode=$21,
        deposit_percent=$22, deposit_amount=$23, hold_amount=$24, updated_at=now()
      RETURNING *`,
    [tid, slug, nameAr, clean(input.name_en, 160), clean(input.description_ar, 4000), clean(input.description_en, 4000),
      duration, interval, buffer, capacity, JSON.stringify(days), start, end,
      JSON.stringify(blackouts), price, input.vat_included !== false,
      Math.max(0, parseInt(input.cancel_free_hours, 10) || 0), status,
      Number.isInteger(input.sort) ? input.sort : 0, label,
      paymentMode, depositPercent, depositAmount, holdAmount])).rows[0];
    if (before && Number(before.id) !== Number(b.id)) fail(404, 'booking service not found', 'not_found');
    if (input.branch_ids !== undefined) {
      await db.query('DELETE FROM orbit_booking_service_branches WHERE service_id=$1', [b.id]);
      for (const branchId of branchIds) {
        await db.query('INSERT INTO orbit_booking_service_branches(service_id, branch_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
          [b.id, branchId]);
      }
    }
    const full = (await db.query(`${bookingServiceSelect} WHERE s.id=$1`, [b.id])).rows[0];
    return presentBookingService(full);
  });
}
async function saveBookingService(actor, input = {}) {
  requirePerm(actor, 'pricing.write');
  const tid = await platformTenantId();
  const out = await saveBookingServiceFor(tid, input, actor.label);
  await audit({ query }, actor, 'orbit.booking_service_save',
    { entityType: 'orbit_booking_service', entityId: out.id, after: { slug: out.slug, status: out.status } })
    .catch(() => null);
  return out;
}
function riyadhToday() {
  return new Date(Date.now() + RIYADH_OFFSET_MIN * 60e3).toISOString().slice(0, 10);
}
/** Effective schedule: the branch's own days/hours/blackouts when a branch
 *  is chosen, else the service's (the pre-branch behaviour). */
function scheduleOf(svc, branch) {
  return branch ? { working_days: branch.working_days, start_time: String(branch.start_time).slice(0, 5),
      end_time: String(branch.end_time).slice(0, 5), blackout_dates: branch.blackout_dates }
    : { working_days: svc.working_days, start_time: String(svc.start_time).slice(0, 5),
      end_time: String(svc.end_time).slice(0, 5), blackout_dates: svc.blackout_dates };
}
function slotStarts(svc, dateStr, branch) {
  const sch = scheduleOf(svc, branch);
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  if (!(sch.working_days || []).includes(day)) return [];
  if ((sch.blackout_dates || []).includes(dateStr)) return [];
  const out = [];
  for (let t = toMin(sch.start_time); t + svc.duration_min <= toMin(sch.end_time); t += svc.slot_interval_min) {
    out.push(t);
  }
  return out;
}
const slotInstant = (dateStr, startMin) =>
  new Date(Date.parse(`${dateStr}T00:00:00Z`) + (startMin - RIYADH_OFFSET_MIN) * 60e3);
async function bookingServiceBySlug(slug, publishedOnly = true, tenant) {
  const tid = await tenantIdOf(tenant);
  const b = (await query(`${bookingServiceSelect} WHERE s.tenant_id=$1 AND s.slug=$2 ${publishedOnly ? "AND s.status='published'" : ''}`,
    [tid, String(slug || '')])).rows[0];
  if (!b) fail(404, 'booking service not found', 'not_found');
  return b;
}
/** Server-computed availability for one Riyadh date at one branch: every
 *  slot with its remaining capacity at that branch; full and past slots
 *  are returned disabled. Bookings at another branch never consume this
 *  branch's capacity; legacy branch-less bookings count everywhere. */
async function bookingSlots(slug, dateStr, tenant, branchRef) {
  const tid = await tenantIdOf(tenant);
  const svc = await bookingServiceBySlug(slug, true, { tenant_id: tid });
  const { branch, available } = await resolveBranch(tid, svc, branchRef);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '')) ? String(dateStr) : riyadhToday();
  const branches = available.map(presentBranch);
  if (available.length && !branch) {
    return { date, service: presentBookingService(svc), branches, branch: null,
      needs_branch: true, slots: [], closed: false };
  }
  if (date < riyadhToday()) return { date, service: presentBookingService(svc), branches,
    branch: branch ? presentBranch(branch) : null, slots: [], closed: true };
  const starts = slotStarts(svc, date, branch);
  const dayStart = slotInstant(date, 0); const dayEnd = slotInstant(date, 1440);
  const taken = starts.length ? (await query(`SELECT starts_at, ends_at FROM orbit_bookings
    WHERE service_id=$1 AND status='confirmed' AND starts_at < $3 AND ends_at > $2
      AND ($4::bigint IS NULL OR branch_id IS NULL OR branch_id=$4)`,
  [svc.id, dayStart, dayEnd, branch ? branch.id : null])).rows : [];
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
  return { date, service: presentBookingService(svc), branches,
    branch: branch ? presentBranch(branch) : null, slots, closed: starts.length === 0 };
}
/** Amount due now for a service, as a final SAR figure (VAT included in
 *  the figure): full price, the deposit (fixed or percent of the final
 *  price), or the card-hold amount (fixed or the final price). */
function dueForService(svc) {
  const price = money(svc.price_amount);
  const mode = price > 0 ? (svc.payment_mode || 'full') : 'none';
  const finalPrice = totalsFor([{ line_total: price }], !!svc.vat_included).total;
  if (mode === 'none') return { mode, due: 0, finalPrice };
  if (mode === 'deposit') {
    const due = svc.deposit_amount != null ? money(svc.deposit_amount)
      : money(finalPrice * (Number(svc.deposit_percent) || 30) / 100);
    return { mode, due: Math.min(due, finalPrice), finalPrice };
  }
  if (mode === 'card_hold') {
    return { mode, due: svc.hold_amount != null ? money(svc.hold_amount) : finalPrice, finalPrice };
  }
  return { mode: 'full', due: finalPrice, finalPrice };
}
/** Confirm a booking: inbox record + booking row, capacity re-counted
 *  atomically under an advisory lock per service+branch+slot. A deposit /
 *  full payment rides the order module + Tap charge; a card hold rides a
 *  Tap authorize. When the business's Tap is unconfigured the server
 *  refuses (503, Arabic) instead of confirming an unpaid promise. */
async function createBooking(input = {}, meta = {}, client = null) {
  const c = contactOf(input); requireContact(c);
  const tid = await tenantIdOf(meta);
  const svc = await bookingServiceBySlug(input.slug, true, { tenant_id: tid });
  const { branch, available } = await resolveBranch(tid, svc, input.branch_id ?? input.branch);
  if (available.length && !branch) {
    fail(400, 'اختر الفرع أولًا حتى تظهر مواعيد هذا الفرع وخدماته', 'branch_required');
  }
  const date = String(input.date || '');
  const time = hhmm(input.time, '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !time) fail(400, 'date and time are required');
  if (date < riyadhToday()) fail(400, 'that date has passed');
  if (!slotStarts(svc, date, branch).includes(toMin(time))) fail(400, 'that time is not an available slot', 'bad_slot');
  const start = slotInstant(date, toMin(time));
  if (start.getTime() <= Date.now()) fail(400, 'that time has passed', 'bad_slot');
  const end = new Date(start.getTime() + svc.duration_min * 60e3);
  const { mode, due, finalPrice } = dueForService(svc);
  if (mode !== 'none') {
    if (!(due > 0)) fail(400, 'مبلغ الدفع أو العربون أو حجز البطاقة غير مضبوط لهذه الخدمة', 'amount_not_configured');
    const integration = await bookingIntegrationState(tid);
    if (!integration.tap.configured) {
      fail(503, integration.tap.explanation_ar, 'payment_not_configured');
    }
  }
  const settings = await rawBookingSettings(tid);
  const policy = { refund_deadline_hours: Number(settings.refund_deadline_hours),
    refund_percent: Number(settings.refund_percent),
    late_refund_percent: Number(settings.late_refund_percent),
    reminder_hours_before: Number(settings.reminder_hours_before) };
  const reminderAt = settings.reminder_enabled
    ? new Date(Math.max(Date.now() + 60e3, start.getTime() - policy.reminder_hours_before * 3600e3))
    : null;
  const notes = clean(input.notes, 2000);
  const whenAr = `${date} الساعة ${time} (بتوقيت الرياض)${branch ? ` — فرع ${branch.name_ar}` : ''}`;
  const sub = await submitToInbox('orbit-booking',
    { ...c, interest: `حجز: ${svc.name_ar}`,
      message: [`موعد الحجز: ${svc.name_ar} — ${whenAr}، المدة ${svc.duration_min} دقيقة.`,
        mode === 'deposit' ? `العربون المستحق الآن: ${due} ر.س من إجمالي ${finalPrice} ر.س.`
          : mode === 'card_hold' ? `حجز بطاقة بمبلغ ${due} ر.س (تفويض فقط، لا خصم الآن).`
          : mode === 'full' ? `المبلغ المستحق: ${due} ر.س.` : null,
        notes].filter(Boolean).join('\n') },
    meta, `/booking/${svc.slug}`);
  const price = money(svc.price_amount);
  let booking;
  try {
    booking = await tx(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',
        [`orbit-booking:${svc.id}:${branch ? branch.id : 0}:${start.toISOString()}`]);
      const occupyEnd = new Date(end.getTime() + svc.buffer_min * 60e3);
      const used = Number((await db.query(`SELECT count(*) AS n FROM orbit_bookings
        WHERE service_id=$1 AND status='confirmed' AND starts_at < $3
          AND ends_at + ($4 || ' minutes')::interval > $2
          AND ($5::bigint IS NULL OR branch_id IS NULL OR branch_id=$5)`,
      [svc.id, start, occupyEnd, String(svc.buffer_min), branch ? branch.id : null])).rows[0].n);
      if (used >= svc.capacity) fail(409, 'this slot just filled up; please pick another time', 'slot_full');
      const b = (await db.query(`INSERT INTO orbit_bookings(tenant_id, submission_id, service_id, client_id,
          branch_id, starts_at, ends_at, customer_name, customer_email, customer_phone, notes,
          price_amount, payment_mode, due_amount, hold_amount, hold_status, policy_snapshot,
          reminder_status, reminder_scheduled_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [tid, sub.id, svc.id, client ? client.id : null, branch ? branch.id : null, start, end,
        c.name, c.email, c.phone, notes, price, mode, mode === 'card_hold' ? 0 : due,
        mode === 'card_hold' ? due : 0, mode === 'card_hold' ? 'pending' : 'none',
        JSON.stringify(policy), reminderAt ? 'scheduled' : 'none', reminderAt])).rows[0];
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
        VALUES ($1,'public:booking','order',$2,$3)`,
      [sub.id, `حجز مؤكد: ${svc.name_ar} — ${whenAr}.`,
        { booking_id: Number(b.id), branch_id: branch ? Number(branch.id) : null,
          starts_at: start.toISOString(), payment_mode: mode, due_amount: due }]);
      await emit(db, 'booking.created', { aggregateType: 'booking', aggregateId: b.id,
        payload: { booking_id: Number(b.id), submission_id: Number(sub.id), tenant_id: Number(tid),
          service_slug: svc.slug, branch_id: branch ? Number(branch.id) : null,
          starts_at: start.toISOString() },
        idempotencyKey: `booking.created:${b.id}` });
      return b;
    });
  } catch (e) {
    await query('DELETE FROM form_submissions WHERE id=$1', [sub.id]).catch(() => {});
    throw e;
  }
  let token = null; let paymentUrl = null; let paymentError = null; let total = 0;
  let bookingStatus = 'confirmed'; let holdStatus = mode === 'card_hold' ? 'pending' : 'none';
  if (mode !== 'none') {
    const labelAr = mode === 'deposit' ? 'عربون' : mode === 'card_hold' ? 'حجز بطاقة' : 'حجز';
    const lines = [{ product_id: null, addon_id: null, kind: 'product',
      name_ar: `${svc.name_ar} — ${labelAr} ${date} ${time}${branch ? ` (${branch.name_ar})` : ''}`,
      name_en: svc.name_en ? `${svc.name_en} — booking ${date} ${time}` : null,
      unit_price: due, qty: 1, line_total: due }];
    const totals = totalsFor(lines, true); // due is already the final figure
    total = totals.total;
    token = await tx((db) => insertOrder(db, sub.id, lines, totals,
      { requirements: notes, converted: false, actorLabel: 'public:booking', itemKind: 'booking', tenantId: tid,
        clientId: client ? client.id : null }));
    try {
      const out = mode === 'card_hold'
        ? await createAuthorize(sub.id, input.lang)
        : await createCharge(sub.id, input.lang);
      paymentUrl = out.payment_url || null;
      if (mode === 'card_hold') {
        holdStatus = out.hold_status || holdStatus;
        if (holdStatus === 'failed') {
          bookingStatus = 'cancelled'; paymentError = 'card_hold_failed';
        }
      }
    } catch (e) {
      paymentError = e.code === 'payment_not_configured' ? 'payment_not_configured' : 'payment_unavailable';
      if (mode === 'card_hold') {
        holdStatus = 'failed'; bookingStatus = 'cancelled';
        await query(`UPDATE orbit_bookings SET status='cancelled', hold_status='failed',
            reminder_status='cancelled', updated_at=now() WHERE id=$1`, [booking.id]).catch(() => {});
        await query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
          VALUES ($1,'system','payment',$2,$3)`,
        [sub.id, 'فشل إنشاء حجز البطاقة عند Tap، فأُلغي الحجز وتحرّرت سعة الموعد. لا مبلغ محجوز.',
          { booking_id: Number(booking.id), error: e.message }]).catch(() => {});
      }
    }
  }
  await recordReferral(tid, sub.id, input.ref || input.affiliate_code, mode === 'card_hold' ? 0 : total);
  const integration = await bookingIntegrationState(tid);
  return { ok: true, ref: sub.ref_code, booking_id: Number(booking.id), status: bookingStatus,
    service: presentBookingService(svc), branch: branch ? presentBranch(branch) : null,
    date, time, starts_at: start.toISOString(), ends_at: end.toISOString(),
    price_amount: price, total, due_amount: mode === 'card_hold' ? 0 : due,
    hold_amount: mode === 'card_hold' ? due : 0, hold_status: holdStatus,
    hold_status_label: HOLD_AR[holdStatus] || holdStatus,
    payment_mode: mode, payment_mode_label: PAYMENT_MODE_AR[mode],
    currency: 'SAR', payment_url: paymentUrl, payment_error: paymentError, token,
    policy, reminder: reminderAt
      ? (integration.whatsapp.configured ? 'whatsapp' : integration.mail.configured ? 'email' : 'panel')
      : 'none',
    reminder_scheduled_at: reminderAt ? reminderAt.toISOString() : null };
}
/** Tap authorize (card hold) for a booking order: hosted page, verified
 *  webhook re-read decides. A hold is not a payment and never marks the
 *  order paid. */
async function createAuthorize(submissionId, lang) {
  const row = (await query(`SELECT o.*, s.ref_code, s.data, b.id AS booking_id, b.starts_at, b.hold_amount
    FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
    LEFT JOIN orbit_bookings b ON b.submission_id=o.submission_id WHERE o.submission_id=$1`,
  [submissionId])).rows[0];
  if (!row) fail(404, 'order not found', 'not_found');
  const { TAP, mode, enabled, secret } = await tapState(await tenantRowById(row.tenant_id));
  if (!enabled || !secret) {
    fail(503, 'حجز البطاقة معطل لأن مفاتيح Tap الخاصة بالمنشأة غير مهيأة. أضف مفاتيحك من الإعدادات ثم الدفع.',
      'payment_not_configured');
  }
  const d = row.data || {};
  if (!d.email) fail(400, 'the customer needs an email address for a Tap card hold');
  const [first, ...rest] = String(d.name || 'Customer').trim().split(/\s+/);
  const phone = String(d.phone || '').replace(/\D/g, '');
  const sa = /^(?:966|0)?(5\d{8})$/.exec(phone);
  const amount = money(row.hold_amount || row.total);
  const hoursToStart = row.starts_at
    ? Math.ceil((new Date(row.starts_at).getTime() - Date.now()) / 3600e3) + 2 : 72;
  const body = { amount, currency: row.currency, threeDSecure: true, save_card: false,
    description: `NX Orbit card hold ${row.ref_code}`.slice(0, 200),
    customer: { first_name: first.slice(0, 60), last_name: rest.join(' ').slice(0, 60) || undefined, email: d.email,
      ...(sa ? { phone: { country_code: '966', number: sa[1] } } : {}) },
    source: { id: 'src_all' },
    auto: { type: 'VOID', time: Math.min(168, Math.max(1, hoursToStart)) },
    reference: { transaction: row.ref_code, order: row.ref_code },
    metadata: { orbit_ref: row.ref_code, hub: 'nx-orbit', kind: 'card_hold' },
    redirect: { url: `${siteUrl()}${lang === 'en' ? '/en' : ''}/thanks/${row.ref_code}` },
    post: { url: `${siteUrl()}/api/orbit/payments/webhooks/tap` } };
  const auth = await TAP.tapFetch(secret, 'POST', '/authorize', body);
  if (!auth.id) fail(502, 'Tap did not return an authorize id', 'gateway_error');
  const status = String(auth.status || 'INITIATED').toUpperCase();
  const failed = ['FAILED', 'DECLINED', 'CANCELLED', 'ABANDONED', 'VOID', 'TIMEDOUT', 'RESTRICTED', 'UNKNOWN'].includes(status);
  const holdStatus = failed ? 'failed' : status === 'AUTHORIZED'
    ? (mode === 'live' ? 'authorized' : 'test_authorized') : 'pending';
  const pay = (await query(`INSERT INTO orbit_order_payments(submission_id, provider, mode, kind,
      authorize_id, status, amount, currency, payment_url, last_payload, created_by)
    VALUES ($1,'tap',$2,'card_hold',$3,$4,$5,$6,$7,$8,'orbit') RETURNING *`,
  [submissionId, mode, auth.id, status, String(amount), row.currency,
    (auth.transaction && auth.transaction.url) || null, auth])).rows[0];
  await query(`UPDATE orbit_bookings SET hold_status=$2, updated_at=now() WHERE submission_id=$1`,
    [submissionId, holdStatus]);
  if (failed) {
    await query(`UPDATE orbit_bookings SET status='cancelled', reminder_status='cancelled',
      updated_at=now() WHERE submission_id=$1 AND status='confirmed'`, [submissionId]);
  }
  await query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
    VALUES ($1,'system','payment',$2,$3)`,
  [submissionId, failed ? 'رفض Tap حجز البطاقة، فأُلغي الحجز وتحرّرت سعة الموعد. لا مبلغ محجوز.'
      : mode === 'test' ? 'أُنشئ حجز بطاقة تجريبي عبر Tap (لا يحجز مبلغًا فعليًا).'
      : 'أُنشئ رابط حجز البطاقة عبر Tap وبانتظار إتمام العميل؛ الحجز تفويض فقط وليس خصمًا.',
    { authorize_id: auth.id, mode, amount, hold_status: holdStatus }]);
  return { payment_url: pay.payment_url, authorize_id: auth.id, mode, hold_status: holdStatus };
}
/** Apply the gateway's re-read authorize. Returns an outcome string. */
async function applyAuthorize(payRow, auth) {
  const status = String(auth.status || '').toUpperCase();
  await query('UPDATE orbit_order_payments SET status=$2, last_payload=$3, updated_at=now() WHERE id=$1',
    [payRow.id, status, auth]);
  const note = (body, data) => query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
    VALUES ($1,'webhook:tap','payment',$2,$3)`, [payRow.submission_id, body, data]);
  if (status === 'AUTHORIZED') {
    if (payRow.mode !== 'live') {
      await query(`UPDATE orbit_bookings SET hold_status='test_authorized', updated_at=now()
        WHERE submission_id=$1`, [payRow.submission_id]);
      await note('حجز بطاقة تجريبي عبر Tap سُجل فقط، ولم يحجز مبلغًا فعليًا.',
        { authorize_id: payRow.authorize_id, mode: 'test' });
      return 'test_authorized';
    }
    await query(`UPDATE orbit_bookings SET hold_status='authorized', updated_at=now()
      WHERE submission_id=$1 AND hold_status IN ('pending','failed')`, [payRow.submission_id]);
    await note(`تم حجز البطاقة عبر Tap (${payRow.authorize_id}) بمبلغ ${payRow.amount} ر.س؛ تفويض فقط ولم يُخصم شيء.`,
      { authorize_id: payRow.authorize_id, amount: Number(payRow.amount) });
    return 'authorized';
  }
  if (['FAILED', 'DECLINED', 'CANCELLED', 'ABANDONED', 'VOID', 'TIMEDOUT', 'RESTRICTED', 'UNKNOWN'].includes(status)) {
    const wasVoid = status === 'VOID';
    await query(`UPDATE orbit_bookings SET hold_status=$2, updated_at=now() WHERE submission_id=$1`,
      [payRow.submission_id, wasVoid ? 'voided' : 'failed']);
    if (!wasVoid) {
      await query(`UPDATE orbit_bookings SET status='cancelled', reminder_status='cancelled',
        updated_at=now() WHERE submission_id=$1 AND status='confirmed' AND paid_amount=0`,
      [payRow.submission_id]);
    }
    await note(wasVoid ? 'أُلغي حجز البطاقة عند Tap وحُرّر المبلغ المحجوز.'
        : `لم يكتمل حجز البطاقة عبر Tap (${status})، فأُلغي الحجز إن لم يكن مدفوعًا. لا مبلغ محجوز.`,
      { authorize_id: payRow.authorize_id, status });
    return wasVoid ? 'voided' : 'failed';
  }
  return 'status_' + status.toLowerCase();
}
const BOOKING_STATUSES = ['confirmed', 'cancelled', 'attended', 'no_show'];
const BOOKING_AR = { confirmed: 'مؤكد', cancelled: 'ملغي', attended: 'تم الحضور', no_show: 'لم يحضر' };
const bookingSelect = `SELECT b.*, s.ref_code, bs.name_ar AS service_ar, bs.name_en AS service_en,
    bs.capacity, bs.duration_min, br.name_ar AS branch_ar, br.name_en AS branch_en,
    br.slug AS branch_slug, o.total AS order_total, o.paid_at AS order_paid_at
  FROM orbit_bookings b JOIN orbit_booking_services bs ON bs.id=b.service_id
  LEFT JOIN orbit_booking_branches br ON br.id=b.branch_id
  LEFT JOIN form_submissions s ON s.id=b.submission_id
  LEFT JOIN orbit_orders o ON o.submission_id=b.submission_id`;
const presentBooking = (r) => ({ id: Number(r.id), ref: r.ref_code,
  service_id: Number(r.service_id), service_ar: r.service_ar, service_en: r.service_en,
  branch_id: r.branch_id ? Number(r.branch_id) : null, branch_ar: r.branch_ar || null,
  branch_en: r.branch_en || null, branch_slug: r.branch_slug || null,
  starts_at: r.starts_at, ends_at: r.ends_at, status: r.status,
  status_label: BOOKING_AR[r.status] || r.status, customer_name: r.customer_name,
  customer_email: r.customer_email, customer_phone: r.customer_phone, notes: r.notes,
  price_amount: Number(r.price_amount), payment_mode: r.payment_mode || 'none',
  payment_mode_label: PAYMENT_MODE_AR[r.payment_mode] || r.payment_mode,
  due_amount: Number(r.due_amount || 0), paid_amount: Number(r.paid_amount || 0),
  hold_amount: Number(r.hold_amount || 0), hold_status: r.hold_status || 'none',
  hold_status_label: HOLD_AR[r.hold_status] || r.hold_status,
  refund_amount: Number(r.refund_amount || 0), refund_status: r.refund_status || 'none',
  refund_status_label: REFUND_AR[r.refund_status] || r.refund_status,
  refund_reason: r.refund_reason || null, policy_snapshot: r.policy_snapshot || null,
  reminder_status: r.reminder_status || 'none',
  reminder_status_label: REMINDER_AR[r.reminder_status] || r.reminder_status,
  reminder_channel: r.reminder_channel || null,
  reminder_scheduled_at: r.reminder_scheduled_at, reminder_sent_at: r.reminder_sent_at,
  reminder_error: r.reminder_error || null,
  submission_id: r.submission_id ? Number(r.submission_id) : null });
async function listBookingsFor(tid, f = {}) {
  const args = [tid]; const where = ['b.tenant_id=$1'];
  if (BOOKING_STATUSES.includes(f.status)) { args.push(f.status); where.push(`b.status=$${args.length}`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(f.date || ''))) {
    args.push(slotInstant(f.date, 0), slotInstant(f.date, 1440));
    where.push(`b.starts_at >= $${args.length - 1} AND b.starts_at < $${args.length}`);
  }
  const branchId = Number(f.branch_id);
  if (Number.isInteger(branchId) && branchId > 0) {
    const br = (await query('SELECT id FROM orbit_booking_branches WHERE tenant_id=$1 AND id=$2',
      [tid, branchId])).rows[0];
    if (!br) fail(404, 'branch not found', 'not_found');
    args.push(branchId); where.push(`b.branch_id=$${args.length}`);
  }
  const rows = (await query(`${bookingSelect} WHERE ${where.join(' AND ')}
    ORDER BY b.starts_at DESC LIMIT 200`, args)).rows;
  return { items: rows.map(presentBooking) };
}
async function listBookings(actor, f = {}) {
  requirePerm(actor, 'leads.read');
  return listBookingsFor(await platformTenantId(), f);
}
async function bookingRowFor(tid, id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) fail(404, 'booking not found', 'not_found');
  const row = (await query(`${bookingSelect} WHERE b.tenant_id=$1 AND b.id=$2`, [tid, n])).rows[0];
  if (!row) fail(404, 'booking not found', 'not_found');
  return row;
}
async function bookingDetailFor(tid, id) {
  return { ok: true, item: presentBooking(await bookingRowFor(tid, id)) };
}
/** Whole booking page payload, identical shape for admin and tenant:
 *  services, branches, bookings, policy/settings and integration state. */
async function bookingPageFor(tid, f = {}) {
  const [services, branches, bookings, settings] = await Promise.all([
    listBookingServicesFor(tid), listBranchesFor(tid), listBookingsFor(tid, f),
    bookingSettingsFor(tid)]);
  return { ok: true, services: services.items, branches: branches.items,
    bookings: bookings.items, settings, integration: settings.integration };
}
async function tapForBooking(booking, actionAr) {
  const { TAP, mode, enabled, secret } = await tapState(await tenantRowById(booking.tenant_id));
  if (!enabled || !secret) {
    fail(503, `${actionAr} معطل لأن مفاتيح Tap الخاصة بالمنشأة غير مهيأة. أضف مفاتيحك من الإعدادات ثم الدفع، ولا تُستخدم مفاتيح المنصة لعملاء المنشأة.`,
      'payment_not_configured');
  }
  return { TAP, mode, secret };
}
/** Capture a held card (full or partial) through the business's Tap. */
async function captureHoldFor(tid, id, input = {}, label) {
  const booking = await bookingRowFor(tid, id);
  if (booking.hold_status !== 'authorized') {
    fail(409, `لا يمكن التحصيل: حالة حجز البطاقة «${HOLD_AR[booking.hold_status] || booking.hold_status}»`, 'hold_not_authorized');
  }
  const { TAP, mode, secret } = await tapForBooking(booking, 'تحصيل حجز البطاقة');
  const auth = (await query(`SELECT * FROM orbit_order_payments
    WHERE submission_id=$1 AND kind='card_hold' AND status='AUTHORIZED' ORDER BY id DESC LIMIT 1`,
  [booking.submission_id])).rows[0];
  if (!auth) fail(409, 'لا يوجد تفويض بطاقة سارٍ لهذا الحجز', 'hold_not_authorized');
  const amount = input.amount === undefined || input.amount === null || input.amount === ''
    ? Number(booking.hold_amount) : money(input.amount);
  if (!(amount > 0) || amount > Number(booking.hold_amount)) {
    fail(400, `مبلغ التحصيل يجب أن يكون بين ٠٫٠١ و${booking.hold_amount} ر.س`);
  }
  const customerId = auth.last_payload && auth.last_payload.customer && auth.last_payload.customer.id;
  const [first, ...rest] = String(booking.customer_name || 'Customer').trim().split(/\s+/);
  const ch = await TAP.tapFetch(secret, 'POST', '/charges', {
    amount, currency: 'SAR', threeDSecure: false, save_card: false,
    description: `NX Orbit booking capture ${booking.ref_code || booking.id}`.slice(0, 200),
    customer: customerId ? { id: customerId }
      : { first_name: first.slice(0, 60), last_name: rest.join(' ').slice(0, 60) || undefined,
          email: booking.customer_email },
    source: { id: auth.authorize_id },
    reference: { transaction: booking.ref_code || String(booking.id), order: booking.ref_code || String(booking.id) },
    metadata: { orbit_ref: booking.ref_code || '', hub: 'nx-orbit', kind: 'card_hold_capture' },
    post: { url: `${siteUrl()}/api/orbit/payments/webhooks/tap` } });
  const status = String(ch.status || '').toUpperCase();
  await query(`INSERT INTO orbit_order_payments(submission_id, provider, mode, kind, charge_id,
      authorize_id, status, amount, currency, payment_url, last_payload, created_by)
    VALUES ($1,'tap',$2,'capture',$3,$4,$5,$6,'SAR',$7,$8,$9)`,
  [booking.submission_id, mode, ch.id || null, auth.authorize_id, status || 'INITIATED',
    String(amount), (ch.transaction && ch.transaction.url) || null, ch, label]);
  const captured = status === 'CAPTURED' && mode === 'live';
  if (captured) {
    await tx(async (db) => {
      await db.query(`UPDATE orbit_bookings SET paid_amount=paid_amount+$2,
          hold_status='captured', updated_at=now() WHERE id=$1`, [booking.id, amount]);
      await db.query(`UPDATE orbit_orders SET paid_at=COALESCE(paid_at, now()),
          fulfillment_status=CASE WHEN fulfillment_status='awaiting_payment' THEN 'in_progress'
            ELSE fulfillment_status END, updated_at=now() WHERE submission_id=$1`,
      [booking.submission_id]);
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
        VALUES ($1,$2,'payment',$3,$4)`,
      [booking.submission_id, label, `حُصّل ${amount} ر.س من حجز البطاقة عبر Tap (${ch.id}).`,
        { charge_id: ch.id, authorize_id: auth.authorize_id, amount }]);
    });
  }
  return { ok: true, captured, status, amount,
    message_ar: captured ? `تم تحصيل ${amount} ر.س من البطاقة المحجوزة.`
      : `لم يؤكد Tap التحصيل بعد (الحالة ${status || 'غير معروفة'})، فلا مبلغ مدفوعًا مسجلًا.`,
    item: presentBooking(await bookingRowFor(tid, id)) };
}
/** Release a held card without charging it. */
async function voidHoldFor(tid, id, label) {
  const booking = await bookingRowFor(tid, id);
  if (!['authorized', 'pending'].includes(booking.hold_status)) {
    fail(409, `لا يمكن إلغاء الحجز: حالة حجز البطاقة «${HOLD_AR[booking.hold_status] || booking.hold_status}»`, 'hold_not_authorized');
  }
  const { TAP, secret } = await tapForBooking(booking, 'إلغاء حجز البطاقة');
  const auth = (await query(`SELECT * FROM orbit_order_payments
    WHERE submission_id=$1 AND kind='card_hold' ORDER BY id DESC LIMIT 1`,
  [booking.submission_id])).rows[0];
  if (!auth) fail(409, 'لا يوجد تفويض بطاقة لهذا الحجز', 'hold_not_authorized');
  const out = await TAP.tapFetch(secret, 'POST',
    `/authorize/${encodeURIComponent(auth.authorize_id)}/void`, {});
  const status = String(out.status || '').toUpperCase();
  await query(`UPDATE orbit_order_payments SET status=$2, last_payload=$3, updated_at=now() WHERE id=$1`,
    [auth.id, status || auth.status, out]);
  const voided = status === 'VOID';
  if (voided) {
    await query(`UPDATE orbit_bookings SET hold_status='voided', updated_at=now() WHERE id=$1`, [booking.id]);
    if (booking.submission_id) {
      await query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
        VALUES ($1,$2,'payment',$3,$4)`,
      [booking.submission_id, label, 'أُلغي حجز البطاقة عند Tap وحُرّر المبلغ المحجوز دون خصم.',
        { authorize_id: auth.authorize_id }]);
    }
  }
  return { ok: true, voided, status,
    message_ar: voided ? 'حُرّر مبلغ حجز البطاقة دون خصم.'
      : `لم يؤكد Tap إلغاء الحجز بعد (الحالة ${status || 'غير معروفة'}).`,
    item: presentBooking(await bookingRowFor(tid, id)) };
}
/** Policy refund for a cancelled booking. Inside the deadline the policy
 *  percent of what was actually paid comes back through Tap; outside it
 *  the late percent applies (0 = no automatic refund, reason shown).
 *  Nothing is claimed unless Tap accepted the refund. */
async function refundBookingFor(tid, id, label, opts = {}) {
  const booking = await bookingRowFor(tid, id);
  const policy = booking.policy_snapshot || { refund_deadline_hours: 24,
    refund_percent: 100, late_refund_percent: 0 };
  const now = opts.now ? new Date(opts.now) : new Date();
  const hoursUntil = (new Date(booking.starts_at).getTime() - now.getTime()) / 3600e3;
  const inside = hoursUntil >= Number(policy.refund_deadline_hours);
  const percent = inside ? Number(policy.refund_percent) : Number(policy.late_refund_percent);
  const paid = Number(booking.paid_amount || 0);
  const already = Number(booking.refund_amount || 0);
  const target = money(paid * percent / 100);
  const amount = money(target - already);
  const reasonAr = inside
    ? `الإلغاء قبل الموعد بـ${Math.floor(hoursUntil)} ساعة، داخل مهلة السياسة (${policy.refund_deadline_hours} ساعة) فيُسترد ${percent}٪ مما دُفع.`
    : `الإلغاء قبل الموعد بـ${Math.max(0, Math.floor(hoursUntil))} ساعة، خارج مهلة السياسة (${policy.refund_deadline_hours} ساعة) فالنسبة المستردة ${percent}٪.`;
  if (paid <= 0 || amount <= 0) {
    const why = paid <= 0 ? 'لا مبلغ مدفوعًا لهذا الحجز، فلا شيء يُسترد.' : reasonAr;
    await query(`UPDATE orbit_bookings SET refund_status='not_eligible', refund_reason=$2,
      updated_at=now() WHERE id=$1`, [booking.id, why]);
    if (booking.submission_id) {
      await query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
        VALUES ($1,$2,'payment',$3,$4)`,
      [booking.submission_id, label, `لا استرداد تلقائي: ${why}`,
        { booking_id: Number(booking.id), percent, paid }]).catch(() => {});
    }
    return { ok: true, refunded: false, amount: 0, percent, inside_policy: inside,
      refund_status: 'not_eligible', message_ar: why,
      item: presentBooking(await bookingRowFor(tid, id)) };
  }
  let tap;
  try {
    tap = await tapForBooking(booking, 'الاسترداد');
  } catch (e) {
    await query(`UPDATE orbit_bookings SET refund_status='failed_not_configured',
      refund_reason=$2, updated_at=now() WHERE id=$1`, [booking.id, e.message]);
    if (opts.manual) throw e;
    return { ok: true, refunded: false, amount: 0, percent, inside_policy: inside,
      refund_status: 'failed_not_configured', message_ar: e.message,
      item: presentBooking(await bookingRowFor(tid, id)) };
  }
  const charge = (await query(`SELECT * FROM orbit_order_payments
    WHERE submission_id=$1 AND kind IN ('charge','capture') AND status='CAPTURED' AND mode='live'
      AND charge_id IS NOT NULL ORDER BY id DESC LIMIT 1`, [booking.submission_id])).rows[0];
  if (!charge) {
    const why = 'لا عملية دفع مؤكدة عند Tap لهذا الحجز، فلا استرداد يُدّعى.';
    await query(`UPDATE orbit_bookings SET refund_status='not_eligible', refund_reason=$2,
      updated_at=now() WHERE id=$1`, [booking.id, why]);
    return { ok: true, refunded: false, amount: 0, percent, inside_policy: inside,
      refund_status: 'not_eligible', message_ar: why,
      item: presentBooking(await bookingRowFor(tid, id)) };
  }
  let refund;
  try {
    refund = await tap.TAP.tapFetch(tap.secret, 'POST', '/refunds', {
      charge_id: charge.charge_id, amount, currency: 'SAR',
      reason: 'requested_by_customer',
      description: `NX Orbit booking refund ${booking.ref_code || booking.id}`.slice(0, 200),
      reference: { transaction: booking.ref_code || String(booking.id),
        order: booking.ref_code || String(booking.id) },
      metadata: { orbit_ref: booking.ref_code || '', hub: 'nx-orbit', kind: 'booking_refund' } });
  } catch (e) {
    await query(`UPDATE orbit_bookings SET refund_status='failed', refund_reason=$2,
      updated_at=now() WHERE id=$1`, [booking.id, `رفض Tap الاسترداد: ${e.message}`]);
    if (opts.manual) throw e;
    return { ok: true, refunded: false, amount: 0, percent, inside_policy: inside,
      refund_status: 'failed', message_ar: `رفض Tap الاسترداد: ${e.message}`,
      item: presentBooking(await bookingRowFor(tid, id)) };
  }
  const status = String(refund.status || '').toUpperCase();
  const accepted = ['REFUNDED', 'ACCEPTED', 'PENDING', 'IN_PROGRESS'].includes(status);
  await query(`INSERT INTO orbit_order_payments(submission_id, provider, mode, kind, charge_id,
      refund_id, status, amount, currency, last_payload, created_by)
    VALUES ($1,'tap',$2,'refund',$3,$4,$5,$6,'SAR',$7,$8)`,
  [booking.submission_id, tap.mode, null, refund.id || null,
    status || 'UNKNOWN', String(amount),
    { ...refund, original_charge_id: charge.charge_id }, label]);
  const refundStatus = status === 'REFUNDED' ? 'refunded' : accepted ? 'refund_pending' : 'failed';
  await query(`UPDATE orbit_bookings SET refund_status=$2, refund_reason=$3,
      refund_amount=CASE WHEN $4 THEN refund_amount+$5 ELSE refund_amount END, updated_at=now()
    WHERE id=$1`,
  [booking.id, refundStatus, reasonAr, accepted, amount]);
  if (booking.submission_id) {
    await query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
      VALUES ($1,$2,'payment',$3,$4)`,
    [booking.submission_id, label,
      refundStatus === 'refunded' ? `استُرد ${amount} ر.س عبر Tap حسب سياسة الإلغاء. ${reasonAr}`
        : refundStatus === 'refund_pending' ? `قبل Tap طلب استرداد ${amount} ر.س وهو قيد التنفيذ. ${reasonAr}`
        : `لم يقبل Tap الاسترداد (الحالة ${status || 'غير معروفة'})، فلا استرداد مدّعى.`,
      { refund_id: refund.id || null, charge_id: charge.charge_id, amount, percent }]);
  }
  return { ok: true, refunded: refundStatus === 'refunded', accepted, amount, percent,
    inside_policy: inside, refund_status: refundStatus,
    message_ar: refundStatus === 'refunded' ? `تم استرداد ${amount} ر.س. ${reasonAr}`
      : refundStatus === 'refund_pending' ? `الاسترداد ${amount} ر.س قيد التنفيذ عند Tap. ${reasonAr}`
      : `لم يقبل Tap الاسترداد، فلا مبلغ مستردًا. ${reasonAr}`,
    item: presentBooking(await bookingRowFor(tid, id)) };
}
async function updateBookingStatusFor(tid, id, status, label, opts = {}) {
  if (!BOOKING_STATUSES.includes(status)) fail(400, `status must be one of ${BOOKING_STATUSES.join(', ')}`);
  const booking = await bookingRowFor(tid, id);
  await tx(async (db) => {
    await db.query(`UPDATE orbit_bookings SET status=$2,
        reminder_status=CASE WHEN $2='cancelled' AND reminder_status='scheduled'
          THEN 'cancelled' ELSE reminder_status END, updated_at=now() WHERE id=$1`,
    [booking.id, status]);
    if (booking.submission_id) {
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
        VALUES ($1,$2,'order',$3,$4)`,
      [booking.submission_id, label,
        `حالة الحجز: ${BOOKING_AR[status]}${status === 'cancelled' ? ' — تحرّرت سعة الموعد.' : ''}`,
        { booking_id: Number(booking.id), from: booking.status, to: status }]);
    }
  });
  let moneyOutcome = null;
  if (status === 'cancelled' && booking.status !== 'cancelled') {
    // A held card is released; a paid deposit/full payment is refunded
    // automatically by the policy snapshot taken at booking time.
    if (['authorized', 'pending'].includes(booking.hold_status)) {
      moneyOutcome = await voidHoldFor(tid, id, label)
        .catch(e => ({ ok: true, voided: false, message_ar: e.message }));
    } else if (Number(booking.paid_amount) > 0 || booking.payment_mode !== 'none') {
      moneyOutcome = await refundBookingFor(tid, id, label, opts)
        .catch(e => ({ ok: true, refunded: false, message_ar: e.message }));
    }
  }
  return { ok: true, id: Number(booking.id), status, status_label: BOOKING_AR[status],
    money: moneyOutcome, message_ar: moneyOutcome ? moneyOutcome.message_ar : null,
    item: presentBooking(await bookingRowFor(tid, id)) };
}
async function updateBookingStatus(actor, id, status) {
  requirePerm(actor, 'leads.write');
  const tid = await platformTenantId();
  const out = await updateBookingStatusFor(tid, id, status, actor.label);
  await audit({ query }, actor, 'orbit.booking_status',
    { entityType: 'orbit_booking', entityId: id, after: { status } }).catch(() => null);
  return out;
}
// ---------- WhatsApp / email / panel reminders ----------
const whatsappApiBase = () => (process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com/v21.0').replace(/\/$/, '');
async function sendWhatsappReminder(settings, booking) {
  const { open } = require('../../core/secrets');
  const token = open(settings.whatsapp_token_sealed);
  const to = String(booking.customer_phone || '').replace(/\D/g, '').replace(/^0/, '966');
  const when = new Date(booking.starts_at).toLocaleString('ar-SA-u-nu-latn',
    { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' });
  const params = [booking.customer_name, booking.service_ar,
    booking.branch_ar || '', when].map(text => ({ type: 'text', text: String(text || '-') }));
  const r = await fetch(`${whatsappApiBase()}/${encodeURIComponent(settings.whatsapp_phone_number_id)}/messages`, {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to,
      type: 'template',
      template: { name: settings.whatsapp_template,
        language: { code: settings.whatsapp_language || 'ar' },
        components: [{ type: 'body', parameters: params }] } }) });
  let j = {}; try { j = await r.json(); } catch (_) {}
  if (!r.ok) {
    const msg = (j.error && (j.error.message || j.error.code)) || `HTTP ${r.status}`;
    throw new Error(`WhatsApp: ${msg}`);
  }
  const messageId = j.messages && j.messages[0] && j.messages[0].id;
  if (!messageId) throw new Error('WhatsApp did not return a message id');
  return { message_id: String(messageId) };
}
async function panelReminderNotice(booking, body) {
  const platformId = await platformTenantId();
  const title = 'تذكير حجز قادم';
  const link = Number(booking.tenant_id) === Number(platformId) ? '#/orbit-booking' : '#/bookings';
  if (Number(booking.tenant_id) === Number(platformId)) {
    const users = await query(`SELECT id FROM users WHERE status='active' LIMIT 20`)
      .then(r => r.rows).catch(() => []);
    for (const u of users) {
      await query(`INSERT INTO notifications(user_id, type, title, body, link)
        VALUES ($1,'booking.reminder',$2,$3,$4)`, [u.id, title, body, link]).catch(() => {});
    }
  } else {
    const users = await query(`SELECT id FROM saas_tenant_users
      WHERE tenant_id=$1 AND role IN ('owner','admin') LIMIT 20`, [booking.tenant_id])
      .then(r => r.rows).catch(() => []);
    for (const u of users) {
      await query(`INSERT INTO notifications(tenant_id, tenant_user_id, type, title, body, link)
        VALUES ($1,$2,'booking.reminder',$3,$4,$5)`,
      [booking.tenant_id, u.id, title, body, link]).catch(() => {});
    }
  }
}
/** Send one due reminder: WhatsApp on the business's own integration when
 *  configured; otherwise the existing email sender; a panel notice always
 *  lands for the business. The stored status says exactly what happened —
 *  a panel-only notice is never claimed as a customer reminder. */
async function sendBookingReminder(booking) {
  const settings = await rawBookingSettings(booking.tenant_id);
  const when = new Date(booking.starts_at).toLocaleString('ar-SA-u-nu-latn',
    { timeZone: 'Asia/Riyadh', dateStyle: 'full', timeStyle: 'short' });
  const text = `تذكير بموعدك: ${booking.service_ar}${booking.branch_ar ? ` — فرع ${booking.branch_ar}` : ''}، ${when} بتوقيت الرياض.`;
  let channel = null; let messageId = null; let error = null;
  if (whatsappConfiguredOf(settings)) {
    try {
      messageId = (await sendWhatsappReminder(settings, booking)).message_id;
      channel = 'whatsapp';
    } catch (e) { error = e.message; }
  } else {
    error = 'واتساب المنشأة غير مهيأ';
  }
  if (!channel) {
    try {
      const mailer = require('../../services/mailer');
      const r = await mailer.send({ to: booking.customer_email,
        subject: `تذكير بموعدك — ${booking.service_ar}`, text,
        html: `<p dir="rtl" style="font-family:sans-serif">${text}</p>` });
      if (r && r.ok) channel = 'email';
      else error = `${error}؛ البريد ${r && r.skipped ? 'غير مهيأ' : 'فشل'}`;
    } catch (e) { error = `${error}؛ البريد فشل: ${e.message}`; }
  }
  await panelReminderNotice(booking,
    `${text} العميل: ${booking.customer_name} (${booking.customer_phone}).` +
    (channel ? ` أُرسل التذكير للعميل عبر ${channel === 'whatsapp' ? 'واتساب' : 'البريد'}.`
      : ` لم يُرسل تذكير للعميل: ${error}.`));
  const status = channel ? 'sent'
    : /غير مهيأ/.test(error || '') ? 'skipped_not_configured' : 'failed';
  await query(`UPDATE orbit_bookings SET reminder_status=$2, reminder_channel=$3,
      reminder_sent_at=CASE WHEN $2='sent' THEN now() ELSE reminder_sent_at END,
      reminder_error=$4, whatsapp_message_id=COALESCE($5, whatsapp_message_id), updated_at=now()
    WHERE id=$1`,
  [booking.id, status, channel, channel ? null : error, messageId]);
  if (booking.submission_id) {
    await query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data)
      VALUES ($1,'system','reminder',$2,$3)`,
    [booking.submission_id,
      channel === 'whatsapp' ? 'أُرسل تذكير الحجز للعميل عبر واتساب المنشأة.'
        : channel === 'email' ? 'أُرسل تذكير الحجز للعميل بالبريد (واتساب المنشأة غير مهيأ أو فشل).'
        : `لم يُرسل تذكير للعميل: ${error}. وصل تنبيه داخل اللوحة فقط.`,
      { booking_id: Number(booking.id), channel, whatsapp_message_id: messageId, error }])
      .catch(() => {});
  }
  return { booking_id: Number(booking.id), status, channel, error: channel ? null : error };
}
/** Scheduler tick: claim due scheduled reminders atomically, then send. */
async function processDueBookingReminders(limit = 50) {
  const rows = (await query(`UPDATE orbit_bookings SET reminder_status='sending', updated_at=now()
      WHERE id IN (SELECT id FROM orbit_bookings
        WHERE reminder_status='scheduled' AND reminder_scheduled_at <= now()
          AND status='confirmed' AND starts_at > now()
        ORDER BY reminder_scheduled_at LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING id`, [limit])).rows;
  const out = [];
  for (const r of rows) {
    const booking = (await query(`${bookingSelect} WHERE b.id=$1`, [r.id])).rows[0];
    if (booking) out.push(await sendBookingReminder(booking));
  }
  return out;
}
async function remindBookingNowFor(tid, id, label) {
  const booking = await bookingRowFor(tid, id);
  if (booking.status !== 'confirmed') fail(409, 'التذكير للحجوزات المؤكدة فقط', 'conflict');
  const out = await sendBookingReminder(booking);
  return { ok: true, ...out, item: presentBooking(await bookingRowFor(tid, id)) };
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
  PAYMENT_MODES, PAYMENT_MODE_AR, HOLD_AR, REFUND_AR, REMINDER_AR,
  listBranchesFor, saveBranchFor, bookingSettingsFor, saveBookingSettingsFor,
  bookingIntegrationState, listBookingServicesFor, saveBookingServiceFor,
  listBookingsFor, bookingDetailFor, bookingPageFor, updateBookingStatusFor,
  captureHoldFor, voidHoldFor, refundBookingFor, remindBookingNowFor,
  createAuthorize, applyAuthorize, processDueBookingReminders, dueForService,
  inquiry, checkout, subscribe, createCharge, applyCharge, orderByToken, payWithToken, convertInquiry, newPaymentLink,
  updateOrder, orderBundle, orderSummaries, totalsFor, siteUrl, blogUrl,
  // shared with the tenant requests panel (same convert/link/fulfilment core)
  buildLines, insertOrder, decrementStock, activateSubscription, newToken, hashToken,
  tenantBlog, tenantBlogArticle, recordVisit, recordReferral, tapState };
