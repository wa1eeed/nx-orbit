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
const httpsUrl = (v, max = 600) => {
  const u = S.clean(v, max);
  if (!u) return null;
  try { const p = new URL(u); return p.protocol === 'https:' ? p.href : null; }
  catch (_) { return null; }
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
  // ---------- commands (admin #/commands) ----------
  app.get('/commands', A(async (req) => {
    gate(req, 'commands');
    const rows = (await query(
      `SELECT id, status, request, report, error, created_by, created_at, finished_at
         FROM content_runs WHERE tenant_id=$1 AND stream='command'
        ORDER BY created_at DESC LIMIT 100`, [req.tenant.id])).rows;
    return { ok: true, items: rows.map(r => ({ id: Number(r.id), status: r.status,
      request: r.request || {}, report: r.report, error: r.error,
      created_by: r.created_by, created_at: r.created_at, finished_at: r.finished_at })),
      note_ar: 'الأمر يصل مساعدك المرتبط بلوحتك (MCP) لينفذه على بيانات منشأتك فقط؛ تابع حالته وتقريره هنا.' };
  }));
  app.post('/commands', A(async (req) => {
    gate(req, 'commands');
    const b = req.body || {};
    const text = S.clean(b.text, 6000);
    if (!text) S.fail(400, 'command text is required');
    const kind = ['content', 'social', 'blog', 'report', 'free'].includes(b.kind) ? b.kind : 'free';
    const row = (await query(
      `INSERT INTO content_runs(tenant_id, stream, origin, status, due_at, alert_at,
         request, created_by)
       VALUES ($1,'command','manual','queued',now(),now()+interval '1 day',$2,$3)
       RETURNING id, status, created_at`,
      [req.tenant.id, { kind, text, channels: Array.isArray(b.channels) ? b.channels.slice(0, 8) : [],
        publish_at: b.publish_at || null, by: req.tenantUser.email },
       `tenant:${req.tenantUser.email}`])).rows[0];
    return { ok: true, item: { id: Number(row.id), status: row.status, created_at: row.created_at } };
  }));
  app.post('/commands/:id/cancel', A(async (req) => {
    gate(req, 'commands');
    const row = (await query(
      `UPDATE content_runs SET status='cancelled', finished_at=now()
        WHERE tenant_id=$1 AND id=$2 AND stream='command'
          AND status IN ('queued','fired') RETURNING id, status`,
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('command');
    return { ok: true, id: Number(row.id), status: row.status };
  }));

  // ---------- notifications (admin bell + #/notifications) ----------
  app.get('/notifications', A(async (req) => {
    const rows = (await query(
      `SELECT id, type, title, body, link, read_at, created_at FROM notifications
        WHERE tenant_id=$1 AND tenant_user_id=$2
        ORDER BY created_at DESC LIMIT 100`,
      [req.tenant.id, req.tenantUser.id])).rows;
    const attention = (await query(`SELECT
      (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
        WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.status='new'
          AND s.deleted_at IS NULL) AS new_inquiries,
      (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
        AND fulfillment_status='awaiting_payment') AS awaiting_payment,
      (SELECT count(*)::int FROM orbit_bookings WHERE tenant_id=$1
        AND status='confirmed' AND starts_at >= now()
        AND starts_at < now() + interval '48 hours') AS bookings_soon,
      (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1 AND status='new') AS new_leads,
      (SELECT count(*)::int FROM saas_tenant_referrals WHERE tenant_id=$1
        AND status='pending') AS pending_referrals`, [req.tenant.id])).rows[0];
    return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id) })),
      unread: rows.filter(r => !r.read_at).length, attention };
  }));
  app.post('/notifications/:id/read', A(async (req) => {
    const row = (await query(
      `UPDATE notifications SET read_at=now()
        WHERE tenant_id=$1 AND tenant_user_id=$2 AND id=$3 RETURNING id`,
      [req.tenant.id, req.tenantUser.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('notification');
    return { ok: true };
  }));
  app.post('/notifications/read-all', A(async (req) => {
    await query(
      `UPDATE notifications SET read_at=now()
        WHERE tenant_id=$1 AND tenant_user_id=$2 AND read_at IS NULL`,
      [req.tenant.id, req.tenantUser.id]);
    return { ok: true };
  }));

  // ---------- emails (admin #/emails) ----------
  app.get('/emails', A(async (req) => {
    gate(req, 'emails');
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const [overview, items, campaigns] = await Promise.all([
      query(`SELECT count(*)::int AS total,
               count(*) FILTER (WHERE status='sent')::int AS sent,
               count(*) FILTER (WHERE status='failed')::int AS failed,
               count(*) FILTER (WHERE status='skipped')::int AS skipped
             FROM outbound_emails WHERE tenant_id=$1
              AND created_at >= now() - ($2 || ' days')::interval`,
        [req.tenant.id, String(days)]),
      query(`SELECT id, campaign_id, to_addr, to_name, subject, status, error,
               last_event, sent_by, created_at, sent_at
             FROM outbound_emails WHERE tenant_id=$1
            ORDER BY created_at DESC LIMIT 200`, [req.tenant.id]),
      query(`SELECT id, name, subject, kind, status, recipients, created_by, created_at
             FROM email_campaigns WHERE tenant_id=$1
            ORDER BY created_at DESC LIMIT 100`, [req.tenant.id]),
    ]);
    const mailer = require('../../services/mailer');
    const st = await Promise.resolve().then(() => mailer.status()).catch(() => ({}));
    return { ok: true, days, overview: overview.rows[0],
      items: items.rows.map(r => ({ ...r, id: Number(r.id),
        campaign_id: r.campaign_id == null ? null : Number(r.campaign_id) })),
      campaigns: campaigns.rows.map(r => ({ ...r, id: Number(r.id) })),
      sender_ready: !!(st && st.configured),
      note_ar: st && st.configured ? null
        : 'إرسال البريد غير مهيأ من إدارة المنصة حاليًا؛ تُحفظ رسائلك هنا بحالة «تخطّي» ولا تصل عملاءك حتى يُفعَّل الإرسال.' };
  }));
  app.get('/emails/:id', A(async (req) => {
    gate(req, 'emails');
    const row = (await query(
      'SELECT * FROM outbound_emails WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('email');
    return { ok: true, item: { ...row, id: Number(row.id) } };
  }));
  // Compose to one of the tenant's own contacts, a segment, or all contacts.
  // Recipients are always drawn from the tenant's own leads/customers/
  // accounts — never an arbitrary list — so the panel cannot be a spam relay.
  app.post('/emails', A(async (req) => {
    gate(req, 'emails'); manager(req);
    const b = req.body || {};
    const subject = S.clean(b.subject, 200);
    const body = S.clean(b.body_text, 20000);
    if (!subject || !body) S.fail(400, 'subject and body_text are required');
    const kind = ['single', 'segment', 'all'].includes(b.kind) ? b.kind : 'single';
    let recipients = [];
    if (kind === 'single') {
      const to = S.clean(b.to_addr, 200);
      if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) S.fail(400, 'a valid to_addr is required');
      const known = (await query(
        `SELECT 1 FROM hub_leads WHERE tenant_id=$1 AND lower(email)=lower($2)
         UNION ALL SELECT 1 FROM customers WHERE tenant_id=$1 AND lower(email)=lower($2)
         UNION ALL SELECT 1 FROM orbit_clients WHERE tenant_id=$1 AND lower(email)=lower($2)
         LIMIT 1`, [req.tenant.id, to])).rows[0];
      if (!known && to.toLowerCase() !== String(req.tenantUser.email).toLowerCase()) {
        S.fail(400, 'recipient must be one of your own leads, customers or accounts',
          'recipient_not_yours');
      }
      recipients = [{ email: to, name: S.clean(b.to_name, 120) }];
    } else {
      const status = kind === 'segment' ? S.clean(b.segment_status, 40) : null;
      const rows = (await query(
        `SELECT DISTINCT ON (lower(email)) email, name FROM (
           SELECT email, name FROM hub_leads
            WHERE tenant_id=$1 AND email IS NOT NULL AND email <> ''
              AND email_opt_out_at IS NULL AND ($2::text IS NULL OR status=$2)
           UNION ALL
           SELECT email, name FROM customers
            WHERE tenant_id=$1 AND email IS NOT NULL AND email <> ''
           UNION ALL
           SELECT email, name FROM orbit_clients
            WHERE tenant_id=$1 AND email IS NOT NULL AND email <> ''
         ) c ORDER BY lower(email) LIMIT 500`,
        [req.tenant.id, status])).rows;
      recipients = rows;
    }
    if (!recipients.length) S.fail(400, 'no recipients in this audience', 'no_recipients');
    const mailer = require('../../services/mailer');
    const campaign = (await query(
      `INSERT INTO email_campaigns(tenant_id, name, subject, body_text, lang, kind,
         audience, status, recipients, created_by)
       VALUES ($1,$2,$3,$4,'ar',$5,$6,'sending',$7,$8) RETURNING id`,
      [req.tenant.id, S.clean(b.name, 160) || subject, subject, body, kind,
       { segment_status: b.segment_status || null }, recipients.length,
       `tenant:${req.tenantUser.email}`])).rows[0];
    let sent = 0;
    for (const r of recipients) {
      const res = await mailer.send({ to: r.email, subject, text: body,
        html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;line-height:1.8">` +
          body.split(/\n{2,}/).map(p => `<p>${p.replace(/&/g, '&amp;')
            .replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('') + '</div>',
        replyTo: (settingsOf(req).contact_email) || req.tenantUser.email })
        .catch(() => ({ ok: false }));
      const status = res && res.ok ? 'sent' : (res && res.skipped ? 'skipped' : 'failed');
      if (status === 'sent') sent++;
      await query(
        `INSERT INTO outbound_emails(tenant_id, campaign_id, to_addr, to_name, subject,
           body_text, lang, status, sent_by, sent_at)
         VALUES ($1,$2,$3,$4,$5,$6,'ar',$7,$8,$9)`,
        [req.tenant.id, campaign.id, r.email, r.name || null, subject, body, status,
         `tenant:${req.tenantUser.email}`, status === 'sent' ? new Date() : null]);
    }
    await query(
      `UPDATE email_campaigns SET status=$3, finished_at=now()
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, campaign.id, sent ? 'sent' : 'failed']);
    return { ok: true, campaign_id: Number(campaign.id),
      recipients: recipients.length, sent };
  }));

  // ---------- forms (admin #/forms) ----------
  const presentForm = (f, subs) => ({ id: Number(f.id),
    key: String(f.key).replace(/^t\d+-/, ''), name: f.name, lang: f.lang,
    fields: f.fields || [], settings: f.settings || {}, status: f.status,
    version: f.version, submissions: subs == null ? undefined : subs,
    created_at: f.created_at, updated_at: f.updated_at });
  app.get('/forms', A(async (req) => {
    gate(req, 'forms');
    const rows = (await query(
      `SELECT f.*, (SELECT count(*)::int FROM form_submissions s
                      WHERE s.form_id=f.id AND s.tenant_id=$1
                        AND s.deleted_at IS NULL) AS submissions
         FROM forms f WHERE f.tenant_id=$1 ORDER BY f.created_at DESC LIMIT 100`,
      [req.tenant.id])).rows;
    const inquiry = (await query(
      `SELECT count(*)::int AS n FROM form_submissions s JOIN forms f ON f.id=s.form_id
        WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.deleted_at IS NULL`,
      [req.tenant.id])).rows[0].n;
    return { ok: true, items: rows.map(f => presentForm(f, f.submissions)),
      inquiry_form: { key: 'orbit-inquiry', name: 'نموذج الاستفسار في صفحتك',
        submissions: inquiry,
        note_ar: 'نموذج صفحتك الأساسي؛ استفساراته تصل قسم الطلبات والاستفسارات.' } };
  }));
  app.put('/forms', A(async (req) => {
    gate(req, 'forms'); manager(req);
    const b = req.body || {};
    const name = S.clean(b.name, 160);
    if (!name) S.fail(400, 'name is required');
    const slug = S.clean(b.key, 60).toLowerCase().replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!slug) S.fail(400, 'an English key is required');
    const fields = (Array.isArray(b.fields) ? b.fields : []).slice(0, 30).map(f => ({
      key: S.clean(f && f.key, 60).toLowerCase().replace(/[^a-z0-9_]+/g, '_'),
      type: ['text', 'email', 'phone', 'textarea', 'select', 'number'].includes(f && f.type)
        ? f.type : 'text',
      label: S.clean(f && f.label, 120), required: !!(f && f.required),
      options: Array.isArray(f && f.options)
        ? f.options.slice(0, 20).map(o => S.clean(o && (o.label || o.value || o), 80)).filter(Boolean)
        : undefined,
    })).filter(f => f.key && f.label);
    if (!fields.length) S.fail(400, 'at least one field is required');
    const settings = { submit_label: S.clean(b.submit_label, 60) || 'إرسال',
      success_message: S.clean(b.success_message, 400) || 'وصلنا طلبك، شكرًا لك.',
      interest: S.clean(b.interest, 120) || name };
    const status = b.status === 'archived' ? 'archived' : 'active';
    const wantedId = b.id == null ? null : idOf(b.id);
    const key = `t${req.tenant.id}-${slug}`;
    let row;
    if (wantedId) {
      row = (await query(
        `UPDATE forms SET name=$3, fields=$4, settings=$5, status=$6,
           version=version+1, updated_at=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING *`,
        [req.tenant.id, wantedId, name, JSON.stringify(fields),
         JSON.stringify(settings), status])).rows[0];
      if (!row) notFound('form');
    } else {
      row = (await query(
        `INSERT INTO forms(tenant_id, key, name, lang, fields, settings, status, created_by)
         VALUES ($1,$2,$3,'ar',$4,$5,$6,$7)
         ON CONFLICT (key) DO UPDATE SET name=$3, fields=$4, settings=$5, status=$6,
           version=forms.version+1, updated_at=now()
           WHERE forms.tenant_id=$1
         RETURNING *`,
        [req.tenant.id, key, name, JSON.stringify(fields), JSON.stringify(settings),
         status, `tenant:${req.tenantUser.email}`])).rows[0];
      if (!row) S.fail(409, 'a form with this key already exists', 'slug_taken');
    }
    return { ok: true, item: presentForm(row) };
  }));
  app.get('/forms/:id/submissions', A(async (req) => {
    gate(req, 'forms');
    const form = (await query('SELECT * FROM forms WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!form) notFound('form');
    const rows = (await query(
      `SELECT id, ref_code, status, data, created_at FROM form_submissions
        WHERE tenant_id=$1 AND form_id=$2 AND deleted_at IS NULL
        ORDER BY created_at DESC LIMIT 200`, [req.tenant.id, form.id])).rows;
    return { ok: true, form: presentForm(form),
      items: rows.map(r => ({ ...r, id: Number(r.id) })) };
  }));
  app.post('/forms/:id/archive', A(async (req) => {
    gate(req, 'forms'); manager(req);
    const row = (await query(
      `UPDATE forms SET status='archived', updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING id`,
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('form');
    return { ok: true };
  }));

  // ---------- request / lead / customer detail (admin detail pages) ----------
  app.get('/requests/:id', A(async (req) => {
    const id = idOf(req.params.id);
    const sub = id && (await query(
      `SELECT s.id, s.ref_code, s.status, s.data, s.created_at, f.key AS form_key
         FROM form_submissions s JOIN forms f ON f.id=s.form_id
        WHERE s.tenant_id=$1 AND s.id=$2 AND s.deleted_at IS NULL`,
      [req.tenant.id, id])).rows[0];
    if (!sub) notFound('request');
    const [events, messages, order] = await Promise.all([
      query(`SELECT id, at, actor_label, kind, body FROM request_events
              WHERE submission_id=$1 ORDER BY at, id LIMIT 200`, [id]),
      query(`SELECT id, direction, from_addr, to_addr, subject, body_text, status, created_at
               FROM request_messages WHERE submission_id=$1 ORDER BY created_at, id LIMIT 100`, [id]),
      query(`SELECT submission_id AS id, kind, item_kind, fulfillment_status,
               subtotal::float AS subtotal, vat_amount::float AS vat_amount,
               total::float AS total, currency, paid_at, invoice_ref, requirements,
               delivery_note, delivery_url, created_at
              FROM orbit_orders WHERE tenant_id=$1 AND submission_id=$2`,
        [req.tenant.id, id]),
    ]);
    return { ok: true, item: { ...sub, id: Number(sub.id) },
      events: events.rows.map(r => ({ ...r, id: Number(r.id) })),
      messages: messages.rows.map(r => ({ ...r, id: Number(r.id) })),
      order: order.rows[0] ? { ...order.rows[0], id: Number(order.rows[0].id) } : null };
  }));
  app.post('/requests/:id/notes', A(async (req) => {
    const id = idOf(req.params.id);
    const sub = id && (await query(
      'SELECT id FROM form_submissions WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL',
      [req.tenant.id, id])).rows[0];
    if (!sub) notFound('request');
    const body = S.clean((req.body || {}).body, 4000);
    if (!body) S.fail(400, 'note body is required');
    const row = (await query(
      `INSERT INTO request_events(submission_id, actor_label, kind, body)
       VALUES ($1,$2,'note',$3) RETURNING id, at`,
      [id, `tenant:${req.tenantUser.email}`, body])).rows[0];
    return { ok: true, id: Number(row.id), at: row.at };
  }));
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
  app.get('/customers/:id', A(async (req) => {
    gate(req, 'customers');
    const id = idOf(req.params.id);
    const manual = id && (await query(
      'SELECT * FROM customers WHERE tenant_id=$1 AND id=$2', [req.tenant.id, id])).rows[0];
    const account = !manual && id && (await query(
      'SELECT id, email, name, phone, created_at FROM orbit_clients WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, id])).rows[0];
    if (!manual && !account) notFound('customer');
    const email = (manual || account).email;
    const orders = (await query(
      `SELECT o.submission_id AS id, s.ref_code, o.fulfillment_status,
         o.total::float AS total, o.currency, o.paid_at, o.created_at
       FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
      WHERE o.tenant_id=$1 AND (o.client_id=$2
         OR ($3::text IS NOT NULL AND lower(s.data->>'email')=lower($3)))
      ORDER BY o.created_at DESC LIMIT 100`,
      [req.tenant.id, account ? account.id : 0, email || null])).rows;
    const invoices = manual ? (await query(
      `SELECT id, ref, number, subtotal::float AS subtotal, vat_amount::float AS vat_amount,
         total::float AS total, currency, status, due_at, created_at
       FROM invoices WHERE tenant_id=$1 AND customer_id=$2 ORDER BY created_at DESC LIMIT 100`,
      [req.tenant.id, manual.id])).rows : [];
    return { ok: true,
      item: manual
        ? { id: Number(manual.id), kind: manual.kind, name: manual.name,
            company_name: manual.company_name, email: manual.email, phone: manual.phone,
            source: 'manual', created_at: manual.created_at }
        : { id: Number(account.id), name: account.name, email: account.email,
            phone: account.phone, source: 'account', created_at: account.created_at },
      orders: orders.map(r => ({ ...r, id: Number(r.id) })),
      invoices: invoices.map(r => ({ ...r, id: Number(r.id) })) };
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

  // ---------- split finance (admin invoices/payments/commissions/payouts) ----------
  app.get('/finance/invoices', A(async (req) => {
    gate(req, 'finance');
    const [orderInvoices, manual] = await Promise.all([
      query(`SELECT o.submission_id AS id, s.ref_code, o.invoice_ref,
               o.subtotal::float AS subtotal, o.vat_amount::float AS vat_amount,
               o.total::float AS total, o.currency, o.paid_at, o.invoice_issued_at,
               o.fulfillment_status, o.created_at, s.data->>'name' AS customer_name
             FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
            WHERE o.tenant_id=$1 ORDER BY o.created_at DESC LIMIT 300`, [req.tenant.id]),
      query(`SELECT i.id, i.ref, i.number, i.customer_id, c.name AS customer_name,
               i.subtotal::float AS subtotal, i.vat_amount::float AS vat_amount,
               i.total::float AS total, i.currency, i.status, i.issued_at, i.due_at,
               i.notes, i.created_at
             FROM invoices i JOIN customers c ON c.id=i.customer_id
            WHERE i.tenant_id=$1 ORDER BY i.created_at DESC LIMIT 300`, [req.tenant.id]),
    ]);
    const ledger = (await query(
      `SELECT id, ref, invoice_ref, amount::float AS amount, tax_amount::float AS tax_amount,
         method, status, paid_at, notes, created_at
       FROM payment_records WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 300`,
      [req.tenant.id])).rows;
    return { ok: true, ledger: ledger.map(r => ({ ...r, id: Number(r.id) })),
      order_invoices: orderInvoices.rows.map(r => ({ ...r, id: Number(r.id) })),
      manual_invoices: manual.rows.map(r => ({ ...r, id: Number(r.id),
        customer_id: Number(r.customer_id) })) };
  }));
  app.get('/finance/invoices/:id', A(async (req) => {
    gate(req, 'finance');
    const id = idOf(req.params.id);
    const manual = id && (await query(
      `SELECT i.*, c.name AS customer_name FROM invoices i
         JOIN customers c ON c.id=i.customer_id
        WHERE i.tenant_id=$1 AND i.id=$2`, [req.tenant.id, id])).rows[0];
    if (manual) {
      const pays = (await query(
        `SELECT id, ref, amount::float AS amount, method, status, paid_at, notes, created_at
           FROM payment_records WHERE tenant_id=$1 AND invoice_id=$2
          ORDER BY created_at DESC`, [req.tenant.id, manual.id])).rows;
      const collected = pays.filter(x => x.status === 'confirmed')
        .reduce((a, x) => a + x.amount, 0);
      return { ok: true, kind: 'manual', payments: pays.map(x => ({ ...x, id: Number(x.id) })),
        collected, outstanding: Math.max(0, Number(manual.total) - collected),
        item: { id: Number(manual.id),
      ref: manual.ref, number: manual.number, customer_name: manual.customer_name,
      subtotal: Number(manual.subtotal), vat_amount: Number(manual.vat_amount),
      total: Number(manual.total), currency: manual.currency, status: manual.status,
      issued_at: manual.issued_at, due_at: manual.due_at, notes: manual.notes,
      created_at: manual.created_at } }; }
    const order = id && (await query(
      `SELECT o.submission_id AS id, s.ref_code, o.invoice_ref,
         o.subtotal::float AS subtotal, o.vat_amount::float AS vat_amount,
         o.total::float AS total, o.currency, o.paid_at, o.invoice_issued_at,
         o.fulfillment_status, o.created_at, s.data->>'name' AS customer_name,
         s.data->>'email' AS customer_email
       FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
      WHERE o.tenant_id=$1 AND o.submission_id=$2`, [req.tenant.id, id])).rows[0];
    if (!order) notFound('invoice');
    return { ok: true, kind: 'order', item: { ...order, id: Number(order.id) } };
  }));
  app.get('/finance/payments', A(async (req) => {
    gate(req, 'finance');
    const rows = (await query(
      `SELECT p.id, p.submission_id, p.mode, p.charge_id, p.status,
         p.amount::float AS amount, p.currency, p.created_at, s.ref_code,
         s.data->>'name' AS customer_name
       FROM orbit_order_payments p
       JOIN orbit_orders o ON o.submission_id=p.submission_id
       JOIN form_submissions s ON s.id=o.submission_id
      WHERE o.tenant_id=$1 ORDER BY p.created_at DESC LIMIT 300`, [req.tenant.id])).rows;
    return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id),
      submission_id: Number(r.submission_id) })) };
  }));
  app.get('/finance/payments/:id', A(async (req) => {
    gate(req, 'finance');
    const row = (await query(
      `SELECT p.id, p.submission_id, p.mode, p.charge_id, p.status,
         p.amount::float AS amount, p.currency, p.created_at, s.ref_code,
         s.data->>'name' AS customer_name, s.data->>'email' AS customer_email,
         o.fulfillment_status, o.paid_at
       FROM orbit_order_payments p
       JOIN orbit_orders o ON o.submission_id=p.submission_id
       JOIN form_submissions s ON s.id=o.submission_id
      WHERE o.tenant_id=$1 AND p.id=$2`,
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('payment');
    return { ok: true, item: { ...row, id: Number(row.id),
      submission_id: Number(row.submission_id) } };
  }));
  app.get('/finance/commissions', A(async (req) => {
    gate(req, 'affiliate');
    const rows = (await referralRows(req.tenant.id)).rows;
    return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id),
      profile_id: Number(r.profile_id) })),
      totals: { pending: rows.filter(r => r.status === 'pending')
          .reduce((a, r) => a + r.commission_amount, 0),
        approved: rows.filter(r => r.status === 'approved')
          .reduce((a, r) => a + r.commission_amount, 0),
        paid: rows.filter(r => r.status === 'paid')
          .reduce((a, r) => a + r.commission_amount, 0) } };
  }));
  app.get('/finance/commissions/:id', A(async (req) => {
    gate(req, 'affiliate');
    const rows = (await referralRows(req.tenant.id)).rows;
    const row = rows.find(r => Number(r.id) === idOf(req.params.id));
    if (!row) notFound('commission');
    return { ok: true, item: { ...row, id: Number(row.id),
      profile_id: Number(row.profile_id) } };
  }));
  app.get('/finance/payouts', A(async (req) => {
    gate(req, 'affiliate');
    const rows = (await query(
      `SELECT p.id AS profile_id, p.display_name AS partner_name, p.status,
         coalesce(sum(r.commission_amount) FILTER (WHERE r.status='approved'),0)::float AS approved_due,
         coalesce(sum(r.commission_amount) FILTER (WHERE r.status='pending'),0)::float AS pending,
         coalesce(sum(r.commission_amount) FILTER (WHERE r.status='paid'),0)::float AS paid_total,
         count(r.id) FILTER (WHERE r.status='approved')::int AS approved_count
       FROM affiliate_profiles p
       LEFT JOIN saas_tenant_referrals r ON r.profile_id=p.id AND r.tenant_id=$1
      WHERE p.tenant_id=$1 GROUP BY p.id ORDER BY approved_due DESC LIMIT 200`,
      [req.tenant.id])).rows;
    const minPayout = Number((settingsOf(req).affiliate || {}).min_payout || 100);
    return { ok: true, min_payout: minPayout,
      items: rows.map(r => ({ ...r, profile_id: Number(r.profile_id),
        ready: r.approved_due >= minPayout && r.approved_due > 0 })) };
  }));
  app.post('/finance/payouts/:profileId/pay', A(async (req) => {
    gate(req, 'affiliate'); manager(req);
    const profile = (await query(
      'SELECT id FROM affiliate_profiles WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.profileId) || 0])).rows[0];
    if (!profile) notFound('partner');
    const row = (await query(
      `UPDATE saas_tenant_referrals SET status='paid', updated_at=now()
        WHERE tenant_id=$1 AND profile_id=$2 AND status='approved'
        RETURNING commission_amount`,
      [req.tenant.id, profile.id])).rows;
    return { ok: true, paid_count: row.length,
      paid_total: row.reduce((a, r) => a + Number(r.commission_amount), 0),
      note_ar: 'سُجلت العمولات المعتمدة مدفوعة في لوحتك؛ تحويل المبلغ للمسوق يتم منك مباشرة.' };
  }));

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
  app.put('/social/buffer', A(async (req) => {
    gate(req, 'social'); manager(req);
    const b = req.body || {};
    const buffer = { account_id: S.clean(b.account_id, 120) || '',
      channels: (Array.isArray(b.channels) ? b.channels : []).slice(0, 12)
        .map(c => ({ platform: S.clean(c && c.platform, 40),
          channel_id: S.clean(c && c.channel_id, 120) }))
        .filter(c => c.platform && c.channel_id) };
    await saveSettings(req, { buffer });
    return { ok: true, buffer,
      note_ar: 'حُفظت بيانات قنوات Buffer لمنشأتك؛ النشر التلقائي عبر Buffer لا يعمل حتى يربط مفتاح حسابك من إدارة المنصة.' };
  }));

  // ---------- integrations: webhooks + pixels (admin settings/integrations) ----------
  app.get('/integrations', A(async (req) => {
    gate(req, 'integrations');
    const hooks = (await query(
      `SELECT id, name, url, events, active, created_at FROM webhook_endpoints
        WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 50`, [req.tenant.id])).rows;
    const s = settingsOf(req);
    return { ok: true,
      webhooks: hooks.map(r => ({ ...r, id: Number(r.id) })),
      pixels: s.pixels || { ga4: '', gtm: '', meta: '', tiktok: '', snapchat: '', x: '', linkedin: '' },
      buffer: s.buffer || { account_id: '', channels: [] },
      tracking: s.tracking || { attribution_days: 90 } };
  }));
  app.put('/integrations/webhooks', A(async (req) => {
    gate(req, 'integrations'); manager(req);
    const b = req.body || {};
    const name = S.clean(b.name, 120);
    const url = httpsUrl(b.url, 500);
    if (!name || !url) S.fail(400, 'name and an https url are required');
    const events = (Array.isArray(b.events) ? b.events : [])
      .map(e => S.clean(e, 60)).filter(Boolean).slice(0, 20);
    if (!events.length) S.fail(400, 'at least one event is required');
    const wantedId = b.id == null ? null : idOf(b.id);
    if (wantedId) {
      const row = (await query(
        `UPDATE webhook_endpoints SET name=$3, url=$4, events=$5, active=$6, updated_at=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING id, name, url, events, active`,
        [req.tenant.id, wantedId, name, url, events, b.active !== false])).rows[0];
      if (!row) notFound('webhook');
      return { ok: true, item: { ...row, id: Number(row.id) } };
    }
    const secret = 'whsec_' + crypto.randomBytes(18).toString('hex');
    const row = (await query(
      `INSERT INTO webhook_endpoints(tenant_id, name, url, secret, events, active, created_by)
       VALUES ($1,$2,$3,$4,$5,true,$6) RETURNING id, name, url, events, active`,
      [req.tenant.id, name, url, secret, events, `tenant:${req.tenantUser.email}`])).rows[0];
    return { ok: true, item: { ...row, id: Number(row.id) }, secret,
      note_ar: 'هذا هو مفتاح التوقيع؛ يظهر مرة واحدة فقط، احفظه عندك.' };
  }));
  app.delete('/integrations/webhooks/:id', A(async (req) => {
    gate(req, 'integrations'); manager(req);
    const row = (await query(
      'DELETE FROM webhook_endpoints WHERE tenant_id=$1 AND id=$2 RETURNING id',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('webhook');
    return { ok: true };
  }));
  app.get('/integrations/webhooks/:id/deliveries', A(async (req) => {
    gate(req, 'integrations');
    const hook = (await query(
      'SELECT id FROM webhook_endpoints WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!hook) notFound('webhook');
    const rows = (await query(
      `SELECT id, event_type, status, attempts, response_code, last_error, sent_at
         FROM webhook_deliveries WHERE endpoint_id=$1
        ORDER BY id DESC LIMIT 50`, [hook.id])).rows;
    return { ok: true, items: rows.map(r => ({ ...r, id: Number(r.id) })) };
  }));
  app.put('/integrations/pixels', A(async (req) => {
    gate(req, 'integrations'); manager(req);
    const b = req.body || {};
    const pixels = {};
    for (const k of ['ga4', 'gtm', 'meta', 'tiktok', 'snapchat', 'x', 'linkedin']) {
      pixels[k] = S.clean(b[k], 80) || '';
    }
    const tracking = { attribution_days: Math.min(365,
      Math.max(1, parseInt(b.attribution_days, 10) || 90)) };
    await saveSettings(req, { pixels, tracking });
    return { ok: true, pixels, tracking };
  }));

  // ---------- grouped settings (admin settings side menu, tenant scope) ----------
  app.get('/settings/grouped', A(async (req) => {
    const s = settingsOf(req);
    return { ok: true, settings: {
      identity: { contact_email: s.contact_email || '', contact_phone: s.contact_phone || '',
        tagline_ar: s.tagline_ar || '', city: s.city || '', address: s.address || '' },
      notifications: s.notifications || { new_order: true, new_inquiry: true,
        new_booking: true, daily_summary: false, notify_email: '' },
      email: s.email || { sender_name: '', reply_to: '' },
      leads: s.leads || { dedupe_days: 30, auto_reply: false },
      tracking: s.tracking || { attribution_days: 90 },
      pixels: s.pixels || {},
      buffer: s.buffer || { account_id: '', channels: [] },
      seo: s.seo || { title_ar: '', title_en: '', description_ar: '',
        description_en: '', keywords: '', og_image: '' },
      activity: s.activity || { type: 'general', modules_order: '' },
      security: s.security || { session_hours: 24, lock_after: 5 },
      knowledge: s.knowledge || { facts: '', faq: '' },
      commission_rules: s.commission_rules || { rate: 10, type: 'percent',
        fixed_amount: 0, scope: 'all', first_payment_only: false,
        min_payment: 0, holding_days: 0, approval: 'manual', public_note: '' },
      finance_rules: s.finance_rules || { min_net_payment: 0,
        default_currency: 'SAR', four_eyes: false },
      tracking_policy: s.tracking_policy || { session_minutes: 30,
        suspicious_per_hour: 60, cookie_days: 90, first_touch: true },
    } };
  }));
  app.put('/settings/grouped', A(async (req) => {
    manager(req);
    const b = req.body || {};
    const patch = {};
    if (b.identity) {
      patch.contact_email = S.clean(b.identity.contact_email, 200) || '';
      patch.contact_phone = S.clean(b.identity.contact_phone, 40) || '';
      patch.tagline_ar = S.clean(b.identity.tagline_ar, 300) || '';
      patch.city = S.clean(b.identity.city, 80) || '';
      patch.address = S.clean(b.identity.address, 300) || '';
    }
    if (b.notifications) patch.notifications = {
      new_order: b.notifications.new_order !== false,
      new_inquiry: b.notifications.new_inquiry !== false,
      new_booking: b.notifications.new_booking !== false,
      daily_summary: !!b.notifications.daily_summary,
      notify_email: S.clean(b.notifications.notify_email, 200) || '' };
    if (b.email) patch.email = {
      sender_name: S.clean(b.email.sender_name, 120) || '',
      reply_to: S.clean(b.email.reply_to, 200) || '' };
    if (b.leads) patch.leads = {
      dedupe_days: Math.min(365, Math.max(0, parseInt(b.leads.dedupe_days, 10) || 30)),
      auto_reply: !!b.leads.auto_reply };
    if (b.tracking) patch.tracking = { attribution_days: Math.min(365,
      Math.max(1, parseInt(b.tracking.attribution_days, 10) || 90)) };
    if (b.seo) patch.seo = {
      title_ar: S.clean(b.seo.title_ar, 160) || '', title_en: S.clean(b.seo.title_en, 160) || '',
      description_ar: S.clean(b.seo.description_ar, 400) || '',
      description_en: S.clean(b.seo.description_en, 400) || '',
      keywords: S.clean(b.seo.keywords, 400) || '',
      og_image: S.clean(b.seo.og_image, 600) || '' };
    if (b.activity) patch.activity = {
      type: ['general', 'services', 'store', 'clinic', 'subscriptions'].includes(b.activity.type)
        ? b.activity.type : 'general',
      modules_order: S.clean(b.activity.modules_order, 400) || '' };
    if (b.security) patch.security = {
      session_hours: Math.min(720, Math.max(1, parseInt(b.security.session_hours, 10) || 24)),
      lock_after: Math.min(20, Math.max(3, parseInt(b.security.lock_after, 10) || 5)) };
    if (b.knowledge) patch.knowledge = {
      facts: S.clean(b.knowledge.facts, 20000) || '',
      faq: S.clean(b.knowledge.faq, 20000) || '' };
    if (b.commission_rules) patch.commission_rules = {
      rate: Math.min(100, Math.max(0, Number(b.commission_rules.rate) || 0)),
      type: b.commission_rules.type === 'fixed' ? 'fixed' : 'percent',
      fixed_amount: Math.max(0, Number(b.commission_rules.fixed_amount) || 0),
      scope: S.clean(b.commission_rules.scope, 80) || 'all',
      first_payment_only: !!b.commission_rules.first_payment_only,
      min_payment: Math.max(0, Number(b.commission_rules.min_payment) || 0),
      holding_days: Math.min(365, Math.max(0, parseInt(b.commission_rules.holding_days, 10) || 0)),
      approval: b.commission_rules.approval === 'auto' ? 'auto' : 'manual',
      public_note: S.clean(b.commission_rules.public_note, 600) || '' };
    if (b.finance_rules) patch.finance_rules = {
      min_net_payment: Math.max(0, Number(b.finance_rules.min_net_payment) || 0),
      default_currency: S.clean(b.finance_rules.default_currency, 8) || 'SAR',
      four_eyes: !!b.finance_rules.four_eyes };
    if (b.tracking_policy) patch.tracking_policy = {
      session_minutes: Math.min(1440, Math.max(5, parseInt(b.tracking_policy.session_minutes, 10) || 30)),
      suspicious_per_hour: Math.min(10000, Math.max(1, parseInt(b.tracking_policy.suspicious_per_hour, 10) || 60)),
      cookie_days: Math.min(730, Math.max(1, parseInt(b.tracking_policy.cookie_days, 10) || 90)),
      first_touch: b.tracking_policy.first_touch !== false };
    await saveSettings(req, patch);
    return { ok: true };
  }));

  // ---------- account & sessions (admin #/account) ----------
  app.get('/account', A(async (req) => {
    const sessions = (await query(
      `SELECT left(token_hash, 12) AS id, created_at, last_seen_at, expires_at
         FROM saas_tenant_sessions
        WHERE tenant_user_id=$1 AND expires_at > now()
        ORDER BY last_seen_at DESC LIMIT 20`, [req.tenantUser.id])).rows;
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

  // ---------- page health (admin health, adapted to the tenant page) ----------
  app.get('/health', A(async (req) => {
    const fresh = await S.tenantById(req.tenant.id);
    const counts = (await query(`SELECT
      (SELECT count(*)::int FROM orbit_products WHERE tenant_id=$1 AND status='published') AS published_items,
      (SELECT count(*)::int FROM content_items WHERE tenant_id=$1 AND status='published') AS published_content,
      (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
        AND fulfillment_status='awaiting_payment') AS awaiting_payment`,
      [req.tenant.id])).rows[0];
    const checks = [
      { key: 'page', label_ar: 'صفحة منشأتك منشورة',
        ok: ['trial', 'active', 'past_due'].includes(fresh.status),
        detail_ar: fresh.status === 'suspended'
          ? 'موقوفة بسبب فاتورة اشتراك غير مدفوعة' : 'تعمل على رابط اسم المستخدم' },
      { key: 'domain', label_ar: 'الدومين الخاص',
        ok: fresh.domain_status === 'verified',
        detail_ar: fresh.custom_domain
          ? `${fresh.custom_domain} — ${fresh.domain_status}` : 'غير مربوط؛ صفحتك على رابط المنصة' },
      { key: 'payments', label_ar: 'دفع المتجر (Tap الخاص بك)',
        ok: !!fresh.tap_enabled,
        detail_ar: fresh.tap_enabled ? `مفعّل (${fresh.tap_mode})` : 'غير مفعّل؛ طلباتك تُحفظ بانتظار الدفع' },
      { key: 'catalogue', label_ar: 'عناصر منشورة للعملاء',
        ok: counts.published_items > 0,
        detail_ar: `${counts.published_items} عنصر منشور` },
      { key: 'billing', label_ar: 'اشتراكك في المنصة',
        ok: fresh.status !== 'suspended', detail_ar: `الحالة: ${fresh.status}` },
    ];
    return { ok: true, checks, counts, tenant: S.presentTenant(fresh) };
  }));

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
  // Request workflow: reply to the customer by email, kept in the thread.
  app.post('/requests/:id/reply', A(async (req) => {
    const id = idOf(req.params.id);
    const sub = id && (await query(
      `SELECT id, ref_code, data FROM form_submissions
        WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL`,
      [req.tenant.id, id])).rows[0];
    if (!sub) notFound('request');
    const body = S.clean((req.body || {}).body, 8000);
    if (!body) S.fail(400, 'reply body is required');
    const to = sub.data && sub.data.email;
    if (!to) S.fail(400, 'this request has no customer email', 'no_email');
    const subject = S.clean((req.body || {}).subject, 200)
      || `رد على طلبك ${sub.ref_code || ''} — ${req.tenant.name}`;
    const mailer = require('../../services/mailer');
    const res = await mailer.send({ to, subject, text: body,
      replyTo: settingsOf(req).contact_email || req.tenantUser.email })
      .catch(() => ({ ok: false }));
    const status = res && res.ok ? 'sent' : 'failed';
    const row = (await query(
      `INSERT INTO request_messages(submission_id, direction, to_addr, subject,
         body_text, status, sent_by)
       VALUES ($1,'out',$2,$3,$4,$5,$6) RETURNING id, status, created_at`,
      [id, to, subject, body, status, `tenant:${req.tenantUser.email}`])).rows[0];
    await query(
      `INSERT INTO request_events(submission_id, actor_label, kind, body)
       VALUES ($1,$2,'email_out',$3)`,
      [id, `tenant:${req.tenantUser.email}`, subject]);
    await query(
      `UPDATE form_submissions SET status='waiting_customer', updated_at=now()
        WHERE tenant_id=$1 AND id=$2 AND status IN ('new','in_progress')`,
      [req.tenant.id, id]);
    return { ok: true, id: Number(row.id), status: row.status,
      note_ar: status === 'sent' ? null
        : 'حُفظ الرد في المحادثة لكن إرسال البريد غير مهيأ من إدارة المنصة بعد.' };
  }));
  // Invoice workflow: record an instalment; status follows the collected
  // total (issued -> partially_paid -> paid), void stays terminal.
  app.post('/finance/invoices/:id/payments', A(async (req) => {
    gate(req, 'finance'); manager(req);
    const inv = (await query(
      'SELECT * FROM invoices WHERE tenant_id=$1 AND id=$2',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!inv) notFound('invoice');
    if (inv.status === 'void') S.fail(409, 'a void invoice takes no payments', 'bad_transition');
    if (inv.status === 'paid') S.fail(409, 'invoice is already paid', 'bad_transition');
    const amount = S.money((req.body || {}).amount);
    if (!(amount > 0)) S.fail(400, 'amount must be above zero');
    const method = ['bank_transfer', 'card', 'payment_gateway', 'other']
      .includes((req.body || {}).method) ? req.body.method : 'bank_transfer';
    return tx(async (db) => {
      const ref = 'PAY-' + crypto.randomBytes(3).toString('hex').toUpperCase();
      const pay = (await db.query(
        `INSERT INTO payment_records(tenant_id, ref, customer_id, invoice_id, invoice_ref,
           provider, amount, tax_amount, eligible_net_amount, currency, method,
           paid_at, status, recorded_by, notes)
         VALUES ($1,$2,$3,$4,$5,'manual',$6,0,$6,'SAR',$7,CURRENT_DATE,'confirmed',$8,$9)
         RETURNING id`,
        [req.tenant.id, ref, inv.customer_id, inv.id, inv.ref, amount, method,
         `tenant:${req.tenantUser.email}`, S.clean((req.body || {}).notes, 500)])).rows[0];
      const collected = Number((await db.query(
        `SELECT coalesce(sum(amount),0)::float AS s FROM payment_records
          WHERE tenant_id=$1 AND invoice_id=$2 AND status='confirmed'`,
        [req.tenant.id, inv.id])).rows[0].s);
      const status = collected >= Number(inv.total) ? 'paid' : 'partially_paid';
      await db.query('UPDATE invoices SET status=$3, updated_at=now() WHERE tenant_id=$1 AND id=$2',
        [req.tenant.id, inv.id, status]);
      return { ok: true, payment_id: Number(pay.id), collected, status };
    });
  }));

}

module.exports = { mount };
