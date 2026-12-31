'use strict';
/* Tenant/platform presentation separation (Waleed 2026-12-29): tenant
   storefronts must never render platform marketing sections. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'app.js'), 'utf8');

test('tenant detection covers slug, host and config is_platform', () => {
  assert.match(app, /function tenantPage\(\)/);
  assert.match(app, /config\.tenant\.is_platform/);
  assert.match(app, /PLATFORM_HOSTS/);
});
test('platform home is a separate marketing path with no tenant catalogue', () => {
  assert.match(app, /if \(!tenantPage\(\)\) \{ viewPlatformHome\(route, main, token\); return; \}/);
  const home = app.slice(app.indexOf('function viewPlatformHome('),
    app.indexOf('function viewHome('));
  assert.ok(home.includes('loadSaasPlans(main, token, route)'), 'platform plans only');
  for (const banned of ['data-services-region', 'data-products-region',
    'data-plans-region', 'data-booking-region']) {
    assert.ok(!home.includes(banned), banned);
  }
});
test('platform landing sections and sector pages are platform-only', () => {
  assert.match(app, /if \(tenantPage\(\)\) \{ viewNotFound\(route, main\); return; \}/);
});
test('tenant footer and customer auth are tenant-scoped', () => {
  assert.match(app, /if \(tenantPage\(\)\) \{\s*\n\s*\/\* Tenant footer/);
  assert.match(app, /دخول العملاء/);
  assert.match(app, /حساب عميل جديد/);
});
test('tenant hero never uses the platform simulation', () => {
  const tenantHome = app.slice(app.indexOf('function viewHome('),
    app.indexOf('function viewService('));
  assert.ok(tenantHome.includes('tenantHeroVisual(route)'));
  assert.ok(!tenantHome.includes('heroVisual(t,lang)'));
});
