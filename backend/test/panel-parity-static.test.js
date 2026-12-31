'use strict';
/* Panel parity (2026-12-29): every admin page has a client-panel page with
 * the same workflow, and the client design layer mirrors admin.css.
 * Static: no DB or browser needed. The DB isolation suite lives in
 * panel-parity.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const subCss = fs.readFileSync(path.join(root, 'frontend/subscriber.css'), 'utf8');
const admin = fs.readFileSync(path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');
const adminCss = fs.readFileSync(path.join(__dirname, '../src/admin/public/admin.css'), 'utf8');
const parity = ['panel-parity.js', 'settings-panel.js', 'integrations-panel.js']
  .map(f => fs.readFileSync(path.join(__dirname, '../src/modules/saas', f), 'utf8'))
  .join('\n');

test('subscriber.js parses, no duplicate view functions', () => {
  assert.doesNotThrow(() => new Function(sub));
  const names = [...sub.matchAll(/^ {2}(?:async )?function (view[A-Za-z]+)\s*\(/gm)].map(m => m[1]);
  const dup = names.filter((n, i) => names.indexOf(n) !== i);
  assert.deepEqual(dup, [], `duplicate views: ${dup.join(', ')}`);
});

test('every admin sidebar page has a client equivalent (or documented exclusion)', () => {
  // admin href -> client href; null = super-admin-only exclusion.
  const MAP = {
    '#/': '#/', '#/commands': '#/commands',
    '#/content/calendar': '#/calendar', '#/content/blog': '#/blog',
    '#/content/social': '#/social', '#/media': '#/media',
    '#/requests': '#/orders', '#/orbit-products': '#/services',
    '#/orbit-physical': '#/products', '#/orbit-plans': '#/plans',
    '#/orbit-booking': '#/bookings', '#/leads': '#/leads',
    '#/emails': '#/emails', '#/customers': '#/customers', '#/forms': '#/forms',
    '#/links': '#/links', '#/campaigns': '#/campaigns',
    '#/analytics': '#/analytics', '#/verification-center': '#/verification', '#/reputation': '#/reputation',
    '#/affiliates': '#/affiliates', '#/referrals': '#/referrals',
    '#/affiliate-program': '#/affiliate-program',
    '#/invoices': '#/invoices', '#/payments': '#/payments',
    '#/commissions': '#/commissions', '#/payouts': '#/payouts',
    '#/saas': null, // tenants/plans administration: super-admin only
    '#/ai': '#/mcp', '#/health': '#/health', // adapted: tenant page health
    '#/settings': '#/settings', '#/audit': '#/audit',
  };
  const nav = admin.slice(admin.indexOf('const NAV = ['), admin.indexOf('const SETTINGS = ['));
  const adminHrefs = [...nav.matchAll(/'(#\/[^']*)'/g)].map(m => m[1]);
  assert.ok(adminHrefs.length >= 30, `admin nav parsed (${adminHrefs.length})`);
  for (const href of adminHrefs) {
    assert.ok(href in MAP, `admin page ${href} missing from parity map`);
    const client = MAP[href];
    if (client) assert.ok(sub.includes(`href: '${client}'`),
      `client nav missing ${client} (admin ${href})`);
  }
  // client-only extras stay reachable (settings nav / user menu / palette),
  // deliberately not sidebar items: the sidebar mirrors admin exactly.
  for (const href of ['#/notifications', '#/integrations', '#/account',
    '#/landing-performance', '#/finance', '#/billing', '#/plan', '#/team',
    '#/domain', '#/design']) {
    assert.ok(sub.includes(`'${href}'`), `client page unreachable ${href}`);
  }
});

test('detail routes exist for every admin detail page', () => {
  for (const re of ['orders', 'leads', 'customers', 'affiliates', 'links',
    'campaigns', 'commissions']) {
    assert.ok(sub.includes(String.raw`^\/` + re + String.raw`\/(\d+)$`),
      `param route for /${re}/:id`);
  }
  // Invoice detail also accepts read-only order rows (o{id}).
  for (const re of ['invoices', 'payments']) {
    assert.ok(sub.includes(String.raw`^\/` + re + String.raw`\/(o?\d+)$`),
      `param route for /${re}/:id`);
  }
  // Forms detail is by key, exactly like admin #/forms/:key.
  assert.ok(sub.includes(String.raw`^\/forms\/([a-z0-9-]+)$`),
    'param route for /forms/:key');
});

test('workflow transitions match admin statuses', () => {
  for (const step of ['start', 'submit', 'approve', 'return', 'schedule',
    'publish', 'cancel', 'retry']) {
    assert.ok(parity.includes(`${step}:`), `content workflow step ${step}`);
  }
  for (const status of ['planned', 'in_progress', 'review', 'changes',
    'approved', 'scheduled', 'published', 'failed', 'cancelled']) {
    assert.ok(parity.includes(`'${status}'`), `content status ${status}`);
  }
  assert.match(parity, /bad_transition/, 'illegal transitions refused with 409');
  assert.match(parity, /leads\/:id\/convert/, 'lead -> customer conversion');
  const reqPanel = fs.readFileSync(path.join(__dirname,
    '../src/modules/saas/requests-panel.js'), 'utf8');
  assert.match(reqPanel, /requests\/:id\/reply/, 'request reply workflow');
  const finPanel = fs.readFileSync(path.join(__dirname,
    '../src/modules/saas/finance-panel.js'), 'utf8');
  assert.match(finPanel, /finance\/invoices\/:id\/payments/, 'invoice instalments');
  assert.match(finPanel + parity, /partially_paid/, 'invoice issued->partial->paid');
  assert.match(finPanel, /finance\/withdrawals\/:id\/pay/, 'payout with bank reference');
});

test('parity endpoints are tenant-scoped (foreign id = 404)', () => {
  const handlers = [...parity.matchAll(/app\.(get|post|put|delete)\('([^']+)'/g)];
  assert.ok(handlers.length >= 35, `parity endpoints (${handlers.length})`);
  // every SQL statement that touches a tenant-owned table filters tenant
  const sql = [...parity.matchAll(/`([^`]+)`/g)].map(m => m[1])
    .filter(s => /FROM|UPDATE|DELETE FROM|INSERT INTO/.test(s));
  for (const s of sql) {
    if (/request_events|request_messages|lead_activities|webhook_deliveries|saas_tenant_sessions/.test(s)
      && !/tenant_id/.test(s)) continue; // scoped via parent row checked first
    assert.ok(/tenant_id|tenant_user_id/.test(s),
      `unscoped SQL: ${s.slice(0, 90)}`);
  }
});

test('design parity: client loads the SAME stylesheets as admin (no copied layer)', () => {
  const html = fs.readFileSync(path.join(root, 'frontend/subscriber.html'), 'utf8');
  for (const sheet of ['tabler.rtl.min.css', '/admin/_a/admin.css',
    'subscriber.css', 'identity.css', 'anti-slop.css']) {
    assert.ok(html.includes(sheet), `subscriber.html missing ${sheet}`);
  }
  // the copied-values layer that drifted must never come back
  for (const token of ['--side-w:', 'max-width:1480px', 'linear-gradient(180deg,#0B2545']) {
    assert.ok(!subCss.includes(token), `subscriber.css re-copied admin token ${token}`);
  }
  assert.match(sub, /dataset.adminTheme/, 'dark theme drives admin.css');
  assert.match(sub, /function mapCls/, 'admin class mapping present');
  assert.match(sub, /bellBtn|openPalette/, 'topbar bell + quick search like admin');
});

test('regression: catalogue pages, commission detail, no raw-JSON-only verification', () => {
  assert.match(sub, /function catalogueView/, 'services/products/plans view exists');
  assert.match(sub, /viewCommission\(id\)/, 'commission detail page exists');
  assert.match(sub, /siResultCard/, 'verification renders typed result, not raw JSON only');
  assert.match(sub, /القيود المحاسبية/, 'invoices ledger tab like admin');
  // admin calendar crash guard
  assert.match(admin, /items: \[\], free: \[\], loose: \[\]/, 'admin calendar shape guard');
});
