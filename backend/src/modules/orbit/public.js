'use strict';
/* NX Orbit public storefront API + frontend serving.
 * API: /api/orbit/* (catalogue, inquiry, checkout, customer order link).
 * Webhook: POST /api/orbit/payments/webhooks/tap — signature verified with
 * the Tap secret, then the charge is re-read from Tap; that answer counts.
 * Frontend: static files from ../../../../frontend, index.html for the
 * storefront routes (Arabic first, /en/ mirror). The dashboard stays /admin. */
const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { query } = require('../../db/pool');
const config = require('../../config');
const O = require('./service');
const SAAS = require('../saas/service');
// Tenant resolution for the storefront: ?tenant=slug wins, then the Host
// header ({slug}.orbit.nx.sa or a custom domain), else the platform tenant
// (previous behaviour). A suspended tenant storefront answers 403.
const tenantOf = (req) => SAAS.resolvePublicTenant(
  { slug: req.query && req.query.tenant, host: req.get('host') });
const tenantMeta = async (req) => {
  const tenant = await tenantOf(req);
  return { tenant, meta: { ...meta(req), tenant_id: tenant.id } };
};
// Storefront client accounts are tenant-scoped: a session only links into
// orders of the store it registered with.
const clientFor = async (req, tenant) => {
  const client = await clientOf(req);
  if (!client) return null;
  return Number(client.tenant_id) === Number(tenant.id) ? client : null;
};
const CLIENT_COOKIE = 'nx_orbit_client';

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const meta = (req) => ({ ip: req.ip, ua: req.get('user-agent'), acceptLanguage: req.get('accept-language'),
  query: req.query, referrer: req.get('referer'), ownHost: req.get('host') });

router.use(require('cookie-parser')());
const clientOf = async (req) => O.clientBySession(req.cookies && req.cookies[CLIENT_COOKIE]).catch(() => null);
const setClientCookie = (res, token) => res.cookie(CLIENT_COOKIE, token,
  { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, path: '/', maxAge: 30 * 24 * 3600e3 });

router.get('/api/orbit/config', wrap(async (req, res) =>
  res.json(await O.publicConfig(await tenantOf(req), req.query.design_preview))));
router.get('/api/orbit/catalog', wrap(async (req, res) =>
  res.json(await O.catalog(await tenantOf(req)))));
router.get('/api/orbit/products/:slug', wrap(async (req, res) =>
  res.json(await O.productBySlug(req.params.slug, { tenant: await tenantOf(req) }))));
router.get('/api/orbit/plans', wrap(async (req, res) =>
  res.json(await O.publicPlans(await tenantOf(req)))));
router.get('/api/orbit/booking-services', wrap(async (req, res) =>
  res.json(await O.publicBookingServices(await tenantOf(req)))));
router.get('/api/orbit/booking-services/:slug/slots', wrap(async (req, res) =>
  res.json(await O.bookingSlots(req.params.slug, req.query.date, await tenantOf(req)))));
// Tenant blog, served on the tenant storefront (orbit.nx.sa/{username}/blog).
router.get('/api/orbit/blog', wrap(async (req, res) =>
  res.json(await O.tenantBlog(await tenantOf(req)))));
router.get('/api/orbit/blog/:slug', wrap(async (req, res) =>
  res.json(await O.tenantBlogArticle(await tenantOf(req), req.params.slug, req.query.preview_token))));
// First-party visit beacon for tenant statistics (no fingerprinting).
router.post('/api/orbit/visit', rateLimit({ windowMs: 60 * 1000, max: 120 }),
  express.json({ limit: '8kb' }), wrap(async (req, res) => {
    const { tenant, meta: m } = await tenantMeta(req);
    res.json(await O.recordVisit(tenant, req.body || {}, m));
  }));

const postLimit = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
router.post('/api/orbit/inquiries', postLimit, express.json({ limit: '32kb' }),
  wrap(async (req, res) => { const { meta: m } = await tenantMeta(req);
    res.status(201).json(await O.inquiry(req.body || {}, m)); }));
// Tenant custom forms (forms parity): the tenant's own form page at
// /{username}/forms/{key}. Definition + submission resolve inside the
// resolved tenant only; another tenant's slug, a platform form and an
// archived form all answer 404. Submissions land as request + lead in
// that business only.
router.get('/api/orbit/forms/:key', wrap(async (req, res) => {
  const tenant = await tenantOf(req);
  const { item } = await require('../saas/forms-panel')
    .publicForm(tenant, req.params.key);
  res.json({ ok: true, item });
}));
router.post('/api/orbit/forms/:key/submissions', postLimit,
  express.json({ limit: '32kb' }), wrap(async (req, res) => {
    const { tenant, meta: m } = await tenantMeta(req);
    const b = req.body || {};
    res.status(201).json(await require('../saas/forms-panel')
      .submitPublicForm(tenant, req.params.key, b,
        { ...m, ref: b.ref || b.affiliate_code || null,
          idempotencyKey: req.get('idempotency-key') || null }));
  }));
router.post('/api/orbit/checkout', postLimit, express.json({ limit: '32kb' }),
  wrap(async (req, res) => { const { tenant, meta: m } = await tenantMeta(req);
    res.status(201).json(await O.checkout(req.body || {}, m, await clientFor(req, tenant))); }));
router.post('/api/orbit/subscribe', postLimit, express.json({ limit: '32kb' }),
  wrap(async (req, res) => { const { tenant, meta: m } = await tenantMeta(req);
    res.status(201).json(await O.subscribe(req.body || {}, m, await clientFor(req, tenant))); }));
router.post('/api/orbit/bookings', postLimit, express.json({ limit: '32kb' }),
  wrap(async (req, res) => { const { tenant, meta: m } = await tenantMeta(req);
    res.status(201).json(await O.createBooking(req.body || {}, m, await clientFor(req, tenant))); }));

// Client accounts: own cookie, separate from the dashboard session.
const authLimit = rateLimit({ windowMs: 15 * 60e3, max: 20, standardHeaders: true, legacyHeaders: false });
router.post('/api/orbit/auth/register', authLimit, express.json({ limit: '8kb' }), wrap(async (req, res) => {
  const out = await O.registerClient(req.body || {}, await tenantOf(req));
  setClientCookie(res, out.token);
  res.status(201).json({ ok: true, client: out.client });
}));
router.post('/api/orbit/auth/login', authLimit, express.json({ limit: '8kb' }), wrap(async (req, res) => {
  const out = await O.loginClient(req.body || {}, await tenantOf(req));
  setClientCookie(res, out.token);
  res.json({ ok: true, client: out.client });
}));
router.post('/api/orbit/auth/logout', wrap(async (req, res) => {
  await O.logoutClient(req.cookies && req.cookies[CLIENT_COOKIE]);
  res.clearCookie(CLIENT_COOKIE, { path: '/' });
  res.json({ ok: true });
}));
// Lightweight session status for the navbar auth pattern (booleans only,
// no personal data): subscriber (/app), super-admin (/admin), storefront
// client of the current tenant.
router.get('/api/session-status', wrap(async (req, res) => {
  const tenant = await tenantOf(req).catch(() => null);
  const [subscriber, admin, client] = await Promise.all([
    SAAS.tenantBySession(req.cookies && req.cookies.orbit_tenant).catch(() => null),
    require('../../core/users').sessionUser(req.cookies && req.cookies.nx_hub).catch(() => null),
    tenant ? clientFor(req, tenant).catch(() => null) : null,
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, subscriber: !!subscriber, admin: !!admin, client: !!client });
}));
router.get('/api/orbit/auth/me', wrap(async (req, res) => {
  const tenant = await tenantOf(req).catch(() => null);
  const client = tenant ? await clientFor(req, tenant) : null;
  res.json({ ok: true, client: client || null });
}));
router.get('/api/orbit/account', wrap(async (req, res) => {
  const tenant = await tenantOf(req);
  const client = await clientFor(req, tenant);
  if (!client) return res.status(401).json({ ok: false, error: 'sign in required', code: 'unauthorized' });
  res.json(await O.clientProfile(client, tenant));
}));
router.get('/api/orbit/orders/:ref', wrap(async (req, res) =>
  res.json(await O.orderByToken(req.params.ref, req.query.token))));
router.post('/api/orbit/orders/:ref/pay', postLimit, express.json({ limit: '8kb' }),
  wrap(async (req, res) => res.json(await O.payWithToken(req.params.ref, (req.body || {}).token, (req.body || {}).lang))));

// Tap webhook for Orbit orders. Same trust model as the finance webhook:
// verify the hashstring, re-read the charge from Tap, dedupe per state.
router.post('/api/orbit/payments/webhooks/tap', express.json({ limit: '256kb' }), async (req, res) => {
  const TAP = require('../finance/tap');
  const body = req.body || {};
  const id = String(body.id || '');
  if (!/^chg_[A-Za-z0-9]{6,80}$/.test(id)) return res.status(400).json({ ok: false, error: 'charge id required' });
  const row = (await query('SELECT * FROM orbit_order_payments WHERE provider=$1 AND charge_id=$2', ['tap', id])).rows[0];
  if (!row) {
    // Tenant finance payment link (090): a gateway_charges row issued from
    // the tenant panel with the tenant's own Tap keys. Verify with that
    // tenant's secret, re-read, dedupe, then apply through finance Tap
    // (live CAPTURED confirms; test mode never confirms).
    const gc = (await query(
      "SELECT * FROM gateway_charges WHERE provider='tap' AND charge_id=$1", [id])).rows[0];
    if (!gc) return res.status(200).json({ ok: true, ignored: true });
    const tenantRow = (await query('SELECT * FROM saas_tenants WHERE id=$1',
      [gc.tenant_id])).rows[0];
    const tapState = await require('../saas/billing').storeTapFor(tenantRow || null)
      .catch(() => ({ secret: null }));
    const secret = tapState.secret;
    if (!TAP.validHash(body, req.get('hashstring'), secret))
      return res.status(401).json({ ok: false, error: 'bad signature' });
    let fresh;
    try {
      fresh = await TAP.tapFetch(secret, 'GET', `/charges/${encodeURIComponent(id)}`);
      if (fresh.id !== id) throw new Error('charge lookup mismatch');
    } catch (e) { return res.status(502).json({ ok: false, error: e.message }); }
    const eventId = `orbit-fin:${id}:${String(fresh.status || '').toUpperCase()}`;
    const ins = await query(`INSERT INTO inbound_webhooks(provider, event_id, event_type, payload) VALUES ('tap',$1,$2,$3)
      ON CONFLICT (provider, event_id) DO NOTHING RETURNING id`,
    [eventId, `finance.charge.${String(fresh.status || '').toLowerCase()}`, body]);
    if (!ins.rows[0]) return res.json({ ok: true, duplicate: true });
    try {
      const outcome = await TAP.applyCharge(gc, fresh, `webhook:tap:${eventId}`);
      await query('UPDATE inbound_webhooks SET outcome=$2, detail=$3 WHERE id=$1',
        [ins.rows[0].id, ['confirmed', 'test_captured', 'failed'].includes(outcome) ? 'processed' : 'ignored', outcome]);
      res.json({ ok: true, outcome });
    } catch (e) {
      await query('UPDATE inbound_webhooks SET outcome=$2, detail=$3 WHERE id=$1',
        [ins.rows[0].id, 'error', String(e.message).slice(0, 500)]);
      res.status(e.status && e.status < 500 ? 200 : 500).json({ ok: false, error: e.message });
    }
    return;
  }
  // The charge was created with the order tenant's own Tap keys (or the
  // platform's for the platform store): verify with that same secret.
  const order = (await query('SELECT tenant_id FROM orbit_orders WHERE submission_id=$1',
    [row.submission_id])).rows[0];
  const tenantRow = order && (await query('SELECT * FROM saas_tenants WHERE id=$1',
    [order.tenant_id])).rows[0];
  const tapState = await require('../saas/billing').storeTapFor(tenantRow || null)
    .catch(() => ({ secret: null }));
  const secret = tapState.secret;
  if (!TAP.validHash(body, req.get('hashstring'), secret)) return res.status(401).json({ ok: false, error: 'bad signature' });
  let fresh;
  try {
    fresh = await TAP.tapFetch(secret, 'GET', `/charges/${encodeURIComponent(id)}`);
    if (fresh.id !== id) throw new Error('charge lookup mismatch');
  } catch (e) { return res.status(502).json({ ok: false, error: e.message }); }
  const eventId = `orbit:${id}:${String(fresh.status || '').toUpperCase()}`;
  const ins = await query(`INSERT INTO inbound_webhooks(provider, event_id, event_type, payload) VALUES ('tap',$1,$2,$3)
    ON CONFLICT (provider, event_id) DO NOTHING RETURNING id`,
  [eventId, `orbit.charge.${String(fresh.status || '').toLowerCase()}`, body]);
  if (!ins.rows[0]) return res.json({ ok: true, duplicate: true });
  try {
    const outcome = await O.applyCharge(row, fresh);
    await query('UPDATE inbound_webhooks SET outcome=$2, detail=$3 WHERE id=$1',
      [ins.rows[0].id, ['paid', 'test_captured', 'failed'].includes(outcome) ? 'processed' : 'ignored', outcome]);
    res.json({ ok: true, outcome });
  } catch (e) {
    await query('UPDATE inbound_webhooks SET outcome=$2, detail=$3 WHERE id=$1', [ins.rows[0].id, 'error', String(e.message).slice(0, 500)]);
    res.status(e.status && e.status < 500 ? 200 : 500).json({ ok: false, error: e.message });
  }
});

// ---- storefront frontend (static, same origin) ----
const FRONT = path.join(__dirname, '..', '..', '..', '..', 'frontend');
const STOREFRONT = [/^\/(en\/?)?$/, /^\/(en\/)?services\/[a-z0-9-]+\/?$/, /^\/(en\/)?checkout\/[a-z0-9-]+\/?$/,
  /^\/(en\/)?inquiry\/?$/, /^\/(en\/)?thanks\/[A-Za-z0-9-]+\/?$/, /^\/pay-order\/[A-Za-z0-9-]+\/?$/, /^\/(en\/)?forms\/[a-z0-9-]+\/?$/,
  /^\/(en\/)?(products|subscriptions|booking|login|register|account)\/?$/, /^\/(en\/)?solutions\/[a-z-]+\/?$/,
  /^\/(en\/)?subscribe\/[a-z0-9-]+\/?$/, /^\/(en\/)?booking\/[a-z0-9-]+\/?$/,
  /^\/(en\/)?blog\/?$/, /^\/(en\/)?blog\/[a-z0-9-]+\/?$/];
router.use('/orbit-assets', express.static(FRONT, { index: false, maxAge: '5m', fallthrough: true }));
// Blog shell asset paths (the blog app expects the main site's assets here).
router.get('/assets/css/orbit.css', (req, res) => res.sendFile(path.join(FRONT, 'styles.css')));
router.get('/assets/js/orbit.js', (req, res) => res.sendFile(path.join(FRONT, 'app.js')));
const ORBIT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="10" fill="#e8c476"/><ellipse cx="32" cy="32" rx="28" ry="11" fill="none" stroke="#5fd4c4" stroke-width="3" transform="rotate(-18 32 32)"/></svg>';
router.get(['/assets/images/logo.png', '/assets/images/favicon.png', '/assets/images/og-cover.png'], (req, res) => {
  res.set('Content-Type', 'image/svg+xml'); res.send(ORBIT_SVG);
});
router.get(['/ar', '/ar/'], (req, res) => res.redirect(301, '/'));
// Blog pages live on this domain; the blog app serves them behind this proxy.
// Prefer the internal Docker-network address (BLOG_INTERNAL_URL, plain http,
// no public TLS/Traefik path); fall back to the public blog URL if the
// internal hop fails before any response bytes are sent.
router.use(['/ar/blog', '/en/blog'], (req, res) => {
  const bases = [process.env.BLOG_INTERNAL_URL, process.env.BLOG_URL, 'https://blog.orbit.nx.sa']
    .filter(Boolean).map(b => b.replace(/\/$/, ''));
  const attempt = (i) => {
    let target;
    try { target = new URL(bases[i] + req.originalUrl); }
    catch { if (i + 1 < bases.length) return attempt(i + 1); return res.status(502).send('Blog unavailable'); }
    const lib = target.protocol === 'http:' ? require('http') : require('https');
    const up = lib.request(target, { method: req.method, timeout: 10000,
      headers: { 'x-orbit-proxy': '1', accept: req.headers.accept || '*/*' } }, (r) => {
      res.status(r.statusCode || 502);
      for (const h of ['content-type', 'cache-control', 'location']) if (r.headers[h]) res.set(h, r.headers[h]);
      r.pipe(res);
    });
    up.on('timeout', () => up.destroy(new Error('blog proxy timeout')));
    up.on('error', () => {
      if (!res.headersSent && i + 1 < bases.length) return attempt(i + 1);
      if (!res.headersSent) res.status(502).send('Blog unavailable');
    });
    up.end();
  };
  attempt(0);
});
// ---- SEO/AEO/GEO: server-injected meta + JSON-LD, sitemap/robots/llms ----
const fs = require('fs');
const escHtml = (v) => String(v == null ? '' : v).replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function seoContext() {
  const store = await O.storeSettings().catch(() => O.storeDefaults());
  const base = (store.seo.canonical || O.siteUrl()).replace(/\/$/, '');
  const name = { ar: store.site.name_ar || 'NX Orbit', en: store.site.name_en || store.site.name_ar || 'NX Orbit' };
  const title = { ar: store.seo.title_ar || `${name.ar} — متجر الخدمات الرقمية`,
    en: store.seo.title_en || `${name.en} — Digital Services Store` };
  const desc = { ar: store.seo.description_ar || 'خدمات ومنتجات واشتراكات وحجوزات بسعر معلن وطلب منظم برقم مرجعي.',
    en: store.seo.description_en || 'Services, products, subscriptions and bookings with published prices and organised orders.' };
  return { store, base, name, title, desc };
}
async function jsonLd(lang, ctx) {
  const { store, base, name, desc } = ctx;
  const graph = [
    { '@type': 'Organization', '@id': `${base}/#org`, name: name[lang], url: `${base}/`,
      description: desc[lang],
      ...(store.brand.logo_url ? { logo: store.brand.logo_url } : {}) },
    { '@type': 'WebSite', '@id': `${base}/#website`, name: name[lang], url: `${base}/`,
      inLanguage: lang === 'ar' ? 'ar-SA' : 'en', publisher: { '@id': `${base}/#org` } },
  ];
  try {
    const [cat, plans] = await Promise.all([O.catalog(), O.publicPlans()]);
    const items = [
      ...cat.items.map(i => ({ '@type': i.kind === 'physical' ? 'Product' : 'Service',
        name: (lang === 'ar' ? i.name_ar : i.name_en) || i.name_ar,
        description: (lang === 'ar' ? i.summary_ar : i.summary_en) || undefined,
        url: `${base}${lang === 'en' ? '/en' : ''}/services/${i.slug}`,
        offers: { '@type': 'Offer', price: i.price_amount, priceCurrency: i.currency,
          availability: i.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' } })),
      ...plans.items.map(pl => ({ '@type': 'Service',
        name: (lang === 'ar' ? pl.name_ar : pl.name_en) || pl.name_ar,
        url: `${base}${lang === 'en' ? '/en' : ''}/subscriptions`,
        offers: { '@type': 'Offer', price: pl.price_monthly, priceCurrency: pl.currency,
          priceSpecification: { '@type': 'UnitPriceSpecification', billingDuration: 'P1M' } } })),
    ];
    if (items.length) graph.push({ '@type': 'ItemList', itemListElement: items.map((item, i) =>
      ({ '@type': 'ListItem', position: i + 1, item })) });
  } catch (_) { /* catalogue unavailable: org/website still valid */ }
  const faq = (store.seo.faq || []).filter(f => lang === 'ar' ? (f.q_ar && f.a_ar) : (f.q_en && f.a_en));
  if (faq.length) graph.push({ '@type': 'FAQPage', mainEntity: faq.map(f =>
    ({ '@type': 'Question', name: lang === 'ar' ? f.q_ar : f.q_en,
      acceptedAnswer: { '@type': 'Answer', text: lang === 'ar' ? f.a_ar : f.a_en } })) });
  return { '@context': 'https://schema.org', '@graph': graph };
}
router.get('/sitemap.xml', wrap(async (_req, res) => {
  const { store, base } = await seoContext();
  const urls = ['/', '/en/', '/products', '/en/products', '/subscriptions', '/en/subscriptions',
    '/booking', '/en/booking', '/inquiry', '/en/inquiry', '/ar/blog/', '/en/blog/'];
  try {
    const [cat, plans, booking] = await Promise.all([O.catalog(), O.publicPlans(), O.publicBookingServices()]);
    for (const i of cat.items) urls.push(`/services/${i.slug}`, `/en/services/${i.slug}`);
    for (const pl of plans.items) urls.push(`/subscribe/${pl.slug}`, `/en/subscribe/${pl.slug}`);
    for (const b of booking.items) urls.push(`/booking/${b.slug}`, `/en/booking/${b.slug}`);
  } catch (_) { /* static urls still served */ }
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [...new Set(urls)].map(u => `  <url><loc>${escHtml(base + u)}</loc></url>`).join('\n') + '\n</urlset>\n';
  res.set('Content-Type', 'application/xml; charset=utf-8').send(store.seo.robots_index ? body : body);
}));
router.get('/robots.txt', wrap(async (_req, res) => {
  const { store, base } = await seoContext();
  const lines = store.seo.robots_index
    ? ['User-agent: *', 'Allow: /', 'Disallow: /admin', 'Disallow: /api/', '', `Sitemap: ${base}/sitemap.xml`]
    : ['User-agent: *', 'Disallow: /'];
  res.set('Content-Type', 'text/plain; charset=utf-8').send(lines.join('\n') + '\n');
}));
router.get('/llms.txt', wrap(async (_req, res) => {
  const { store, base, name, desc } = await seoContext();
  const lines = [`# ${name.ar} / ${name.en}`, '', `> ${desc.ar}`, `> ${desc.en}`, '',
    '## Pages', `- [Home](${base}/)`, `- [Services](${base}/#services)`,
    `- [Products](${base}/products)`, `- [Subscriptions](${base}/subscriptions)`,
    `- [Booking](${base}/booking)`, `- [Blog](${base}/ar/blog/)`, `- [Inquiry](${base}/inquiry)`];
  try {
    const [cat, plans, booking] = await Promise.all([O.catalog(), O.publicPlans(), O.publicBookingServices()]);
    if (cat.items.length) { lines.push('', '## Catalogue');
      for (const i of cat.items) lines.push(`- ${i.name_ar} (${i.kind}): ${i.price_amount} ${i.currency} — ${base}/services/${i.slug}`); }
    if (plans.items.length) { lines.push('', '## Subscription plans');
      for (const pl of plans.items) lines.push(`- ${pl.name_ar}: ${pl.price_monthly} ${pl.currency}/month — ${base}/subscribe/${pl.slug}`); }
    if (booking.items.length) { lines.push('', '## Bookable services');
      for (const b of booking.items) lines.push(`- ${b.name_ar}: ${b.duration_min} min — ${base}/booking/${b.slug}`); }
  } catch (_) { /* pages list still served */ }
  if ((store.seo.faq || []).length) { lines.push('', '## FAQ');
    for (const f of store.seo.faq) if (f.q_ar) lines.push(`- Q: ${f.q_ar}`, `  A: ${f.a_ar}`); }
  res.set('Content-Type', 'text/plain; charset=utf-8').send(lines.join('\n') + '\n');
}));
const serveStorefront = wrap(async (req, res) => {
  res.set({ 'Cache-Control': 'no-cache',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" });
  let html = fs.readFileSync(path.join(FRONT, 'index.html'), 'utf8');
  try {
    const lang = /^\/en(\/|$)/.test(req.path) ? 'en' : 'ar';
    const ctx = await seoContext();
    const { store, base, title, desc } = ctx;
    const canonical = base + (req.path === '/' ? '/' : req.path.replace(/\/$/, '') + (req.path.endsWith('/') ? '/' : ''));
    const arPath = lang === 'en' ? (req.path.slice(3) || '/') : req.path;
    const enPath = lang === 'en' ? req.path : '/en' + (req.path === '/' ? '/' : req.path);
    const head = [
      `<link rel="canonical" href="${escHtml(canonical)}">`,
      `<link rel="alternate" hreflang="ar" href="${escHtml(base + arPath)}">`,
      `<link rel="alternate" hreflang="en" href="${escHtml(base + enPath)}">`,
      `<link rel="alternate" hreflang="x-default" href="${escHtml(base + arPath)}">`,
      `<meta name="robots" content="${store.seo.robots_index ? 'index,follow' : 'noindex,nofollow'}">`,
      `<meta property="og:type" content="website">`,
      `<meta property="og:title" content="${escHtml(title[lang])}">`,
      `<meta property="og:description" content="${escHtml(desc[lang])}">`,
      `<meta property="og:url" content="${escHtml(canonical)}">`,
      `<meta property="og:locale" content="${lang === 'ar' ? 'ar_SA' : 'en_US'}">`,
      store.seo.og_image ? `<meta property="og:image" content="${escHtml(store.seo.og_image)}">` : '',
      `<meta name="twitter:card" content="${store.seo.og_image ? 'summary_large_image' : 'summary'}">`,
      `<script type="application/ld+json">${JSON.stringify(await jsonLd(lang, ctx)).replace(/</g, '\\u003c')}</script>`,
    ].filter(Boolean).join('\n  ');
    html = html
      .replace(/<html lang="ar" dir="rtl">/, lang === 'en' ? '<html lang="en" dir="ltr">' : '<html lang="ar" dir="rtl">')
      .replace(/<title>[^<]*<\/title>/, `<title>${escHtml(title[lang])}</title>`)
      .replace(/<meta name="description" content="[^"]*">/,
        `<meta name="description" content="${escHtml(desc[lang])}">\n  ${head}`);
    if (store.brand.logo_url) {
      html = html.replace(/<link rel="icon"[^>]*>/,
        `<link rel="icon" href="${escHtml(store.brand.logo_url)}">`);
    }
  } catch (_) { /* serve the shell as-is; client config still applies */ }
  res.set('Content-Type', 'text/html; charset=utf-8').send(html);
});
router.get(STOREFRONT, serveStorefront);
// Subscriber page by username: orbit.nx.sa/{username}[/...] serves that
// tenant's storefront (the frontend scopes every API call to the username).
// Reserved first segments are platform pages and never usernames; an
// unknown username falls through to the normal 404.
router.get(/^\/([a-z0-9][a-z0-9-]{2,30})(\/(?:en\/?)?(?:services\/[a-z0-9-]+|checkout\/[a-z0-9-]+|subscribe\/[a-z0-9-]+|booking\/[a-z0-9-]+|forms\/[a-z0-9-]+|blog(?:\/[a-z0-9-]+)?|products|subscriptions|booking|inquiry|login|register|account|thanks\/[A-Za-z0-9-]+)?)?\/?$/,
  wrap(async (req, res, next) => {
    const username = req.params[0];
    if (SAAS.RESERVED_SLUGS.has(username)) return next();
    const tenant = await SAAS.tenantBySlug(username).catch(() => null);
    if (!tenant) return next();
    if (tenant.status === 'suspended') {
      return res.status(403).set('Content-Type', 'text/html; charset=utf-8').send(
        '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
        '<title>المتجر موقوف مؤقتًا</title></head><body style="font-family:sans-serif;text-align:center;padding:48px">' +
        '<h1>هذا المتجر موقوف مؤقتًا</h1><p>نعتذر، صفحة هذه المنشأة غير متاحة حاليًا.</p></body></html>');
    }
    return serveStorefront(req, res, next);
  }));

module.exports = router;
