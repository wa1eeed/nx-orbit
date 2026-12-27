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
const O = require('./service');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const meta = (req) => ({ ip: req.ip, ua: req.get('user-agent'), acceptLanguage: req.get('accept-language'),
  query: req.query, referrer: req.get('referer'), ownHost: req.get('host') });

router.get('/api/orbit/config', wrap(async (_req, res) => res.json(await O.publicConfig())));
router.get('/api/orbit/catalog', wrap(async (_req, res) => res.json(await O.catalog())));
router.get('/api/orbit/products/:slug', wrap(async (req, res) => res.json(await O.productBySlug(req.params.slug))));

const postLimit = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
router.post('/api/orbit/inquiries', postLimit, express.json({ limit: '32kb' }),
  wrap(async (req, res) => res.status(201).json(await O.inquiry(req.body || {}, meta(req)))));
router.post('/api/orbit/checkout', postLimit, express.json({ limit: '32kb' }),
  wrap(async (req, res) => res.status(201).json(await O.checkout(req.body || {}, meta(req)))));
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
  if (!row) return res.status(200).json({ ok: true, ignored: true });
  const s = await TAP.raw();
  const secret = TAP.secretOf(s, row.mode);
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
  /^\/(en\/)?inquiry\/?$/, /^\/(en\/)?thanks\/[A-Za-z0-9-]+\/?$/, /^\/pay-order\/[A-Za-z0-9-]+\/?$/];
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
router.use(['/ar/blog', '/en/blog'], (req, res) => {
  const https = require('https');
  const target = new URL((process.env.BLOG_INTERNAL_URL || 'https://blog.orbit.nx.sa') + req.originalUrl);
  const up = https.request(target, { method: req.method, headers: { 'x-orbit-proxy': '1', accept: req.headers.accept || '*/*' } }, (r) => {
    res.status(r.statusCode || 502);
    for (const h of ['content-type', 'cache-control', 'location']) if (r.headers[h]) res.set(h, r.headers[h]);
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) res.status(502).send('Blog unavailable'); });
  up.end();
});
router.get(STOREFRONT, (req, res) => {
  res.set({ 'Cache-Control': 'no-cache',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" });
  res.sendFile(path.join(FRONT, 'index.html'));
});

module.exports = router;
