'use strict';
/* Tenant AI design v2: full pages, background/header/motion, placeholders,
 * keyframes/video/https sanitization, AI chat parse + SSRF guard, wiring. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../src/modules/saas/design');

test('keyframes are renamed per scope and animation refs rewritten', () => {
  const css = '.a{animation:float 2s ease infinite}.b{animation-name:float}'
    + '@keyframes float{from{opacity:0}50%{opacity:.5}to{opacity:1}}'
    + '@media (max-width:700px){.a{animation-duration:1s}}';
  const home = D.scopeCss(css, 'orbit-page-home');
  const login = D.scopeCss(css, 'orbit-page-login');
  assert.match(home, /@keyframes orbit-page-home--float\{from\{opacity:0\}50%\{opacity:\.5\}to\{opacity:1\}\}/);
  assert.match(home, /animation:orbit-page-home--float 2s/);
  assert.match(home, /animation-name:orbit-page-home--float/);
  assert.match(login, /@keyframes orbit-page-login--float/);
  assert.doesNotMatch(home, /orbit-page-login/);
  // Re-sanitizing stored CSS is idempotent (no double rename / double scope).
  assert.strictEqual(D.scopeCss(home, 'orbit-page-home'), home);
});

test('css allows https/data-image urls and @supports, drops http and font-face', () => {
  const css = D.scopeCss(`.a{background:url(https://cdn.example/a.png)}
    .b{background:url(data:image/png;base64,iVBORw0KGgo=)}
    .c{background:url(http://evil.example/a.png)}
    .d{background:linear-gradient(90deg,#111,#eee);transition:transform .3s}
    .e:hover{transform:translateY(-4px) scale(1.02)}
    @supports (display:grid){.f{display:grid}}
    @font-face{font-family:x;src:url(https://evil.example/x.woff2)}`, 'orbit-page-home');
  assert.match(css, /url\(https:\/\/cdn\.example\/a\.png\)/);
  assert.match(css, /url\(data:image\/png;base64,/);
  assert.doesNotMatch(css, /evil\.example|@font-face/);
  assert.match(css, /linear-gradient/);
  assert.match(css, /\.orbit-page-home \.e:hover\{transform:/);
  assert.match(css, /@supports \(display:grid\)\{\.orbit-page-home \.f/);
});

test('video and https images survive; scripts/handlers/iframes/forms stripped', () => {
  const out = D.sanitizeHtml(`<section><script>alert(1)</script>
    <iframe src="https://evil.example"></iframe><form><input name="x"></form>
    <video src="https://cdn.example/hero.mp4" poster="https://cdn.example/p.jpg"
      muted loop playsinline autoplay controls onclick="x()"></video>
    <video><source src="/media/tenant/v.webm" type="video/webm"></video>
    <img src="https://cdn.example/a.jpg" alt="صورة" onerror="x()">
    <img src="http://evil.example/a.jpg"><p style="color:red">نص</p></section>`, D.MAX_PAGE_HTML);
  assert.doesNotMatch(out, /script|iframe|form|input|onclick|onerror|controls|evil\.example|style=/);
  assert.match(out, /<video src="https:\/\/cdn\.example\/hero\.mp4" poster="https:\/\/cdn\.example\/p\.jpg" muted loop playsinline autoplay>/);
  assert.match(out, /<source src="\/media\/tenant\/v\.webm" type="video\/webm">/);
  assert.match(out, /<img src="https:\/\/cdn\.example\/a\.jpg"/);
});

test('placeholders are preserved verbatim in custom pages', () => {
  const html = D.PLACEHOLDERS.map(p => `<div>${p}</div>`).join('');
  const d = D.sanitizeDesign({ pages: { home: { enabled: true, html, css: '.x{color:#111}' } } });
  for (const p of D.PLACEHOLDERS) assert.ok(d.pages.home.html.includes(p), p);
  assert.strictEqual(d.pages.home.scope_class, 'orbit-page-home');
  assert.match(d.pages.home.css, /\.orbit-page-home \.x/);
  assert.deepStrictEqual(Object.keys(d.pages), D.PAGE_KEYS);
  assert.ok(D.PAGE_KEYS.every(k => d.pages[k].scope_class === `orbit-page-${k}`));
});

test('page limits are enforced', () => {
  assert.throws(
    () => D.sanitizePage('home', { html: 'x'.repeat(D.MAX_PAGE_HTML + 1) }),
    (e) => e.code === 'page_too_large');
  assert.throws(
    () => D.sanitizePage('home', { css: '.a{color:red}'.repeat(10000) }),
    (e) => e.code === 'page_too_large');
  assert.throws(() => D.sanitizePage('nope', {}), (e) => e.code === 'unknown_page');
  const ok = D.sanitizePage('home', { enabled: true, html: '<p>تمام</p>', css: '.a{color:red}' });
  assert.strictEqual(ok.enabled, true);
});

test('background / hero media / header / motion sanitize and clamp', () => {
  const d = D.sanitizeDesign({
    tokens: { font: 'serif' },
    background: { type: 'gradient', gradient_from: 'red', gradient_angle: 999,
      image_url: 'http://evil.example/a.png', overlay_opacity: 5, blur: 99,
      position: 'middle', fixed: 'yes' },
    hero_media: { image_url: 'https://cdn.example/h.jpg', fit: 'fill',
      position_x: -5, position_y: 250, height: 'huge', show: true },
    header: { variant: 'floating', logo_size: 500, nav_align: 'middle',
      button_style: 'wild', mobile_menu: 'drawer', show_login: false,
      cta_label_ar: 'اطلب الآن', cta_href: 'javascript:evil()' },
    motion: { preset: 'cinematic', hero_entrance: 'zoom', reveal: 'stagger',
      marquee: true, hover: 'tilt', speed: 9 },
  });
  assert.strictEqual(d.tokens.font, 'serif');
  assert.strictEqual(D.sanitizeDesign({ tokens: { font: 'comic' } }).tokens.font, 'tajawal');
  assert.strictEqual(d.background.gradient_from, '#faf6ee');
  assert.strictEqual(d.background.gradient_angle, 360);
  assert.strictEqual(d.background.image_url, '');
  assert.strictEqual(d.background.overlay_opacity, 0.9);
  assert.strictEqual(d.background.blur, 24);
  assert.strictEqual(d.background.position, 'center');
  assert.strictEqual(d.background.fixed, false);
  assert.strictEqual(d.hero_media.image_url, 'https://cdn.example/h.jpg');
  assert.strictEqual(d.hero_media.fit, 'cover');
  assert.strictEqual(d.hero_media.position_x, 0);
  assert.strictEqual(d.hero_media.position_y, 100);
  assert.strictEqual(d.hero_media.height, 'standard');
  assert.strictEqual(d.hero_media.show, true);
  // Header variant syncs layout.navbar and harmonizes button defaults.
  assert.strictEqual(d.layout.navbar, 'floating');
  assert.strictEqual(d.header.logo_size, 72);
  assert.strictEqual(d.header.nav_align, 'start');
  assert.strictEqual(d.header.button_style, 'pill');
  assert.strictEqual(d.header.button_radius, 99);
  assert.strictEqual(d.header.mobile_menu, 'panel');
  assert.strictEqual(d.header.show_login, false);
  assert.strictEqual(d.header.cta_href, '');
  assert.strictEqual(d.motion.preset, 'cinematic');
  assert.strictEqual(d.tokens.motion, 'cinematic');
  assert.strictEqual(d.motion.speed, 2);
  // layout.navbar alone drives the header variant (and its buttons).
  const d2 = D.sanitizeDesign({ layout: { navbar: 'minimal' } });
  assert.strictEqual(d2.header.variant, 'minimal');
  assert.strictEqual(d2.header.button_style, 'minimal');
  assert.strictEqual(d2.header.button_size, 'sm');
  // Explicit button choice beats harmonized defaults.
  const d3 = D.sanitizeDesign({ header: { variant: 'floating', button_style: 'outline' } });
  assert.strictEqual(d3.header.button_style, 'outline');
});

test('partial block/page updates merge over the base design', () => {
  const base = D.sanitizeDesign({ template: 'clinic' });
  const next = D.sanitizeDesign({ motion: { speed: 1.5 },
    pages: { login: { enabled: true, html: '<p>دخول</p>', css: '' } } }, base);
  assert.strictEqual(next.motion.speed, 1.5);
  assert.strictEqual(next.motion.preset, base.motion.preset);
  assert.strictEqual(next.pages.home.enabled, true); // clinic home kept
  assert.strictEqual(next.pages.login.enabled, true);
  assert.strictEqual(next.header.variant, 'floating');
  // Full re-sanitize of a stored spec is stable.
  const again = D.sanitizeDesign(next);
  assert.strictEqual(again.pages.home.css, next.pages.home.css);
  assert.strictEqual(again.pages.home.html, next.pages.home.html);
  assert.deepStrictEqual(again.header, next.header);
});

test('store/clinic/subscriptions templates ship radically different home pages', () => {
  const opts = D.designOptions();
  const byKey = Object.fromEntries(opts.templates.map(t => [t.key, t.design]));
  for (const k of ['store', 'clinic', 'subscriptions']) {
    assert.strictEqual(byKey[k].pages.home.enabled, true, k);
    assert.ok(byKey[k].pages.home.html.length > 200, k);
    assert.match(byKey[k].pages.home.css, /@keyframes orbit-page-home--/, k);
    assert.ok(byKey[k].background && byKey[k].header && byKey[k].motion, k);
  }
  assert.ok(byKey.store.pages.home.html.includes('{{products}}'));
  assert.ok(byKey.clinic.pages.home.html.includes('{{booking_form}}'));
  assert.ok(byKey.subscriptions.pages.home.html.includes('{{plans}}'));
  const htmls = new Set(['store', 'clinic', 'subscriptions']
    .map(k => byKey[k].pages.home.html));
  assert.strictEqual(htmls.size, 3);
  assert.deepStrictEqual(opts.page_keys, D.PAGE_KEYS);
  assert.deepStrictEqual(opts.placeholders, D.PLACEHOLDERS);
  assert.ok(opts.background_schema && opts.header_schema && opts.motion_schema
    && opts.hero_media_schema && opts.fonts.includes('tajawal'));
  assert.strictEqual(opts.limits.max_page_html, 120000);
  assert.strictEqual(opts.limits.max_design_bytes, 900000);
});

test('design guide covers full pages, placeholders, header harmony, chat/MCP', () => {
  const g = D.designGuide();
  assert.match(g.full_pages.placeholders_mandatory, /\{\{products\}\}/);
  assert.match(g.header_harmony, /harmonize/);
  assert.match(JSON.stringify(g.workflow), /set_page_design/);
  assert.match(JSON.stringify(g.workflow), /design\/chat/);
});

test('parseAiDesignResponse handles fences, prose and garbage', () => {
  const fenced = D.parseAiDesignResponse('```json\n{"reply_ar":"تمام","design":{"tokens":{"accent":"#123456"}},"page":{"key":"home","html":"<p>{{products}}</p>","css":".a{}","enabled":true}}\n```');
  assert.strictEqual(fenced.reply_ar, 'تمام');
  assert.strictEqual(fenced.design.tokens.accent, '#123456');
  assert.strictEqual(fenced.page.key, 'home');
  const prose = D.parseAiDesignResponse('هذا التصميم: {"reply_ar":"جاهز"} انتهى');
  assert.strictEqual(prose.reply_ar, 'جاهز');
  assert.strictEqual(prose.design, null);
  assert.strictEqual(prose.page, null);
  const badPage = D.parseAiDesignResponse('{"reply_ar":"x","page":{"key":"nope","html":"<p/>"}}');
  assert.strictEqual(badPage.page, null);
  assert.throws(() => D.parseAiDesignResponse('no json here'),
    (e) => e.code === 'ai_bad_response');
  assert.throws(() => D.parseAiDesignResponse('{broken'),
    (e) => e.code === 'ai_bad_response');
  // Merge helper: page folds into pages, empty answer changes nothing.
  assert.strictEqual(D.mergeAiResponse({}, { design: null, page: null }), null);
  const merged = D.mergeAiResponse({}, fenced);
  assert.ok(merged.pages.home.html.includes('{{products}}'));
  assert.strictEqual(merged.tokens.accent, '#123456');
});

test('SSRF guard blocks private/local/http base urls, allows public https', () => {
  assert.strictEqual(D.assertSafeBaseUrl('https://api.example.com/v1/'),
    'https://api.example.com/v1');
  for (const bad of ['http://api.example.com/v1', 'https://localhost/v1',
    'https://127.0.0.1/v1', 'https://10.0.0.5/v1', 'https://192.168.1.1/v1',
    'https://172.16.0.9/v1', 'https://169.254.169.254/latest',
    'https://[::1]/v1', 'https://service.internal/v1',
    'https://user:pass@api.example.com/v1', 'not a url']) {
    assert.throws(() => D.assertSafeBaseUrl(bad),
      (e) => e.code === 'ai_base_url_blocked' || e.code === 'ai_base_url_invalid', bad);
  }
  assert.strictEqual(D.isPrivateIp('8.8.8.8'), false);
  assert.strictEqual(D.isPrivateIp('::ffff:127.0.0.1'), true);
});

test('ai key status never exposes the sealed key', () => {
  const st = D.aiKeyStatus({ ai_provider: 'openai', ai_model: 'gpt-4o-mini',
    ai_base_url: null, ai_key_sealed: 'v1:secret-stuff' });
  assert.deepStrictEqual(st, { configured: true, provider: 'openai',
    model: 'gpt-4o-mini', base_url: null });
  assert.strictEqual(D.aiKeyStatus({}).configured, false);
});

test('v2 routes, MCP tools and migration 072 are wired', () => {
  const root = path.join(__dirname, '..', '..');
  const routes = fs.readFileSync(
    path.join(root, 'backend/src/modules/saas/routes.js'), 'utf8');
  for (const r of ['/design/page', '/design/background', '/design/hero-media',
    '/design/header', '/design/motion', '/design/ai-key', '/design/chat']) {
    assert.ok(routes.includes(`'${r}'`), r);
  }
  for (const tool of ['get_page_design', 'set_page_design', 'set_background',
    'set_hero_media', 'set_header_design', 'set_motion', 'list_placeholders']) {
    assert.match(routes, new RegExp(tool));
  }
  const mig = fs.readFileSync(path.join(root,
    'backend/src/db/migrations/072_tenant_design_v2.sql'), 'utf8');
  for (const col of ['ai_provider', 'ai_model', 'ai_base_url', 'ai_key_sealed']) {
    assert.match(mig, new RegExp(`ADD COLUMN IF NOT EXISTS ${col}`));
  }
});
