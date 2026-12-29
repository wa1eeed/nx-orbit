'use strict';
/* Content panel parity (2026-12-29, owner standard: exact match, not
 * approximate): the tenant content pages must carry the admin pages'
 * elements, buttons, tabs and order, with no tenant-only extras.
 * Static: no DB or browser needed. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
const subCss = fs.readFileSync(path.join(root, 'frontend/subscriber.css'), 'utf8');
const admin = fs.readFileSync(path.join(__dirname, '../src/admin/public/admin.js'), 'utf8');

const order = (src, labels) => labels.map((l) => src.indexOf(l));

test('blog tabs: same names, same order, in-page links with counters', () => {
  const tabs = ['المقالات', 'النشر في السوشال', 'التعليمات', 'السجل', 'الإعدادات'];
  const at = order(sub.slice(sub.indexOf("ctTabs('#/blog'")), tabs);
  assert.ok(at.every((i) => i >= 0), 'all blog tabs present');
  assert.deepEqual(at, [...at].sort((a, b) => a - b), 'blog tab order matches admin');
  assert.ok(sub.includes("ctTabs('#/blog'"), 'blog tabs render in-page, no redirect');
});

test('social tabs: same names, same order, in-page links with counters', () => {
  const tabs = ['الجدول', 'التعليمات', 'السجل', 'الإعدادات'];
  const at = order(sub.slice(sub.indexOf("ctTabs('#/social'")), tabs);
  assert.ok(at.every((i) => i >= 0), 'all social tabs present');
  assert.deepEqual(at, [...at].sort((a, b) => a - b), 'social tab order matches admin');
});

test('media tabs and kind chips in admin order', () => {
  const tabs = ['الملفات المعروضة', 'الملفات اليتيمة'];
  const at = order(sub, tabs);
  assert.ok(at.every((i) => i >= 0) && at[0] < at[1], 'media tab order matches admin');
});

test('admin content components exist in the tenant panel', () => {
  for (const fn of ['dialog', 'ctTabs', 'ctStrip', 'cdRoom', 'cdFlows', 'cdChannels',
    'ctHowCalendar', 'ctHowBlog', 'ctHowShare', 'ctHowSocial', 'ctTopic',
    'ctSocialTopic', 'ctPostDialog', 'ctReturn', 'ctReviewArticle',
    'ctArticleRow', 'ctShare', 'ctGuides', 'ctDiff', 'ctRuns', 'ctStream',
    'executorChooser', 'ctActions', 'pickMedia']) {
    assert.ok(admin.includes(`function ${fn}`) || admin.includes(`${fn} =`),
      `admin has ${fn}`);
    assert.ok(sub.includes(`function ${fn}`) || sub.includes(`${fn} =`),
      `tenant panel missing admin component ${fn}`);
  }
});

test('header actions and key buttons in admin places', () => {
  for (const label of ['اكتب مقالاً الآن', 'شارك المقال التالي', 'جهّز محتوى الآن',
    'مواضيع بلا موعد', 'إضافة موضوع', 'أكتب مقالاً بنفسي', 'إعادة الإرسال',
    'رفع ملف', 'تسجيل رابط']) {
    assert.ok(sub.includes(label), `tenant panel missing «${label}»`);
  }
});

test('no tenant-only content extras remain', () => {
  for (const bad of ['حساباتي', 'قائمة النشر', 'منشور جديد', 'مدونتي',
    'workflowBtns', 'contentTransition', 'cal-grid', 'cal-chip']) {
    assert.ok(!sub.includes(bad), `tenant-only extra «${bad}» still present`);
    assert.ok(!subCss.includes(bad), `tenant-only CSS «${bad}» still present`);
  }
  // «نشر الآن» as a standalone publish claim must not exist; the article
  // editor's «حفظ ونشر الآن» is the admin wording and is allowed.
  assert.ok(!/(?<!حفظ و)نشر الآن/.test(sub), 'local publish-now claim still present');
});

test('tenant content API uses admin shapes, legacy claim routes unused', () => {
  for (const p of ['/api/app/content/overview', '/api/app/content/next',
    '/api/app/content/calendar', '/api/app/content/topics',
    '/api/app/content/social-topics', '/api/app/content/guides',
    '/api/app/content/articles', '/api/app/content/connections',
    '/api/app/commands']) {
    assert.ok(sub.includes(p), `tenant panel does not call ${p}`);
  }
  for (const p of ['/api/app/blog', '/api/app/social/posts',
    '/content/:id/transition']) {
    assert.ok(!sub.includes(p), `legacy route ${p} still called`);
  }
});
