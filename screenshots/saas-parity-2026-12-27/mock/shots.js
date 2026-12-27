'use strict';
/* Screenshot driver (harness only): Playwright + sandboxed chromium.
   The browser has no network, so requests proxy through Node to the local
   real app on :8792 (throwaway DB, seeded demo tenants). */
const fs = require('fs');
const path = require('path');
const pwPath = fs.readdirSync(path.join(process.env.HOME, '.npm/_npx'))
  .map((d) => path.join(process.env.HOME, '.npm/_npx', d, 'node_modules/playwright-core'))
  .find((p) => fs.existsSync(p));
const { chromium } = require(pwPath);
const OUT = path.join(__dirname, '..');
const BASE = 'http://127.0.0.1:8792';
const COOKIES = JSON.parse(fs.readFileSync(path.join(__dirname, 'cookies.json'), 'utf8'));

async function newPage(browser, vp, theme, cookie) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  if (cookie) {
    const [name, value] = cookie.split(/=(.+)/);
    await ctx.addCookies([{ name, value, domain: '127.0.0.1', path: '/' }]);
  }
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push('pageerror: ' + e.message));
  await page.addInitScript((t) => localStorage.setItem('orbit-app-theme', t), theme);
  await page.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (!u.hostname.includes('127.0.0.1')) return route.abort();
    try {
      const headers = { ...req.headers() };
      delete headers.host; delete headers['content-length'];
      const r = await fetch(BASE + u.pathname + u.search, {
        method: req.method(), headers,
        body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() || undefined,
        redirect: 'manual',
      });
      const buf = Buffer.from(await r.arrayBuffer());
      const respHeaders = {};
      const ct = r.headers.get('content-type'); if (ct) respHeaders['content-type'] = ct;
      const sc = r.headers.get('set-cookie'); if (sc) respHeaders['set-cookie'] = sc;
      await route.fulfill({ status: r.status, headers: respHeaders, body: buf });
    } catch (e) { await route.abort(); }
  });
  return { ctx, page };
}
const results = [];
async function shot(page, name, theme, vp) {
  await page.waitForTimeout(700);
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const file = `${name}-${theme}-${vp.name}.png`;
  await page.screenshot({ path: path.join(OUT, file) });
  results.push({ file, overflow, errors: page.errors.slice(0, 3) });
  console.log(file, 'overflow', overflow, 'errors', page.errors.length);
}
async function fill(page, labelText, value) {
  const input = page.locator('label.f', { hasText: labelText }).locator('input').first();
  await input.fill(value);
}
async function onboarding(browser, theme, vp) {
  const { ctx, page } = await newPage(browser, vp, theme, null);
  const slug = `horizon-${theme}-${vp.name}`;
  await page.goto('http://127.0.0.1:8792/app/#/register');
  await page.waitForTimeout(1200);
  await fill(page, 'اسمك', 'مالك الأفق');
  await fill(page, 'البريد الإلكتروني', `owner-${theme}-${vp.name}@horizon.example.sa`);
  await fill(page, 'كلمة المرور', 'tenant-pass-1234');
  await shot(page, 'onboarding-1-account', theme, vp);
  await page.getByRole('button', { name: /التالي: اسم المستخدم/ }).click();
  await page.waitForTimeout(600);
  await fill(page, 'اسم منشأتك', 'شركة الأفق للخدمات');
  const userInput = page.locator('.username-wrap input, label.f input').last();
  await userInput.fill(slug);
  await page.waitForTimeout(1200);
  await shot(page, 'onboarding-2-username', theme, vp);
  await page.getByRole('button', { name: /التالي: نوع النشاط/ }).click();
  await page.waitForTimeout(600);
  await shot(page, 'onboarding-3-activity', theme, vp);
  await page.getByRole('button', { name: /التالي: الباقة/ }).click();
  await page.waitForTimeout(900);
  await shot(page, 'onboarding-4-plan', theme, vp);
  await page.getByRole('button', { name: /إنشاء منشأتي/ }).click();
  await page.waitForTimeout(1800);
  await shot(page, 'onboarding-5-done', theme, vp);
  await ctx.close();
}
async function login(browser, theme, vp) {
  const { ctx, page } = await newPage(browser, vp, theme, null);
  await page.goto('http://127.0.0.1:8792/app/#/login');
  await page.waitForTimeout(1200);
  await shot(page, 'login', theme, vp);
  await ctx.close();
}
const PANEL = [
  ['app-overview', '/app#/'], ['app-blog', '/app#/blog'], ['app-social', '/app#/social'],
  ['app-analytics', '/app#/analytics'], ['app-billing', '/app#/billing'],
];
async function panel(browser, theme, vp) {
  for (const [name, url] of PANEL) {
    const { ctx, page } = await newPage(browser, vp, theme, COOKIES.pro);
    await page.goto('http://127.0.0.1:8792' + url);
    await page.waitForTimeout(1600);
    await shot(page, name, theme, vp);
    await ctx.close();
  }
  const { ctx, page } = await newPage(browser, vp, theme, COOKIES.starter);
  await page.goto('http://127.0.0.1:8792/app#/analytics');
  await page.waitForTimeout(1600);
  await shot(page, 'app-locked-feature', theme, vp);
  await ctx.close();
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || '/opt/hatch/bin/hatch-chromium-sandbox',
    args: ['--no-sandbox'] });
  for (const theme of ['light', 'dark']) {
    for (const vp of [{ name: 'desktop', width: 1440, height: 1000 },
                      { name: 'mobile', width: 390, height: 844 }]) {
      await onboarding(browser, theme, vp);
      await login(browser, theme, vp);
      await panel(browser, theme, vp);
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  console.log('total', results.length,
    'overflow>0:', results.filter(r => r.overflow > 0).length,
    'with errors:', results.filter(r => r.errors.length).length);
})().catch((e) => { console.error(e); process.exit(1); });
