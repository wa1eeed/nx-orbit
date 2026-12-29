'use strict';
/* Customers panel parity (2026-12-29, owner standard: exact match):
 * the tenant customers list is a near-verbatim copy of the admin
 * viewCustomers (how-it-works, status chips with counts, trash chip,
 * search, admin table columns/order) and the detail keeps every admin
 * section in admin order. Named adaptations: the tenant manual-create
 * header button/form (admin is conversion-only; manual invoices need
 * it), the invoice button opening the tenant invoices page, and
 * request links using #/orders/:id. Static: no DB or browser needed.
 * The DB isolation/workflow suite is customers-panel-parity.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const admin = fs.readFileSync(
  path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const panel = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/customers-panel.js'), 'utf8');
const legacy = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/panel.js'), 'utf8');
const leadsPanel = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/leads-panel.js'), 'utf8');
const routes = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/routes.js'), 'utf8');

const slice = (src, start, end) =>
  src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const tenantList = slice(sub, 'async function viewCustomers()',
  'leads pipeline + linked customer');
const adminList = slice(admin, 'async function viewCustomers()',
  'const TOUCH_AR');
const tenantDetail = slice(sub, 'async function viewCustomer(id)',
  'async function viewFinance()');
const adminDetail = slice(admin, 'async function viewCustomer(id)',
  'const EVT_AR');
const assertOrder = (src, labels, what) => {
  const at = labels.map((l) => src.indexOf(l));
  assert.ok(at.every((i) => i >= 0),
    `${what}: all present (${labels.filter((_, i) => at[i] < 0)})`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), `${what}: admin order`);
};

test('list: admin elements in admin order, same columns', () => {
  assertOrder(tenantList, ['lcHow([', 'كل العملاء', "trashChip('#/customers'",
    'اسم، شركة، بريد أو جوال', 'العملاء المحذوفون. افتح العميل لاستعادته.',
    'sortableTable(', 'لا يوجد عملاء بهذه التصفية.'], 'tenant list');
  const cols = (src) => {
    const m = src.match(/\['العميل', 'الحالة', 'التواصل', 'الفرص والطلبات', 'المسوق', 'أُضيف'\]/);
    return m && m[0];
  };
  assert.ok(cols(adminList), 'admin columns found');
  assert.equal(cols(tenantList), cols(adminList));
  for (const token of ['list.counts', 'c.open_opportunities',
    'c.affiliate_name', 'فرصة مفتوحة', "label: 'العملاء'"]) {
    assert.ok(tenantList.includes(token), `missing ${token}`);
  }
});

test('list: old accounts/buyers/manual sections gone, create kept on top', () => {
  for (const gone of ['حسابات على صفحتك', 'مشترو الطلبات', 'عملائي اليدويون',
    'd.accounts', 'd.buyers']) {
    assert.ok(!tenantList.includes(gone), `old section left: ${gone}`);
  }
  assertOrder(tenantList, ["shell('العملاء', null, [",
    "icon('plus'), 'عميل يدوي'", 'lcHow(['],
    'manual create header button before the admin body');
  assert.ok(tenantList.includes("api('POST', '/api/app/customers', v)"),
    'manual create posts to the customers API');
  assert.ok(tenantList.includes("api('GET', '/api/app/customers?' + qs)"),
    'list reads admin-shape API with the hash query');
  assert.ok(tenantList.includes("ctGate('customers')"), 'plan gate');
});

test('detail: every admin section, in admin order', () => {
  const sections = ['كل العملاء', 'إصدار فاتورة',
    'الملف الكامل: الطلبات والمراسلات والزيارات', 'deletedBanner(',
    'تعديل بيانات العميل وحالته', 'حفظ التعديلات', 'الفرص التجارية',
    'ربح الفرصة أو خسارتها نتيجة مبيعات فقط', 'المدفوعات', 'سجل الطلبات',
    'المراسلات بالبريد', 'العملاء المحتملون المرتبطون',
    "deleteCard('حذف هذا العميل'"];
  assertOrder(adminDetail, sections, 'admin detail');
  assertOrder(tenantDetail, sections, 'tenant detail');
  for (const p of ['/restore', '/delete', '/profile',
    '/opportunities/${o.id}/status']) {
    assert.ok(tenantDetail.includes(p), `missing API suffix ${p}`);
  }
  assert.ok(tenantDetail.includes("href: '#/invoices'"),
    'invoice button opens tenant invoices page (named adaptation)');
  assert.ok(sub.includes('async function invoiceDialog'), 'tenant invoice dialog exists (finance pass)');
  assert.ok(tenantDetail.includes('CUST_T[pay.status]'),
    'payment status labels in Arabic, not raw codes');
  assert.ok(tenantDetail.includes('CUST_SRC[l.source]'),
    'lead source labels in Arabic, not raw codes');
});

test('backend: admin shapes, tenant-scoped, gated, mounted in order', () => {
  assert.ok(panel.includes("assertModule(req.ent, 'customers')"),
    'customers module gate');
  assert.ok((panel.match(/tenant_id/g) || []).length >= 25,
    'tenant_id scoping throughout');
  for (const route of ["app.get('/customers'", "app.post('/customers'",
    "app.put('/customers'", "app.get('/customers/:id'",
    "app.patch('/customers/:id'", "app.post('/customers/:id/delete'",
    "app.post('/customers/:id/restore'",
    "app.post('/opportunities/:id/status'"]) {
    assert.ok(panel.includes(route), `missing route ${route}`);
  }
  assert.ok(!legacy.includes("app.get('/customers'"),
    'old conflicting list removed from panel.js');
  assert.ok(!legacy.includes("app.put('/customers'"),
    'old conflicting upsert removed from panel.js');
  assert.ok(!leadsPanel.includes("app.get('/customers/:id'"),
    'customer detail moved out of leads-panel');
  const at = (s) => routes.indexOf(s);
  assert.ok(at('CUSTOMERS_PANEL.mount') > at('LEADS_PANEL.mount'));
  assert.ok(at('CUSTOMERS_PANEL.mount') < at('\nPANEL.mount'),
    'customers panel wins over legacy thin handlers');
});

test('migration 078: tenant indexes, idempotent', () => {
  const mig = fs.readFileSync(path.join(__dirname,
    '../src/db/migrations/078_customers_tenant_parity.sql'), 'utf8');
  for (const idx of ['customers_tenant_list', 'customers_tenant_trash',
    'customers_tenant_email', 'customers_tenant_phone',
    'hub_leads_tenant_customer']) {
    assert.ok(mig.includes(`CREATE INDEX IF NOT EXISTS ${idx}`),
      `missing index ${idx}`);
  }
});
