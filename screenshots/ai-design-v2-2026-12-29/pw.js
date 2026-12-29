'use strict';
/* Local visual verification with demo data only (no live systems). */
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require(path.join(__dirname, '..', '..', 'blog', 'node_modules', 'playwright-core'));
const DESIGN = require(path.join(__dirname, '..', '..', 'backend/src/modules/saas/design'));
const OUT = __dirname, ROOT = path.join(__dirname, '..', '..'), FE = path.join(ROOT, 'frontend');
const ADMIN = path.join(ROOT, 'backend/src/admin/public');
const svc = (slug, name, price, kind) => ({ slug, name_ar: name, name_en: name,
  summary_ar: 'وصف تجريبي واضح يشرح القيمة والسعر ومدة التسليم.', summary_en: 'Demo',
  price_amount: price, currency: 'SAR', vat_included: true, delivery_days: 3,
  kind: kind || 'service', in_stock: true, stock_qty: 5 });
const customFor = (kind) => kind === 'store'
  ? { id: 'drop', type: 'custom', visible: true,
      html: '<div class="drop"><span>إصدار محدود</span><h2>تشكيلة الليلة<br>قبل ما تخلص</h2><p>قطع مختارة بعدد قليل، تنزل مرة وحدة.</p><a href="#products">شوف التشكيلة</a></div>',
      css: '.drop{padding:64px;border-radius:6px;background:#ffcf3f;color:#111014}.drop span{font-weight:900;letter-spacing:.08em}.drop h2{font-size:clamp(38px,6vw,72px);line-height:1.05;margin:14px 0;color:#111014}.drop p{color:#333;font-size:20px}.drop a{display:inline-block;margin-top:18px;background:#111014;color:#fff;padding:14px 28px;border-radius:99px;font-weight:900;text-decoration:none}@media(max-width:700px){.drop{padding:32px}}' }
  : kind === 'clinic'
  ? { id: 'care', type: 'custom', visible: true,
      html: '<div class="care"><div><span>من أول زيارة</span><h2>نعرفك بالاسم،<br>ونرتب علاجك بهدوء</h2><p>خطة واضحة ومتابعة بعد كل موعد.</p></div><div class="ring"><b>98%</b><small>رضا مراجعينا</small></div></div>',
      css: '.care{display:grid;grid-template-columns:1.4fr .6fr;gap:32px;align-items:center;padding:56px;border-radius:36px;background:#123332;color:#eef7f4}.care span{color:#7ac5b8;font-weight:900}.care h2{color:#fff;font-size:clamp(34px,5vw,58px);line-height:1.15;margin:12px 0}.care p{color:#cfe6df;font-size:19px}.ring{aspect-ratio:1;border:18px solid #0b7a6e;border-radius:50%;display:grid;place-content:center;text-align:center}.ring b{font-size:52px}.ring small{color:#cfe6df}@media(max-width:700px){.care{grid-template-columns:1fr;padding:32px}}' }
  : { id: 'story', type: 'custom', visible: true,
      html: '<div class="story"><span>قصتنا</span><h2>بدأنا بسؤال واحد:<br>ليش الشغل الجيد لازم يكون معقد؟</h2><p>من يومها ونحن نبسط الطريق بين الفكرة والنتيجة.</p></div>',
      css: '.story{padding:72px 8vw;border-top:6px solid #211a12;border-bottom:1px solid #ddd0ba}.story span{color:#8a4b12;font-weight:900;letter-spacing:.1em}.story h2{font-size:clamp(36px,6vw,76px);line-height:1.12;margin:16px 0}.story p{font-size:21px;max-width:640px}' };
function designFor(kind) {
  const d = DESIGN.sanitizeDesign({ template: kind });
  d.sections.splice(1, 0, DESIGN.sanitizeCustomSection(customFor(kind)));
  return d;
}
const NAMES = { clinic: 'عيادة نور', store: 'متجر ليل', subscriptions: 'نادي الاشتراك' };
function api(u, kind) {
  if (u.includes('session-status')) return { subscriber: false, admin: false, client: false };
  if (u.includes('auth/me')) return { client: null };
  if (u.includes('/api/saas/me')) return { ok: true,
    tenant: { slug: 'enjaz', name: 'شركة انجاز', page_url: 'https://orbit.nx.sa/enjaz', status: 'active' },
    user: { email: 'owner@example.sa', role: 'owner' }, plan: { name_ar: 'باقة تجريبية: الاحترافية', slug: 'demo-pro' },
    entitlements: { modules: Object.fromEntries(['services','digital','physical','subscriptions','bookings','blog','content-calendar','social','media','customers','analytics','tracking','campaigns','affiliate','finance','verification','mcp','design'].map(k => [k, { enabled: true }])), limits: {} },
    usage: {} };
  if (u.includes('/api/app/design/preview')) return { ok: true, preview_url: '/enjaz/?design_preview=demo' };
  if (u.includes('/api/app/design')) {
    const draft = designFor('clinic');
    return { ok: true, draft, published: draft, draft_version: 3, published_version: 2, ai_key: { configured: true, provider: 'openai', model: 'gpt-4o-mini' },
      has_unpublished: true, options: DESIGN.designOptions(),
      versions: [{ id: 2, version: 2, source: 'mcp', actor: 'mcp:مساعدي', created_at: new Date().toISOString() },
        { id: 1, version: 1, source: 'panel', actor: 'tenant:owner@example.sa', created_at: new Date().toISOString() }] };
  }
  if (u.includes('/config')) return { site_name: NAMES[kind] || 'شركة انجاز', blog_url: '/enjaz/blog',
    payment_enabled: false,
    tenant: { slug: 'enjaz', name: NAMES[kind] || 'شركة انجاز', is_platform: false, activity: kind,
      settings: { tagline_ar: 'صفحة مصممة بالذكاء', contact_email: 'hello@example.sa' },
      branding: {}, design: designFor(kind),
      modules_enabled: { services: true, digital: true, physical: true, subscriptions: true, bookings: true, blog: true, design: true } },
    store: { modules: { services: true, products: true, subscriptions: true, bookings: true, blog: true },
      sections: ['services','products','subscriptions','booking','how','faq','inquiry'],
      hidden_sections: [], site: {}, hero: {}, brand: {}, seo: { faq: [] } } };
  if (u.includes('/catalog')) return { items: [svc('a','خدمة مميزة',1490), svc('b','باقة متكاملة',2900),
    svc('c','قطعة محدودة',199,'physical'), svc('d','قطعة ثانية',249,'physical')] };
  if (u.includes('/plans')) return { items: [{ slug: 'care', name_ar: 'باقة العناية', description_ar: 'متابعة شهرية',
    features: 'تقرير شهري\nدعم سريع', price_monthly: 490, currency: 'SAR', vat_included: true }] };
  if (u.includes('booking-services')) return { items: [{ slug: 'consult', name_ar: 'استشارة أولى',
    description_ar: 'جلسة تعارف وخطة واضحة', duration_min: 45, cancel_free_hours: 12, price_amount: 300 }] };
  return { items: [], ok: true };
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/hatch/bin/hatch-chromium-sandbox', args: ['--no-sandbox'] });
  const shots = [
    ['clinic-desktop', '/enjaz/', 1440, 1000, 'clinic'],
    ['clinic-mobile', '/enjaz/', 390, 844, 'clinic'],
    ['store-desktop', '/enjaz/', 1440, 1000, 'store'],
    ['store-mobile', '/enjaz/', 390, 844, 'store'],
    ['subscriptions-desktop', '/enjaz/', 1440, 1000, 'subscriptions'],
    ['subscriptions-mobile', '/enjaz/', 390, 844, 'subscriptions'],
    ['editor-desktop', '/app#/design', 1440, 1000, 'clinic'],
    ['editor-mobile', '/app#/design', 390, 844, 'clinic'],
  ];
  const report = {};
  for (const [name, url, w, h, kind] of shots) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage(); const errs = [];
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'application/json',
        body: JSON.stringify(api(u.pathname + u.search, kind)) });
      let f;
      if (u.pathname.startsWith('/orbit-assets/')) f = path.join(FE, u.pathname.slice(14));
      else if (u.pathname.startsWith('/admin/_a/')) f = path.join(ADMIN, u.pathname.slice(10));
      else if (u.pathname === '/app' || u.pathname === '/app/') f = path.join(FE, 'subscriber.html');
      else f = path.join(FE, 'index.html');
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: 'nf' });
      return route.fulfill({ contentType: mime[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) });
    });
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto('http://orbit.nx.sa' + url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1100);
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 650) {
        window.scrollTo(0, y); await new Promise(r => setTimeout(r, 55));
      } window.scrollTo(0, 0);
    });
    await page.waitForTimeout(650);
    const info = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      designed: document.body.classList.contains('tenant-designed'),
      hero: document.body.getAttribute('data-td-hero'),
      text: document.body.innerText.slice(0, 400),
      font: getComputedStyle(document.querySelector('h1') || document.body).fontFamily,
    }));
    report[name] = { errors: errs, ...info };
    await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true });
    await ctx.close();
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  const bad = Object.entries(report).filter(([, r]) => r.errors.length || r.overflow);
  if (bad.length) { console.error('BAD', bad.map(([n]) => n)); process.exit(2); }
})();
