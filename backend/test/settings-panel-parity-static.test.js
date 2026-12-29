'use strict';
/* Settings/integrations/AI panel parity (2026-12-29, owner standard:
 * exact admin match): tenant settings sections, tabs, buttons and
 * order mirror admin.js; no link cards, no dead forms, no free-text
 * webhook events. Static: no DB or browser needed. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'frontend/subscriber.html'), 'utf8');
const admin = fs.readFileSync(path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const slice = (src, from, to) => src.slice(src.indexOf(from), to ? src.indexOf(to, src.indexOf(from)) : undefined);
const inOrder = (src, labels) => {
  const at = labels.map((l) => src.indexOf(l));
  assert.ok(at.every((i) => i >= 0), `missing one of: ${labels.join(' / ')}`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), `order: ${labels.join(' → ')}`);
};

test('settings sections: admin keys, labels and order with permissions', () => {
  const block = slice(sub, 'const SETTINGS = [', 'const SETTINGS_MODULE');
  inOrder(block, ["'storefront'", "'general'", "'storage'", "'activity'", "'seo'",
    "'payments'", "'commission-rules'", "'email'", "'notifications'", "'leads'",
    "'claude'", "'tokens'", "'knowledge'", "'tracking'", "'integrations'",
    "'users'", "'security'"]);
  for (const label of ['إعدادات الواجهة', 'هوية المتجر والتواصل', 'التخزين والوسائط',
    'قواعد العمولة', 'قاعدة المعرفة', 'التكاملات والبكسلات', 'المستخدمون والأدوار', 'سياسة الأمان']) {
    assert.ok(block.includes(label), `settings label «${label}»`);
    assert.ok(admin.includes(label), `admin has «${label}»`);
  }
  assert.ok(sub.includes('settingsAllowed'), 'role/plan filtering exists');
  assert.ok(sub.includes("location.replace(`#/settings/${sec[0]}`)"),
    'unknown section goes to first allowed');
  assert.ok(sub.includes("location.replace('#/mcp')"), 'claude opens the AI page, no link card');
  assert.ok(sub.includes("location.replace('#/mcp?tab=mcp')"), 'tokens opens MCP connections');
});

test('settings frame: admin set-wrap/set-nav/set-body/set-head mechanism', () => {
  for (const cls of ['set-wrap', 'set-nav', 'set-body', 'set-head', 'set-a', 'set-ic', 'set-h']) {
    assert.ok(sub.includes(cls), `frame class ${cls}`);
  }
  assert.ok(sub.includes('settingsFrameKey'), 'frame key (admin S.frame)');
  assert.ok(!sub.includes('settingsLegacyInto'), 'legacy link cards are gone');
});

test('storefront inside the section: identity/activity/seo tabs in order', () => {
  const block = slice(sub, 'async function settingsStorefront', 'async function settingsGeneral');
  inOrder(block, ['الهوية والمظهر', 'النشاط والوحدات والرئيسية', 'SEO/AEO/GEO']);
  for (const ep of ['/api/app/settings/${sectionKey}']) assert.ok(block.includes(ep));
  assert.ok(block.includes('sitemap') && block.includes('llms'), 'seo links present');
});

test('integrations: admin table, row buttons in order, checkbox events', () => {
  const block = slice(sub, 'async function viewIntegrations', 'const PIXELS');
  inOrder(block, ["'الاسم', 'الرابط', 'الأحداث', 'أُرسل / فشل', 'الحالة'"]);
  inOrder(block, ["'اختبار'", "'تعديل'", "'السجل'", "'حذف'"]);
  assert.ok(block.includes('X-NX-Signature'), 'signature explainer card');
  assert.ok(block.includes("shell('التكاملات', null, mgr ?"), 'Webhook button in header');
  assert.ok(sub.includes('function webhookDialog'), 'webhookDialog copied');
  assert.ok(sub.includes('rotate_secret'), 'secret rotation');
  assert.ok(!/events[^\n]*split\(/.test(slice(sub, 'function webhookDialog', 'async function viewIntegrations')),
    'no free-text comma events');
  const px = slice(sub, 'const PIXELS', 'async function viewHealth');
  for (const k of ['ga4', 'gtm', 'meta', 'tiktok', 'snapchat', 'x', 'linkedin',
    'google_verification', 'bing_verification']) {
    assert.ok(px.includes(`['${k}',`), `pixel field ${k}`);
  }
  assert.ok(!px.includes('attribution') && !px.includes('إسناد'), 'no attribution field in pixels');
  assert.ok(px.includes('الموافقة'), 'consent explainer');
});

test('AI page: admin tabs and MCP connections, no Claude API/storage rows', () => {
  const block = slice(sub, 'async function viewAi', 'const viewMcp');
  inOrder(block, ['الحالة', 'اتصالات MCP', 'المدونة والسوشال ميديا']);
  assert.ok(sub.includes('async function aiMcp'), 'aiMcp copied');
  assert.ok(sub.includes('/api/app/mcp/catalog'), 'catalog contract');
  assert.ok(sub.includes('/api/app/mcp/actions'), 'recent actions contract');
  assert.ok(sub.includes('/api/app/content/status'), 'status contract');
  assert.ok(!block.includes('Claude API'), 'no Claude API row (super-admin exclusion)');
});

test('notifications: admin timeline, mark-all only when unread, no KPI grid', () => {
  const block = slice(sub, 'async function viewNotifications', '// ---------- email center');
  assert.ok(block.includes('timeline') || block.includes('nx-timeline'), 'timeline list');
  assert.ok(block.includes('unread ?'), 'mark-all gated on unread');
  assert.ok(!block.includes('kpi-grid') && !block.includes('statStrip'), 'no KPI grid before list');
  assert.ok(block.includes('/read'), 'title click marks read');
});

test('health: admin structure under «حالة صفحتي»', () => {
  const block = slice(sub, 'async function viewHealth', 'function visitCard');
  assert.ok(block.includes("shell('حالة صفحتي'"), 'title');
  assert.ok(block.includes('تحديث الفحص'), 'refresh button');
  assert.ok(block.includes('/api/app/health'), 'health contract');
});

test('audit: toolCallCard + channel chips with counts, overview admin table', () => {
  assert.ok(sub.includes('function toolCallCard'), 'toolCallCard copied');
  const block = slice(sub, 'async function viewAudit', 'async function viewSettings');
  assert.ok(block.includes('filterChips'), 'channel chips');
  assert.ok(block.includes('count:'), 'chip counters');
  assert.ok(sub.includes('auditTable(o.recent_activity.slice(0, 8))'), 'overview uses admin audit table');
});

test('users/account/security: roles table, honest 2FA absence, sessions', () => {
  const users = slice(sub, 'async function viewUsers', 'const viewTeam');
  assert.ok(users.includes('الأدوار وصلاحياتها'), 'roles & permissions table');
  assert.ok(users.includes('بدون 2FA'), '2FA absence named, no dead button');
  inOrder(users, ["'تعديل'", "'قفل'"]);
  const account = slice(sub, 'async function viewAccount', '// ---------- audit');
  assert.ok(account.includes('هذه الجلسة'), 'this-session badge');
  assert.ok(account.includes('إنهاء كل الجلسات الأخرى'), 'end other sessions');
  assert.ok(sub.includes('async function settingsSecurity'), 'security settings copied');
});

test('commission rule button lives in the header only', () => {
  const block = slice(sub, 'async function viewRules()', '// Commission hold/release');
  assert.ok(block.includes("shell('قواعد العمولة', null, can('commissions.manage')"),
    'header button via shell');
  assert.ok(!block.includes('into'), 'no in-body duplicate button');
  assert.ok(block.includes('قاعدة عمولة جديدة'), 'dialog title');
});

test('palette carries allowed settings sections; assets bumped', () => {
  assert.ok(sub.includes('...settingsAllowed().map'), 'palette settings items');
  assert.ok(html.includes('subscriber.js?v=16') && html.includes('subscriber.css?v=16'),
    'asset versions bumped');
});

test('tenant contracts used, no super-admin endpoints', () => {
  for (const ep of ['/api/app/settings/general', '/api/app/settings/storage',
    '/api/app/settings/email', '/api/app/settings/leads-intake',
    '/api/app/settings/email-events', '/api/app/settings/email/test',
    '/api/app/content/knowledge', '/api/app/tracking/config',
    '/api/app/integrations', '/api/app/notification-rules',
    '/api/app/notification-reminder-settings', '/api/app/notification-deliveries',
    '/api/app/audit?', '/api/app/team', '/api/app/account']) {
    assert.ok(sub.includes(ep), `contract ${ep}`);
  }
  assert.ok(!sub.includes('/api/admin/'), 'no super-admin API from tenant panel');
});
