'use strict';
/* Forms panel parity (2026-12-29, owner standard: exact match): the
 * tenant forms list/editor must carry the admin table, create dialog,
 * schema field editor, buttons and workflow in admin order, with none of
 * the old thin tenant page left; the public page renders every field
 * type. Static: no DB or browser needed. The DB isolation/workflow
 * suite lives in forms-panel-parity.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const store = fs.readFileSync(path.join(root, 'frontend/app.js'), 'utf8');
const admin = fs.readFileSync(
  path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const panel = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/forms-panel.js'), 'utf8');
const parity = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/panel-parity.js'), 'utf8');
const routes = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/routes.js'), 'utf8');
const pub = fs.readFileSync(
  path.join(__dirname, '../src/modules/orbit/public.js'), 'utf8');

const slice = (src, start, end) =>
  src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const tenantBlock = slice(sub, 'forms parity: copied from the admin panel',
  'const referralTable =');
const tenantList = slice(sub, 'async function viewForms()',
  '// Visitor preview');
const tenantEditor = slice(sub, 'async function viewForm(key)',
  'const referralTable =');
const order = (src, labels) => labels.map((l) => src.indexOf(l));
const assertOrder = (src, labels, what) => {
  const at = order(src, labels);
  assert.ok(at.every((i) => i >= 0),
    `${what}: all present (${labels.filter((_, i) => at[i] < 0)})`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), `${what}: admin order`);
};

test('list: admin table columns, create dialog, key route', () => {
  for (const col of ['النموذج', 'المفتاح', 'اللغة', 'الحقول', 'الإرسالات',
    'الحالة', 'آخر تعديل']) {
    assert.ok(tenantList.includes(`'${col}'`), `column ${col}`);
    assert.ok(admin.includes(`'${col}'`), `admin column ${col}`);
  }
  assertOrder(tenantList, ["shell('النماذج'", 'dialog(\'نموذج جديد\'',
    'لا توجد نماذج بعد.'], 'tenant list elements');
  assert.ok(tenantList.includes("href: `#/forms/${f.key}`"));
  assert.ok(tenantList.includes("location.hash = `#/forms/${r.key}`"));
  assert.ok(sub.includes(String.raw`[/^\/forms\/([a-z0-9-]+)$/, viewForm]`));
  // Default create fields are the admin standard fields, in order.
  assertOrder(tenantList, ["key: 'name'", "key: 'phone'", "key: 'email'",
    "key: 'company'"], 'create dialog default fields');
  // The old thin editor is gone.
  for (const gone of ['fields_text', 'viewFormSubmissions', 'inquiry_form',
    'حقلًا واحدًا على الأقل']) {
    assert.ok(!tenantBlock.includes(gone), `old thin page remnant ${gone}`);
  }
});

test('editor: admin order, schema editor, version conflict, archive/activate', () => {
  assertOrder(tenantEditor, ['حفظ', 'أرشفة', 'تفعيل', 'معاينة',
    'المفتاح ${f.key} · الإصدار ${f.version}',
    "h('h2', null, 'الحقول')", "h('h2', null, 'بعد الإرسال')",
    'المعاينة ورابط النموذج', "h('h2', null, 'الردود')"],
  'tenant editor elements');
  assert.ok(tenantEditor.includes('expected_version: f.version'));
  assert.ok(tenantEditor.includes("e.code === 'version_conflict'"));
  assert.ok(tenantEditor.includes('dirtyCheck = () =>'));
  for (const p of ['/api/app/forms/', '/archive', '/activate',
    '/submissions']) {
    assert.ok(tenantBlock.includes(p), `missing API ${p}`);
  }
  // Schema editor carries the admin array tools and labels.
  for (const token of ['تحريك لأعلى', 'تحريك لأسفل', 'إضافة عنصر',
    'وصلت للحد الأعلى', 'JSON غير صالح', 'نص الموافقة', 'إظهار بشرط',
    'بريد إضافي للتنبيه']) {
    assert.ok(tenantBlock.includes(token), `schema editor ${token}`);
    assert.ok(admin.includes(token), `admin schema editor ${token}`);
  }
  // Preview renders conditional logic and consent like the public page.
  for (const token of ['show_if', 'consent_text', 'multi_select', 'radio',
    'public_url', '#/orders/${s.id}', '#/leads/${s.lead_id}']) {
    assert.ok(tenantBlock.includes(token), `preview/replies ${token}`);
  }
});

test('backend: one owner, tenant-scoped SQL, module gate, key isolation', () => {
  assert.ok(routes.includes('FORMS_PANEL.mount(app, A)'));
  assert.ok(!parity.includes("app.get('/forms'"));
  assert.ok(!parity.includes("app.put('/forms'"));
  assert.ok(!parity.includes("'/forms/:id/submissions'"));
  for (const route of ["app.get('/forms'", "app.post('/forms'",
    "app.get('/forms/:key'", "app.put('/forms/:key'",
    "app.post('/forms/:key/archive'", "app.post('/forms/:key/activate'",
    "app.get('/forms/:key/submissions'", "app.get('/forms/:key/preview'"]) {
    assert.ok(panel.includes(route), `route ${route}`);
  }
  assert.ok(panel.includes("assertModule(req.ent, 'forms')"));
  assert.ok(panel.includes('version_conflict'));
  assert.ok(panel.includes('checkDefinition'));
  // Every forms query is tenant-scoped (no bare key lookup).
  for (const m of panel.matchAll(/FROM forms[^`']*/g)) {
    assert.ok(m[0].includes('tenant_id'), `unscoped forms query: ${m[0]}`);
  }
  assert.ok(panel.includes('internalKey(req.tenant.id, key)'));
});

test('public page: tenant form route, every field type, honeypot/idempotency', () => {
  assert.ok(pub.includes("'/api/orbit/forms/:key'"));
  assert.ok(pub.includes("'/api/orbit/forms/:key/submissions'"));
  assert.ok(pub.includes(String.raw`forms\/[a-z0-9-]+`));
  assert.ok(store.includes("page: 'tenant-form'"));
  assert.ok(store.includes('function viewTenantForm'));
  for (const token of ["'textarea'", "'select'", "'radio'", "'multi_select'",
    "'checkbox'", "'consent'", 'show_if', '_hp', '_idem', 'affiliateRef()',
    'details.fields']) {
    assert.ok(store.includes(token), `storefront form ${token}`);
  }
});
