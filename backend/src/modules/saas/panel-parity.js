'use strict';
/* Panel parity surfaces (2026-12-29): the tenant equivalents of every
 * super-admin page that the subscriber panel was missing or thinner on —
 * commands, emails, forms, referrals, affiliate program, split finance
 * (invoices / payments / commissions / payouts), notifications,
 * integrations (webhooks + pixels), account & sessions, page health,
 * landing performance, and detail views (request, lead, customer,
 * affiliate, link, campaign, invoice, payment, commission).
 * Mounted on the same /api/app router as ./panel; every handler scopes by
 * req.tenant.id and a foreign id answers 404, exactly like ./panel.
 * Super-admin-only surfaces stay out: SaaS tenants/plans administration
 * and platform infrastructure health (adapted here to the tenant's own
 * page health). */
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
const settingsOf = (req) => req.tenant.settings || {};
async function saveSettings(req, patch) {
  const settings = { ...settingsOf(req), ...patch };
  await query('UPDATE saas_tenants SET settings=$2, updated_at=now() WHERE id=$1',
    [req.tenant.id, settings]);
  req.tenant.settings = settings;
  return settings;
}

function mount(app, A) {
  // Settings & integrations parity surfaces (own files, same router):
  // integrations (webhooks/pixels/tracking writers) and settings
  // (storefront/general/storage/activity/seo/email/leads-intake/
  // security/health/grouped/reveal).
  require('./integrations-panel').mount(app, A);
  require('./settings-panel').mount(app, A);
  // Commands live in ./content-panel and notifications in ./panel
  // (admin-shape handlers registered first); the shadowed thin copies
  // that used to be here are removed so each route has one owner.

  // Emails live in ./emails-panel (admin email-center parity); the thin
  // handlers that used to be here are removed so /api/app/emails* has
  // one owner.

  // Forms live in ./forms-panel (admin editor parity); the thin handlers
  // that used to be here are removed so /api/app/forms* has one owner.

  // ---------- lead / customer detail (admin detail pages) ----------
  // Request detail/notes/reply live in ./requests-panel (admin inbox parity).
  app.get('/leads/:id', A(async (req) => {
    gate(req, 'customers');
    const lead = (await query('SELECT * FROM hub_leads WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!lead) notFound('lead');
    const activities = (await query(
      `SELECT id, at, actor_label, kind, body FROM lead_activities
        WHERE lead_id=$1 ORDER BY at, id LIMIT 200`, [lead.id])).rows;
    return { ok: true, item: { id: Number(lead.id), ref_code: lead.ref_code,
        source: lead.source, status: lead.status, name: lead.name, email: lead.email,
        phone: lead.phone, company: lead.company, interest: lead.interest,
        message: lead.message, created_at: lead.created_at, updated_at: lead.updated_at },
      activities: activities.map(r => ({ ...r, id: Number(r.id) })) };
  }));
  app.post('/leads/:id/notes', A(async (req) => {
    gate(req, 'customers');
    const lead = (await query('SELECT id FROM hub_leads WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!lead) notFound('lead');
    const body = S.clean((req.body || {}).body, 4000);
    if (!body) S.fail(400, 'note body is required');
    const row = (await query(
      `INSERT INTO lead_activities(lead_id, actor_label, kind, body)
       VALUES ($1,$2,'note',$3) RETURNING id, at`,
      [lead.id, `tenant:${req.tenantUser.email}`, body])).rows[0];
    return { ok: true, id: Number(row.id), at: row.at };
  }));
  app.post('/leads/:id/archive', A(async (req) => {
    gate(req, 'customers');
    const row = (await query(
      `UPDATE hub_leads SET status='lost', updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING id, status`,
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('lead');
    return { ok: true, id: Number(row.id), status: row.status };
  }));
  // ---------- referrals + affiliate program (admin split pages) ----------
  const referralRows = (tenantId) => query(
    `SELECT r.id, r.profile_id, p.display_name AS partner_name, r.code, s.ref_code,
       r.order_total::float AS order_total, r.commission_rate::float AS commission_rate,
       r.commission_amount::float AS commission_amount, r.status, r.created_at
     FROM saas_tenant_referrals r
     JOIN affiliate_profiles p ON p.id=r.profile_id
     LEFT JOIN form_submissions s ON s.id=r.submission_id
    WHERE r.tenant_id=$1 ORDER BY r.created_at DESC LIMIT 300`, [tenantId]);
  app.get('/referrals', A(async (req) => {
    gate(req, 'affiliate');
    const rows = (await referralRows(req.tenant.id)).rows;
    const byStatus = {};
    for (const r of rows) {
      byStatus[r.status] = byStatus[r.status] || { n: 0, commission: 0 };
      byStatus[r.status].n++; byStatus[r.status].commission += r.commission_amount;
    }
    return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id),
      profile_id: Number(r.profile_id) })), by_status: byStatus };
  }));
  app.get('/affiliates/:id', A(async (req) => {
    gate(req, 'affiliate');
    const p = (await query(
      `SELECT p.*, c.code FROM affiliate_profiles p
         LEFT JOIN affiliate_codes c ON c.profile_id=p.id AND c.status='active'
        WHERE p.tenant_id=$1 AND p.id=$2`,
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!p) notFound('partner');
    const refs = (await referralRows(req.tenant.id)).rows
      .filter(r => Number(r.profile_id) === Number(p.id));
    return { ok: true, item: { id: Number(p.id), display_name: p.display_name,
        status: p.status, code: p.code,
        link: p.code ? `${S.storefrontUrl(req.tenant)}/?ref=${p.code}` : null,
        created_at: p.created_at },
      referrals: refs.map(r => ({ ...r, id: Number(r.id), profile_id: Number(r.profile_id) })),
      totals: { due: refs.filter(r => ['pending', 'approved'].includes(r.status))
          .reduce((a, r) => a + r.commission_amount, 0),
        paid: refs.filter(r => r.status === 'paid')
          .reduce((a, r) => a + r.commission_amount, 0) } };
  }));
  app.get('/affiliate-program', A(async (req) => {
    gate(req, 'affiliate');
    const a = settingsOf(req).affiliate || {};
    const stats = (await query(`SELECT
      (SELECT count(*)::int FROM affiliate_profiles WHERE tenant_id=$1) AS partners,
      (SELECT count(*)::int FROM affiliate_profiles WHERE tenant_id=$1 AND status='active') AS active,
      (SELECT count(*)::int FROM saas_tenant_referrals WHERE tenant_id=$1) AS referrals,
      (SELECT coalesce(sum(commission_amount),0)::float FROM saas_tenant_referrals
        WHERE tenant_id=$1 AND status IN ('pending','approved')) AS due,
      (SELECT coalesce(sum(commission_amount),0)::float FROM saas_tenant_referrals
        WHERE tenant_id=$1 AND status='paid') AS paid`, [req.tenant.id])).rows[0];
    return { ok: true, stats, program: {
      enabled: a.enabled !== false,
      commission_rate: Number(a.commission_rate || 10),
      cookie_days: Number(a.cookie_days || 90),
      min_payout: Number(a.min_payout || 100),
      terms_ar: a.terms_ar || '', terms_en: a.terms_en || '' } };
  }));
  app.put('/affiliate-program', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const b = req.body || {};
    const program = { enabled: b.enabled !== false,
      commission_rate: Math.min(100, Math.max(0, Number(b.commission_rate) || 0)),
      cookie_days: Math.min(365, Math.max(1, parseInt(b.cookie_days, 10) || 90)),
      min_payout: Math.max(0, S.money(b.min_payout)),
      terms_ar: S.clean(b.terms_ar, 4000) || '', terms_en: S.clean(b.terms_en, 4000) || '' };
    await saveSettings(req, { affiliate: { ...(settingsOf(req).affiliate || {}), ...program } });
    return { ok: true, program };
  }));

  // Finance lives in finance-panel.js (admin-shape, tenant-scoped).

  // ---------- link / campaign detail + performance ----------
  app.get('/links/:id', A(async (req) => {
    gate(req, 'tracking');
    const link = (await query('SELECT * FROM tracking_links WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!link) notFound('tracking link');
    const [series, totals] = await Promise.all([
      query(`SELECT d::date AS day, count(v.id)::int AS clicks
               FROM generate_series(current_date - 29, current_date, interval '1 day') d
               LEFT JOIN visits v ON v.link_id=$1 AND v.tenant_id=$2
                 AND v.started_at::date=d::date AND v.is_bot=false
              GROUP BY d ORDER BY d`, [link.id, req.tenant.id]),
      query(`SELECT count(*)::int AS clicks, count(DISTINCT visitor_id)::int AS visitors
               FROM visits WHERE tenant_id=$1 AND link_id=$2 AND is_bot=false`,
        [req.tenant.id, link.id]),
    ]);
    return { ok: true, item: { id: Number(link.id), code: link.code, name: link.name,
        destination: link.destination, channel: link.channel, status: link.status,
        params: link.params || {}, expires_at: link.expires_at,
        created_at: link.created_at },
      series: series.rows.map(r => ({ day: String(r.day).slice(0, 10), clicks: r.clicks })),
      totals: totals.rows[0] };
  }));
  app.get('/campaigns/:id', A(async (req) => {
    gate(req, 'campaigns');
    const c = (await query('SELECT * FROM campaigns WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!c) notFound('campaign');
    const perf = (await query(
      `SELECT count(*)::int AS visits, count(DISTINCT visitor_id)::int AS visitors
         FROM visits WHERE tenant_id=$1 AND is_bot=false
          AND (utm_campaign=$2 OR utm_campaign=$3)`,
      [req.tenant.id, c.slug, c.name])).rows[0];
    return { ok: true, item: { id: Number(c.id), slug: c.slug, name: c.name,
        objective: c.objective, status: c.status, starts_at: c.starts_at,
        ends_at: c.ends_at, channel: (c.strategy || {}).channel || '',
        cost_amount: c.cost_amount == null ? null : Number(c.cost_amount),
        currency: c.currency, created_at: c.created_at },
      performance: perf };
  }));

  // ---------- calendar reschedule + social queue actions ----------
  app.put('/calendar/:id', A(async (req) => {
    gate(req, 'content-calendar');
    const b = req.body || {};
    const publishAt = b.publish_at && !Number.isNaN(Date.parse(b.publish_at))
      ? new Date(b.publish_at) : null;
    const status = ['planned', 'scheduled', 'published', 'approved'].includes(b.status)
      ? b.status : null;
    const row = (await query(
      `UPDATE content_items SET
         publish_at=COALESCE($3, publish_at),
         planned_for=COALESCE($4::date, planned_for),
         status=COALESCE($5, status), updated_at=now()
        WHERE tenant_id=$1 AND id=$2 AND status <> 'cancelled' RETURNING id, status, publish_at`,
      [req.tenant.id, idOf(req.params.id) || 0, publishAt,
       /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null,
       status])).rows[0];
    if (!row) notFound('content item');
    return { ok: true, id: Number(row.id), status: row.status, publish_at: row.publish_at };
  }));
  app.post('/social/posts/:id/duplicate', A(async (req) => {
    gate(req, 'social');
    const src = (await query(
      `SELECT * FROM content_items WHERE tenant_id=$1 AND id=$2
        AND stream='social' AND kind='post' AND status <> 'cancelled'`,
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!src) notFound('post');
    const row = (await query(
      `INSERT INTO content_items(tenant_id, stream, kind, status, title, text, channel,
         data, created_by)
       VALUES ($1,'social','post','planned',$2,$3,$4,$5,$6) RETURNING id, status`,
      [req.tenant.id, src.title, src.text, src.channel, src.data || {},
       `tenant:${req.tenantUser.email}`])).rows[0];
    return { ok: true, id: Number(row.id), status: row.status };
  }));
  // Integrations + grouped settings live in ./integrations-panel and
  // ./settings-panel (mounted above); the thin copies are removed.

  // ---------- account & sessions (admin #/account) ----------
  const deviceOf = (ua) => {
    const u = String(ua || '');
    if (!u) return 'جهاز غير معروف';
    const os = /iphone|ipad/i.test(u) ? 'iPhone/iPad' : /android/i.test(u) ? 'Android'
      : /windows/i.test(u) ? 'Windows' : /mac os/i.test(u) ? 'Mac'
      : /linux/i.test(u) ? 'Linux' : 'جهاز';
    const browser = /edg\//i.test(u) ? 'Edge' : /chrome\//i.test(u) ? 'Chrome'
      : /firefox\//i.test(u) ? 'Firefox' : /safari\//i.test(u) ? 'Safari' : 'متصفح';
    return `${browser} على ${os}`;
  };
  app.get('/account', A(async (req) => {
    const currentHash = req.cookies && req.cookies.orbit_tenant
      ? S.sha256(req.cookies.orbit_tenant) : null;
    const sessions = (await query(
      `SELECT left(token_hash, 12) AS id, token_hash, user_agent,
         created_at, last_seen_at, expires_at
         FROM saas_tenant_sessions
        WHERE tenant_user_id=$1 AND expires_at > now() AND NOT mfa_pending
        ORDER BY last_seen_at DESC LIMIT 20`, [req.tenantUser.id])).rows
      .map(r => ({ id: r.id, device: deviceOf(r.user_agent),
        user_agent: r.user_agent || null,
        current: !!currentHash && r.token_hash === currentHash,
        created_at: r.created_at, last_seen_at: r.last_seen_at,
        expires_at: r.expires_at }));
    return { ok: true, user: { id: Number(req.tenantUser.id),
        name: req.tenantUser.name, email: req.tenantUser.email,
        role: req.tenantUser.role },
      tenant: S.presentTenant(req.tenant), sessions };
  }));
  app.put('/account', A(async (req) => {
    const name = S.clean((req.body || {}).name, 120);
    if (!name) S.fail(400, 'name is required');
    await query('UPDATE saas_tenant_users SET name=$2 WHERE id=$1 AND tenant_id=$3',
      [req.tenantUser.id, name, req.tenant.id]);
    return { ok: true, name };
  }));
  app.delete('/account/sessions/:id', A(async (req) => {
    const row = (await query(
      `DELETE FROM saas_tenant_sessions
        WHERE tenant_user_id=$1 AND left(token_hash, 12)=$2 RETURNING token_hash`,
      [req.tenantUser.id, String(req.params.id || '')])).rows[0];
    if (!row) notFound('session');
    return { ok: true };
  }));
  app.post('/account/sessions/revoke-others', A(async (req) => {
    const currentHash = req.cookies && req.cookies.orbit_tenant
      ? S.sha256(req.cookies.orbit_tenant) : null;
    if (!currentHash) S.fail(401, 'sign in required', 'unauthorized');
    const r = await query(
      `DELETE FROM saas_tenant_sessions
        WHERE tenant_user_id=$1 AND token_hash <> $2`,
      [req.tenantUser.id, currentHash]);
    return { ok: true, revoked: r.rowCount };
  }));

  // Page health lives in ./settings-panel (admin health contract).

  // ---------- landing performance (admin #/landing-performance, tenant) ----------
  app.get('/landing-performance', A(async (req) => {
    gate(req, 'analytics');
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const pages = (await query(
      `SELECT coalesce(landing_path,'/') AS path, count(*)::int AS visits,
         count(DISTINCT visitor_id)::int AS visitors
       FROM visits WHERE tenant_id=$1 AND is_bot=false
        AND started_at >= now() - ($2 || ' days')::interval
       GROUP BY 1 ORDER BY visits DESC LIMIT 30`,
      [req.tenant.id, String(days)])).rows;
    const totals = (await query(
      `SELECT count(*)::int AS visits,
         (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
           WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.deleted_at IS NULL
             AND s.created_at >= now() - ($2 || ' days')::interval) AS inquiries,
         (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
             AND created_at >= now() - ($2 || ' days')::interval) AS orders,
         (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
             AND paid_at >= now() - ($2 || ' days')::interval) AS paid
       FROM visits WHERE tenant_id=$1 AND is_bot=false
        AND started_at >= now() - ($2 || ' days')::interval`,
      [req.tenant.id, String(days)])).rows[0];
    const campaigns = (await query(
      `SELECT coalesce(utm_campaign,'—') AS campaign, count(*)::int AS visits
         FROM visits WHERE tenant_id=$1 AND is_bot=false AND utm_campaign IS NOT NULL
          AND started_at >= now() - ($2 || ' days')::interval
         GROUP BY 1 ORDER BY visits DESC LIMIT 20`,
      [req.tenant.id, String(days)])).rows;
    return { ok: true, days, pages, totals, campaigns };
  }));

  // ---------- analytics with range + devices (admin analytics richness) ----------
  app.get('/analytics/range', A(async (req) => {
    gate(req, 'analytics');
    const days = [7, 14, 30, 90].includes(Number(req.query.days))
      ? Number(req.query.days) : 30;
    const tid = req.tenant.id;
    const [series, sources, devices, funnel] = await Promise.all([
      query(`SELECT d::date AS day,
          (SELECT count(*)::int FROM visits v WHERE v.tenant_id=$1 AND v.is_bot=false
             AND v.started_at::date=d::date) AS visits,
          (SELECT count(*)::int FROM orbit_orders o WHERE o.tenant_id=$1
             AND o.created_at::date=d::date) AS orders,
          (SELECT coalesce(sum(o.total),0)::float FROM orbit_orders o WHERE o.tenant_id=$1
             AND o.paid_at::date=d::date) AS revenue,
          (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
            WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.deleted_at IS NULL
              AND s.created_at::date=d::date) AS inquiries
        FROM generate_series(current_date - ($2::int - 1), current_date, interval '1 day') d
        ORDER BY d`, [tid, days]),
      query(`SELECT coalesce(utm_source, referrer_host, 'مباشر') AS source,
               count(*)::int AS visits
             FROM visits WHERE tenant_id=$1 AND is_bot=false
              AND started_at >= now() - ($2 || ' days')::interval
             GROUP BY 1 ORDER BY visits DESC LIMIT 10`, [tid, String(days)]),
      query(`SELECT CASE WHEN ua ILIKE '%mobile%' OR ua ILIKE '%android%'
                    OR ua ILIKE '%iphone%' THEN 'جوال' ELSE 'حاسوب' END AS device,
               count(*)::int AS visits
             FROM visits WHERE tenant_id=$1 AND is_bot=false
              AND started_at >= now() - ($2 || ' days')::interval
             GROUP BY 1 ORDER BY visits DESC`, [tid, String(days)]),
      query(`SELECT
          (SELECT count(*)::int FROM visits WHERE tenant_id=$1 AND is_bot=false
             AND started_at >= now() - ($2 || ' days')::interval) AS visits,
          (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
            WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.deleted_at IS NULL
              AND s.created_at >= now() - ($2 || ' days')::interval) AS inquiries,
          (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
             AND created_at >= now() - ($2 || ' days')::interval) AS orders,
          (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
             AND paid_at >= now() - ($2 || ' days')::interval) AS paid`,
        [tid, String(days)]),
    ]);
    return { ok: true, days,
      series: series.rows.map(r => ({ day: String(r.day).slice(0, 10),
        visits: r.visits, orders: r.orders, revenue: r.revenue, inquiries: r.inquiries })),
      sources: sources.rows, devices: devices.rows, funnel: funnel.rows[0] };
  }));

  // ---------- media edit (admin media richness) ----------
  app.put('/media/:id', A(async (req) => {
    gate(req, 'media');
    const b = req.body || {};
    const row = (await query(
      `UPDATE media_assets SET alt_ar=COALESCE($3, alt_ar), alt_en=COALESCE($4, alt_en)
        WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL
        RETURNING id, url, kind, alt_ar, alt_en, created_at`,
      [req.tenant.id, idOf(req.params.id) || 0,
       b.alt_ar === undefined ? null : S.clean(b.alt_ar, 300),
       b.alt_en === undefined ? null : S.clean(b.alt_en, 300)])).rows[0];
    if (!row) notFound('media item');
    return { ok: true, item: { ...row, id: Number(row.id) } };
  }));

  // ---------- audit with filters (admin audit richness) ----------
  app.get('/audit/filtered', A(async (req) => {
    manager(req);
    const q = S.clean(req.query.q, 80);
    const rows = (await query(
      `SELECT id, actor, action, detail, at FROM saas_audit
        WHERE tenant_id=$1 AND ($2::text IS NULL OR action ILIKE '%' || $2 || '%'
          OR actor ILIKE '%' || $2 || '%')
        ORDER BY at DESC, id DESC LIMIT 300`, [req.tenant.id, q || null])).rows;
    return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id) })) };
  }));
  // ---------- workflows: same steps/statuses/transitions as admin ----------
  // Content: planned -> in_progress -> review -> approved -> scheduled ->
  // published (return to changes, cancel, failed -> retry), exactly the
  // admin content statuses (migration 027).
  const CONTENT_FLOW = {
    start:    { from: ['planned', 'changes'], to: 'in_progress' },
    submit:   { from: ['planned', 'in_progress', 'changes'], to: 'review' },
    approve:  { from: ['review'], to: 'approved' },
    return:   { from: ['review', 'approved'], to: 'changes' },
    schedule: { from: ['approved', 'planned'], to: 'scheduled' },
    publish:  { from: ['approved', 'scheduled'], to: 'published' },
    cancel:   { from: ['planned', 'in_progress', 'changes', 'review', 'approved', 'scheduled', 'failed'], to: 'cancelled' },
    fail:     { from: ['scheduled', 'sending'], to: 'failed' },
    retry:    { from: ['failed'], to: 'scheduled' },
  };
  app.post('/content/:id/transition', A(async (req) => {
    const b = req.body || {};
    const step = CONTENT_FLOW[b.action];
    if (!step) S.fail(400, 'unknown workflow action');
    const item = (await query(
      'SELECT * FROM content_items WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!item) notFound('content item');
    gate(req, item.stream === 'social' ? 'social' : 'blog');
    if (!step.from.includes(item.status)) {
      S.fail(409, `cannot ${b.action} from status ${item.status}`, 'bad_transition');
    }
    const publishAt = b.publish_at && !Number.isNaN(Date.parse(b.publish_at))
      ? new Date(b.publish_at) : item.publish_at;
    if (b.action === 'schedule' && !publishAt) {
      S.fail(400, 'scheduling needs publish_at');
    }
    const row = (await query(
      `UPDATE content_items SET status=$3, publish_at=$4, updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING id, status, publish_at`,
      [req.tenant.id, item.id, step.to,
       b.action === 'publish' ? (publishAt || new Date()) : publishAt])).rows[0];
    return { ok: true, id: Number(row.id), status: row.status,
      publish_at: row.publish_at, from: item.status };
  }));
  // Lead pipeline end: convert a qualified lead into a customer record.
  app.post('/leads/:id/convert', A(async (req) => {
    gate(req, 'customers');
    const lead = (await query('SELECT * FROM hub_leads WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!lead) notFound('lead');
    if (lead.status === 'converted' && lead.customer_id) {
      return { ok: true, customer_id: Number(lead.customer_id), already: true };
    }
    return tx(async (db) => {
      let customer = lead.customer_id && (await db.query(
        'SELECT * FROM customers WHERE tenant_id=$1 AND id=$2',
        [req.tenant.id, lead.customer_id])).rows[0];
      if (!customer) {
        customer = (await db.query(
          `INSERT INTO customers(tenant_id, kind, name, company_name, email, phone, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [req.tenant.id, lead.company ? 'company' : 'person',
           lead.name || lead.company || 'عميل', lead.company, lead.email, lead.phone,
           `tenant:${req.tenantUser.email}`])).rows[0];
      }
      await db.query(
        `UPDATE hub_leads SET status='converted', customer_id=$3, updated_at=now()
          WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, lead.id, customer.id]);
      await db.query(
        `INSERT INTO lead_activities(lead_id, actor_label, kind, body)
         VALUES ($1,$2,'customer','حُوّل إلى عميل.')`,
        [lead.id, `tenant:${req.tenantUser.email}`]);
      return { ok: true, customer_id: Number(customer.id) };
    });
  }));
  // Invoice workflow: record an instalment; status follows the collected
  // total (issued -> partially_paid -> paid), void stays terminal.

}

module.exports = { mount };
