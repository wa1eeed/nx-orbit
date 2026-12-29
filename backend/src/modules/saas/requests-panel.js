'use strict';
/* Requests panel parity (2026-12-29): the tenant orders/inquiries page is
 * the super-admin requests inbox (modules/requests/service + the Orbit
 * order module inside it), tenant-scoped. Same shapes under /api/app/*:
 * list with kind/status chips, search and filters, bulk status/assignment,
 * CSV export, pagination, stats, and the rich detail (hero facts, order
 * card with convert-inquiry + payment link, visit journey, email thread
 * with delivery story, timeline, status/assignee/note/follow-up side
 * cards, source/campaign, attribution, other requests, delete/restore).
 *
 * Isolation: every query carries tenant_id; a foreign id answers 404.
 * Lead/customer/affiliate joins only resolve inside the same tenant, so a
 * lead another tenant owns is never exposed here. Assignment points at the
 * tenant's own team (assigned_tenant_user_id, migration 075), never at a
 * platform hub user. Orders is a core surface (no plan module), exactly as
 * the sidebar shows it; converting an inquiry sells from the tenant's own
 * catalogue, so it asserts the services module like the catalogue pages.
 *
 * Honesty: the payment link is the tenant's own pay-order link; when the
 * tenant's Tap is not configured the detail says so and the button is
 * disabled in the panel (no claim a payment can complete). Email replies
 * go through the platform mailer with the tenant as reply-to; unconfigured
 * mail is recorded 'skipped' in the thread, never claimed sent. */
const { query, tx } = require('../../db/pool');
const S = require('./service');
const RQ = require('../requests/service');
const ORB = require('../orbit/service');
const mailer = require('../../services/mailer');
const VC = require('../../core/visit-context');

const STATUSES = RQ.STATUSES;
const OPEN = RQ.OPEN;
const HANDLED = ['in_progress', 'replied', 'waiting', 'done', 'closed'];
const REQ_AR = { in_progress: 'قيد المتابعة', replied: 'تم الرد', waiting: 'بانتظار العميل', done: 'مكتمل', closed: 'مغلق' };
const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
const manager = (req) => {
  if (!['owner', 'admin'].includes(req.tenantUser.role)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};
const actorOf = (req) => `tenant:${req.tenantUser.email}`;
const audit = (db, req, action, detail) =>
  S.auditSaas(db, actorOf(req), req.tenant.id, action, detail);

// Tenant-scoped twin of the admin SELECT: lead/customer/affiliate only join
// inside the same tenant; the assignee is a tenant team member.
const SELECT = `SELECT s.*, COALESCE(f.tenant_key, f.key) AS form_key, f.name AS form_name, f.lang AS form_lang,
    f.fields AS form_fields, f.settings AS form_settings,
    NULL::text AS page_slug, NULL::text AS page_title,
    l.ref_code AS lead_ref, l.name AS lead_name, l.email AS lead_email,
    l.phone AS lead_phone, l.company AS lead_company, l.status AS lead_status,
    l.deleted_at AS lead_deleted_at, l.customer_id AS lead_customer_id,
    cu.name AS customer_name, cu.status AS customer_status,
    cu.deleted_at AS customer_deleted_at, ap.display_name AS affiliate_name,
    tu.email AS assigned_email,
    (SELECT count(*)::int FROM request_messages m
      WHERE m.submission_id=s.id AND m.direction='in') AS replies_in,
    (SELECT max(m.created_at) FROM request_messages m
      WHERE m.submission_id=s.id) AS last_message_at
  FROM form_submissions s JOIN forms f ON f.id=s.form_id
  LEFT JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=s.tenant_id
  LEFT JOIN affiliate_profiles ap ON ap.id=l.affiliate_profile_id AND ap.tenant_id=s.tenant_id
  LEFT JOIN saas_tenant_users tu ON tu.id=s.assigned_tenant_user_id AND tu.tenant_id=s.tenant_id
  LEFT JOIN customers cu ON cu.id=l.customer_id AND cu.tenant_id=s.tenant_id`;

function present(r, full = false) {
  const base = RQ.present(r, full);
  // Admin present() reads the platform assignee/lead; re-point both at the
  // tenant's own people and hide a lead/customer this tenant does not own.
  base.assigned_to = r.assigned_tenant_user_id ? Number(r.assigned_tenant_user_id) : null;
  base.assigned_email = r.assigned_email || null;
  // Tenant storefront wording instead of the platform store's name.
  if (r.form_key === 'orbit-order') base.source = { ...base.source, title: 'صفحتك — طلب شراء' };
  if (r.form_key === 'orbit-inquiry') base.source = { ...base.source, title: 'صفحتك — استفسار' };
  if (!r.lead_ref) {
    base.lead = null; base.linked_customer = null; base.affiliate_name = null;
    base.known_customer = false; // duplicate flag may come from another tenant's lead
  }
  else if (!r.customer_name && !r.customer_status) base.linked_customer = null;
  return base;
}

/* Same filter vocabulary as the admin list (status/kind/form/source/
 * assigned/age/unread/followup/deleted/q/from/to), tenant-scoped. Source
 * for a tenant: their storefront page vs a landing page. */
function filters(req, f = {}) {
  const args = [req.tenant.id];
  const where = ['s.tenant_id=$1',
    f.status === 'spam' ? 's.lead_id IS NULL' : 's.lead_id IS NOT NULL',
    f.deleted === '1' ? 's.deleted_at IS NOT NULL' : 's.deleted_at IS NULL'];
  const push = (v) => { args.push(v); return args.length; };
  if (f.followup === 'due') where.push(`s.status IN ('new','in_progress','replied','waiting') AND s.next_follow_up_at IS NOT NULL AND s.next_follow_up_at <= now()`);
  else if (f.followup === 'set') where.push('s.next_follow_up_at IS NOT NULL');
  if (f.unread === '1' || f.unread === 'yes') where.push('s.reply_unread_at IS NOT NULL');
  if (f.status === 'open') where.push(`s.status IN ('new','in_progress','replied','waiting')`);
  else if (STATUSES.includes(f.status)) where.push(`s.status=$${push(f.status)}`);
  else where.push(`s.status <> 'spam'`);
  if (f.kind === 'purchase') where.push(`EXISTS (SELECT 1 FROM orbit_orders oo WHERE oo.submission_id=s.id AND oo.tenant_id=s.tenant_id AND oo.kind='purchase')`);
  else if (f.kind === 'subscription') where.push(`EXISTS (SELECT 1 FROM orbit_orders oo WHERE oo.submission_id=s.id AND oo.tenant_id=s.tenant_id AND oo.kind='subscription')`);
  else if (f.kind === 'inquiry') where.push(`NOT EXISTS (SELECT 1 FROM orbit_orders oo WHERE oo.submission_id=s.id AND oo.tenant_id=s.tenant_id)`);
  if (f.form && /^[a-z0-9-]{1,80}$/.test(String(f.form))) {
    const i = push(String(f.form));
    where.push(`(f.key=$${i} OR f.tenant_key=$${i})`);
  }
  if (f.source === 'landing') where.push(`(s.page_id IS NOT NULL OR s.source_path LIKE '/landing/%')`);
  else if (f.source === 'site') where.push(`s.page_id IS NULL AND (s.source_path IS NULL OR s.source_path NOT LIKE '/landing/%')`);
  if (f.assigned === 'me') where.push(`s.assigned_tenant_user_id=$${push(req.tenantUser.id)}`);
  else if (f.assigned === 'none') where.push('s.assigned_tenant_user_id IS NULL');
  if (f.age === 'today') {
    const w = new Date(Date.now() + 3 * 3600e3); w.setUTCHours(0, 0, 0, 0);
    where.push(`s.created_at >= $${push(new Date(w.getTime() - 3 * 3600e3))}`);
  } else if (f.age === 'week') where.push(`s.created_at >= now() - interval '7 days'`);
  else if (f.age === 'older') where.push(`s.created_at < now() - interval '7 days'`);
  else if (f.age === 'stale') {
    // still new past one business day (Sun-Thu, Asia/Riyadh): approximate the
    // admin cutoff with the same deadline function via a bounded scan date
    where.push(`s.status='new' AND s.created_at <= $${push(staleCutoff())}`);
  }
  if (f.from && !isNaN(Date.parse(f.from))) where.push(`s.created_at >= $${push(f.from)}::timestamptz`);
  if (f.to && !isNaN(Date.parse(f.to))) where.push(`s.created_at < $${push(f.to)}::timestamptz + interval '1 day'`);
  if (f.q) {
    const i = push(`%${String(f.q).slice(0, 80)}%`);
    where.push(`(s.ref_code ILIKE $${i} OR s.data->>'name' ILIKE $${i} OR s.data->>'email' ILIKE $${i} OR s.data->>'phone' ILIKE $${i} OR s.data->>'company' ILIKE $${i} OR l.ref_code ILIKE $${i})`);
  }
  return { args, where: 'WHERE ' + where.join(' AND ') };
}
/** Latest creation time already past the one-business-day deadline. */
function staleCutoff(now = new Date()) {
  let lo = now.getTime() - 10 * 86400e3; let hi = now.getTime();
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (RQ.followUpDue(new Date(mid), now)) lo = mid; else hi = mid;
  }
  return new Date(lo);
}

async function list(req, f = {}) {
  if (f.deleted === '1') manager(req); // the trash is owner/admin, like admin
  const { args, where } = filters(req, f);
  const limit = Math.min(Math.max(parseInt(f.limit, 10) || 50, 1), 200);
  const offset = Math.max(parseInt(f.offset, 10) || 0, 0);
  const from = `FROM form_submissions s JOIN forms f ON f.id=s.form_id
    LEFT JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=s.tenant_id`;
  const total = Number((await query(`SELECT count(*) ${from} ${where}`, args)).rows[0].count);
  const rows = (await query(`${SELECT} ${where}
    ORDER BY (s.reply_unread_at IS NOT NULL) DESC,
      COALESCE(s.reply_unread_at, s.created_at) DESC
    LIMIT ${limit} OFFSET ${offset}`, args)).rows;
  const forms = (await query(
    `SELECT COALESCE(f.tenant_key, f.key) AS key, f.name, count(s.id)::int AS n FROM forms f
      LEFT JOIN form_submissions s ON s.form_id=f.id AND s.tenant_id=$1
        AND s.status<>'spam' AND s.lead_id IS NOT NULL AND s.deleted_at IS NULL
      WHERE f.tenant_id=$1 OR f.key IN ('orbit-order','orbit-inquiry')
      GROUP BY f.key, f.tenant_key, f.name, f.tenant_id HAVING count(s.id) > 0 OR f.tenant_id=$1
      ORDER BY n DESC, f.name`, [req.tenant.id])).rows;
  const summaries = await ORB.orderSummaries(rows.map((r) => r.id)).catch(() => new Map());
  return { ok: true, total, forms,
    items: rows.map((r) => {
      const o = summaries.get(String(r.id));
      return { ...present(r), kind: o ? o.kind : 'inquiry', order: o || null };
    }) };
}

/* New-request notice state, surfaced honestly like admin: in-app always,
 * email only when the platform mailer is configured; recipients are the
 * tenant's own contact address + owner/admin team. */
async function notifyStatus(req) {
  await mailer.effective().catch(() => null);
  const mail = mailer.status();
  const team = (await query(
    `SELECT email FROM saas_tenant_users
      WHERE tenant_id=$1 AND role IN ('owner','admin') AND status='active'
      ORDER BY id`, [req.tenant.id])).rows.map((r) => r.email);
  const contact = (req.tenant.settings || {}).contact_email || null;
  const recipients = [...new Set([...(contact ? [contact] : []), ...team])];
  return { rule_active: true, recipients, extra_emails: contact ? [contact] : [],
    mail_configured: !!mail.configured, mail_from: mail.from || null };
}

async function stats(req, { days = 30 } = {}) {
  const d = Math.min(Math.max(parseInt(days, 10) || 30, 1), 365);
  const base = `FROM form_submissions s JOIN forms f ON f.id=s.form_id
    WHERE s.tenant_id=$1 AND s.lead_id IS NOT NULL AND s.deleted_at IS NULL
      AND s.status<>'spam' AND s.created_at > now() - make_interval(days => $2)`;
  const t = (await query(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE s.status='new')::int AS new,
      count(*) FILTER (WHERE s.status IN ('in_progress','replied','waiting'))::int AS working,
      count(*) FILTER (WHERE s.status='done')::int AS done,
      count(*) FILTER (WHERE s.duplicate)::int AS known,
      count(*) FILTER (WHERE s.page_id IS NOT NULL OR s.source_path LIKE '/landing/%')::int AS from_landing
    ${base}`, [req.tenant.id, d])).rows[0];
  const byForm = (await query(`SELECT COALESCE(f.tenant_key, f.key) AS key, f.name, count(*)::int AS n ${base}
    GROUP BY f.key, f.tenant_key, f.name ORDER BY n DESC LIMIT 6`, [req.tenant.id, d])).rows;
  const one = async (sql, args) => Number((await query(sql, args)).rows[0].count);
  const scope = `FROM form_submissions WHERE tenant_id=$1 AND lead_id IS NOT NULL AND deleted_at IS NULL`;
  const [open, unread, stale, followupsDue] = await Promise.all([
    one(`SELECT count(*) ${scope} AND status IN ('new','in_progress','replied','waiting')`, [req.tenant.id]),
    one(`SELECT count(*) ${scope} AND reply_unread_at IS NOT NULL`, [req.tenant.id]),
    one(`SELECT count(*) ${scope} AND status='new' AND created_at <= $2`, [req.tenant.id, staleCutoff()]),
    one(`SELECT count(*) ${scope} AND status IN ('new','in_progress','replied','waiting')
      AND next_follow_up_at IS NOT NULL AND next_follow_up_at <= now()`, [req.tenant.id]),
  ]);
  return { ok: true, days: d, ...t, open, unread_replies: unread, stale,
    followups_due: followupsDue, by_form: byForm, notify: await notifyStatus(req) };
}

/* CSV export of the filtered list (admin header button), tenant rows only.
 * Same columns a merchant reconciles from: reference, kind, customer,
 * contact, type, source, status, fulfilment/payment, total, assignee, time. */
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
async function exportCsv(req, f = {}) {
  const { args, where } = filters(req, { ...f, deleted: f.deleted === '1' ? '1' : undefined });
  if (f.deleted === '1') manager(req);
  const rows = (await query(`${SELECT} ${where}
    ORDER BY s.created_at DESC LIMIT 5000`, args)).rows;
  const summaries = await ORB.orderSummaries(rows.map((r) => r.id)).catch(() => new Map());
  const head = ['المرجع', 'النوع', 'العميل', 'الشركة', 'البريد', 'الجوال', 'نوع الطلب',
    'المصدر', 'النموذج', 'الحالة', 'حالة التنفيذ', 'الدفع', 'الإجمالي (ر.س)',
    'المسؤول', 'وقت الإرسال'];
  const lines = [head.join(',')];
  for (const r of rows) {
    const p = present(r);
    const o = summaries.get(String(r.id));
    lines.push([p.ref_code, o ? (o.kind === 'subscription' ? 'اشتراك' : 'طلب شراء') : 'استفسار',
      p.customer.name, p.customer.company, p.customer.email, p.customer.phone,
      p.type, p.source.label, p.form.name, p.status,
      o ? o.fulfillment_status : '', o ? (o.paid ? 'مدفوع' : 'بانتظار الدفع') : '',
      o ? o.total : '', p.assigned_email || '',
      new Date(p.created_at).toISOString()].map(csvCell).join(','));
  }
  await audit({ query }, req, 'request.export', { count: rows.length });
  return '﻿' + lines.join('\r\n') + '\r\n';
}

async function row(db, req, ref, { allowDeleted = false, forUpdate = false } = {}) {
  const r = (await db.query(
    `${SELECT} WHERE s.tenant_id=$1 AND (s.id::text=$2 OR s.ref_code=upper($2))${forUpdate ? ' FOR UPDATE OF s' : ''}`,
    [req.tenant.id, String(ref)])).rows[0];
  if (!r || (r.deleted_at && !allowDeleted)) notFound('request');
  // A lead-less (non-spam) request opens by deep link — its reminder notice
  // points here — even though the list keeps the admin lead-only filter.
  return r;
}

const SEARCH = /(^|\.)(google|bing|yahoo|duckduckgo|yandex|baidu|ecosia)\./;
const SOCIAL = /(^|\.)(facebook|instagram|t\.co|twitter|x|linkedin|lnkd|tiktok|snapchat|youtube|whatsapp|wa\.me|reddit|pinterest)\./;
function channelOf(v, link) {
  if (link) return { kind: 'link', label: `رابط تتبع: ${link}` };
  if (v.utm_source || v.utm_campaign) return { kind: 'campaign', label: `حملة: ${[v.utm_source, v.utm_medium, v.utm_campaign].filter(Boolean).join(' / ')}` };
  const ids = Object.keys(v.click_ids || {});
  if (ids.includes('gclid')) return { kind: 'ads', label: 'إعلان Google' };
  if (ids.includes('fbclid')) return { kind: 'ads', label: 'Meta (فيسبوك أو إنستغرام)' };
  if (ids.includes('ttclid')) return { kind: 'ads', label: 'إعلان TikTok' };
  const h = v.referrer_host || '';
  if (!h) return { kind: 'direct', label: 'زيارة مباشرة (رابط محفوظ أو مكتوب)' };
  if (SEARCH.test(h + '.')) return { kind: 'search', label: `بحث: ${h}` };
  if (SOCIAL.test(h + '.')) return { kind: 'social', label: `تواصل اجتماعي: ${h}` };
  return { kind: 'referral', label: `من موقع آخر: ${h}` };
}
/* Visit journey, tenant-scoped, admin-shaped: the browser trail stored on
 * the submission itself, the exact visit row it points at, visitor totals
 * (first seen, visit count, first source) counted over this tenant's own
 * visits (visits.tenant_id, migration 070 — the same totals admin reads
 * over platform visits), and the visitor's tracked events on this
 * tenant's visits only. Another business's traffic never counts here. */
async function visitOf(req, r) {
  const ctx = r.context || {};
  const out = { device: ctx.device || {}, lang: ctx.lang || null, tz: ctx.tz || null,
    session: ctx.session || {}, pages: ctx.pages || [],
    submitted_on: r.source_path || null, visit: null, visitor: null, events: [] };
  if (r.visit_id) {
    const v = (await query(
      `SELECT v.*, t.name AS link_name, t.code AS link_code FROM visits v
        LEFT JOIN tracking_links t ON t.id=v.link_id AND t.tenant_id=$2
        WHERE v.id=$1 AND v.tenant_id=$2`, [r.visit_id, req.tenant.id])).rows[0];
    if (v) out.visit = { started_at: v.started_at, landing_path: v.landing_path,
      referrer_host: v.referrer_host,
      utm: Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']
        .filter((k) => v[k]).map((k) => [k, v[k]])),
      click_ids: Object.keys(v.click_ids || {}),
      link: v.link_name ? { name: v.link_name, code: v.link_code } : null,
      secs_before_submit: Math.max(0, Math.round((new Date(r.created_at) - new Date(v.started_at)) / 1000)),
      channel: channelOf({ ...v, referrer_host: v.referrer_host || (ctx.session || {}).referrer_host || null }, v.link_name) };
  }
  if (r.visitor_id) {
    const vr = (await query(
      `SELECT min(started_at) AS first_seen_at, count(*)::int AS visits,
              (SELECT COALESCE(NULLIF(utm_source, ''), referrer_host)
                 FROM visits WHERE tenant_id=$1 AND visitor_id=$2
                   AND started_at <= $3
                 ORDER BY started_at, id LIMIT 1) AS first_source
         FROM visits
        WHERE tenant_id=$1 AND visitor_id=$2 AND started_at <= $3`,
      [req.tenant.id, r.visitor_id, r.created_at])).rows[0];
    if (vr && vr.first_seen_at) out.visitor = { first_seen_at: vr.first_seen_at,
      visits: Math.max(1, vr.visits || 1), first_source: vr.first_source || null,
      days_since_first: Math.max(0, Math.floor((new Date(r.created_at) - new Date(vr.first_seen_at)) / 864e5)) };
    out.events = (await query(
      `SELECT e.at, e.type, e.path, e.data FROM tracking_events e
         JOIN visits v ON v.id=e.visit_id AND v.tenant_id=$1
        WHERE e.visitor_id=$2
          AND e.at <= $3::timestamptz + interval '5 seconds'
          AND e.type IN ('page_view','cta_click','whatsapp_click','scroll_depth','form_start','form_submit')
        ORDER BY e.at DESC LIMIT 60`,
      [req.tenant.id, r.visitor_id, r.created_at])).rows.reverse()
      .map((e) => ({ at: e.at, type: e.type, path: e.path || null,
        depth: e.data && e.data.depth ? Number(e.data.depth) : null,
        label: e.data && (e.data.label || e.data.cta || e.data.form)
          ? String(e.data.label || e.data.cta || e.data.form).slice(0, 80) : null }));
  }
  if (!out.device.type) {
    const ua = r.visit_id && (await query(
      'SELECT ua FROM visits WHERE id=$1 AND tenant_id=$2 AND ua IS NOT NULL AND ua<>\'\'',
      [r.visit_id, req.tenant.id])).rows[0];
    const keep = {};
    for (const k of ['screen', 'viewport', 'touch']) if (out.device[k]) keep[k] = out.device[k];
    out.device = { ...keep, ...VC.refine(VC.device(ua ? ua.ua : ''), out.device) };
  }
  if (!out.visit && out.session.referrer_host !== undefined) {
    out.channel = channelOf({ referrer_host: out.session.referrer_host }, null);
  } else if (out.visit) out.channel = out.visit.channel;
  const affName = r.lead_ref ? r.affiliate_name : null;
  if (affName && (!out.channel || ['direct', 'referral', 'social'].includes(out.channel.kind))) {
    const via = out.channel && out.channel.kind !== 'direct'
      ? ` عبر ${out.channel.label.replace(/^[^:]+:\s*/, '')}` : '';
    out.channel = { kind: 'affiliate', label: `مسوق بالعمولة: ${affName}${via}` };
  }
  return out;
}

async function tapState(req) {
  const t = await require('./billing').storeTapFor(req.tenant)
    .catch(() => ({ enabled: false, mode: 'test', secret: null }));
  return { payment_enabled: !!(t.enabled && t.secret), payment_mode: t.mode || 'test' };
}

async function get(req, ref) {
  const r = await row({ query }, req, ref,
    { allowDeleted: ['owner', 'admin'].includes(req.tenantUser.role) });
  const [events, messages, others, person, touch, visit, order, tap] = await Promise.all([
    query('SELECT * FROM request_events WHERE submission_id=$1 ORDER BY at, id', [r.id]),
    query('SELECT * FROM request_messages WHERE submission_id=$1 ORDER BY created_at, id', [r.id]),
    r.lead_id && r.lead_ref ? query(
      `SELECT s.id, s.ref_code, s.status, s.created_at, f.name AS form_name
         FROM form_submissions s JOIN forms f ON f.id=s.form_id
        WHERE s.tenant_id=$1 AND s.lead_id=$2 AND s.id<>$3
          AND s.status<>'spam' AND s.deleted_at IS NULL
        ORDER BY s.created_at DESC LIMIT 20`, [req.tenant.id, r.lead_id, r.id])
      : Promise.resolve({ rows: [] }),
    query(
      `SELECT s.id, s.ref_code, s.status, s.created_at, f.name AS form_name,
              l.ref_code AS lead_ref
         FROM form_submissions s JOIN forms f ON f.id=s.form_id
         LEFT JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=s.tenant_id
        WHERE s.tenant_id=$1 AND s.id<>$2
          AND (s.lead_id IS NULL OR s.lead_id IS DISTINCT FROM $3)
          AND s.status<>'spam' AND s.deleted_at IS NULL AND s.lead_id IS NOT NULL
          AND (($4::text IS NOT NULL AND lower(s.data->>'email')=lower($4))
            OR ($5::text IS NOT NULL AND s.data->>'phone'=$5))
        ORDER BY s.created_at DESC LIMIT 20`,
      [req.tenant.id, r.id, r.lead_id || null,
       (r.data || {}).email || r.lead_email || null,
       (r.data || {}).phone || r.lead_phone || null]),
    r.lead_id && r.lead_ref
      ? query('SELECT first_touch, last_touch, entered_code, entered_code_result FROM hub_leads WHERE id=$1 AND tenant_id=$2',
          [r.lead_id, req.tenant.id])
      : Promise.resolve({ rows: [] }),
    visitOf(req, r),
    ORB.orderBundle(r.id).catch(() => null),
    tapState(req),
  ]);
  const t = touch.rows[0] || {};
  await mailer.effective().catch(() => null);
  const mail = mailer.status();
  const p = present(r, true);
  return { ok: true, ...p, kind: order ? order.kind : 'inquiry', order, visit,
    payment_enabled: tap.payment_enabled, payment_mode: tap.payment_mode,
    attribution: { first_touch: t.first_touch || null, last_touch: t.last_touch || null,
      entered_code: t.entered_code || null,
      entered_code_result: t.entered_code_result || null },
    events: events.rows.map((e) => ({ id: Number(e.id), at: e.at, actor: e.actor_label,
      kind: e.kind, body: e.body, data: e.data })),
    messages: messages.rows.map((m) => ({ id: Number(m.id), key: `r${m.id}`,
      direction: m.direction,
      from: m.from_addr, to: m.to_addr, subject: m.subject, body: m.body_text,
      status: m.status, error: m.error, by: m.sent_by, at: m.created_at,
      delivery: m.delivery || {}, last_event: m.last_event || null })),
    other_requests: others.rows.map((o) => ({ id: Number(o.id), ref_code: o.ref_code,
      status: o.status, created_at: o.created_at, form_name: o.form_name })),
    person_requests: person.rows.map((o) => ({ id: Number(o.id), ref_code: o.ref_code,
      status: o.status, created_at: o.created_at, form_name: o.form_name,
      lead_ref: o.lead_ref })),
    can_email: !!(p.customer.email && mail.configured),
    mail_configured: !!mail.configured, statuses: STATUSES };
}

/* A handled request means the person was contacted: their lead (only when
 * this tenant owns it) leaves "new", exactly like the admin inbox. */
async function syncLeadContacted(db, req, leadId, refCode, toStatus) {
  if (!leadId || !HANDLED.includes(toStatus)) return;
  const lead = (await db.query(
    'SELECT id FROM hub_leads WHERE id=$1 AND tenant_id=$2', [leadId, req.tenant.id])).rows[0];
  if (!lead) return;
  await require('../leads/service').markContacted(db, leadId, actorOf(req),
    `تُعامل مع الطلب ${refCode || ''} (${REQ_AR[toStatus] || toStatus}): خرج من «جديد» إلى «تم التواصل».`);
}
async function checkAssignee(db, req, uid) {
  if (uid === null) return null;
  const ok = (await db.query(
    `SELECT 1 FROM saas_tenant_users
      WHERE id=$1 AND tenant_id=$2 AND status='active'`, [uid, req.tenant.id])).rows[0];
  if (!ok) S.fail(400, 'assignee must be an active member of your team');
  return uid;
}
const parseFollowUp = (v) => {
  if (v === null || v === '') return null;
  const d = new Date(v);
  if (isNaN(d)) S.fail(400, 'next_follow_up_at must be a valid date');
  return d;
};

async function update(req, ref, x = {}) {
  await tx(async (db) => {
    const r = await row(db, req, ref, { forUpdate: true });
    if (x.status !== undefined && x.status !== r.status) {
      if (!STATUSES.includes(x.status)) S.fail(400, `status must be one of ${STATUSES.join(', ')}`);
      await db.query(
        `UPDATE form_submissions SET status=$2, is_spam=($2='spam'),
           reply_unread_at=NULL, updated_at=now()
          WHERE tenant_id=$3 AND id=$1`, [r.id, x.status, req.tenant.id]);
      await db.query(
        `INSERT INTO request_events(submission_id, actor_label, kind, body, data)
         VALUES ($1,$2,'status',$3,$4)`,
        [r.id, actorOf(req), S.clean(x.note, 2000), { from: r.status, to: x.status }]);
      await syncLeadContacted(db, req, r.lead_id, r.ref_code, x.status);
      await notifyAssignee(db, req, r, 'تغيّرت حالة طلب',
        `${r.ref_code}: ${REQ_AR[x.status] || x.status}`);
    }
    if (x.assigned_to !== undefined) {
      const uid = x.assigned_to == null || x.assigned_to === ''
        ? null : await checkAssignee(db, req, Number(x.assigned_to));
      await db.query(
        'UPDATE form_submissions SET assigned_tenant_user_id=$2, updated_at=now() WHERE tenant_id=$3 AND id=$1',
        [r.id, uid, req.tenant.id]);
      await db.query(
        `INSERT INTO request_events(submission_id, actor_label, kind, data)
         VALUES ($1,$2,'assign',$3)`, [r.id, actorOf(req), { to: uid }]);
      if (uid && uid !== req.tenantUser.id) {
        await notifyUser(db, req, uid, 'أُسند إليك طلب', r.ref_code, r.id);
      }
    }
    if (x.next_follow_up_at !== undefined) {
      const at = parseFollowUp(x.next_follow_up_at);
      await db.query(
        'UPDATE form_submissions SET next_follow_up_at=$2, updated_at=now() WHERE tenant_id=$3 AND id=$1',
        [r.id, at, req.tenant.id]);
      await db.query(
        `INSERT INTO request_events(submission_id, actor_label, kind, body, data)
         VALUES ($1,$2,'follow_up',$3,$4)`,
        [r.id, actorOf(req), at ? 'حُدد موعد المتابعة القادمة.' : 'أُلغي موعد المتابعة.',
         { next_follow_up_at: at ? at.toISOString() : null }]);
    }
    await audit(db, req, 'request.update', { entity_id: Number(r.id),
      before: { status: r.status, assigned_to: r.assigned_tenant_user_id || null },
      after: { status: x.status, assigned_to: x.assigned_to,
        next_follow_up_at: x.next_follow_up_at } });
  });
  return get(req, ref);
}

/* In-app notice to a tenant team member (the tenant bell), same mechanism
 * the panel notifications page reads. Never to another tenant's user. */
async function notifyUser(db, req, userId, title, body, requestId) {
  await db.query(
    `INSERT INTO notifications(tenant_id, tenant_user_id, type, title, body, link)
     VALUES ($1,$2,'request',$3,$4,$5)`,
    [req.tenant.id, userId, title, body || null, `#/orders/${requestId}`]).catch(() => {});
}
async function notifyAssignee(db, req, r, title, body) {
  const uid = r.assigned_tenant_user_id && Number(r.assigned_tenant_user_id);
  if (uid && uid !== req.tenantUser.id) await notifyUser(db, req, uid, title, body, r.id);
}

async function bulkUpdate(req, x = {}) {
  const ids = [...new Set((Array.isArray(x.ids) ? x.ids : [])
    .map(Number).filter(Number.isInteger))].slice(0, 100);
  if (!ids.length) S.fail(400, 'ids is required');
  if (x.status !== undefined && !STATUSES.includes(x.status)) {
    S.fail(400, `status must be one of ${STATUSES.join(', ')}`);
  }
  if (x.status === undefined && x.assigned_to === undefined) S.fail(400, 'nothing to update');
  return tx(async (db) => {
    const uid = x.assigned_to === undefined ? undefined
      : (x.assigned_to == null || x.assigned_to === ''
        ? null : await checkAssignee(db, req, Number(x.assigned_to)));
    const rows = (await db.query(
      `SELECT id, ref_code, lead_id, status, assigned_tenant_user_id
         FROM form_submissions
        WHERE tenant_id=$1 AND id = ANY($2::bigint[])
          AND lead_id IS NOT NULL AND deleted_at IS NULL FOR UPDATE`,
      [req.tenant.id, ids])).rows;
    for (const r of rows) {
      if (x.status !== undefined && x.status !== r.status) {
        await db.query(
          `UPDATE form_submissions SET status=$2, is_spam=($2='spam'),
             reply_unread_at=NULL, updated_at=now() WHERE tenant_id=$3 AND id=$1`,
          [r.id, x.status, req.tenant.id]);
        await db.query(
          `INSERT INTO request_events(submission_id, actor_label, kind, data)
           VALUES ($1,$2,'status',$3)`,
          [r.id, actorOf(req), { from: r.status, to: x.status, bulk: true }]);
        await syncLeadContacted(db, req, r.lead_id, r.ref_code, x.status);
      }
      if (uid !== undefined && uid !== (r.assigned_tenant_user_id
          && Number(r.assigned_tenant_user_id))) {
        await db.query(
          'UPDATE form_submissions SET assigned_tenant_user_id=$2, updated_at=now() WHERE tenant_id=$3 AND id=$1',
          [r.id, uid, req.tenant.id]);
        await db.query(
          `INSERT INTO request_events(submission_id, actor_label, kind, data)
           VALUES ($1,$2,'assign',$3)`,
          [r.id, actorOf(req), { to: uid, bulk: true }]);
        if (uid && uid !== req.tenantUser.id) {
          await notifyUser(db, req, uid, 'أُسند إليك طلب', r.ref_code, r.id);
        }
      }
    }
    await audit(db, req, 'request.bulk_update',
      { ids: rows.map((r) => Number(r.id)), status: x.status, assigned_to: uid });
    return { ok: true, updated: rows.length, skipped: ids.length - rows.length };
  });
}

async function assignees(req) {
  const rows = (await query(
    `SELECT id, name, email, role FROM saas_tenant_users
      WHERE tenant_id=$1 AND status='active' ORDER BY id`, [req.tenant.id])).rows;
  return { ok: true, items: rows.map((u) => ({ id: Number(u.id), name: u.name,
    email: u.email, role: u.role })) };
}

async function markSeen(req, ref) {
  const r = await row({ query }, req, ref);
  if (r.reply_unread_at) {
    await query('UPDATE form_submissions SET reply_unread_at=NULL WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, r.id]);
  }
  await query(
    `UPDATE notifications SET read_at=now()
      WHERE read_at IS NULL AND tenant_id=$1 AND tenant_user_id=$2 AND link=$3`,
    [req.tenant.id, req.tenantUser.id, `#/orders/${r.id}`]).catch(() => {});
  return { ok: true };
}

async function addNote(req, ref, body) {
  const text = S.clean(body, 4000);
  if (!text) S.fail(400, 'note is empty');
  await tx(async (db) => {
    const r = await row(db, req, ref);
    await db.query(
      `INSERT INTO request_events(submission_id, actor_label, kind, body)
       VALUES ($1,$2,'note',$3)`, [r.id, actorOf(req), text]);
    await db.query('UPDATE form_submissions SET updated_at=now() WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, r.id]);
    await audit(db, req, 'request.note', { entity_id: Number(r.id) });
  });
  return get(req, ref);
}

/* Soft delete / restore, owner-admin only with a reason, like the admin
 * trash (settings.manage). Deleting the person's last live request
 * auto-archives their lead only when this tenant owns that lead and no
 * guard (customer/opportunity/money/referral/manual) says otherwise —
 * the admin rule, tenant-scoped. */
const AUTO_ARCHIVE_MARKER = 'auto:all-requests-deleted';
async function syncLeadAfterDelete(db, req, leadId, refCode) {
  if (!leadId) return;
  const l = (await db.query(
    'SELECT * FROM hub_leads WHERE id=$1 AND tenant_id=$2 FOR UPDATE',
    [leadId, req.tenant.id])).rows[0];
  if (!l || l.deleted_at || l.merged_into_id || l.archived_at) return;
  const live = Number((await db.query(
    `SELECT count(*)::int AS n FROM form_submissions
      WHERE tenant_id=$1 AND lead_id=$2 AND deleted_at IS NULL AND status<>'spam'`,
    [req.tenant.id, leadId])).rows[0].n);
  if (live > 0 || l.customer_id || l.status === 'converted' || l.source === 'manual') return;
  const guard = (await db.query(`SELECT
    EXISTS (SELECT 1 FROM opportunities WHERE lead_id=$1) AS opp,
    EXISTS (SELECT 1 FROM invoices WHERE tenant_id=$2 AND lead_id=$1) AS inv,
    EXISTS (SELECT 1 FROM referrals WHERE lead_id=$1
      AND status NOT IN ('rejected','cancelled','reversed')) AS ref`,
  [leadId, req.tenant.id])).rows[0];
  if (guard.opp || guard.inv || guard.ref) return;
  await db.query(
    `UPDATE hub_leads SET archived_at=now(), archived_by=$2, archive_reason=$3,
       updated_at=now() WHERE id=$1 AND tenant_id=$4`,
    [leadId, actorOf(req),
     `${AUTO_ARCHIVE_MARKER} — أُرشف تلقائيًا: حُذف آخر طلب حي له (${refCode || ''}) فلا يظهر في العملاء المحتملين. استعادة الطلب تعيده.`,
     req.tenant.id]);
  await db.query(
    `INSERT INTO lead_activities(lead_id, actor_label, kind, body, data)
     VALUES ($1,$2,'note',$3,$4)`,
    [leadId, actorOf(req),
     'أُرشف تلقائيًا لأن آخر طلب حي له حُذف؛ استعادة الطلب تعيده إلى المتابعة.',
     JSON.stringify({ auto_archived: true, via: 'request_delete', request: refCode || null })]);
}
async function deleteRequest(req, ref, x = {}) {
  manager(req);
  const reason = S.clean(x.reason, 500);
  if (!reason) S.fail(400, 'delete reason is required');
  await tx(async (db) => {
    const r = await row(db, req, ref, { allowDeleted: true, forUpdate: true });
    if (r.deleted_at) S.fail(409, 'request is already deleted', 'conflict');
    await db.query(
      `UPDATE form_submissions SET deleted_at=now(), deleted_by=$2, delete_reason=$3,
         reply_unread_at=NULL, next_follow_up_at=NULL, updated_at=now()
        WHERE tenant_id=$4 AND id=$1`, [r.id, actorOf(req), reason, req.tenant.id]);
    await db.query(
      `UPDATE notifications SET read_at=now()
        WHERE read_at IS NULL AND tenant_id=$1 AND link=$2`,
      [req.tenant.id, `#/orders/${r.id}`]).catch(() => {});
    await db.query(
      `INSERT INTO request_events(submission_id, actor_label, kind, body)
       VALUES ($1,$2,'delete',$3)`, [r.id, actorOf(req), reason]);
    await audit(db, req, 'request.delete',
      { entity_id: Number(r.id), ref_code: r.ref_code, reason });
    await syncLeadAfterDelete(db, req, r.lead_id, r.ref_code);
  });
  return { ok: true };
}
async function restoreRequest(req, ref) {
  manager(req);
  await tx(async (db) => {
    const r = await row(db, req, ref, { allowDeleted: true, forUpdate: true });
    if (!r.deleted_at) S.fail(409, 'request is not deleted', 'conflict');
    if (r.purged_at) {
      S.fail(409, 'this record was purged after 90 days in the trash and can no longer be restored', 'purged');
    }
    await db.query(
      `UPDATE form_submissions SET deleted_at=NULL, deleted_by=NULL,
         delete_reason=NULL, updated_at=now() WHERE tenant_id=$2 AND id=$1`,
      [r.id, req.tenant.id]);
    await db.query(
      `INSERT INTO request_events(submission_id, actor_label, kind)
       VALUES ($1,$2,'restore')`, [r.id, actorOf(req)]);
    await audit(db, req, 'request.restore', { entity_id: Number(r.id) });
    if (r.lead_id) {
      const l = (await db.query(
        'SELECT * FROM hub_leads WHERE id=$1 AND tenant_id=$2 FOR UPDATE',
        [r.lead_id, req.tenant.id])).rows[0];
      if (l && l.archived_at && String(l.archive_reason || '').startsWith(AUTO_ARCHIVE_MARKER)) {
        await db.query(
          `UPDATE hub_leads SET archived_at=NULL, archived_by=NULL,
             archive_reason=NULL, updated_at=now() WHERE id=$1 AND tenant_id=$2`,
          [l.id, req.tenant.id]);
        await db.query(
          `INSERT INTO lead_activities(lead_id, actor_label, kind, body, data)
           VALUES ($1,$2,'note',$3,$4)`,
          [l.id, actorOf(req), 'أُعيد إلى المتابعة لأن طلبه استُعيد من المحذوفات.',
           JSON.stringify({ auto_unarchived: true, via: 'request_restore',
             request: r.ref_code || null })]);
      }
    }
  });
  return get(req, ref);
}

/* Spam false-positive release, tenant-scoped: the submission joins this
 * tenant's inbox as a new request with a lead this tenant owns. Intake
 * dedupe is platform-wide today (leads round owns that), so a matched lead
 * from another tenant is never adopted: a fresh tenant lead is created. */
async function releaseSpam(req, ref) {
  const out = await tx(async (db) => {
    const s = (await db.query(
      `SELECT s.*, f.key AS form_key, f.settings AS form_settings
         FROM form_submissions s JOIN forms f ON f.id=s.form_id
        WHERE s.tenant_id=$1 AND (s.id::text=$2 OR s.ref_code=upper($2))
        FOR UPDATE OF s`, [req.tenant.id, String(ref)])).rows[0];
    if (!s) notFound('request');
    if (s.status !== 'spam' || s.lead_id) S.fail(409, 'this request is not held as spam', 'conflict');
    const d = s.data || {};
    let lead = (d.email || d.phone) && (await db.query(
      `SELECT * FROM hub_leads WHERE tenant_id=$1 AND deleted_at IS NULL
         AND merged_into_id IS NULL
         AND (($2::text IS NOT NULL AND lower(email)=lower($2))
           OR ($3::text IS NOT NULL AND phone=$3))
       ORDER BY created_at DESC LIMIT 1`,
      [req.tenant.id, d.email || null, d.phone || null])).rows[0];
    const duplicate = !!lead;
    if (!lead) {
      const crypto = require('crypto');
      lead = (await db.query(
        `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name, email,
           phone, company, interest, message, created_by)
         VALUES ($1,$2,'form','new',$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [req.tenant.id, 'ORB-L-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
         S.clean(d.name, 160), S.clean(d.email, 200), S.clean(d.phone, 40),
         S.clean(d.company, 160),
         S.clean(d.interest || (s.form_settings || {}).interest, 200),
         S.clean(d.message, 4000), actorOf(req)])).rows[0];
      await db.query(
        `INSERT INTO lead_activities(lead_id, actor_label, kind, body)
         VALUES ($1,$2,'created','سُجّل عميل محتمل عبر تحرير طلب من المزعج')`,
        [lead.id, actorOf(req)]);
    }
    await db.query(
      `UPDATE form_submissions SET status='new', is_spam=false, lead_id=$2,
         duplicate=$3, updated_at=now() WHERE tenant_id=$4 AND id=$1`,
      [s.id, lead.id, duplicate, req.tenant.id]);
    await db.query(
      `INSERT INTO request_events(submission_id, actor_label, kind, body, data)
       VALUES ($1,$2,'received',$3,$4)`,
      [s.id, actorOf(req),
       `released from spam (${s.spam_reason || 'filter'}) by staff`,
       { lead_id: Number(lead.id), duplicate }]);
    await audit(db, req, 'request.release_spam',
      { entity_id: Number(s.id), lead_id: Number(lead.id) });
    return s.id;
  });
  return get(req, String(out));
}

/* Reply to the customer by email, kept in the thread — the admin workflow:
 * subject carries the request reference, a successful send moves
 * new/in_progress to 'replied' and syncs the lead. Mail goes through the
 * platform mailer (the tenant has no Resend of their own) with the tenant's
 * contact address as reply-to, so the customer's answer reaches the tenant.
 * Unconfigured mail is recorded 'skipped' and reported, never claimed. */
async function sendEmail(req, ref, x = {}) {
  const r = await row({ query }, req, ref);
  const p = present(r);
  const to = p.customer.email;
  if (!to) S.fail(400, 'this customer left no email address');
  const body = S.clean(x.body, 8000);
  if (!body) S.fail(400, 'message is empty');
  const lang = r.form_lang === 'en' ? 'en' : 'ar';
  let subject = S.clean(x.subject, 180)
    || (lang === 'en' ? `Your request to ${req.tenant.name}` : `طلبك لدى ${req.tenant.name}`);
  if (r.ref_code && !subject.includes(r.ref_code)) subject = `${subject} [${r.ref_code}]`;
  const em = (req.tenant.settings || {}).email || {};
  const replyTo = em.reply_to || (req.tenant.settings || {}).contact_email
    || req.tenant.owner_email || req.tenantUser.email;
  const customerFrom = em.customer_from || em.from || undefined;
  const tpl = await require('../email/service').render({
    lang, subject: subject.replace(` [${r.ref_code}]`, ''), body, ref: r.ref_code,
  }).catch(() => ({ html: null }));
  const res = await mailer.send({ to, subject, text: body, html: tpl.html,
    from: customerFrom, replyTo, headers: { 'X-NX-Request': r.ref_code || '' } })
    .catch((e) => ({ ok: false, error: e.message }));
  const status = res.ok ? 'sent' : (res.skipped ? 'skipped' : 'failed');
  await tx(async (db) => {
    await db.query(
      `INSERT INTO request_messages(submission_id, direction, from_addr, to_addr,
         subject, body_text, provider_id, status, error, sent_by)
       VALUES ($1,'out',$2,$3,$4,$5,$6,$7,$8,$9)`,
      [r.id, mailer.brandFrom(mailer.status().from), to, subject, body,
       res.id || null, status,
       res.ok ? null : String(res.error || res.status
         || (res.skipped ? 'email is not configured' : 'failed')).slice(0, 300),
       actorOf(req)]);
    await db.query(
      `INSERT INTO request_events(submission_id, actor_label, kind, body, data)
       VALUES ($1,$2,'email_out',$3,$4)`,
      [r.id, actorOf(req), subject, { ok: !!res.ok, status }]);
    if (res.ok) {
      await db.query(
        'UPDATE form_submissions SET reply_unread_at=NULL WHERE tenant_id=$1 AND id=$2',
        [req.tenant.id, r.id]);
      if (['new', 'in_progress'].includes(r.status)) {
        await db.query(
          `UPDATE form_submissions SET status='replied', updated_at=now()
            WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, r.id]);
        await db.query(
          `INSERT INTO request_events(submission_id, actor_label, kind, data)
           VALUES ($1,'system','status',$2)`,
          [r.id, { from: r.status, to: 'replied' }]);
      }
      await syncLeadContacted(db, req, r.lead_id, r.ref_code, 'replied');
    }
    await audit(db, req, 'request.email',
      { entity_id: Number(r.id), subject, ok: !!res.ok, status });
  });
  if (!res.ok) {
    S.fail(502, res.skipped
      ? 'email is not configured on the platform yet; the reply is saved in the conversation as skipped'
      : 'the mail provider did not accept the message; it is saved as failed in the conversation',
    res.skipped ? 'mail_not_configured' : 'mail_failed');
  }
  if (res.id) await RQ.reconcileEmailEvents(res.id).catch(() => {});
  return get(req, ref);
}

/* Convert an inquiry to a purchase order in place (same record, same
 * conversation) from the tenant's own catalogue, with a pay-order link —
 * the admin convert card. Selling asserts the services module. */
async function convertInquiry(req, ref, input = {}) {
  S.assertModule(req.ent, 'services');
  const r = await row({ query }, req, ref);
  const existing = await ORB.orderBundle(r.id).catch(() => null);
  if (existing) S.fail(409, 'this request is already a purchase order', 'already_order');
  const product = (await query(
    'SELECT * FROM orbit_products WHERE tenant_id=$1 AND slug=$2',
    [req.tenant.id, String(input.product_slug || input.slug || '')])).rows[0];
  if (!product) notFound('service');
  const lines = await ORB.buildLines(product, input.qty, input.addon_ids);
  const totals = ORB.totalsFor(lines, !!product.vat_included);
  if (totals.total <= 0) S.fail(400, 'this service has no payable price yet');
  const token = await tx(async (db) => {
    const t = await ORB.insertOrder(db, r.id, lines, totals, {
      requirements: S.clean(input.requirements, 4000), converted: true,
      actorLabel: actorOf(req), itemKind: product.kind || 'service',
      tenantId: req.tenant.id });
    await audit(db, req, 'orbit.order_convert',
      { entity_id: Number(r.id), product: product.slug, total: totals.total });
    return t;
  });
  const tap = await tapState(req);
  return { ok: true, ref: r.ref_code, total: totals.total, currency: 'SAR',
    pay_url: `${ORB.siteUrl()}/pay-order/${r.ref_code}?token=${token}`,
    payment_enabled: tap.payment_enabled,
    order: await ORB.orderBundle(r.id) };
}

/* A fresh pay-order link for an unpaid order. The link itself is the
 * tenant's storefront page; completing payment needs the tenant's Tap, so
 * an unconfigured Tap is refused honestly instead of minting a dead link. */
async function newPaymentLink(req, ref) {
  const r = await row({ query }, req, ref);
  const order = (await query(
    'SELECT * FROM orbit_orders WHERE tenant_id=$1 AND submission_id=$2',
    [req.tenant.id, r.id])).rows[0];
  if (!order) notFound('purchase order');
  if (order.paid_at) S.fail(409, 'this order is already paid', 'already_paid');
  const tap = await tapState(req);
  if (!tap.payment_enabled) {
    S.fail(503, 'Tap payments are not enabled for your store yet; enable them in settings to send a payment link',
      'payment_not_configured');
  }
  const token = ORB.newToken();
  await tx(async (db) => {
    await db.query(
      `UPDATE orbit_orders SET pay_token_hash=$2,
         pay_token_expires=now() + interval '30 days', updated_at=now()
        WHERE tenant_id=$3 AND submission_id=$1`,
      [r.id, ORB.hashToken(token), req.tenant.id]);
    await db.query(
      `INSERT INTO request_events(submission_id, actor_label, kind, body)
       VALUES ($1,$2,'payment','أُنشئ رابط دفع جديد للعميل.')`, [r.id, actorOf(req)]);
    await audit(db, req, 'orbit.payment_link', { entity_id: Number(r.id) });
  });
  return { ok: true, ref: r.ref_code,
    pay_url: `${ORB.siteUrl()}/pay-order/${r.ref_code}?token=${token}`,
    payment_enabled: true };
}

/* Fulfilment editor (the admin order card): same statuses and transitions.
 * Fulfilling an unpaid order needs the explicit allow_unpaid confirmation
 * the panel asks for; refunded needs a paid order. Stock/subscription
 * effects match a verified payment, once only. */
async function updateOrder(req, ref, input = {}) {
  const r = await row({ query }, req, ref);
  const order = (await query(
    'SELECT * FROM orbit_orders WHERE tenant_id=$1 AND submission_id=$2',
    [req.tenant.id, r.id])).rows[0];
  if (!order) notFound('purchase order');
  const next = input.fulfillment_status;
  if (next !== undefined && !ORB.FULFILLMENT.includes(next)) {
    S.fail(400, `fulfillment_status must be one of ${ORB.FULFILLMENT.join(', ')}`);
  }
  if (next === 'refunded' && !order.paid_at) {
    S.fail(400, 'only a paid order can be marked refunded');
  }
  if (['in_progress', 'shipped', 'delivered'].includes(next) && !order.paid_at
      && order.fulfillment_status === 'awaiting_payment' && !input.allow_unpaid) {
    S.fail(400, 'this order is not paid yet; confirm payment first or pass allow_unpaid',
      'unpaid_confirmation_required');
  }
  await tx(async (db) => {
    await db.query(
      `UPDATE orbit_orders SET fulfillment_status=COALESCE($2, fulfillment_status),
         delivery_note=CASE WHEN $3::text IS NULL THEN delivery_note ELSE $3 END,
         delivery_url=CASE WHEN $4::text IS NULL THEN delivery_url ELSE $4 END,
         updated_at=now()
        WHERE tenant_id=$5 AND submission_id=$1`,
      [r.id, next || null,
       input.delivery_note === undefined ? null : S.clean(input.delivery_note, 2000) || '',
       input.delivery_url === undefined ? null : S.clean(input.delivery_url, 500) || '',
       req.tenant.id]);
    if (next && next !== order.fulfillment_status) {
      const labels = order.item_kind === 'physical'
        ? ORB.FULFILLMENT_AR_PHYSICAL : ORB.FULFILLMENT_AR;
      await db.query(
        `INSERT INTO request_events(submission_id, actor_label, kind, body, data)
         VALUES ($1,$2,'order',$3,$4)`,
        [r.id, actorOf(req), `حالة تنفيذ الطلب: ${labels[next] || next}.`,
         { from: order.fulfillment_status, to: next }]);
      await notifyAssignee(db, req, r, 'تغيّرت حالة تنفيذ طلب',
        `${r.ref_code}: ${labels[next] || next}`);
    }
    if (next && ['in_progress', 'shipped', 'delivered'].includes(next)
        && (order.paid_at || input.allow_unpaid)) {
      await ORB.decrementStock(db, r.id);
      await ORB.activateSubscription(db, r.id);
    }
    if (next && ['cancelled', 'refunded'].includes(next)) {
      await db.query(
        `UPDATE orbit_client_subscriptions SET status='cancelled', updated_at=now()
          WHERE tenant_id=$1 AND submission_id=$2 AND status <> 'cancelled'`,
        [req.tenant.id, r.id]);
    }
    await audit(db, req, 'orbit.order_update', { entity_id: Number(r.id),
      before: { fulfillment_status: order.fulfillment_status },
      after: { fulfillment_status: next || order.fulfillment_status,
        allow_unpaid: !!input.allow_unpaid } });
  });
  return { ok: true, order: await ORB.orderBundle(r.id) };
}

function mount(app, A) {
  app.get('/requests', A(async (req) => list(req, req.query)));
  app.get('/requests/stats', A(async (req) => stats(req, req.query)));
  app.get('/requests/assignees', A(async (req) => assignees(req)));
  // CSV is a download, not JSON: registered here, answered raw.
  app.get('/requests/export.csv', async (req, res, next) => {
    try {
      const csv = await exportCsv(req, req.query);
      res.set('content-type', 'text/csv; charset=utf-8');
      res.set('content-disposition', 'attachment; filename="requests.csv"');
      res.send(csv);
    } catch (e) { next(e); }
  });
  app.post('/requests/bulk', A(async (req) => bulkUpdate(req, req.body || {})));
  app.get('/requests/:id', A(async (req) => get(req, req.params.id)));
  app.patch('/requests/:id', A(async (req) => update(req, req.params.id, req.body || {})));
  app.post('/requests/:id/seen', A(async (req) => markSeen(req, req.params.id)));
  app.post('/requests/:id/notes', A(async (req) =>
    addNote(req, req.params.id, (req.body || {}).body)));
  app.post('/requests/:id/email', A(async (req) =>
    sendEmail(req, req.params.id, req.body || {})));
  // Legacy reply route (pre-parity panel): same handler, admin shape.
  app.post('/requests/:id/reply', A(async (req) =>
    sendEmail(req, req.params.id, req.body || {})));
  app.post('/requests/:id/delete', A(async (req) =>
    deleteRequest(req, req.params.id, req.body || {})));
  app.post('/requests/:id/restore', A(async (req) => restoreRequest(req, req.params.id)));
  app.post('/requests/:id/release-spam', A(async (req) => releaseSpam(req, req.params.id)));
  app.post('/requests/:id/convert-to-order', A(async (req) =>
    convertInquiry(req, req.params.id, req.body || {})));
  app.post('/requests/:id/payment-link', A(async (req) =>
    newPaymentLink(req, req.params.id)));
  app.patch('/requests/:id/order', A(async (req) =>
    updateOrder(req, req.params.id, req.body || {})));
  // Legacy fulfilment route (pre-parity panel): same editor, old shape.
  app.put('/orders/:id', A(async (req) => {
    const out = await updateOrder(req, req.params.id, req.body || {});
    return { ok: true, id: Number(req.params.id),
      fulfillment_status: out.order.fulfillment_status };
  }));
  // Legacy status route (pre-parity panel) with admin statuses: 'waiting'
  // is the canonical name; the old 'waiting_customer' spelling still works.
  app.put('/requests/:id/status', A(async (req) => {
    const raw = (req.body || {}).status;
    const status = raw === 'waiting_customer' ? 'waiting' : raw;
    if (!STATUSES.includes(status)) S.fail(400, 'valid status is required');
    const out = await update(req, req.params.id, { status });
    return { ok: true, item: { id: out.id, ref_code: out.ref_code, status: out.status } };
  }));
}

module.exports = { mount, list, stats, get, update, bulkUpdate, exportCsv,
  sendEmail, convertInquiry, newPaymentLink, updateOrder, present, filters };
