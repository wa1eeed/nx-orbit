'use strict';
/* Leads panel parity (2026-12-29, owner standard: exact match): the tenant
 * leads board/list/detail and linked customer detail must carry the admin
 * pipeline's seven stages, drag board, funnel metrics, chips, filters,
 * dialogs, tabs and side cards in admin order, with none of the old thin
 * tenant page left. Static: no DB or browser needed. The DB isolation/
 * workflow suite lives in leads-panel-parity.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const admin = fs.readFileSync(
  path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const panel = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/leads-panel.js'), 'utf8');
const routes = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/routes.js'), 'utf8');

const slice = (src, start, end) =>
  src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const tenantBlock = slice(sub, 'leads pipeline + linked customer',
  'async function viewFinance()');
const tenantList = slice(sub, 'async function viewLeads()',
  'function manualLeadDialog()');
const tenantDetail = slice(sub, 'async function viewLead(id)',
  'async function viewFinance()');
const order = (src, labels) => labels.map((l) => src.indexOf(l));
const assertOrder = (src, labels, what) => {
  const at = order(src, labels);
  assert.ok(at.every((i) => i >= 0),
    `${what}: all present (${labels.filter((_, i) => at[i] < 0)})`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), `${what}: admin order`);
};

test('seven stages identical to admin, in order, with exit hints', () => {
  const stages = (src) => [...src.matchAll(
    /\{ key: '(new|contacted|qualified|proposal|negotiation|converted|lost)', label: '([^']+)', icon: '[^']+', hint: '([^']+)' \}/g)]
    .map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(stages(tenantBlock), stages(admin));
  assert.equal(stages(tenantBlock).length, 7);
});

test('list: header actions, how-it-works, metrics, toggle, chips, filters', () => {
  assertOrder(tenantList, ['تسجيل عميل محتمل', 'تصدير CSV', 'lcHow([',
    'crmMetrics(', 'archivedChip(', 'trashChip('], 'tenant list elements');
  for (const p of ['/api/app/leads/board', '/api/app/leads/metrics',
    '/api/app/leads/export.csv?', '/api/app/leads/assignees']) {
    assert.ok(tenantBlock.includes(p), `missing API ${p}`);
  }
});

test('board: draggable cards, drop targets, move select', () => {
  for (const token of ['crm-card', 'card.draggable = true', 'نقل إلى',
    'crm-card-stage']) {
    assert.ok(tenantBlock.includes(token), `missing ${token}`);
  }
  assert.ok(/ondragover|dragover/.test(tenantBlock), 'drop target handler');
  assert.ok(/ondrop|'drop'/.test(tenantBlock), 'drop handler');
});

test('detail: hero, stepper, next step, contact log + reminders, tabs, side', () => {
  assertOrder(tenantDetail, ['مراسلة بالبريد', 'rq-hero'],
    'tenant detail head');
  for (const label of ['الخط الزمني', 'تذكير', 'دمج', 'تحويل إلى عميل',
    'أرشفة', 'حذف']) {
    assert.ok(tenantDetail.includes(label), `missing «${label}»`);
  }
  for (const p of ['/convert', '/merge', '/reminders', '/archive',
    '/unarchive', '/delete', '/restore', '/notes', '/events', '/drafts',
    '/profile']) {
    assert.ok(tenantBlock.includes(p), `missing API suffix ${p}`);
  }
});

test('customer detail: admin sections, tenant invoice adaptation named', () => {
  const cust = slice(sub, 'async function viewCustomer(id)',
    'async function viewFinance()');
  for (const label of ['إصدار فاتورة', 'الفرص', 'المدفوعات', 'حذف هذا العميل']) {
    assert.ok(cust.includes(label) || tenantBlock.includes(label),
      `missing «${label}»`);
  }
  assert.ok(cust.includes("href: '#/invoices'"), 'invoice opens tenant page');
  assert.ok(sub.includes('async function invoiceDialog'), 'tenant invoice dialog exists (finance pass)');
});

test('no old thin tenant leads page, no legacy write path in frontend', () => {
  assert.ok(!sub.includes('viewLeadDetail'), 'old detail gone');
  assert.ok(!sub.includes('viewCustomerDetail'), 'old customer detail gone');
  assert.ok(!/api\('PUT', '\/api\/app\/leads'\)/.test(sub),
    'frontend must not use legacy PUT /api/app/leads');
  assert.ok(!tenantBlock.includes('/api/hub/'), 'no admin API base');
  assert.ok(!tenantBlock.includes("'/leads"), 'no unprefixed lead API');
});

test('backend: tenant-scoped, gated, mounted before legacy panel', () => {
  assert.ok(panel.includes("assertModule(req.ent, 'customers')"),
    'customers module gate');
  assert.ok((panel.match(/tenant_id/g) || []).length >= 40,
    'tenant_id scoping throughout');
  assert.ok(panel.includes('upgrade_required') === false
    || panel.includes('assertModule'), 'gate via existing mechanism');
  const at = (s) => routes.indexOf(s);
  assert.ok(at('LEADS_PANEL.mount') > at('REQUESTS_PANEL.mount'));
  assert.ok(at('LEADS_PANEL.mount') < at('\nPANEL.mount'),
    'leads panel wins over legacy thin handlers');
});

test('shell arity: header actions are the third argument (visual parity)', () => {
  // subscriber shell(title, lead, actions): passing actions as `lead`
  // silently dropped the «تسجيل عميل محتمل» header button (2026-12-29
  // screenshot review). Pin all three copied pages.
  for (const call of ["shell('إدارة العملاء المحتملين', null, [",
    'shell(`ملف العميل ${l.ref_code}`, null, [',
    'shell(`العميل: ${c.name}`, null, [']) {
    assert.ok(sub.includes(call), `missing ${call}`);
  }
});
