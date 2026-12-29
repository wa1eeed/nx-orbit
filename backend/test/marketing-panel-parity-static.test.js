'use strict';
/* Marketing panel parity (2026-12-29, owner standard: exact match):
 * the tenant tracking/campaigns/analytics/landing-performance/
 * verification/marketers/referrals/program pages are near-verbatim
 * copies of the admin views (same components, classes, button places,
 * tabs and element order) calling the admin-shaped tenant API in
 * marketing-panel.js. Named adaptations: tenant storefront destinations
 * and pickers, manual marketer creation, referral stage beside the
 * money status, tenant verification quota, and no super-admin surfaces
 * (Monid key, catalog sync, quota allocation, agent card). Static: no
 * DB or browser needed. DB suite: marketing-panel-parity.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const admin = fs.readFileSync(
  path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const panel = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/marketing-panel.js'), 'utf8');
const routes = fs.readFileSync(
  path.join(__dirname, '../src/modules/saas/routes.js'), 'utf8');

const slice = (src, start, end) =>
  src.slice(src.indexOf(start), src.indexOf(end, src.indexOf(start)));
const assertOrder = (src, labels, what) => {
  const at = labels.map((l) => src.indexOf(l));
  assert.ok(at.every((i) => i >= 0),
    `${what}: all present (${labels.filter((_, i) => at[i] < 0)})`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), `${what}: admin order`);
};
const tabsOf = (src) => {
  const at = src.indexOf('const AN_TABS =');
  const seg = src.slice(at, src.indexOf('];', at));
  return [...seg.matchAll(/'([a-z]+)', '([^']+)'/g)].map(x => x[2]);
};

test('analytics tabs: identical labels and order in admin and tenant', () => {
  assert.deepEqual(tabsOf(sub), tabsOf(admin));
  assert.equal(tabsOf(sub).length, 6);
});

test('marketing views exist once and call the tenant admin-shaped API', () => {
  for (const fn of ['viewLinks', 'viewLinkDetail', 'viewCampaigns',
    'viewCampaignDetail', 'viewAnalytics', 'viewLandingPerformance',
    'viewVerification', 'viewAffiliates', 'viewAffiliateDetail',
    'viewReferrals', 'viewAffiliateProgram']) {
    assert.equal((sub.match(new RegExp(`async function ${fn}\\(`, 'g')) || []).length, 1, fn);
  }
  for (const p of ['/api/app/tracking/links', '/api/app/tracking/destinations',
    '/api/app/tracking/stats', '/api/app/campaigns/pickers',
    '/api/app/analytics/overview', '/api/app/analytics/funnel',
    '/api/app/analytics/breakdown', '/api/app/analytics/landing-performance',
    '/api/app/analytics/visitors/', '/api/app/verify/overview',
    '/api/app/verify/claim', '/api/app/verify/run', '/api/app/verify/watchlists',
    '/api/app/affiliates', '/api/app/referrals', '/api/app/affiliate-program',
    '/api/app/affiliate-groups']) {
    assert.ok(sub.includes(p), p);
  }
  assert.ok(!sub.includes('/api/hub/verify'), 'no admin verify endpoint');
  assert.ok(!sub.includes('/api/app/verify/key'), 'Monid key is super-admin only');
  assert.ok(!sub.includes('/api/app/verify/catalog/sync'), 'catalog sync is super-admin only');
  assert.ok(sub.includes("if (p === 'verify.manage') return false"));
});

test('links: admin elements in admin order (stats, filters, table, dialog fields)', () => {
  const list = slice(sub, 'async function viewLinks()', 'async function viewLinkDetail');
  assertOrder(list, ['روابط التتبع', 'رابط جديد'], 'links header');
  const dlg = slice(sub, 'function linkDialog(', 'async function viewLinks()');
  assertOrder(dlg, ['اسم الرابط', 'المسوق', 'الرابط النهائي'],
    'link dialog');
});

test('campaigns + landing performance: admin order', () => {
  const list = slice(sub, 'async function viewCampaigns()', 'async function viewCampaignDetail');
  assertOrder(list, ['الحملات', 'حملة جديدة'], 'campaigns header');
  const lp = slice(sub, 'async function viewLandingPerformance()', 'const CSTAT');
  assert.ok(lp.includes('/api/app/analytics/landing-performance'));
  assert.ok(!lp.includes('#/pages/'), 'no admin page links');
});

test('marketers/referrals/program: chips, review dialog, groups in admin order', () => {
  const list = slice(sub, 'async function viewAffiliates()', 'async function viewAffiliateDetail');
  assertOrder(list, ['المسوقون', 'مسوق جديد'], 'marketers header');
  const refs = slice(sub, 'function referralsTable(', 'async function viewAffiliateProgram');
  assert.ok(refs.includes('reviewDialog(r)'));
  const dlg = slice(sub, 'function reviewDialog(', 'async function viewReferrals()');
  assert.ok(dlg.includes('reason'), 'mandatory review reason field');
  const prog = slice(sub, 'async function viewAffiliateProgram()', 'const NOTE_AR');
  assertOrder(prog, ['برنامج التسويق بالعمولة', 'مجموعات المسوقين'], 'program');
  assert.ok(!prog.includes('/affiliate/'), 'no platform affiliate page copy');
});

test('verification: intent templates, plan preview, watchlists, visual cards; no super-admin controls', () => {
  const v = slice(sub, 'async function viewVerification()', 'function statsBlock');
  assert.ok(v.includes('siItemCard') || sub.includes('function siItemCard'));
  assert.ok(v.includes('watchlist') || v.includes('قوائم المراقبة') || v.includes('قائمة مراقبة'));
  assert.ok(v.includes('tenant_quota'));
  assert.ok(!v.includes('catalog/sync'));
  assert.ok(!v.includes('verify/key'));
});

test('backend: mounted before legacy handlers, tenant-scoped, free-only verify', () => {
  assert.ok(routes.indexOf('MARKETING_PANEL.mount') > routes.indexOf('FORMS_PANEL.mount'));
  assert.ok(routes.indexOf('MARKETING_PANEL.mount') < routes.indexOf('\nPANEL.mount'));
  assert.ok(panel.includes("gate(req, 'tracking')"));
  assert.ok(panel.includes("gate(req, 'verification')"));
  assert.ok(panel.includes('verify_runs_month'));
  assert.ok(!panel.includes('saveKey') && !panel.includes('syncCatalog'));
});

test('no extra sidebar items for marketing pages', () => {
  const nav = slice(sub, 'const NAV = [', '];');
  for (const r of ['#/links', '#/campaigns', '#/analytics', '#/verification',
    '#/affiliates', '#/referrals', '#/affiliate-program']) {
    assert.equal((nav.match(new RegExp(`'${r}'`, 'g')) || []).length, 1, r);
  }
  assert.ok(!nav.includes('#/landing-performance'));
});
