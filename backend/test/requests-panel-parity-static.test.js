'use strict';
/* Requests panel parity (2026-12-29, owner standard: exact match): the
 * tenant orders/inquiries list and request detail must carry the admin
 * inbox's chips, filters, bulk bar, table, hero, order card, visit card,
 * conversation, timeline and side cards in admin order, with none of the
 * old tenant-only two-table page left. Static: no DB or browser needed.
 * The DB isolation/workflow suite lives in requests-panel-parity.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const admin = fs.readFileSync(path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const panel = fs.readFileSync(path.join(__dirname,
  '../src/modules/saas/requests-panel.js'), 'utf8');

const listOf = (src, start, end) => src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const tenantList = listOf(sub, 'async function viewOrders()', 'function catalogueView(');
const adminList = listOf(admin, 'async function viewRequests()', '// ---------- visit card');
const tenantDetail = listOf(sub, 'async function viewRequestDetail(id)', 'async function viewAffiliateDetail(id)');
const adminDetail = listOf(admin, 'async function viewRequest(id)', 'function manualLeadDialog()');
const order = (src, labels) => labels.map((l) => src.indexOf(l));
const assertOrder = (src, labels, what) => {
  const at = order(src, labels);
  assert.ok(at.every((i) => i >= 0), `${what}: all present (${labels.filter((_, i) => at[i] < 0)})`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), `${what}: admin order`);
};

test('list: kind chips then status chips in admin order', () => {
  const chips = ["kindChip('', 'الكل')", "kindChip('purchase', 'طلبات شراء')",
    "kindChip('subscription', 'اشتراكات')", "kindChip('inquiry', 'استفسارات')",
    'ردود جديدة (', "chip('open', 'المفتوحة')", 'trashChip('];
  assertOrder(tenantList, chips, 'tenant chips');
  assertOrder(adminList, chips.map((c) => c.replace("trashChip('#/orders'", "trashChip('#/requests'")), 'admin chips');
  // status vocabulary identical to admin RS
  const rs = (src) => /const RS = \{([^}]+)\}/.exec(src)[1];
  assert.equal(rs(sub), rs(admin), 'request statuses identical');
});

test('list: header, how-it-works, notify, KPIs, filters, bulk, table, next', () => {
  assertOrder(tenantList, ['تصدير CSV', 'lcHow([', 'تنبيه الطلب الجديد',
    'kpi-grid rq-kpis', 'rq-chips', 'rq-filters', 'إجراء جماعي على المحدد:',
    'rq-table cards', "'التالي'"], 'tenant list elements');
  assertOrder(tenantList, ['بحث بالاسم أو الشركة أو البريد أو الجوال أو رقم الطلب',
    'كل النماذج', 'كل المصادر', 'كل المسؤولين', 'كل الأعمار', "'تصفية'"],
    'tenant filters');
  assertOrder(tenantList, ["'', 'الطلب', 'العميل', 'نوع الطلب', 'من أين', 'الحالة والمتابعة', 'الوقت'"],
    'tenant table head');
  for (const label of ['طلبات آخر 30 يوماً', 'طلبات الشراء والاستفسارات (30 يوماً)',
    'حسب النموذج (30 يوماً)', 'تغيير الحالة إلى', 'إسناد إلى', 'تطبيق',
    'ليس مزعجًا — تحرير', 'متأخر بلا رد']) {
    assert.ok(tenantList.includes(label) || sub.includes(label), `missing «${label}»`);
  }
});

test('detail: hero, order card, message, answers, visit, conversation, timeline, side cards', () => {
  assertOrder(tenantDetail, ['كل الطلبات', 'rq-hero', 'orbitOrderCard(r, reload, out)',
    'رسالة العميل', 'تفاصيل الطلب', 'visitCard(r)', 'المراسلات مع العميل',
    'سجل الطلب', 'حالة الطلب', "h('h3', null, 'المسؤول')", 'ملاحظة داخلية', 'followUpCard(',
    'المصدر والحملة', 'الإحالة والتتبع', 'طلبات أخرى لنفس الشخص', 'حذف هذا الطلب'],
    'tenant detail elements');
  for (const label of ['تحويل الاستفسار إلى طلب شراء', 'تحويل وإنشاء رابط دفع',
    'رابط دفع جديد', 'حفظ التنفيذ والتسليم', 'إرسال للعميل', 'حفظ الحالة',
    'إضافة ملاحظة', 'موعد المتابعة القادمة', 'زيارة العميل ورحلته في الموقع',
    'الصفحات التي تصفحها (الأحدث أولاً)']) {
    assert.ok(sub.includes(label), `tenant panel missing «${label}»`);
    assert.ok(admin.includes(label), `admin missing «${label}» (test drift)`);
  }
});

test('admin request components exist in the tenant panel', () => {
  for (const fn of ['lcHow', 'followBadge', 'deletedBanner', 'deleteCard',
    'trashChip', 'followUpCard', 'rsBadge', 'srcChip', 'releaseSpamBtn',
    'orbitOrderCard', 'sortableTable', 'visitCard', 'deliveryChips']) {
    assert.ok(admin.includes(`function ${fn}`) || admin.includes(`${fn} =`),
      `admin has ${fn}`);
    assert.ok(sub.includes(`function ${fn}`) || sub.includes(`${fn} =`),
      `tenant panel missing admin component ${fn}`);
  }
  const ful = (src) => /const ORB_FUL = \{([^}]+)\}/.exec(src)[1];
  assert.equal(ful(sub), ful(admin), 'fulfilment statuses identical');
});

test('no tenant-only orders extras remain', () => {
  for (const bad of ['statusEditor', "h('h2', { class: 'sec-h' }, 'الاستفسارات')",
    "h('h2', { class: 'sec-h' }, 'الطلبات')", 'تنفيذ الطلب',
    'رد على العميل بالبريد', 'تفاصيل الطلب', 'عودة إلى الطلبات',
    "'/api/app/orders'", "'/api/app/leads'"]) {
    if (bad === 'تفاصيل الطلب') continue; // admin answers card title, kept
    assert.ok(!tenantList.includes(bad) && !tenantDetail.includes(bad),
      `tenant-only extra «${bad}» still in orders pages`);
  }
  assert.ok(!sub.includes("api('GET', '/api/app/orders')"), 'legacy orders list unused');
  assert.ok(!sub.includes('/api/app/requests/${id}/reply'), 'legacy reply route unused');
});

test('tenant requests API uses admin shapes under /api/app', () => {
  for (const p of ['/api/app/requests?', '/api/app/requests/stats?days=30',
    '/api/app/leads/export.csv', '/api/app/requests/bulk',
    '/api/app/requests/assignees', '/seen', '/notes', '/email',
    '/convert-to-order', '/payment-link', '/order', '/delete', '/restore',
    '/release-spam']) {
    assert.ok(sub.includes(p), `tenant panel does not call ${p}`);
  }
  for (const route of ["app.get('/requests'", "app.get('/requests/stats'",
    "app.get('/requests/export.csv'", "app.post('/requests/bulk'",
    "app.get('/requests/:id'", "app.patch('/requests/:id'",
    "app.post('/requests/:id/email'", "app.post('/requests/:id/convert-to-order'",
    "app.post('/requests/:id/payment-link'", "app.patch('/requests/:id/order'"]) {
    assert.ok(panel.includes(route), `backend missing ${route}`);
  }
});

test('backend requests SQL is tenant-scoped', () => {
  const sql = [...panel.matchAll(/`([^`]+)`/g)].map((m) => m[1])
    .filter((s) => /FROM|UPDATE|DELETE FROM|INSERT INTO/.test(s));
  assert.ok(sql.length >= 25, `requests SQL statements (${sql.length})`);
  for (const s of sql) {
    // child rows (events/messages/notifications) are scoped via the parent
    // request/team row verified tenant-first in the same handler
    if (/request_events|request_messages|lead_activities/.test(s)
      && !/form_submissions|hub_leads/.test(s)) continue;
    assert.ok(/tenant_id/.test(s), `unscoped SQL: ${s.slice(0, 100)}`);
  }
  assert.match(panel, /assigned_tenant_user_id/, 'tenant team assignment');
  assert.match(panel, /payment_not_configured/, 'honest Tap state');
  assert.match(panel, /'skipped'/, 'honest mail state');
  assert.match(panel, /upgrade_required|assertModule\(req\.ent, 'services'\)/,
    'convert asserts the services module');
});

test('visual parity regressions: KPI card, money format, lead status', () => {
  // KPI middle card matches admin (value = from_landing, rows site/known)
  assert.ok(sub.includes("value: num(st.from_landing), rows: [['من الموقع'"),
    'tenant KPI card must match admin');
  // orbSar must not wrap the grouped string in num() (rendered «ليس رقمًا»)
  assert.ok(!sub.includes('num(Number(n || 0).toLocaleString'),
    'orbSar double-formats money');
  for (const s of ["proposal: 'عرض سعر'", "negotiation: 'تفاوض'"]) {
    assert.ok(sub.includes(s), `STATUS_AR missing ${s}`);
  }
});

test('admin requests inbox reads the platform tenant only', () => {
  const svc = fs.readFileSync(path.join(__dirname,
    '../src/modules/requests/service.js'), 'utf8');
  assert.ok(svc.includes("const PLATFORM_TENANT = `(SELECT id FROM saas_tenants WHERE slug='orbit')`"));
  assert.ok((svc.match(/PLATFORM_TENANT/g) || []).length  >= 14,
    'list/stats/detail/bulk/attention/inbound scoped (reminders are per-tenant since the final sweep)');
});
