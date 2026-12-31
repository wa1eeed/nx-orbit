'use strict';
/* Platform story redesign (2026-12-31): pf-* sections are platform/sector
 * only, simulations labelled, SEO/llms surfaces complete, colour pairs
 * meet contrast, reduced-motion honoured. Static guard, no DB. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('pf story sections exist and stay behind the platform gate', () => {
  const app = read('frontend/app.js');
  for (const fn of ['pfSectors', 'pfPain', 'pfDesk', 'pfControl', 'pfRules', 'pfCalc', 'pfPaths']) {
    assert.ok(app.includes(`function ${fn}(`), fn);
  }
  assert.ok(app.includes('h+=pfSectors(lang)+pfPain(lang)+pfDesk(lang)'));
  assert.ok(app.includes('h+=pfControl(lang)+pfRules(lang)'));
  assert.ok(app.includes('h+=pfCalc(lang)+pfPaths(lang)'));
  assert.ok(app.includes("(tenantPage() ? '' : zidSections(lang))"), 'zidSections platform gate');
  assert.ok(app.includes("saas: !tenantPage() && !hidden.saas"), 'saas literal gate');
  assert.ok(app.includes("' pf-hero'"), 'pf hero platform only');
  // tenant hero keeps its own visual and points
  assert.ok(app.includes('tenantHeroVisual(route)'));
  // simulations labelled with sample names/numbers, no new price claims
  assert.ok(app.includes('محاكاة توضيحية · أسماء وأرقام عينة'));
  assert.ok(app.includes('أرقام عينة توضيحية فقط'));
  assert.ok(app.includes('ليست عرض سعر'));
});

test('pf behaviour: self-running, IO pause, sector stop-on-touch, reduced motion', () => {
  const js = read('frontend/modern.js');
  assert.ok(js.includes('data-pf-auto'));
  assert.ok(js.includes('4200'), 'sector rotation 4.2s');
  assert.ok(js.includes('touched = true'), 'stops permanently at first touch');
  assert.ok(js.includes('IntersectionObserver'));
  assert.ok(js.includes('data-pf-typed'));
  assert.ok(js.includes('data-pf-calc'));
  const css = read('frontend/modern.css');
  assert.ok(css.includes('@media (prefers-reduced-motion:reduce)'));
  assert.ok(css.includes('.pf-marquee:hover .m-marquee-track{animation-play-state:paused}'));
  assert.ok(css.includes('.pf-dark{'));
  // design.css (tenant layer) untouched by pf
  assert.ok(!read('frontend/design.css').includes('.pf-'));
});

test('SEO/llms: llms-full, well-known mirror, solutions in sitemap+llms', () => {
  const pub = read('backend/src/modules/orbit/public.js');
  assert.ok(pub.includes("'llms-full.txt'"));
  assert.ok(pub.includes("'.well-known/llms.txt'"));
  assert.ok(pub.includes('llmsFullBody'));
  for (const slug of ['services', 'stores', 'clinics', 'subscriptions']) {
    assert.ok(pub.includes(`/solutions/${slug}`), slug);
    assert.ok(pub.includes(`/en/solutions/${slug}`), `en ${slug}`);
  }
  const idx = read('frontend/index.html');
  assert.ok(idx.includes('/orbit-assets/app.js?v=13'));
  assert.ok(idx.includes('/orbit-assets/modern.css?v=2'));
  assert.ok(idx.includes('/orbit-assets/modern.js?v=2'));
  assert.ok(idx.includes('<html lang="ar" dir="rtl">'), 'html line literal');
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

test('pf colour pairs meet contrast (body target 7, floor 4.5)', () => {
  const pairs = [
    ['#14213d', '#faf6ee', 7], ['#3e4c63', '#faf6ee', 7],
    ['#7a5206', '#fffdf7', 4.5], ['#0a5546', '#faf6ee', 4.5],
    ['#f5efe0', '#0e1b30', 7], ['#c3cede', '#0e1b30', 7],
    ['#e3b34c', '#0e1b30', 4.5], ['#4cc2a6', '#0e1b30', 4.5],
    ['#b3261e', '#fcecea', 4.5], ['#ffffff', '#0a5546', 4.5],
  ];
  for (const [fg, bg, min] of pairs) {
    assert.ok(ratio(fg, bg) >= min, `${fg} on ${bg} = ${ratio(fg, bg).toFixed(2)} < ${min}`);
  }
});
