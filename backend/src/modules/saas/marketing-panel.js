'use strict';
/* Marketing panel parity (2026-12-29): the tenant marketing pages are the
 * super-admin ones (tracking links, campaigns, analytics 360, landing
 * performance, verification center, marketers, referrals, affiliate
 * program), tenant-scoped, with admin-shaped APIs under /api/app/*:
 *   /tracking/links|destinations|config|stats, /campaigns(+pickers),
 *   /analytics/overview|visits|journey|funnel|breakdown|landing-performance,
 *   /verify/overview|catalog|claim|run|results|watchlists,
 *   /affiliates(+status/code/retire-code/finance), /referrals(+review),
 *   /affiliate-program(+terms), /affiliate-groups, /affiliate-page.
 *
 * Isolation: every query carries tenant_id; a foreign id answers 404.
 * Locked modules answer 403 upgrade_required and stay visible in the UI
 * with an upgrade prompt. Writes that change money or program rules need
 * owner/admin, exactly like the other parity panels.
 *
 * Honest tenant equivalents (named, not hidden):
 *   - Link destinations are the tenant's own storefront pages/products/
 *     plans/bookings/blog/forms (admin picks platform site sections).
 *   - Campaign pages/products are the tenant's storefront pages and
 *     orbit_products (migration 080 campaign_tenant_*).
 *   - Analytics money is the tenant's collected store orders (paid_at);
 *     commissions are tenant referral commissions. Nothing is estimated.
 *   - Referral money status keeps pending/approved/paid/rejected:
 *     approved is set only by a confirmed collected payment (applyCharge);
 *     the review dialog moves the richer stage and can reject/cancel/pay
 *     with a mandatory reason, never approve an unpaid referral.
 *   - Verification runs the free-only catalog through the shared verify
 *     service with a tenant actor; the tenant plan quota
 *     (verify_runs_month) is enforced before any run/claim. Platform
 *     quota allocation, the Monid key and catalog sync stay super-admin.
 *   - Program page texts/terms/contract are the tenant's own versioned
 *     rows (tenant_affiliate_terms), served on the tenant's own public
 *     program page (/{username}/affiliate, + /en, /terms) which takes
 *     marketer applications into this tenant only — the tenant twin of
 *     the admin /affiliate page, never a platform page copy. */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const S = require('./service');

const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
const gate = (req, module) => S.assertModule(req.ent, module);
const manager = (req) => {
  if (!['owner', 'admin'].includes(req.tenantUser.role)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};
const tidOf = (req) => Number(req.tenant.id);
const actorOf = (req) => `tenant:${req.tenantUser.email}`;
const settingsOf = (req) => req.tenant.settings || {};
async function saveSettings(req, patch) {
  const settings = { ...settingsOf(req), ...patch };
  await query('UPDATE saas_tenants SET settings=$2, updated_at=now() WHERE id=$1',
    [req.tenant.id, settings]);
  req.tenant.settings = settings;
  return settings;
}
const siteOrigin = () => (process.env.SITE_URL || 'https://orbit.nx.sa').replace(/\/$/, '');
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const cleanText = (v, max) => (v == null ? null
  : String(v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max) || null);

/* The tenant's own storefront pages, grouped like the admin destination
 * picker groups platform sections. Paths are orbit.nx.sa paths under the
 * tenant username, so a short link lands on the tenant page with its
 * tracking parameters intact. */
async function tenantPages(req) {
  const slug = req.tenant.slug;
  const base = `/${slug}`;
  const [products, plans, bookings, articles, forms] = await Promise.all([
    query(`SELECT slug, name_ar, name_en, kind FROM orbit_products
            WHERE tenant_id=$1 AND status='published' ORDER BY sort, id LIMIT 300`, [tidOf(req)]),
    query(`SELECT slug, name_ar FROM orbit_plans
            WHERE tenant_id=$1 AND status='published' ORDER BY sort, id LIMIT 100`, [tidOf(req)])
      .catch(() => ({ rows: [] })),
    query(`SELECT slug, name_ar FROM orbit_booking_services
            WHERE tenant_id=$1 AND status='published' ORDER BY sort, id LIMIT 100`, [tidOf(req)])
      .catch(() => ({ rows: [] })),
    query(`SELECT slug, title FROM content_items
            WHERE tenant_id=$1 AND stream='blog' AND kind='article' AND status='published'
            ORDER BY publish_at DESC NULLS LAST LIMIT 200`, [tidOf(req)]),
    query(`SELECT key, name FROM forms WHERE tenant_id=$1 AND status='active'
            ORDER BY updated_at DESC LIMIT 100`, [tidOf(req)]).catch(() => ({ rows: [] })),
  ]);
  const pg = (path, name, extra = {}) => ({ path, name, lang: 'ar', ...extra });
  const groups = [
    { key: 'store', name: 'صفحات منشأتك', name_en: 'Your pages', pages: [
      pg(`${base}/`, 'الصفحة الرئيسية'), pg(`${base}/products`, 'المنتجات والخدمات'),
      pg(`${base}/subscriptions`, 'الاشتراكات'), pg(`${base}/booking`, 'الحجوزات'),
      pg(`${base}/blog`, 'المدونة'), pg(`${base}/inquiry`, 'الاستفسار'),
      pg(`${base}/affiliate`, 'برنامج التسويق بالعمولة')] },
    { key: 'products', name: 'المنتجات والخدمات المنشورة', name_en: 'Published products',
      pages: products.rows.map(p => pg(`${base}/services/${p.slug}`, p.name_ar || p.slug,
        { product_slug: p.slug })) },
    { key: 'plans', name: 'باقات الاشتراك', name_en: 'Subscription plans',
      pages: plans.rows.map(p => pg(`${base}/subscribe/${p.slug}`, p.name_ar || p.slug)) },
    { key: 'bookings', name: 'خدمات الحجز', name_en: 'Booking services',
      pages: bookings.rows.map(p => pg(`${base}/booking/${p.slug}`, p.name_ar || p.slug)) },
    { key: 'blog', name: 'مقالات المدونة', name_en: 'Blog articles',
      pages: articles.rows.map(p => pg(`${base}/blog/${p.slug}`, p.title || p.slug)) },
    { key: 'forms', name: 'النماذج', name_en: 'Forms',
      pages: forms.rows.map(p => pg(`${base}/forms/${p.key}`, p.name || p.key)) },
  ];
  return { base, groups: groups.filter(g => g.pages.length),
    products: products.rows };
}
function checkTenantDestination(req, d) {
  const v = String(d || '').trim();
  const base = `/${req.tenant.slug}`;
  if (!/^\/[^/\s\\<>"'`][^\s\\<>"'`]*$/.test(v) && v !== base && v !== `${base}/`) {
    S.fail(400, 'الوجهة يجب أن تكون صفحة في منشأتك تبدأ بـ ' + base + ' دون روابط خارجية');
  }
  if (v !== base && !v.startsWith(`${base}/`)) {
    S.fail(400, 'الوجهة يجب أن تكون صفحة في منشأتك تبدأ بـ ' + base + ' دون روابط خارجية');
  }
  if (v.length > 500) S.fail(400, 'destination is too long');
  return v;
}

/* ---------------- tracking links (admin viewLinks/viewLink) ---------------- */
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id'];
const CLICK_IDS = ['gclid', 'fbclid', 'ttclid', 'msclkid', 'twclid', 'click_id', 'sub_id', 'tracking_id'];
function tenantParams(req) {
  const t = settingsOf(req).tracking || {};
  return Array.isArray(t.parameters) ? t.parameters : [];
}
function checkParams(req, p = {}) {
  if (typeof p !== 'object' || Array.isArray(p)) S.fail(400, 'params must be an object');
  const allow = new Set(tenantParams(req).filter(x => x.active).map(x => x.key));
  const out = {};
  for (const [k, v] of Object.entries(p)) {
    if (k === 'ref' || k === 'affiliate_id') S.fail(400, 'set the affiliate with affiliate_code, not a URL parameter');
    if (!UTM.includes(k) && !CLICK_IDS.includes(k) && !allow.has(k)) {
      S.fail(400, `parameter "${k}" is not allowed (add it to the custom tracking parameters first)`);
    }
    const c = S.clean(v, 200); if (c) out[k] = c;
  }
  return out;
}
const LINK_SELECT = `SELECT l.*, ac.code AS affiliate_code,
  (SELECT count(*) FROM tracking_events e WHERE e.link_id=l.id AND e.type='short_link_click') AS clicks,
  (SELECT count(*) FROM tracking_events e WHERE e.link_id=l.id AND e.type='short_link_click'
     AND NOT e.is_bot AND NOT e.suspicious) AS human_clicks,
  (SELECT count(*) FROM visits v WHERE v.link_id=l.id AND v.tenant_id=l.tenant_id AND NOT v.is_bot) AS visits
  FROM tracking_links l LEFT JOIN affiliate_codes ac ON ac.id=l.affiliate_code_id`;
const presentLink = (l) => ({ id: Number(l.id), code: l.code,
  short_url: `${siteOrigin()}/go/${l.code}`, name: l.name, destination: l.destination,
  page_id: null, campaign_id: l.campaign_id && Number(l.campaign_id),
  affiliate_code: l.affiliate_code || null, params: l.params || {}, channel: l.channel,
  status: l.status, expires_at: l.expires_at, created_by: l.created_by,
  created_at: l.created_at, updated_at: l.updated_at,
  ...(l.clicks != null ? { clicks: Number(l.clicks), human_clicks: Number(l.human_clicks),
    visits: Number(l.visits || 0) } : {}) });
async function resolveTenantCode(db, req, code) {
  if (!code) return null;
  const c = (await db.query(
    `SELECT c.id, c.code, c.status FROM affiliate_codes c
       JOIN affiliate_profiles p ON p.id=c.profile_id
      WHERE p.tenant_id=$1 AND upper(c.code)=upper($2)`,
    [tidOf(req), String(code)])).rows[0];
  if (!c || c.status === 'retired') S.fail(400, 'unknown affiliate code for your business');
  return c;
}
const LINK_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const newLinkCode = () => Array.from(crypto.randomBytes(6),
  b => LINK_CODE_CHARS[b % LINK_CODE_CHARS.length]).join('');

function mountTracking(app, A) {
  app.get('/tracking/links', A(async (req) => {
    gate(req, 'tracking');
    const f = req.query || {};
    const args = [tidOf(req)]; const where = ['l.tenant_id=$1'];
    if (f.status) { args.push(String(f.status)); where.push(`l.status=$${args.length}`); }
    if (f.page) { args.push(String(f.page)); where.push(`l.destination=$${args.length}`); }
    if (f.q) { args.push(`%${String(f.q).slice(0, 80)}%`);
      where.push(`(l.name ILIKE $${args.length} OR l.code ILIKE $${args.length} OR l.destination ILIKE $${args.length})`); }
    const limit = Math.min(Math.max(parseInt(f.limit, 10) || 100, 1), 500);
    const rows = (await query(
      `${LINK_SELECT} WHERE ${where.join(' AND ')} ORDER BY l.created_at DESC LIMIT ${limit}`,
      args)).rows;
    return { ok: true, items: rows.map(presentLink) };
  }));
  app.post('/tracking/links', A(async (req) => {
    gate(req, 'tracking'); manager(req);
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) S.fail(400, 'اسم الرابط مطلوب');
    const destination = checkTenantDestination(req,
      b.destination || (b.page ? `/${req.tenant.slug}${String(b.page).startsWith('/') ? '' : '/'}${b.page}` : null));
    const params = checkParams(req, b.params || {});
    const expires = b.expires_at ? new Date(b.expires_at) : null;
    if (expires && Number.isNaN(expires.getTime())) S.fail(400, 'invalid expires_at');
    return tx(async (db) => {
      const aff = await resolveTenantCode(db, req, b.affiliate_code);
      let campaignId = null;
      if (b.campaign_id) {
        const c = (await db.query('SELECT id FROM campaigns WHERE tenant_id=$1 AND id=$2',
          [tidOf(req), idOf(b.campaign_id) || 0])).rows[0];
        if (!c) notFound('campaign');
        campaignId = c.id;
      }
      let row;
      for (let i = 0; i < 6 && !row; i++) {
        const code = b.code ? String(b.code) : newLinkCode();
        if (!/^[A-Za-z0-9]{4,16}$/.test(code)) S.fail(400, 'code must be 4-16 letters/digits');
        const r = await db.query(
          `INSERT INTO tracking_links(tenant_id, code, name, destination, campaign_id,
             affiliate_code_id, params, channel, expires_at, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (code) DO NOTHING RETURNING *`,
          [tidOf(req), code, S.clean(b.name, 160), destination, campaignId,
           aff ? aff.id : null, params, S.clean(b.channel, 60), expires, actorOf(req)]);
        row = r.rows[0];
        if (!row && b.code) S.fail(409, 'this short code is taken', 'conflict');
      }
      await S.auditSaas(db, actorOf(req), tidOf(req), 'tracking_link.create',
        { id: Number(row.id), code: row.code, destination });
      return { ok: true, ...presentLink({ ...row, affiliate_code: aff && aff.code }) };
    });
  }));
  app.get('/tracking/links/:id', A(async (req) => {
    gate(req, 'tracking');
    const l = (await query(`${LINK_SELECT} WHERE l.tenant_id=$1 AND l.id=$2`,
      [tidOf(req), idOf(req.params.id) || 0])).rows[0];
    if (!l) notFound('tracking link');
    const history = (await query(
      'SELECT before, after, changed_by, changed_at FROM tracking_link_history WHERE link_id=$1 ORDER BY id DESC',
      [l.id])).rows;
    return { ok: true, ...presentLink(l), history };
  }));
  app.patch('/tracking/links/:id', A(async (req) => {
    gate(req, 'tracking'); manager(req);
    const b = req.body || {};
    return tx(async (db) => {
      const l = (await db.query(
        'SELECT * FROM tracking_links WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
        [tidOf(req), idOf(req.params.id) || 0])).rows[0];
      if (!l) notFound('tracking link');
      const next = { name: l.name, destination: l.destination, params: l.params,
        status: l.status, expires_at: l.expires_at, channel: l.channel };
      if (b.name) next.name = S.clean(b.name, 160);
      if (b.destination) next.destination = checkTenantDestination(req, b.destination);
      if (b.params) next.params = checkParams(req, b.params);
      if (b.status) {
        if (!['active', 'paused', 'archived'].includes(b.status)) S.fail(400, 'invalid status');
        next.status = b.status;
      }
      if (b.expires_at !== undefined) next.expires_at = b.expires_at ? new Date(b.expires_at) : null;
      if (b.channel !== undefined) next.channel = S.clean(b.channel, 60);
      if (b.affiliate_code !== undefined) {
        S.fail(400, 'the affiliate of a link cannot change (create a new link)');
      }
      const before = { name: l.name, destination: l.destination, params: l.params,
        status: l.status, expires_at: l.expires_at, channel: l.channel };
      const row = (await db.query(
        `UPDATE tracking_links SET name=$3, destination=$4, params=$5, status=$6,
           expires_at=$7, channel=$8, updated_at=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING *`,
        [tidOf(req), l.id, next.name, next.destination, next.params, next.status,
         next.expires_at, next.channel])).rows[0];
      await db.query(
        'INSERT INTO tracking_link_history(link_id, before, after, changed_by) VALUES ($1,$2,$3,$4)',
        [l.id, before, next, actorOf(req)]);
      await S.auditSaas(db, actorOf(req), tidOf(req), 'tracking_link.update',
        { id: Number(l.id), before, after: next });
      const aff = row.affiliate_code_id && (await db.query(
        'SELECT code FROM affiliate_codes WHERE id=$1', [row.affiliate_code_id])).rows[0];
      return { ok: true, ...presentLink({ ...row, affiliate_code: aff && aff.code }) };
    });
  }));
  app.get('/tracking/destinations', A(async (req) => {
    gate(req, 'tracking');
    const { groups } = await tenantPages(req);
    return { ok: true, groups,
      note: 'Pass a storefront path as destination; it must stay inside your own pages.' };
  }));
  app.get('/tracking/config', A(async (req) => {
    gate(req, 'tracking');
    const prog = settingsOf(req).affiliate || {};
    const t = settingsOf(req).tracking || {};
    const savedPolicies = Array.isArray(t.policies) && t.policies.length
      ? [...t.policies].sort((a, b) => (b.version || 0) - (a.version || 0)) : null;
    return { ok: true,
      policies: savedPolicies || [{ version: 1, model: 'first_valid_touch',
        window_days: Math.min(365, Math.max(1, parseInt(t.attribution_days || prog.cookie_days, 10) || 90)),
        is_current: true, note: 'مدة إسناد برنامجك', created_by: null, created_at: null }],
      parameters: tenantParams(req),
      settings: { session_minutes: t.session_minutes || 30,
        suspicious_clicks_per_hour: t.suspicious_clicks_per_hour || 20,
        visitor_cookie_days: t.visitor_cookie_days || 180,
        attribution_days: t.attribution_days || prog.cookie_days || 90 },
      standard_parameters: { utm: UTM, click_ids: CLICK_IDS, affiliate: ['ref'] } };
  }));
  app.post('/tracking/parameters', A(async (req) => {
    gate(req, 'tracking'); manager(req);
    const b = req.body || {};
    const key = String(b.key || '');
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(key)) S.fail(400, 'key must be lowercase letters, digits or _');
    if ([...UTM, ...CLICK_IDS, 'ref', 'affiliate_id'].includes(key)) {
      S.fail(400, `${key} is a standard parameter already`);
    }
    const params = tenantParams(req).map(x => ({ ...x }));
    const at = params.findIndex(x => x.key === key);
    if (b.action === 'upsert') {
      const row = { key, description: S.clean(b.description, 200), active: true };
      if (at >= 0) params[at] = row; else params.push(row);
    } else if (b.action === 'deactivate') {
      if (at < 0) notFound('parameter');
      params[at].active = false;
    } else S.fail(400, 'action must be upsert or deactivate');
    await saveSettings(req, { tracking: { ...(settingsOf(req).tracking || {}), parameters: params } });
    return { ok: true, parameters: params };
  }));
  app.get('/tracking/stats', A(async (req) => {
    gate(req, 'tracking');
    const f = req.query || {};
    const days = Math.min(Math.max(parseInt(f.days, 10) || 30, 1), 365);
    const args = [tidOf(req), days];
    let visitF = ''; let eventF = ''; let touchF = '';
    if (f.link) {
      const l = (await query('SELECT id FROM tracking_links WHERE tenant_id=$1 AND id=$2',
        [tidOf(req), idOf(f.link) || 0])).rows[0];
      if (!l) notFound('link');
      args.push(l.id);
      visitF = ` AND link_id=$${args.length}`;
      eventF = ` AND e.link_id=$${args.length}`;
      touchF = ` AND t.link_id=$${args.length}`;
    } else if (f.page) {
      args.push(String(f.page));
      visitF = ` AND landing_path=$${args.length}`;
      eventF = ` AND e.path=$${args.length}`;
      touchF = ' AND false';
    }
    const [visits, events, sources, touches] = await Promise.all([
      query(`SELECT count(*)::int AS visits, count(DISTINCT visitor_id)::int AS visitors,
               count(*) FILTER (WHERE is_bot)::int AS bot_visits
              FROM visits WHERE tenant_id=$1
               AND started_at > now() - make_interval(days => $2)${visitF}`, args),
      query(`SELECT e.type, count(*) FILTER (WHERE NOT e.is_bot AND NOT e.suspicious)::int AS n,
               count(*) FILTER (WHERE e.is_bot OR e.suspicious)::int AS filtered
              FROM tracking_events e JOIN visits v ON v.id=e.visit_id
             WHERE v.tenant_id=$1 AND e.at > now() - make_interval(days => $2)${eventF}
             GROUP BY e.type ORDER BY e.type`, args),
      query(`SELECT COALESCE(utm_source, referrer_host, 'direct') AS source,
               count(*)::int AS visits FROM visits
              WHERE tenant_id=$1 AND NOT is_bot
               AND started_at > now() - make_interval(days => $2)${visitF}
              GROUP BY 1 ORDER BY 2 DESC LIMIT 15`, args),
      query(`SELECT t.outcome, count(*)::int AS n FROM attribution_touchpoints t
               JOIN affiliate_profiles p ON p.id=t.profile_id
              WHERE p.tenant_id=$1 AND t.at > now() - make_interval(days => $2)${touchF}
              GROUP BY t.outcome ORDER BY t.outcome`, args),
    ]);
    return { ok: true, days, ...visits.rows[0], events: events.rows,
      sources: sources.rows, affiliate_touches: touches.rows };
  }));
}

/* ---------------- campaigns (admin viewCampaigns/viewCampaign) ---------------- */
const CSTATUSES = ['draft', 'active', 'paused', 'ended'];
async function presentCampaign(db, req, c, withSets) {
  const out = { id: Number(c.id), slug: c.slug, name: c.name, objective: c.objective,
    status: c.status, starts_at: c.starts_at, ends_at: c.ends_at, strategy: c.strategy || {},
    channel: (c.strategy || {}).channel || '',
    cost_amount: c.cost_amount == null ? null : Number(c.cost_amount),
    currency: c.currency, created_at: c.created_at, updated_at: c.updated_at };
  if (withSets) {
    const pages = (await db.query(
      'SELECT path, label FROM campaign_tenant_pages WHERE campaign_id=$1 ORDER BY path',
      [c.id])).rows;
    const products = (await db.query(
      `SELECT p.id, p.slug, p.name_ar, p.name_en FROM campaign_tenant_products cp
         JOIN orbit_products p ON p.id=cp.product_id AND p.tenant_id=$2
        WHERE cp.campaign_id=$1 ORDER BY p.id`, [c.id, tidOf(req)])).rows;
    out.pages = pages.map(p => ({ id: p.path, path: p.path, slug: p.path,
      internal_name: p.label || p.path, lang: 'ar' }));
    out.products = products.map(p => ({ ...p, id: Number(p.id) }));
  }
  return out;
}
function mountCampaigns(app, A) {
  app.get('/campaigns/pickers', A(async (req) => {
    gate(req, 'campaigns');
    const { groups, products } = await tenantPages(req);
    return { ok: true,
      pages: groups.flatMap(g => g.pages.map(p => ({ id: p.path, path: p.path,
        slug: p.path, internal_name: p.name, lang: p.lang, group: g.name }))),
      products: products.map(p => ({ id: null, slug: p.slug, name_ar: p.name_ar })) };
  }));
  app.get('/campaigns', A(async (req) => {
    gate(req, 'campaigns');
    const status = req.query && req.query.status;
    const rows = (await query(
      `SELECT c.*, (SELECT count(*)::int FROM campaign_tenant_pages cp
                      WHERE cp.campaign_id=c.id) AS pages
         FROM campaigns c WHERE c.tenant_id=$1 ${status ? 'AND c.status=$2' : ''}
        ORDER BY c.updated_at DESC LIMIT 300`,
      status ? [tidOf(req), String(status)] : [tidOf(req)])).rows;
    const items = [];
    for (const c of rows) items.push({ ...(await presentCampaign({ query }, req, c, false)),
      pages: c.pages });
    return { ok: true, items };
  }));
  const save = async (req, ref) => {
    gate(req, 'campaigns'); manager(req);
    const b = req.body || {};
    return tx(async (db) => {
      const prev = ref ? (await db.query(
        'SELECT * FROM campaigns WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
        [tidOf(req), idOf(ref) || 0])).rows[0] : null;
      if (ref && !prev) notFound('campaign');
      const slug = prev ? prev.slug : String(b.slug || '').trim().toLowerCase();
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) {
        S.fail(400, 'slug must be lowercase letters, digits and dashes');
      }
      const name = b.name !== undefined ? S.clean(b.name, 160) : prev && prev.name;
      if (!name) S.fail(400, 'name is required');
      const status = b.status || (prev ? prev.status : 'draft');
      if (!CSTATUSES.includes(status)) S.fail(400, `status must be one of ${CSTATUSES.join(', ')}`);
      const ts = (v, f) => {
        if (v == null || v === '') return null;
        const d = new Date(v); if (Number.isNaN(d.getTime())) S.fail(400, `${f} must be a date`);
        return d.toISOString();
      };
      const starts = b.starts_at !== undefined ? ts(b.starts_at, 'starts_at') : prev && prev.starts_at;
      const ends = b.ends_at !== undefined ? ts(b.ends_at, 'ends_at') : prev && prev.ends_at;
      if (starts && ends && ends < starts) S.fail(400, 'ends_at is before starts_at');
      const strategy = { ...((prev && prev.strategy) || {}),
        ...(b.strategy && typeof b.strategy === 'object' && !Array.isArray(b.strategy) ? b.strategy : {}),
        ...(b.channel !== undefined ? { channel: S.clean(b.channel, 80) || '' } : {}) };
      if (JSON.stringify(strategy).length > 20000) S.fail(400, 'strategy is too large');
      const currency = String(b.currency || (prev && prev.currency) || 'SAR').toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) S.fail(400, 'currency must be a 3-letter code');
      const cost = b.cost_amount !== undefined
        ? (b.cost_amount === null || b.cost_amount === '' ? null : S.money(b.cost_amount))
        : prev && prev.cost_amount;
      if (cost != null && cost < 0) S.fail(400, 'cost_amount must be zero or more');
      let id;
      if (prev) {
        await db.query(
          `UPDATE campaigns SET name=$3, objective=$4, status=$5, starts_at=$6, ends_at=$7,
             strategy=$8, cost_amount=$9, currency=$10, updated_at=now()
            WHERE tenant_id=$1 AND id=$2`,
          [tidOf(req), prev.id, name,
           b.objective !== undefined ? S.clean(b.objective, 500) : prev.objective,
           status, starts, ends, strategy, cost, currency]);
        id = prev.id;
      } else {
        if ((await db.query('SELECT 1 FROM campaigns WHERE tenant_id=$1 AND slug=$2',
          [tidOf(req), slug])).rows[0]) S.fail(409, 'slug already used', 'conflict');
        id = (await db.query(
          `INSERT INTO campaigns(tenant_id, slug, name, objective, status, starts_at, ends_at,
             strategy, cost_amount, currency) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           RETURNING id`,
          [tidOf(req), slug, name, S.clean(b.objective, 500), status, starts, ends,
           strategy, cost, currency])).rows[0].id;
      }
      if (b.page_ids !== undefined) {
        const paths = [...new Set((b.page_ids || []).map(String))].slice(0, 200);
        for (const p of paths) checkTenantDestination(req, p);
        await db.query('DELETE FROM campaign_tenant_pages WHERE campaign_id=$1', [id]);
        for (const p of paths) {
          await db.query(
            'INSERT INTO campaign_tenant_pages(campaign_id, path, label) VALUES ($1,$2,$3)',
            [id, p, p]);
        }
      }
      if (b.product_ids !== undefined) {
        const slugs = [...new Set((b.product_ids || []).map(String))].slice(0, 200);
        const found = slugs.length ? (await db.query(
          'SELECT id, slug FROM orbit_products WHERE tenant_id=$1 AND slug = ANY($2::text[])',
          [tidOf(req), slugs])).rows : [];
        if (found.length !== slugs.length) S.fail(400, 'unknown product in product_ids');
        await db.query('DELETE FROM campaign_tenant_products WHERE campaign_id=$1', [id]);
        for (const p of found) {
          await db.query(
            'INSERT INTO campaign_tenant_products(campaign_id, product_id) VALUES ($1,$2)',
            [id, p.id]);
        }
      }
      await S.auditSaas(db, actorOf(req), tidOf(req),
        prev ? 'campaign.update' : 'campaign.create', { id: Number(id), slug, status });
      // Campaign webhook events, tenant-stamped like every tenant event so
      // delivery reaches only this business's endpoints (final sweep):
      // activation mirrors admin; ending a campaign is its expiry.
      const { emit } = require('../../core/events');
      if (status === 'active' && (!prev || prev.status !== 'active')) {
        await emit(db, 'campaign.activated', { aggregateType: 'campaign',
          aggregateId: id, payload: { campaign_id: Number(id), slug,
            tenant_id: tidOf(req) } });
      }
      if (status === 'ended' && prev && prev.status !== 'ended') {
        await emit(db, 'campaign.expired', { aggregateType: 'campaign',
          aggregateId: id, payload: { campaign_id: Number(id), slug,
            tenant_id: tidOf(req) } });
      }
      const row = (await db.query('SELECT * FROM campaigns WHERE tenant_id=$1 AND id=$2',
        [tidOf(req), id])).rows[0];
      return { ok: true, ...(await presentCampaign(db, req, row, true)) };
    });
  };
  app.post('/campaigns', A(async (req) => save(req, null)));
  app.get('/campaigns/:id', A(async (req) => {
    gate(req, 'campaigns');
    const c = (await query('SELECT * FROM campaigns WHERE tenant_id=$1 AND id=$2',
      [tidOf(req), idOf(req.params.id) || 0])).rows[0];
    if (!c) notFound('campaign');
    return { ok: true, ...(await presentCampaign({ query }, req, c, true)) };
  }));
  app.put('/campaigns/:id', A(async (req) => save(req, req.params.id)));
}

/* ---------------- analytics (admin viewAnalytics/viewLandingPerformance) ----------------
 * Same shapes as modules/analytics explorer+service, tenant-scoped:
 * visits/leads/orders of this tenant only, Riyadh days, bots excluded,
 * money = collected store orders by paid_at. */
const TZ = 'Asia/Riyadh';
const D0 = `($2::date::timestamp AT TIME ZONE '${TZ}')`;
const D1 = `(($3::date + 1)::timestamp AT TIME ZONE '${TZ}')`;
const DAY = (col) => `(${col} AT TIME ZONE '${TZ}')::date`;
const NORM = (col) => `NULLIF(split_part(split_part(${col}, '?', 1), '#', 1), '')`;
const ASOURCE = `lower(COALESCE(NULLIF(v.utm_source,''), NULLIF(v.referrer_host,''), 'direct'))`;
const ADEVICE = `CASE WHEN v.ua ~* '(ipad|tablet)' THEN 'tablet' WHEN v.ua ~* '(mobi|android|iphone)' THEN 'mobile' ELSE 'desktop' END`;
const ABROWSER = `CASE WHEN v.ua ~* 'edg/' THEN 'Edge' WHEN v.ua ~* '(opr/|opera)' THEN 'Opera' WHEN v.ua ~* 'samsungbrowser' THEN 'Samsung Internet'
  WHEN v.ua ~* '(crios|chrome/)' THEN 'Chrome' WHEN v.ua ~* '(fxios|firefox/)' THEN 'Firefox' WHEN v.ua ~* 'safari/' THEN 'Safari' ELSE 'Other' END`;
const AOS = `CASE WHEN v.ua ~* '(iphone|ipad|ipod)' THEN 'iOS' WHEN v.ua ~* 'android' THEN 'Android' WHEN v.ua ~* 'windows' THEN 'Windows'
  WHEN v.ua ~* '(mac os|macintosh)' THEN 'macOS' WHEN v.ua ~* 'linux' THEN 'Linux' ELSE 'Other' END`;
const AI_RE = '(chatgpt|openai|perplexity|claude|gemini|copilot|you\\.com|phind)';
const SOCIAL_RE = '(facebook|instagram|^t\\.co$|twitter|^x\\.com$|linkedin|lnkd\\.in|tiktok|snapchat|youtube|pinterest|reddit|whatsapp|telegram|threads)';
const SEARCH_RE = '(google\\.|bing\\.|yahoo\\.|duckduckgo|yandex|baidu|ecosia|naver|search\\.brave)';
const ACHANNEL = `CASE
  WHEN EXISTS (SELECT 1 FROM attribution_touchpoints t WHERE t.visit_id = v.id) THEN 'affiliate'
  WHEN lower(COALESCE(v.utm_medium,'')) ~ '^(cpc|ppc|paid|paid[_-]?social|paidsearch|display|cpm|ads?|banner)$'
    OR v.click_ids ?| array['gclid','fbclid','ttclid','msclkid','twclid'] THEN 'paid'
  WHEN lower(COALESCE(v.utm_medium,'')) ~ '^(e-?mail|newsletter)$' THEN 'email'
  WHEN lower(COALESCE(v.utm_source,'')) ~ '${AI_RE}' OR COALESCE(v.referrer_host,'') ~* '${AI_RE}' THEN 'ai'
  WHEN lower(COALESCE(v.utm_medium,'')) ~ '^(social|social[_-]?media|sm|organic[_-]?social)$' OR lower(COALESCE(v.utm_source,'')) ~ '${SOCIAL_RE}'
    OR COALESCE(v.referrer_host,'') ~* '${SOCIAL_RE}' THEN 'social'
  WHEN NULLIF(v.utm_source,'') IS NOT NULL THEN 'campaign'
  WHEN COALESCE(v.referrer_host,'') ~* '${SEARCH_RE}' THEN 'organic'
  WHEN NULLIF(v.referrer_host,'') IS NOT NULL THEN 'referral'
  ELSE 'direct' END`;
const ACHANNELS = ['direct', 'organic', 'ai', 'social', 'email', 'paid', 'campaign', 'affiliate', 'referral'];
const AKIND = (col) => `CASE WHEN ${col} ~ '/blog(/|$)' THEN 'blog'
  WHEN ${col} ~ '/forms(/|$)' THEN 'site' ELSE 'site' END`;
const todayRiyadh = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function anRange(f = {}) {
  const to = f.to ? String(f.to) : todayRiyadh();
  const from = f.from ? String(f.from) : addDays(to, -29);
  for (const d of [from, to]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) S.fail(400, 'from/to must be YYYY-MM-DD');
  }
  if (from > to) S.fail(400, 'from is after to');
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  if (days > 732) S.fail(400, 'range is limited to two years');
  return { from, to, days, prev: { from: addDays(from, -days), to: addDays(from, -1) } };
}
const FILTER_KEYS = ['source', 'medium', 'campaign', 'content', 'term', 'channel',
  'path', 'entry', 'device', 'country', 'kind', 'lang', 'visitor'];
/* Args are always [$1 tenant, $2 from, $3 to, ...filters]. */
function anFilters(f = {}) {
  const args = []; const w = [];
  const p = (v) => { args.push(v); return `$${args.length + 3}`; };
  const str = (k, max = 200) => (f[k] == null || f[k] === '' ? null : String(f[k]).slice(0, max));
  const eqLower = (expr, v) => (v === '(none)'
    ? `NULLIF(${expr},'') IS NULL` : `lower(${expr}) = lower(${p(v)})`);
  if (str('source')) w.push(`${ASOURCE} = lower(${p(str('source'))})`);
  if (str('medium')) w.push(eqLower('v.utm_medium', str('medium')));
  if (str('campaign')) w.push(eqLower('v.utm_campaign', str('campaign')));
  if (str('content')) w.push(eqLower('v.utm_content', str('content')));
  if (str('term')) w.push(eqLower('v.utm_term', str('term')));
  if (str('channel')) {
    if (!ACHANNELS.includes(str('channel'))) S.fail(400, `channel must be one of ${ACHANNELS.join(', ')}`);
    w.push(`(${ACHANNEL}) = ${p(str('channel'))}`);
  }
  if (str('path', 300)) { const x = p(str('path', 300));
    w.push(`(${NORM('v.landing_path')} = ${x} OR EXISTS (SELECT 1 FROM tracking_events e2
      WHERE e2.visit_id = v.id AND e2.type = 'page_view' AND ${NORM('e2.path')} = ${x}))`); }
  if (str('entry', 300)) w.push(`${NORM('v.landing_path')} = ${p(str('entry', 300))}`);
  if (str('device')) {
    if (!['mobile', 'desktop', 'tablet'].includes(str('device'))) S.fail(400, 'device must be mobile, desktop or tablet');
    w.push(`(${ADEVICE}) = ${p(str('device'))}`);
  }
  if (str('country')) w.push(str('country') === '(none)' ? 'v.country IS NULL'
    : `v.country = upper(${p(str('country', 2))})`);
  if (str('kind')) {
    if (!['site', 'landing', 'affiliate', 'blog'].includes(str('kind'))) S.fail(400, 'kind must be site, landing, affiliate or blog');
    w.push(`(${AKIND(NORM("COALESCE(v.landing_path,'')"))}) = ${p(str('kind'))}`);
  }
  if (str('lang')) {
    if (!['ar', 'en'].includes(str('lang'))) S.fail(400, 'lang must be ar or en');
    w.push(`v.landing_path ~ ${p(`/${str('lang')}(/|$)`)}`);
  }
  if (str('visitor')) {
    if (!/^[0-9a-f-]{36}$/i.test(str('visitor'))) S.fail(400, 'invalid visitor id');
    w.push(`v.visitor_id = ${p(str('visitor'))}::uuid`);
  }
  const active = Object.fromEntries(FILTER_KEYS.filter(k => str(k, 300)).map(k => [k, str(k, 300)]));
  return { args, where: w.length ? ' AND ' + w.join(' AND ') : '', any: w.length > 0, active };
}
const AVISITS = (fl) => `FROM visits v WHERE v.tenant_id=$1 AND NOT v.is_bot
  AND v.started_at >= ${D0} AND v.started_at < ${D1}${fl.where}`;
const ALEADS = (fl) => `FROM hub_leads l WHERE l.tenant_id=$1 AND l.status <> 'spam'
  AND l.duplicate_of IS NULL AND l.deleted_at IS NULL AND l.merged_into_id IS NULL
  AND l.created_at >= ${D0} AND l.created_at < ${D1}
  ${fl.any ? `AND EXISTS (SELECT 1 FROM visits v WHERE v.id = l.visit_id AND v.tenant_id=$1${fl.where})` : ''}`;
async function anKpis(req, fl, from, to) {
  const a = [tidOf(req), from, to, ...fl.args];
  const V = AVISITS(fl);
  const [t, ld, pay] = await Promise.all([
    query(`WITH sv AS (SELECT v.id, v.visitor_id, v.started_at, v.last_activity_at ${V}),
      ev AS (SELECT e.visit_id, count(*) FILTER (WHERE e.type = 'page_view')::int AS pv,
        count(*) FILTER (WHERE e.type IN ('cta_click','form_start','whatsapp_click','form_submit','outbound_click'))::int AS act,
        count(*) FILTER (WHERE e.type = 'cta_click')::int AS cta,
        count(*) FILTER (WHERE e.type = 'whatsapp_click')::int AS wa,
        count(*) FILTER (WHERE e.type = 'form_start')::int AS fs,
        count(*) FILTER (WHERE e.type = 'form_submit')::int AS fsub
        FROM tracking_events e WHERE e.visit_id IN (SELECT id FROM sv) AND NOT e.is_bot GROUP BY 1)
      SELECT count(*)::int AS visits, count(DISTINCT sv.visitor_id)::int AS visitors,
        count(DISTINCT sv.visitor_id) FILTER (WHERE vi.first_seen_at >= ${D0})::int AS new_visitors,
        COALESCE(sum(CASE WHEN COALESCE(ev.pv,0) > 0 THEN ev.pv ELSE 1 END), 0)::int AS page_views,
        count(*) FILTER (WHERE COALESCE(ev.pv, 0) <= 1 AND COALESCE(ev.act, 0) = 0)::int AS bounces,
        round(avg(EXTRACT(EPOCH FROM sv.last_activity_at - sv.started_at)) FILTER (WHERE sv.last_activity_at > sv.started_at))::int AS avg_duration,
        COALESCE(sum(ev.cta), 0)::int AS cta_clicks, COALESCE(sum(ev.wa), 0)::int AS whatsapp_clicks,
        COALESCE(sum(ev.fs), 0)::int AS form_starts, COALESCE(sum(ev.fsub), 0)::int AS form_submits
      FROM sv LEFT JOIN ev ON ev.visit_id = sv.id LEFT JOIN visitors vi ON vi.id = sv.visitor_id`, a),
    query(`SELECT count(*)::int AS leads,
        count(*) FILTER (WHERE l.status IN ('qualified','converted'))::int AS qualified,
        count(*) FILTER (WHERE l.status = 'converted')::int AS customers,
        count(*) FILTER (WHERE l.source = 'form')::int AS form_leads,
        count(*) FILTER (WHERE l.source = 'whatsapp')::int AS whatsapp_leads,
        count(*) FILTER (WHERE l.affiliate_profile_id IS NOT NULL)::int AS affiliate_leads,
        count(*) FILTER (WHERE l.visit_id IS NOT NULL)::int AS leads_with_visit
      ${ALEADS(fl)}`, a),
    query(`SELECT count(*)::int AS payments, COALESCE(sum(o.total), 0) AS collected
      FROM orbit_orders o WHERE o.tenant_id=$1 AND o.paid_at IS NOT NULL
       AND o.paid_at >= ${D0} AND o.paid_at < ${D1}
       ${fl.any ? `AND EXISTS (SELECT 1 FROM form_submissions s
          JOIN hub_leads l ON l.id = s.lead_id
          JOIN visits v ON v.id = l.visit_id
          WHERE s.id = o.submission_id AND v.tenant_id=$1${fl.where})` : ''}`, a),
  ]);
  const x = t.rows[0]; const l = ld.rows[0];
  return { visits: x.visits, visitors: x.visitors, new_visitors: x.new_visitors,
    returning_visitors: Math.max(0, x.visitors - x.new_visitors),
    page_views: x.page_views,
    pages_per_visit: x.visits ? Math.round((x.page_views / x.visits) * 10) / 10 : null,
    bounces: x.bounces, bounce_rate: pct(x.bounces, x.visits),
    avg_duration_seconds: x.avg_duration, cta_clicks: x.cta_clicks,
    whatsapp_clicks: x.whatsapp_clicks, form_starts: x.form_starts,
    form_submits: x.form_submits, ...l,
    visitor_to_lead: pct(l.leads_with_visit, x.visitors), lead_to_customer: pct(l.customers, l.leads),
    payments: pay.rows[0].payments, collected: String(pay.rows[0].collected), currency: 'SAR' };
}
async function anVisits(req, f = {}) {
  const r = anRange(f); const fl = anFilters(f);
  const limit = Math.min(100, Math.max(1, parseInt(f.limit, 10) || 30));
  const a = [tidOf(req), r.from, r.to, ...fl.args];
  let before = '';
  if (f.before) {
    if (!/^\d+$/.test(String(f.before))) S.fail(400, 'before must be a visit id');
    a.push(Number(f.before)); before = ` AND v.id < $${a.length}`;
  }
  a.push(limit);
  const rows = (await query(
    `SELECT v.id, v.visitor_id, v.started_at, v.last_activity_at,
       EXTRACT(EPOCH FROM v.last_activity_at - v.started_at)::int AS duration,
       ${NORM('v.landing_path')} AS entry, v.referrer_host, v.utm_source, v.utm_medium,
       v.utm_campaign, v.utm_content, v.utm_term, ${ASOURCE} AS source,
       ${ACHANNEL} AS channel, ${ADEVICE} AS device, ${ABROWSER} AS browser,
       ${AOS} AS os, v.country, v.city, v.link_id, tl.code AS link_code,
       EXISTS (SELECT 1 FROM visits p WHERE p.visitor_id = v.visitor_id
                AND p.tenant_id=$1 AND p.started_at < v.started_at) AS returning,
       (SELECT json_agg(json_build_object('path', ${NORM('e.path')}, 'at', e.at,
                 'title', e.data->>'title') ORDER BY e.at)
          FROM tracking_events e WHERE e.visit_id = v.id AND e.type = 'page_view') AS trail,
       (SELECT json_object_agg(t.type, t.n) FROM (SELECT e.type, count(*)::int AS n
          FROM tracking_events e WHERE e.visit_id = v.id AND e.type <> 'page_view'
          GROUP BY 1) t) AS actions,
       (SELECT json_agg(json_build_object('id', l.id, 'status', l.status) ORDER BY l.id)
          FROM hub_leads l WHERE l.visit_id = v.id AND l.tenant_id=$1
           AND l.status <> 'spam') AS leads,
       (SELECT ac.code FROM attribution_touchpoints t
          JOIN affiliate_codes ac ON upper(ac.code) = upper(t.code_raw)
          JOIN affiliate_profiles ap ON ap.id = ac.profile_id AND ap.tenant_id=$1
         WHERE t.visit_id = v.id ORDER BY t.at LIMIT 1) AS affiliate_code
     FROM visits v LEFT JOIN tracking_links tl ON tl.id = v.link_id AND tl.tenant_id=$1
     WHERE v.tenant_id=$1 AND NOT v.is_bot AND v.started_at >= ${D0}
       AND v.started_at < ${D1}${fl.where}${before}
     ORDER BY v.id DESC LIMIT $${a.length}`, a)).rows;
  const items = rows.map(v => {
    const trail = (v.trail || []).filter(t => t.path);
    if (!trail.length && v.entry) trail.push({ path: v.entry, at: v.started_at, title: null });
    return { id: Number(v.id), visitor_id: v.visitor_id, started_at: v.started_at,
      last_activity_at: v.last_activity_at, duration_seconds: v.duration,
      entry: v.entry, entry_label: v.entry, source: v.source, channel: v.channel,
      referrer_host: v.referrer_host,
      utm: { source: v.utm_source, medium: v.utm_medium, campaign: v.utm_campaign,
        content: v.utm_content, term: v.utm_term },
      link_code: v.link_code, affiliate_code: v.affiliate_code, device: v.device,
      browser: v.browser, os: v.os, country: v.country, city: v.city,
      returning: v.returning,
      pages: trail.map(t => ({ path: t.path, label: t.title || t.path, at: t.at })),
      page_count: trail.length, actions: v.actions || {}, leads: v.leads || [] };
  });
  return { range: { from: r.from, to: r.to, timezone: TZ }, filters: fl.active, items,
    next_before: items.length === limit ? items[items.length - 1].id : null };
}
function mountAnalytics(app, A) {
  app.get('/analytics/overview', A(async (req) => {
    gate(req, 'analytics');
    const f = req.query || {};
    const r = anRange(f); const fl = anFilters(f);
    const a = [tidOf(req), r.from, r.to, ...fl.args];
    const V = AVISITS(fl);
    const compare = f.compare !== 'none';
    const [cur, prev, series, prevSeries, channels, pages, entries, sources,
      referrers, devices, browsers, os, countries, cities, langs, heat] = await Promise.all([
      anKpis(req, fl, r.from, r.to),
      compare ? anKpis(req, fl, r.prev.from, r.prev.to) : null,
      query(`WITH d AS (SELECT generate_series($2::date, $3::date, interval '1 day')::date AS k),
        vv AS (SELECT ${DAY('v.started_at')} AS k, count(*)::int AS visits,
                 count(DISTINCT v.visitor_id)::int AS visitors ${V} GROUP BY 1),
        pv AS (SELECT k, sum(n)::int AS n FROM (
                 SELECT ${DAY('e.at')} AS k, count(*)::int AS n FROM tracking_events e
                 JOIN visits v ON v.id = e.visit_id
                WHERE e.type = 'page_view' AND NOT e.is_bot AND v.id IN (SELECT v.id ${V})
                GROUP BY 1
                 UNION ALL SELECT ${DAY('v.started_at')}, count(*)::int FROM visits v
                WHERE v.id IN (SELECT v.id ${V})
                  AND NOT EXISTS (SELECT 1 FROM tracking_events e2
                                   WHERE e2.visit_id = v.id AND e2.type = 'page_view')
                GROUP BY 1) u GROUP BY k),
        ll AS (SELECT ${DAY('l.created_at')} AS k, count(*)::int AS leads ${ALEADS(fl)} GROUP BY 1)
        SELECT d.k::text AS day, COALESCE(vv.visits,0) AS visits,
          COALESCE(vv.visitors,0) AS visitors, COALESCE(pv.n,0) AS page_views,
          COALESCE(ll.leads,0) AS leads
        FROM d LEFT JOIN vv ON vv.k = d.k LEFT JOIN pv ON pv.k = d.k
        LEFT JOIN ll ON ll.k = d.k ORDER BY d.k`, a),
      compare ? query(`WITH d AS (SELECT generate_series($2::date, $3::date, interval '1 day')::date AS k),
        vv AS (SELECT ${DAY('v.started_at')} AS k, count(*)::int AS visits ${V} GROUP BY 1)
        SELECT d.k::text AS day, COALESCE(vv.visits,0) AS visits
        FROM d LEFT JOIN vv ON vv.k = d.k ORDER BY d.k`,
        [tidOf(req), r.prev.from, r.prev.to, ...fl.args]) : null,
      query(`SELECT ${ACHANNEL} AS key, count(*)::int AS visits,
          count(DISTINCT v.visitor_id)::int AS visitors, count(DISTINCT l.id)::int AS leads
        ${V.replace('FROM visits v', `FROM visits v LEFT JOIN hub_leads l
          ON l.visit_id = v.id AND l.tenant_id=$1 AND l.status <> 'spam'
         AND l.duplicate_of IS NULL AND l.deleted_at IS NULL AND l.merged_into_id IS NULL AND l.created_at >= ${D0} AND l.created_at < ${D1}`)}
        GROUP BY 1 ORDER BY 2 DESC`, a),
      query(`WITH sv AS (SELECT v.id, v.visitor_id, v.started_at, ${NORM('v.landing_path')} AS entry ${V}),
        pv AS (SELECT ${NORM('e.path')} AS path, e.visit_id, e.at, e.data->>'title' AS title
                 FROM tracking_events e WHERE e.type = 'page_view' AND NOT e.is_bot
                  AND e.visit_id IN (SELECT id FROM sv)
               UNION ALL SELECT sv.entry, sv.id, sv.started_at, NULL FROM sv WHERE sv.entry IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM tracking_events e
                                   WHERE e.visit_id = sv.id AND e.type = 'page_view'
                                     AND ${NORM('e.path')} = sv.entry)),
        lv AS (SELECT DISTINCT l.visit_id, l.id FROM hub_leads l
                WHERE l.tenant_id=$1 AND l.status <> 'spam' AND l.duplicate_of IS NULL
                  AND l.deleted_at IS NULL AND l.merged_into_id IS NULL
                  AND l.visit_id IN (SELECT id FROM sv))
        SELECT pv.path, ${AKIND('pv.path')} AS kind, count(*)::int AS views,
          count(DISTINCT pv.visit_id)::int AS visits,
          count(DISTINCT sv.visitor_id)::int AS visitors,
          (SELECT count(*)::int FROM sv s2 WHERE s2.entry = pv.path) AS entries,
          count(DISTINCT lv.id)::int AS leads,
          (array_agg(pv.title ORDER BY pv.at DESC) FILTER (WHERE pv.title IS NOT NULL))[1] AS title,
          max(pv.at) AS last_at
        FROM pv JOIN sv ON sv.id = pv.visit_id LEFT JOIN lv ON lv.visit_id = pv.visit_id
        WHERE pv.path IS NOT NULL GROUP BY pv.path ORDER BY views DESC, visitors DESC LIMIT 200`, a),
      query(`WITH sv AS (SELECT v.id, ${NORM('v.landing_path')} AS entry,
                 EXTRACT(EPOCH FROM v.last_activity_at - v.started_at) AS dur ${V}),
        ev AS (SELECT e.visit_id, count(*) FILTER (WHERE e.type = 'page_view')::int AS pv,
                 count(*) FILTER (WHERE e.type IN ('cta_click','form_start','whatsapp_click','form_submit','outbound_click'))::int AS act
                 FROM tracking_events e WHERE e.visit_id IN (SELECT id FROM sv) GROUP BY 1)
        SELECT sv.entry AS path, ${AKIND('sv.entry')} AS kind, count(*)::int AS visits,
          count(*) FILTER (WHERE COALESCE(ev.pv,0) <= 1 AND COALESCE(ev.act,0) = 0)::int AS bounces,
          round(avg(sv.dur) FILTER (WHERE sv.dur > 0))::int AS avg_duration,
          (SELECT count(*)::int FROM hub_leads l WHERE l.tenant_id=$1 AND l.status <> 'spam'
             AND l.duplicate_of IS NULL AND l.deleted_at IS NULL AND l.merged_into_id IS NULL
             AND l.created_at >= ${D0} AND l.created_at < ${D1}
             AND l.visit_id = ANY(array_agg(sv.id))) AS leads
        FROM sv LEFT JOIN ev ON ev.visit_id = sv.id WHERE sv.entry IS NOT NULL
        GROUP BY sv.entry ORDER BY visits DESC LIMIT 100`, a),
      query(`SELECT ${ASOURCE} AS source,
          COALESCE(NULLIF(lower(v.utm_medium),''), '(none)') AS medium,
          COALESCE(NULLIF(v.utm_campaign,''), '(none)') AS campaign,
          COALESCE(NULLIF(v.utm_content,''), '(none)') AS content,
          COALESCE(NULLIF(v.utm_term,''), '(none)') AS term,
          count(*)::int AS visits, count(DISTINCT v.visitor_id)::int AS visitors,
          (SELECT count(*)::int FROM hub_leads l WHERE l.tenant_id=$1 AND l.status <> 'spam'
             AND l.duplicate_of IS NULL AND l.deleted_at IS NULL AND l.merged_into_id IS NULL
             AND l.created_at >= ${D0} AND l.created_at < ${D1}
             AND l.visit_id = ANY(array_agg(v.id))) AS leads,
          ((SELECT count(*)::int FROM tracking_events e WHERE e.type = 'page_view'
             AND e.visit_id = ANY(array_agg(v.id)))
          + (SELECT count(*)::int FROM visits v2 WHERE v2.id = ANY(array_agg(v.id))
              AND NOT EXISTS (SELECT 1 FROM tracking_events e2
                               WHERE e2.visit_id = v2.id AND e2.type = 'page_view'))) AS page_views,
          mode() WITHIN GROUP (ORDER BY ${NORM('v.landing_path')}) AS top_entry,
          max(v.started_at) AS last_at
        ${V} GROUP BY 1,2,3,4,5 ORDER BY visits DESC LIMIT 300`, a),
      query(`SELECT lower(v.referrer_host) AS host, count(*)::int AS visits,
          count(DISTINCT v.visitor_id)::int AS visitors ${V}
          AND NULLIF(v.referrer_host,'') IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 50`, a),
      query(`SELECT ${ADEVICE} AS key, count(*)::int AS visits ${V} GROUP BY 1 ORDER BY 2 DESC`, a),
      query(`SELECT ${ABROWSER} AS key, count(*)::int AS visits ${V} GROUP BY 1 ORDER BY 2 DESC`, a),
      query(`SELECT ${AOS} AS key, count(*)::int AS visits ${V} GROUP BY 1 ORDER BY 2 DESC`, a),
      query(`SELECT COALESCE(v.country, '(none)') AS key, count(*)::int AS visits,
          count(DISTINCT v.visitor_id)::int AS visitors ${V} GROUP BY 1 ORDER BY 2 DESC LIMIT 50`, a),
      query(`SELECT v.country, v.city AS key, count(*)::int AS visits ${V}
          AND v.city IS NOT NULL GROUP BY 1,2 ORDER BY 3 DESC LIMIT 30`, a),
      query(`SELECT CASE WHEN v.landing_path ~ '^/ar(/|$)' OR v.landing_path ~ '/ar(/|$)' THEN 'ar' WHEN v.landing_path ~ '/en(/|$)' THEN 'en' ELSE 'other' END AS key,
          count(*)::int AS visits ${V} GROUP BY 1 ORDER BY 2 DESC`, a),
      query(`SELECT EXTRACT(ISODOW FROM v.started_at AT TIME ZONE '${TZ}')::int AS dow,
          EXTRACT(HOUR FROM v.started_at AT TIME ZONE '${TZ}')::int AS hour,
          count(*)::int AS visits ${V} GROUP BY 1,2`, a),
    ]);
    const ps = prevSeries ? prevSeries.rows : [];
    return { ok: true,
      range: { from: r.from, to: r.to, days: r.days, timezone: TZ },
      compare_range: compare ? r.prev : null, filters: fl.active,
      kpis: cur, previous: prev,
      series: series.rows.map((d, i) => ({ ...d,
        prev_visits: ps[i] ? ps[i].visits : null, prev_day: ps[i] ? ps[i].day : null })),
      channels: channels.rows,
      pages: pages.rows.map(p => ({ ...p, label: p.title || p.path })),
      entry_pages: entries.rows.map(p => ({ ...p, label: p.path,
        bounce_rate: pct(p.bounces, p.visits) })),
      sources: sources.rows,
      attribution_reading: await require('../analytics/attribution-reading')
        .attributionReading({ tenantId: tidOf(req), platform: false,
          from: r.from, to: r.to, showCommission: true }),
      referrers: referrers.rows, devices: devices.rows,
      browsers: browsers.rows, os: os.rows, countries: countries.rows,
      cities: cities.rows, languages: langs.rows, heatmap: heat.rows,
      truncated: { pages: pages.rows.length >= 200, entry_pages: entries.rows.length >= 100, sources: sources.rows.length >= 300, referrers: referrers.rows.length >= 50 },
      recent: (await anVisits(req, { ...f, limit: 12 })).items,
      notes: ['الأيام بتوقيت الرياض، والبوتات مستبعدة. الزيارة جلسة واحدة، والارتداد زيارة بصفحة واحدة وبلا نقرة أو بدء نموذج.',
        'عند تفعيل فلتر زيارات، العملاء المحتملون والمبالغ يُحسبون فقط إذا طابقت زيارة العميل نفسه الفلتر.',
        'متوسط مدة الجلسة يُحسب من الجلسات المقاسة فقط (أكثر من لحظة واحدة)؛ الجلسة بلحظة واحدة لا تدخل المتوسط.'] };
  }));
  app.get('/analytics/visits', A(async (req) => {
    gate(req, 'analytics');
    return { ok: true, ...(await anVisits(req, req.query || {})) };
  }));
  app.get('/analytics/visitors/:visitor', A(async (req) => {
    gate(req, 'analytics');
    // Shared read model with the super-admin panel (analytics/journey.js):
    // grouped sessions, summary card data, Riyadh-day counters, own tenant.
    const { visitorJourney } = require('../analytics/journey');
    return { ok: true, ...(await visitorJourney({ tenantId: tidOf(req),
      visitorId: String(req.params.visitor || ''),
      limit: req.query.limit, offset: req.query.offset })) };
  }));
  app.get('/analytics/journey/:visitor', A(async (req) => {
    gate(req, 'analytics');
    const { visitorJourney } = require('../analytics/journey');
    return { ok: true, ...(await visitorJourney({ tenantId: tidOf(req),
      visitorId: String(req.params.visitor || ''),
      limit: req.query.limit, offset: req.query.offset })) };
  }));
  app.get('/analytics/funnel', A(async (req) => {
    gate(req, 'analytics');
    const f = req.query || {};
    const r = anRange(f);
    let campaign = null;
    if (f.campaign) {
      campaign = (await query('SELECT * FROM campaigns WHERE tenant_id=$1 AND id=$2',
        [tidOf(req), idOf(f.campaign) || 0])).rows[0];
      if (!campaign) notFound('campaign');
    }
    const fl = anFilters({ ...f, campaign: campaign ? campaign.slug : f.campaign });
    const a = [tidOf(req), r.from, r.to, ...fl.args];
    const V = AVISITS(fl);
    /* Money attribution, admin funnel rule: with a campaign/filter the
     * collected money is only the orders proven to belong to it — the
     * order's submission lead came from a matching visit, carries the
     * campaign, or landed on one of the campaign's tenant pages. It is
     * never "every collected order in the period". Unfiltered, all of
     * the tenant's collected orders count, exactly like admin. */
    const campArg = campaign ? a.length + 1 : null;
    const moneyArgs = campaign ? [...a, campaign.id] : a;
    const attr = (sub) => (!fl.any && !campaign ? '' :
      `AND EXISTS (SELECT 1 FROM form_submissions s
          JOIN hub_leads l ON l.id = s.lead_id AND l.tenant_id = $1
          LEFT JOIN visits v ON v.id = l.visit_id AND v.tenant_id = $1
         WHERE s.id = ${sub} AND s.tenant_id = $1
           AND ((${fl.any ? `v.id IS NOT NULL${fl.where}` : 'false'})
             ${campaign ? `OR l.campaign_id = $${campArg}
             OR s.source_path IN (SELECT path FROM campaign_tenant_pages
                                   WHERE campaign_id = $${campArg})` : ''}))`);
    const [vis, ev, ld, money, com] = await Promise.all([
      query(`SELECT count(*)::int AS visits, count(DISTINCT v.visitor_id)::int AS visitors ${V}`, a),
      query(`SELECT e.type, count(*)::int AS n FROM tracking_events e
               JOIN visits v ON v.id = e.visit_id
              WHERE v.tenant_id=$1 AND NOT e.is_bot AND e.at >= ${D0} AND e.at < ${D1}${fl.where}
              GROUP BY e.type`, a),
      query(`SELECT count(*)::int AS leads,
          count(*) FILTER (WHERE l.status IN ('qualified','converted'))::int AS qualified,
          count(*) FILTER (WHERE l.status = 'converted')::int AS customers,
          count(*) FILTER (WHERE l.source = 'form')::int AS form_leads,
          count(*) FILTER (WHERE l.source = 'whatsapp')::int AS whatsapp_leads,
          count(*) FILTER (WHERE l.affiliate_profile_id IS NOT NULL
             OR EXISTS (SELECT 1 FROM saas_tenant_referrals tr
                          JOIN form_submissions fs ON fs.id = tr.submission_id
                         WHERE tr.tenant_id = $1 AND fs.lead_id = l.id))::int AS affiliate_leads,
          (SELECT count(*)::int FROM opportunities o WHERE o.tenant_id=$1
             AND o.lead_id IN (SELECT l.id ${ALEADS(fl)})) AS opportunities,
          (SELECT count(*)::int FROM saas_tenant_referrals r
             WHERE r.tenant_id=$1 AND r.status IN ('approved','paid')
               AND r.created_at >= ${D0} AND r.created_at < ${D1}) AS successful_referrals
        ${ALEADS(fl)}`, a),
      query(`SELECT 'SAR' AS currency, count(*)::int AS payments,
          COALESCE(sum(o.total),0) AS gross, 0 AS refunded,
          COALESCE(sum(o.total),0) AS collected,
          COALESCE(sum(o.subtotal),0) AS net_collected
        FROM orbit_orders o WHERE o.tenant_id=$1 AND o.paid_at IS NOT NULL
         AND o.paid_at >= ${D0} AND o.paid_at < ${D1}
         ${attr('o.submission_id')}`, moneyArgs),
      query(`SELECT 'SAR' AS currency,
          COALESCE(sum(tr.commission_amount) FILTER (WHERE tr.status='approved'),0) AS due,
          COALESCE(sum(tr.commission_amount) FILTER (WHERE tr.status='paid'),0) AS paid,
          0 AS needs_rule
        FROM saas_tenant_referrals tr WHERE tr.tenant_id=$1
         AND tr.created_at >= ${D0} AND tr.created_at < ${D1}
         ${attr('tr.submission_id')}`, moneyArgs),
    ]);
    const evn = Object.fromEntries(ev.rows.map(x => [x.type, x.n]));
    const leads = ld.rows[0];
    const collected = Number(money.rows[0].collected || 0);
    const netCollected = Number(money.rows[0].net_collected || 0);
    const commissions = Number(com.rows[0].due || 0) + Number(com.rows[0].paid || 0);
    let roi = null;
    /* Admin ROI exactly: (net collected ex-VAT − commissions − cost) /
     * cost, only when the campaign currency is the money currency. */
    if (campaign && campaign.cost_amount != null
        && Number(campaign.cost_amount) > 0 && campaign.currency === 'SAR') {
      roi = { cost: campaign.cost_amount, currency: campaign.currency,
        net_revenue: String(netCollected), commissions: String(commissions),
        roi_percent: pct(netCollected - commissions - Number(campaign.cost_amount),
          Number(campaign.cost_amount)) };
    }
    return { ok: true, range: { from: r.from, to: r.to },
      filters: { page: null, campaign: campaign ? Number(campaign.id) : null,
        affiliate: null, product: null, source: f.source || null },
      traffic: { visits: vis.rows[0].visits, unique_visitors: vis.rows[0].visitors,
        page_views: evn.page_view || vis.rows[0].visits, cta_clicks: evn.cta_click || 0,
        whatsapp_clicks: evn.whatsapp_click || 0, form_starts: evn.form_start || 0,
        form_submits: evn.form_submit || 0, short_link_clicks: evn.short_link_click || 0 },
      leads,
      money: money.rows.map(m => ({ currency: m.currency, payments: m.payments,
        gross: String(m.gross), refunded: '0', collected: String(m.collected),
        net_collected: String(m.net_collected) })),
      commissions: com.rows.map(c => ({ currency: c.currency, due: String(c.due || 0),
        paid: String(c.paid || 0), needs_rule: 0 })),
      rates: { visitor_to_lead: pct(leads.leads, vis.rows[0].visitors),
        lead_to_qualified: pct(leads.qualified, leads.leads),
        lead_to_customer: pct(leads.customers, leads.leads),
        form_abandonment: evn.form_start
          ? pct(Math.max(0, (evn.form_start || 0) - (evn.form_submit || 0)), evn.form_start) : null,
        cta_click_rate: pct(evn.cta_click || 0, evn.page_view || 0),
        revenue_per_visitor: vis.rows[0].visitors
          ? String(S.money(collected / vis.rows[0].visitors)) : null,
        revenue_per_lead: leads.leads ? String(S.money(collected / leads.leads)) : null,
        affiliate_acquisition_cost: null, currency: 'SAR' },
      roi,
      note_codes: ['exclusions', 'collected_money', 'attribution_models'],
      notes: ['البوتات والعملاء المكررون والمزعجون مستبعدون، وكل عميل محتمل يُحسب مرة واحدة.',
        'المحصّل طلبات متجر مدفوعة بتاريخ الدفع؛ مع حملة أو فلتر تُحسب فقط الطلبات المثبت انتماؤها لها.',
        'زيارات الحملة تطابق utm_campaign مع معرّف الحملة.',
        'العمولة لأول إحالة كما هي؛ «آخر مصدر قبل الشراء» في المصادر والحملات تحليلي فقط ولا يغيّر عمولة أحد.'] };
  }));
  app.get('/analytics/breakdown', A(async (req) => {
    gate(req, 'analytics');
    const f = req.query || {};
    const by = String(f.by || 'page');
    const r = anRange(f); const fl = anFilters(f);
    const a = [tidOf(req), r.from, r.to, ...fl.args];
    const V = AVISITS(fl);
    const Lw = `l.tenant_id=$1 AND l.status <> 'spam' AND l.duplicate_of IS NULL
      AND l.deleted_at IS NULL AND l.merged_into_id IS NULL
      AND l.created_at >= ${D0} AND l.created_at < ${D1}`;
    let rows;
    if (by === 'page' || by === 'source' || by === 'device') {
      const K = by === 'page' ? NORM('v.landing_path') : by === 'source' ? ASOURCE : ADEVICE;
      rows = (await query(`WITH vv AS (SELECT ${K} AS k, count(*)::int AS visits,
            count(DISTINCT v.visitor_id)::int AS visitors ${V} GROUP BY 1),
          ll AS (SELECT ${K} AS k, count(*)::int AS leads,
            count(*) FILTER (WHERE l.status='converted')::int AS customers
            FROM hub_leads l JOIN visits v ON v.id = l.visit_id AND v.tenant_id=$1
            WHERE ${Lw} GROUP BY 1)
          SELECT COALESCE(vv.k, ll.k) AS key, COALESCE(vv.k, ll.k) AS label,
            COALESCE(vv.visits,0) AS visits, COALESCE(vv.visitors,0) AS visitors,
            COALESCE(ll.leads,0) AS leads, COALESCE(ll.customers,0) AS customers,
            NULL AS collected
          FROM vv FULL JOIN ll ON ll.k = vv.k ORDER BY visits DESC LIMIT 50`, a)).rows;
    } else if (by === 'affiliate') {
      rows = (await query(`SELECT ap.id AS key, ap.display_name AS label,
          (SELECT count(*)::int FROM visits v WHERE v.tenant_id=$1 AND NOT v.is_bot
             AND v.started_at >= ${D0} AND v.started_at < ${D1}
             AND EXISTS (SELECT 1 FROM attribution_touchpoints t
                          WHERE t.visit_id=v.id AND t.profile_id=ap.id
                            AND t.outcome IN ('attributed','repeat'))) AS visits,
          (SELECT count(DISTINCT v.visitor_id)::int FROM visits v
             WHERE v.tenant_id=$1 AND NOT v.is_bot
               AND v.started_at >= ${D0} AND v.started_at < ${D1}
               AND EXISTS (SELECT 1 FROM attribution_touchpoints t
                            WHERE t.visit_id=v.id AND t.profile_id=ap.id
                              AND t.outcome IN ('attributed','repeat'))) AS visitors,
          (SELECT count(*)::int FROM saas_tenant_referrals r
             WHERE r.tenant_id=$1 AND r.profile_id=ap.id
               AND r.created_at >= ${D0} AND r.created_at < ${D1}) AS leads,
          (SELECT count(*)::int FROM saas_tenant_referrals r
             WHERE r.tenant_id=$1 AND r.profile_id=ap.id AND r.status IN ('approved','paid')
               AND r.created_at >= ${D0} AND r.created_at < ${D1}) AS customers,
          (SELECT COALESCE(sum(r.order_total),0) FROM saas_tenant_referrals r
             WHERE r.tenant_id=$1 AND r.profile_id=ap.id AND r.status IN ('approved','paid')
               AND r.created_at >= ${D0} AND r.created_at < ${D1}) AS collected,
          (SELECT COALESCE(sum(r.commission_amount),0) FROM saas_tenant_referrals r
             WHERE r.tenant_id=$1 AND r.profile_id=ap.id AND r.status IN ('approved','paid')
               AND r.created_at >= ${D0} AND r.created_at < ${D1}) AS commissions
        FROM affiliate_profiles ap
        WHERE ap.tenant_id=$1 AND ap.status IN ('active','suspended')
        ORDER BY visits DESC LIMIT 50`, a)).rows;
    } else if (by === 'campaign') {
      rows = (await query(`SELECT c.id AS key, c.name AS label,
          (SELECT count(*)::int FROM visits v WHERE v.tenant_id=$1 AND NOT v.is_bot
             AND lower(COALESCE(v.utm_campaign,'')) = c.slug
             AND v.started_at >= ${D0} AND v.started_at < ${D1}) AS visits,
          (SELECT count(DISTINCT v.visitor_id)::int FROM visits v
             WHERE v.tenant_id=$1 AND NOT v.is_bot
               AND lower(COALESCE(v.utm_campaign,'')) = c.slug
               AND v.started_at >= ${D0} AND v.started_at < ${D1}) AS visitors,
          (SELECT count(*)::int FROM hub_leads l JOIN visits v ON v.id=l.visit_id
             WHERE l.tenant_id=$1 AND lower(COALESCE(v.utm_campaign,'')) = c.slug
               AND l.status <> 'spam' AND l.duplicate_of IS NULL
               AND l.deleted_at IS NULL AND l.merged_into_id IS NULL
               AND l.created_at >= ${D0} AND l.created_at < ${D1}) AS leads,
          (SELECT count(*)::int FROM hub_leads l JOIN visits v ON v.id=l.visit_id
             WHERE l.tenant_id=$1 AND lower(COALESCE(v.utm_campaign,'')) = c.slug
               AND l.status='converted'
               AND l.created_at >= ${D0} AND l.created_at < ${D1}) AS customers,
          NULL AS collected, c.cost_amount AS cost
        FROM campaigns c WHERE c.tenant_id=$1 ORDER BY visits DESC LIMIT 50`, a)).rows;
    } else if (by === 'day') {
      rows = (await query(`WITH d AS (SELECT generate_series($2::date, $3::date, interval '1 day')::date AS k),
          vv AS (SELECT ${DAY('v.started_at')} AS k, count(*)::int AS visits,
                   count(DISTINCT v.visitor_id)::int AS visitors ${V} GROUP BY 1),
          ll AS (SELECT ${DAY('l.created_at')} AS k, count(*)::int AS leads,
                   count(*) FILTER (WHERE l.status='converted')::int AS customers
                   FROM hub_leads l WHERE ${Lw} GROUP BY 1),
          mm AS (SELECT ${DAY('o.paid_at')} AS k, sum(o.total) AS collected
                   FROM orbit_orders o WHERE o.tenant_id=$1 AND o.paid_at IS NOT NULL
                    AND o.paid_at >= ${D0} AND o.paid_at < ${D1} GROUP BY 1)
          SELECT d.k::text AS key, d.k::text AS label, COALESCE(vv.visits,0) AS visits,
            COALESCE(vv.visitors,0) AS visitors, COALESCE(ll.leads,0) AS leads,
            COALESCE(ll.customers,0) AS customers, COALESCE(mm.collected,0) AS collected
          FROM d LEFT JOIN vv ON vv.k = d.k LEFT JOIN ll ON ll.k = d.k
          LEFT JOIN mm ON mm.k = d.k ORDER BY d.k`, a)).rows;
    } else S.fail(400, 'by must be page, source, device, affiliate, campaign or day');
    return { ok: true, by, range: { from: r.from, to: r.to },
      items: rows.map(x => ({ key: x.key == null ? null : String(x.key),
        label: x.label || (x.key == null ? '—' : String(x.key)),
        visits: Number(x.visits), unique_visitors: Number(x.visitors),
        leads: Number(x.leads), customers: Number(x.customers),
        visitor_to_lead: pct(Number(x.leads), Number(x.visitors)),
        collected: x.collected == null ? null : String(x.collected),
        ...(x.commissions !== undefined
          ? { commissions: x.commissions == null ? null : String(x.commissions) } : {}),
        ...(x.cost !== undefined ? { cost: x.cost } : {}) })) };
  }));
  app.get('/analytics/landing-performance', A(async (req) => {
    gate(req, 'analytics');
    const r = anRange(req.query || {});
    const a = [tidOf(req), r.from, r.to];
    const { groups } = await tenantPages(req);
    const wanted = new Map();
    for (const g of groups) for (const p of g.pages) wanted.set(p.path, p.name);
    const [visitRows, subRows, srcRows] = await Promise.all([
      query(`SELECT ${NORM('v.landing_path')} AS path, count(*)::int AS visits,
          count(DISTINCT v.visitor_id)::int AS visitors
        FROM visits v WHERE v.tenant_id=$1 AND NOT v.is_bot
         AND v.started_at >= ${D0} AND v.started_at < ${D1}
         AND v.landing_path IS NOT NULL GROUP BY 1`, a),
      query(`SELECT s.source_path AS path,
          count(*) FILTER (WHERE NOT s.is_spam)::int AS submissions,
          count(*) FILTER (WHERE s.is_spam)::int AS spam,
          max(s.created_at) FILTER (WHERE NOT s.is_spam) AS last_submission_at
        FROM form_submissions s WHERE s.tenant_id=$1 AND s.deleted_at IS NULL
         AND s.created_at >= ${D0} AND s.created_at < ${D1}
         AND s.source_path IS NOT NULL GROUP BY 1`, a).catch(() => ({ rows: [] })),
      query(`SELECT ${NORM('v.landing_path')} AS path,
          COALESCE(NULLIF(v.utm_source,''), NULLIF(v.referrer_host,''), 'direct') AS source,
          NULLIF(v.utm_medium,'') AS medium, NULLIF(v.utm_campaign,'') AS campaign,
          count(*)::int AS visits, 0 AS submissions
        FROM visits v WHERE v.tenant_id=$1 AND NOT v.is_bot
         AND v.started_at >= ${D0} AND v.started_at < ${D1}
         AND v.landing_path IS NOT NULL
        GROUP BY 1,2,3,4 ORDER BY visits DESC LIMIT 300`, a),
    ]);
    const byPath = new Map();
    const ensure = (path) => {
      if (!byPath.has(path)) byPath.set(path, { path, name: wanted.get(path) || path,
        visits: 0, page_views: 0, unique_visitors: 0, submissions: 0,
        spam_submissions: 0, last_submission_at: null, sources: [] });
      return byPath.get(path);
    };
    for (const p of wanted.keys()) ensure(p);
    for (const v of visitRows.rows) {
      const x = ensure(v.path);
      x.visits = v.visits; x.page_views = v.visits; x.unique_visitors = v.visitors;
    }
    for (const s of subRows.rows) {
      const x = ensure(s.path);
      x.submissions = s.submissions; x.spam_submissions = s.spam;
      x.last_submission_at = s.last_submission_at;
    }
    for (const s of srcRows.rows) {
      const x = ensure(s.path);
      if (x.sources.length < 5) x.sources.push({ source: s.source,
        medium: s.medium || null, campaign: s.campaign || null,
        visits: s.visits, submissions: 0 });
    }
    const items = [...byPath.values()]
      .map((x, i) => ({ id: i + 1, slug: x.path, lang: 'ar', name: x.name, path: x.path,
        published_at: null, visits: x.visits, page_views: x.page_views,
        unique_visitors: x.unique_visitors, submissions: x.submissions,
        spam_submissions: x.spam_submissions,
        last_submission_at: x.last_submission_at,
        conversion_rate: pct(x.submissions, x.visits),
        has_data: x.visits > 0 || x.submissions > 0, sources: x.sources }))
      .sort((x, y) => y.submissions - x.submissions || y.visits - x.visits);
    const totals = items.reduce((t, i) => ({ visits: t.visits + i.visits,
      page_views: t.page_views + i.page_views,
      submissions: t.submissions + i.submissions }),
      { visits: 0, page_views: 0, submissions: 0 });
    return { ok: true, range: r, items,
      totals: { ...totals, pages: items.length,
        pages_with_data: items.filter(i => i.has_data).length,
        conversion_rate: pct(totals.submissions, totals.visits) },
      notes: ['Visits are your storefront sessions per page; bots are excluded.',
        'Submissions are stored form requests for the page; spam is separate.',
        'A page with no recorded visits has no conversion rate.'] };
  }));
}

/* ---------------- marketers / referrals / program ----------------
 * Admin viewAffiliates/viewAffiliate/viewReferrals/viewProgram, tenant
 * scoped. Tenant marketers may have no platform user account (created by
 * the tenant or applied through the tenant program), so email is the
 * profile's own contact email when present, never another tenant's. */
const AFF_STATUSES = ['pending_verification', 'pending_approval', 'active',
  'suspended', 'rejected', 'closed'];
const AFF_TRANSITIONS = {
  pending_verification: ['pending_approval', 'rejected'],
  pending_approval: ['active', 'rejected'],
  active: ['suspended', 'closed'],
  suspended: ['active', 'closed'],
  rejected: ['active', 'closed'],
  closed: [],
};
const ACC_TYPES = ['individual', 'company', 'institution'];
const presentProfile = (p) => ({
  id: Number(p.id), user_id: p.user_id && Number(p.user_id),
  display_name: p.display_name, email: p.email || null, phone: p.phone,
  status: p.status, status_reason: p.status_reason, code: p.code || null,
  account_type: p.account_type, company_name: p.company_name, country: p.country,
  city: p.city || null, website: p.website, channels: p.channels || [],
  social_profiles: p.social_profiles || [], experience: p.experience,
  lang: p.lang, terms_version: p.terms_version,
  terms_accepted_at: p.terms_accepted_at, email_verified: !!p.email_verified_at,
  reviewed_by: p.reviewed_by, reviewed_at: p.reviewed_at, created_at: p.created_at,
  ...(p.referrals != null ? { referrals: Number(p.referrals), clicks: Number(p.clicks) } : {}),
});
const PROFILE_SELECT = `SELECT p.*, COALESCE(u.email, p.contact_email) AS email, u.email_verified_at,
  (SELECT code FROM affiliate_codes c WHERE c.profile_id=p.id AND c.status='active') AS code
  FROM affiliate_profiles p LEFT JOIN users u ON u.id=p.user_id`;
async function profileRow(db, req, ref) {
  const p = (await db.query(
    `${PROFILE_SELECT} WHERE p.tenant_id=$1 AND (p.id::text=$2 OR EXISTS
       (SELECT 1 FROM affiliate_codes c WHERE c.profile_id=p.id AND upper(c.code)=upper($2)))`,
    [tidOf(req), String(ref)])).rows[0];
  if (!p) notFound('affiliate');
  return p;
}
async function tenantProfileStats(req, profileId) {
  const days = 90;
  const [tp, active, ref] = await Promise.all([
    query(`SELECT count(*)::int AS clicks, count(DISTINCT visitor_id)::int AS visitors
             FROM attribution_touchpoints WHERE profile_id=$1
              AND outcome IN ('attributed','repeat','kept_existing')
              AND at > now() - make_interval(days => $2)`, [profileId, days]),
    query(`SELECT count(*)::int AS n FROM affiliate_attributions
            WHERE profile_id=$1 AND status='active'`, [profileId]),
    query(`SELECT count(*) FILTER (WHERE status <> 'rejected')::int AS leads,
             count(*) FILTER (WHERE status IN ('approved','paid'))::int AS successful,
             count(*) FILTER (WHERE status='pending')::int AS in_progress
            FROM saas_tenant_referrals WHERE tenant_id=$1 AND profile_id=$2
             AND created_at > now() - make_interval(days => $3)`,
      [tidOf(req), profileId, days]),
  ]);
  const clicks = tp.rows[0].clicks; const visitors = tp.rows[0].visitors;
  const leads = ref.rows[0].leads;
  return { days, clicks, unique_visitors: visitors,
    active_attributions: active.rows[0].n, interested_leads: leads,
    referrals_in_progress: ref.rows[0].in_progress,
    successful_referrals: ref.rows[0].successful,
    conversion_rate: visitors ? Math.round((leads / visitors) * 1000) / 10 : 0 };
}
async function referralRows(req, where = '', args = []) {
  const rows = (await query(
    `SELECT r.id, r.profile_id, r.code, r.order_total::float AS order_total,
       r.commission_rate::float AS commission_rate,
       r.commission_amount::float AS commission_amount, r.status, r.stage,
       r.status_reason, r.reviewed_by, r.reviewed_at, r.created_at,
       p.display_name AS partner_name, s.ref_code, s.lead_id,
       s.data->>'interest' AS interest, s.source_path
     FROM saas_tenant_referrals r
     JOIN affiliate_profiles p ON p.id=r.profile_id AND p.tenant_id=$1
     LEFT JOIN form_submissions s ON s.id=r.submission_id AND s.tenant_id=$1
    WHERE r.tenant_id=$1 ${where} ORDER BY r.created_at DESC LIMIT 500`,
    [tidOf(req), ...args])).rows;
  return rows.map(r => ({
    id: Number(r.id), status: r.status, stage: r.stage,
    status_reason: r.status_reason, reviewed_by: r.reviewed_by,
    reviewed_at: r.reviewed_at,
    affiliate_id: Number(r.profile_id), affiliate_name: r.partner_name,
    profile_id: Number(r.profile_id), partner_name: r.partner_name,
    code: r.code, lead_id: r.lead_id && Number(r.lead_id),
    lead_ref: r.ref_code, ref_code: r.ref_code, interest: r.interest,
    page_slug: r.source_path, policy_version: null, locked_at: r.created_at,
    order_total: r.order_total, commission_rate: r.commission_rate,
    commission_amount: r.commission_amount, created_at: r.created_at }));
}
async function getAffiliateDetail(req, ref) {
  const p = await profileRow({ query }, req, ref);
  const [codes, history, referrals, touches, balances, pages] = await Promise.all([
    query('SELECT code, status, created_at FROM affiliate_codes WHERE profile_id=$1 ORDER BY created_at', [p.id]),
    query(`SELECT at, from_status, to_status, reason, actor_label
             FROM affiliate_status_history WHERE profile_id=$1 ORDER BY at, id`, [p.id]),
    referralRows(req, 'AND r.profile_id=$2', [p.id]),
    query('SELECT outcome, count(*)::int AS n FROM attribution_touchpoints WHERE profile_id=$1 GROUP BY outcome', [p.id]),
    query(`SELECT COALESCE(sum(commission_amount) FILTER (WHERE status='pending'),0)::float AS pending,
             COALESCE(sum(commission_amount) FILTER (WHERE status='approved'),0)::float AS approved,
             COALESCE(sum(commission_amount) FILTER (WHERE status='paid'),0)::float AS paid
            FROM saas_tenant_referrals WHERE tenant_id=$1 AND profile_id=$2`,
      [tidOf(req), p.id]),
    query(`SELECT ${NORM('v.landing_path')} AS path, count(*)::int AS clicks,
              (SELECT count(*)::int FROM hub_leads l
                JOIN visits lv ON lv.id=l.visit_id
               WHERE l.tenant_id=$1 AND l.affiliate_profile_id=$2
                 AND ${NORM('lv.landing_path')} = ${NORM('v.landing_path')}) AS leads
             FROM visits v WHERE v.tenant_id=$1 AND NOT v.is_bot AND v.landing_path IS NOT NULL
              AND v.started_at > now() - interval '90 days'
              AND EXISTS (SELECT 1 FROM attribution_touchpoints t
                           WHERE t.visit_id=v.id AND t.profile_id=$2
                             AND t.outcome IN ('attributed','repeat','kept_existing'))
             GROUP BY v.landing_path ORDER BY clicks DESC LIMIT 20`, [tidOf(req), p.id]),
  ]);
  const b = balances.rows[0];
  return { ...presentProfile(p), codes: codes.rows, history: history.rows,
    portal: await require('./marketer-portal')
      .portalState(req.tenant, { ...p, email: p.email }),
    stats: await tenantProfileStats(req, p.id),
    pages: pages.rows.map(x => ({ slug: x.path, title: x.path, clicks: x.clicks, leads: x.leads })),
    touch_outcomes: Object.fromEntries(touches.rows.map(t => [t.outcome, t.n])),
    referrals,
    finance: { balances: [{ currency: 'SAR', pending: b.pending, approved: b.approved,
      payable: b.approved, paid: b.paid, reversed: 0 }] } };
}
async function setAffiliateStatus(req, ref, status, reason) {
  if (!AFF_STATUSES.includes(status)) S.fail(400, `status must be one of ${AFF_STATUSES.join(', ')}`);
  const why = S.clean(reason, 500);
  if (['rejected', 'suspended', 'closed'].includes(status) && !why) {
    S.fail(400, 'a reason is required');
  }
  await tx(async (db) => {
    const p = await profileRow(db, req, ref);
    await db.query('SELECT id FROM affiliate_profiles WHERE id=$1 FOR UPDATE', [p.id]);
    if (!(AFF_TRANSITIONS[p.status] || []).includes(status)) {
      S.fail(409, `cannot change ${p.status} → ${status}`, 'conflict');
    }
    if (status === 'active') {
      const activeCount = (await db.query(
        `SELECT count(*)::int AS n FROM affiliate_profiles
          WHERE tenant_id=$1 AND status='active' AND id <> $2`,
        [tidOf(req), p.id])).rows[0].n;
      const limit = req.ent.limits.affiliate_partners;
      if (limit != null && activeCount >= Number(limit)) {
        S.fail(403, `plan limit reached: affiliate_partners (${activeCount}/${limit})`,
          'limit_reached', { limit: 'affiliate_partners', used: activeCount, max: Number(limit) });
      }
    }
    await db.query(
      `UPDATE affiliate_profiles SET status=$3, status_reason=$4, reviewed_by=$5,
         reviewed_at=now(), updated_at=now() WHERE tenant_id=$1 AND id=$2`,
      [tidOf(req), p.id, status, why, actorOf(req)]);
    await db.query(
      `INSERT INTO affiliate_status_history(profile_id, from_status, to_status, reason, actor_label)
       VALUES ($1,$2,$3,$4,$5)`, [p.id, p.status, status, why, actorOf(req)]);
    let code = (await db.query(
      "SELECT code FROM affiliate_codes WHERE profile_id=$1 AND status='active'",
      [p.id])).rows[0];
    if (status === 'active' && !code) {
      for (let i = 0; i < 8 && !code; i++) {
        const c = 'ORB' + crypto.randomBytes(3).toString('hex').toUpperCase();
        const ins = await db.query(
          `INSERT INTO affiliate_codes(profile_id, code) VALUES ($1,$2)
           ON CONFLICT DO NOTHING RETURNING code`, [p.id, c]);
        code = ins.rows[0];
      }
    }
    if (['suspended', 'closed', 'rejected'].includes(status)) {
      await db.query(
        `UPDATE affiliate_attributions SET status='expired', status_reason=$2, updated_at=now()
          WHERE profile_id=$1 AND status='active' AND locked_at IS NULL`,
        [p.id, `affiliate ${status}: attribution released`]);
    }
    if (status !== 'active') {
      // Marketer portal (096): leaving active ends every portal session
      // in this same transaction — suspension cuts access immediately.
      await require('./marketer-portal').killSessionsTx(db, p.id);
    }
    await S.auditSaas(db, actorOf(req), tidOf(req), 'affiliate.status',
      { id: Number(p.id), from: p.status, to: status, reason: why });
  });
  return getAffiliateDetail(req, ref);
}
function mountAffiliates(app, A) {
  app.get('/affiliates', A(async (req) => {
    gate(req, 'affiliate');
    const f = req.query || {};
    const args = [tidOf(req)]; const where = ['p.tenant_id=$1'];
    if (f.status && AFF_STATUSES.includes(f.status)) {
      args.push(f.status); where.push(`p.status=$${args.length}`);
    }
    if (f.q) {
      args.push(`%${String(f.q).slice(0, 80)}%`);
      const i = args.length;
      where.push(`(p.display_name ILIKE $${i} OR u.email ILIKE $${i} OR p.contact_email ILIKE $${i}
        OR p.company_name ILIKE $${i}
        OR EXISTS (SELECT 1 FROM affiliate_codes c WHERE c.profile_id=p.id AND c.code ILIKE $${i}))`);
    }
    const rows = (await query(
      `SELECT p.*, COALESCE(u.email, p.contact_email) AS email, u.email_verified_at,
         (SELECT code FROM affiliate_codes c WHERE c.profile_id=p.id AND c.status='active') AS code,
         (SELECT count(*) FROM saas_tenant_referrals r
           WHERE r.tenant_id=$1 AND r.profile_id=p.id) AS referrals,
         (SELECT count(*) FROM attribution_touchpoints t WHERE t.profile_id=p.id
            AND t.outcome IN ('attributed','repeat','kept_existing')) AS clicks
       FROM affiliate_profiles p LEFT JOIN users u ON u.id=p.user_id
       WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC LIMIT 500`, args)).rows;
    const counts = (await query(
      `SELECT status, count(*)::int AS n FROM affiliate_profiles
        WHERE tenant_id=$1 GROUP BY status`, [tidOf(req)])).rows;
    return { ok: true, items: rows.map(presentProfile),
      counts: Object.fromEntries(counts.map(c => [c.status, c.n])),
      program_url: `${S.storefrontUrl(req.tenant)}/affiliate` };
  }));
  app.post('/affiliates', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const b = req.body || {};
    const name = S.clean(b.display_name, 160);
    if (!name) S.fail(400, 'display_name is required');
    const status = AFF_STATUSES.includes(b.status) ? b.status : 'pending_approval';
    const accountType = ACC_TYPES.includes(b.account_type) ? b.account_type : 'individual';
    // Portal account (096): an email creates the marketer's sign-in
    // account; a password is optional (otherwise the tenant issues the
    // one-time activation link from the marketer's page).
    const email = b.email ? String(b.email).trim().toLowerCase() : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      S.fail(400, 'enter a valid email');
    }
    let passwordHash = null;
    if (b.password) {
      const problem = require('../../core/security')
        .passwordProblem(String(b.password), email || '');
      if (problem) S.fail(400, problem, 'weak_password');
      if (!email) S.fail(400, 'an email is required with a portal password');
      passwordHash = await require('../../lib/auth').hashPassword(String(b.password));
    }
    const id = await tx(async (db) => {
      const row = (await db.query(
        `INSERT INTO affiliate_profiles(tenant_id, display_name, status, account_type,
           company_name, country, city, phone, website, channels, social_profiles, experience,
           contact_email)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [tidOf(req), name, status, accountType, S.clean(b.company_name, 160),
         S.clean(b.country, 80), S.clean(b.city, 80), S.clean(b.phone, 40),
         S.clean(b.website, 300),
         Array.isArray(b.channels) ? b.channels.map(x => S.clean(x, 40)).filter(Boolean) : [],
         Array.isArray(b.social_profiles)
           ? b.social_profiles.map(x => S.clean(x, 300)).filter(Boolean) : [],
         S.clean(b.experience, 2000), email])).rows[0];
      if (email) {
        await require('./marketer-portal')
          .ensureAccount(db, tidOf(req), row.id, email, passwordHash);
      }
      await db.query(
        `INSERT INTO affiliate_status_history(profile_id, from_status, to_status, reason, actor_label)
         VALUES ($1,NULL,$2,$3,$4)`,
        [row.id, status, S.clean(b.reason, 500) || 'application', actorOf(req)]);
      await S.auditSaas(db, actorOf(req), tidOf(req), 'affiliate.create',
        { id: Number(row.id), status });
      return row.id;
    });
    if (status === 'active') {
      const detail = await getAffiliateDetail(req, id);
      if (!detail.code) {
        await query(
          `INSERT INTO affiliate_codes(profile_id, code) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
          [id, 'ORB' + crypto.randomBytes(3).toString('hex').toUpperCase()]);
      }
      return { ok: true, ...(await getAffiliateDetail(req, id)) };
    }
    return { ok: true, ...(await getAffiliateDetail(req, id)) };
  }));
  app.get('/affiliates/:id/finance', A(async (req) => {
    gate(req, 'affiliate');
    const d = await getAffiliateDetail(req, req.params.id);
    return { ok: true, ...d.finance };
  }));
  app.get('/affiliates/:id', A(async (req) => {
    gate(req, 'affiliate');
    return { ok: true, ...(await getAffiliateDetail(req, req.params.id)) };
  }));
  app.post('/affiliates/:id/status', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const b = req.body || {};
    return { ok: true, ...(await setAffiliateStatus(req, req.params.id, b.status, b.reason)) };
  }));
  app.post('/affiliates/:id/code', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const c = String((req.body || {}).code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(c) || c.length < 4 || c.length > 24) {
      S.fail(400, 'code: 4–24 letters/digits with optional hyphens');
    }
    await tx(async (db) => {
      const p = await profileRow(db, req, req.params.id);
      if (p.status !== 'active') S.fail(409, 'only active affiliates have a code', 'conflict');
      const exists = (await db.query(
        'SELECT profile_id FROM affiliate_codes WHERE upper(code)=$1', [c])).rows[0];
      if (exists) S.fail(409, 'this code is already used (codes are never reused)', 'conflict');
      await db.query(
        "UPDATE affiliate_codes SET status='alias' WHERE profile_id=$1 AND status='active'",
        [p.id]);
      await db.query('INSERT INTO affiliate_codes(profile_id, code) VALUES ($1,$2)', [p.id, c]);
      await S.auditSaas(db, actorOf(req), tidOf(req), 'affiliate.code_change',
        { id: Number(p.id), code: c });
    });
    return { ok: true, ...(await getAffiliateDetail(req, req.params.id)) };
  }));
  app.post('/affiliates/:id/retire-code', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    await tx(async (db) => {
      const p = await profileRow(db, req, req.params.id);
      const r = await db.query(
        `UPDATE affiliate_codes SET status='retired'
          WHERE profile_id=$1 AND upper(code)=upper($2) AND status='alias' RETURNING code`,
        [p.id, String((req.body || {}).code || '')]);
      if (!r.rows[0]) S.fail(400, 'only an alias (old) code can be retired');
      await S.auditSaas(db, actorOf(req), tidOf(req), 'affiliate.code_retire',
        { id: Number(p.id), code: r.rows[0].code });
    });
    return { ok: true, ...(await getAffiliateDetail(req, req.params.id)) };
  }));

  // Marketer portal account management (096): the tenant issues the
  // one-time activation/reset link (shown once to copy), ends sessions,
  // resets two-factor and unlocks — foreign marketer id answers 404.
  const portalProfile = async (req) => profileRow({ query }, req, req.params.id);
  app.get('/affiliates/:id/portal', A(async (req) => {
    gate(req, 'affiliate');
    const p = await portalProfile(req);
    return { ok: true, ...(await require('./marketer-portal')
      .portalState(req.tenant, p)) };
  }));
  app.post('/affiliates/:id/portal/link', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const p = await portalProfile(req);
    const email = (req.body || {}).email
      ? String(req.body.email).trim().toLowerCase() : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      S.fail(400, 'enter a valid email');
    }
    return require('./marketer-portal')
      .issueLink(req.tenant, actorOf(req), p, email);
  }));
  app.post('/affiliates/:id/portal/sessions/end', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const p = await portalProfile(req);
    return require('./marketer-portal').endSessions(req.tenant, actorOf(req), p);
  }));
  app.post('/affiliates/:id/portal/mfa-reset', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const p = await portalProfile(req);
    return require('./marketer-portal').resetMfa(req.tenant, actorOf(req), p);
  }));
  app.post('/affiliates/:id/portal/unlock', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const p = await portalProfile(req);
    return require('./marketer-portal').unlock(req.tenant, actorOf(req), p);
  }));

  app.get('/referrals', A(async (req) => {
    gate(req, 'affiliate');
    const f = req.query || {};
    let where = ''; const args = [];
    if (f.status) {
      const map = { under_review: "r.status='pending' AND r.stage='under_review'",
        interested_lead: "r.status='pending' AND r.stage='interested_lead'",
        qualified: "r.status='pending' AND r.stage='qualified'",
        in_progress: "r.status='pending' AND r.stage='in_progress'",
        awaiting_payment: "r.status='pending' AND r.stage='awaiting_payment'",
        successful: "r.status IN ('approved','paid')",
        approved: "r.status='approved'", paid: "r.status='paid'",
        pending: "r.status='pending'", rejected: "r.status='rejected'" };
      if (map[f.status]) where += ` AND ${map[f.status]}`;
    }
    if (f.affiliate) { args.push(String(f.affiliate)); where += ` AND r.profile_id::text=$${args.length + 1}`; }
    const items = await referralRows(req, where, args);
    const byStatus = {};
    for (const r of items) {
      byStatus[r.status] = byStatus[r.status] || { n: 0, commission: 0 };
      byStatus[r.status].n++; byStatus[r.status].commission += r.commission_amount;
    }
    return { ok: true, items, by_status: byStatus };
  }));
  app.post('/referrals/:id/review', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const b = req.body || {};
    const why = S.clean(b.reason, 500);
    if (!why) S.fail(400, 'a reason is required');
    const target = String(b.status || '');
    const stages = ['interested_lead', 'qualified', 'in_progress',
      'awaiting_payment', 'rejected', 'cancelled', 'paid'];
    if (!stages.includes(target)) {
      S.fail(400, `status must be one of ${stages.join(', ')} (successful needs a confirmed payment)`);
    }
    await tx(async (db) => {
      const r = (await db.query(
        'SELECT * FROM saas_tenant_referrals WHERE tenant_id=$1 AND id=$2 FOR UPDATE',
        [tidOf(req), idOf(req.params.id) || 0])).rows[0];
      if (!r) notFound('referral');
      if (target === 'paid') {
        if (r.status !== 'approved') {
          S.fail(409, 'commission is paid only after a confirmed collected payment approves it', 'conflict');
        }
        await db.query(
          `UPDATE saas_tenant_referrals SET status='paid', status_reason=$3,
             reviewed_by=$4, reviewed_at=now(), updated_at=now()
            WHERE tenant_id=$1 AND id=$2`, [tidOf(req), r.id, why, actorOf(req)]);
      } else if (target === 'rejected' || target === 'cancelled') {
        if (r.status === 'paid') S.fail(409, 'a paid referral cannot be rejected', 'conflict');
        await db.query(
          `UPDATE saas_tenant_referrals SET status='rejected', stage=$3, status_reason=$4,
             reviewed_by=$5, reviewed_at=now(), updated_at=now()
            WHERE tenant_id=$1 AND id=$2`,
          [tidOf(req), r.id, target === 'cancelled' ? 'cancelled' : r.stage, why, actorOf(req)]);
      } else {
        if (r.status !== 'pending') {
          S.fail(409, `referral is ${r.status}; its stage no longer changes in review`, 'conflict');
        }
        const order = ['under_review', 'interested_lead', 'qualified',
          'in_progress', 'awaiting_payment'];
        if (order.indexOf(target) < order.indexOf(r.stage)) {
          S.fail(409, `referral cannot move ${r.stage} → ${target} in review`, 'conflict');
        }
        await db.query(
          `UPDATE saas_tenant_referrals SET stage=$3, status_reason=$4,
             reviewed_by=$5, reviewed_at=now(), updated_at=now()
            WHERE tenant_id=$1 AND id=$2`, [tidOf(req), r.id, target, why, actorOf(req)]);
      }
      await S.auditSaas(db, actorOf(req), tidOf(req), 'referral.review',
        { id: Number(r.id), from: r.status, stage: r.stage, to: target, reason: why });
    });
    const items = await referralRows(req, 'AND r.id=$2', [idOf(req.params.id)]);
    return { ok: true, ...items[0] };
  }));
}

/* Affiliate program: tenant settings + versioned terms/contract + groups +
 * public-page texts. Publishing new terms never rewrites a version a
 * marketer already accepted (admin rule, tenant table). */
const PROGRAM_DEFAULTS = {
  enabled: false, default_rate: 15, cookie_days: 90, min_payout: 100,
  approval_mode: 'manual', allow_account_types: ['individual', 'company'],
  max_links_per_affiliate: 100, group_rates: {},
  page: { ar: {}, en: {} },
};
const PAGE_TEXT_KEYS = ['hero_headline', 'hero_subheadline',
  'commission_text', 'payout_text'];
async function programSettings(req) {
  const settings = settingsOf(req);
  const p = (settings && settings.affiliate_program) || {};
  return { ...PROGRAM_DEFAULTS, ...p,
    page: { ar: { ...((p.page || {}).ar || {}) },
      en: { ...((p.page || {}).en || {}) } } };
}
async function programView(req) {
  const [prog, terms, groups, counts] = await Promise.all([
    programSettings(req),
    query(`SELECT version, lang_ar, lang_en, contract_ar, contract_en, is_current,
             created_by, created_at FROM tenant_affiliate_terms WHERE tenant_id=$1
            ORDER BY created_at DESC`, [tidOf(req)]),
    query(`SELECT g.id, g.key, g.name, g.created_at,
             COALESCE(json_agg(ap.id) FILTER (WHERE ap.id IS NOT NULL), '[]') AS member_ids
           FROM affiliate_groups g
           LEFT JOIN affiliate_group_members pg ON pg.group_id=g.id
           LEFT JOIN affiliate_profiles ap ON ap.id=pg.profile_id AND ap.tenant_id=$1
          WHERE g.tenant_id=$1 GROUP BY g.id ORDER BY g.name`, [tidOf(req)]),
    query(`SELECT count(*) FILTER (WHERE status='active')::int AS active,
             count(*) FILTER (WHERE status IN ('pending_verification','pending_approval'))::int AS pending,
             count(*)::int AS total FROM affiliate_profiles WHERE tenant_id=$1`, [tidOf(req)]),
  ]);
  const current = terms.rows.find(t => t.is_current) || null;
  const groupItems = groups.rows.map(g => ({ id: Number(g.id), key: g.key,
    name: g.name, members: g.member_ids.map(Number),
    created_at: g.created_at,
    rate: prog.group_rates && prog.group_rates[g.key] != null
      ? prog.group_rates[g.key] : null }));
  return { settings: { approval_mode: prog.approval_mode,
      allow_account_types: prog.allow_account_types,
      max_links_per_affiliate: prog.max_links_per_affiliate,
      enabled: prog.enabled, default_rate: prog.default_rate,
      cookie_days: prog.cookie_days, min_payout: prog.min_payout },
    page: prog.page,
    program_url: `${S.storefrontUrl(req.tenant)}/affiliate`,
    current_terms_version: current ? current.version : null,
    terms: terms.rows.map(t => ({ version: t.version, is_current: t.is_current,
      lang_ar: t.lang_ar, lang_en: t.lang_en,
      contract_ar: t.contract_ar, contract_en: t.contract_en,
      created_by: t.created_by, created_at: t.created_at })),
    contract_defaults: { ar: '', en: '' },
    groups: groupItems, counts: counts.rows[0] };
}
function mountProgram(app, A) {
  app.get('/affiliate-program', A(async (req) => {
    gate(req, 'affiliate');
    return { ok: true, ...(await programView(req)) };
  }));
  app.put('/affiliate-program', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const b = req.body || {};
    const cur = await programSettings(req);
    const num = (v, d, lo, hi) => {
      const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
    };
    const next = { ...cur,
      enabled: b.enabled != null ? !!b.enabled : cur.enabled,
      default_rate: num(b.default_rate, cur.default_rate, 0, 100),
      cookie_days: Math.round(num(b.cookie_days, cur.cookie_days, 1, 365)),
      min_payout: num(b.min_payout, cur.min_payout, 0, 1e7),
      approval_mode: ['manual', 'auto'].includes(b.approval_mode)
        ? b.approval_mode : cur.approval_mode,
      allow_account_types: Array.isArray(b.allow_account_types)
        ? b.allow_account_types.filter(x => ACC_TYPES.includes(x))
        : cur.allow_account_types,
      max_links_per_affiliate: Math.round(num(b.max_links_per_affiliate,
        cur.max_links_per_affiliate, 1, 1000)),
      page: { ar: { ...cur.page.ar }, en: { ...cur.page.en } },
    };
    if (b.page && typeof b.page === 'object') {
      for (const lang of ['ar', 'en']) {
        const src = b.page[lang];
        if (!src || typeof src !== 'object') continue;
        for (const k of PAGE_TEXT_KEYS) {
          if (src[k] != null) next.page[lang][k] = S.clean(src[k], 2000);
        }
        if (Array.isArray(src.extra_faq)) {
          next.page[lang].extra_faq = src.extra_faq.slice(0, 6)
            .map(x => ({ q: S.clean(x && x.q, 200), a: S.clean(x && x.a, 800) }))
            .filter(x => x.q && x.a);
        }
      }
    }
    await saveSettings(req, { affiliate_program: next });
    return { ok: true, ...(await programView(req)) };
  }));
  app.post('/affiliate-program/terms', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const b = req.body || {};
    const langAr = S.clean(b.lang_ar || b.terms_ar, 20000);
    const langEn = S.clean(b.lang_en || b.terms_en, 20000);
    if (!langAr || !langEn) S.fail(400, 'terms text is required in Arabic and English');
    const row = await tx(async (db) => {
      const existing = new Set((await db.query(
        'SELECT version FROM tenant_affiliate_terms WHERE tenant_id=$1',
        [tidOf(req)])).rows.map(r => r.version));
      let version = S.clean(b.version, 40);
      if (!version) {
        let n = existing.size + 1;
        while (existing.has(String(n))) n++;
        version = String(n);
      }
      if (existing.has(version)) {
        S.fail(409, 'this version already exists (accepted versions are never rewritten)', 'conflict');
      }
      await db.query('UPDATE tenant_affiliate_terms SET is_current=false WHERE tenant_id=$1',
        [tidOf(req)]);
      const r = (await db.query(
        `INSERT INTO tenant_affiliate_terms(tenant_id, version, lang_ar, lang_en,
           contract_ar, contract_en, is_current, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,true,$7) RETURNING version`,
        [tidOf(req), version, langAr, langEn,
         S.clean(b.contract_ar, 20000), S.clean(b.contract_en, 20000),
         actorOf(req)])).rows[0];
      await S.auditSaas(db, actorOf(req), tidOf(req), 'affiliate.terms_publish',
        { version: r.version });
      return r;
    });
    return { ok: true, version: row.version, ...(await programView(req)) };
  }));
  app.get('/affiliate-groups', A(async (req) => {
    gate(req, 'affiliate');
    return { ok: true, items: (await programView(req)).groups };
  }));
  // Admin saveGroup shape: one group per save, members are marketer ids.
  app.put('/affiliate-groups', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const b = req.body || {};
    const name = S.clean(b.name, 80);
    if (!name) S.fail(400, 'name is required');
    const key = String(b.key || '').trim().toLowerCase();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)) {
      S.fail(400, 'key must be lowercase letters, digits and dashes');
    }
    const members = [...new Set((b.members || []).map(idOf).filter(Boolean))];
    const rate = b.rate == null || b.rate === '' ? null : Number(b.rate);
    if (rate != null && !(rate >= 0 && rate <= 100)) S.fail(400, 'group rate must be 0–100');
    const saved = await tx(async (db) => {
      if (members.length) {
        const n = Number((await db.query(
          'SELECT count(*) FROM affiliate_profiles WHERE tenant_id=$1 AND id = ANY($2::bigint[])',
          [tidOf(req), members])).rows[0].count);
        if (n !== members.length) notFound('affiliate');
      }
      const g = (await db.query(
        `INSERT INTO affiliate_groups(tenant_id, key, name) VALUES ($1,$2,$3)
         ON CONFLICT (tenant_id, key) DO UPDATE SET name=EXCLUDED.name RETURNING id`,
        [tidOf(req), key, name])).rows[0];
      const before = (await db.query(
        'SELECT profile_id FROM affiliate_group_members WHERE group_id=$1', [g.id]))
        .rows.map(r => Number(r.profile_id));
      await db.query('DELETE FROM affiliate_group_members WHERE group_id=$1', [g.id]);
      for (const m of members) {
        await db.query(
          'INSERT INTO affiliate_group_members(group_id, profile_id) VALUES ($1,$2)',
          [g.id, m]);
      }
      await S.auditSaas(db, actorOf(req), tidOf(req), 'affiliate_group.save',
        { id: Number(g.id), key, name, members, before });
      return { id: Number(g.id), key, name, members };
    });
    if (rate != null) {
      const cur = await programSettings(req);
      await saveSettings(req, { affiliate_program: { ...cur,
        group_rates: { ...cur.group_rates, [key]: rate } } });
    }
    return { ok: true, ...saved };
  }));
  app.get('/affiliate-page', A(async (req) => {
    gate(req, 'affiliate');
    const prog = await programView(req);
    const cur = prog.terms.find(t => t.is_current) || null;
    return { ok: true, program_url: prog.program_url,
      enabled: prog.settings.enabled,
      default_rate: prog.settings.default_rate,
      cookie_days: prog.settings.cookie_days,
      min_payout: prog.settings.min_payout,
      allow_account_types: prog.settings.allow_account_types,
      page: prog.page, draft: null,
      terms_version: cur ? cur.version : null,
      lang_ar: cur ? cur.lang_ar : null, lang_en: cur ? cur.lang_en : null,
      contract_ar: cur ? cur.contract_ar : null,
      contract_en: cur ? cur.contract_en : null };
  }));
}

/* ---------------- public program page (tenant twin of /affiliate) ----
 * Served on the tenant's own path (/{username}/affiliate, /en, /terms):
 * the tenant's own page texts, their versioned terms/contract (current
 * plus every earlier version, never rewritten), and an application
 * form whose submissions land as pending marketers of THIS tenant
 * only. Commission/payout figures appear only in the texts the tenant
 * wrote (admin rule: no invented rates). The applicant sets their portal
 * password here (096); the account opens only after the tenant approves
 * the application in its panel, even in auto mode. */
const PUBLIC_CHANNELS = ['website', 'blog', 'social_media', 'youtube',
  'podcast', 'email', 'whatsapp', 'community', 'consulting', 'events',
  'paid_ads', 'other'];
const escHtml = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');
async function publicProgramData(tenant) {
  if (!tenant || S.isPlatform(tenant)) notFound('program');
  const p = ((tenant.settings || {}).affiliate_program) || {};
  const prog = { ...PROGRAM_DEFAULTS, ...p,
    page: { ar: { ...((p.page || {}).ar || {}) },
      en: { ...((p.page || {}).en || {}) } } };
  const [terms, ent] = await Promise.all([
    query(`SELECT version, lang_ar, lang_en, contract_ar, contract_en,
             is_current, created_at FROM tenant_affiliate_terms
            WHERE tenant_id=$1 ORDER BY created_at DESC`, [tenant.id]),
    S.entitlementsFor(tenant).catch(() => null),
  ]);
  const current = terms.rows.find(t => t.is_current) || null;
  const moduleOn = !!(ent && ent.modules && ent.modules.affiliate
    && ent.modules.affiliate.enabled);
  return { prog, terms: terms.rows, current, moduleOn,
    open: !!(prog.enabled && moduleOn && current) };
}
function publicShell(tenant, lang, title, body) {
  const en = lang === 'en';
  const logo = tenant.branding && tenant.branding.logo_url;
  return `<!doctype html><html lang="${en ? 'en' : 'ar'}" dir="${en ? 'ltr' : 'rtl'}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)} · ${escHtml(tenant.name)}</title>
<meta name="description" content="${escHtml(title)}">
<style>body{font-family:system-ui,sans-serif;margin:0;background:#f6f8fb;color:#12263a;line-height:1.7}
main{max-width:820px;margin:0 auto;padding:32px 20px 64px}header{display:flex;gap:12px;align-items:center}
header img{height:44px;max-width:180px;object-fit:contain}h1{font-size:2rem;margin:.6em 0 .3em}
.card{background:#fff;border:1px solid #dbe4ef;border-radius:16px;padding:22px;margin:18px 0}
label{display:block;margin:12px 0 4px;font-weight:700}input,select,textarea{width:100%;box-sizing:border-box;
padding:10px 12px;border:1px solid #b9c8da;border-radius:10px;font:inherit;background:#fff}
button{background:#0b2545;color:#fff;border:0;border-radius:10px;padding:12px 26px;font:inherit;font-weight:800;cursor:pointer}
.muted{color:#5a718c}.row{display:grid;grid-template-columns:1fr 1fr;gap:14px}@media(max-width:640px){.row{grid-template-columns:1fr}}
details{margin:10px 0}summary{cursor:pointer;font-weight:700}.pre{white-space:pre-wrap}
a{color:#0f5f8f}.check{display:flex;gap:8px;align-items:flex-start;font-weight:400}.check input{width:auto;margin-top:6px}
.ch{display:inline-block;margin:4px 8px 4px 0;font-weight:400}.ch input{width:auto}</style></head>
<body><main><header>${logo ? `<img src="${escHtml(logo)}" alt="">` : ''}
<a href="/${escHtml(tenant.slug)}/">${escHtml(tenant.name)}</a>
<span style="margin-inline-start:auto"><a href="/${escHtml(tenant.slug)}/affiliate${en ? '' : '/en'}">${en ? 'العربية' : 'English'}</a></span></header>
${body}</main></body></html>`;
}
async function renderPublicProgram(tenant, lang = 'ar') {
  const en = lang === 'en';
  const { prog, terms, current, open } = await publicProgramData(tenant);
  const t = (prog.page && prog.page[en ? 'en' : 'ar']) || {};
  const headline = t.hero_headline || (en
    ? `Affiliate program at ${tenant.name}`
    : `برنامج التسويق بالعمولة لدى ${tenant.name}`);
  const sub = (t.hero_subheadline || (en
    ? 'Promote our services with your own link. A commission is earned only on a confirmed, collected payment.'
    : 'سوّق لخدماتنا برابطك الخاص. تُحتسب العمولة على الدفع المؤكد المحصّل فقط.'))
    .replace(/\{days\}/g, String(prog.cookie_days));
  const faq = Array.isArray(t.extra_faq) ? t.extra_faq : [];
  const termsHtml = terms.length ? `<section class="card"><h2>${en ? 'Program terms' : 'شروط البرنامج'}</h2>
${terms.map(v => `<details${v.is_current ? ' open' : ''}><summary>${en ? 'Version' : 'الإصدار'} ${escHtml(v.version)}${v.is_current ? (en ? ' (current)' : ' (الحالي)') : ''} · ${escHtml(String(v.created_at).slice(0, 10))}</summary>
<div class="pre">${escHtml(en ? v.lang_en : v.lang_ar)}</div>
${(en ? v.contract_en : v.contract_ar) ? `<h3>${en ? 'Electronic contract' : 'العقد الإلكتروني'}</h3><div class="pre">${escHtml(en ? v.contract_en : v.contract_ar)}</div>` : ''}</details>`).join('')}
<p><a href="/${escHtml(tenant.slug)}/affiliate${en ? '/en' : ''}/terms">${en ? 'Terms page' : 'صفحة الشروط'}</a></p></section>` : '';
  const form = open ? `<section class="card"><h2>${en ? 'Apply as a marketer' : 'التقديم كمسوق'}</h2>
<form method="post" action="/api/orbit/affiliate/apply?tenant=${encodeURIComponent(tenant.slug)}&lang=${en ? 'en' : 'ar'}">
<div class="row"><div><label>${en ? 'Full name' : 'الاسم الكامل'}<input name="full_name" required maxlength="120"></label></div>
<div><label>${en ? 'Email' : 'البريد الإلكتروني'}<input name="email" type="email" required maxlength="160" dir="ltr"></label></div></div>
<div class="row"><div><label>${en ? 'Mobile' : 'رقم الجوال'}<input name="phone" required maxlength="40" dir="ltr"></label></div>
<div><label>${en ? 'Account type' : 'نوع الحساب'}<select name="account_type">
${prog.allow_account_types.map(x => `<option value="${escHtml(x)}">${escHtml({ individual: en ? 'Individual' : 'فرد', company: en ? 'Company' : 'شركة', institution: en ? 'Institution' : 'جهة' }[x] || x)}</option>`).join('')}
</select></label></div></div>
<div class="row"><div><label>${en ? 'Company / organisation' : 'اسم الشركة / الجهة'}<input name="company_name" maxlength="160"></label></div>
<div><label>${en ? 'City' : 'المدينة'}<input name="city" maxlength="80"></label></div></div>
<label>${en ? 'Promotion channels' : 'قنوات التسويق'}</label>
<div>${PUBLIC_CHANNELS.map(c => `<label class="ch"><input type="checkbox" name="channels" value="${c}"> ${escHtml(c)}</label>`).join('')}</div>
<label>${en ? 'Website (https://)' : 'الموقع (https://)'}<input name="website" maxlength="300" dir="ltr" placeholder="https://"></label>
<label>${en ? 'Experience' : 'خبرتك في التسويق'}<textarea name="experience" rows="3" maxlength="2000"></textarea></label>
<label>${en ? 'Portal password (10+ characters)' : 'كلمة مرور بوابة المسوق (١٠ أحرف فأكثر)'}<input name="password" type="password" required minlength="10" maxlength="72" autocomplete="new-password" dir="ltr"></label>
<p class="muted">${en
    ? 'You will sign in to your marketer portal with this email and password once the business approves your application.'
    : 'ستدخل بوابة المسوق بهذا البريد وكلمة المرور بعد اعتماد المنشأة لطلبك.'}</p>
<label class="check"><input type="checkbox" name="accept_terms" value="1" required>
<span>${en ? `I accept the program terms (version ${escHtml(current.version)})` : `أوافق على شروط البرنامج (الإصدار ${escHtml(current.version)})`}</span></label>
<p><button type="submit">${en ? 'Send application' : 'إرسال الطلب'}</button></p>
<p class="muted">${en ? 'Your application goes to this business only and waits for its approval.' : 'يصل طلبك إلى هذه المنشأة فقط وينتظر اعتمادها.'}</p>
</form>
<p>${en ? 'Already a marketer here?' : 'مسوق معتمد لدى هذه المنشأة؟'}
<a href="/${escHtml(tenant.slug)}/affiliate/portal${en ? '/en' : ''}">${en ? 'Sign in to the marketer portal' : 'ادخل بوابة المسوق'}</a></p>
</section>`
    : `<section class="card"><p>${en ? 'Applications are not open right now.' : 'التقديم غير مفتوح حاليًا.'}</p>
<p>${en ? 'Already a marketer here?' : 'مسوق معتمد لدى هذه المنشأة؟'}
<a href="/${escHtml(tenant.slug)}/affiliate/portal${en ? '/en' : ''}">${en ? 'Sign in to the marketer portal' : 'ادخل بوابة المسوق'}</a></p></section>`;
  const body = `<h1>${escHtml(headline)}</h1><p>${escHtml(sub)}</p>
<p class="muted">${en ? `Attribution window: ${prog.cookie_days} days.` : `مدة الإسناد: ${prog.cookie_days} يومًا.`}</p>
${t.commission_text ? `<section class="card"><h2>${en ? 'Commission' : 'العمولة'}</h2><div class="pre">${escHtml(t.commission_text)}</div></section>` : ''}
${t.payout_text ? `<section class="card"><h2>${en ? 'Payouts' : 'الصرف'}</h2><div class="pre">${escHtml(t.payout_text)}</div></section>` : ''}
${faq.length ? `<section class="card"><h2>${en ? 'Questions' : 'أسئلة شائعة'}</h2>${faq.map(x => `<details><summary>${escHtml(x.q)}</summary><div class="pre">${escHtml(x.a)}</div></details>`).join('')}</section>` : ''}
${termsHtml}${form}`;
  return publicShell(tenant, lang, headline, body);
}
async function renderPublicTerms(tenant, lang = 'ar') {
  const en = lang === 'en';
  const { terms } = await publicProgramData(tenant);
  const body = `<h1>${en ? 'Affiliate program terms' : 'شروط برنامج التسويق بالعمولة'}</h1>
${terms.length ? terms.map(v => `<section class="card"><h2>${en ? 'Version' : 'الإصدار'} ${escHtml(v.version)}${v.is_current ? (en ? ' (current)' : ' (الحالي)') : ''}</h2>
<p class="muted">${escHtml(String(v.created_at).slice(0, 10))}</p>
<div class="pre">${escHtml(en ? v.lang_en : v.lang_ar)}</div>
${(en ? v.contract_en : v.contract_ar) ? `<h3>${en ? 'Electronic contract' : 'العقد الإلكتروني'}</h3><div class="pre">${escHtml(en ? v.contract_en : v.contract_ar)}</div>` : ''}</section>`).join('')
    : `<p>${en ? 'No terms published yet.' : 'لا شروط منشورة بعد.'}</p>`}
<p><a href="/${escHtml(tenant.slug)}/affiliate${en ? '/en' : ''}">${en ? 'Back to the program' : 'عودة إلى صفحة البرنامج'}</a></p>`;
  return publicShell(tenant, lang,
    en ? 'Affiliate program terms' : 'شروط برنامج التسويق بالعمولة', body);
}
async function applyPublicProgram(tenant, input = {}) {
  const lang = input.lang === 'en' ? 'en' : 'ar';
  const en = lang === 'en';
  const { prog, current, moduleOn, open } = await publicProgramData(tenant);
  if (!moduleOn) S.fail(403, 'affiliate module is not in this plan', 'upgrade_required');
  if (!open) S.fail(403, en ? 'Registration is not open yet.' : 'التسجيل غير متاح حاليا.', 'registration_closed');
  const name = cleanText(input.full_name, 120);
  const email = String(input.email || '').trim().toLowerCase();
  const phone = cleanText(input.phone, 40);
  const type = ACC_TYPES.includes(input.account_type) ? input.account_type : null;
  const company = cleanText(input.company_name, 160);
  const channels = (Array.isArray(input.channels) ? input.channels
    : input.channels ? [input.channels] : [])
    .map(String).filter(c => PUBLIC_CHANNELS.includes(c));
  const website = cleanText(input.website, 300);
  const yes = (v) => v === true || ['on', 'true', '1', 'yes'].includes(String(v).toLowerCase());
  const bad = (m) => S.fail(422, m, 'invalid_registration');
  if (!name || name.length < 3) bad(en ? 'Enter your full name' : 'أدخل الاسم الكامل');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) bad(en ? 'Enter a valid email' : 'أدخل بريدا إلكترونيا صحيحا');
  if (!phone) bad(en ? 'Enter your mobile number' : 'أدخل رقم الجوال');
  if (!type || !prog.allow_account_types.includes(type)) bad(en ? 'Choose an account type' : 'اختر نوع الحساب');
  if (type !== 'individual' && !company) bad(en ? 'Enter the company name' : 'أدخل اسم الجهة');
  if (!channels.length) bad(en ? 'Choose at least one channel' : 'اختر قناة واحدة على الأقل');
  if (website && !/^https:\/\//.test(website)) bad(en ? 'Use a full https:// address' : 'استخدم رابطا كاملا يبدأ بـ https://');
  if (!yes(input.accept_terms)) bad(en ? 'Please accept the program terms' : 'يلزم قبول شروط البرنامج');
  // Portal password (096): set at application, usable only after the
  // tenant approves. Optional in the API for older clients; the public
  // form requires it. Stored only as a bcrypt hash on the account row.
  let passwordHash = null;
  if (input.password) {
    const problem = require('../../core/security')
      .passwordProblem(String(input.password), email);
    if (problem) bad(en ? problem : 'كلمة المرور: ١٠ أحرف فأكثر، وليست شائعة ولا تحتوي اسم بريدك');
    passwordHash = await require('../../lib/auth')
      .hashPassword(String(input.password));
  }
  const out = await tx(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',
      [`affiliate-apply:${tenant.id}:${email}`]);
    const dup = (await db.query(
      `SELECT p.id FROM affiliate_profiles p
         LEFT JOIN users u ON u.id = p.user_id
        WHERE p.tenant_id = $1 AND p.status <> 'closed'
          AND (lower(p.contact_email) = $2 OR lower(u.email) = $2) LIMIT 1`,
      [tenant.id, email])).rows[0];
    if (dup) return { duplicate: true };
    const row = (await db.query(
      `INSERT INTO affiliate_profiles(tenant_id, display_name, contact_email,
         status, account_type, company_name, city, phone, website, channels,
         experience, lang, terms_version, terms_accepted_at)
       VALUES ($1,$2,$3,'pending_approval',$4,$5,$6,$7,$8,$9,$10,$11,$12,now())
       RETURNING id`,
      [tenant.id, company && type !== 'individual' ? company : name, email,
       type, company, cleanText(input.city, 80), phone, website, channels,
       cleanText(input.experience, 2000), lang, current.version])).rows[0];
    await require('./marketer-portal')
      .ensureAccount(db, tenant.id, row.id, email, passwordHash);
    await db.query(
      `INSERT INTO affiliate_status_history(profile_id, from_status, to_status, reason, actor_label)
       VALUES ($1,NULL,'pending_approval','public application','public:affiliate-apply')`,
      [row.id]);
    await S.auditSaas(db, 'public:affiliate-apply', tenant.id,
      'affiliate.application', { id: Number(row.id), terms_version: current.version });
    return { id: Number(row.id) };
  });
  return { ok: true, status: 'pending_approval', ...out };
}
function renderPublicApplyResult(tenant, lang, ok, message) {
  const en = lang === 'en';
  return publicShell(tenant, lang, en ? 'Application' : 'طلب الانضمام',
    `<section class="card"><h1>${ok ? (en ? 'Application received' : 'وصلنا طلبك') : (en ? 'Check your application' : 'راجع طلبك')}</h1>
<p>${escHtml(message)}</p>
<p><a href="/${escHtml(tenant.slug)}/affiliate${en ? '/en' : ''}">${en ? 'Back to the program' : 'عودة إلى صفحة البرنامج'}</a></p></section>`);
}

/* ---------------- verification center ----------------
 * Shared verify service with a tenant actor: results/runs/watchlists are
 * the tenant's own, the catalog is free tools only, and every execution
 * (run or claim) is charged against the plan's verify_runs_month quota.
 * A plan-only preview never consumes quota. Monid key entry, catalog sync
 * and platform quota allocation are super-admin-only and have no tenant
 * endpoint here. */
const verifySvc = require('../verify/service');
function tenantActor(req) {
  const write = ['owner', 'admin'].includes(req.tenantUser.role);
  return { type: 'tenant', id: String(req.tenantUser.id), userId: req.tenantUser.id,
    label: req.tenantUser.email, channel: 'app', roles: [req.tenantUser.role],
    tenant_id: tidOf(req),
    permissions: new Set(write
      ? ['verify.read', 'verify.run', 'verify.watch', 'verify.people']
      : ['verify.read']) };
}
async function verifyQuota(req) {
  const limit = req.ent.limits.verify_runs_month;
  const used = (await query(
    `SELECT COALESCE(sum(quota_units),0)::int AS n FROM verify_runs
      WHERE tenant_id=$1 AND status IN ('reserved','committed')
        AND created_at >= date_trunc('month', now())`,
    [tidOf(req)])).rows[0].n;
  return { used, limit: limit == null ? null : Number(limit),
    remaining: limit == null ? null : Math.max(0, Number(limit) - used) };
}
async function chargeVerifyQuota(req, units) {
  const q = await verifyQuota(req);
  if (q.limit != null && q.used + Math.max(1, units || 1) > q.limit) {
    S.fail(403, `plan limit reached: verify_runs_month (${q.used}/${q.limit})`,
      'limit_reached', { limit: 'verify_runs_month', used: q.used, max: q.limit });
  }
}
function mountVerify(app, A) {
  app.get('/verify/overview', A(async (req) => {
    gate(req, 'verification');
    const ov = await verifySvc.overview(tenantActor(req));
    const quota = await verifyQuota(req);
    // Buckets/platforms in the shared overview count the whole platform;
    // a tenant sees only its own usage against the same free-pool limits.
    const day = (await query(
      `SELECT grp, platform, provider, endpoint,
         count(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int AS today,
         count(*) FILTER (WHERE created_at >= date_trunc('hour', now()))::int AS hour,
         count(*) FILTER (WHERE created_at >= date_trunc('minute', now()))::int AS minute,
         max(created_at) AS last_run
       FROM verify_runs WHERE tenant_id=$1 AND status IN ('reserved','committed')
        AND created_at >= date_trunc('day', now())
       GROUP BY grp, platform, provider, endpoint`, [tidOf(req)])).rows;
    const sum = (pred, k) => day.filter(pred).reduce((n, r) => n + r[k], 0);
    const bucket = (used, limit) => ({ used, limit,
      remaining: Math.max(0, limit - used) });
    const L = ov.config.limits;
    const buckets = {
      social_day: bucket(sum(r => r.grp === 'social', 'today'), L.social_day),
      social_hour: bucket(sum(r => r.grp === 'social', 'hour'), L.social_hour),
      sft_day: bucket(sum(r => r.provider === 'sft', 'today'), L.sft_day),
      web_search_hour: bucket(sum(r => r.provider === 'tinyfish' && r.endpoint === '/free/search', 'hour'), L.web_search_hour),
      web_search_min: bucket(sum(r => r.provider === 'tinyfish' && r.endpoint === '/free/search', 'minute'), L.web_search_min),
      web_fetch_day: bucket(sum(r => r.endpoint === '/free/fetch', 'today'), L.web_fetch_urls_day),
      defi_day: bucket(sum(r => r.grp === 'defi', 'today'), L.defi_day),
      defi_min: bucket(sum(r => r.grp === 'defi', 'minute'), L.defi_min),
    };
    const platforms = {};
    for (const [k, v] of Object.entries(ov.platforms)) {
      const rows = day.filter(r => r.platform === k);
      const usedToday = rows.reduce((n, r) => n + r.today, 0);
      platforms[k] = { ...v, used_today: usedToday,
        remaining_allocation: v.allocation == null ? null
          : Math.max(0, v.allocation - usedToday),
        pct_of_allocation: v.allocation
          ? Math.round((usedToday / v.allocation) * 100) : null,
        last_run: rows.length
          ? { created_at: rows.map(r => r.last_run).sort().pop(), status: 'committed' }
          : null };
    }
    const { agent_daily_caps, ...config } = ov.config;
    void agent_daily_caps;
    return { ...ov, config, buckets, platforms,
      monid_key: { set: ov.monid_key.set },
      alerts: ov.alerts.filter(a => !/Monid/.test(a)),
      tenant_quota: quota, mcp_url: null, rest_url: '/api/app/verify' };
  }));
  app.get('/verify/catalog', A(async (req) => {
    gate(req, 'verification');
    return verifySvc.catalog(tenantActor(req));
  }));
  app.post('/verify/claim', A(async (req) => {
    gate(req, 'verification');
    const b = req.body || {};
    if (!b.plan_only) {
      await chargeVerifyQuota(req, verifySvc.planClaim(b).total_quota);
    }
    const out = await verifySvc.verifyClaim(tenantActor(req), b);
    if (out && typeof out === 'object') { delete out.quota; out.tenant_quota = await verifyQuota(req); }
    return out;
  }));
  app.post('/verify/run', A(async (req) => {
    gate(req, 'verification');
    await chargeVerifyQuota(req, 1);
    const out = await verifySvc.runTool(tenantActor(req), req.body || {});
    if (out && typeof out === 'object') { delete out.quota; out.tenant_quota = await verifyQuota(req); }
    return out;
  }));
  app.get('/verify/results/:id', A(async (req) => {
    gate(req, 'verification');
    return verifySvc.getResult(tenantActor(req), req.params.id);
  }));
  app.get('/verify/watchlists', A(async (req) => {
    gate(req, 'verification');
    return verifySvc.watchlists(tenantActor(req), {}, 'GET');
  }));
  app.post('/verify/watchlists', A(async (req) => {
    gate(req, 'verification'); manager(req);
    return verifySvc.watchlists(tenantActor(req), req.body || {}, 'POST');
  }));
  app.delete('/verify/watchlists/:id', A(async (req) => {
    gate(req, 'verification'); manager(req);
    return verifySvc.watchlists(tenantActor(req), { id: idOf(req.params.id) }, 'DELETE');
  }));
  // Media proxy is binary, not JSON: registered raw like requests CSV.
  app.get('/verify/media', async (req, res, next) => {
    try {
      gate(req, 'verification');
      const out = await verifySvc.mediaProxy(tenantActor(req), req.query.u,
        req.headers.range);
      res.writeHead(out.status, out.headers);
      res.end(out.body);
    } catch (e) { next(e); }
  });
}

function mount(app, A) {
  mountTracking(app, A);
  mountCampaigns(app, A);
  mountAnalytics(app, A);
  mountAffiliates(app, A);
  mountProgram(app, A);
  mountVerify(app, A);
}
module.exports = { mount, publicProgramData, renderPublicProgram,
  renderPublicTerms, applyPublicProgram, renderPublicApplyResult };
