'use strict';
/* Leads panel parity (2026-12-29): the tenant leads pipeline is the
 * super-admin CRM (modules/leads/service + customers/service), tenant-
 * scoped. Same shapes under /api/app/leads* and /api/app/customers/:id:
 * board with the seven stages and drag moves, list with status chips,
 * search and filters, funnel metrics, manual create with duplicate
 * warning, rich detail (stage stepper, next step, contact log,
 * reminders, timeline/requests/messages/visits/log/opportunities tabs,
 * drafts, edit, management, duplicate merge, note, archive, delete),
 * convert to customer + opportunity, and the linked customer detail.
 *
 * Isolation: every query carries tenant_id; a foreign id answers 404
 * (merge into a foreign lead too). Assignment points at the tenant's
 * own team (assigned_tenant_user_id, migration 076), never at a
 * platform hub user. The customers module gates the surface: locked
 * modules stay visible with an upgrade path and the API refuses with
 * 403 upgrade_required. Delete/trash/restore are owner-admin, exactly
 * like admin settings.manage; every tenant user works leads otherwise.
 *
 * Named super-admin exclusions: platform affiliate referral lock and
 * typed referral codes (a tenant partner code lives in
 * saas_tenant_referrals), landing-page attribution, lead intake
 * settings, and the platform WhatsApp reference generator (lookup is
 * tenant-scoped; no tenant click endpoint exists yet). Reminder and
 * stale notices are delivered to the tenant by the notifications
 * module (bell + email, 'skipped' recorded when mail is unconfigured);
 * nothing here claims a send that did not happen. */
const { query, tx } = require('../../db/pool');
const S = require('./service');
const LD = require('../leads/service');
const RQP = require('./requests-panel');
const { FORMATS } = require('../../core/schema');

const STATUSES = LD.STATUSES;
const SOURCES = LD.SOURCES;
const PRIORITIES = LD.PRIORITIES;
const OPEN = LD.OPEN;
const OPEN_SQL = `('new','contacted','qualified','proposal','negotiation')`;
const PIPELINE = LD.PIPELINE;
const BOARD_STAGES = LD.BOARD_STAGES;
const SRC_AR = { form: 'نموذج', whatsapp: 'واتساب', phone: 'اتصال', email: 'بريد', manual: 'يدوي', referral: 'إحالة', event: 'فعالية', mcp: 'وكيل ذكاء اصطناعي' };
const cleanText = LD.cleanText;
const normPhone = LD.normPhone;
const moneyOrNull = LD.moneyOrNull;
const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
const gate = (req) => S.assertModule(req.ent, 'customers');
const isManager = (req) => ['owner', 'admin'].includes(req.tenantUser.role);
const manager = (req) => {
  if (!isManager(req)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};
const actorOf = (req) => `tenant:${req.tenantUser.email}`;
const audit = (db, req, action, detail) =>
  S.auditSaas(db, actorOf(req), req.tenant.id, action, detail);
const activity = (db, leadId, actorLabel, kind, body, data = {}) =>
  LD.activity(db, leadId, actorLabel, kind, body, data);

/* Tenant-scoped twin of the admin SELECT: affiliate/customer only join
 * inside the same tenant; the assignee is a tenant team member. */
const SELECT = `SELECT l.*, NULL::text AS page_slug, ap.display_name AS affiliate_name,
    r.id AS referral_id, r.status AS referral_status,
    tu.email AS assigned_email, tu.name AS assigned_name,
    (SELECT min(rm.due_at) FROM lead_reminders rm
      WHERE rm.lead_id=l.id AND rm.done_at IS NULL) AS next_reminder_at,
    cu.name AS customer_name, cu.status AS customer_status,
    cu.deleted_at AS customer_deleted_at
  FROM hub_leads l
  LEFT JOIN affiliate_profiles ap
    ON ap.id=l.affiliate_profile_id AND ap.tenant_id=l.tenant_id
  LEFT JOIN referrals r ON r.lead_id=l.id
  LEFT JOIN saas_tenant_users tu
    ON tu.id=l.assigned_tenant_user_id AND tu.tenant_id=l.tenant_id
  LEFT JOIN customers cu ON cu.id=l.customer_id AND cu.tenant_id=l.tenant_id`;

function present(l) {
  const base = LD.presentLead(l);
  // Admin present() reads the platform assignee/landing page; re-point
  // both at the tenant's own people and hide platform attribution.
  base.assigned_to = l.assigned_tenant_user_id
    ? Number(l.assigned_tenant_user_id) : null;
  base.page_id = null;
  base.page_slug = null;
  base.campaign_id = null;
  base.link_id = null;
  base.attribution_id = null;
  base.entered_code = null;
  base.entered_code_result = null;
  if (!l.affiliate_name) {
    base.affiliate_profile_id = null;
    base.referral_id = null;
    base.referral_status = null;
  }
  if (!l.customer_name && !l.customer_status) {
    base.customer_id = l.customer_id && l.customer_deleted_at
      ? base.customer_id : null;
    base.customer_name = null;
    base.customer_status = null;
  }
  return base;
}

/* Same filter vocabulary as the admin list (priority/followup/status/
 * source/assigned/affiliate/form/code/service/from/to/q), tenant-scoped.
 * Page/code filters are platform attribution and match nothing here. */
function filters(req, f = {}) {
  const args = [req.tenant.id];
  const where = ['l.tenant_id=$1', f.deleted === '1' ? 'l.deleted_at IS NOT NULL'
    : f.archived === '1'
      ? 'l.deleted_at IS NULL AND l.merged_into_id IS NULL AND l.archived_at IS NOT NULL'
      : 'l.deleted_at IS NULL AND l.merged_into_id IS NULL AND l.archived_at IS NULL'];
  const push = (v) => { args.push(v); return args.length; };
  if (f.priority && PRIORITIES.includes(f.priority)) {
    where.push(`l.priority=$${push(f.priority)}`);
  }
  if (f.followup === 'due') {
    where.push(`l.status IN ${OPEN_SQL} AND l.next_follow_up_at IS NOT NULL AND l.next_follow_up_at <= now()`);
  } else if (f.followup === 'stale') {
    where.push(`l.status IN ${OPEN_SQL} AND ((l.next_follow_up_at IS NOT NULL AND l.next_follow_up_at <= now()) OR l.updated_at < now() - interval '7 days')`);
  }
  if (f.status && STATUSES.includes(f.status)) {
    where.push(`l.status=$${push(f.status)}`);
  } else if (f.status === 'open') where.push(`l.status IN ${OPEN_SQL}`);
  else where.push(`l.status <> 'spam'`);
  if (f.source && SOURCES.includes(f.source)) {
    where.push(`l.source=$${push(f.source)}`);
  }
  if (f.assigned === 'me') {
    where.push(`l.assigned_tenant_user_id=$${push(req.tenantUser.id)}`);
  } else if (f.assigned === 'none') {
    where.push('l.assigned_tenant_user_id IS NULL');
  } else if (f.assigned != null && /^\d+$/.test(String(f.assigned))) {
    where.push(`l.assigned_tenant_user_id=$${push(Number(f.assigned))}`);
  }
  if (f.affiliate === 'yes') where.push('l.affiliate_profile_id IS NOT NULL');
  if (f.form && /^[a-z0-9-]{1,60}$/.test(String(f.form))) {
    where.push(`EXISTS (SELECT 1 FROM form_submissions fs JOIN forms ff ON ff.id=fs.form_id
      WHERE fs.lead_id=l.id AND fs.tenant_id=l.tenant_id AND fs.deleted_at IS NULL
        AND ff.key=$${push(String(f.form))})`);
  }
  if (f.service && /^[a-z0-9_-]{1,40}$/.test(String(f.service))) {
    where.push(`EXISTS (SELECT 1 FROM form_submissions fs
      WHERE fs.lead_id=l.id AND fs.tenant_id=l.tenant_id AND fs.deleted_at IS NULL
        AND fs.data->>'service'=$${push(String(f.service))})`);
  }
  if (f.from && !isNaN(Date.parse(f.from))) {
    where.push(`l.created_at >= $${push(f.from)}::timestamptz`);
  }
  if (f.to && !isNaN(Date.parse(f.to))) {
    where.push(`l.created_at < $${push(f.to)}::timestamptz + interval '1 day'`);
  }
  if (f.q) {
    const i = push(`%${String(f.q).slice(0, 80)}%`);
    where.push(`(l.name ILIKE $${i} OR l.email ILIKE $${i} OR l.phone ILIKE $${i}
      OR l.company ILIKE $${i} OR l.ref_code ILIKE $${i})`);
  }
  return { args, where: 'WHERE ' + where.join(' AND ') };
}

async function list(req, f = {}) {
  gate(req);
  if (f.deleted === '1') manager(req); // the trash is owner-admin
  const { args, where } = filters(req, f);
  const limit = Math.min(Math.max(parseInt(f.limit, 10) || 50, 1), 200);
  const offset = Math.max(parseInt(f.offset, 10) || 0, 0);
  const total = Number((await query(
    `SELECT count(*) FROM hub_leads l ${where}`, args)).rows[0].count);
  const sel = f.form && /^[a-z0-9-]{1,60}$/.test(String(f.form))
    ? SELECT.replace('SELECT l.*,', 'SELECT l.*, la.data AS answers, la.form_key,')
      .replace('FROM hub_leads l', `FROM hub_leads l LEFT JOIN LATERAL (
        SELECT fs.data, ff.key AS form_key FROM form_submissions fs
        JOIN forms ff ON ff.id=fs.form_id
        WHERE fs.lead_id=l.id AND fs.tenant_id=l.tenant_id AND fs.deleted_at IS NULL
        ORDER BY fs.created_at DESC LIMIT 1) la ON true`)
    : SELECT;
  const order = f.sort === 'priority'
    ? `CASE l.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, l.created_at DESC`
    : 'l.created_at DESC';
  const { rows } = await query(
    `${sel} ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, args);
  const counts = (await query(
    `SELECT status, count(*)::int AS n FROM hub_leads
      WHERE tenant_id=$1 AND deleted_at IS NULL AND merged_into_id IS NULL
        AND archived_at IS NULL GROUP BY status`, [req.tenant.id])).rows;
  const archivedCount = Number((await query(
    `SELECT count(*)::int AS n FROM hub_leads
      WHERE tenant_id=$1 AND deleted_at IS NULL AND merged_into_id IS NULL
        AND archived_at IS NOT NULL`, [req.tenant.id])).rows[0].n);
  return { ok: true, items: rows.map(present), total,
    archived_count: archivedCount,
    counts: { ...Object.fromEntries(counts.map((c) => [c.status, c.n])),
      archived: archivedCount } };
}

async function row(db, req, ref, { allowDeleted = false } = {}) {
  const l = (await db.query(
    `${SELECT} WHERE l.tenant_id=$1 AND (l.id::text=$2 OR l.ref_code=upper($2))`,
    [req.tenant.id, String(ref)])).rows[0];
  if (!l || ((l.deleted_at || l.merged_into_id) && !allowDeleted)) {
    notFound('lead');
  }
  return l;
}

async function get(req, ref) {
  gate(req);
  const l = await row({ query }, req, ref, { allowDeleted: isManager(req) });
  const tid = req.tenant.id;
  const acts = (await query(
    'SELECT * FROM lead_activities WHERE lead_id=$1 ORDER BY at, id',
    [l.id])).rows;
  const subs = (await query(
    `SELECT s.id, s.created_at, s.data, s.consent, f.key AS form_key,
       f.name AS form_name FROM form_submissions s JOIN forms f ON f.id=s.form_id
      WHERE s.lead_id=$1 AND s.tenant_id=$2 AND s.deleted_at IS NULL
      ORDER BY s.created_at`, [l.id, tid])).rows;
  const refs = (await query(
    `SELECT code, channel, created_at, linked_by, linked_at
       FROM interaction_refs WHERE lead_id=$1 AND tenant_id=$2`,
    [l.id, tid])).rows;
  const referral = l.referral_id && l.affiliate_name ? (await query(
    `SELECT r.*, ap.display_name FROM referrals r
       JOIN affiliate_profiles ap ON ap.id=r.profile_id AND ap.tenant_id=$2
      WHERE r.id=$1`, [l.referral_id, tid])).rows[0] : null;
  const opps = (await query(
    'SELECT * FROM opportunities WHERE lead_id=$1 AND tenant_id=$2 ORDER BY id',
    [l.id, tid])).rows;
  const reminders = (await query(
    `SELECT * FROM lead_reminders WHERE lead_id=$1
      ORDER BY done_at NULLS FIRST, due_at, id`, [l.id])).rows;
  const dups = (await query(
    `SELECT id, ref_code, status, created_at FROM hub_leads
      WHERE tenant_id=$4 AND (duplicate_of=$1 OR id=$2 OR id=$3)`,
    [l.id, l.duplicate_of || 0, l.merged_into_id || 0, tid])).rows;
  const candidates = (await query(
    `SELECT id, ref_code, status, created_at, email, phone FROM hub_leads
      WHERE tenant_id=$4 AND id<>$1 AND deleted_at IS NULL
        AND merged_into_id IS NULL AND archived_at IS NULL AND status<>'spam'
        AND (($2::text IS NOT NULL AND lower(email)=lower($2))
          OR ($3::text IS NOT NULL AND phone=$3))
      ORDER BY created_at LIMIT 10`, [l.id, l.email, l.phone, tid])).rows;
  return { ok: true, ...present(l),
    activities: acts.map((a) => ({ id: Number(a.id), at: a.at,
      actor: a.actor_label, kind: a.kind, body: a.body, data: a.data })),
    submissions: subs.map((s) => ({ id: Number(s.id), at: s.created_at,
      form_key: s.form_key, form_name: s.form_name, data: s.data,
      consent: s.consent })),
    interaction_refs: refs,
    referral: referral && { id: Number(referral.id), status: referral.status,
      status_reason: referral.status_reason,
      profile_id: Number(referral.profile_id),
      affiliate_name: referral.display_name,
      policy_version: referral.policy_version,
      locked_at: referral.locked_at,
      opportunity_id: referral.opportunity_id
        && Number(referral.opportunity_id) },
    opportunities: opps.map((o) => ({ id: Number(o.id), title: o.title,
      interest: o.interest, status: o.status, value: moneyOrNull(o.value),
      customer_id: Number(o.customer_id), created_at: o.created_at })),
    reminders: reminders.map(LD.presentReminder),
    priority_suggestion: LD.prioritySuggestion(l),
    related: dups.filter((d) => Number(d.id) !== Number(l.id))
      .map((d) => ({ id: Number(d.id), ref_code: d.ref_code,
        status: d.status, created_at: d.created_at })),
    duplicate_candidates: candidates.map((d) => ({ id: Number(d.id),
      ref_code: d.ref_code, status: d.status, created_at: d.created_at,
      match: l.email && d.email
        && d.email.toLowerCase() === l.email.toLowerCase() ? 'email' : 'phone' })),
  };
}

/* Customer profile twin of admin forLead: every request of the lead
 * (through the requests panel detail, tenant-scoped), the conversation
 * across them, and the visitor's visits counted only over this
 * tenant's own submissions. */
async function profile(req, ref) {
  gate(req);
  const l = await row({ query }, req, ref, { allowDeleted: isManager(req) });
  const ids = (await query(
    `SELECT id FROM form_submissions
      WHERE lead_id=$1 AND tenant_id=$2 AND deleted_at IS NULL
      ORDER BY created_at DESC LIMIT 20`, [l.id, req.tenant.id])).rows;
  const requests = [];
  for (const x of ids) requests.push(await RQP.get(req, String(x.id)));
  const center = (await query(
    `SELECT * FROM outbound_emails WHERE lead_id=$1 AND tenant_id=$2
      ORDER BY created_at DESC LIMIT 50`, [l.id, req.tenant.id])
    .catch(() => ({ rows: [] }))).rows
    .map((o) => ({ id: Number(o.id), key: `e${o.id}`, direction: 'out',
      to: o.to_addr, subject: o.subject, body: o.body_text,
      status: o.status === 'sent' ? 'sent' : o.status, error: o.error,
      by: o.sent_by, at: o.sent_at || o.created_at,
      delivery: o.delivery || {}, last_event: o.last_event, request: null }));
  const leadIn = (await query(
    `SELECT * FROM lead_messages WHERE lead_id=$1
      ORDER BY created_at DESC LIMIT 50`, [l.id])).rows
    .map((o) => ({ id: Number(o.id), key: null, direction: 'in',
      from: o.from_addr, to: o.to_addr, subject: o.subject,
      body: o.body_text, status: o.status, error: null, by: null,
      at: o.created_at, delivery: {}, last_event: 'email.received',
      request: null }));
  const messages = [...requests.flatMap((r) => r.messages.map((m) => ({
    ...m, key: m.direction === 'out' ? `r${m.id}` : null,
    request: { id: r.id, ref_code: r.ref_code } }))), ...center, ...leadIn]
    .sort((a, b) => (new Date(b.at) - new Date(a.at)) || (b.id - a.id));
  const vids = (await query(
    `SELECT DISTINCT visitor_id FROM form_submissions
      WHERE lead_id=$1 AND tenant_id=$2 AND visitor_id IS NOT NULL`,
    [l.id, req.tenant.id])).rows.map((v) => v.visitor_id);
  let visits = [];
  if (vids.length) {
    const VC = require('../../core/visit-context');
    const rows = (await query(
      `SELECT v.*, t.name AS link_name,
         (SELECT count(*)::int FROM tracking_events e
           WHERE e.visit_id=v.id AND e.type='page_view') AS views
         FROM visits v LEFT JOIN tracking_links t
           ON t.id=v.link_id AND t.tenant_id=$2
        WHERE v.visitor_id = ANY($1::uuid[]) AND NOT v.is_bot
          AND EXISTS (SELECT 1 FROM form_submissions s
            WHERE s.visit_id=v.id AND s.tenant_id=$2)
        ORDER BY v.started_at DESC LIMIT 15`,
      [vids, req.tenant.id])).rows;
    visits = rows.map((v) => ({ id: Number(v.id),
      started_at: v.started_at, last_activity_at: v.last_activity_at,
      landing_path: v.landing_path, views: v.views,
      secs: Math.max(0, Math.round(
        (new Date(v.last_activity_at) - new Date(v.started_at)) / 1000)),
      channel: channelOf(v, v.link_name), device: VC.device(v.ua) }));
  }
  return { ok: true, requests, messages, visits };
}
function channelOf(v, link) {
  if (link) return { kind: 'link', label: `رابط تتبع: ${link}` };
  if (v.utm_source || v.utm_campaign) {
    return { kind: 'campaign',
      label: `حملة: ${[v.utm_source, v.utm_medium, v.utm_campaign]
        .filter(Boolean).join(' / ')}` };
  }
  const h = v.referrer_host || '';
  if (!h) return { kind: 'direct', label: 'زيارة مباشرة (رابط محفوظ أو مكتوب)' };
  return { kind: 'referral', label: `من موقع آخر: ${h}` };
}

async function notifyAssignee(db, req, leadId, userId, title, body) {
  if (!userId || Number(userId) === Number(req.tenantUser.id)) return;
  await db.query(
    `INSERT INTO notifications(tenant_id, tenant_user_id, type, title, body, link)
     VALUES ($1,$2,'lead',$3,$4,$5)`,
    [req.tenant.id, userId, title, body || null, `#/leads/${leadId}`])
    .catch(() => {});
}

async function update(req, ref, input = {}) {
  gate(req);
  await tx(async (db) => {
    const l = await row(db, req, ref);
    await db.query('SELECT id FROM hub_leads WHERE id=$1 FOR UPDATE', [l.id]);
    const changes = {};
    const lostReason = cleanText(
      input.reason != null ? input.reason : input.lost_reason, 500);
    if (input.status !== undefined && input.status !== l.status) {
      if (!STATUSES.includes(input.status)) {
        S.fail(400, `status must be one of ${STATUSES.join(', ')}`);
      }
      if (input.status === 'converted') {
        S.fail(400, 'use convert to turn a lead into a customer and opportunity');
      }
      if (l.status === 'converted') {
        S.fail(409, 'a converted lead cannot change status', 'conflict');
      }
      if (input.status === 'lost' && !lostReason && !l.lost_reason) {
        S.fail(400, 'lost reason is required: say why this lead was lost');
      }
      changes.status = input.status;
      changes.stage_changed_at = new Date();
      if (!l.first_response_at
        && ['contacted', 'qualified', 'proposal', 'negotiation']
          .includes(input.status)) {
        changes.first_response_at = new Date();
      }
      if (input.status === 'lost') {
        changes.lost_reason = lostReason || l.lost_reason;
      }
      await activity(db, l.id, actorOf(req), 'status',
        input.status === 'lost' ? (lostReason || l.lost_reason)
          : (input.reason ? cleanText(input.reason, 500) : null),
        { from: l.status, to: input.status });
    } else if (input.lost_reason !== undefined
      || (lostReason && l.status === 'lost')) {
      changes.lost_reason = lostReason;
    }
    if (input.next_step !== undefined) {
      changes.next_step = cleanText(input.next_step, 500);
      await activity(db, l.id, actorOf(req), 'note',
        changes.next_step ? `الخطوة القادمة: ${changes.next_step}`
          : 'أُلغيت الخطوة القادمة.', { next_step: changes.next_step });
    }
    if (input.expected_value !== undefined) {
      changes.expected_value = LD.parseMoney(
        input.expected_value, 'expected_value');
      await activity(db, l.id, actorOf(req), 'note',
        changes.expected_value != null
          ? `القيمة المتوقعة: ${changes.expected_value} ريال.`
          : 'أُلغيت القيمة المتوقعة.',
        { expected_value: changes.expected_value });
    }
    if (input.assigned_to !== undefined) {
      const uid = input.assigned_to === null || input.assigned_to === ''
        ? null : Number(input.assigned_to);
      if (uid !== null) {
        const u = (await db.query(
          `SELECT id, email, name FROM saas_tenant_users
            WHERE id=$1 AND tenant_id=$2 AND status='active'`,
          [uid, req.tenant.id])).rows[0];
        if (!u) {
          S.fail(400, 'assignee must be an active member of your team');
        }
        await activity(db, l.id, actorOf(req), 'assign',
          `أُسند إلى ${u.name || u.email}`, { user_id: uid });
        await notifyAssignee(db, req, l.id, uid, 'أُسند إليك عميل محتمل',
          l.ref_code);
      } else {
        await activity(db, l.id, actorOf(req), 'assign', 'أُلغي الإسناد', {});
      }
      changes.assigned_tenant_user_id = uid;
    }
    if (input.priority !== undefined) {
      if (!PRIORITIES.includes(input.priority)) {
        S.fail(400, `priority must be one of ${PRIORITIES.join(', ')}`);
      }
      changes.priority = input.priority;
      await activity(db, l.id, actorOf(req), 'note',
        `الأولوية: ${input.priority}`, { priority: input.priority });
    }
    if (input.next_follow_up_at !== undefined) {
      const at = input.next_follow_up_at === null
        || input.next_follow_up_at === ''
        ? null : new Date(input.next_follow_up_at);
      if (at && isNaN(at)) {
        S.fail(400, 'next_follow_up_at must be a valid date');
      }
      changes.next_follow_up_at = at;
      await activity(db, l.id, actorOf(req), 'note',
        at ? 'حُدد موعد المتابعة القادمة.' : 'أُلغي موعد المتابعة.',
        { next_follow_up_at: at ? at.toISOString() : null });
    }
    for (const k of ['name', 'company', 'interest']) {
      if (input[k] !== undefined) changes[k] = cleanText(input[k], 160);
    }
    if (input.email !== undefined) {
      const e = input.email ? String(input.email).trim().toLowerCase() : null;
      if (e && !FORMATS.email(e)) S.fail(400, 'invalid email');
      changes.email = e;
    }
    if (input.phone !== undefined) {
      const p = input.phone ? normPhone(input.phone) : null;
      if (input.phone && !p) S.fail(400, 'invalid phone');
      changes.phone = p;
    }
    if (!Object.keys(changes).length) return;
    const keys = Object.keys(changes);
    await db.query(
      `UPDATE hub_leads SET ${keys.map((k, i) => `${k}=$${i + 3}`).join(', ')},
         updated_at=now() WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, l.id, ...keys.map((k) => changes[k])]);
    await audit(db, req, 'lead.update', { entity_id: Number(l.id),
      before: Object.fromEntries(keys.map((k) => [k,
        k === 'assigned_tenant_user_id' ? l.assigned_tenant_user_id : l[k]])),
      after: changes });
  });
  return get(req, ref);
}

async function addNote(req, ref, body) {
  gate(req);
  const text = cleanText(body, 4000);
  if (!text) S.fail(400, 'note is empty');
  const l = await row({ query }, req, ref);
  await activity({ query }, l.id, actorOf(req), 'note', text);
  return get(req, l.id);
}

/** Lead -> customer (matched or new, this tenant only) + opportunity. */
async function convert(req, ref, input = {}) {
  gate(req);
  let customerId = null;
  let opportunityId = null;
  await tx(async (db) => {
    const l = await row(db, req, ref);
    await db.query('SELECT id FROM hub_leads WHERE id=$1 FOR UPDATE', [l.id]);
    if (['spam', 'converted'].includes(l.status)) {
      S.fail(409, `lead is ${l.status}`, 'conflict');
    }
    customerId = l.customer_id;
    if (customerId && l.customer_deleted_at) customerId = null;
    if (customerId && !l.customer_name && !l.customer_status) {
      customerId = null; // linked customer is not this tenant's
    }
    if (input.customer_id) {
      const c = (await db.query(
        `SELECT id FROM customers
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [Number(input.customer_id), req.tenant.id])).rows[0];
      if (!c) notFound('customer');
      customerId = c.id;
    }
    if (!customerId) {
      const match = (l.email || l.phone) ? (await db.query(
        `SELECT * FROM customers WHERE tenant_id=$3 AND deleted_at IS NULL
           AND (($1::text IS NOT NULL AND lower(email)=lower($1))
             OR ($2::text IS NOT NULL AND phone=$2))
         ORDER BY id LIMIT 1`,
        [l.email, l.phone, req.tenant.id])).rows[0] : null;
      if (match) customerId = match.id;
      else {
        const name = cleanText(input.customer_name, 160) || l.company
          || l.name || l.email || l.phone;
        customerId = (await db.query(
          `INSERT INTO customers(tenant_id, kind, name, company_name,
             email, phone, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [req.tenant.id, l.company ? 'company' : 'person', name,
            l.company, l.email, l.phone, actorOf(req)])).rows[0].id;
      }
    }
    const title = cleanText(input.title, 200)
      || `${l.interest || 'Opportunity'} · ${l.company || l.name || l.ref_code}`;
    const given = LD.parseMoney(
      input.value !== undefined ? input.value : input.expected_value, 'value');
    const value = given !== undefined && given !== null
      ? given : moneyOrNull(l.expected_value);
    const opp = (await db.query(
      `INSERT INTO opportunities(tenant_id, customer_id, lead_id, title,
         interest, value, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [req.tenant.id, customerId, l.id, title, l.interest, value,
        actorOf(req)])).rows[0];
    opportunityId = Number(opp.id);
    await db.query(
      `UPDATE hub_leads SET status='converted', customer_id=$3,
         expected_value=$4, stage_changed_at=now(),
         first_response_at=COALESCE(first_response_at, now()), updated_at=now()
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, l.id, customerId, value]);
    await activity(db, l.id, actorOf(req), 'opportunity',
      `تحوّل إلى عميل #${customerId} وفرصة تجارية #${opp.id}${value != null ? ` بقيمة ${value} ريال` : ''}`,
      { customer_id: Number(customerId),
        opportunity_id: Number(opp.id), value });
    await audit(db, req, 'lead.convert', { entity_id: Number(l.id),
      after: { customer_id: Number(customerId),
        opportunity_id: Number(opp.id), value } });
  });
  const out = await get(req, ref);
  return { ...out, customer_id: Number(customerId),
    opportunity_id: opportunityId };
}

/** Merge a duplicate into the record that stays; both must be this
 *  tenant's (a foreign target/source answers 404). */
async function merge(req, ref, input = {}) {
  gate(req);
  if (!input.into) S.fail(400, 'into (the lead that stays) is required');
  const targetId = await tx(async (db) => {
    const src = await row(db, req, ref);
    const dst = await row(db, req, input.into);
    if (Number(src.id) === Number(dst.id)) {
      S.fail(400, 'a lead cannot merge into itself');
    }
    await db.query(
      'SELECT id FROM hub_leads WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE',
      [[src.id, dst.id]]);
    if (src.status === 'converted') {
      S.fail(409, 'a converted lead cannot be merged away; merge the other record into it', 'conflict');
    }
    if (dst.archived_at) {
      S.fail(409, 'the lead that stays is archived; unarchive it before merging into it', 'conflict');
    }
    if (src.customer_id && dst.customer_id
      && Number(src.customer_id) !== Number(dst.customer_id)) {
      S.fail(409, 'both leads belong to different customers', 'conflict');
    }
    const refs = (await db.query(
      'SELECT id, lead_id FROM referrals WHERE lead_id = ANY($1::bigint[])',
      [[src.id, dst.id]])).rows;
    if (refs.length > 1) {
      S.fail(409, 'both leads have a referral; resolve the attribution first', 'conflict');
    }
    const moved = (await db.query(
      `UPDATE form_submissions SET lead_id=$3, updated_at=now()
        WHERE lead_id=$1 AND tenant_id=$2 RETURNING id`,
      [src.id, req.tenant.id, dst.id])).rows.length;
    await db.query(
      'UPDATE interaction_refs SET lead_id=$3 WHERE lead_id=$1 AND tenant_id=$2',
      [src.id, req.tenant.id, dst.id]);
    const movedMail = (await db.query(
      'UPDATE lead_messages SET lead_id=$2 WHERE lead_id=$1 RETURNING id',
      [src.id, dst.id])).rows.length;
    const movedOut = (await db.query(
      `UPDATE outbound_emails SET lead_id=$3
        WHERE lead_id=$1 AND tenant_id=$2 RETURNING id`,
      [src.id, req.tenant.id, dst.id])).rows.length;
    const movedRem = (await db.query(
      `UPDATE lead_reminders SET lead_id=$2
        WHERE lead_id=$1 AND done_at IS NULL RETURNING id`,
      [src.id, dst.id])).rows.length;
    await db.query(
      'UPDATE email_events SET lead_id=$2 WHERE lead_id=$1',
      [src.id, dst.id]).catch(() => {});
    await db.query(
      `UPDATE opportunities SET lead_id=$3, updated_at=now()
        WHERE lead_id=$1 AND tenant_id=$2`,
      [src.id, req.tenant.id, dst.id]);
    if (refs.length && Number(refs[0].lead_id) === Number(src.id)) {
      await db.query(
        'UPDATE referrals SET lead_id=$2, updated_at=now() WHERE id=$1',
        [refs[0].id, dst.id]);
    }
    const rank = { high: 0, normal: 1, low: 2 };
    const followUp = [src.next_follow_up_at, dst.next_follow_up_at]
      .filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0] || null;
    await db.query(
      `UPDATE hub_leads SET name=COALESCE(name,$3), email=COALESCE(email,$4),
         phone=COALESCE(phone,$5), company=COALESCE(company,$6),
         interest=COALESCE(interest,$7), customer_id=COALESCE(customer_id,$8),
         assigned_tenant_user_id=COALESCE(assigned_tenant_user_id,$9),
         priority=$10, next_follow_up_at=$11, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, dst.id, src.name, src.email, src.phone, src.company,
        src.interest, src.customer_id, src.assigned_tenant_user_id,
        rank[src.priority || 'normal'] < rank[dst.priority || 'normal']
          ? src.priority : (dst.priority || 'normal'), followUp]);
    await db.query(
      `UPDATE hub_leads SET merged_into_id=$3, duplicate_of=$3, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, src.id, dst.id]);
    await activity(db, dst.id, actorOf(req), 'duplicate',
      `دُمج السجل المكرر ${src.ref_code} في هذا السجل، ونُقلت ${moved} من طلباته إليه.`,
      { merged_from: Number(src.id), requests_moved: moved,
        messages_moved: movedMail + movedOut, reminders_moved: movedRem });
    await activity(db, src.id, actorOf(req), 'duplicate',
      `دُمج هذا السجل في ${dst.ref_code}.`,
      { merged_into: Number(dst.id), requests_moved: moved });
    await audit(db, req, 'lead.merge', { entity_id: Number(src.id),
      before: { ref_code: src.ref_code },
      after: { merged_into: Number(dst.id), requests_moved: moved } });
    return dst.id;
  });
  return get(req, targetId);
}

async function deleteLead(req, ref, x = {}) {
  gate(req);
  manager(req);
  const reason = cleanText(x.reason, 500);
  if (!reason) S.fail(400, 'delete reason is required');
  await tx(async (db) => {
    const l = await row(db, req, ref, { allowDeleted: true });
    if (l.deleted_at) S.fail(409, 'lead is already deleted', 'conflict');
    const money = await LD.leadMoney(db, l.id);
    if (money.invoices || money.openCommissions || money.paidCommissions) {
      S.fail(409, `this lead carries money (${money.invoices} invoice(s), ${money.openCommissions} open and ${money.paidCommissions} paid commission(s)); archive it instead of deleting`, 'money_attached');
    }
    await db.query(
      `UPDATE hub_leads SET deleted_at=now(), deleted_by=$3,
         delete_reason=$4, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, l.id, actorOf(req), reason]);
    const remindersCancelled = await LD.cancelLeadReminders(db, l.id);
    await activity(db, l.id, actorOf(req), 'note',
      `حُذف السجل (حذف ناعم): ${reason}`, { deleted: true });
    await audit(db, req, 'lead.delete', { entity_id: Number(l.id),
      before: { ref_code: l.ref_code, status: l.status },
      after: { deleted: true, reason,
        reminders_cancelled: remindersCancelled } });
  });
  return { ok: true };
}

async function restoreLead(req, ref) {
  gate(req);
  manager(req);
  await tx(async (db) => {
    const l = await row(db, req, ref, { allowDeleted: true });
    if (!l.deleted_at) S.fail(409, 'lead is not deleted', 'conflict');
    if (l.purged_at) {
      S.fail(409, 'this record was purged after 90 days in the trash and can no longer be restored', 'purged');
    }
    const clash = (await db.query(
      `SELECT ref_code FROM hub_leads
        WHERE tenant_id=$4 AND id<>$1 AND deleted_at IS NULL
          AND merged_into_id IS NULL AND status <> 'spam'
          AND duplicate_of IS NULL
          AND (($2::text IS NOT NULL AND lower(email)=lower($2))
            OR ($3::text IS NOT NULL AND phone=$3))
        ORDER BY id LIMIT 1`,
      [l.id, l.email, l.phone, req.tenant.id])).rows[0];
    if (clash) {
      S.fail(409, `a live lead ${clash.ref_code} already carries this email/phone; merge or keep this record deleted`, 'duplicate');
    }
    await db.query(
      `UPDATE hub_leads SET deleted_at=NULL, deleted_by=NULL,
         delete_reason=NULL, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, l.id]);
    await activity(db, l.id, actorOf(req), 'note',
      'استُعيد السجل من المحذوفات.', { restored: true });
    await audit(db, req, 'lead.restore', { entity_id: Number(l.id),
      after: { deleted: false } });
  });
  return get(req, ref);
}

async function archiveLead(req, ref, x = {}) {
  gate(req);
  const reason = cleanText(x.reason, 500);
  if (!reason) S.fail(400, 'archive reason is required');
  await tx(async (db) => {
    const l = await row(db, req, ref, { allowDeleted: true });
    await db.query('SELECT id FROM hub_leads WHERE id=$1 FOR UPDATE', [l.id]);
    if (l.deleted_at) {
      S.fail(409, 'a deleted lead cannot be archived; restore it first', 'conflict');
    }
    if (l.merged_into_id) {
      S.fail(409, 'a merged lead cannot be archived', 'conflict');
    }
    if (l.archived_at) S.fail(409, 'lead is already archived', 'conflict');
    const money = await LD.leadMoney(db, l.id);
    if (money.outstanding > 0 || money.openCommissions) {
      S.fail(409, `this lead still has ${money.outstanding.toFixed(2)} outstanding and ${money.openCommissions} open commission(s); settle them before archiving`, 'money_attached');
    }
    await db.query(
      `UPDATE hub_leads SET archived_at=now(), archived_by=$3,
         archive_reason=$4, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, l.id, actorOf(req), reason]);
    const remindersCancelled = await LD.cancelLeadReminders(db, l.id);
    await activity(db, l.id, actorOf(req), 'note',
      `أُرشف السجل: ${reason}`, { archived: true });
    await audit(db, req, 'lead.archive', { entity_id: Number(l.id),
      before: { ref_code: l.ref_code, status: l.status },
      after: { archived: true, reason,
        reminders_cancelled: remindersCancelled } });
  });
  return get(req, ref);
}

async function unarchiveLead(req, ref) {
  gate(req);
  await tx(async (db) => {
    const l = await row(db, req, ref, { allowDeleted: true });
    await db.query('SELECT id FROM hub_leads WHERE id=$1 FOR UPDATE', [l.id]);
    if (l.deleted_at || l.merged_into_id) {
      S.fail(409, 'a deleted or merged lead cannot be unarchived', 'conflict');
    }
    if (!l.archived_at) S.fail(409, 'lead is not archived', 'conflict');
    await db.query(
      `UPDATE hub_leads SET archived_at=NULL, archived_by=NULL,
         archive_reason=NULL, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, l.id]);
    await activity(db, l.id, actorOf(req), 'note',
      'أُخرج السجل من الأرشيف وعاد إلى قوائم المتابعة.', { archived: false });
    await audit(db, req, 'lead.unarchive', { entity_id: Number(l.id),
      after: { archived: false } });
  });
  return get(req, ref);
}

/** Manual lead (WhatsApp conversation, phone call, email) — intake
 *  dedupes inside this tenant only, exactly like a storefront contact. */
async function createLead(req, input = {}) {
  gate(req);
  const source = input.source || 'manual';
  if (!SOURCES.includes(source) || source === 'form') {
    S.fail(400, 'source must be whatsapp, phone, email, manual, referral or event');
  }
  if (input.priority !== undefined && !PRIORITIES.includes(input.priority)) {
    S.fail(400, `priority must be one of ${PRIORITIES.join(', ')}`);
  }
  const expectedValue = LD.parseMoney(input.expected_value, 'expected_value');
  const email = input.email ? String(input.email).trim().toLowerCase() : null;
  if (email && !FORMATS.email(email)) S.fail(400, 'invalid email');
  const phone = input.phone ? normPhone(input.phone) : null;
  if (input.phone && !phone) S.fail(400, 'invalid phone');
  if (!email && !phone) S.fail(400, 'email or phone is required');
  const out = await tx(async (db) => {
    let ref = null;
    if (input.ref_code) {
      ref = (await db.query(
        `SELECT * FROM interaction_refs
          WHERE tenant_id=$2 AND code=upper($1) FOR UPDATE`,
        [String(input.ref_code).trim(), req.tenant.id])).rows[0];
      if (!ref) notFound('reference code');
      if (ref.lead_id) {
        S.fail(409, 'this reference code is already linked to a lead', 'conflict');
      }
    }
    const r = await LD.intake(db, {
      tenantId: req.tenant.id,
      source, name: input.name, email, phone, company: input.company,
      interest: input.interest, message: input.message,
      forceNew: !!(input.force_new || input.forceNew),
      notes: cleanText(input.notes, 4000),
      nextStep: input.next_step,
      expectedValue: expectedValue === undefined ? null : expectedValue,
      priority: input.priority,
    }, actorOf(req));
    // The creator is the assignee, like admin manual create.
    await db.query(
      `UPDATE hub_leads SET assigned_tenant_user_id=COALESCE(assigned_tenant_user_id,$3)
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, r.lead.id, req.tenantUser.id]);
    if (ref) {
      await db.query(
        `UPDATE interaction_refs SET lead_id=$3, linked_by=$4, linked_at=now()
          WHERE id=$1 AND tenant_id=$2`,
        [ref.id, req.tenant.id, r.lead.id, actorOf(req)]);
      await activity(db, r.lead.id, actorOf(req), 'whatsapp',
        `رُبطت محادثة واتساب بالمرجع ${ref.code}`,
        { code: ref.code, clicked_at: ref.created_at });
    }
    await audit(db, req, 'lead.create', { entity_id: Number(r.lead.id),
      after: { source, ref_code: ref ? ref.code : null,
        duplicate: r.duplicate } });
    return r;
  });
  return { ...(await get(req, out.lead.id)), duplicate: out.duplicate,
    lock: out.lock.outcome };
}

async function checkDuplicate(req, input = {}) {
  gate(req);
  const email = input.email ? String(input.email).trim().toLowerCase() : null;
  if (email && !FORMATS.email(email)) S.fail(400, 'invalid email');
  const phone = input.phone ? normPhone(input.phone) : null;
  if (input.phone && !phone) S.fail(400, 'invalid phone');
  if (!email && !phone) S.fail(400, 'email or phone is required');
  const { rows } = await query(
    `SELECT id, ref_code, name, status, email, phone, created_at
       FROM hub_leads
      WHERE tenant_id=$3 AND deleted_at IS NULL AND merged_into_id IS NULL
        AND archived_at IS NULL AND status <> 'spam'
        AND (($1::text IS NOT NULL AND lower(email)=lower($1))
          OR ($2::text IS NOT NULL AND phone=$2))
      ORDER BY created_at DESC LIMIT 10`, [email, phone, req.tenant.id]);
  return { ok: true, matches: rows.map((r) => {
    const byEmail = !!(email && r.email && r.email.toLowerCase() === email);
    const byPhone = !!(phone && r.phone === phone);
    return { id: Number(r.id), ref_code: r.ref_code, name: r.name,
      status: r.status,
      match: byEmail && byPhone ? 'both' : byEmail ? 'email' : 'phone',
      created_at: r.created_at };
  }) };
}

const EVENT_CHANNELS = ['call', 'meeting', 'whatsapp', 'email'];
async function logEvent(req, ref, input = {}) {
  gate(req);
  if (!EVENT_CHANNELS.includes(input.channel)) {
    S.fail(400, `channel must be one of ${EVENT_CHANNELS.join(', ')}`);
  }
  const outcome = cleanText(input.outcome, 160);
  const body = cleanText(input.body, 4000);
  if (!outcome && !body) S.fail(400, 'outcome or body is required');
  const CH_AR = { call: 'مكالمة', meeting: 'اجتماع', whatsapp: 'واتساب', email: 'بريد' };
  const leadId = await tx(async (db) => {
    const l = await row(db, req, ref);
    await activity(db, l.id, actorOf(req), 'event',
      body || `${CH_AR[input.channel]}: ${outcome}`,
      { channel: input.channel, outcome });
    await LD.markContacted(db, l.id, actorOf(req),
      `تواصل موثق (${CH_AR[input.channel]}): خرج من «جديد» إلى «تم التواصل».`);
    await audit(db, req, 'lead.event', { entity_id: Number(l.id),
      after: { channel: input.channel, outcome } });
    return l.id;
  });
  return get(req, leadId);
}

async function createReminder(req, ref, input = {}) {
  gate(req);
  const due = input.due_at ? new Date(input.due_at) : null;
  if (!due || isNaN(due)) S.fail(400, 'due_at must be a valid date');
  const body = cleanText(input.body, 1000);
  return tx(async (db) => {
    const l = await row(db, req, ref);
    const r = (await db.query(
      `INSERT INTO lead_reminders(lead_id, due_at, body, created_by)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [l.id, due, body, actorOf(req)])).rows[0];
    await activity(db, l.id, actorOf(req), 'note',
      `أُضيف تذكير${body ? `: ${body}` : ''}`,
      { reminder_id: Number(r.id), due_at: due.toISOString() });
    await audit(db, req, 'lead.reminder.create',
      { entity_id: Number(l.id),
        after: { reminder_id: Number(r.id), due_at: due.toISOString(), body } });
    return { ok: true, ...LD.presentReminder(r) };
  });
}

async function updateReminder(req, ref, rid, input = {}) {
  gate(req);
  if (!/^\d+$/.test(String(rid))) notFound('reminder');
  return tx(async (db) => {
    const l = await row(db, req, ref);
    const r = (await db.query(
      'SELECT * FROM lead_reminders WHERE id=$1 AND lead_id=$2 FOR UPDATE',
      [Number(rid), l.id])).rows[0];
    if (!r) notFound('reminder');
    let note = null;
    if (input.done === true) {
      await db.query('UPDATE lead_reminders SET done_at=now() WHERE id=$1',
        [r.id]);
      note = 'أُنجز التذكير.';
    } else if (input.done === false) {
      await db.query(
        'UPDATE lead_reminders SET done_at=NULL, notified_at=NULL WHERE id=$1',
        [r.id]);
      note = 'أُعيد فتح التذكير.';
    } else if (input.snooze_days !== undefined) {
      const days = Number(input.snooze_days);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        S.fail(400, 'snooze_days must be an integer between 1 and 365');
      }
      await db.query(
        `UPDATE lead_reminders
            SET due_at=now() + make_interval(days => $2),
                done_at=NULL, notified_at=NULL WHERE id=$1`, [r.id, days]);
      note = `أُجّل التذكير ${days} يوم.`;
    } else if (input.due_at !== undefined) {
      const due = input.due_at ? new Date(input.due_at) : null;
      if (!due || isNaN(due)) S.fail(400, 'due_at must be a valid date');
      await db.query(
        `UPDATE lead_reminders SET due_at=$2, done_at=NULL, notified_at=NULL
          WHERE id=$1`, [r.id, due]);
      note = 'غُيّر موعد التذكير.';
    } else S.fail(400, 'done, snooze_days or due_at is required');
    const out = (await db.query(
      'SELECT * FROM lead_reminders WHERE id=$1', [r.id])).rows[0];
    await activity(db, l.id, actorOf(req), 'note', note,
      { reminder_id: Number(r.id),
        due_at: new Date(out.due_at).toISOString(), done: !!out.done_at });
    await audit(db, req, 'lead.reminder.update',
      { entity_id: Number(l.id),
        after: { reminder_id: Number(r.id), done: !!out.done_at,
          due_at: new Date(out.due_at).toISOString() } });
    return { ok: true, ...LD.presentReminder(out) };
  });
}

/** Kanban board: one column per stage, honoring the list filters. */
async function board(req, f = {}) {
  gate(req);
  const { status, limit, offset, sort, archived, deleted, ...rest } = f;
  const { args, where } = filters(req, rest);
  const stages = [];
  for (const stage of BOARD_STAGES) {
    const a = [...args, stage];
    const w = `${where} AND l.status=$${a.length}`;
    const agg = (await query(
      `SELECT count(*)::int AS n, COALESCE(sum(l.expected_value), 0) AS value
         FROM hub_leads l ${w}`, a)).rows[0];
    const { rows } = await query(
      `${SELECT} ${w}
        ORDER BY CASE l.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
          l.updated_at DESC LIMIT 100`, a);
    stages.push({ stage, count: agg.n, value: Number(agg.value),
      items: rows.map(present) });
  }
  const archivedCount = Number((await query(
    `SELECT count(*)::int AS n FROM hub_leads
      WHERE tenant_id=$1 AND deleted_at IS NULL AND merged_into_id IS NULL
        AND archived_at IS NOT NULL`, [req.tenant.id])).rows[0].n);
  return { ok: true, stages, archived_count: archivedCount };
}

/** Funnel, first response, won by source, stale count, open pipeline. */
async function metrics(req, f = {}) {
  gate(req);
  const days = Math.min(Math.max(parseInt(f.days, 10) || 30, 1), 365);
  const cohort = (await query(
    `SELECT id, status, source, created_at, first_response_at, expected_value
       FROM hub_leads
      WHERE tenant_id=$2 AND deleted_at IS NULL AND merged_into_id IS NULL
        AND archived_at IS NULL AND status <> 'spam'
        AND created_at > now() - make_interval(days => $1)`,
    [days, req.tenant.id])).rows;
  const ids = cohort.map((l) => l.id);
  const reachedIdx = new Map();
  for (const l of cohort) {
    const idx = PIPELINE.indexOf(l.status);
    reachedIdx.set(String(l.id), idx >= 0 ? idx : 0);
  }
  if (ids.length) {
    const trans = (await query(
      `SELECT lead_id, data->>'to' AS to_status FROM lead_activities
        WHERE kind='status' AND lead_id = ANY($1::bigint[])`, [ids])).rows;
    for (const t of trans) {
      const idx = PIPELINE.indexOf(t.to_status);
      const k = String(t.lead_id);
      if (idx > (reachedIdx.get(k) ?? 0)) reachedIdx.set(k, idx);
    }
  }
  const funnel = PIPELINE.map((stage, i) => {
    const reached = cohort
      .filter((l) => (reachedIdx.get(String(l.id)) ?? 0) >= i).length;
    return { stage, reached, conversion_from_previous: null };
  });
  const conversions = [];
  for (let i = 1; i < funnel.length; i++) {
    const prev = funnel[i - 1].reached;
    const rate = prev
      ? Math.round((funnel[i].reached / prev) * 1000) / 10 : null;
    funnel[i].conversion_from_previous = rate;
    conversions.push({ from: funnel[i - 1].stage, to: funnel[i].stage, rate });
  }
  const hours = cohort.filter((l) => l.first_response_at)
    .map((l) => (new Date(l.first_response_at) - new Date(l.created_at)) / 3600e3)
    .filter((h) => Number.isFinite(h) && h >= 0).sort((a, b) => a - b);
  const round2 = (n) => Math.round(n * 100) / 100;
  const firstResponse = hours.length ? {
    count: hours.length,
    avg_hours: round2(hours.reduce((a, b) => a + b, 0) / hours.length),
    median_hours: round2(hours.length % 2
      ? hours[(hours.length - 1) / 2]
      : (hours[hours.length / 2 - 1] + hours[hours.length / 2]) / 2),
  } : { count: 0, avg_hours: null, median_hours: null };
  const won = new Map();
  for (const l of cohort) {
    if (l.status !== 'converted') continue;
    const w = won.get(l.source) || { source: l.source, count: 0, value: 0 };
    w.count++; w.value += moneyOrNull(l.expected_value) || 0;
    won.set(l.source, w);
  }
  const stale = (await query(
    `SELECT count(*)::int AS n FROM hub_leads
      WHERE tenant_id=$1 AND deleted_at IS NULL AND merged_into_id IS NULL
        AND archived_at IS NULL AND status IN ${OPEN_SQL}
        AND ((next_follow_up_at IS NOT NULL AND next_follow_up_at <= now())
          OR updated_at < now() - interval '7 days')`,
    [req.tenant.id])).rows[0].n;
  const open = (await query(
    `SELECT count(*)::int AS n, COALESCE(sum(expected_value), 0) AS value
       FROM hub_leads
      WHERE tenant_id=$1 AND deleted_at IS NULL AND merged_into_id IS NULL
        AND archived_at IS NULL AND status IN ${OPEN_SQL}`,
    [req.tenant.id])).rows[0];
  return { ok: true, days, funnel, conversions,
    first_response: firstResponse,
    won_by_source: [...won.values()].sort((a, b) => b.count - a.count),
    stale_count: stale, open_count: open.n,
    open_pipeline_value: Number(open.value) };
}

/** Three Arabic follow-up drafts to review and send by hand. */
async function drafts(req, ref) {
  gate(req);
  const l = await row({ query }, req, ref);
  const name = l.name || 'أستاذنا الكريم';
  const interest = l.interest || 'طلبك';
  const company = l.company ? ` في ${l.company}` : '';
  const team = (req.tenant && req.tenant.name) || 'فريقنا';
  const list = [
    { key: 'first_contact', title: 'أول تواصل', body:
      `السلام عليكم ${name}، معك فريق ${team}. وصلنا طلبك بخصوص ${interest}${company}، وشكرا لثقتك. هل يناسبك اتصال قصير اليوم أو غدا لنفهم احتياجك بدقة ونقترح عليك الحل المناسب؟` },
    { key: 'gentle_follow_up', title: 'متابعة لطيفة', body:
      `السلام عليكم ${name}، أتابع معك بخصوص ${interest}. هل ما زال الموضوع قائما لديك؟ يسعدنا أن نرسل لك ملخصا مختصرا بالخيارات والتكلفة التقريبية، أو نحدد موعدا يناسبك للحديث.` },
    { key: 'proposal_follow_up', title: 'متابعة بعد العرض', body:
      `السلام عليكم ${name}، أردت التأكد من وصول عرضنا بخصوص ${interest}، ومعرفة رأيك فيه. إن رغبت في تعديل أي بند أو مناقشة التفاصيل، فأنا جاهز في الوقت الذي يناسبك.` },
  ];
  return { ok: true, drafts: list,
    note: 'هذه مسودات للمراجعة والتعديل قبل الإرسال، ولا تُرسل تلقائيا.' };
}

async function lookupRef(req, code) {
  gate(req);
  const r = (await query(
    `SELECT i.*, ap.display_name AS affiliate_name,
       a.expires_at AS attribution_expires_at, a.status AS attribution_status
       FROM interaction_refs i
       LEFT JOIN affiliate_profiles ap
         ON ap.id=i.profile_id AND ap.tenant_id=i.tenant_id
       LEFT JOIN affiliate_attributions a ON a.id=i.attribution_id
      WHERE i.tenant_id=$2 AND i.code=upper($1)`,
    [String(code).trim(), req.tenant.id])).rows[0];
  if (!r) notFound('reference code');
  return { ok: true, code: r.code, channel: r.channel,
    clicked_at: r.created_at, page_slug: null,
    lead_id: r.lead_id && Number(r.lead_id),
    affiliate: r.profile_id ? { profile_id: Number(r.profile_id),
      name: r.affiliate_name, attribution_status: r.attribution_status,
      within_window: r.attribution_expires_at
        ? new Date(r.created_at) <= new Date(r.attribution_expires_at)
        : false } : null };
}

const csvCell = (v) => {
  const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
async function exportCsv(req, f = {}) {
  gate(req);
  if (f.deleted === '1') manager(req);
  const { args, where } = filters(req, f);
  const { rows } = await query(
    `${SELECT} ${where} ORDER BY l.created_at DESC LIMIT 10000`, args);
  const cols = ['ref_code', 'created_at', 'status', 'source', 'name', 'email',
    'phone', 'company', 'interest', 'page_slug', 'affiliate_name',
    'referral_status', 'assigned_email', 'utm_source', 'utm_medium',
    'utm_campaign'];
  const lines = [cols.join(',')];
  for (const r of rows) {
    const t = r.first_touch || {};
    const p = present(r);
    lines.push(cols.map((c) => csvCell(
      c === 'created_at' ? new Date(r.created_at).toISOString()
        : c.startsWith('utm_') ? t[c]
          : c === 'page_slug' ? p.page_slug
            : c === 'affiliate_name' ? p.affiliate_name
              : c === 'referral_status' ? p.referral_status
                : c === 'assigned_email' ? p.assigned_email
                  : r[c])).join(','));
  }
  await audit({ query }, req, 'lead.export',
    { meta: { count: rows.length, filters: f } });
  return '﻿' + lines.join('\r\n');
}

async function assignees(req) {
  gate(req);
  const { rows } = await query(
    `SELECT id, email, name FROM saas_tenant_users
      WHERE tenant_id=$1 AND status='active' ORDER BY email`,
    [req.tenant.id]);
  return { ok: true,
    items: rows.map((r) => ({ id: Number(r.id), email: r.email, name: r.name })) };
}

/* ---------- linked customer detail (admin customers page) ---------- */
const CUST_STATUSES = ['active', 'inactive', 'blocked'];
const presentCustomer = (c) => ({
  id: Number(c.id), kind: c.kind, name: c.name,
  company_name: c.company_name, email: c.email, phone: c.phone,
  status: c.status || 'active', notes: c.notes || null,
  created_at: c.created_at, updated_at: c.updated_at || null,
  deleted_at: c.deleted_at || null, deleted_by: c.deleted_by || null,
  delete_reason: c.delete_reason || null,
});

async function customerRow(db, req, id, { allowDeleted = false } = {}) {
  const c = (await db.query(
    'SELECT * FROM customers WHERE tenant_id=$1 AND id=$2',
    [req.tenant.id, idOf(id) || 0])).rows[0];
  if (!c || (c.deleted_at && !allowDeleted)) notFound('customer');
  return c;
}

async function getCustomer(req, id) {
  gate(req);
  const c = await customerRow({ query }, req, id,
    { allowDeleted: isManager(req) });
  const tid = req.tenant.id;
  const opps = (await query(
    `SELECT o.*, l.ref_code AS lead_ref, r.id AS referral_id,
       r.status AS referral_status, ap.display_name AS affiliate_name,
       ap.id AS affiliate_id
       FROM opportunities o
       LEFT JOIN hub_leads l ON l.id=o.lead_id AND l.tenant_id=o.tenant_id
       LEFT JOIN referrals r ON r.opportunity_id=o.id
       LEFT JOIN affiliate_profiles ap
         ON ap.id=r.profile_id AND ap.tenant_id=o.tenant_id
      WHERE o.customer_id=$1 AND o.tenant_id=$2 ORDER BY o.id DESC`,
    [c.id, tid])).rows;
  const leads = (await query(
    `SELECT id, ref_code, source, status, created_at, deleted_at,
       merged_into_id FROM hub_leads
      WHERE customer_id=$1 AND tenant_id=$2 ORDER BY id DESC`,
    [c.id, tid])).rows;
  const requests = (await query(
    `SELECT s.id, s.ref_code, s.status, s.created_at, s.duplicate,
       f.name AS form_name, l.id AS lead_id, l.ref_code AS lead_ref,
       l.deleted_at AS lead_deleted_at
       FROM form_submissions s JOIN forms f ON f.id=s.form_id
       JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=s.tenant_id
      WHERE l.customer_id=$1 AND s.tenant_id=$2 AND s.deleted_at IS NULL
      ORDER BY s.created_at DESC LIMIT 100`, [c.id, tid])).rows;
  const payments = (await query(
    `SELECT id, ref, amount, currency, status, paid_at, opportunity_id
       FROM payment_records WHERE customer_id=$1 AND tenant_id=$2
      ORDER BY id DESC`, [c.id, tid])).rows;
  return { ok: true, ...presentCustomer(c),
    opportunities: opps.map((o) => ({ id: Number(o.id), title: o.title,
      interest: o.interest, status: o.status, value: moneyOrNull(o.value),
      lead_id: o.lead_id && Number(o.lead_id), lead_ref: o.lead_ref,
      referral_id: o.referral_id && Number(o.referral_id),
      referral_status: o.referral_status,
      affiliate_name: o.affiliate_name,
      affiliate_id: o.affiliate_id && Number(o.affiliate_id),
      created_at: o.created_at })),
    leads: leads.map((l) => ({ id: Number(l.id), ref_code: l.ref_code,
      source: l.source, status: l.status, created_at: l.created_at,
      deleted: !!l.deleted_at, merged: !!l.merged_into_id })),
    requests: requests.map((r) => ({ id: Number(r.id),
      ref_code: r.ref_code, status: r.status, created_at: r.created_at,
      form_name: r.form_name, lead_id: Number(r.lead_id),
      lead_ref: r.lead_ref, lead_deleted: !!r.lead_deleted_at })),
    payments: payments.map((p) => ({ ...p, id: Number(p.id),
      opportunity_id: p.opportunity_id && Number(p.opportunity_id) })) };
}

async function updateCustomer(req, id, input = {}) {
  gate(req);
  await tx(async (db) => {
    const c = await customerRow(db, req, id);
    const changes = {};
    if (input.name !== undefined) {
      const v = cleanText(input.name, 160);
      if (!v) S.fail(400, 'name is required');
      changes.name = v;
    }
    if (input.company_name !== undefined) {
      changes.company_name = cleanText(input.company_name, 160);
    }
    if (input.kind !== undefined) {
      if (!['person', 'company'].includes(input.kind)) {
        S.fail(400, 'kind must be person or company');
      }
      changes.kind = input.kind;
    }
    if (input.status !== undefined) {
      if (!CUST_STATUSES.includes(input.status)) {
        S.fail(400, `status must be one of ${CUST_STATUSES.join(', ')}`);
      }
      changes.status = input.status;
    }
    if (input.notes !== undefined) {
      changes.notes = cleanText(input.notes, 4000);
    }
    if (input.email !== undefined) {
      const e = input.email ? String(input.email).trim().toLowerCase() : null;
      if (e && !FORMATS.email(e)) S.fail(400, 'invalid email');
      changes.email = e;
    }
    if (input.phone !== undefined) {
      const p = input.phone ? normPhone(input.phone) : null;
      if (input.phone && !p) S.fail(400, 'invalid phone');
      changes.phone = p;
    }
    if (!Object.keys(changes).length) return;
    const keys = Object.keys(changes);
    await db.query(
      `UPDATE customers SET ${keys.map((k, i) => `${k}=$${i + 3}`).join(', ')},
         updated_at=now() WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, c.id, ...keys.map((k) => changes[k])]);
    await audit(db, req, 'customer.update', { entity_id: Number(c.id),
      before: Object.fromEntries(keys.map((k) => [k, c[k]])),
      after: changes });
  });
  return getCustomer(req, id);
}

async function deleteCustomer(req, id, x = {}) {
  gate(req);
  manager(req);
  const reason = cleanText(x.reason, 500);
  if (!reason) S.fail(400, 'delete reason is required');
  await tx(async (db) => {
    const c = await customerRow(db, req, id, { allowDeleted: true });
    if (c.deleted_at) S.fail(409, 'customer is already deleted', 'conflict');
    const one = async (sql, args) =>
      Number((await db.query(sql, args)).rows[0].count);
    const open = await one(
      `SELECT count(*) FROM opportunities
        WHERE customer_id=$1 AND tenant_id=$2 AND status='open'`,
      [c.id, req.tenant.id]);
    const live = await one(
      `SELECT count(*) FROM payment_records WHERE customer_id=$1
         AND tenant_id=$2
         AND status IN ('pending','confirmed','partially_refunded')`,
      [c.id, req.tenant.id]);
    const inv = await one(
      `SELECT count(*) FROM invoices WHERE customer_id=$1 AND tenant_id=$2
         AND status IN ('issued','partially_paid')`,
      [c.id, req.tenant.id]);
    const com = await one(
      `SELECT count(*) FROM commission_records c
         JOIN referrals r ON r.id=c.referral_id
        WHERE r.customer_id=$1
          AND c.status IN ('pending','under_review','approved','payable')`,
      [c.id]);
    if (open || live || inv || com) {
      S.fail(409, `cannot delete: ${open} open opportunities, ${live} live payments, ${inv} outstanding invoices and ${com} open commissions. Close or settle them first.`, 'money_attached');
    }
    await db.query(
      `UPDATE customers SET deleted_at=now(), deleted_by=$3,
         delete_reason=$4, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, c.id, actorOf(req), reason]);
    await audit(db, req, 'customer.delete', { entity_id: Number(c.id),
      before: { name: c.name, status: c.status },
      after: { deleted: true, reason } });
  });
  return { ok: true };
}

async function restoreCustomer(req, id) {
  gate(req);
  manager(req);
  await tx(async (db) => {
    const c = await customerRow(db, req, id, { allowDeleted: true });
    if (!c.deleted_at) S.fail(409, 'customer is not deleted', 'conflict');
    if (c.purged_at) {
      S.fail(409, 'this record was purged after 90 days in the trash and can no longer be restored', 'purged');
    }
    const clash = (await db.query(
      `SELECT id FROM customers
        WHERE tenant_id=$4 AND id<>$1 AND deleted_at IS NULL
          AND (($2::text IS NOT NULL AND lower(email)=lower($2))
            OR ($3::text IS NOT NULL AND phone=$3)) LIMIT 1`,
      [c.id, c.email, c.phone, req.tenant.id])).rows[0];
    if (clash) {
      S.fail(409, `a live customer #${clash.id} already carries this email/phone; restoring would duplicate it`, 'duplicate');
    }
    await db.query(
      `UPDATE customers SET deleted_at=NULL, deleted_by=NULL,
         delete_reason=NULL, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, c.id]);
    await audit(db, req, 'customer.restore', { entity_id: Number(c.id),
      after: { deleted: false } });
  });
  return getCustomer(req, id);
}

async function setOpportunityStatus(req, id, status) {
  gate(req);
  if (!['open', 'won', 'lost'].includes(status)) {
    S.fail(400, 'status must be open, won or lost');
  }
  return tx(async (db) => {
    const o = (await db.query(
      `SELECT * FROM opportunities WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
      [req.tenant.id, idOf(id) || 0])).rows[0];
    if (!o) notFound('opportunity');
    await db.query(
      'UPDATE opportunities SET status=$2, updated_at=now() WHERE id=$1',
      [o.id, status]);
    await audit(db, req, 'opportunity.status', { entity_id: Number(o.id),
      before: { status: o.status }, after: { status } });
    return { ok: true, id: Number(o.id), status };
  });
}

function mount(app, A) {
  app.get('/leads', A(async (req) => list(req, req.query)));
  app.post('/leads', A(async (req) => createLead(req, req.body || {})));
  app.get('/leads/export.csv', async (req, res, next) => {
    try {
      const csv = await exportCsv(req, req.query);
      res.set({ 'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition':
          `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store' }).send(csv);
    } catch (e) { next(e); }
  });
  app.get('/leads/assignees', A(async (req) => assignees(req)));
  app.post('/leads/check-duplicate',
    A(async (req) => checkDuplicate(req, req.body || {})));
  app.get('/leads/board', A(async (req) => board(req, req.query)));
  app.get('/leads/metrics', A(async (req) => metrics(req, req.query)));
  app.get('/leads/:ref', A(async (req) => get(req, req.params.ref)));
  app.get('/leads/:ref/profile',
    A(async (req) => profile(req, req.params.ref)));
  app.patch('/leads/:ref',
    A(async (req) => update(req, req.params.ref, req.body || {})));
  app.post('/leads/:ref/notes',
    A(async (req) => addNote(req, req.params.ref, (req.body || {}).body)));
  app.post('/leads/:ref/convert',
    A(async (req) => convert(req, req.params.ref, req.body || {})));
  app.post('/leads/:ref/merge',
    A(async (req) => merge(req, req.params.ref, req.body || {})));
  app.post('/leads/:ref/delete',
    A(async (req) => deleteLead(req, req.params.ref, req.body || {})));
  app.post('/leads/:ref/restore',
    A(async (req) => restoreLead(req, req.params.ref)));
  app.post('/leads/:ref/archive',
    A(async (req) => archiveLead(req, req.params.ref, req.body || {})));
  app.post('/leads/:ref/unarchive',
    A(async (req) => unarchiveLead(req, req.params.ref)));
  app.post('/leads/:ref/events',
    A(async (req) => logEvent(req, req.params.ref, req.body || {})));
  app.post('/leads/:ref/reminders',
    A(async (req) => createReminder(req, req.params.ref, req.body || {})));
  app.patch('/leads/:ref/reminders/:rid',
    A(async (req) => updateReminder(
      req, req.params.ref, req.params.rid, req.body || {})));
  app.get('/leads/:ref/drafts',
    A(async (req) => drafts(req, req.params.ref)));
  app.get('/interaction-refs/:code',
    A(async (req) => lookupRef(req, req.params.code)));
  app.get('/customers/:id', A(async (req) => getCustomer(req, req.params.id)));
  app.patch('/customers/:id',
    A(async (req) => updateCustomer(req, req.params.id, req.body || {})));
  app.post('/customers/:id/delete',
    A(async (req) => deleteCustomer(req, req.params.id, req.body || {})));
  app.post('/customers/:id/restore',
    A(async (req) => restoreCustomer(req, req.params.id)));
  app.post('/opportunities/:id/status',
    A(async (req) => setOpportunityStatus(
      req, req.params.id, (req.body || {}).status)));
}

module.exports = { mount, list, board, metrics, get, profile, update,
  addNote, convert, merge, deleteLead, restoreLead, archiveLead,
  unarchiveLead, createLead, checkDuplicate, logEvent, createReminder,
  updateReminder, drafts, lookupRef, exportCsv, assignees, getCustomer,
  updateCustomer, deleteCustomer, restoreCustomer, setOpportunityStatus,
  present, filters };
