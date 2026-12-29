'use strict';
/* Tenant integrations panel (settings & integrations parity): the tenant
 * equivalents of admin #/settings/integrations (webhooks + pixels) and
 * the tracking settings writers of admin #/settings/tracking.
 *
 * Contracts (frontend builds on these):
 *   GET    /api/app/integrations
 *     -> { ok, webhooks: [{id,name,url,events,active,sent,failed,
 *          created_at,updated_at}], events: [tenant-approved event names],
 *          pixels: {ga4,gtm,meta,tiktok,snapchat,x,linkedin,
 *          google_verification,bing_verification},
 *          tracking: {session_minutes,suspicious_clicks_per_hour,
 *          visitor_cookie_days,attribution_days} }
 *   PUT    /api/app/integrations/webhooks   {id?,name,url,events,active,
 *          rotate_secret?} -> {ok,item,secret?}  (secret once, on
 *          create/rotate only; stored sealed)
 *   POST   /api/app/integrations/webhooks   same, create-only alias
 *   DELETE /api/app/integrations/webhooks/:id
 *   GET    /api/app/integrations/webhooks/:id/deliveries -> {ok,items[<=100]}
 *   POST   /api/app/integrations/webhooks/:id/test
 *     -> {ok,response_code,error}  (signed test.ping, real result)
 *   PUT    /api/app/integrations/pixels     {any of the 9 pixel fields}
 *     -> {ok,pixels}  (merge: absent fields keep their value; tracking
 *          settings are never touched by a pixels save)
 *   PUT    /api/app/tracking/settings       {session_minutes?,
 *          suspicious_clicks_per_hour?,visitor_cookie_days?,
 *          attribution_days?} -> {ok,settings} (merge writer)
 *   POST   /api/app/tracking/policy         {window_days,model?,note?}
 *     -> {ok,policy,policies} (new saved version; old versions kept).
 *        model:'last_touch' is analytical only (owner 2026-12-30): it
 *        returns the current first-touch policy unchanged with
 *        analytical_only:true and creates no version.
 * Foreign ids answer 404; locked module 403 upgrade_required. */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const S = require('./service');
const IG = require('../integrations/service');
const { PIXEL_FORMATS } = require('../../core/site-settings');
const { seal } = require('../../core/secrets');

const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
const gate = (req, module) => S.assertModule(req.ent, module);
const manager = (req) => {
  if (!['owner', 'admin'].includes(req.tenantUser.role)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};
const settingsOf = (req) => req.tenant.settings || {};
async function saveSettings(req, patch) {
  const settings = { ...settingsOf(req), ...patch };
  await query('UPDATE saas_tenants SET settings=$2, updated_at=now() WHERE id=$1',
    [req.tenant.id, settings]);
  req.tenant.settings = settings;
  return settings;
}
const PIXEL_KEYS = Object.keys(PIXEL_FORMATS);
const pixelsOf = (req) => Object.fromEntries(
  PIXEL_KEYS.map(k => [k, (settingsOf(req).pixels || {})[k] || '']));
const TRACKING_DEFAULTS = { session_minutes: 30, suspicious_clicks_per_hour: 20,
  visitor_cookie_days: 180, attribution_days: 90 };
function trackingOf(settings) {
  const t = (settings && settings.tracking) || {};
  const legacy = (settings && settings.tracking_policy) || {};
  const prog = (settings && settings.affiliate) || {};
  // One source per meaning (key-collision fix): session/suspicious/cookie
  // live in settings.tracking; the old grouped form wrote tracking_policy
  // (suspicious_per_hour, cookie_days) and the affiliate program wrote
  // cookie_days for the attribution window. Read all, write tracking only.
  return {
    session_minutes: Number(t.session_minutes || legacy.session_minutes) || 30,
    suspicious_clicks_per_hour: Number(t.suspicious_clicks_per_hour
      || legacy.suspicious_per_hour) || 20,
    visitor_cookie_days: Number(t.visitor_cookie_days || legacy.cookie_days) || 180,
    attribution_days: Number(t.attribution_days || prog.cookie_days) || 90,
  };
}
/* Tenant webhook events: the shared tenant list plus the campaign events
 * admin offers (campaign.activated / campaign.expired). Tenant campaign
 * saves emit both with payload.tenant_id stamped (marketing-panel), and
 * the shared deliver() scopes delivery to that tenant's endpoints only. */
const TENANT_EVENTS = [...IG.TENANT_EVENTS,
  'campaign.activated', 'campaign.expired'];
const presentHook = (r) => ({ id: Number(r.id), name: r.name, url: r.url,
  events: r.events || [], active: !!r.active,
  sent: Number(r.sent || 0), failed: Number(r.failed || 0),
  created_at: r.created_at, updated_at: r.updated_at });

function mount(app, A) {
  app.get('/integrations', A(async (req) => {
    gate(req, 'integrations');
    const hooks = (await query(
      `SELECT e.*, (SELECT count(*) FROM webhook_deliveries d
          WHERE d.endpoint_id=e.id AND d.status='sent') AS sent,
        (SELECT count(*) FROM webhook_deliveries d
          WHERE d.endpoint_id=e.id AND d.status='failed') AS failed
       FROM webhook_endpoints e WHERE e.tenant_id=$1
       ORDER BY e.id LIMIT 50`, [req.tenant.id])).rows;
    return { ok: true, webhooks: hooks.map(presentHook),
      events: TENANT_EVENTS, pixels: pixelsOf(req),
      tracking: trackingOf(settingsOf(req)) };
  }));

  const saveHook = A(async (req) => {
    gate(req, 'integrations'); manager(req);
    const b = req.body || {};
    const name = S.clean(b.name, 120);
    if (!name) S.fail(400, 'name is required');
    if (!b.url) S.fail(400, 'url is required');
    // Same SSRF guard as admin: https, public host, default port only.
    const url = await IG.checkUrl(b.url).catch((e) => { throw e; });
    const events = [...new Set((Array.isArray(b.events) ? b.events : [])
      .map(e => S.clean(e, 60)).filter(Boolean))].slice(0, 20);
    if (!events.length) S.fail(400, 'at least one event is required');
    const bad = events.filter(e => !TENANT_EVENTS.includes(e));
    if (bad.length) S.fail(400, `unknown event ${bad.join(', ')}`);
    const wantedId = b.id == null ? null : idOf(b.id);
    const actor = `tenant:${req.tenantUser.email}`;
    return tx(async (db) => {
      if (wantedId) {
        const prev = (await db.query(
          'SELECT * FROM webhook_endpoints WHERE tenant_id=$1 AND id=$2',
          [req.tenant.id, wantedId])).rows[0];
        if (!prev) notFound('webhook');
        const secret = b.rotate_secret
          ? 'whsec_' + crypto.randomBytes(24).toString('base64url') : null;
        const row = (await db.query(
          `UPDATE webhook_endpoints SET name=$3, url=$4, events=$5, active=$6,
             secret_sealed=COALESCE($7, secret_sealed),
             secret=CASE WHEN $7 IS NULL THEN secret ELSE NULL END,
             updated_at=now()
           WHERE tenant_id=$1 AND id=$2 RETURNING *`,
          [req.tenant.id, wantedId, name, url, events, b.active !== false,
           secret ? seal(secret) : null])).rows[0];
        await S.auditSaas(db, actor, req.tenant.id, 'webhook.update',
          { webhook_id: Number(row.id), url, events, active: row.active,
            secret_rotated: !!secret });
        return { ok: true, item: presentHook(row),
          ...(secret ? { secret,
            note_ar: 'هذا هو مفتاح التوقيع الجديد؛ يظهر مرة واحدة فقط، احفظه عندك.' } : {}) };
      }
      const secret = 'whsec_' + crypto.randomBytes(24).toString('base64url');
      const row = (await db.query(
        `INSERT INTO webhook_endpoints(tenant_id, name, url, secret, secret_sealed,
           events, active, created_by)
         VALUES ($1,$2,$3,NULL,$4,$5,$6,$7) RETURNING *`,
        [req.tenant.id, name, url, seal(secret), events, b.active !== false, actor])).rows[0];
      await S.auditSaas(db, actor, req.tenant.id, 'webhook.create',
        { webhook_id: Number(row.id), url, events, active: row.active });
      return { ok: true, item: presentHook(row), secret,
        note_ar: 'هذا هو مفتاح التوقيع؛ يظهر مرة واحدة فقط، احفظه عندك.' };
    });
  });
  app.put('/integrations/webhooks', saveHook);
  app.post('/integrations/webhooks', saveHook);

  app.delete('/integrations/webhooks/:id', A(async (req) => {
    gate(req, 'integrations'); manager(req);
    const row = (await query(
      'DELETE FROM webhook_endpoints WHERE tenant_id=$1 AND id=$2 RETURNING id, url, events',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('webhook');
    await S.auditSaas({ query }, `tenant:${req.tenantUser.email}`, req.tenant.id,
      'webhook.delete', { webhook_id: Number(row.id), url: row.url, events: row.events });
    return { ok: true };
  }));

  app.get('/integrations/webhooks/:id/deliveries', A(async (req) => {
    gate(req, 'integrations');
    const hook = (await query(
      'SELECT id FROM webhook_endpoints WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!hook) notFound('webhook');
    const rows = (await query(
      `SELECT id, event_id, event_type, status, attempts, response_code,
         last_error, sent_at, created_at
       FROM webhook_deliveries WHERE endpoint_id=$1
       ORDER BY id DESC LIMIT 100`, [hook.id])).rows;
    return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id) })) };
  }));

  app.post('/integrations/webhooks/:id/test', A(async (req) => {
    gate(req, 'integrations'); manager(req);
    const ep = (await query(
      'SELECT * FROM webhook_endpoints WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!ep) notFound('webhook');
    let r;
    try {
      r = await IG.post(ep, { id: crypto.randomUUID(), type: 'test.ping',
        created_at: new Date().toISOString(),
        payload: { message: 'NX Orbit webhook test', tenant_id: Number(req.tenant.id) } });
    } catch (e) { r = { ok: false, code: null, error: e.message }; }
    await query(
      `INSERT INTO webhook_deliveries(endpoint_id, event_id, event_type, status,
         attempts, response_code, last_error, sent_at)
       VALUES ($1,$2,'test.ping',$3,1,$4,$5,CASE WHEN $3='sent' THEN now() END)`,
      [ep.id, crypto.randomUUID(), r.ok ? 'sent' : 'failed', r.code || null,
       r.ok ? null : String(r.error || `HTTP ${r.code}`).slice(0, 300)])
      .catch(() => null);
    await S.auditSaas({ query }, `tenant:${req.tenantUser.email}`, req.tenant.id,
      'webhook.test', { webhook_id: Number(ep.id), ok: !!r.ok,
        response_code: r.code || null });
    return { ok: !!r.ok, response_code: r.code || null,
      error: r.ok ? null : (r.error || `HTTP ${r.code}`) };
  }));

  app.get('/integrations/pixels', A(async (req) => {
    gate(req, 'integrations');
    return { ok: true, pixels: pixelsOf(req) };
  }));
  app.put('/integrations/pixels', A(async (req) => {
    gate(req, 'integrations'); manager(req);
    const b = req.body || {};
    const pixels = pixelsOf(req); // merge: absent fields keep their value
    for (const k of PIXEL_KEYS) {
      if (b[k] === undefined) continue;
      let v = String(b[k] || '').trim();
      // a pasted verification <meta> tag: keep only its content value
      const m = /content\s*=\s*["']([^"']+)["']/i.exec(v);
      if (m && /verification$/.test(k)) v = m[1].trim();
      if (v && !PIXEL_FORMATS[k].test(v)) S.fail(400, `${k} id format is not valid`);
      pixels[k] = v;
    }
    // Only settings.pixels changes; tracking (parameters, policies, …)
    // is preserved exactly as it was.
    await saveSettings(req, { pixels });
    await S.auditSaas({ query }, `tenant:${req.tenantUser.email}`, req.tenant.id,
      'settings.pixels', { set: PIXEL_KEYS.filter(k => pixels[k]) });
    return { ok: true, pixels };
  }));

  // ---------- tracking settings writers (admin tracking parity) ----------
  app.put('/tracking/settings', A(async (req) => {
    gate(req, 'tracking'); manager(req);
    const b = req.body || {};
    const cur = trackingOf(settingsOf(req));
    const next = { ...cur };
    const int = (k, lo, hi) => {
      if (b[k] === undefined) return;
      const v = parseInt(b[k], 10);
      if (!Number.isInteger(v) || v < lo || v > hi) S.fail(400, `${k} must be ${lo}..${hi}`);
      next[k] = v;
    };
    int('session_minutes', 5, 240);
    int('suspicious_clicks_per_hour', 3, 1000);
    int('visitor_cookie_days', 30, 395);
    int('attribution_days', 1, 365);
    const tracking = { ...(settingsOf(req).tracking || {}), ...next };
    const patch = { tracking };
    // Attribution window has one meaning: keep the affiliate program's
    // cookie_days mirror in step so no reader sees a different window.
    if (b.attribution_days !== undefined) {
      patch.affiliate = { ...(settingsOf(req).affiliate || {}),
        cookie_days: next.attribution_days };
    }
    await saveSettings(req, patch);
    await S.auditSaas({ query }, `tenant:${req.tenantUser.email}`, req.tenant.id,
      'settings.tracking', { ...next });
    return { ok: true, settings: next };
  }));

  app.post('/tracking/policy', A(async (req) => {
    gate(req, 'tracking'); manager(req);
    const b = req.body || {};
    const w = parseInt(b.window_days, 10);
    const model = b.model || 'first_valid_touch';
    if (model !== 'last_touch'
        && (!Number.isInteger(w) || w < 1 || w > 365)) {
      S.fail(400, 'window_days must be 1..365');
    }
    if (!['first_valid_touch', 'last_touch'].includes(model)) {
      S.fail(400, 'model must be first_valid_touch or last_touch');
    }
    if (model === 'last_touch') {
      // Owner decision 2026-12-30, identical to admin: commission stays
      // with the first referral. "Last source before purchase" is an
      // analytical reading only (analytics -> sources & campaigns); this
      // request changes NO policy, window or attribution.
      const t0 = settingsOf(req).tracking || {};
      const policies0 = Array.isArray(t0.policies) ? t0.policies : [];
      const cur = policies0.find(x => x && x.is_current) || policies0[policies0.length - 1]
        || { version: 1, model: 'first_valid_touch',
             window_days: t0.attribution_days || 90, is_current: true };
      return { ok: true, policy: cur, policies: policies0,
        requested_model: 'last_touch', analytical_only: true,
        commission_model: 'first_valid_touch',
        message: 'العمولة تبقى لأول إحالة كما هي. «آخر مصدر قبل الشراء» قراءة تحليلية فقط في التحليلات ← المصادر والحملات، ولا يغيّر الإسناد ولا مدته.' };
    }
    const t = settingsOf(req).tracking || {};
    const policies = Array.isArray(t.policies) ? [...t.policies] : [];
    const policy = { version: (policies.length
        ? Math.max(...policies.map(p => Number(p.version) || 0)) : 0) + 1,
      model, window_days: w, is_current: true,
      note: S.clean(b.note, 300), created_by: `tenant:${req.tenantUser.email}`,
      created_at: new Date().toISOString() };
    for (const p of policies) p.is_current = false;
    policies.push(policy);
    const tracking = { ...t, ...trackingOf(settingsOf(req)),
      attribution_days: w, policies };
    await saveSettings(req, { tracking,
      affiliate: { ...(settingsOf(req).affiliate || {}), cookie_days: w } });
    await S.auditSaas({ query }, `tenant:${req.tenantUser.email}`, req.tenant.id,
      'attribution_policy.create', { version: policy.version, window_days: w, model });
    return { ok: true, policy, policies };
  }));
}

module.exports = { mount, pixelsOf, trackingOf, TRACKING_DEFAULTS, PIXEL_KEYS,
  TENANT_EVENTS };
