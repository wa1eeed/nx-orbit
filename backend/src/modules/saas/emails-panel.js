'use strict';
/* Emails panel parity (2026-12-29): the tenant email center is the
 * super-admin one (modules/email/service + admin viewEmails /
 * viewEmailCampaign / viewEmail / viewEmailNew), tenant-scoped. Same
 * shapes under /api/app/emails*: overview KPIs + daily bars, tabs data
 * (messages list with delivery-state filters, campaigns), campaign
 * detail with per-recipient rows, message detail with tracking tiles,
 * event timeline and rendered preview, audience counting, compose to
 * one lead / a segment / everyone with the draft-review step in the UI.
 *
 * Isolation: every query carries tenant_id (request replies join through
 * the tenant's own form_submissions); a foreign campaign/message/lead id
 * answers 404. Recipients are always the tenant's own leads — never an
 * arbitrary address list. Opt-outs are per tenant (migration 077):
 * unsubscribing from one business never blocks another's mail.
 *
 * Sender identity is the tenant's own settings (sender name, reply-to,
 * contact email/phone, logo, page URL) over the platform mailer, whose
 * verified From address is the only address Resend will accept; the
 * tenant's name rides on it and replies land in the tenant's inbox.
 * Honest states: unconfigured mail records 'skipped' with the real
 * reason, a provider refusal records 'failed' with the provider's
 * reason, and a single send that did not go out answers 502 so the UI
 * shows the error beside the send button. Nothing claims a send that
 * did not happen. Bulk sends go through the outbox one recipient at a
 * time, exactly like admin, on their own event type so the platform
 * deliver() (platform From/settings) never touches a tenant row.
 *
 * Named super-admin exclusions: platform mail settings (Resend key,
 * customer From) and the platform-wide Resend event log stay in admin;
 * the tenant sees only their own messages' events. */
const { query, tx } = require('../../db/pool');
const { on, emit } = require('../../core/events');
const S = require('./service');
const mailer = require('../../services/mailer');
const EM = require('../email/service');

const MAX_RECIPIENTS = 5000;
const gate = (req) => S.assertModule(req.ent, 'emails');
const manager = (req) => {
  if (!['owner', 'admin'].includes(req.tenantUser.role)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
const tidOf = (req) => {
  const n = Number(req.tenant && req.tenant.id);
  if (!Number.isInteger(n) || n <= 0) S.fail(401, 'sign in required', 'unauthorized');
  return n;
};
const actorOf = (req) => (req.tenantUser && (req.tenantUser.name || req.tenantUser.email)) || 'tenant';
const siteUrl = () => (process.env.SITE_URL || 'https://orbit.nx.sa').replace(/\/$/, '');
const fill = (s, lead) => String(s || '')
  .replace(/\{\{\s*(name|الاسم)\s*\}\}/g, (lead && lead.name) || '')
  .replace(/\s{2,}/g, ' ').replace(/ ([،,.!؟?])/g, '$1');
const emailOk = (v) => typeof v === 'string' && /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(v.trim());

/* The tenant's own sender identity from their settings. The From
 * address itself stays the platform's verified one (Resend rejects any
 * other); the display name and reply-to are the tenant's. */
async function senderOf(tenant) {
  const s = (tenant && tenant.settings) || {};
  const em = s.email || {};
  await mailer.effective().catch(() => null);
  const st = mailer.status();
  const savedFrom = em.customer_from || em.from || '';
  const addr = (/<([^>]+)>/.exec(savedFrom) || [])[1]
    || (emailOk(savedFrom) ? savedFrom.trim() : null)
    || (/<([^>]+)>/.exec(st.from || '') || [])[1]
    || (emailOk(st.from) ? st.from.trim() : null);
  const name = S.clean(em.sender_name, 120) || (tenant && tenant.name) || 'NX Orbit';
  const replyTo = [em.reply_to, s.contact_email, tenant && tenant.owner_email]
    .map((v) => S.clean(v, 200)).find((v) => v && emailOk(v)) || null;
  /* Sender-domain honesty (final sweep): there is no sender-domain
   * verification flow at the admin either — the platform From domain
   * was verified manually in the provider account (DKIM/SPF), and a
   * tenant domain needs the same provider verification before Resend
   * accepts it. Storefront ownership TXT alone does not make a domain
   * sendable, so say which case this From is in instead of implying
   * the tenant domain is ready. Sends from an unverified tenant
   * domain fail honestly with the provider reason. */
  const fromDomain = addr ? addr.split('@')[1].toLowerCase() : null;
  const platformAddr = (/<([^>]+)>/.exec(st.from || '') || [])[1]
    || (emailOk(st.from) ? st.from.trim() : null);
  const platformDomain = platformAddr
    ? platformAddr.split('@')[1].toLowerCase() : null;
  const ownDomain = tenant && tenant.custom_domain
    && tenant.domain_status === 'verified'
    ? tenant.custom_domain.toLowerCase() : null;
  const domainKind = !fromDomain ? null
    : fromDomain === platformDomain ? 'platform'
    : fromDomain === ownDomain ? 'tenant' : 'other';
  return {
    configured: !!st.configured,
    from: addr ? `${String(name).replace(/[<>"\r\n]/g, '').trim()} <${addr}>` : null,
    from_addr: addr, sender_name: name, reply_to: replyTo,
    from_domain: fromDomain, platform_domain: platformDomain,
    from_domain_kind: domainKind,
    sender_domain_note_ar: domainKind === 'tenant'
      ? `المرسل من دومينك (${fromDomain}): توثيق ملكية الدومين للمتجر لا يكفي للإرسال؛ يحتاج الدومين توثيق مرسل (DKIM/SPF) لدى مزوّد البريد، وقبل ذلك سيرفض المزوّد الرسائل ويظهر سبب الرفض هنا بصدق.`
      : domainKind === 'other'
        ? `المرسل من نطاق (${fromDomain}) غير موثّق للإرسال لدى مزوّد البريد؛ استخدم نطاق المنصة${platformDomain ? ` (${platformDomain})` : ''} أو وثّق دومينك كمرسل أولًا.`
        : null,
  };
}
function tenantSite(tenant) {
  if (tenant && tenant.custom_domain && tenant.domain_status === 'verified') {
    return `https://${tenant.custom_domain}`;
  }
  return `${siteUrl()}/${tenant ? tenant.slug : ''}`;
}
async function render(tenant, { lang = 'ar', subject, body, cta, ref, refLabel, leadId, unsub }) {
  const s = (tenant && tenant.settings) || {};
  const sender = await senderOf(tenant);
  const site = tenantSite(tenant);
  const html = mailer.customerLayout({
    ar: lang !== 'en', title: subject, body, cta, ref, refLabel, site,
    brand: tenant ? tenant.name : 'NX Orbit',
    tagline: lang !== 'en' ? (S.clean(s.tagline_ar, 200) || '') : '',
    logo: (tenant && tenant.branding && tenant.branding.logo_url) || null,
    contact: { email: s.contact_email || sender.reply_to || '', whatsapp: s.contact_phone || '' },
    unsubscribeUrl: unsub ? (leadId ? EM.unsubUrl(leadId) : `${siteUrl()}/t/u/preview`) : null,
  });
  const text = [body, cta && cta.url ? `\n${cta.label || ''} ${cta.url}` : '',
    `\n—\n${tenant ? tenant.name : 'NX Orbit'} · ${site.replace(/^https?:\/\//, '')}`,
    unsub && leadId ? `\n${lang === 'en' ? 'Unsubscribe' : 'إلغاء الاشتراك'}: ${EM.unsubUrl(leadId)}` : ''].join('');
  return { html, text, sender };
}

// ---------- audience: the tenant's own leads only ----------
function audienceWhere(tid, f = {}) {
  const args = [tid];
  const w = ['l.tenant_id=$1', `l.email IS NOT NULL`, `l.email <> ''`,
    'l.email_opt_out_at IS NULL',
    'NOT EXISTS (SELECT 1 FROM email_optouts o WHERE o.tenant_id=$1 AND o.email=lower(l.email))',
    `l.status <> 'spam'`, 'l.duplicate_of IS NULL', 'l.deleted_at IS NULL',
    'l.merged_into_id IS NULL', 'l.archived_at IS NULL'];
  const add = (sql, v) => { args.push(v); w.push(sql.replace('$?', `$${args.length}`)); };
  const statuses = (Array.isArray(f.statuses) ? f.statuses
    : f.statuses ? String(f.statuses).split(',') : [])
    .filter((x) => /^[a-z_]{2,20}$/.test(x));
  if (statuses.length) add('l.status = ANY($?::text[])', statuses);
  if (f.source && /^[a-z_]{2,20}$/.test(f.source)) add('l.source = $?', f.source);
  if (f.converted === 'yes' || f.converted === true) w.push('l.customer_id IS NOT NULL');
  if (f.converted === 'no') w.push('l.customer_id IS NULL');
  if (f.from && !isNaN(Date.parse(f.from))) add('l.created_at >= $?::date', f.from);
  if (f.to && !isNaN(Date.parse(f.to))) add('l.created_at < ($?::date + 1)', f.to);
  return { args, where: `WHERE ${w.join(' AND ')}` };
}
async function recipients(req, kind, aud) {
  const tid = tidOf(req);
  if (kind === 'single') {
    const l = (await query(
      `SELECT id, name, email, email_opt_out_at FROM hub_leads
        WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL AND merged_into_id IS NULL`,
      [tid, Number(aud.lead_id) || 0])).rows[0];
    if (!l) notFound('customer');
    if (!l.email) S.fail(400, 'this customer has no email address');
    return [l];
  }
  const { args, where } = audienceWhere(tid, kind === 'all' ? {} : aud);
  return (await query(
    `SELECT DISTINCT ON (lower(l.email)) l.id, l.name, l.email
       FROM hub_leads l ${where}
      ORDER BY lower(l.email), l.created_at DESC LIMIT ${MAX_RECIPIENTS + 1}`,
    args)).rows;
}
async function audience(req, f = {}) {
  gate(req);
  const tid = tidOf(req);
  const kind = ['single', 'segment', 'all'].includes(f.kind) ? f.kind : 'segment';
  const list = await recipients(req, kind, f);
  const opted = Number((await query(
    'SELECT count(*) FROM hub_leads WHERE tenant_id=$1 AND email_opt_out_at IS NOT NULL',
    [tid])).rows[0].count);
  return { ok: true, count: Math.min(list.length, MAX_RECIPIENTS),
    capped: list.length > MAX_RECIPIENTS, opted_out: opted,
    sample: list.slice(0, 6).map((l) => ({ id: Number(l.id), name: l.name, email: l.email })) };
}

// ---------- sending ----------
async function compose(req, input = {}) {
  gate(req); manager(req);
  const tid = tidOf(req);
  const kind = ['single', 'segment', 'all'].includes(input.kind)
    ? input.kind : S.fail(400, 'kind must be single, segment or all');
  const subject = S.clean(input.subject, 180) || S.fail(400, 'subject is required');
  const body = S.clean(input.body, 12000) || S.fail(400, 'message is empty');
  const lang = input.lang === 'en' ? 'en' : 'ar';
  let cta = null;
  if (input.cta && input.cta.url) {
    let u;
    try { u = new URL(String(input.cta.url)); } catch (_) {
      S.fail(400, 'button link must be a full https:// address');
    }
    if (u.protocol !== 'https:') S.fail(400, 'button link must start with https://');
    cta = { url: u.href.slice(0, 500),
      label: S.clean(input.cta.label, 60) || (lang === 'en' ? 'Learn more' : 'اعرف أكثر') };
  }
  const aud = kind === 'segment'
    ? { statuses: input.statuses, source: input.source, converted: input.converted,
        from: input.from, to: input.to }
    : kind === 'single' ? { lead_id: Number(input.lead_id) || 0 } : {};
  const list = await recipients(req, kind, aud);
  if (!list.length) S.fail(400, 'no recipients match this audience', 'no_recipients');
  if (list.length > MAX_RECIPIENTS) {
    S.fail(400, `up to ${MAX_RECIPIENTS} recipients per send; narrow the audience`);
  }
  const name = S.clean(input.name, 120)
    || (kind === 'single' ? `رسالة إلى ${list[0].name || list[0].email}` : subject);
  const c = await tx(async (db) => {
    const row = (await db.query(
      `INSERT INTO email_campaigns(tenant_id, name, subject, body_text, lang, kind,
         audience, cta, recipients, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [tid, name, subject, body, lang, kind, aud, cta, list.length, actorOf(req)])).rows[0];
    for (const l of list) {
      const o = (await db.query(
        `INSERT INTO outbound_emails(tenant_id, campaign_id, lead_id, to_addr, to_name,
           subject, body_text, lang, sent_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [tid, row.id, l.id, l.email, l.name, fill(subject, l), fill(body, l), lang,
          actorOf(req)])).rows[0];
      if (kind !== 'single') {
        await emit(db, 'email.outbound.tenant', { aggregateType: 'outbound_email',
          aggregateId: o.id, payload: { id: Number(o.id) },
          idempotencyKey: `email.outbound.tenant:${o.id}` });
      } else row.single = Number(o.id);
    }
    await db.query(
      `INSERT INTO lead_activities(lead_id, actor_label, kind, body)
       SELECT unnest($1::bigint[]), $2, 'note', $3`,
      [list.map((l) => l.id), actorOf(req), `بريد من مركز المراسلات: ${subject}`]);
    await S.auditSaas(db, `tenant:${req.tenantUser.email}`, tid, 'email.send',
      { campaign_id: Number(row.id), kind, subject, recipients: list.length });
    return row;
  });
  if (c.single) await deliver(c.single);
  return campaign(req, c.id);
}

/* One tenant message out the door. The tenant row is re-read here so the
 * outbox handler (no session) sends with that tenant's own identity and
 * never the platform's customer settings. */
async function deliver(id) {
  const o = (await query(
    `SELECT o.*, c.kind, c.cta, l.email_opt_out_at,
            t.id AS t_id, t.slug, t.name AS t_name, t.owner_email,
            t.custom_domain, t.domain_status, t.branding, t.settings
       FROM outbound_emails o
       JOIN saas_tenants t ON t.id=o.tenant_id
       LEFT JOIN email_campaigns c ON c.id=o.campaign_id AND c.tenant_id=o.tenant_id
       LEFT JOIN hub_leads l ON l.id=o.lead_id AND l.tenant_id=o.tenant_id
      WHERE o.id=$1`, [Number(id) || 0])).rows[0];
  if (!o || o.status !== 'queued') return;
  const bulk = o.kind !== 'single';
  const addrOptedOut = bulk && (await query(
    'SELECT 1 FROM email_optouts WHERE tenant_id=$1 AND email=lower($2)',
    [o.tenant_id, o.to_addr])).rows[0];
  if (bulk && (o.email_opt_out_at || addrOptedOut)) {
    await query(`UPDATE outbound_emails SET status='skipped', error='unsubscribed'
                  WHERE id=$1`, [o.id]);
    return finish(o.campaign_id, o.tenant_id);
  }
  const tenant = { id: o.t_id, slug: o.slug, name: o.t_name,
    owner_email: o.owner_email, custom_domain: o.custom_domain,
    domain_status: o.domain_status, branding: o.branding || {},
    settings: o.settings || {} };
  const { html, text, sender } = await render(tenant, {
    lang: o.lang, subject: o.subject, body: o.body_text, cta: o.cta,
    leadId: o.lead_id, unsub: bulk });
  const headers = { 'X-NX-Email': String(o.id) };
  if (bulk && o.lead_id) {
    Object.assign(headers, {
      'List-Unsubscribe': `<${EM.unsubUrl(o.lead_id)}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
  }
  const res = await mailer.send({ to: o.to_addr, subject: o.subject, text, html,
    from: sender.from || undefined, replyTo: sender.reply_to || undefined, headers })
    .catch((e) => ({ ok: false, error: e.message }));
  const status = res.ok ? 'sent' : (res.skipped ? 'skipped' : 'failed');
  const error = res.ok ? null
    : String(res.error || (res.status ? `Resend returned ${res.status}` : null)
      || (res.skipped ? 'email is not configured on the platform yet' : 'failed')).slice(0, 300);
  await query(
    `UPDATE outbound_emails SET status=$2, provider_id=$3, error=$4,
       sent_at=CASE WHEN $2='sent' THEN now() ELSE sent_at END
      WHERE id=$1`,
    [o.id, status, res.id || null, error]);
  if (res.ok && !bulk && o.lead_id) {
    await require('../leads/service').markContacted({ query }, o.lead_id,
      o.sent_by || 'system',
      'بريد شخصي من مركز المراسلات: خرج من «جديد» إلى «تم التواصل».').catch(() => {});
  }
  if (res.ok && res.id) {
    await require('../requests/service').reconcileEmailEvents(res.id).catch(() => {});
  }
  await finish(o.campaign_id, o.tenant_id);
  if (!res.ok && !bulk) {
    S.fail(502, res.skipped
      ? 'email is not configured on the platform yet; the message is saved as skipped'
      : `the mail provider did not accept the message (${error}); it is saved as failed`,
    res.skipped ? 'mail_not_configured' : 'mail_failed');
  }
}
async function finish(campaignId, tenantId) {
  if (!campaignId) return;
  await query(
    `UPDATE email_campaigns c SET status = CASE
       WHEN EXISTS (SELECT 1 FROM outbound_emails
                     WHERE campaign_id=c.id AND status='sent') THEN 'sent'
       WHEN EXISTS (SELECT 1 FROM outbound_emails
                     WHERE campaign_id=c.id AND status='failed') THEN 'failed'
       ELSE 'skipped' END, finished_at=now()
      WHERE c.id=$1 AND c.tenant_id=$2 AND c.status='sending'
        AND NOT EXISTS (SELECT 1 FROM outbound_emails
                         WHERE campaign_id=c.id AND status='queued')`,
    [campaignId, tenantId]);
}
// one recipient per event; a short pause keeps under Resend's default
// 2 requests per second, exactly like the platform handler
on('email.outbound.tenant', 'send', async (ev) => {
  await deliver(Number(ev.payload.id));
  if (require('../../config').env === 'production') {
    await new Promise((r) => setTimeout(r, 550));
  }
});

// ---------- reading: stats, lists, one message (admin shapes) ----------
const KPI = `count(*) FILTER (WHERE status IN ('sent','failed')) AS attempted,
  count(*) FILTER (WHERE status='sent') AS sent,
  count(*) FILTER (WHERE delivery ? 'delivered_at') AS delivered,
  count(*) FILTER (WHERE delivery ? 'opened_at') AS opened,
  count(*) FILTER (WHERE delivery ? 'clicked_at') AS clicked,
  count(*) FILTER (WHERE delivery ? 'bounced') AS bounced,
  count(*) FILTER (WHERE delivery ? 'complained_at') AS complained,
  count(*) FILTER (WHERE delivery ? 'delayed_at') AS delayed,
  count(*) FILTER (WHERE delivery ? 'suppressed_at') AS suppressed,
  count(*) FILTER (WHERE delivery ? 'scheduled_at') AS scheduled,
  count(*) FILTER (WHERE status='failed') AS failed,
  count(*) FILTER (WHERE status='skipped') AS skipped,
  COALESCE(sum((delivery->>'opens')::int), 0) AS opens`;
const kpi = (r) => Object.fromEntries(
  Object.entries(r || {}).map(([k, v]) => [k, Number(v) || 0]));
const kpiOf = (c, extra = {}) => kpi({ attempted: c.attempted, sent: c.sent,
  delivered: c.delivered, opened: c.opened, clicked: c.clicked, bounced: c.bounced,
  complained: c.complained, delayed: c.delayed, suppressed: c.suppressed,
  scheduled: c.scheduled, failed: c.failed, skipped: c.skipped, opens: c.opens, ...extra });
/* All of the tenant's customer emails: the email center's and the
 * replies sent from their request pages (admin ALL, tenant-scoped). */
const allSql = (tid) => `(SELECT 'email' AS src, o.id, o.campaign_id, o.lead_id,
      NULL::bigint AS submission_id, NULL::text AS ref_code, o.to_addr, o.to_name,
      o.subject, o.status, o.error, o.delivery, o.last_event, o.sent_by,
      COALESCE(o.sent_at, o.created_at) AS at
    FROM outbound_emails o WHERE o.tenant_id=${tid}
  UNION ALL
  SELECT 'request', m.id, NULL, s.lead_id, s.id, s.ref_code, m.to_addr, l.name,
      m.subject, m.status, m.error, m.delivery, m.last_event, m.sent_by, m.created_at
    FROM request_messages m
    JOIN form_submissions s ON s.id=m.submission_id AND s.tenant_id=${tid}
    LEFT JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=${tid}
   WHERE m.direction='out') x`;

async function overview(req, f = {}) {
  gate(req);
  const tid = tidOf(req);
  const days = Math.min(Math.max(parseInt(f.days, 10) || 30, 1), 365);
  const totals = kpi((await query(
    `SELECT ${KPI} FROM ${allSql(tid)} WHERE at >= now() - ($1 || ' days')::interval`,
    [days])).rows[0]);
  const replies = Number((await query(
    `SELECT (SELECT count(*) FROM request_messages m
               JOIN form_submissions s ON s.id=m.submission_id AND s.tenant_id=$1
              WHERE m.direction='in'
                AND m.created_at >= now() - ($2 || ' days')::interval)
          + (SELECT count(*) FROM lead_messages lm
               JOIN hub_leads l ON l.id=lm.lead_id AND l.tenant_id=$1
              WHERE lm.direction='in'
                AND lm.created_at >= now() - ($2 || ' days')::interval) AS n`,
    [tid, days])).rows[0].n);
  const unsub = Number((await query(
    `SELECT count(*) FROM hub_leads
      WHERE tenant_id=$1 AND email_opt_out_at >= now() - ($2 || ' days')::interval`,
    [tid, days])).rows[0].count);
  const daily = (await query(
    `SELECT to_char(date_trunc('day', at AT TIME ZONE 'Asia/Riyadh'), 'YYYY-MM-DD') AS day,
       count(*) FILTER (WHERE status='sent')::int AS sent,
       count(*) FILTER (WHERE delivery ? 'opened_at')::int AS opened
      FROM ${allSql(tid)} WHERE at >= now() - interval '14 days'
     GROUP BY 1 ORDER BY 1`)).rows;
  return { ok: true, days, totals: { ...totals, replies, unsubscribed: unsub },
    daily, sender: await senderOf(req.tenant) };
}
async function list(req, f = {}) {
  gate(req);
  const tid = tidOf(req);
  if (f.campaign) {
    const c = (await query(
      'SELECT 1 FROM email_campaigns WHERE tenant_id=$1 AND id=$2',
      [tid, Number(f.campaign) || 0])).rows[0];
    if (!c) notFound('campaign');
  }
  if (f.lead) {
    const l = (await query('SELECT 1 FROM hub_leads WHERE tenant_id=$1 AND id=$2',
      [tid, Number(f.lead) || 0])).rows[0];
    if (!l) notFound('customer');
  }
  const args = []; const w = [];
  const add = (sql, v) => { args.push(v); w.push(sql.replace('$?', `$${args.length}`)); };
  if (f.campaign) add('campaign_id = $?', Number(f.campaign) || 0);
  if (f.lead) add('lead_id = $?', Number(f.lead) || 0);
  if (f.q) {
    add('(to_addr ILIKE $? OR subject ILIKE $? OR to_name ILIKE $?)'
      .replace(/\$\?/g, `$${args.length + 1}`), `%${String(f.q).slice(0, 80)}%`);
  }
  const STATES = { delivered: `delivery ? 'delivered_at'`,
    opened: `delivery ? 'opened_at'`, clicked: `delivery ? 'clicked_at'`,
    bounced: `(delivery ? 'bounced' OR status='failed')`,
    unopened: `status='sent' AND NOT delivery ? 'opened_at'`,
    complained: `delivery ? 'complained_at'`, delayed: `delivery ? 'delayed_at'`,
    suppressed: `delivery ? 'suppressed_at'`, scheduled: `delivery ? 'scheduled_at'` };
  if (STATES[f.state]) w.push(STATES[f.state]);
  if (f.src === 'email' || f.src === 'request') add('src = $?', f.src);
  const limit = Math.min(Math.max(parseInt(f.limit, 10) || 50, 1), 200);
  const offset = Math.max(parseInt(f.offset, 10) || 0, 0);
  const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
  const total = Number((await query(
    `SELECT count(*) FROM ${allSql(tid)} ${where}`, args)).rows[0].count);
  const rows = (await query(
    `SELECT x.*, c.name AS campaign_name, c.kind AS campaign_kind
       FROM ${allSql(tid)}
       LEFT JOIN email_campaigns c ON c.id=x.campaign_id AND c.tenant_id=${tid}
      ${where} ORDER BY at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`,
    args)).rows;
  return { ok: true, total, items: rows.map(present) };
}
const present = (r) => ({ key: `${r.src === 'request' ? 'r' : 'e'}${r.id}`,
  src: r.src, id: Number(r.id),
  campaign: r.campaign_id ? { id: Number(r.campaign_id),
    name: r.campaign_name || null, kind: r.campaign_kind || null } : null,
  lead_id: r.lead_id && Number(r.lead_id),
  request: r.submission_id ? { id: Number(r.submission_id), ref_code: r.ref_code } : null,
  to: r.to_addr, name: r.to_name, subject: r.subject, status: r.status,
  error: r.error, delivery: r.delivery || {}, last_event: r.last_event,
  by: r.sent_by, at: r.at });
async function campaigns(req) {
  gate(req);
  const tid = tidOf(req);
  const rows = (await query(
    `SELECT c.*, k.* FROM email_campaigns c
       LEFT JOIN LATERAL (SELECT ${KPI} FROM outbound_emails
                           WHERE campaign_id=c.id AND tenant_id=$1) k ON true
      WHERE c.tenant_id=$1 AND c.kind<>'single' ORDER BY c.id DESC LIMIT 100`,
    [tid])).rows;
  return { ok: true, items: rows.map((c) => ({ id: Number(c.id), name: c.name,
    subject: c.subject, kind: c.kind, audience: c.audience, status: c.status,
    recipients: c.recipients, created_by: c.created_by, created_at: c.created_at,
    stats: kpiOf(c) })) };
}
async function campaign(req, id) {
  gate(req);
  const tid = tidOf(req);
  const c = (await query(
    `SELECT c.*, k.* FROM email_campaigns c
       LEFT JOIN LATERAL (SELECT ${KPI},
           count(*) FILTER (WHERE status='queued') AS queued
          FROM outbound_emails WHERE campaign_id=c.id AND tenant_id=$1) k ON true
      WHERE c.tenant_id=$1 AND c.id=$2`, [tid, Number(id) || 0])).rows[0];
  if (!c) notFound('campaign');
  return { ok: true, id: Number(c.id), name: c.name, subject: c.subject,
    body: c.body_text, lang: c.lang, kind: c.kind, audience: c.audience, cta: c.cta,
    status: c.status, recipients: c.recipients, created_by: c.created_by,
    created_at: c.created_at, finished_at: c.finished_at,
    single: c.kind === 'single'
      ? Number((await query(
          'SELECT id FROM outbound_emails WHERE tenant_id=$1 AND campaign_id=$2 LIMIT 1',
          [tid, c.id])).rows[0].id)
      : null,
    stats: kpiOf(c, { queued: c.queued }) };
}
const EV_TYPES = ['email.sent', 'email.delivered', 'email.opened', 'email.clicked',
  'email.bounced', 'email.complained', 'email.delivery_delayed', 'email.failed',
  'email.suppressed', 'email.scheduled'];
async function message(req, key) {
  gate(req);
  const tid = tidOf(req);
  const m = /^([er])(\d{1,12})$/.exec(String(key || ''))
    || (/^\d{1,12}$/.test(String(key || '')) ? [null, 'e', String(key)] : null);
  if (!m) notFound('email');
  const r = (await query(
    `SELECT x.*, c.name AS campaign_name, c.kind AS campaign_kind
       FROM ${allSql(tid)}
       LEFT JOIN email_campaigns c ON c.id=x.campaign_id AND c.tenant_id=${tid}
      WHERE x.src=$1 AND x.id=$2`,
    [m[1] === 'r' ? 'request' : 'email', Number(m[2])])).rows[0];
  if (!r) notFound('email');
  const body = m[1] === 'r'
    ? (await query(
        `SELECT m.body_text, m.provider_id FROM request_messages m
           JOIN form_submissions s ON s.id=m.submission_id AND s.tenant_id=$1
          WHERE m.id=$2`, [tid, r.id])).rows[0]
    : (await query(
        'SELECT body_text, provider_id, lang FROM outbound_emails WHERE tenant_id=$1 AND id=$2',
        [tid, r.id])).rows[0];
  const lead = r.lead_id ? (await query(
    `SELECT l.id, l.ref_code, l.name, l.email, l.phone, l.company, l.status,
       l.created_at, l.email_opt_out_at, l.customer_id,
       (SELECT count(*)::int FROM form_submissions
         WHERE lead_id=l.id AND tenant_id=$1) AS requests
      FROM hub_leads l WHERE l.tenant_id=$1 AND l.id=$2`, [tid, r.lead_id])).rows[0] : null;
  /* Tracking events of this message only: matched by the provider id of
   * a message already proven to be the tenant's, and tenant-stamped
   * since migration 077 (legacy unstamped rows of the same provider id
   * are this message's own events). No events = an honest empty list. */
  const evs = body && body.provider_id ? (await query(
    `SELECT type, occurred_at, data FROM email_events
      WHERE email_id=$1 AND type = ANY($2::text[])
        AND (tenant_id=$3 OR tenant_id IS NULL)
      ORDER BY occurred_at, id`, [body.provider_id, EV_TYPES, tid])).rows : [];
  const replies = r.submission_id ? (await query(
    `SELECT count(*)::int AS n FROM request_messages
      WHERE submission_id=$1 AND direction='in' AND created_at > $2`,
    [r.submission_id, r.at])).rows[0].n : 0;
  return { ok: true, ...present(r), body: body ? body.body_text : null,
    provider_id: (body && body.provider_id) || null, replies,
    lead: lead && { id: Number(lead.id), ref_code: lead.ref_code, name: lead.name,
      email: lead.email, phone: lead.phone, company: lead.company,
      status: lead.status, created_at: lead.created_at,
      unsubscribed_at: lead.email_opt_out_at,
      customer_id: lead.customer_id && Number(lead.customer_id),
      requests: lead.requests },
    events: evs.map((e) => ({ type: e.type, at: e.occurred_at,
      link: e.data && e.data.click ? e.data.click.link : null,
      ua: e.data && e.data.click ? e.data.click.ua : null,
      reason: (e.data && e.data.bounce && e.data.bounce.message)
        || (e.data && e.data.failed && e.data.failed.reason) || null })) };
}
/** The rendered email for the preview frame: the stored message or a draft,
 * in the tenant's own identity. */
async function html(req, key, draft) {
  gate(req);
  const tid = tidOf(req);
  if (draft) {
    return (await render(req.tenant, {
      lang: draft.lang === 'en' ? 'en' : 'ar',
      subject: S.clean(draft.subject, 180) || 'عنوان الرسالة',
      body: fill(S.clean(draft.body, 12000) || '', { name: 'سارة' }),
      cta: draft.cta_url
        ? { url: String(draft.cta_url).slice(0, 500), label: S.clean(draft.cta_label, 60) }
        : null,
      leadId: null, unsub: draft.kind && draft.kind !== 'single' })).html;
  }
  const m = await message(req, key);
  const lang = /[؀-ۿ]/.test(m.body || '') ? 'ar' : 'en';
  const c = m.campaign ? (await query(
    'SELECT cta, kind FROM email_campaigns WHERE tenant_id=$1 AND id=$2',
    [tid, m.campaign.id])).rows[0] : null;
  return (await render(req.tenant, { lang, subject: m.subject, body: m.body,
    cta: c && c.cta, ref: m.request ? m.request.ref_code : null,
    leadId: m.lead_id, unsub: c && c.kind !== 'single' })).html;
}

function mount(app, A) {
  app.get('/emails/overview', A(async (req) => overview(req, req.query)));
  app.get('/emails/audience', A(async (req) => audience(req, req.query)));
  app.get('/emails/campaigns', A(async (req) => campaigns(req)));
  app.get('/emails/campaigns/:id', A(async (req) => campaign(req, req.params.id)));
  app.get('/emails', A(async (req) => list(req, req.query)));
  app.post('/emails', A(async (req) => compose(req, req.body || {})));
  // rendered email for the preview frame: its own strict CSP, like admin
  const emailHtml = (fn) => async (req, res, next) => {
    try {
      res.set({ 'Content-Type': 'text/html; charset=utf-8',
        'X-Frame-Options': 'SAMEORIGIN',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src https: data:; frame-ancestors 'self'; sandbox" })
        .send(await fn(req));
    } catch (e) { next(e); }
  };
  app.get('/emails/preview', emailHtml((req) => html(req, null, req.query)));
  app.get('/emails/:key/html', emailHtml((req) => html(req, req.params.key)));
  app.get('/emails/:key', A(async (req) => message(req, req.params.key)));
}

module.exports = { mount, overview, audience, list, campaigns, campaign,
  message, html, compose, deliver, senderOf };
