'use strict';
/* Plan cards + unified NX footer (2026-12-31).
 * Owner requests: uniform folded plan cards with a More/Less button
 * revealing the rest of each plan's features; every platform module
 * distributed across plans exactly as plan.modules enables it; no
 * Arabic/English mixing in plan names or features; platform footer
 * quoted from the live nx.sa footer (same structure/sections/order/
 * shape, original VAT + NX logo files), tenant footers untouched.
 * Static + isolated: fixtures mirror the live demo plans, no DB. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const app = read('frontend/app.js');
const css = read('frontend/modern.css');
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const LATIN = /[A-Za-z]/;

/* Module registry parsed from the server source of truth. */
const svc = read('backend/src/modules/saas/service.js');
const registry = {};
for (const m of svc.matchAll(/^ {2}(?:'([\w-]+)'|(\w+)):\s+\{ name_ar: '([^']+)', name_en: '([^']+)' \}/gm)) {
  registry[m[1] || m[2]] = { name_ar: m[3], name_en: m[4] };
}
const moduleKeys = Object.keys(registry);

/* Frontend descriptive feature dictionary per language. */
function extractModules(langAt) {
  const at = app.indexOf('saasModules: {', langAt);
  assert.ok(at > 0, 'saasModules dictionary');
  let depth = 0; let i = app.indexOf('{', at);
  const start = i;
  for (; i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) break;
  }
  // eslint-disable-next-line no-eval
  return eval(`(${app.slice(start, i + 1)})`);
}
const arAt = app.indexOf('\n  ar: {');
const enAt = app.indexOf('\n  en: {');
const arFeatures = extractModules(arAt);
const enFeatures = extractModules(enAt);

test('registry: 23 modules, Arabic names carry no Latin, English no Arabic', () => {
  assert.equal(moduleKeys.length, 23);
  for (const k of moduleKeys) {
    assert.ok(!LATIN.test(registry[k].name_ar), `${k} name_ar pure: ${registry[k].name_ar}`);
    assert.ok(!ARABIC.test(registry[k].name_en), `${k} name_en pure: ${registry[k].name_en}`);
  }
});

test('feature dictionary covers every module, language-pure both ways', () => {
  assert.deepEqual(Object.keys(arFeatures).sort(), [...moduleKeys].sort());
  assert.deepEqual(Object.keys(enFeatures).sort(), [...moduleKeys].sort());
  for (const k of moduleKeys) {
    assert.ok(!LATIN.test(arFeatures[k]), `ar feature ${k}: ${arFeatures[k]}`);
    assert.ok(!ARABIC.test(enFeatures[k]), `en feature ${k}: ${enFeatures[k]}`);
  }
  assert.ok(app.includes("saasMore: 'المزيد'") && app.includes("saasLess: 'أقل'"));
  assert.ok(app.includes("saasMore: 'More'") && app.includes("saasLess: 'Less'"));
});

/* Evaluate the real card/feature code with minimal stubs. */
const STR = {
  ar: { saasModules: arFeatures, saasMore: 'المزيد', saasLess: 'أقل',
    perMonth: '/ شهريًا', saasCta: 'ابدأ بإنشاء حساب منشأتك', kindSubscription: 'اشتراك شهري' },
  en: { saasModules: enFeatures, saasMore: 'More', saasLess: 'Less',
    perMonth: '/ month', saasCta: 'Start by creating your business account',
    kindSubscription: 'Monthly subscription' },
};
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => String(n);
const kindBadge = () => '<span>badge</span>';
const localField = (item, base, lang) => item[`${base}_${lang}`] || '';
const codeAt = app.indexOf('var SAAS_FEATURE_ORDER');
const codeEnd = app.indexOf('/* More/Less inside the plan card');
assert.ok(codeAt > 0 && codeEnd > codeAt, 'plan card code slice');
// eslint-disable-next-line no-eval
const { saasPlanFeatures, saasPlanCard, saasLimitLine, saasCleanText } = eval(
  `${app.slice(codeAt, codeEnd)}\n;({ saasPlanFeatures, saasPlanCard, saasLimitLine, saasCleanText })`);

/* Fixtures mirroring the live demo plans (modules + limits). */
const on = (...ks) => Object.fromEntries(ks.map((k) => [k, true]));
const starterMods = on('services', 'blog', 'media', 'customers', 'design');
const growthMods = on('services', 'digital', 'subscriptions', 'bookings', 'blog',
  'content-calendar', 'social', 'analytics', 'media', 'customers', 'finance',
  'tracking', 'campaigns', 'emails', 'forms', 'integrations', 'commands',
  'design', 'reputation');
const proMods = on(...moduleKeys);
const plans = [
  { slug: 'demo-starter', name_ar: 'باقة تجريبية: البداية', name_en: 'Demo plan: Starter (demo)',
    price_monthly: 0, currency: 'SAR', modules: starterMods,
    limits: { users: 1, products: 5, api_tokens: 0, media_items: 50, content_items: 20,
      selling_plans: 0, booking_services: 0, orders_per_month: 50,
      verify_runs_month: 0, affiliate_partners: 0, bookings_per_month: 0 } },
  { slug: 'demo-growth', name_ar: 'باقة تجريبية: النمو', name_en: 'Demo plan: Growth (demo)',
    price_monthly: 99, currency: 'SAR', modules: growthMods,
    limits: { users: 5, products: 50, api_tokens: 0, media_items: 500, content_items: 200,
      selling_plans: 10, booking_services: 10, orders_per_month: 500,
      verify_runs_month: 0, affiliate_partners: 0, bookings_per_month: 500 } },
  { slug: 'demo-pro', name_ar: 'باقة تجريبية: الاحترافية', name_en: 'Demo plan: Pro (demo)',
    price_monthly: 249, currency: 'SAR', modules: proMods,
    limits: Object.fromEntries(['users', 'products', 'api_tokens', 'media_items',
      'content_items', 'selling_plans', 'booking_services', 'orders_per_month',
      'verify_runs_month', 'affiliate_partners', 'bookings_per_month'].map((k) => [k, null])) },
];

test('features match plan.modules exactly; reputation starts at growth', () => {
  for (const lang of ['ar', 'en']) {
    const [starter, growth, pro] = plans.map((p) => saasPlanFeatures(p, { lang }, registry));
    assert.equal(starter.length, 10, `${lang} starter lines`);
    assert.equal(growth.length, 27, `${lang} growth lines`);
    assert.equal(pro.length, 34, `${lang} pro lines`);
    const dict = lang === 'ar' ? arFeatures : enFeatures;
    assert.ok(!starter.includes(dict.reputation), 'no reputation on starter');
    assert.ok(growth.includes(dict.reputation) && pro.includes(dict.reputation));
    /* Every enabled module appears once; nothing disabled appears. */
    for (const [plan, lines] of [[plans[0], starter], [plans[1], growth], [plans[2], pro]]) {
      for (const k of moduleKeys) {
        assert.equal(lines.includes(dict[k]), plan.modules[k] === true,
          `${lang} ${plan.slug} ${k}`);
      }
    }
    /* Zero limits are never advertised; null limits read unlimited. */
    assert.ok(!starter.some((l) => /شركاء التسويق بلا|رموز ربط|تشغيلات تحقق|affiliate partners|tokens|verification runs/i.test(l)
      && !l.includes(dict.affiliate)), `${lang} starter zero limits hidden`);
    assert.ok(pro.some((l) => (lang === 'ar' ? /بلا حد/ : /Unlimited/).test(l)));
    for (const line of [...starter, ...growth, ...pro]) {
      if (lang === 'ar') assert.ok(!LATIN.test(line), `ar line pure: ${line}`);
      else assert.ok(!ARABIC.test(line), `en line pure: ${line}`);
    }
  }
});

test('limit lines: zero hidden, null unlimited, pure wording', () => {
  assert.equal(saasLimitLine('api_tokens', 0, 'ar'), null);
  assert.equal(saasLimitLine('affiliate_partners', 0, 'en'), null);
  assert.ok(!LATIN.test(saasLimitLine('api_tokens', null, 'ar')));
  assert.ok(!ARABIC.test(saasLimitLine('verify_runs_month', null, 'en')));
  assert.ok(!LATIN.test(saasLimitLine('media_items', 50, 'ar')));
});

test('card: top five, More/Less region wired, mixed names cleaned', () => {
  for (const lang of ['ar', 'en']) {
    for (const plan of plans) {
      const html = saasPlanCard(plan, { lang }, registry);
      const top = html.match(/saas-plan-top">([\s\S]*?)<\/ul>/)[1];
      assert.equal((top.match(/<li>/g) || []).length, 5, `${lang} ${plan.slug} top five`);
      assert.ok(html.includes('aria-expanded="false"'), 'starts folded');
      const controls = html.match(/aria-controls="([^"]+)"/)[1];
      assert.ok(html.includes(`id="${controls}"`), 'aria-controls resolves');
      assert.ok(html.includes(`data-more-label="${lang === 'ar' ? 'المزيد' : 'More'}"`));
      assert.ok(html.includes(`data-less-label="${lang === 'ar' ? 'أقل' : 'Less'}"`));
      const name = html.match(/<h3>([^<]+)<\/h3>/)[1];
      if (lang === 'ar') assert.ok(!LATIN.test(name), `ar name pure: ${name}`);
      else assert.ok(!ARABIC.test(name), `en name pure: ${name}`);
    }
  }
  /* Even a pre-migration mixed English name renders pure. */
  const mixed = { ...plans[0], name_en: 'Demo plan: Starter (تجريبي)' };
  const html = saasPlanCard(mixed, { lang: 'en' }, registry);
  assert.ok(!ARABIC.test(html.match(/<h3>([^<]+)<\/h3>/)[1]));
  assert.equal(saasCleanText('ربط الذكاء (MCP)', 'ar'), 'ربط الذكاء');
  /* Toggle handler flips expanded state and label, card-local only. */
  assert.ok(app.includes("btn.closest('[data-plan-card]')"));
  assert.ok(app.includes("card.classList.toggle('is-expanded', open)"));
  assert.ok(app.includes("region.setAttribute('aria-hidden'"));
});

test('uniform folded cards in CSS; expansion cannot stretch neighbours', () => {
  assert.ok(css.includes('.pf-plans-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px;align-items:start}'));
  assert.ok(/\.saas-plan-card\{min-height:\d+px;width:100%\}/.test(css));
  assert.ok(css.includes('.saas-plan-toggle') && css.includes('margin-top:auto;padding:10px 16px'));
  assert.ok(css.includes('grid-template-rows:0fr'));
  assert.ok(css.includes('.saas-plan-card.is-expanded .saas-plan-more{grid-template-rows:1fr'));
  assert.ok(/@media \(max-width:1023px\)\{\s*body\.platform-page \.pf-plans-grid\{grid-template-columns:minmax\(0,1fr\)/.test(css));
  assert.ok(css.includes('@media (prefers-reduced-motion:reduce)') &&
    css.includes('.saas-plan-more,body.platform-page .saas-plan-toggle'));
});

test('migration 100 fixes only the seeded English names, idempotently', () => {
  const sql = read('backend/src/db/migrations/100_plan_name_language_purity.sql');
  for (const slug of ['demo-starter', 'demo-growth', 'demo-pro']) {
    assert.ok(sql.includes(`slug = '${slug}'`), slug);
  }
  assert.ok(!/price|modules|limits/.test(sql.replace(/--.*$/gm, '')),
    'no price/module/limit changes');
  assert.equal((sql.match(/UPDATE saas_plans SET name_en/g) || []).length, 3);
});

test('unified NX footer: quoted structure, VAT original, tenant untouched', () => {
  const footerAt = app.indexOf('Unified NX footer');
  const footer = app.slice(footerAt, app.indexOf('var topBtn', footerAt));
  const order = ['sft-cta', 'sft-main', 'sft-brand', 'sft-seals', 'sft-bar', 'sft-vat', 'sft-legal', 'sft-top'];
  let at = -1;
  for (const part of order) {
    const i = footer.indexOf(part);
    assert.ok(i > at, `${part} in footer order`);
    at = i;
  }
  for (const seal of ['SAMA', 'ZATCA', 'NCA ECC', 'PDPL', 'PCI-DSS']) {
    assert.ok(footer.includes(`<li>${seal}</li>`), seal);
  }
  assert.ok(footer.includes('https://nx.sa/assets/images/vat-ksa.webp'));
  assert.ok(footer.includes('https://nx.sa/assets/images/logo.png'));
  assert.ok(footer.includes("nx + '/legal/privacy/"), 'legal on nx.sa, not dead orbit paths');
  assert.ok(!footer.includes("'/ar/legal/") && !footer.includes("'/en/legal/"));
  assert.ok(footer.includes('hello@nx.sa'));
  /* Tenant footer branch: no sft, keeps its own columns. */
  const tenant = app.slice(app.indexOf('/* Tenant footer'), footerAt);
  assert.ok(!tenant.includes('sft-'), 'tenant footer has no unified NX footer');
  assert.ok(tenant.includes('footer-inner'), 'tenant footer unchanged shape');
  /* Footer styling quoted from nx.sa values. */
  assert.ok(css.includes('.sft-vat{display:block;flex:none;box-sizing:border-box;width:52px'));
  assert.ok(css.includes('.sft-main{display:grid;grid-template-columns:1.5fr repeat(3,1fr);gap:40px;padding:52px 0 44px}'));
  assert.ok(css.includes('--f-bg:#071427'));
  /* Original logo files referenced directly from nx.sa, never redrawn. */
});

test('SEO/llms: plan offers in schema, plans in llms, assets bumped', () => {
  const pub = read('backend/src/modules/orbit/public.js');
  assert.ok(pub.includes('platformPlans()'));
  assert.ok(pub.includes("offers: plans.map(pl => ({"));
  assert.ok(pub.includes("'@type': 'Offer'"));
  assert.ok(pub.includes('Demo price, labelled as demo until the official launch'));
  assert.ok(pub.includes('## Platform plans (demo prices'));
  assert.ok(pub.includes('Object.values(SAAS.MODULES)'), 'featureList from registry');
  const index = read('frontend/index.html');
  assert.ok(index.includes('/orbit-assets/app.js?v=16'));
  assert.ok(index.includes('/orbit-assets/modern.css?v=5'));
});
