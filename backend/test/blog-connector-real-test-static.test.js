'use strict';
/* Owner 2026-12-30: blog connector key test must be real. Cloudflare blocked
 * default library User-Agents to the blog app with error 1010 (a 403 that
 * looks like a rejected key) while the panel test only checked the DB row
 * and reported success. These guards keep the fix in place. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');

test('hub outbound calls carry an explicit User-Agent', () => {
  const s = read('backend/src/modules/content/connections.js');
  assert.match(s, /'user-agent': 'NX-Orbit-Hub\/1\.0'/);
});

test('blog key test actually calls the blog app and reports the real reason', () => {
  const s = read('backend/src/modules/content/connections.js');
  const fn = s.slice(s.indexOf('async function testBlogKey'), s.indexOf('async function updateBlogKey'));
  assert.match(fn, /blog_status/);
  assert.match(fn, /1010/);
  assert.match(fn, /authorization: `Bearer \$\{token\}`/);
});

test('blog app accepts nxb_ keys and the full connector URL pasted as key', () => {
  const s = read('blog/src/server.js');
  assert.match(s, /\^nxb_\[A-Za-z0-9_-\]/);
  assert.doesNotMatch(s, /\^orb_\[A-Za-z0-9_-\]/);
  assert.ok(s.includes(String.raw`blog\.(orbit\.)?nx\.sa\/mcp\/`));
  assert.match(s, /hubVerify/);
  assert.match(s, /'user-agent': 'NX-Orbit-Blog\/1\.0'/);
});

test('panel shows the real test error, not a guessed status', () => {
  const s = read('backend/src/admin/public/admin.js');
  assert.match(s, /الاتصال بالمدونة يعمل بهذا المفتاح/);
  assert.match(s, /r\.error \|\| 'فشل اختبار المفتاح'/);
});
