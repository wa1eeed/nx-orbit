'use strict';
/* Finance panel parity (2026-12-29, owner standard: exact match): the
 * tenant finance pages must carry the admin pages' tabs, chips, KPI
 * order, table columns, dialogs and button places, in admin order, with
 * none of the old thin tenant finance pages left. Static: no DB or
 * browser needed. The DB isolation/workflow suite lives in
 * finance-panel-parity.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const admin = fs.readFileSync(
  path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const panel = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/finance-panel.js'), 'utf8');
const parity = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/panel-parity.js'), 'utf8');
const legacy = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/panel.js'), 'utf8');
const routes = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/routes.js'), 'utf8');

const slice = (src, start, end) =>
  src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const tenantBlock = slice(sub, 'finance parity: copied from the admin panel',
  'async function viewIntegrations()');
const adminBlock = slice(admin, 'const LEDGER_AR', 'audit actions in words');
const assertOrder = (src, labels, what) => {
  // Sequential search: repeated labels (tabs vs chips) match in order.
  let from = 0;
  for (const l of labels) {
    const at = src.indexOf(l, from);
    assert.ok(at >= 0, `${what}: «${l}» present after previous label`);
    from = at + l.length;
  }
};

test('invoices: tabs, KPIs, chips, columns in admin order', () => {
  const v = slice(tenantBlock, 'async function viewInvoices()',
    'async function viewInvoice(id)');
  assertOrder(v, ['الفواتير والقيود', 'إصدار فاتورة', 'الفواتير',
    'القيود المحاسبية', 'قيود مسجلة', 'إجمالي حركة القيود',
    'إجمالي المفوتر', 'المحصّل', 'المتبقي للتحصيل', 'تقدم التحصيل',
    'الكل', 'صادرة', 'مدفوعة جزئيًا', 'مدفوعة', 'ملغاة'],
  'tenant invoices');
  for (const col of ['الفاتورة', 'العميل', 'الإجمالي', 'المحصّل', 'المتبقي',
    'التحصيل', 'الإصدار', 'الحالة', 'المسوق', 'التاريخ', 'القيد', 'مدين',
    'دائن', 'المبلغ', 'البيان']) {
    assert.ok(v.includes(`'${col}'`), `missing column ${col}`);
  }
  assert.ok(v.includes('/api/app/finance/invoices?'));
  assert.ok(v.includes('/api/app/finance/accounting-entries'));
  assert.ok(v.includes("qs.get('customer_id')"),
    'customer-page invoice prefill');
});

test('invoice detail: actions, stat cards, payments, entries', () => {
  const v = slice(tenantBlock, 'async function viewInvoice(id)',
    'async function viewPayments()');
  assertOrder(v, ['تسجيل دفعة محصّلة', 'إلغاء الفاتورة',
    'قيمة الصفقة قبل الضريبة', 'ضريبة القيمة المضافة', 'الإجمالي',
    'المحصّل', 'بيانات الفاتورة', 'العمولات المرصودة',
    'الدفعات على الفاتورة', 'القيود المحاسبية'], 'tenant invoice detail');
  assert.ok(v.includes("inv.kind === 'order'"), 'order invoice read-only');
});

test('payments: hero, KPIs, stack, chips, table in admin order', () => {
  const v = slice(tenantBlock, 'async function viewPayments()',
    'async function viewPayment(id)');
  assertOrder(v, ['المدفوعات', 'تسجيل دفعة',
    'دفعات العملاء، مؤكدة قبل أي عمولة', 'بانتظار التأكيد',
    'دفعات مؤكدة', 'إجمالي المؤكد', 'حالات الدفعات المعروضة',
    'الكل', 'معلّقة', 'مؤكدة', 'مستردة جزئيا', 'مستردة', 'معكوسة',
    'فاشلة', 'paymentsTable(list.items, { enhance: true })'],
  'tenant payments');
  const t = slice(tenantBlock, 'function paymentsTable',
    'async function paymentDialog()');
  for (const col of ['الدفعة', 'العميل', 'المبلغ', 'الصافي المؤهل',
    'الطريقة', 'التاريخ', 'الحالة', 'المسوق']) {
    assert.ok(t.includes(`'${col}'`), `missing column ${col}`);
  }
});

test('payment detail: Tap first, confirm/fail, refund/reverse, history', () => {
  const v = slice(tenantBlock, 'async function viewPayment(id)',
    'function commissionsTable');
  assertOrder(v, ['تأكيد الدفعة', 'لم تصل', 'استرداد', 'عكس',
    'رابط دفع Tap', 'روابط الدفع الإلكتروني', 'بيانات الدفعة',
    'الربط والعمولة', 'الاستردادات', 'سجل الدفعة'],
  'tenant payment detail');
  assert.ok(v.includes('acts.unshift'), 'Tap button unshifted first');
  assert.ok(v.includes('tap_not_configured') || v.includes('p.tap.ready'),
    'unconfigured Tap disabled state');
  assert.ok(v.includes('/api/app/finance/payments/${p.id}/tap-charge'));
  assert.ok(v.includes('/api/app/finance/payments/${p.id}/gateway-charges'));
});

test('commissions: hero, KPIs, stack, chips, hold column', () => {
  const v = slice(tenantBlock, 'async function viewCommissions()',
    'async function viewCommission(id)');
  assertOrder(v, ['العمولات', 'عمولات على المحصّل فعليًا فقط',
    'تحتاج مراجعة أو اعتمادًا', 'معتمدة في فترة الانتظار',
    'مستحقة الصرف', 'مدفوعة', 'توزيع العمولات المعروضة',
    'الكل', 'تحتاج مراجعة', 'بانتظار الاعتماد', 'معتمدة (فترة الانتظار)',
    'مستحقة الصرف', 'مدفوعة', 'معكوسة'], 'tenant commissions');
  const t = slice(tenantBlock, 'function commissionsTable',
    'async function viewCommissions()');
  for (const col of ['العمولة', 'المسوق', 'الدفعة', 'الأساس', 'الحالة',
    'موعد الاستحقاق', 'التحكم بالصرف']) {
    assert.ok(t.includes(`'${col}'`), `missing column ${col}`);
  }
});

test('commission detail: recalc, approve, adjust, reverse, hold, snapshot, ledger', () => {
  const v = slice(tenantBlock, 'async function viewCommission(id)',
    'async function viewRules');
  assertOrder(v, ['إعادة الاحتساب بالقواعد الحالية', 'اعتماد', 'تعديل',
    'عكس', 'القاعدة المطبّقة (نسخة مجمّدة)', 'السجل المالي'],
  'tenant commission detail');
  for (const col of ['التاريخ', 'الحركة', 'معلّق', 'معتمد', 'مستحق',
    'مدفوع', 'معكوس', 'السبب', 'بواسطة']) {
    assert.ok(v.includes(`'${col}'`), `missing ledger column ${col}`);
  }
  assert.ok(tenantBlock.includes('موقوفة مؤقتًا عن الصرف'));
  assert.ok(tenantBlock.includes("${held ? 'release' : 'hold'}"));
});

test('rules: multiple scoped rules dialog and table in admin order', () => {
  const v = slice(tenantBlock, 'async function viewRules',
    'const isHeld');
  assertOrder(v, ['قاعدة جديدة', 'الاسم', 'النوع', 'مسوق محدد',
    'مجموعة مسوقين', 'حملة محددة', 'منتج / خدمة', 'تُطبّق على',
    'أقل دفعة مؤهلة', 'فترة الانتظار (أيام) قبل الاستحقاق', 'الاعتماد',
    'تبدأ من', 'تنتهي في (اختياري)', 'نص للمسوقين',
    'القاعدة', 'الشروط', 'النطاق', 'السريان', 'الحالة', 'عمولات',
    'تعديل', 'تفعيل', 'أرشفة'], 'tenant commission rules');
  assert.ok(v.includes('/api/app/finance/commission-rules/context'));
  assert.ok(v.includes('القاعدة النشطة لا تتغير شروطها'));
});

test('payouts: hero, KPIs, withdrawals, statements, manual, history', () => {
  const v = slice(tenantBlock, 'async function viewPayouts()',
    'async function settingsPayments');
  assertOrder(v, ['الصرف والسحب', 'طلب سحب لمسوق',
    'الصرف والسحب بلا صرف مزدوج', 'إيرادات منسوبة للمسوقين',
    'عمولات مستحقة الصرف', 'مدفوعة للمسوقين',
    'طلبات سحب بانتظار المراجعة', 'طلبات السحب',
    'الكل', 'بانتظار المراجعة', 'معتمدة', 'تم تحويلها', 'مرفوضة',
    'ملغاة', 'كشوف المسوقين', 'صرف يدوي مباشر', 'تسجيل الصرف',
    'عمليات الصرف المسجلة'], 'tenant payouts');
  for (const label of ['اعتماد طلب السحب', 'رفض طلب السحب',
    'تسجيل تحويل طلب السحب', 'مرجع التحويل البنكي', 'تاريخ التحويل',
    'حوّل المبلغ من البنك أولًا']) {
    assert.ok(v.includes(label), `missing ${label}`);
  }
  assert.ok(tenantBlock.includes('withdrawalCreateDialog'));
  assert.ok(tenantBlock.includes('/payout-details'));
});

test('settings payments: Tap form then finance rules, admin order', () => {
  const v = slice(tenantBlock, 'async function settingsPayments',
    'async function viewFinance()');
  assertOrder(v, ['بوابة الدفع Tap', 'تفعيل الدفع الإلكتروني عبر Tap',
    'البيئة الحالية', 'من أين أحصل على المفاتيح؟', 'قواعد المالية',
    'أقل صافي دفعة يجعل الإحالة ناجحة', 'العملة الافتراضية',
    'مبدأ الشخصين'], 'tenant settings payments');
  assert.ok(v.includes('مفاتيح البيئة التجريبية'));
  assert.ok(v.includes('مفاتيح البيئة الحقيقية'));
  assert.ok(v.includes('/api/app/finance/tap'));
  assert.ok(v.includes('/api/app/finance/settings'));
});

test('summary: hero, KPIs, recent tables', () => {
  const v = slice(tenantBlock, 'async function viewFinance()',
    'async function withdrawalCreateDialog()');
  assertOrder(v, ['ملخص المالية', 'مالية منشأتك في مكان واحد',
    'فواتير صادرة', 'المتبقي للتحصيل', 'دفعات بانتظار التأكيد',
    'أحدث الفواتير', 'أحدث الدفعات'], 'tenant finance summary');
});

test('shared labels match admin exactly', () => {
  const labels = ['الفواتير والقيود', 'إصدار فاتورة', 'تسجيل دفعة',
    'دفعات العملاء، مؤكدة قبل أي عمولة',
    'عمولات على المحصّل فعليًا فقط', 'الصرف والسحب بلا صرف مزدوج',
    'القاعدة المطبّقة (نسخة مجمّدة)', 'طلبات السحب', 'كشوف المسوقين',
    'صرف يدوي مباشر', 'عمليات الصرف المسجلة', 'قواعد العمولة',
    'بوابة الدفع Tap', 'قواعد المالية'];
  for (const l of labels) {
    assert.ok(adminBlock.includes(l) || admin.includes(l),
      `admin has ${l}`);
    assert.ok(tenantBlock.includes(l), `tenant has ${l}`);
  }
});

test('old thin finance pages and routes are gone', () => {
  for (const gone of ['viewInvoiceDetail', 'viewPaymentDetail',
    'viewCommissionDetail', 'فاتورة يدوية جديدة', 'صرف رغم الحد']) {
    assert.ok(!sub.includes(gone), `old thin finance left: ${gone}`);
  }
  assert.ok(!parity.includes("app.get('/finance/invoices'"),
    'split finance routes removed');
  assert.ok(!legacy.includes("app.put('/finance/invoices'"),
    'legacy manual invoice route removed');
  assert.ok(routes.includes('FINANCE_PANEL.mount(app, A)'));
  for (const p of ["'/finance/invoices'", "'/finance/payments'",
    "'/finance/commissions'", "'/finance/withdrawals'",
    "'/finance/commission-rules'", "'/finance/payouts'",
    "'/finance/accounting-entries'", "'/finance/tap'"]) {
    assert.ok(panel.includes(p), `finance-panel route ${p}`);
  }
});
