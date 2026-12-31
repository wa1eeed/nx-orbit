'use strict';
/* Platform marketing home radical rebuild (2026-12-31).
 *
 * Root defect fixed here: viewHome mixed the platform marketing story with
 * the tenant catalogue (services/products/subscriptions/booking sections
 * and tenant nav), so «حجز موعد» and demo cards appeared on the platform
 * home. The home is now two separate render paths:
 *   viewPlatformHome — marketing only, platform nav, no catalogue regions
 *   tenant viewHome  — full catalogue home, tenant nav, unchanged
 * Formal business palette is scoped under body.platform-page so tenant
 * pages keep their own identity. Static guard, no DB, no live data. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const app = read('frontend/app.js');
const slice = (from, to) => {
  const a = app.indexOf(from);
  assert.ok(a >= 0, `marker ${from}`);
  const b = to ? app.indexOf(to, a) : app.length;
  assert.ok(b > a, `marker ${to}`);
  return app.slice(a, b);
};

test('platform home composition: marketing sections in order, no catalogue', () => {
  const home = slice('function viewPlatformHome(', 'function viewHome(');
  const order = ['pfHero(route)', 'pfPain(lang)', 'pfSectors(lang)', 'pfDesk(lang)',
    'pfModules(lang)', 'pfControl(lang)', 'pfRules(lang)', 'pfSteps(lang)',
    'pfCalc(lang)', 'pfPlans(lang)', 'pfFaq(lang)', 'pfPaths(lang)'];
  let at = -1;
  for (const part of order) {
    const i = home.indexOf(part);
    assert.ok(i > at, `${part} in order`);
    at = i;
  }
  for (const banned of ['data-services-region', 'data-products-region',
    'data-plans-region', 'data-booking-region', 'serviceCard(', 'bookingCard(',
    'planCard(', 'catalog(', 'zidSections(']) {
    assert.ok(!home.includes(banned), `platform home must not contain ${banned}`);
  }
  assert.ok(home.includes('loadSaasPlans(main, token, route)'), 'platform plans only');
  // viewHome routes platform away before any tenant catalogue work
  const viewHome = slice('function viewHome(', 'function viewService(');
  assert.ok(viewHome.includes('if (!tenantPage()) { viewPlatformHome(route, main, token); return; }'));
  // tenant home keeps its full catalogue
  for (const region of ['data-services-region', 'data-products-region',
    'data-plans-region', 'data-booking-region']) {
    assert.ok(viewHome.includes(region), `tenant home keeps ${region}`);
  }
  assert.ok(viewHome.includes('tenantHeroVisual(route)'));
});

test('pf sections exist; modules include Google reputation; sims labelled', () => {
  for (const fn of ['pfHero', 'pfPain', 'pfSectors', 'pfDesk', 'pfModules',
    'pfControl', 'pfRules', 'pfSteps', 'pfCalc', 'pfPlans', 'pfFaq', 'pfPaths']) {
    assert.ok(app.includes(`function ${fn}(`), fn);
  }
  const modules = slice('function pfModules(', 'function pfControl(');
  assert.ok(modules.includes('id="reputation"'), 'reputation module anchor');
  assert.ok(modules.includes('سمعة قوقل'));
  assert.ok(modules.includes("id=\"modules\"") || modules.includes('id="modules"'));
  assert.ok(app.includes('محاكاة توضيحية · أسماء وأرقام عينة'), 'simulations labelled');
  assert.ok(app.includes('أرقام عينة توضيحية فقط'), 'calculator labelled sample');
  assert.ok(app.includes('ليست عرض سعر'), 'calculator not a quote');
  assert.ok(app.includes('الأسعار التجريبية موسومة'), 'demo plan prices labelled');
  // hero addresses establishments and entrepreneurs together
  assert.ok(app.includes('منصة إدارة المنشآت ورواد الأعمال'));
  assert.ok(app.includes('for establishments and entrepreneurs'));
});

test('nav separation: platform anchors only, tenant items tenant-only', () => {
  const chrome = slice('function renderChrome(', 'function heroVisual(');
  assert.ok(chrome.includes("document.body.classList.toggle('platform-page', !tenantPage())"));
  assert.ok(chrome.includes("document.body.classList.toggle('tenant-page', tenantPage())"));
  const navAt = chrome.indexOf('Platform marketing navigation only');
  const platformBranch = chrome.slice(navAt, chrome.indexOf('} else {', navAt));
  assert.ok(app.includes("navHome: 'الرئيسية'"));
  for (const label of ['الوحدات', 'القطاعات', 'سمعة قوقل', 'الباقات', 'الأسئلة الشائعة']) {
    assert.ok(platformBranch.includes(label), `platform nav ${label}`);
  }
  for (const anchor of ['#modules', '#sectors', '#reputation', '#saas-plans', '#faq']) {
    assert.ok(platformBranch.includes(anchor), `platform nav anchor ${anchor}`);
  }
  for (const banned of ['الخدمات', 'المنتجات', 'الاشتراكات', 'الحجوزات', 'المدونة', 'استفسار']) {
    assert.ok(!platformBranch.includes(`label:'${banned}'`),
      `platform nav must not contain tenant item ${banned}`);
  }
  const tenantBranch = chrome.slice(chrome.indexOf('} else {', navAt));
  assert.ok(tenantBranch.includes('moduleItems'), 'tenant nav from modules');
  assert.ok(tenantBranch.includes('sectionOrder'), 'tenant nav from section order');
  // footer: unified NX footer (quoted from nx.sa), never tenant catalogue
  const platformFooter = chrome.slice(chrome.indexOf('Unified NX footer'),
    chrome.indexOf('var topBtn', chrome.indexOf('Unified NX footer')));
  assert.ok(platformFooter.includes('sft-main'), 'unified NX footer structure');
  assert.ok(platformFooter.includes('https://nx.sa/assets/images/vat-ksa.webp'), 'VAT logo in footer');
  for (const banned of ['/products', '/subscriptions', '/booking', '#services']) {
    assert.ok(!platformFooter.includes(banned), `platform footer must not link ${banned}`);
  }
});

test('formal palette scoped to platform page; tenant design untouched', () => {
  const css = read('frontend/modern.css');
  assert.ok(css.includes('body.platform-page{'), 'palette scope');
  for (const hex of ['#0b1f3a', '#123a6d', '#f2f5f9', '#0c5c46', '#7a5a10', '#d9b45c']) {
    assert.ok(css.includes(hex), hex);
  }
  assert.ok(css.includes('font-family:"Tajawal"'), 'Tajawal on platform page');
  assert.ok(!read('frontend/design.css').includes('.pf-'), 'design.css has no pf');
  assert.ok(!read('frontend/design.css').includes('platform-page'),
    'design.css has no platform-page');
  assert.ok(css.includes('@media (prefers-reduced-motion:reduce)'));
});

test('pf behaviour: self-running, IO pause, sector stop-on-touch, reduced motion', () => {
  const js = read('frontend/modern.js');
  assert.ok(js.includes('data-pf-auto'));
  assert.ok(js.includes('4200'), 'sector rotation 4.2s');
  assert.ok(js.includes('touched = true'), 'stops permanently at first touch');
  assert.ok(js.includes('IntersectionObserver'));
  assert.ok(js.includes('data-pf-typed'));
  assert.ok(js.includes('data-pf-calc'));
  assert.ok(js.includes('data-sim-approve'), 'reputation approve interaction');
  assert.ok(js.includes('pfSectorArmed'), 'sector chips armed independently of reveal');
});

test('SEO/llms: platform surfaces describe platform, never tenant catalogue', () => {
  const pub = read('backend/src/modules/orbit/public.js');
  assert.ok(pub.includes("'llms-full.txt'"));
  assert.ok(pub.includes("'.well-known/llms.txt'"));
  assert.ok(pub.includes('llmsFullBody'));
  assert.ok(pub.includes('PLATFORM_TITLE') && pub.includes('PLATFORM_DESC'));
  assert.ok(pub.includes('منصة إدارة المنشآت ورواد الأعمال'));
  assert.ok(pub.includes('SoftwareApplication'), 'platform schema');
  assert.ok(pub.includes('PLATFORM_FAQ'), 'FAQ schema mirrors visible FAQ');
  // platform llms: modules/reputation/plans/faq anchors, no catalogue
  const llms = pub.slice(pub.indexOf('async function llmsBody('),
    pub.indexOf('/* llms-full.txt'));
  const platformLlms = llms.slice(llms.indexOf('if (!tenant) {'),
    llms.indexOf("lines.push('## Pages', `- [Home]"));
  assert.ok(platformLlms.includes('#reputation'));
  assert.ok(platformLlms.includes('#saas-plans'));
  assert.ok(!platformLlms.includes('## Catalogue'));
  assert.ok(!platformLlms.includes('## Bookable services'));
  assert.ok(llms.includes('## Catalogue'), 'tenant llms keeps catalogue');
  // platform sitemap: solutions + blog + inquiry, no catalogue routes
  const sitemap = pub.slice(pub.indexOf('async function sitemapBody('),
    pub.indexOf('function robotsBody('));
  const platformUrls = sitemap.slice(sitemap.indexOf(": ['/', '/en/', '/inquiry'"),
    sitemap.indexOf('if (tenant) {'));
  for (const banned of ['/products', '/subscriptions', '/booking', '/services/']) {
    assert.ok(!platformUrls.includes(`'${banned}`), `platform sitemap ${banned}`);
  }
  for (const slug of ['services', 'stores', 'clinics', 'subscriptions']) {
    assert.ok(pub.includes(`/solutions/${slug}`), slug);
    assert.ok(pub.includes(`/en/solutions/${slug}`), `en ${slug}`);
  }
  const idx = read('frontend/index.html');
  assert.ok(idx.includes('/orbit-assets/app.js?v=16'));
  assert.ok(idx.includes('/orbit-assets/modern.css?v=5'));
  assert.ok(idx.includes('/orbit-assets/modern.js?v=4'));
  assert.ok(idx.includes('<html lang="ar" dir="rtl">'), 'html line literal');
  assert.ok(idx.includes('منصة إدارة المنشآت ورواد الأعمال'), 'index title');
});

test('FAQ visible text mirrors server FAQ schema text', () => {
  const pub = read('backend/src/modules/orbit/public.js');
  const questions = [
    'أنا رائد أعمال أبدأ أول نشاطي، هل Orbit يناسبني؟',
    'عندي منشأة بفروع، كيف تُدار من مكان واحد؟',
    'هل يطلع شيء باسم نشاطي بدون موافقتي؟',
    'كيف تشتغل وحدة سمعة قوقل؟',
    'كم السعر؟ وهل الأسعار المعروضة نهائية؟',
    'هل أقدر أستخدم دوميني الخاص؟',
    'كيف أبدأ؟',
  ];
  for (const q of questions) {
    assert.ok(app.includes(q), `app FAQ ${q}`);
    assert.ok(pub.includes(q), `server FAQ ${q}`);
  }
});

function lum(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test('formal palette pairs meet contrast (body target 7, floor 4.5)', () => {
  const pairs = [
    ['#0b1f3a', '#ffffff', 7], ['#33475f', '#ffffff', 7],
    ['#33475f', '#f2f5f9', 7], ['#42597a', '#ffffff', 4.5],
    ['#ffffff', '#123a6d', 7], ['#c9d6e8', '#0b1f3a', 7],
    ['#0c5c46', '#ffffff', 4.5], ['#ffffff', '#0c5c46', 4.5],
    ['#0c5c46', '#e7f2ee', 4.5], ['#7a5a10', '#ffffff', 4.5],
    ['#d9b45c', '#0b1f3a', 4.5], ['#34d399', '#0b1f3a', 4.5],
    ['#b3261e', '#fdecea', 4.5], ['#ffb4ab', '#0b1f3a', 4.5],
    ['#123a6d', '#f2f5f9', 7],
  ];
  for (const [fg, bg, min] of pairs) {
    assert.ok(ratio(fg, bg) >= min, `${fg} on ${bg} = ${ratio(fg, bg).toFixed(2)} < ${min}`);
  }
});

test('creative pass: no dead blank, light real-panel hero simulation', () => {
  const js = read('frontend/modern.js');
  // A ratio threshold hid the tall modules section forever (owner blank).
  assert.ok(!js.includes('threshold: 0.2 }'), 'no ratio reveal threshold');
  assert.ok(js.includes("rootMargin: '0px 0px -6% 0px'"), 'reveal on any intersection');
  assert.ok(js.includes('Fail-safe: content must never stay hidden'), 'reveal fail-safe');
  const app = read('frontend/app.js');
  assert.ok(app.includes('pf-sim--light'), 'light hero simulation');
  assert.ok(app.includes('sim-feed-lines'), 'rotating activity feed sentences');
  assert.ok(app.includes('تم تأكيد حجز الخميس'), 'panel-voice feed sentence');
  assert.ok(app.includes('pfBridge'), 'narrative bridges between sections');
  const css = read('frontend/modern.css');
  assert.ok(css.includes('.pf-sim--light{background:#ffffff'), 'hero sim is light');
  assert.ok(css.includes('.pf-bridge{'), 'bridge styling');
});
