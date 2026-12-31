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
  res.json(await O.bookingSlots(req.params.slug, req.query.date, await tenantOf(req),
    req.query.branch_id || req.query.branch))));
router.get('/api/orbit/booking-branches', wrap(async (req, res) => {
  const tenant = await tenantOf(req);
  res.json(await O.listBranchesFor(tenant.id, { publishedOnly: true }));
}));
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
// Tenant affiliate program page (marketing final sweep): the tenant twin
// of the admin /affiliate page, on the tenant's own path only —
// /{username}/affiliate (+ /en, /terms). Texts/terms are the tenant's
// versioned rows; applications land as pending marketers of that tenant
// only. The platform program page is never served under a username.
const affPageHeaders = { 'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; img-src 'self' https: data:; form-action 'self'; frame-ancestors 'none'; base-uri 'self'" };
const affTenant = async (req) => {
  const slug = String(req.params.username || '').toLowerCase();
  if (!slug || SAAS.RESERVED_SLUGS.has(slug)) return null;
  const t = await SAAS.tenantBySlug(slug).catch(() => null);
  return t && !SAAS.isPlatform(t) && t.status !== 'suspended' ? t : null;
};
for (const [suffix, lang, terms] of [['affiliate', 'ar', false],
    ['affiliate/en', 'en', false], ['affiliate/terms', 'ar', true],
    ['affiliate/en/terms', 'en', true]]) {
  router.get(`/:username/${suffix}`, wrap(async (req, res, next) => {
    const tenant = await affTenant(req);
    if (!tenant) return next();
    const MP = require('../saas/marketing-panel');
    const html = terms ? await MP.renderPublicTerms(tenant, lang)
      : await MP.renderPublicProgram(tenant, lang);
    res.set(affPageHeaders).send(html);
  }));
}
router.post('/api/orbit/affiliate/apply', postLimit,
  express.urlencoded({ extended: true, limit: '32kb' }),
  express.json({ limit: '32kb' }), wrap(async (req, res) => {
    const tenant = await tenantOf(req);
    const lang = req.query.lang === 'en' ? 'en' : 'ar';
    const MP = require('../saas/marketing-panel');
    const wantsHtml = /text\/html/.test(req.get('accept') || '')
      || /urlencoded/.test(req.get('content-type') || '');
    try {
      const out = await MP.applyPublicProgram(tenant,
        { ...(req.body || {}), lang });
      if (wantsHtml) {
        return res.status(201).set(affPageHeaders).send(
          MP.renderPublicApplyResult(tenant, lang, true, lang === 'en'
            ? 'Your application is with this business and waits for its approval.'
            : 'طلبك لدى هذه المنشأة وينتظر اعتمادها.'));
      }
      return res.status(201).json(out);
    } catch (e) {
      if (wantsHtml && e && e.status) {
        return res.status(e.status).set(affPageHeaders).send(
          MP.renderPublicApplyResult(tenant, lang, false, e.message));
      }
      throw e;
    }
  }));
// Tenant marketer portal (2026-12-30, migration 096): the marketer of a
// tenant business signs in at /{username}/affiliate/portal (+ /en) and
// sees their own link, referrals, commissions and payout state only.
// Own cookie (orbit_marketer), separate from tenant/client/admin sessions;
// a session naming another business answers 404. The platform program
// portal (/affiliate) is a different surface and is not served here.
const MP_PORTAL = require('../saas/marketer-portal');
const marketerAuthLimit = rateLimit({ windowMs: 15 * 60e3, max: 30,
  standardHeaders: true, legacyHeaders: false });
const setMarketerCookie = (res, token) => res.cookie(MP_PORTAL.COOKIE, token,
  { httpOnly: true, sameSite: 'strict', secure: config.secureCookies,
    path: '/', maxAge: MP_PORTAL.SESSION_DAYS * 24 * 3600e3 });
const portalPageHeaders = { 'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" };
function renderMarketerPortal(tenant, lang) {
  const en = lang === 'en';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const logo = tenant.branding && tenant.branding.logo_url;
  const title = en ? 'Marketer portal' : 'بوابة المسوق';
  return `<!doctype html><html lang="${en ? 'en' : 'ar'}" dir="${en ? 'ltr' : 'rtl'}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(tenant.name)}</title>
<meta name="robots" content="noindex, nofollow">
<link rel="stylesheet" href="/admin/_a/vendor/fonts.css?v=3">
<link rel="stylesheet" href="/admin/_a/vendor/tabler.rtl.min.css?v=1.8.2">
<link rel="stylesheet" href="/admin/_a/admin.css?v=50">
<link rel="stylesheet" href="/orbit-assets/identity.css?v=6">
<link rel="stylesheet" href="/orbit-assets/marketer-portal.css?v=1">
</head><body class="mp-body">
<div id="mp" data-tenant="${esc(tenant.slug)}" data-business="${esc(tenant.name)}"
  data-logo="${esc(logo || '')}" data-lang="${en ? 'en' : 'ar'}">
  <p class="mp-boot">${en ? 'Loading…' : 'جار التحميل…'}</p>
</div>
<noscript><p class="mp-boot">${en
    ? 'Please enable JavaScript to use the marketer portal.'
    : 'فعّل JavaScript لاستخدام بوابة المسوق.'}</p></noscript>
<script src="/orbit-assets/marketer-portal.js?v=1" defer></script>
</body></html>`;
}
for (const [suffix, lang] of [['affiliate/portal', 'ar'],
    ['affiliate/portal/en', 'en']]) {
  router.get(`/:username/${suffix}`, wrap(async (req, res, next) => {
    const tenant = await affTenant(req);
    if (!tenant) return next();
    res.set(portalPageHeaders).send(renderMarketerPortal(tenant, lang));
  }));
}
const marketerTenant = async (req) => {
  const tenant = await tenantOf(req);
  await MP_PORTAL.assertPortalOpen(tenant);
  return tenant;
};
const marketerSession = async (req) => {
  const tenant = await marketerTenant(req);
  const token = req.cookies && req.cookies[MP_PORTAL.COOKIE];
  const session = await MP_PORTAL.bySession(token, tenant);
  if (!session) {
    // Signed in to another business: 404, so businesses cannot be probed.
    const other = await MP_PORTAL.sessionTenantId(token).catch(() => null);
    if (other && other !== Number(tenant.id)) {
      return { tenant, session: null, foreign: true };
    }
    return { tenant, session: null, foreign: false };
  }
  return { tenant, session, foreign: false };
};
const marketerGuard = (fn) => wrap(async (req, res) => {
  const { session, foreign } = await marketerSession(req);
  if (!session) {
    return res.status(foreign ? 404 : 401).json({ ok: false,
      error: foreign ? 'not found' : 'sign in required',
      code: foreign ? 'not_found' : 'unauthorized' });
  }
  req.marketer = session;
  return fn(req, res);
});
const marketerJson = express.json({ limit: '16kb' });
router.post('/api/orbit/marketer/login', marketerAuthLimit, marketerJson,
  wrap(async (req, res) => {
    const tenant = await marketerTenant(req);
    const out = await MP_PORTAL.login(tenant,
      { ...(req.body || {}), _ua: req.get('user-agent') });
    setMarketerCookie(res, out.token);
    if (out.mfa_required) return res.json({ ok: true, mfa_required: true });
    const session = await MP_PORTAL.bySession(out.token, tenant);
    return res.json(await MP_PORTAL.overview(session));
  }));
router.post('/api/orbit/marketer/mfa', marketerAuthLimit, marketerJson,
  wrap(async (req, res) => {
    const tenant = await marketerTenant(req);
    const out = await MP_PORTAL.completeMfaLogin(tenant,
      req.cookies && req.cookies[MP_PORTAL.COOKIE],
      (req.body || {}).code, req.get('user-agent'));
    setMarketerCookie(res, out.token);
    const session = await MP_PORTAL.bySession(out.token, tenant);
    return res.json(await MP_PORTAL.overview(session));
  }));
router.post('/api/orbit/marketer/logout', wrap(async (req, res) => {
  await MP_PORTAL.logout(req.cookies && req.cookies[MP_PORTAL.COOKIE]);
  res.clearCookie(MP_PORTAL.COOKIE, { path: '/' });
  res.json({ ok: true });
}));
router.post('/api/orbit/marketer/forgot', marketerAuthLimit, marketerJson,
  wrap(async (req, res) => {
    const tenant = await marketerTenant(req);
    res.json(await MP_PORTAL.forgotPassword(tenant, req.body || {}));
  }));
router.post('/api/orbit/marketer/set-password', marketerAuthLimit, marketerJson,
  wrap(async (req, res) => {
    const tenant = await marketerTenant(req);
    res.json(await MP_PORTAL.setPasswordWithToken(tenant, req.body || {}));
  }));
// Quiet session probe for the portal page boot (no 401 console noise on
// the sign-in screen): booleans only, no personal data.
router.get('/api/orbit/marketer/session', wrap(async (req, res) => {
  const { session } = await marketerSession(req);
  res.json({ ok: true, authenticated: !!session });
}));
router.get('/api/orbit/marketer/me', marketerGuard(async (req, res) =>
  res.json(await MP_PORTAL.overview(req.marketer))));
router.get('/api/orbit/marketer/referrals', marketerGuard(async (req, res) =>
  res.json({ ok: true, items: await MP_PORTAL.referrals(
    req.marketer.tenant.id, req.marketer.profile.id) })));
router.get('/api/orbit/marketer/commissions', marketerGuard(async (req, res) =>
  res.json({ ok: true, items: await MP_PORTAL.commissions(
    req.marketer.tenant.id, req.marketer.profile.id) })));
router.get('/api/orbit/marketer/wallet', marketerGuard(async (req, res) =>
  res.json({ ok: true, wallet: await require('../finance/service')
    .portalWallet(req.marketer.profile.id, req.marketer.profile.status) })));
router.put('/api/orbit/marketer/payout-details', marketerJson,
  marketerGuard(async (req, res) =>
    res.json(await MP_PORTAL.savePayoutDetails(req.marketer, req.body || {}))));
router.post('/api/orbit/marketer/withdrawals', postLimit, marketerJson,
  marketerGuard(async (req, res) =>
    res.json(await MP_PORTAL.createWithdrawal(req.marketer, req.body || {}))));
router.post('/api/orbit/marketer/withdrawals/:id/cancel', marketerJson,
  marketerGuard(async (req, res) => res.json(
    await MP_PORTAL.cancelWithdrawal(req.marketer, req.params.id))));
router.post('/api/orbit/marketer/password', marketerAuthLimit, marketerJson,
  marketerGuard(async (req, res) => res.json(await MP_PORTAL.changePassword(
    req.marketer, req.body || {}, req.cookies && req.cookies[MP_PORTAL.COOKIE]))));
router.get('/api/orbit/marketer/mfa', marketerGuard(async (req, res) =>
  res.json(await MP_PORTAL.mfaStatus(req.marketer))));
router.post('/api/orbit/marketer/mfa/setup', marketerJson,
  marketerGuard(async (req, res) =>
    res.json(await MP_PORTAL.mfaSetup(req.marketer))));
router.post('/api/orbit/marketer/mfa/enable', marketerJson,
  marketerGuard(async (req, res) =>
    res.json(await MP_PORTAL.mfaEnable(req.marketer, req.body || {}))));
router.post('/api/orbit/marketer/mfa/disable', marketerJson,
  marketerGuard(async (req, res) =>
    res.json(await MP_PORTAL.mfaDisable(req.marketer, req.body || {}))));
router.post('/api/orbit/marketer/mfa/recovery-codes', marketerJson,
  marketerGuard(async (req, res) => res.json(
    await MP_PORTAL.mfaNewRecoveryCodes(req.marketer, req.body || {}))));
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
  // Card hold (097): Tap authorize webhook, same verify + re-read rule.
  if (/^auth_[A-Za-z0-9]{6,80}$/.test(id)) {
    const payRow = (await query(
      "SELECT * FROM orbit_order_payments WHERE provider='tap' AND kind='card_hold' AND authorize_id=$1",
      [id])).rows[0];
    if (!payRow) return res.status(200).json({ ok: true, ignored: true });
    const order = (await query('SELECT tenant_id FROM orbit_orders WHERE submission_id=$1',
      [payRow.submission_id])).rows[0];
    const tenantRow = order && (await query('SELECT * FROM saas_tenants WHERE id=$1',
      [order.tenant_id])).rows[0];
    const tapState = await require('../saas/billing').storeTapFor(tenantRow || null)
      .catch(() => ({ secret: null }));
    if (!TAP.validHash(body, req.get('hashstring'), tapState.secret)) {
      return res.status(401).json({ ok: false, error: 'bad signature' });
    }
    let fresh;
    try {
      fresh = await TAP.tapFetch(tapState.secret, 'GET', `/authorize/${encodeURIComponent(id)}`);
      if (fresh.id !== id) throw new Error('authorize lookup mismatch');
    } catch (e) { return res.status(502).json({ ok: false, error: e.message }); }
    const eventId = `orbit-auth:${id}:${String(fresh.status || '').toUpperCase()}`;
    const ins = await query(`INSERT INTO inbound_webhooks(provider, event_id, event_type, payload)
      VALUES ('tap',$1,$2,$3) ON CONFLICT (provider, event_id) DO NOTHING RETURNING id`,
    [eventId, `authorize.${String(fresh.status || '').toLowerCase()}`, body]);
    if (!ins.rows[0]) return res.json({ ok: true, duplicate: true });
    try {
      const outcome = await O.applyAuthorize(payRow, fresh);
      await query('UPDATE inbound_webhooks SET outcome=$2, detail=$3 WHERE id=$1',
        [ins.rows[0].id, 'processed', outcome]);
      return res.json({ ok: true, outcome });
    } catch (e) {
      await query('UPDATE inbound_webhooks SET outcome=$2, detail=$3 WHERE id=$1',
        [ins.rows[0].id, 'error', String(e.message).slice(0, 500)]);
      return res.status(e.status && e.status < 500 ? 200 : 500).json({ ok: false, error: e.message });
    }
  }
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
// Platform vs tenant separation (2026-12-31): the platform home is a
// marketing page for establishments and entrepreneurs. Its title,
// description, schema, sitemap and llms files describe the platform
// (modules, sectors, Google reputation, plans, FAQ) and never a tenant
// catalogue. A tenant's surfaces describe only that business.
const fs = require('fs');
const escHtml = (v) => String(v == null ? '' : v).replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isPlatformTenant = (t) => !t || t.slug === 'orbit';
const PLATFORM_TITLE = {
  ar: 'NX Orbit — منصة إدارة المنشآت ورواد الأعمال',
  en: 'NX Orbit — The business platform for establishments and entrepreneurs' };
const PLATFORM_DESC = {
  ar: 'NX Orbit منصة واحدة للمنشآت ورواد الأعمال: صفحتك وطلباتك وحجوزاتك واشتراكاتك ومحتواك وسمعتك في قوقل، في لوحة واحدة بقواعدك واعتمادك. ابدأ مجانًا وقارن الباقات المعلنة.',
  en: 'NX Orbit is one platform for establishments and entrepreneurs: your page, orders, bookings, subscriptions, content and Google reputation in one panel, on your rules and approval. Start free and compare published plans.' };
/* Mirrors pfFaqItems in frontend/app.js so FAQ schema matches the visible
   page. An admin-edited store FAQ overrides both sides together. */
const PLATFORM_FAQ = [
  { q_ar: 'أنا رائد أعمال أبدأ أول نشاطي، هل Orbit يناسبني؟',
    a_ar: 'نعم. تبدأ مجانًا بصفحتك وطلباتك من أول يوم، وتفعّل الوحدات على حجمك: حجوزات واشتراكات ومحتوى وسمعة قوقل، بدون برمجة ولا فريق تقني.',
    q_en: 'I am an entrepreneur starting my first business. Is Orbit for me?',
    a_en: 'Yes. Start free with your page and orders from day one, and switch modules on at your size: bookings, subscriptions, content and Google reputation, with no code and no tech team.' },
  { q_ar: 'عندي منشأة بفروع، كيف تُدار من مكان واحد؟',
    a_ar: 'كل فروعك في لوحة واحدة: طلبات وحجوزات وتقييمات قوقل لكل فرع، وصلاحيات حسب الدور والفرع، وتغيير واحد يطبق على الكل بخطوة وحدة.',
    q_en: 'I run an establishment with branches. How is it managed from one place?',
    a_en: 'All your branches in one panel: orders, bookings and Google reviews per branch, permissions by role and branch, and one change applied to all in a single step.' },
  { q_ar: 'هل يطلع شيء باسم نشاطي بدون موافقتي؟',
    a_ar: 'لا. المحتوى وردود تقييمات قوقل ما تنشر إلا بعد اعتمادك، والرد التلقائي موقف افتراضيًا ولا يشتغل إلا بقاعدة أنت تحددها.',
    q_en: 'Does anything go out in my business name without my approval?',
    a_en: 'No. Content and Google review replies publish only after your approval; auto-reply is off by default and runs only under a rule you set.' },
  { q_ar: 'كيف تشتغل وحدة سمعة قوقل؟',
    a_ar: 'تربط ملف نشاطك في قوقل مرة واحدة، فتصلك التقييمات في لوحتك مع مسودة رد جاهزة لاعتمادك، وتحليل شكاوى يوريك وش تصلّح، ومنشورات قوقل وملف النشاط من مكان واحد.',
    q_en: 'How does the Google reputation module work?',
    a_en: 'Connect your Google Business Profile once and reviews land in your panel with a reply draft ready for your approval, complaint analysis showing what to fix, plus Google posts and profile management in one place.' },
  { q_ar: 'كم السعر؟ وهل الأسعار المعروضة نهائية؟',
    a_ar: 'الباقات معلنة في قسم الباقات كما هي، والأسعار التجريبية موسومة بوضوح حتى الإطلاق الرسمي. الحاسبة التقديرية أرقام عينة توضيحية وليست عرض سعر.',
    q_en: 'What does it cost? Are the shown prices final?',
    a_en: 'Plans are published in the plans section as they are, with demo prices clearly labelled until the official launch. The estimate calculator uses illustrative sample numbers and is not a quote.' },
  { q_ar: 'هل أقدر أستخدم دوميني الخاص؟',
    a_ar: 'نعم. صفحتك تبدأ على orbit.nx.sa/اسمك، وتربط دومينك الخاص متى بغيت مع تحقق آمن وشهادة تلقائية.',
    q_en: 'Can I use my own domain?',
    a_en: 'Yes. Your page starts at orbit.nx.sa/you, and you can connect your own domain anytime with secure verification and an automatic certificate.' },
  { q_ar: 'كيف أبدأ؟',
    a_ar: 'سجّل حسابك، اختر اسمك، صمّم واجهتك وفعّل وحداتك — وتستقبل أول طلب أو حجز في نفس اليوم.',
    q_en: 'How do I start?',
    a_en: 'Register, pick your name, design your page and switch your modules on — and take your first order or booking the same day.' },
];
async function seoContext(tenant = null) {
  const own = tenant && !isPlatformTenant(tenant) ? tenant : null;
  const store = own ? await O.storeForTenant(own)
    : await O.storeSettings().catch(() => O.storeDefaults());
  const customBase = own && own.custom_domain && own.custom_domain_status === 'verified'
    ? `https://${own.custom_domain}` : null;
  const base = (store.seo.canonical || customBase
    || (own ? `${O.siteUrl()}/${own.slug}` : O.siteUrl())).replace(/\/$/, '');
  const name = { ar: store.site.name_ar || (own && own.name_ar) || 'NX Orbit',
    en: store.site.name_en || store.site.name_ar || (own && own.name_en) || 'NX Orbit' };
  const title = own
    ? { ar: store.seo.title_ar || `${name.ar} — خدمات ومنتجات وحجوزات`,
        en: store.seo.title_en || `${name.en} — Services, products and bookings` }
    : { ar: store.seo.title_ar || PLATFORM_TITLE.ar,
        en: store.seo.title_en || PLATFORM_TITLE.en };
  const desc = own
    ? { ar: store.seo.description_ar || 'خدمات ومنتجات واشتراكات وحجوزات بسعر معلن وطلب منظم برقم مرجعي.',
        en: store.seo.description_en || 'Services, products, subscriptions and bookings with published prices and organised orders.' }
    : { ar: store.seo.description_ar || PLATFORM_DESC.ar,
        en: store.seo.description_en || PLATFORM_DESC.en };
  const pixels = own ? ((own.settings || {}).pixels || {}) : {};
  return { store, base, name, title, desc, tenant: own, pixels,
    prefix: own && !customBase ? `/${own.slug}` : '' };
}

/* Published platform plans for schema/llms: same rows the plans section
   renders (GET /api/saas/plans-public), demo prices labelled as demo. */
async function platformPlans() {
  try {
    const rows = (await query(
      "SELECT * FROM saas_plans WHERE status='active' ORDER BY sort, id")).rows;
    return rows.map(r => SAAS.presentPlan(r));
  } catch (_) { return []; }
}
async function jsonLd(lang, ctx) {
  const { store, base, name, desc, tenant } = ctx;
  const graph = [
    { '@type': 'Organization', '@id': `${base}/#org`, name: name[lang], url: `${base}/`,
      description: desc[lang],
      ...(store.brand.logo_url ? { logo: store.brand.logo_url } : {}) },
    { '@type': 'WebSite', '@id': `${base}/#website`, name: name[lang], url: `${base}/`,
      inLanguage: lang === 'ar' ? 'ar-SA' : 'en', publisher: { '@id': `${base}/#org` } },
  ];
  if (!tenant) {
    const plans = await platformPlans();
    graph.push({ '@type': 'SoftwareApplication', '@id': `${base}/#app`,
      name: 'NX Orbit', url: `${base}/`, applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web', description: desc[lang],
      audience: { '@type': 'BusinessAudience',
        audienceType: lang === 'ar' ? 'المنشآت ورواد الأعمال' : 'Establishments and entrepreneurs' },
      /* Every platform module, named in the page language only — the
         same registry the plan cards distribute across plans. */
      featureList: Object.values(SAAS.MODULES).map(m =>
        lang === 'ar' ? m.name_ar : m.name_en),
      ...(plans.length ? { offers: plans.map(pl => ({
        '@type': 'Offer',
        name: (lang === 'ar' ? pl.name_ar : pl.name_en) || pl.name_ar,
        description: lang === 'ar'
          ? 'سعر تجريبي موسوم حتى الإطلاق الرسمي'
          : 'Demo price, labelled as demo until the official launch',
        url: `${base}${lang === 'en' ? '/en/' : '/'}#saas-plans`,
        price: pl.price_monthly, priceCurrency: pl.currency,
        priceSpecification: { '@type': 'UnitPriceSpecification',
          price: pl.price_monthly, priceCurrency: pl.currency,
          billingDuration: 'P1M' } })) } : {}) });
  } else {
    try {
      const [cat, plans] = await Promise.all([O.catalog(tenant), O.publicPlans(tenant)]);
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
  }
  const edited = (store.seo.faq || []).filter(f => lang === 'ar' ? (f.q_ar && f.a_ar) : (f.q_en && f.a_en));
  const faq = edited.length ? edited : (tenant ? [] : PLATFORM_FAQ);
  if (faq.length) graph.push({ '@type': 'FAQPage', mainEntity: faq.map(f =>
    ({ '@type': 'Question', name: lang === 'ar' ? f.q_ar : f.q_en,
      acceptedAnswer: { '@type': 'Answer', text: lang === 'ar' ? f.a_ar : f.a_en } })) });
  return { '@context': 'https://schema.org', '@graph': graph };
}
async function sitemapBody(ctx) {
  const { base, tenant } = ctx;
  const urls = tenant
    ? ['/', '/en/', '/products', '/en/products', '/subscriptions', '/en/subscriptions',
       '/booking', '/en/booking', '/inquiry', '/en/inquiry', '/blog']
    : ['/', '/en/', '/inquiry', '/en/inquiry', '/ar/blog/', '/en/blog/',
       '/solutions/services', '/en/solutions/services',
       '/solutions/stores', '/en/solutions/stores',
       '/solutions/clinics', '/en/solutions/clinics',
       '/solutions/subscriptions', '/en/solutions/subscriptions'];
  if (tenant) {
    try {
      const [cat, plans, booking] = await Promise.all([
        O.catalog(tenant), O.publicPlans(tenant), O.publicBookingServices(tenant)]);
      for (const i of cat.items) urls.push(`/services/${i.slug}`, `/en/services/${i.slug}`);
      for (const pl of plans.items) urls.push(`/subscribe/${pl.slug}`, `/en/subscribe/${pl.slug}`);
      for (const b of booking.items) urls.push(`/booking/${b.slug}`, `/en/booking/${b.slug}`);
      const blog = await O.tenantBlog(tenant).catch(() => ({ items: [] }));
      for (const a of blog.items || []) urls.push(`/blog/${a.slug}`);
    } catch (_) { /* static urls still served */ }
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [...new Set(urls)].map(u => `  <url><loc>${escHtml(base + u)}</loc></url>`).join('\n') + '\n</urlset>\n';
}
function robotsBody(ctx) {
  const { store, base } = ctx;
  const lines = store.seo.robots_index
    ? ['User-agent: *', 'Allow: /', 'Disallow: /admin', 'Disallow: /api/', '',
       `Sitemap: ${base}/sitemap.xml`, `# llms: ${base}/llms.txt`,
       `# llms-full: ${base}/llms-full.txt`]
    : ['User-agent: *', 'Disallow: /'];
  return lines.join('\n') + '\n';
}
async function llmsBody(ctx) {
  const { store, base, name, desc, tenant } = ctx;
  const lines = [`# ${name.ar} / ${name.en}`, '', `> ${desc.ar}`, `> ${desc.en}`, ''];
  if (!tenant) {
    /* Platform index: modules, sectors, reputation, plans, FAQ. No tenant
       catalogue belongs here; each business publishes its own llms.txt. */
    lines.push('## Pages',
      `- [Home — establishments and entrepreneurs](${base}/)`,
      `- [Home (English)](${base}/en/)`,
      `- [Modules](${base}/#modules)`,
      `- [Sectors](${base}/#sectors)`,
      `- [Google reputation](${base}/#reputation)`,
      `- [Platform plans](${base}/#saas-plans)`,
      `- [FAQ](${base}/#faq)`,
      `- [Solutions: Services](${base}/solutions/services)`,
      `- [Solutions: Stores](${base}/solutions/stores)`,
      `- [Solutions: Clinics & bookings](${base}/solutions/clinics)`,
      `- [Solutions: Subscriptions](${base}/solutions/subscriptions)`,
      `- [Blog](${base}/ar/blog/)`,
      `- [Inquiry](${base}/inquiry)`,
      `- [Register](${base}/app#/register)`,
      `- [Sign in](${base}/app#/login)`,
      '', '## Modules',
      '- Orders and inquiries with published prices and reference tracking',
      '- Bookings with live availability, capacity and cancellation policy',
      '- Subscriptions and plans with renewal and grace period',
      '- Google reputation: reviews with approval-first reply drafts, complaint analysis, Google posts and profile management',
      '- Blog and social media, published on schedule with owner approval',
      '- Customers and leads, analytics, affiliates, custom domain',
      '', '## Rules',
      '- Nothing publishes in a business name without owner approval; auto-reply is off by default.',
      '- Demo plan prices are labelled as demo until the official launch; the estimate calculator uses illustrative sample numbers, not a quote.',
      '', '## Full index', `- [llms-full.txt](${base}/llms-full.txt)`);
    const plans = await platformPlans();
    if (plans.length) {
      lines.push('', '## Platform plans (demo prices, labelled as demo until the official launch)');
      for (const pl of plans) {
        const mods = Object.keys(pl.modules || {}).filter(k => pl.modules[k] === true);
        lines.push(`- ${pl.name_en} / ${pl.name_ar}: ${pl.price_monthly} ${pl.currency}/month, ${mods.length} modules (${mods.join(', ')}) — ${base}/#saas-plans`);
      }
      lines.push('- Each plan card shows its top five features; the More button reveals every remaining module and limit the plan enables, in the page language only.');
    }
    const edited = (store.seo.faq || []).filter(f => f.q_ar);
    const faq = edited.length ? edited : PLATFORM_FAQ;
    lines.push('', '## FAQ');
    for (const f of faq) lines.push(`- Q: ${f.q_ar}`, `  A: ${f.a_ar}`);
    return lines.join('\n') + '\n';
  }
  lines.push('## Pages', `- [Home](${base}/)`, `- [Services](${base}/#services)`,
    `- [Products](${base}/products)`, `- [Subscriptions](${base}/subscriptions)`,
    `- [Booking](${base}/booking)`, `- [Blog](${base}/blog)`,
    `- [Inquiry](${base}/inquiry)`,
    '', '## Full index', `- [llms-full.txt](${base}/llms-full.txt)`);
  try {
    const [cat, plans, booking] = await Promise.all([
      O.catalog(tenant), O.publicPlans(tenant), O.publicBookingServices(tenant)]);
    if (cat.items.length) { lines.push('', '## Catalogue');
      for (const i of cat.items) lines.push(`- ${i.name_ar} (${i.kind}): ${i.price_amount} ${i.currency} — ${base}/services/${i.slug}`); }
    if (plans.items.length) { lines.push('', '## Subscription plans');
      for (const pl of plans.items) lines.push(`- ${pl.name_ar}: ${pl.price_monthly} ${pl.currency}/month — ${base}/subscribe/${pl.slug}`); }
    if (booking.items.length) { lines.push('', '## Bookable services');
      for (const b of booking.items) lines.push(`- ${b.name_ar}: ${b.duration_min} min — ${base}/booking/${b.slug}`); }
  } catch (_) { /* pages list still served */ }
  if ((store.seo.faq || []).length) { lines.push('', '## FAQ');
    for (const f of store.seo.faq) if (f.q_ar) lines.push(`- Q: ${f.q_ar}`, `  A: ${f.a_ar}`); }
  return lines.join('\n') + '\n';
}
/* llms-full.txt: the complete machine-readable index (llms.txt summary
 * plus modules, sector solutions, rules and FAQ in full). Kept mutually
 * consistent with llms.txt and mirrored at /.well-known/llms.txt. */
async function llmsFullBody(ctx) {
  const { base, name, desc, tenant } = ctx;
  const lines = [`# ${name.ar} / ${name.en} — full index`, '',
    `> ${desc.ar}`, `> ${desc.en}`, '',
    '## Platform',
    'NX Orbit is one platform for establishments and entrepreneurs: its own page (orbit.nx.sa/{name}, custom domain optional), orders, bookings, subscriptions, blog, social scheduling, customers & leads, analytics, affiliate marketing, custom domain, and a Google Business reputation module (reviews, reply drafts with owner approval, complaint analysis, Google posts, profile, alerts, reports, Q&A).',
    'منصة واحدة للمنشآت ورواد الأعمال: صفحة باسم المنشأة، طلبات وحجوزات واشتراكات ومدونة وسوشال مجدولة وعملاء وإحصائيات وشركاء تسويق ودومين خاص ووحدة سمعة قوقل (تقييمات ومسودات ردود باعتماد صاحب المنشأة وتحليل شكاوى ومنشورات قوقل وملف وتنبيهات وتقارير وأسئلة وأجوبة).',
    '', '## Rules',
    '- Approval before publishing: content and review replies go out only after the business approves (full auto-reply only by explicit owner setting).',
    '- Payment before fulfilment; affiliate commission only on confirmed collected payment.',
    '- Illustrative simulations on the site use sample names and numbers.',
    '', '## Pages',
    `- [Home](${base}/)`, `- [Home EN](${base}/en/)`,
    ...(tenant
      ? [`- [Products](${base}/products)`, `- [Subscriptions](${base}/subscriptions)`,
         `- [Booking](${base}/booking)`]
      : [`- [Modules](${base}/#modules)`, `- [Sectors](${base}/#sectors)`,
         `- [Google reputation](${base}/#reputation)`,
         `- [Platform plans](${base}/#saas-plans)`, `- [FAQ](${base}/#faq)`,
         `- [Register](${base}/app#/register)`]),
    `- [Inquiry](${base}/inquiry)`,
    `- [Blog](${base}${tenant ? '/blog' : '/ar/blog/'})`];
  if (!tenant) {
    lines.push('', '## Sector solutions',
      `- [Services](${base}/solutions/services)`, `- [Stores](${base}/solutions/stores)`,
      `- [Clinics & bookings](${base}/solutions/clinics)`,
      `- [Subscriptions](${base}/solutions/subscriptions)`,
      `- [Services EN](${base}/en/solutions/services)`, `- [Stores EN](${base}/en/solutions/stores)`,
      `- [Clinics EN](${base}/en/solutions/clinics)`,
      `- [Subscriptions EN](${base}/en/solutions/subscriptions)`);
  }
  lines.push('', await llmsBody(ctx));
  return lines.join('\n') + '\n';
}
const seoTenantOf = async (req) => {
  if (req.params && req.params.username
      && !SAAS.RESERVED_SLUGS.has(req.params.username)) {
    return SAAS.tenantBySlug(req.params.username).catch(() => null);
  }
  const t = await tenantOf(req).catch(() => null);
  return t && !isPlatformTenant(t) ? t : null;
};
for (const [suffix, type, build] of [
  ['sitemap.xml', 'application/xml; charset=utf-8', sitemapBody],
  ['robots.txt', 'text/plain; charset=utf-8', robotsBody],
  ['llms.txt', 'text/plain; charset=utf-8', llmsBody],
  ['llms-full.txt', 'text/plain; charset=utf-8', llmsFullBody],
  ['.well-known/llms.txt', 'text/plain; charset=utf-8', llmsBody]]) {
  router.get(`/${suffix}`, wrap(async (req, res) => {
    const ctx = await seoContext(await seoTenantOf(req));
    res.set('Content-Type', type).send(await build(ctx));
  }));
  router.get(`/:username/${suffix}`, wrap(async (req, res, next) => {
    const tenant = await seoTenantOf(req);
    if (!tenant) return next();
    const ctx = await seoContext(tenant);
    res.set('Content-Type', type).send(await build(ctx));
  }));
}

/* Tenant pixels: a same-origin script (the storefront CSP is script-src
 * 'self') carrying ONLY this tenant's configured ids. Third-party tags
 * load after the visitor accepts (nx_consent=1, the landing cookie);
 * declining loads nothing. */
const PIXEL_HOSTS = {
  ga4: { script: ['https://www.googletagmanager.com'],
    connect: ['https://www.google-analytics.com', 'https://analytics.google.com',
      'https://www.googletagmanager.com'] },
  gtm: { script: ['https://www.googletagmanager.com'],
    connect: ['https://www.googletagmanager.com'],
    frame: ['https://www.googletagmanager.com'] },
  meta: { script: ['https://connect.facebook.net'],
    connect: ['https://www.facebook.com'], img: ['https://www.facebook.com'] },
  tiktok: { script: ['https://analytics.tiktok.com'],
    connect: ['https://analytics.tiktok.com'] },
  snapchat: { script: ['https://sc-static.net'],
    connect: ['https://tr.snapchat.com'], img: ['https://tr.snapchat.com'] },
  x: { script: ['https://static.ads-twitter.com'],
    connect: ['https://t.co', 'https://analytics.twitter.com'],
    img: ['https://t.co'] },
  linkedin: { script: ['https://snap.licdn.com'],
    connect: ['https://px.ads.linkedin.com'], img: ['https://px.ads.linkedin.com'] },
};
function pixelCsp(pixels) {
  const hosts = { script: [], connect: [], img: [], frame: [] };
  for (const [k, h] of Object.entries(PIXEL_HOSTS)) {
    if (!pixels[k]) continue;
    for (const d of Object.keys(hosts)) hosts[d].push(...(h[d] || []));
  }
  const uniq = (a) => [...new Set(a)].join(' ');
  return "default-src 'self'; script-src 'self'"
    + (hosts.script.length ? ' ' + uniq(hosts.script) : '')
    + "; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:"
    + "; connect-src 'self'" + (hosts.connect.length ? ' ' + uniq(hosts.connect) : '')
    + (hosts.frame.length ? `; frame-src ${uniq(hosts.frame)}` : '')
    + "; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
}
router.get('/api/orbit/pixels.js', wrap(async (req, res) => {
  const tenant = await seoTenantOf(req);
  const px = tenant ? ((tenant.settings || {}).pixels || {}) : {};
  const ids = {};
  for (const k of Object.keys(PIXEL_HOSTS)) if (px[k]) ids[k] = String(px[k]);
  const lang = req.query.lang === 'en' ? 'en' : 'ar';
  const js = `(function(){var IDS=${JSON.stringify(ids)};`
    + `function consent(){var m=document.cookie.match(/(?:^|; )nx_consent=([01])/);return m?m[1]:null;}`
    + `function setConsent(v){document.cookie='nx_consent='+v+'; path=/; max-age=31536000; SameSite=Lax';}`
    + `function load(src){var s=document.createElement('script');s.async=true;s.src=src;document.head.appendChild(s);}`
    + `function start(){`
    + `if(IDS.ga4){load('https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(IDS.ga4));`
    + `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}`
    + `gtag('js',new Date());gtag('config',IDS.ga4);}`
    + `if(IDS.gtm){window.dataLayer=window.dataLayer||[];window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});`
    + `load('https://www.googletagmanager.com/gtm.js?id='+encodeURIComponent(IDS.gtm));}`
    + `if(IDS.meta){window.fbq=window.fbq||function(){(window.fbq.queue=window.fbq.queue||[]).push(arguments);};`
    + `load('https://connect.facebook.net/en_US/fbevents.js');fbq('init',IDS.meta);fbq('track','PageView');}`
    + `if(IDS.tiktok){window.ttq=window.ttq||[];load('https://analytics.tiktok.com/i18n/pixel/events.js?sdkid='+encodeURIComponent(IDS.tiktok)+'&lib=ttq');}`
    + `if(IDS.snapchat){window.snaptr=window.snaptr||function(){(window.snaptr.queue=window.snaptr.queue||[]).push(arguments);};`
    + `load('https://sc-static.net/scevent.min.js');snaptr('init',IDS.snapchat);snaptr('track','PAGE_VIEW');}`
    + `if(IDS.x){window.twq=window.twq||function(){(window.twq.queue=window.twq.queue||[]).push(arguments);};`
    + `load('https://static.ads-twitter.com/uwt.js');twq('config',IDS.x);}`
    + `if(IDS.linkedin){window._linkedin_partner_id=IDS.linkedin;window._linkedin_data_partner_ids=window._linkedin_data_partner_ids||[];`
    + `window._linkedin_data_partner_ids.push(IDS.linkedin);load('https://snap.licdn.com/li.lms-analytics/insight.min.js');}`
    + `}`
    + `var c=consent();if(c==='1'){start();return;}if(c==='0'){return;}`
    + `var bar=document.createElement('div');bar.setAttribute('role','dialog');`
    + `bar.style.cssText='position:fixed;inset-inline:16px;bottom:16px;z-index:9999;background:#12262b;color:#fff;`
    + `padding:14px 16px;border-radius:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;`
    + `font:14px system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.25)';`
    + `var txt=document.createElement('span');txt.style.flex='1 1 260px';`
    + `txt.textContent=${JSON.stringify(lang === 'en'
      ? 'We use measurement tags to understand visits. Accept to enable them.'
      : 'نستخدم وسوم قياس لفهم الزيارات. وافق لتفعيلها.')};`
    + `function btn(label,primary,fn){var b=document.createElement('button');b.textContent=label;`
    + `b.style.cssText='border:0;border-radius:8px;padding:8px 16px;cursor:pointer;font:inherit;`
    + `'+(primary?'background:#e8c476;color:#12262b':'background:transparent;color:#fff;outline:1px solid #ffffff66');`
    + `b.onclick=fn;return b;}`
    + `bar.appendChild(txt);`
    + `bar.appendChild(btn(${JSON.stringify(lang === 'en' ? 'Accept' : 'أوافق')},true,function(){setConsent('1');bar.remove();start();}));`
    + `bar.appendChild(btn(${JSON.stringify(lang === 'en' ? 'Decline' : 'أرفض')},false,function(){setConsent('0');bar.remove();}));`
    + `document.body.appendChild(bar);})();`;
  res.set({ 'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'no-cache' }).send(js);
}));

const serveStorefront = wrap(async (req, res) => {
  let html = fs.readFileSync(path.join(FRONT, 'index.html'), 'utf8');
  let csp = pixelCsp({});
  try {
    // Tenant page: /{username}/... or the tenant's own host. Its SEO,
    // verification tags and pixels are that business's only.
    const seg = (req.path.split('/')[1] || '').toLowerCase();
    let tenant = null;
    if (seg && !SAAS.RESERVED_SLUGS.has(seg) && seg !== 'en') {
      tenant = await SAAS.tenantBySlug(seg).catch(() => null);
    }
    if (!tenant) {
      const t = await tenantOf(req).catch(() => null);
      tenant = t && !isPlatformTenant(t) ? t : null;
    }
    const ctx = await seoContext(tenant);
    const { store, base, title, desc, pixels, prefix } = ctx;
    csp = pixelCsp(pixels);
    const rel = prefix && req.path.startsWith(prefix)
      ? (req.path.slice(prefix.length) || '/') : req.path;
    const lang = /^\/en(\/|$)/.test(rel) ? 'en' : 'ar';
    const canonical = store.seo.canonical && rel === '/'
      ? base + '/'
      : base + (rel === '/' ? '/' : rel.replace(/\/$/, '') + (rel.endsWith('/') ? '/' : ''));
    const arPath = lang === 'en' ? (rel.slice(3) || '/') : rel;
    const enPath = lang === 'en' ? rel : '/en' + (rel === '/' ? '/' : rel);
    const hasPixels = Object.keys(PIXEL_HOSTS).some(k => pixels[k]);
    const head = [
      `<link rel="canonical" href="${escHtml(canonical)}">`,
      `<link rel="alternate" hreflang="ar" href="${escHtml(base + arPath)}">`,
      `<link rel="alternate" hreflang="en" href="${escHtml(base + enPath)}">`,
      `<link rel="alternate" hreflang="x-default" href="${escHtml(base + arPath)}">`,
      `<meta name="robots" content="${store.seo.robots_index ? 'index,follow' : 'noindex,nofollow'}">`,
      pixels.google_verification
        ? `<meta name="google-site-verification" content="${escHtml(pixels.google_verification)}">` : '',
      pixels.bing_verification
        ? `<meta name="msvalidate.01" content="${escHtml(pixels.bing_verification)}">` : '',
      `<meta property="og:type" content="website">`,
      `<meta property="og:title" content="${escHtml(title[lang])}">`,
      `<meta property="og:description" content="${escHtml(desc[lang])}">`,
      `<meta property="og:url" content="${escHtml(canonical)}">`,
      `<meta property="og:locale" content="${lang === 'ar' ? 'ar_SA' : 'en_US'}">`,
      store.seo.og_image ? `<meta property="og:image" content="${escHtml(store.seo.og_image)}">` : '',
      `<meta name="twitter:card" content="${store.seo.og_image ? 'summary_large_image' : 'summary'}">`,
      `<script type="application/ld+json">${JSON.stringify(await jsonLd(lang, ctx)).replace(/</g, '\\u003c')}</script>`,
      hasPixels && tenant
        ? `<script defer src="/api/orbit/pixels.js?tenant=${encodeURIComponent(tenant.slug)}&lang=${lang}"></script>` : '',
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
  res.set({ 'Cache-Control': 'no-cache', 'Content-Security-Policy': csp,
    'Content-Type': 'text/html; charset=utf-8' }).send(html);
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
