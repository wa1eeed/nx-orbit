'use strict';
/* Notifications (Spec §51, §53). Business events arrive through the outbox; rules
 * (editable in /admin) decide who hears about them and on which channel.
 *  - in_app: rows in `notifications` for every active user holding a rule role.
 *  - email:  via services/mailer (Resend). Each (event, rule, recipient) delivery
 *            is logged once; a failed send throws so the outbox retries it, and
 *            recipients that already got it are skipped on the retry.
 * Team emails go only to the recipients the rule configures (roles, extra
 * addresses, assignee; MAIL_ADMIN when an active email rule resolves to
 * nobody) and carry the details the team needs to act. Owner 6.136: admin
 * notification email has no CTA button (the in-app notice keeps its link),
 * and CRM notices are re-checked at delivery time so a lead/request that
 * was deleted, archived or merged after the event was queued is suppressed.
 * Marketer-facing emails are separate and carry no customer data. */
const { query, tx } = require('../../db/pool');
const { on } = require('../../core/events');
const { requirePerm } = require('../../core/actor');
const { audit } = require('../../core/audit');
const { FORMATS } = require('../../core/schema');
const { HttpError } = require('../../lib/http');
const mailer = require('../../services/mailer');
const RS = require('./reminder-settings');
const config = require('../../config');
// readable Arabic text for notices (journey test): statuses in words, amounts as "1,150.00 ريال"
const REF_AR = { interested_lead: 'عميل مهتم', under_review: 'قيد المراجعة', qualified: 'مؤهل', in_progress: 'قيد التنفيذ', awaiting_payment: 'بانتظار الدفع', successful: 'ناجحة', rejected: 'مرفوضة', cancelled: 'ملغاة', reversed: 'معكوسة' };
const amt = (v, c) => `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c === 'SAR' ? 'ريال' : c}`;

const fail = (s, m, c) => { throw new HttpError(s, m, c); };
const EVENT_TYPES = ['request.received', 'request.reply', 'request.stale', 'request.email_problem', 'lead.created', 'lead.stale', 'lead.reminder', 'lead.reply', 'lead.email_problem', 'referral.registered', 'affiliate.registered', 'payment.recorded', 'referral.successful', 'commission.created', 'withdrawal.requested', 'withdrawal.approved', 'withdrawal.rejected', 'withdrawal.paid', 'withdrawal.cancelled', 'content.problem', 'content.review', 'command.done', 'executor.changed', 'health.problem', 'backup.problem', 'media.orphan_expiring'];
const siteUrl = () => (process.env.SITE_URL || 'https://orbit.nx.sa').replace(/\/$/, '');
// Owner 6.137: instead of a button, every admin email ends with a plain note
// naming the dashboard section and page where the details live.
function whereNote(type, link) {
  const l = String(link || '');
  const W = (section, page) => `يمكنك الاطلاع على التفاصيل عبر قسم ${section}، صفحة ${page}.`;
  if (l.includes('/content/blog') && l.includes('tab=runs')) return W('المحتوى', 'المدونة، تبويب سجل التشغيل');
  if (l.includes('/content/social') && l.includes('tab=runs')) return W('المحتوى', 'السوشال ميديا، تبويب سجل التشغيل');
  if (l.includes('/content/blog') && l.includes('tab=social')) return W('المحتوى', 'المدونة، تبويب نشر المقالات في السوشال');
  if (l.includes('/content/blog') && l.includes('tab=guides')) return W('المحتوى', 'المدونة، تبويب التعليمات');
  if (l.includes('/content/social') && l.includes('tab=guides')) return W('المحتوى', 'السوشال ميديا، تبويب التعليمات');
  if (l.includes('/content/blog')) return W('المحتوى', 'المدونة');
  if (l.includes('/content/social')) return W('المحتوى', 'السوشال ميديا');
  if (l.includes('/commands')) return W('المحتوى', 'الأوامر');
  if (l.includes('/ai')) return W('النظام', 'الذكاء الاصطناعي واتصالات MCP');
  if (l.includes('/requests')) return W('المبيعات', 'الطلبات');
  if (l.includes('/leads')) return W('المبيعات', 'إدارة العملاء المحتملين');
  if (l.includes('/affiliates')) return W('شركاء التسويق', 'المسوقون');
  if (l.includes('/payments')) return W('المالية', 'المدفوعات');
  if (l.includes('/commissions')) return W('المالية', 'العمولات');
  if (l.includes('/payouts')) return W('المالية', 'الصرف والسحب');
  if (l.includes('/media')) return W('المحتوى', 'مكتبة الوسائط، تبويب الملفات اليتيمة');
  if (l.includes('/health')) return W('النظام', 'حالة المنصة');
  return W('النظرة العامة', 'الإشعارات');
}
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Delivery-time suppression (owner 6.136): producers already skip deleted /
// archived / merged records, but an event can sit in the outbox (or retry
// after a failed send) while the record is deleted or archived. Re-check
// here so no admin email or in-app notice is delivered for it afterwards.
const leadGone = (l) => !l || !!l.deleted_at || !!l.archived_at || !!l.merged_into_id;
async function requestGone(submissionId) {
  if (!submissionId) return true;
  const r = (await query(`SELECT s.deleted_at, l.deleted_at AS lead_deleted_at, l.archived_at AS lead_archived_at, l.merged_into_id
    FROM form_submissions s LEFT JOIN hub_leads l ON l.id=s.lead_id WHERE s.id=$1`, [submissionId])).rows[0];
  return !r || !!r.deleted_at || !!r.lead_deleted_at || !!r.lead_archived_at || !!r.merged_into_id;
}

// A tenant's lead notices go to that tenant (bell + email), never to the
// platform team: the payload/row tenant decides, and the link opens the
// tenant panel. Platform leads keep the admin link and rules exactly.
let platformTenantCache = null;
async function platformTenantId() {
  if (!platformTenantCache) {
    const r = (await query("SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0];
    platformTenantCache = r ? Number(r.id) : null;
  }
  return platformTenantCache;
}
const isTenantLead = (l) => !!(l && l.tenant_id
  && platformTenantCache && Number(l.tenant_id) !== platformTenantCache);
const leadLink = (l, id) => (isTenantLead(l) ? `#/leads/${id}` : `/admin/#/leads/${id}`);
// A row owned by a non-platform tenant notifies that business through its
// own rules and panel links, never the platform team (migration 091).
const tenantRow = (row) => !!(row && row.tenant_id && platformTenantCache
  && Number(row.tenant_id) !== platformTenantCache);
const tenantFields = (row, link, assignedTenantUserId) => (tenantRow(row)
  ? { tenantId: Number(row.tenant_id), link,
      tenantUserId: assignedTenantUserId ? Number(assignedTenantUserId) : null }
  : {});

async function describe(ev) {
  await platformTenantId();
  const p = ev.payload || {};
  if (ev.type === 'request.received') {
    const R = require('../requests/service');
    const r = (await query(`SELECT s.id, s.tenant_id FROM form_submissions s WHERE s.id=$1`, [p.submission_id])).rows[0];
    if (!r) return null;
    // A tenant's request (storefront inquiry or their own form) notifies
    // that business only — bell + email to its owner/admins and the form's
    // own notify_emails when the form belongs to the same tenant. It never
    // reaches platform rules or platform addresses (forms parity).
    if (r.tenant_id && platformTenantCache
        && Number(r.tenant_id) !== platformTenantCache) {
      if (await requestGone(p.submission_id)) return null;
      const t = (await query(
        `SELECT s.id, s.ref_code, s.data, s.tenant_id, f.name AS form_name,
                f.settings AS form_settings, f.tenant_id AS form_tenant_id,
                l.name AS lead_name, l.company AS lead_company
           FROM form_submissions s JOIN forms f ON f.id=s.form_id
           LEFT JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=s.tenant_id
          WHERE s.id=$1 AND s.tenant_id=$2`, [r.id, r.tenant_id])).rows[0];
      if (!t) return null;
      const d = t.data || {};
      const name = d.name || t.lead_name || 'عميل';
      const company = d.company || t.lead_company || null;
      const rows = [['رقم الطلب', t.ref_code], ['النموذج', t.form_name],
        ['الاسم', name], ['المنشأة', company], ['الجوال', d.phone || null],
        ['البريد', d.email || null],
        ...Object.entries(d)
          .filter(([k]) => !['name', 'email', 'phone', 'company', 'message', 'interest'].includes(k))
          .slice(0, 8)
          .map(([k, v]) => [k, Array.isArray(v) ? v.join('، ') : String(v)])];
      return { title: `طلب جديد ${t.ref_code}: ${t.form_name}`,
        mailTitle: `طلب جديد: ${t.form_name}`,
        body: `${name}${company ? ` من ${company}` : ''} أرسل طلباً من نموذج «${t.form_name}».`,
        link: `#/orders/${t.id}`, assigned: null, tenantId: Number(t.tenant_id),
        extraEmails: Number(t.form_tenant_id) === Number(t.tenant_id)
          ? ((t.form_settings || {}).notify_emails || []) : [],
        rows, sections: [{ title: 'تفاصيل الطلب', rows }],
        customer: null, quote: d.message || null,
        badge: `طلب جديد · ${t.ref_code}`,
        subject: `طلب جديد ${t.ref_code}: ${t.form_name} · ${name}` };
    }
    const q = await R.get(require('../../core/actor').systemActor('notifications'), r.id).catch(() => null);
    if (!q || q.deleted_at || await requestGone(p.submission_id)) return null;
    const c = q.customer; const v = q.visit || {}; const ss = v.session || {}; const dv = v.device || {};
    const dur = (n) => (n == null ? null : n < 60 ? `${n} ث` : n < 3600 ? `${Math.round(n / 60)} د` : `${Math.round(n / 3600)} س`);
    const DEVN = { mobile: 'جوال', tablet: 'جهاز لوحي', desktop: 'كمبيوتر' };
    const rows = [['رقم الطلب', q.ref_code], ['نوع الطلب', q.type], ['المصدر', `${q.source.label}: ${q.source.title}`], ['الصفحة', q.source.path ? siteUrl() + q.source.path : null],
      ['الاسم', c.name], ['المنشأة', c.company], ['الجوال', c.phone], ['البريد', c.email],
      ...q.answers.filter(a => !['name', 'email', 'phone', 'company', 'message', 'interest'].includes(a.key)).slice(0, 8).map(a => [a.label, a.value]),
      ['المسوق', q.affiliate_name], ['عميل سابق', q.known_customer ? `نعم، أُضيف إلى سجله ${q.lead ? q.lead.ref_code : ''}` : null]];
    const answers = q.answers.filter(a => !['name', 'email', 'phone', 'company', 'message', 'interest', 'site_form'].includes(a.key)).slice(0, 10).map(a => [a.label, a.value]);
    const sections = [
      { title: 'تفاصيل الطلب', rows: [['رقم الطلب', q.ref_code], ['نوع الطلب', q.type], ...answers] },
      { title: 'من أين وصل', rows: [['المصدر', `${q.source.label}: ${q.source.title}`], ['الصفحة', q.source.path ? siteUrl() + q.source.path : null],
        ['القناة', v.channel ? v.channel.label : null], ['صفحة الدخول', ss.landing || (v.visit && v.visit.landing_path) || null],
        ['الجهاز', [DEVN[dv.type], dv.os, dv.browser].filter(Boolean).join(' · ') || null], ['داخل تطبيق', dv.in_app || null],
        ['المسوق', q.affiliate_name], ['عميل سابق', q.known_customer ? `نعم، أُضيف إلى سجله ${q.lead ? q.lead.ref_code : ''}` : null]] },
    ];
    const pagesN = (v.pages || []).length;
    const stats = [['قبل الإرسال', dur(ss.secs_before_submit)], ['صفحات تصفحها', pagesN ? String(pagesN) : null], ['زياراته', v.visitor ? String(v.visitor.visits) : null], ['الجهاز', DEVN[dv.type] || null]];
    return { title: `طلب جديد ${q.ref_code}: ${q.type}`, mailTitle: `طلب جديد: ${q.type}`, body: `${c.name || 'عميل'}${c.company ? ` من ${c.company}` : ''} أرسل طلباً من ${q.source.title}.`,
      link: `/admin/#/requests/${q.id}`, assigned: null, extraEmails: [], rows, sections, stats, customer: c, quote: q.message,
      badge: `${q.known_customer ? 'عميل سابق' : 'طلب جديد'} · ${q.ref_code}`, subject: `طلب جديد ${q.ref_code}: ${q.type}${c.name ? ` · ${c.name}` : ''}` };
  }
  if (ev.type === 'request.reply') {
    const sub = (await query(`SELECT s.tenant_id, s.ref_code, s.assigned_tenant_user_id,
        s.data, m.from_addr, m.subject, m.body_text
      FROM form_submissions s LEFT JOIN request_messages m ON m.id=$2
      WHERE s.id=$1`, [p.submission_id, p.message_id || 0])).rows[0];
    if (tenantRow(sub)) {
      if (await requestGone(p.submission_id)) return null;
      const name = (sub.data || {}).name || sub.from_addr || 'عميل';
      return { title: `رد من العميل على ${sub.ref_code}: ${name}`,
        mailTitle: `${name} رد على رسالتك`,
        body: `رد على الطلب ${sub.ref_code}. الرد ظاهر في صفحة الطلب في لوحتك.`,
        extraEmails: [], quote: sub.body_text || '(رسالة بدون نص)', quoteTitle: 'رد العميل',
        sections: [{ title: 'الطلب', rows: [['رقم الطلب', sub.ref_code],
          ['الموضوع', sub.subject], ['من', sub.from_addr]] }],
        badge: `رد جديد · ${sub.ref_code}`, subject: `رد من ${name} على ${sub.ref_code}`,
        ...tenantFields(sub, `#/orders/${p.submission_id}`, sub.assigned_tenant_user_id) };
    }
    const R = require('../requests/service');
    const q = await R.get(require('../../core/actor').systemActor('notifications'), p.submission_id).catch(() => null);
    if (!q || q.deleted_at || await requestGone(p.submission_id)) return null;
    const m = q.messages.find(x => x.id === p.message_id) || q.messages.filter(x => x.direction === 'in').pop();
    if (!m) return null;
    const c = q.customer;
    return { title: `رد من العميل على ${q.ref_code}: ${c.name || m.from || 'عميل'}`, mailTitle: `${c.name || 'العميل'} رد على رسالتك`,
      body: `رد على الطلب ${q.ref_code} (${q.type}). الرد ظاهر في صفحة الطلب وأُعيد فتحه.`,
      link: `/admin/#/requests/${q.id}`, assigned: q.assigned_to || null, extraEmails: [], customer: c, quote: m.body || '(رسالة بدون نص)', quoteTitle: 'رد العميل',
      sections: [{ title: 'الطلب', rows: [['رقم الطلب', q.ref_code], ['نوع الطلب', q.type], ['الموضوع', m.subject], ['من', m.from], ['المسؤول', q.assigned_email]] }],
      badge: `رد جديد · ${q.ref_code}`, subject: `رد من ${c.name || m.from || 'العميل'} على ${q.ref_code}` };
  }
  if (ev.type === 'request.email_problem') {
    const sub = (await query(`SELECT s.tenant_id, s.ref_code, s.assigned_tenant_user_id,
        s.data, m.subject, m.to_addr, m.error
      FROM form_submissions s LEFT JOIN request_messages m ON m.id=$2
      WHERE s.id=$1`, [p.submission_id, p.message_id || 0])).rows[0];
    if (tenantRow(sub)) {
      if (await requestGone(p.submission_id)) return null;
      const R0 = require('../requests/service');
      const what = R0.EV_AR[p.type] || p.type;
      const name = (sub.data || {}).name || (sub.data || {}).email || 'العميل';
      return { title: `رسالتنا لم تصل إلى ${name} (${sub.ref_code})`, mailTitle: what,
        body: `رسالة الطلب ${sub.ref_code} إلى ${(sub.data || {}).email || sub.to_addr || ''}: ${what}. تواصل مع العميل بالجوال أو واتساب، أو تحقق من عنوانه.`,
        extraEmails: [],
        sections: [{ title: 'الرسالة', rows: [['رقم الطلب', sub.ref_code],
          ['الموضوع', sub.subject], ['إلى', sub.to_addr], ['ما حدث', what], ['السبب', sub.error]] }],
        badge: `تنبيه بريد · ${sub.ref_code}`, subject: `${what}: ${sub.ref_code}`,
        ...tenantFields(sub, `#/orders/${p.submission_id}`, sub.assigned_tenant_user_id) };
    }
    const R = require('../requests/service');
    const q = await R.get(require('../../core/actor').systemActor('notifications'), p.submission_id).catch(() => null);
    if (!q || q.deleted_at || await requestGone(p.submission_id)) return null;
    const m = q.messages.find(x => x.id === p.message_id) || {};
    const what = R.EV_AR[p.type] || p.type; const c = q.customer;
    const why = (m.delivery && ((m.delivery.bounced && m.delivery.bounced.message) || (m.delivery.failed && m.delivery.failed.reason))) || m.error || null;
    return { title: `رسالتنا لم تصل إلى ${c.name || c.email || 'العميل'} (${q.ref_code})`, mailTitle: what,
      body: `رسالة الطلب ${q.ref_code} إلى ${c.email || ''}: ${what}. تواصل مع العميل بالجوال أو واتساب، أو تحقق من عنوانه.`,
      link: `/admin/#/requests/${q.id}`, assigned: q.assigned_to || null, extraEmails: [], customer: c,
      sections: [{ title: 'الرسالة', rows: [['رقم الطلب', q.ref_code], ['الموضوع', m.subject], ['إلى', m.to], ['ما حدث', what], ['السبب', why]] }],
      badge: `تنبيه بريد · ${q.ref_code}`, subject: `${what}: ${q.ref_code}` };
  }
  if (ev.type === 'media.orphan_expiring') {
    const tenant = p.tenant_id && p.tenant_id !== (await require('../content/scope').platformTenantId());
    return { title: 'ملف وسائط يتيم سيُحذف تلقائيًا قريبًا', mailTitle: 'تنبيه حذف ملف يتيم',
      body: `ملف لا ترتبط به أي صفحة حية سيُحذف من R2 بعد ${p.days_left || 7} أيام ما لم تحتفظ به من مكتبة الوسائط، تبويب الملفات اليتيمة.`,
      link: tenant ? '/app/#/media?tab=orphans' : '/admin/#/media?tab=orphans', assigned: null, extraEmails: [],
      sections: [{ title: 'الملف', rows: [['الرابط', p.url], ['الأيام المتبقية', p.days_left]] }],
      badge: 'تنبيه وسائط', subject: 'ملف يتيم سيُحذف تلقائيًا من R2 قريبًا' };
  }
  if (ev.type === 'lead.stale') {
    const l = (await query(`SELECT ref_code, name, company, interest, status, assigned_to, assigned_tenant_user_id, tenant_id, next_follow_up_at, deleted_at, archived_at, merged_into_id FROM hub_leads WHERE id=$1`, [p.lead_id])).rows[0];
    if (leadGone(l) || !['new', 'contacted', 'qualified', 'proposal', 'negotiation'].includes(l.status)) return null;
    const byDate = p.kind === 'follow_up';
    return { title: `تذكير بمتابعة العميل المحتمل ${l.ref_code}`, mailTitle: 'عميل محتمل يحتاج متابعة',
      body: byDate ? `حان موعد متابعة ${l.name || 'عميل محتمل'}${l.company ? ` من ${l.company}` : ''}. افتح ملفه وحدّث حالته أو موعد المتابعة.`
        : `لا حركة على ${l.name || 'عميل محتمل'}${l.company ? ` من ${l.company}` : ''} منذ أكثر من ${p.idle_days || 7} أيام. افتح ملفه وتابعه أو أغلقه.`,
      link: leadLink(l, p.lead_id), assigned: l.assigned_to, tenantId: Number(l.tenant_id),
      tenantUserId: l.assigned_tenant_user_id && Number(l.assigned_tenant_user_id), extraEmails: [],
      sections: [{ title: 'العميل المحتمل', rows: [['المرجع', l.ref_code], ['الاسم', l.name], ['المنشأة', l.company], ['مهتم بـ', l.interest]] }],
      badge: `تذكير متابعة · ${l.ref_code}`, subject: `تذكير: متابعة العميل المحتمل ${l.ref_code}` };
  }
  if (ev.type === 'lead.reply') {
    const l = (await query(`SELECT ref_code, name, company, assigned_to, assigned_tenant_user_id, tenant_id, deleted_at, archived_at, merged_into_id FROM hub_leads WHERE id=$1`, [p.lead_id])).rows[0];
    const m = (await query(`SELECT from_addr, subject, body_text FROM lead_messages WHERE id=$1`, [p.message_id])).rows[0];
    if (leadGone(l) || !m) return null;
    return { title: `رد بالبريد من ${l.name || m.from_addr || 'عميل محتمل'} (${l.ref_code})`, mailTitle: `${l.name || 'العميل'} رد على رسالتك`,
      body: `رد ${l.name || 'العميل المحتمل'}${l.company ? ` من ${l.company}` : ''} على رسالتك بالبريد. الرد ظاهر في تبويب المراسلات في ملفه.`,
      link: leadLink(l, p.lead_id), assigned: l.assigned_to, extraEmails: [], quote: m.body_text || '(رسالة بدون نص)', quoteTitle: 'رد العميل',
      ...(tenantRow(l) ? { tenantId: Number(l.tenant_id),
        tenantUserId: l.assigned_tenant_user_id && Number(l.assigned_tenant_user_id) } : {}),
      sections: [{ title: 'العميل المحتمل', rows: [['المرجع', l.ref_code], ['الاسم', l.name], ['المنشأة', l.company], ['الموضوع', m.subject], ['من', m.from_addr]] }],
      badge: `رد جديد · ${l.ref_code}`, subject: `رد من ${l.name || m.from_addr || 'عميل محتمل'} على رسالتك` };
  }
  if (ev.type === 'lead.email_problem') {
    const l = (await query(`SELECT ref_code, name, email, assigned_to, assigned_tenant_user_id, tenant_id, deleted_at, archived_at, merged_into_id FROM hub_leads WHERE id=$1`, [p.lead_id])).rows[0];
    const o = (await query(`SELECT subject, to_addr, error, delivery FROM outbound_emails WHERE id=$1`, [p.outbound_id])).rows[0];
    if (leadGone(l) || !o) return null;
    const R = require('../requests/service'); const what = R.EV_AR[p.type] || p.type;
    return { title: `رسالتنا لم تصل إلى ${l.name || o.to_addr} (${l.ref_code})`, mailTitle: what,
      body: `رسالة إلى ${o.to_addr}: ${what}. تواصل مع العميل بالجوال أو واتساب، أو تحقق من عنوانه.`,
      link: leadLink(l, p.lead_id), assigned: l.assigned_to, extraEmails: [],
      ...(tenantRow(l) ? { tenantId: Number(l.tenant_id),
        tenantUserId: l.assigned_tenant_user_id && Number(l.assigned_tenant_user_id) } : {}),
      sections: [{ title: 'الرسالة', rows: [['المرجع', l.ref_code], ['الموضوع', o.subject], ['إلى', o.to_addr], ['ما حدث', what], ['السبب', o.error]] }],
      badge: `تنبيه بريد · ${l.ref_code}`, subject: `${what}: ${l.ref_code}` };
  }
  if (ev.type === 'lead.reminder') {
    const r = (await query(`SELECT r.body AS reminder_body, r.due_at, r.done_at, l.ref_code, l.name, l.company, l.interest, l.assigned_to, l.assigned_tenant_user_id, l.tenant_id, l.deleted_at, l.archived_at, l.merged_into_id
      FROM lead_reminders r JOIN hub_leads l ON l.id=r.lead_id WHERE r.id=$1`, [p.reminder_id])).rows[0];
    if (!r || r.done_at || leadGone(r)) return null;
    const due = new Date(r.due_at).toLocaleString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' });
    return { title: `تذكير بمتابعة العميل المحتمل ${r.ref_code}`, mailTitle: 'حان موعد تذكير متابعة',
      body: `حان موعد التذكير الخاص بـ${r.name || 'عميل محتمل'}${r.company ? ` من ${r.company}` : ''}${r.reminder_body ? `: ${r.reminder_body}` : ''}. افتح ملفه وتابعه أو حدّث التذكير.`,
      link: leadLink(r, p.lead_id), assigned: r.assigned_to, tenantId: Number(r.tenant_id),
      tenantUserId: r.assigned_tenant_user_id && Number(r.assigned_tenant_user_id), extraEmails: [],
      sections: [{ title: 'العميل المحتمل', rows: [['المرجع', r.ref_code], ['الاسم', r.name], ['المنشأة', r.company], ['مهتم بـ', r.interest], ['موعد التذكير', due], ['نص التذكير', r.reminder_body]] }],
      badge: `تذكير متابعة · ${r.ref_code}`, subject: `تذكير: متابعة العميل المحتمل ${r.ref_code}` };
  }
  if (ev.type === 'request.stale') {
    const sub = (await query(`SELECT tenant_id, lead_id, ref_code, status, data, created_at,
        assigned_tenant_user_id FROM form_submissions WHERE id=$1`,
      [p.submission_id])).rows[0];
    // Tenant requests, and any request with no linked lead (the admin
    // detail 404s those), are described from the submission itself.
    if (sub && (tenantRow(sub) || !sub.lead_id)) {
      if (await requestGone(p.submission_id)
          || (p.kind !== 'follow_up' && sub.status !== 'new')) return null;
      const d = sub.data || {};
      const name = d.name || 'عميل';
      return { title: `تذكير: الطلب ${sub.ref_code} ما زال بلا رد`,
        mailTitle: 'طلب ما زال بانتظار أول رد',
        body: p.kind === 'follow_up'
          ? `حان موعد متابعة طلب ${name}${d.company ? ` من ${d.company}` : ''}. افتح الطلب في لوحتك وتابع العميل أو حدّث موعد المتابعة.`
          : `طلب ${name}${d.company ? ` من ${d.company}` : ''} وصل منذ أكثر من ${p.business_days || 1} يوم عمل وما زال جديداً. افتح الطلب في لوحتك ورد على العميل أو حدّث حالته.`,
        extraEmails: [], quote: d.message || null,
        sections: [{ title: 'الطلب', rows: [['رقم الطلب', sub.ref_code],
          ['الاسم', d.name], ['المنشأة', d.company], ['الجوال', d.phone], ['البريد', d.email]] }],
        badge: `تذكير متابعة · ${sub.ref_code}`,
        subject: `تذكير: الطلب ${sub.ref_code} ما زال بلا رد`,
        ...(tenantRow(sub)
          ? tenantFields(sub, `#/orders/${p.submission_id}`, sub.assigned_tenant_user_id)
          : { link: `/admin/#/requests/${p.submission_id}`, assigned: null }) };
    }
    const R = require('../requests/service');
    const q = await R.get(require('../../core/actor').systemActor('notifications'), p.submission_id).catch(() => null);
    if (!q || q.deleted_at || await requestGone(p.submission_id) || (p.kind !== 'follow_up' && q.status !== 'new')) return null; // answered, moved on, deleted or archived since the reminder was raised
    const c = q.customer;
    const arrived = new Date(q.created_at).toLocaleString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' });
    return { title: `تذكير: الطلب ${q.ref_code} ما زال بلا رد`, mailTitle: 'طلب ما زال بانتظار أول رد',
      body: p.kind === 'follow_up' ? `حان موعد متابعة طلب ${c.name || 'عميل'}${c.company ? ` من ${c.company}` : ''}. افتح الطلب وتابع العميل أو حدّث موعد المتابعة.` : `طلب ${c.name || 'عميل'}${c.company ? ` من ${c.company}` : ''} وصل منذ أكثر من ${p.business_days || 1} يوم عمل وما زال جديداً. افتح الطلب ورد على العميل أو حدّث حالته.`,
      link: `/admin/#/requests/${q.id}`, assigned: q.assigned_to || null, extraEmails: [], customer: c, quote: q.message,
      sections: [{ title: 'الطلب', rows: [['رقم الطلب', q.ref_code], ['نوع الطلب', q.type], ['وصل في', arrived], ['الحالة', 'جديد'], ['المسؤول', q.assigned_email]] }],
      badge: `تذكير متابعة · ${q.ref_code}`, subject: `تذكير: الطلب ${q.ref_code} ما زال بلا رد${c.name ? ` · ${c.name}` : ''}` };
  }
  if (ev.type === 'lead.created') {
    const l = (await query(`SELECT l.ref_code, l.source, l.interest, l.assigned_to, l.assigned_tenant_user_id, l.tenant_id, l.deleted_at, l.archived_at, l.merged_into_id, p.slug, (SELECT f.settings FROM form_submissions s JOIN forms f ON f.id=s.form_id WHERE s.lead_id=l.id AND s.tenant_id=l.tenant_id ORDER BY s.id LIMIT 1) AS form_settings, (SELECT f.tenant_id FROM form_submissions s JOIN forms f ON f.id=s.form_id WHERE s.lead_id=l.id AND s.tenant_id=l.tenant_id ORDER BY s.id LIMIT 1) AS form_tenant_id
      FROM hub_leads l LEFT JOIN landing_pages p ON p.id=l.page_id WHERE l.id=$1`, [p.lead_id])).rows[0];
    if (leadGone(l)) return null;
    const where = l.slug ? ` · /landing/${l.slug}/` : '';
    return { title: `عميل محتمل جديد ${l.ref_code}`, body: `المصدر: ${l.source}${where}${l.interest ? ` · ${l.interest}` : ''}${p.referral ? ' · عن طريق مسوق' : ''}`,
      link: leadLink(l, p.lead_id), assigned: l.assigned_to, tenantId: Number(l.tenant_id),
      tenantUserId: l.assigned_tenant_user_id && Number(l.assigned_tenant_user_id),
      // notify_emails are honored only when the form belongs to the same
      // tenant as the lead (a tenant's own form) or is a platform form on
      // a platform lead; a shared form's platform addresses never receive
      // a tenant's lead details.
      extraEmails: (isTenantLead(l)
        ? Number(l.form_tenant_id) === Number(l.tenant_id)
        : l.form_tenant_id == null)
        ? ((l.form_settings || {}).notify_emails || []) : [] };
  }
  if (ev.type === 'referral.registered') {
    const r = (await query(`SELECT r.status, r.tenant_id, ap.display_name, l.ref_code, l.deleted_at, l.archived_at, l.merged_into_id FROM referrals r JOIN affiliate_profiles ap ON ap.id=r.profile_id JOIN hub_leads l ON l.id=r.lead_id WHERE r.id=$1`, [p.referral_id])).rows[0];
    if (leadGone(r)) return null;
    return { title: `إحالة جديدة من ${r.display_name}`, body: `العميل المحتمل ${r.ref_code} · الحالة: ${REF_AR[r.status] || r.status}`, link: `/admin/#/leads/${p.lead_id}`, extraEmails: [], ...tenantFields(r, '#/referrals') };
  }
  if (ev.type === 'affiliate.registered') {
    const a = (await query(`SELECT ap.*, u.email, u.full_name, u.email_verified_at FROM affiliate_profiles ap
      LEFT JOIN users u ON u.id = ap.user_id WHERE ap.id=$1`, [p.profile_id])).rows[0];
    if (!a) return null;
    const TYPE_AR = { individual: 'فرد', company: 'شركة', institution: 'جهة / مؤسسة' };
    const CH_AR = { website: 'موقع إلكتروني', blog: 'مدونة', social_media: 'التواصل الاجتماعي', youtube: 'YouTube', podcast: 'بودكاست',
      email: 'بريد / نشرات', whatsapp: 'واتساب', community: 'مجتمعات رقمية', consulting: 'استشارات وعلاقات مهنية', events: 'فعاليات', paid_ads: 'إعلانات مدفوعة', other: 'أخرى' };
    const STATUS_AR = { pending_verification: 'بانتظار تأكيد البريد', pending_approval: 'بانتظار المراجعة', active: 'نشط',
      suspended: 'موقوف', rejected: 'مرفوض', closed: 'مغلق' };
    const status = STATUS_AR[a.status] || a.status;
    const channels = (a.channels || []).map(c => CH_AR[c] || c);
    const place = [a.city, a.country].filter(Boolean).join('، ');
    const next = a.status === 'pending_verification'
      ? 'أُرسل إليه رابط تأكيد البريد؛ بعد التأكيد يصبح الطلب بانتظار مراجعتك واعتمادك.'
      : a.status === 'pending_approval' ? 'أكّد بريده والطلب بانتظار مراجعتك واعتمادك.'
      : `حالة الطلب الآن: ${status}.`;
    return { title: `طلب انضمام جديد لبرنامج المسوقين: ${a.display_name}`,
      mailTitle: 'طلب انضمام جديد لبرنامج المسوقين',
      body: `سجّل ${a.display_name} في برنامج التسويق بالعمولة. ${next}`,
      link: `/admin/#/affiliates/${p.profile_id}`, extraEmails: [], ...tenantFields(a, `#/affiliates/${p.profile_id}`),
      customer: { name: a.full_name || a.display_name, company: a.company_name, phone: a.phone, email: a.email },
      stats: [['نوع الحساب', TYPE_AR[a.account_type] || a.account_type], ['المكان', place || null],
        ['قنوات التسويق', channels.length ? String(channels.length) : null], ['الحالة', status]],
      sections: [
        { title: 'بيانات المسوق', rows: [['الاسم', a.full_name || a.display_name], ['الجهة', a.company_name],
          ['نوع الحساب', TYPE_AR[a.account_type] || a.account_type], ['البريد الإلكتروني', a.email],
          ['تأكيد البريد', a.email_verified_at ? 'مؤكد' : 'بانتظار التأكيد'], ['الجوال', a.phone],
          ['الدولة', a.country], ['المدينة', a.city], ['لغة الرسائل', a.lang === 'en' ? 'English' : 'العربية'],
          ['إصدار الشروط المقبول', a.terms_version]] },
        { title: 'كيف سيسوّق', rows: [['قنوات التسويق', channels.join('، ') || null], ['الموقع', a.website],
          ['حساباته', (a.social_profiles || []).join(' · ') || null]] },
      ],
      quote: a.experience || null, quoteTitle: 'خبرته كما كتبها',
      badge: `مسوق جديد · ${status}`,
      subject: `طلب انضمام مسوق جديد: ${a.display_name}` };
  }
  // Finance notices carry references and amounts only, never customer contact details.
  if (ev.type === 'payment.recorded') {
    const x = (await query(`SELECT ref, amount, currency, recorded_by, tenant_id FROM payment_records WHERE id=$1`, [p.payment_id])).rows[0];
    if (!x) return null;
    return { title: `دفعة جديدة بانتظار التأكيد ${x.ref}`, body: `${amt(x.amount, x.currency)} · سجّلها ${x.recorded_by}`, link: `/admin/#/payments/${p.payment_id}`, extraEmails: [], ...tenantFields(x, `#/payments/${p.payment_id}`) };
  }
  if (ev.type === 'referral.successful') {
    const x = (await query(`SELECT ap.display_name, pr.ref, r.tenant_id FROM referrals r JOIN affiliate_profiles ap ON ap.id=r.profile_id LEFT JOIN payment_records pr ON pr.id=$2 WHERE r.id=$1`, [p.referral_id, p.payment_id])).rows[0];
    if (!x) return null;
    return { title: `إحالة ناجحة للمسوق ${x.display_name}`, body: `بعد تأكيد الدفعة ${x.ref || ''}`, link: `/admin/#/payments/${p.payment_id}`, extraEmails: [], ...tenantFields(x, '#/referrals') };
  }
  if (ev.type === 'commission.created') {
    const x = (await query(`SELECT c.ref, c.amount, c.currency, c.status, c.tenant_id, ap.display_name FROM commission_records c JOIN affiliate_profiles ap ON ap.id=c.profile_id WHERE c.id=$1`, [p.commission_id])).rows[0];
    if (!x) return null;
    return { title: x.amount == null ? `عمولة تحتاج إعداد قاعدة ${x.ref}` : `عمولة جديدة ${x.ref} بانتظار الاعتماد`,
      body: `${x.display_name}${x.amount == null ? ' · لا توجد قاعدة عمولة معتمدة تنطبق على هذه الدفعة' : ` · ${amt(x.amount, x.currency)}`}`, link: `/admin/#/commissions/${p.commission_id}`, extraEmails: [], ...tenantFields(x, `#/commissions/${p.commission_id}`) };
  }
  if (ev.type.startsWith('withdrawal.')) {
    const x = (await query(`SELECT w.ref, w.amount, w.currency, w.status, w.review_reason, w.tenant_id, ap.display_name
      FROM withdrawal_requests w JOIN affiliate_profiles ap ON ap.id=w.profile_id WHERE w.id=$1`, [p.withdrawal_id])).rows[0];
    if (!x) return null;
    const titles = { 'withdrawal.requested': `طلب سحب جديد ${x.ref} من ${x.display_name}`,
      'withdrawal.approved': `تمت الموافقة على طلب السحب ${x.ref}`,
      'withdrawal.rejected': `تم رفض طلب السحب ${x.ref}`,
      'withdrawal.paid': `تم صرف طلب السحب ${x.ref}`,
      'withdrawal.cancelled': `ألغى المسوق طلب السحب ${x.ref}` };
    return { title: titles[ev.type], body: `${x.display_name} · ${amt(x.amount, x.currency)}${x.review_reason ? ` · ${x.review_reason}` : ''}`,
      link: `/admin/#/payouts`, extraEmails: [], ...tenantFields(x, '#/payouts') };
  }
  if (['content.problem', 'content.review', 'command.done', 'executor.changed'].includes(ev.type)) return require('../content/notices').describe(ev.type, p);
  if (ev.type === 'backup.problem') return { title: 'فشل النسخ الاحتياطي لقاعدة البيانات', body: `${p.detail || ''} افتح صفحة حالة المنصة، بطاقة النسخ الاحتياطي، لمعرفة السبب وإصلاحه ثم اضغط «نسخ الآن».`.trim(),
    link: '/admin/#/health', extraEmails: [], badge: 'تنبيه النسخ الاحتياطي' };
  if (ev.type === 'health.problem') return { title: `تنبيه حالة المنصة: ${p.label || 'فحص فاشل'}`, body: `${p.detail || ''} افتح صفحة حالة المنصة لمعرفة التفاصيل وطريقة الإصلاح.`.trim(),
    link: '/admin/#/health', extraEmails: [], badge: 'تنبيه حالة المنصة' };
  return null;
}

async function recipients(rule, info) {
  const users = rule.roles.length ? (await query(`SELECT DISTINCT u.id, u.email FROM users u JOIN user_roles ur ON ur.user_id=u.id WHERE u.status='active' AND ur.role_key = ANY($1)`, [rule.roles])).rows : [];
  if (rule.to_assigned && info.assigned) {
    const a = (await query(`SELECT id, email FROM users WHERE id=$1 AND status='active'`, [info.assigned])).rows[0];
    if (a && !users.some(u => Number(u.id) === Number(a.id))) users.push(a);
  }
  return users;
}

const TENANT_EVENTS = ['content.problem', 'content.review', 'command.done',
  'executor.changed', 'media.orphan_expiring', 'lead.created', 'lead.stale',
  'lead.reminder', 'lead.reply', 'lead.email_problem', 'request.received',
  'request.reply', 'request.stale', 'request.email_problem',
  'referral.registered', 'referral.successful', 'affiliate.registered',
  'payment.recorded', 'commission.created', 'withdrawal.requested',
  'withdrawal.approved', 'withdrawal.rejected', 'withdrawal.paid',
  'withdrawal.cancelled'];
// Tenant-panel counterpart of whereNote: the notice link is a tenant hash
// route, so name the tenant panel section instead of the admin one.
function tenantWhereNote(link) {
  const l = String(link || '');
  const W = (section) => `يمكنك الاطلاع على التفاصيل من لوحة تحكم منشأتك، قسم ${section}.`;
  if (l.includes('/leads')) return W('العملاء المحتملين');
  if (l.includes('/orders') || l.includes('/requests')) return W('الطلبات');
  if (l.includes('/payments')) return W('المالية، المدفوعات');
  if (l.includes('/commissions')) return W('المالية، العمولات');
  if (l.includes('/payouts')) return W('المالية، الصرف والسحب');
  if (l.includes('/affiliates') || l.includes('/referrals')) return W('شركاء التسويق');
  if (l.includes('/media')) return W('مكتبة الصور والمقاطع');
  if (l.includes('/emails')) return W('المراسلات');
  if (l.includes('/commands')) return W('الأوامر');
  if (l.includes('/blog') || l.includes('/calendar') || l.includes('/social')) return W('المحتوى');
  return W('الإشعارات');
}
async function tenantRuleUsers(tid, rule, info) {
  const dbRoles = [...new Set((rule.roles || [])
    .map((r) => DB_ROLE[r === 'admin' ? 'manager' : r]).filter(Boolean))];
  const users = dbRoles.length ? (await query(
    `SELECT id, email FROM saas_tenant_users
      WHERE tenant_id=$1 AND status='active' AND role = ANY($2)`,
    [tid, dbRoles])).rows : [];
  if (rule.to_assigned && info.tenantUserId
      && !users.some((u) => Number(u.id) === Number(info.tenantUserId))) {
    const a = (await query(
      `SELECT id, email FROM saas_tenant_users
        WHERE tenant_id=$1 AND id=$2 AND status='active'`,
      [tid, info.tenantUserId])).rows[0];
    if (a) users.push(a);
  }
  return users;
}
/* Tenant delivery follows the business's own rules (migration 091): each
 * channel's rule decides recipients (roles, the assigned member, extra
 * addresses) and email detail level; a disabled channel delivers nothing,
 * and form notify_emails only ride an active email rule. Delivery rows are
 * deduped per event+recipient so outbox retries never double-notify. */
async function handleTenant(ev, info, tid) {
  await ensureTenantRules(tid);
  const rules = (await query(
    `SELECT * FROM notification_rules
      WHERE tenant_id=$1 AND event_type=$2 AND active`, [tid, ev.type])).rows;
  const inApp = rules.find((r) => r.channel === 'in_app');
  const emailRule = rules.find((r) => r.channel === 'email');
  let failed = null;
  if (inApp) {
    for (const u of await tenantRuleUsers(tid, inApp, info)) {
      const recipient = `tenant:${tid}:${u.id}`;
      const seen = (await query(
        `SELECT id FROM notification_deliveries
          WHERE event_id=$1 AND channel='in_app' AND recipient=$2`,
        [ev.id, recipient])).rows[0];
      const ins = seen ? { rows: [] } : await query(
        `INSERT INTO notification_deliveries(event_id, rule_id, channel, recipient, status, attempts, sent_at)
         VALUES ($1, $2, 'in_app', $3, 'sent', 1, now()) RETURNING id`,
        [ev.id, inApp.id, recipient]).catch(() => ({ rows: [] }));
      if (ins.rows[0]) {
        await query(`INSERT INTO notifications(tenant_id, tenant_user_id, type, title, body, link)
          VALUES ($1,$2,$3,$4,$5,$6)`, [tid, u.id, ev.type, info.title, info.body, info.link]);
      }
    }
  }
  if (emailRule) {
    const users = await tenantRuleUsers(tid, emailRule, info);
    const emails = [...new Set([...users.map((u) => u.email),
      ...(emailRule.emails || []), ...(info.extraEmails || [])]
      .map((e) => String(e || '').toLowerCase()).filter((e) => FORMATS.email(e)))];
    const summary = emailRule.detail_level === 'summary';
    for (const to of emails) {
      const recip = `tenant:${tid}:${to}`;
      const prior = (await query(
        `SELECT id, status FROM notification_deliveries
          WHERE event_id=$1 AND channel='email' AND recipient=$2`,
        [ev.id, recip])).rows[0];
      if (prior && ['sent', 'skipped'].includes(prior.status)) continue;
      const mail = { ar: true, title: info.mailTitle || info.title, intro: info.body,
        rows: summary ? [] : (info.rows || []),
        quote: summary ? null : (info.quote || null),
        note: tenantWhereNote(info.link),
        footer: 'وصلك هذا الإشعار من لوحة تحكم منشأتك لأن قاعدة الإشعارات عندك تستقبل هذا النوع. تُعدَّل من الإعدادات ← الإشعارات.',
        brand: 'NX Orbit', logo: `${siteUrl()}/assets/images/logo.png`,
        badge: info.badge || null, customer: null, stats: null,
        quoteTitle: info.quoteTitle || null,
        sections: summary ? [] : (info.sections || [{ rows: info.rows || [] }]),
        time: new Date(ev.occurred_at || Date.now()).toLocaleString('ar-SA-u-nu-latn',
          { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' }) };
      const r = await mailer.send({ to, subject: info.subject || info.title,
        text: mailer.textOf(mail), html: mailer.noticeLayout(mail) })
        .catch((e) => ({ ok: false, error: e.message }));
      // Honest delivery record, mirroring the platform email channel:
      // 'skipped' when mail is unconfigured, never claimed sent.
      const status = r.ok ? 'sent' : r.skipped ? 'skipped' : 'failed';
      const err = r.ok ? null
        : String(r.error || r.status || (r.skipped ? 'mail not configured' : 'failed')).slice(0, 300);
      if (prior) {
        await query(
          `UPDATE notification_deliveries SET rule_id=$2, status=$3, attempts=attempts+1,
             last_error=$4, sent_at=CASE WHEN $3='sent' THEN now() ELSE sent_at END
            WHERE id=$1`, [prior.id, emailRule.id, status, err]).catch(() => {});
      } else {
        await query(
          `INSERT INTO notification_deliveries(event_id, rule_id, channel, recipient, status, attempts, last_error, sent_at)
           VALUES ($1, $2, 'email', $3, $4, 1, $5, CASE WHEN $4='sent' THEN now() END)`,
          [ev.id, emailRule.id, recip, status, err]).catch(() => {});
      }
      if (!r.ok && !r.skipped) failed = new Error(`tenant email to ${to} failed`);
    }
  }
  if (failed) throw failed;
}
async function handle(ev) {
  const info = await describe(ev);
  if (!info) return;
  const p = ev.payload || {};
  if (TENANT_EVENTS.includes(ev.type) && (p.tenant_id || info.tenantId)) {
    const platform = await require('../content/scope').platformTenantId();
    const tid = Number(p.tenant_id || info.tenantId);
    if (tid !== platform) return handleTenant(ev, info, tid);
  }
  const rules = (await query(`SELECT * FROM notification_rules WHERE event_type=$1 AND active AND tenant_id IS NULL`, [ev.type])).rows;
  let failed = null;
  for (const rule of rules) {
    const users = await recipients(rule, info);
    if (rule.channel === 'in_app') {
      await tx(async (db) => {
        for (const u of users) {
          const ins = await db.query(`INSERT INTO notification_deliveries(event_id, rule_id, channel, recipient, status, attempts, sent_at) VALUES ($1,$2,'in_app',$3,'sent',1,now())
            ON CONFLICT (event_id, rule_id, recipient) DO NOTHING RETURNING id`, [ev.id, rule.id, String(u.id)]);
          if (ins.rows[0]) await db.query(`INSERT INTO notifications(user_id, type, title, body, link) VALUES ($1,$2,$3,$4,$5)`, [u.id, ev.type, info.title, info.body, info.link]);
        }
      });
      continue;
    }
    // email
    let emails = [...new Set([...users.map(u => u.email), ...rule.emails, ...info.extraEmails].map(e => String(e).toLowerCase()).filter(e => FORMATS.email(e)))];
    // An active email rule that resolves to nobody (roles emptied, no active
    // holder) must not swallow the notice silently: MAIL_ADMIN is the
    // documented operational fallback. A disabled rule stays disabled.
    if (!emails.length) emails = [...new Set((config.mailAdmin || []).map(e => String(e).toLowerCase()).filter(e => FORMATS.email(e)))];
    for (const to of emails) {
      const d = (await query(`INSERT INTO notification_deliveries(event_id, rule_id, channel, recipient) VALUES ($1,$2,'email',$3)
        ON CONFLICT (event_id, rule_id, recipient) DO UPDATE SET attempts=notification_deliveries.attempts RETURNING *`, [ev.id, rule.id, to])).rows[0];
      if (d.status === 'sent' || d.status === 'skipped') continue;
      const summary = rule.detail_level === 'summary';
      const mail = { ar: true, title: info.mailTitle || info.title, intro: info.body, rows: summary ? [] : (info.rows || []), quote: summary ? null : (info.quote || null),
        note: whereNote(ev.type, info.link),
        footer: 'وصلك هذا الإشعار من لوحة تحكم NX لأن دورك يستقبل هذا النوع من الإشعارات. تُعدَّل من الإعدادات ← الإشعارات.', brand: 'NX Orbit', logo: `${siteUrl()}/assets/images/logo.png`, badge: info.badge || null,
        customer: summary ? null : (info.customer || null), stats: summary ? null : (info.stats || null), quoteTitle: info.quoteTitle || null, sections: summary ? [] : (info.sections || [{ rows: info.rows || [] }]),
        time: new Date(ev.occurred_at || Date.now()).toLocaleString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' }) };
      const r = await mailer.send({ to, subject: info.subject || info.title, text: mailer.textOf(mail), html: mailer.noticeLayout(mail) });
      const status = r.ok ? 'sent' : r.skipped ? 'skipped' : 'failed';
      await query(`UPDATE notification_deliveries SET status=$2, attempts=attempts+1, last_error=$3, sent_at=CASE WHEN $2='sent' THEN now() END WHERE id=$1`,
        [d.id, status, r.ok ? null : String(r.error || r.status || (r.skipped ? 'mail not configured' : 'failed')).slice(0, 300)]);
      if (status === 'failed') failed = new Error(`email to ${to} failed`);
    }
  }
  if (failed) throw failed;   // outbox retries; delivered recipients are skipped next time
}
for (const t of EVENT_TYPES) on(t, 'notifications', handle);


// ---------- tenant notification rules (migration 091) ----------
// Every business owns its rules, seeded lazily from the platform defaults:
// the admin rule's active/detail/assigned shape carries over, platform
// roles map to tenant roles (super_admin -> owner, the rest -> manager)
// and platform email addresses are NEVER copied — a tenant's notices must
// not reach platform inboxes. Platform-only events (health/backup) are not
// tenant events at all.
const TENANT_EVENT_TYPES = ['request.received', 'request.reply', 'request.stale',
  'request.email_problem', 'lead.created', 'lead.stale', 'lead.reminder',
  'lead.reply', 'lead.email_problem', 'referral.registered', 'referral.successful',
  'affiliate.registered', 'payment.recorded', 'commission.created',
  'withdrawal.requested', 'withdrawal.approved', 'withdrawal.rejected',
  'withdrawal.paid', 'withdrawal.cancelled', 'content.problem', 'content.review',
  'command.done', 'executor.changed', 'media.orphan_expiring'];
const TENANT_EVENT_LABELS_AR = {
  'request.received': 'طلب جديد', 'request.reply': 'رد العميل على طلب',
  'request.stale': 'تذكير: طلب بلا رد', 'request.email_problem': 'مشكلة بريد في طلب',
  'lead.created': 'عميل محتمل جديد', 'lead.stale': 'تذكير: عميل محتمل يحتاج متابعة',
  'lead.reminder': 'تذكير متابعة مجدول', 'lead.reply': 'رد العميل المحتمل بالبريد',
  'lead.email_problem': 'مشكلة بريد لعميل محتمل', 'referral.registered': 'إحالة جديدة',
  'referral.successful': 'إحالة ناجحة', 'affiliate.registered': 'طلب انضمام مسوق',
  'payment.recorded': 'دفعة جديدة', 'commission.created': 'عمولة جديدة',
  'withdrawal.requested': 'طلب سحب جديد', 'withdrawal.approved': 'اعتماد طلب سحب',
  'withdrawal.rejected': 'رفض طلب سحب', 'withdrawal.paid': 'صرف طلب سحب',
  'withdrawal.cancelled': 'إلغاء طلب سحب', 'content.problem': 'مشكلة في المحتوى',
  'content.review': 'محتوى بانتظار المراجعة', 'command.done': 'اكتمل أمر للمساعد',
  'executor.changed': 'تغيّر منفّذ المحتوى', 'media.orphan_expiring': 'ملف يتيم سيُحذف قريباً',
};
const TENANT_ROLES = ['owner', 'manager', 'staff'];
const DB_ROLE = { owner: 'owner', manager: 'admin', staff: 'staff' };
const ASSIGNED_EVENTS = new Set(['request.reply', 'request.stale', 'request.email_problem',
  'lead.created', 'lead.stale', 'lead.reminder', 'lead.reply', 'lead.email_problem']);
// Events a tenant has always been notified about on both channels
// (handleTenant before rules existed): their seed stays active on both.
const TENANT_CORE_EVENTS = new Set(['request.received', 'lead.created', 'lead.stale',
  'lead.reminder', 'content.problem', 'content.review', 'command.done',
  'executor.changed', 'media.orphan_expiring']);
async function ensureTenantRules(tenantId, db = { query }) {
  const platform = (await db.query(
    'SELECT * FROM notification_rules WHERE tenant_id IS NULL')).rows;
  const byKey = new Map(platform.map((r) => [`${r.event_type}:${r.channel}`, r]));
  for (const eventType of TENANT_EVENT_TYPES) {
    for (const channel of ['in_app', 'email']) {
      const base = byKey.get(`${eventType}:${channel}`);
      const roles = base
        ? [...new Set((base.roles || []).map((r) => (r === 'super_admin' ? 'owner' : 'manager')))]
        : ['owner', 'manager'];
      if (!roles.includes('owner')) roles.unshift('owner');
      const active = TENANT_CORE_EVENTS.has(eventType) ? true
        : base ? !!base.active : channel === 'in_app';
      await db.query(
        `INSERT INTO notification_rules(tenant_id, event_type, channel, roles, emails, to_assigned, active, detail_level)
         VALUES ($1,$2,$3,$4,'{}',$5,$6,$7)
         ON CONFLICT (tenant_id, event_type, channel) DO NOTHING`,
        [tenantId, eventType, channel, roles.length ? roles : ['owner', 'manager'],
         base ? !!base.to_assigned : ASSIGNED_EVENTS.has(eventType), active,
         (base && base.detail_level) || 'detailed']);
    }
  }
}
const presentTenantRule = (r) => ({ id: Number(r.id), event_type: r.event_type,
  label_ar: TENANT_EVENT_LABELS_AR[r.event_type] || r.event_type,
  channel: r.channel, roles: r.roles || [], emails: r.emails || [],
  to_assigned: !!r.to_assigned, active: !!r.active,
  detail_level: r.detail_level || 'detailed' });
async function listTenantRules(tenantId) {
  await ensureTenantRules(tenantId);
  const rules = (await query(
    `SELECT * FROM notification_rules WHERE tenant_id=$1
      ORDER BY event_type, channel`, [tenantId])).rows;
  return { ok: true, rules: rules.map(presentTenantRule),
    event_types: TENANT_EVENT_TYPES, event_labels_ar: TENANT_EVENT_LABELS_AR,
    roles: TENANT_ROLES, channels: ['in_app', 'email'],
    email: mailer.status(),
    reminder_settings: await RS.getTenantReminderSettings(tenantId) };
}
function validateTenantRule(input = {}) {
  if (!TENANT_EVENT_TYPES.includes(input.event_type)) {
    fail(400, `event_type must be one of ${TENANT_EVENT_TYPES.join(', ')}`, 'bad_request');
  }
  if (!['in_app', 'email'].includes(input.channel)) {
    fail(400, 'channel must be in_app or email', 'bad_request');
  }
  const detail = input.detail_level == null ? 'detailed' : String(input.detail_level);
  if (!['summary', 'detailed'].includes(detail)) {
    fail(400, 'detail_level must be summary or detailed', 'bad_request');
  }
  const roles = [...new Set((Array.isArray(input.roles) ? input.roles : [])
    .map((r) => (String(r) === 'admin' ? 'manager' : String(r))))];
  for (const r of roles) {
    if (!TENANT_ROLES.includes(r)) fail(400, `unknown role ${r}`, 'bad_request');
  }
  const emails = [...new Set((Array.isArray(input.emails) ? input.emails : [])
    .map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  for (const e of emails) if (!FORMATS.email(e)) fail(400, `invalid email ${e}`, 'bad_request');
  if (input.channel === 'in_app' && emails.length) {
    fail(400, 'in-app rules notify users by role, not email addresses', 'bad_request');
  }
  return { event_type: input.event_type, channel: input.channel, roles, emails,
    to_assigned: !!input.to_assigned, active: input.active !== false, detail_level: detail };
}
async function saveTenantRules(tenantId, actorLabel, input = {}) {
  const list = Array.isArray(input.rules) ? input.rules : [input];
  if (!list.length || list.length > TENANT_EVENT_TYPES.length * 2) {
    fail(400, 'rules must be a non-empty list', 'bad_request');
  }
  const cleaned = list.map(validateTenantRule);
  await ensureTenantRules(tenantId);
  await tx(async (db) => {
    for (const rule of cleaned) {
      const before = (await db.query(
        `SELECT * FROM notification_rules
          WHERE tenant_id=$1 AND event_type=$2 AND channel=$3`,
        [tenantId, rule.event_type, rule.channel])).rows[0] || null;
      const { rows } = await db.query(
        `INSERT INTO notification_rules(tenant_id, event_type, channel, roles, emails, to_assigned, active, detail_level)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (tenant_id, event_type, channel) DO UPDATE
           SET roles=$4, emails=$5, to_assigned=$6, active=$7, detail_level=$8
         RETURNING *`,
        [tenantId, rule.event_type, rule.channel, rule.roles, rule.emails,
         rule.to_assigned, rule.active, rule.detail_level]);
      await require('../saas/service').auditSaas(db, actorLabel, tenantId,
        'notification_rule.save',
        { entity_type: 'notification_rule', entity_id: rows[0].id,
          before: before && presentTenantRule(before),
          after: presentTenantRule(rows[0]) });
    }
  });
  return listTenantRules(tenantId);
}
async function listTenantDeliveries(tenantId) {
  const log = (await query(
    `SELECT d.channel, d.recipient, d.status, d.attempts, d.last_error,
            d.created_at, d.sent_at, e.type
       FROM notification_deliveries d LEFT JOIN domain_events e ON e.id=d.event_id
      WHERE d.channel='email' AND d.recipient LIKE $1
      ORDER BY d.id DESC LIMIT 30`, [`tenant:${Number(tenantId)}:%`])).rows;
  return { ok: true, email: mailer.status(),
    items: log.map((d) => ({ ...d,
      recipient: String(d.recipient).replace(/^tenant:\d+:/, '') })),
    recent_emails: log };
}

// ---------- user inbox ----------
async function listMine(actor, { unread } = {}) {
  if (!actor.userId) return { items: [], unread: 0 };
  const { rows } = await query(`SELECT * FROM notifications WHERE user_id=$1 ${unread ? 'AND read_at IS NULL' : ''} ORDER BY created_at DESC LIMIT 50`, [actor.userId]);
  const n = Number((await query(`SELECT count(*) FROM notifications WHERE user_id=$1 AND read_at IS NULL`, [actor.userId])).rows[0].count);
  return { items: rows.map(r => ({ id: Number(r.id), type: r.type, title: r.title, body: r.body, link: r.link, read: !!r.read_at, created_at: r.created_at })), unread: n };
}
async function markRead(actor, { ids, all } = {}) {
  if (!actor.userId) return { ok: true };
  if (all) await query(`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL`, [actor.userId]);
  else if (Array.isArray(ids) && ids.length) await query(`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND id = ANY($2::bigint[]) AND read_at IS NULL`, [actor.userId, ids.map(Number).filter(Number.isInteger)]);
  return listMine(actor);
}

// ---------- rules (admin) ----------
async function listRules(actor) {
  requirePerm(actor, 'notifications.manage');
  const rules = (await query(`SELECT * FROM notification_rules WHERE tenant_id IS NULL ORDER BY event_type, channel`)).rows;
  const log = (await query(`SELECT d.channel, d.recipient, d.status, d.attempts, d.last_error, d.created_at, e.type FROM notification_deliveries d LEFT JOIN domain_events e ON e.id=d.event_id
    WHERE d.channel='email' ORDER BY d.id DESC LIMIT 30`)).rows;
  return { rules: rules.map(r => ({ id: Number(r.id), event_type: r.event_type, channel: r.channel, roles: r.roles, emails: r.emails, to_assigned: r.to_assigned, active: r.active, detail_level: r.detail_level || 'detailed' })),
    event_types: EVENT_TYPES, email: mailer.status(), recent_emails: log, reminder_settings: await RS.getReminderSettings() };
}
async function saveRule(actor, input = {}) {
  requirePerm(actor, 'notifications.manage');
  if (!EVENT_TYPES.includes(input.event_type)) fail(400, `event_type must be one of ${EVENT_TYPES.join(', ')}`, 'bad_request');
  if (!['in_app', 'email'].includes(input.channel)) fail(400, 'channel must be in_app or email', 'bad_request');
  const detail = input.detail_level == null ? 'detailed' : String(input.detail_level);
  if (!['summary', 'detailed'].includes(detail)) fail(400, 'detail_level must be summary or detailed', 'bad_request');
  const roles = Array.isArray(input.roles) ? input.roles.map(String) : [];
  const known = new Set((await query('SELECT key FROM roles')).rows.map(r => r.key));
  for (const r of roles) if (!known.has(r)) fail(400, `unknown role ${r}`, 'bad_request');
  const emails = (Array.isArray(input.emails) ? input.emails : []).map(e => String(e).trim().toLowerCase()).filter(Boolean);
  for (const e of emails) if (!FORMATS.email(e)) fail(400, `invalid email ${e}`, 'bad_request');
  if (input.channel === 'in_app' && emails.length) fail(400, 'in-app rules notify users by role, not email addresses', 'bad_request');
  return tx(async (db) => {
    const before = (await db.query('SELECT * FROM notification_rules WHERE event_type=$1 AND channel=$2 AND tenant_id IS NULL', [input.event_type, input.channel])).rows[0] || null;
    const { rows } = await db.query(`INSERT INTO notification_rules(event_type, channel, roles, emails, to_assigned, active, detail_level) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (event_type, channel) WHERE tenant_id IS NULL DO UPDATE SET roles=$3, emails=$4, to_assigned=$5, active=$6, detail_level=$7 RETURNING *`,
    [input.event_type, input.channel, roles, emails, !!input.to_assigned, input.active !== false, detail]);
    await audit(db, actor, 'notification_rule.save', { entityType: 'notification_rule', entityId: rows[0].id, before, after: rows[0] });
  }).then(() => listRules(actor));
}

module.exports = { handle, whereNote, listMine, markRead, listRules, saveRule,
  saveReminderSettings: RS.saveReminderSettings, EVENT_TYPES,
  TENANT_EVENT_TYPES, TENANT_EVENT_LABELS_AR, TENANT_ROLES,
  ensureTenantRules, listTenantRules, saveTenantRules, listTenantDeliveries };
