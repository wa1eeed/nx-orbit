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
test('SaaS plans section is platform-only', () => {
  assert.match(app, /saas: !tenantPage\(\) && !hidden\.saas/);
});
test('platform landing sections and sector pages are platform-only', () => {
  assert.match(app, /tenantPage\(\) \? '' : zidSections\(lang\)/);
  assert.match(app, /if \(tenantPage\(\)\) \{ viewNotFound\(route, main\); return; \}/);
});
test('tenant footer and customer auth are tenant-scoped', () => {
  assert.match(app, /if \(tenantPage\(\)\) \{\s*\n\s*\/\* Tenant footer/);
  assert.match(app, /دخول العملاء/);
  assert.match(app, /حساب عميل جديد/);
});
test('tenant hero never uses the platform simulation', () => {
  assert.match(app, /tenantPage\(\) \? tenantHeroVisual\(route\) : heroVisual\(t,lang\)/);
});
