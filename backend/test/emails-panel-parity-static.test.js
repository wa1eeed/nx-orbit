'use strict';
/* Emails panel parity (2026-12-29, owner standard: exact match): the
 * tenant email center must carry the admin page's hero KPIs, tabs with
 * counters, delivery-state chips, campaign cards/detail, message detail
 * with tracking tiles + event timeline + preview frame, compose
 * audience picker (single/segment/all), live preview and the
 * draft-review dialog, in admin order, with none of the old thin tenant
 * page left. Static: no DB or browser needed. The DB isolation/workflow
 * suite lives in emails-panel-parity.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const admin = fs.readFileSync(
  path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const panel = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/emails-panel.js'), 'utf8');
const parity = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/panel-parity.js'), 'utf8');
const routes = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/routes.js'), 'utf8');

const slice = (src, start, end) =>
  src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const tenantBlock = slice(sub, 'email center (admin parity copy)',
  'async function viewForms()');
const adminBlock = slice(admin, 'const EMK =', 'function deliveryChips(m)');
const order = (src, labels) => labels.map((l) => src.indexOf(l));
const assertOrder = (src, labels, what) => {
  const at = order(src, labels);
  assert.ok(at.every((i) => i >= 0),
    `${what}: all present (${labels.filter((_, i) => at[i] < 0)})`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), `${what}: admin order`);
};

test('KPI tiles identical to admin, in order', () => {
  const tiles = (src) => [...src.matchAll(
    /\['(sent|delivered|opened|clicked|replies|delayed|bounced|complained|suppressed|scheduled|failed|unsubscribed)', '([^']+)', '([^']+)'\]/g)]
    .map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(tiles(tenantBlock), tiles(adminBlock));
  assert.equal(tiles(tenantBlock).length, 12);
});

test('list: hero, period 7/30/90, tabs with counters, state chips, rows', () => {
  const list = slice(tenantBlock, 'async function viewEmails()',
    'async function viewEmailCampaign');
  assertOrder(list, ['المراسلات بالبريد', 'رسالة جديدة',
    'آخر 7 أيام', 'آخر 30 يوماً', 'آخر 90 يوماً', 'em-hero', 'أداء البريد',
    'em-kpis', 'em-chart',
    'الرسائل', 'الحملات الجماعية', 'filterChips(', 'em-list'],
  'tenant emails list');
  for (const label of ['الكل', 'وصلت', 'فُتحت', 'لم تُفتح', 'ضغطوا رابطاً',
    'تأخر تسليمها', 'ارتدّت أو فشلت', 'شكاوى', 'محظورة لدى Resend', 'جُدولت',
    'لا توجد حملات جماعية بعد', 'لا توجد رسائل هنا']) {
    assert.ok(list.includes(label), `missing «${label}»`);
  }
  for (const p of ['/api/app/emails/overview?days=', '/api/app/emails?limit=100',
    '/api/app/emails/campaigns']) {
    assert.ok(list.includes(p), `missing API ${p}`);
  }
});

test('campaign detail: hero stats, body card, recipients', () => {
  const c = slice(tenantBlock, 'async function viewEmailCampaign',
    'async function viewEmail(key)');
  assertOrder(c, ['كل الحملات', 'em-hero', 'المستلمون', 'نص الرسالة',
    'em-list'], 'tenant campaign detail');
  assert.ok((c.match(/المستلمون/g) || []).length >= 2,
    'recipients KPI + recipients heading');
  assert.ok(c.includes('/api/app/emails/campaigns/${id}'));
  assert.ok(c.includes('/api/app/emails?campaign=${id}&limit=200'));
  assert.ok(c.includes('لم يُرسل: البريد غير مهيأ'),
    'honest skipped campaign state');
});

test('message detail: hero, tracking tiles, events, preview, customer card', () => {
  const m = slice(tenantBlock, 'async function viewEmail(key)',
    'async function viewEmailNew()');
  assertOrder(m, ['تفاصيل الرسالة', 'كل الرسائل', 'rq-hero', 'تتبع الرسالة',
    'مرات الفتح', 'روابط ضغطها', 'كل الأحداث',
    'الرسالة كما وصلت للعميل', 'em-frame', 'ملف العميل',
    'رسالة جديدة له', 'تفاصيل الإرسال'], 'tenant message detail');
  assert.ok(m.includes('/api/app/emails/${key}'));
  assert.ok(m.includes('/api/app/emails/${key}/html'));
  assert.ok(m.includes('لم تصل أحداث تتبع لهذه الرسالة بعد'),
    'honest no-events state');
  assert.ok(m.includes('#/emails/new?lead=${L.id}'), 'compose deep link');
  assert.ok(m.includes('#/orders/${m.request.id}'), 'tenant request link');
});

test('compose: audience kinds, segment filters, preview, draft review', () => {
  const n = slice(tenantBlock, 'async function viewEmailNew()',
    'async function viewForms()');
  assertOrder(n, ['رسالة جديدة', 'em-frame', 'عميل محدد', 'فئة من العملاء',
    'كل العملاء', 'حالة العميل', 'العنوان',
    'مراجعة المسودة قبل الإرسال', 'إرسال الآن', 'معاينة كما تصل للعميل',
    'مراجعة وإرسال', 'إلى من؟', 'اللغة',
    'زر في الرسالة (اختياري)'], 'tenant compose');
  for (const label of ['حالة العميل', 'المصدر', 'تحول لعميل',
    'سجّل من تاريخ', 'إلى تاريخ', 'ابحث بالاسم أو البريد أو الجوال',
    'مراجعة المسودة قبل الإرسال', 'إرسال الآن',
    'لا يمكن التراجع بعد الإرسال']) {
    assert.ok(n.includes(label), `missing «${label}»`);
  }
  for (const p of ['/api/app/emails/preview?', '/api/app/emails/audience?',
    '/api/app/leads?q=', '/api/app/leads/${v.lead_id}']) {
    assert.ok(n.includes(p), `missing API ${p}`);
  }
  assert.ok(n.includes("api('POST', '/api/app/emails', payload)"));
});

test('send error sits beside the dialog send button, not page top', () => {
  assert.ok(tenantBlock.includes("class: 'em-send-err"),
    'error slot in the dialog footer');
  assert.ok(tenantBlock.includes('foot.insertBefore(slot, okBtn)'),
    'inserted beside the send button');
  assert.ok(!tenantBlock.includes("act(() => api('POST', '/api/app/emails'"),
    'no top-of-page act() error slot for sending');
  assert.ok(tenantBlock.includes('mail_not_configured'));
  assert.ok(tenantBlock.includes('mail_failed'));
});

test('routes: deep links registered, old thin page gone', () => {
  for (const r of ['/^\\/emails\\/new$/', '/^\\/emails\\/campaigns\\/(\\d+)$/',
    '/^\\/emails\\/([er]\\d+)$/']) {
    assert.ok(sub.includes(r), `missing route ${r}`);
  }
  assert.ok(sub.includes('#/emails/new?lead=${l.id}'), 'lead compose link');
  assert.ok(sub.includes('#/emails/${m.key}'), 'message tracking link');
  assert.ok(!tenantBlock.includes('body_text'),
    'old thin compose form is gone');
  assert.ok(!sub.includes("'/api/hub/emails"), 'no platform API from tenant UI');
});

test('backend: admin shapes, tenant scope, gates, honest states', () => {
  for (const r of ["app.get('/emails/overview'", "app.get('/emails/audience'",
    "app.get('/emails/campaigns'", "app.get('/emails/campaigns/:id'",
    "app.get('/emails'", "app.post('/emails'",
    "app.get('/emails/preview'", "app.get('/emails/:key/html'",
    "app.get('/emails/:key'"]) {
    assert.ok(panel.includes(r), `missing route ${r}`);
  }
  assert.ok(routes.includes("require('./emails-panel')"));
  assert.ok(routes.includes('EMAILS_PANEL.mount(app, A)'));
  assert.ok(!parity.includes("app.get('/emails'"),
    'legacy thin email routes removed from panel-parity');
  assert.ok(!parity.includes("app.post('/emails'"));
  // Every read/write is tenant-scoped; foreign ids answer 404.
  assert.ok((panel.match(/tenant_id/g) || []).length >= 20,
    'tenant_id scoping throughout');
  assert.ok(panel.includes("S.assertModule(req.ent, 'emails')"),
    'locked module gate');
  assert.ok(panel.includes('forbidden_role'), 'manager-only compose');
  assert.ok(panel.includes("'email.outbound.tenant'"),
    'tenant outbox event, never platform deliver');
  assert.ok(panel.includes("res.skipped ? 'skipped' : 'failed'"),
    'honest skipped/failed recording');
  assert.ok(panel.includes("'mail_not_configured'"));
  assert.ok(panel.includes("'mail_failed'"));
  assert.ok(panel.includes('sender_name'), 'tenant sender identity');
  assert.ok(panel.includes('reply_to'), 'tenant reply-to');
});

test('migration 077 tenant-scopes events and opt-outs', () => {
  const mig = fs.readFileSync(path.join(__dirname,
    '../src/db/migrations/077_emails_tenant_parity.sql'), 'utf8');
  assert.ok(mig.includes('ALTER TABLE email_events'));
  assert.ok(mig.includes('ALTER TABLE email_optouts'));
  assert.ok(mig.includes('COALESCE(tenant_id, 0), email'));
  assert.ok(mig.includes("'skipped'"));
});
