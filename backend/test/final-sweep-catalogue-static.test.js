'use strict';
/* Final sweep static guards: billing/plan planCard exists (both pages
 * crashed without it), past-due invoices keep a pay button, health
 * maps backend label_ar/last_runs, login has the MFA step, account
 * order is 2FA -> password -> sessions -> بياناتي, bookings deferred
 * owner items are named with no dead buttons. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const sub = fs.readFileSync(
  path.join(__dirname, '../../frontend/subscriber.js'), 'utf8');

test('planCard defined once and used by billing + plan', () => {
  assert.equal((sub.match(/function planCard\(/g) || []).length, 1);
  assert.ok((sub.match(/planCard\(/g) || []).length >= 3);
});

test('past-due invoice keeps its pay button', () => {
  assert.ok(sub.includes("['issued', 'past_due'].includes(inv.status)"));
});

test('health maps backend label_ar and last_runs stream shape', () => {
  assert.ok(sub.includes('e.label_ar'));
  assert.ok(sub.includes('STREAM_AR'));
  assert.ok(sub.includes('sum.problems'));
});

test('login MFA step posts to /api/saas/mfa', () => {
  assert.ok(sub.includes('renderMfaStep'));
  assert.ok(sub.includes("'/api/saas/mfa'"));
  assert.ok(sub.includes('r.mfa_required'));
});

test('account order: 2FA card before password before بياناتي', () => {
  const acct = sub.slice(sub.indexOf('async function viewAccount()'));
  const i2fa = acct.indexOf('التحقق بخطوتين (2FA)');
  const iPw = acct.indexOf("'كلمة المرور'");
  const iName = acct.indexOf("'بياناتي'");
  assert.ok(i2fa > -1 && iPw > i2fa && iName > iPw,
    `order ${i2fa} ${iPw} ${iName}`);
});

test('team 2FA badge/reset and no invalid suspended status', () => {
  assert.ok(sub.includes('u.mfa_enabled'));
  assert.ok(sub.includes('/reset-2fa'));
  const team = sub.slice(sub.indexOf('async function viewUsers()'),
    sub.indexOf('const viewTeam'));
  assert.ok(!team.includes("['suspended'"));
});

test('overview decision inbox + change summary + knowledge bar', () => {
  assert.ok(sub.includes('async function decisionInbox()'));
  assert.ok(sub.includes('function changeSummary(o)'));
  assert.ok(sub.includes('o.knowledge_pending'));
});

test('bookings deferred owner items named, not built', () => {
  for (const w of ['حجز البطاقة', 'العربون', 'الاسترداد التلقائي',
    'تذكير واتساب', 'الفروع المتعددة']) assert.ok(sub.includes(w), w);
});

test('notifications links restricted to in-panel hashes', () => {
  assert.ok(sub.includes('/^#\\//.test(x.link'));
});

test('design staff read-only banner', () => {
  assert.ok(sub.includes('designMgr'));
});
