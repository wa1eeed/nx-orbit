'use strict';
/* Reputation parity guard: same page/place/buttons/workflow in admin and
 * tenant panels (only API base + gate differ), module registered,
 * honest Google limits in code and UI copy. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function viewBody(src) {
  const start = src.indexOf('async function viewReputation()');
  assert.ok(start > -1, 'viewReputation exists');
  const end = src.indexOf('\n  async function view', start + 10);
  return src.slice(start, end === -1 ? start + 40000 : end)
    .replace("const API = '/api/app/reputation';", "const API = 'API';")
    .replace("const API = '/reputation';", "const API = 'API';")
    .replace("if (ctGate('reputation')) return null;", '')
    .replace("shellM('سمعة قوقل', null)", "shell('سمعة قوقل', null)")
    .replace(/\s+/g, ' ').trim();
}

test('admin and tenant reputation pages are the same page', () => {
  const admin = read('backend/src/admin/public/admin.js');
  const sub = read('frontend/subscriber.js');
  assert.equal(viewBody(admin), viewBody(sub));
  for (const src of [admin, sub]) {
    assert.ok(src.includes("'#/reputation'") && src.includes("'سمعة قوقل'"), 'nav place');
    for (const tab of ['التقييمات والردود', 'الشكاوى والتحليل', 'منشورات قوقل',
      'ملف المنشأة والفروع', 'الأسئلة والأجوبة', 'التنبيهات',
      'إعدادات الرد والقوالب', 'التقارير والتدقيق']) {
      assert.ok(src.includes(tab), tab);
    }
    assert.ok(src.includes('اربط قوقل بخطوة واحدة'));
    assert.ok(src.includes('لا يُنشر شيء على قوقل قبل الربط'));
  }
  assert.ok(admin.includes("[/^#\\/reputation$/, viewReputation]"));
  assert.ok(sub.includes("'/reputation': viewReputation"));
  assert.ok(sub.includes("{ key: 'reputation', label: 'سمعة قوقل'"));
  assert.ok(read('backend/src/admin/public/index.html').includes('admin.js?v=71'));
  assert.ok(read('frontend/subscriber.html').includes('subscriber.js?v=23'));
});

test('module, permissions, migration and honest Google limits', () => {
  assert.ok(read('backend/src/modules/saas/service.js')
    .includes("reputation:         { name_ar: 'سمعة قوقل'"));
  const mig = read('backend/src/db/migrations/098_reputation.sql');
  for (const t of ['rep_connections', 'rep_locations', 'rep_reviews', 'rep_posts',
    'rep_alerts', 'rep_qa', 'rep_audit', 'rep_templates', 'rep_reply_settings']) {
    assert.ok(mig.includes(`CREATE TABLE IF NOT EXISTS ${t}`), t);
    assert.ok(mig.includes('tenant_id'), 'tenant scoped');
  }
  assert.ok(mig.includes("'reputation.read'") && mig.includes("'reputation.manage'"));
  const g = read('backend/src/modules/reputation/google.js');
  assert.ok(g.includes('google_not_configured'));
  assert.ok(g.includes('GOOGLE_OAUTH_CLIENT_ID'));
  assert.ok(!/GOOGLE_OAUTH_CLIENT_SECRET\s*=\s*['"][^'"]+['"]/.test(g), 'no secret in repo');
  const svc = read('backend/src/modules/reputation/service.js');
  assert.ok(svc.includes('pending_approval'), 'approval workflow');
  assert.ok(svc.includes('auto_reply_enabled'), 'explicit auto only');
});
