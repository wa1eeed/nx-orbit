'use strict';
/* Radical per-tenant AI design: sanitization, scoping, templates, guide. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../src/modules/saas/design');

test('custom HTML strips scripts, handlers, iframes, forms and unsafe URLs', () => {
  // v2: https images/links are allowed; http, javascript: and handlers are not.
  const out = D.sanitizeHtml(`<section class="x" onclick="evil()"><script>alert(1)</script>
    <iframe src="https://evil.example"></iframe><form action="/x"><input></form>
    <a href="javascript:evil()" onmouseover="x()">رابط</a>
    <a href="#booking">احجز</a><img src="http://evil.example/a.png" onerror="x()">
    <img src="/media/tenant/a.png" alt="صورة"><p style="color:red">نص</p></section>`);
  assert.doesNotMatch(out, /script|iframe|form|input|onclick|onerror|onmouseover|evil\.example|javascript:|style=/);
  assert.match(out, /href="#booking"/);
  assert.match(out, /src="\/media\/tenant\/a\.png"/);
  assert.match(out, /نص/);
});

test('custom CSS is scoped, drops imports/external urls/fixed, keeps media', () => {
  const css = D.scopeCss(`@import url(https://evil.example/x.css);
    .hero{color:red;background:url(http://evil.example/a.png);position:fixed}
    body{margin:0} *{box-sizing:border-box}
    @font-face{font-family:x;src:url(/x.woff2)}
    @media (max-width:700px){.hero{color:blue}}`, 'orbit-custom-x');
  assert.doesNotMatch(css, /@import|evil\.example|@font-face|position:fixed/);
  assert.match(css, /\.orbit-custom-x \.hero\{/);
  assert.match(css, /\.orbit-custom-x\{margin:0\}/);
  assert.match(css, /@media \(max-width:700px\)\{\.orbit-custom-x \.hero/);
});

test('design spec clamps tokens and rejects unknown layout values', () => {
  const d = D.sanitizeDesign({ tokens: { bg: 'red', radius: 999, typeScale: 9,
      headingWeight: 100, motion: 'wild' },
    layout: { hero: 'nope', navbar: 'floating', footer: 'dark' },
    hero: { title_ar: 'عنوان', cta_href: 'http://evil.example' }, // https CTA allowed in v2, http not
    sections: [{ type: 'features', items: [{ title_ar: 'ميزة' }] },
      { type: 'unknown' }, { type: 'custom', html: '<div>قسم</div>', css: '.a{color:#111}' }] });
  assert.strictEqual(d.tokens.bg, '#faf6ee');
  assert.strictEqual(d.tokens.radius, 40);
  assert.strictEqual(d.tokens.typeScale, 1.35);
  assert.strictEqual(d.tokens.headingWeight, 900);
  assert.strictEqual(d.layout.hero, 'split');
  assert.strictEqual(d.layout.navbar, 'floating');
  assert.strictEqual(d.hero.cta_href, '#services');
  assert.deepStrictEqual(d.sections.map(s => s.type), ['features', 'custom']);
  assert.match(d.sections[1].css, /\.orbit-custom-/);
});

test('starter templates are radically different per activity', () => {
  const opts = D.designOptions();
  assert.deepStrictEqual(opts.templates.map(t => t.key),
    ['clinic', 'store', 'services', 'subscriptions']);
  const heroes = new Set(opts.templates.map(t => t.design.layout.hero));
  const bgs = new Set(opts.templates.map(t => t.design.tokens.bg));
  assert.strictEqual(heroes.size, 4);
  assert.strictEqual(bgs.size, 4);
});

test('design guide teaches inspiration with a copyright boundary', () => {
  const g = D.designGuide();
  assert.match(g.inspiration.how, /screenshot/);
  assert.match(g.inspiration.copyright_boundary, /Never copy/);
  assert.ok(g.arabic_example_prompts.some(p => p.includes('بروح هذا الموقع')));
});

test('MCP + panel + storefront wiring exists', () => {
  const root = path.join(__dirname, '..', '..');
  const routes = fs.readFileSync(path.join(root, 'backend/src/modules/saas/routes.js'), 'utf8');
  for (const tool of ['get_design_guide', 'get_design', 'list_design_options', 'apply_design',
    'create_custom_section', 'preview_design', 'publish_design', 'rollback_design']) {
    assert.match(routes, new RegExp(tool));
  }
  assert.match(routes, /assertModule\(req\.ent, 'design'\)/);
  const sub = fs.readFileSync(path.join(root, 'frontend/subscriber.js'), 'utf8');
  assert.match(sub, /viewDesign/);
  assert.match(sub, /بروح هذا الموقع/);
  assert.match(sub, /لا ننسخ نصوص أي موقع/);
  const app = fs.readFileSync(path.join(root, 'frontend/app.js'), 'utf8');
  assert.match(app, /tenant-designed/);
  assert.match(app, /design_preview/);
});
