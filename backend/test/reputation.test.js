'use strict';
/* Google Business reputation: tenant isolation, module gate, manual/CSV
 * import with analysis + draft approval (nothing publishes without the
 * owner), honest unconfigured Google, and the one-step connect + first
 * sync against a local fake Google (no live calls, no scraping). */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

let pool, server, base, fake, A, B, C;
const PW = 'tenant-pass-1234';
async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* html */ }
  return { status: r.status, json, setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (sc) => {
  const m = /orbit_tenant=([^;]+)/.exec(sc || '');
  return m ? `orbit_tenant=${m[1]}` : null;
};
async function register(slug, enable = true) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`, password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const t = { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
  if (enable) {
    await pool.query(`INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
      VALUES ($1,'reputation',true)
      ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=true`, [t.tenant.id]);
  }
  return t;
}

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  // local fake Google: OAuth token + accounts/locations/reviews/questions
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      const u = req.url;
      if (u === '/token') return res.end(JSON.stringify({
        access_token: 'fake-access', refresh_token: 'fake-refresh',
        expires_in: 3600, scope: 'https://www.googleapis.com/auth/business.manage' }));
      if (u === '/v1/accounts') return res.end(JSON.stringify({
        accounts: [{ name: 'accounts/123', accountName: 'Fake Business' }] }));
      if (u.startsWith('/v1/accounts/123/locations')) return res.end(JSON.stringify({
        locations: [{ name: 'locations/456', title: 'فرع الرياض الرئيسي',
          storefrontAddress: { addressLines: ['طريق الملك فهد'], locality: 'الرياض' },
          phoneNumbers: { primaryPhone: '+966500000000' },
          websiteUri: 'https://example.sa',
          profile: { description: 'وصف المنشأة' },
          regularHours: { periods: [] },
          metadata: { hasVoiceOfMerchant: true } }] }));
      if (u.startsWith('/v4/accounts/123/locations/456/reviews') && req.method === 'GET') {
        return res.end(JSON.stringify({ reviews: [{
          reviewId: 'rev-1', reviewer: { displayName: 'سارة' },
          starRating: 'FIVE', comment: 'خدمة ممتازة والموظف خالد رائع',
          createTime: new Date().toISOString() }] }));
      }
      if (u.includes('/reply') && req.method === 'PUT') return res.end(JSON.stringify({ ok: true }));
      if (u.includes('/localPosts') && req.method === 'POST') return res.end(JSON.stringify({ name: 'post-1' }));
      if (u.startsWith('/v1/locations/456/questions')) return res.end(JSON.stringify({
        questions: [{ text: 'هل يوجد مواقف؟', topAnswers: [] }] }));
      if (u.includes('/notifications')) return res.end(JSON.stringify({ ok: true }));
      res.statusCode = 404;
      return res.end('{}');
    });
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const fakeBase = `http://127.0.0.1:${fake.address().port}`;
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'fake-client';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'fake-secret';
  process.env.GBP_API_BASE = fakeBase;
  process.env.GBP_ACCOUNTS_BASE = fakeBase;
  process.env.GBP_REVIEWS_BASE = fakeBase;
  process.env.GOOGLE_OAUTH_BASE = fakeBase;
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('rep-a');
  B = await register('rep-b');
  C = await register('rep-c', false); // trial tenant, no override
});
test.after(async () => {
  if (server) server.close();
  if (fake) fake.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('module gate: middle/pro only, trial sees sample preview, no actions', async () => {
  // Owner decision (2026-12-31): reputation starts at the middle plan;
  // trial/starter get a read-only labelled sample preview instead.
  const preview = await call('/api/app/reputation/preview', { cookie: C.cookie });
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  assert.equal(preview.json.preview, true);
  assert.equal(preview.json.entitled, false);
  assert.equal(preview.json.tabs.length, 9);
  const me = await call('/api/saas/me', { cookie: C.cookie });
  assert.equal(me.json.entitlements.modules.reputation.enabled, false);
  // Real data and actions stay gated for the trial tenant.
  const locked = await call('/api/app/reputation/overview', { cookie: C.cookie });
  assert.equal(locked.status, 403, JSON.stringify(locked.json));
  assert.equal(locked.json.code, 'upgrade_required');
  const action = await call('/api/app/reputation/reviews/import', { method: 'POST',
    cookie: C.cookie, body: { items: [{ author_name: 'x', rating: 5, text: 'y' }] } });
  assert.equal(action.status, 403, JSON.stringify(action.json));
  // Middle and pro plans open it fully (migration 099).
  for (const slug of ['demo-growth', 'demo-pro']) {
    await pool.query(`UPDATE saas_tenants SET status='active', trial_ends_at=NULL,
      plan_id=(SELECT id FROM saas_plans WHERE slug=$2) WHERE id=$1`, [C.tenant.id, slug]);
    const open = await call('/api/app/reputation/overview', { cookie: C.cookie });
    assert.equal(open.status, 200, slug + ' ' + JSON.stringify(open.json));
  }
  const ok = await call('/api/app/reputation/overview', { cookie: A.cookie });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.totals.reviews, 0);
});

test('manual import: analysis, critical alert, draft awaits approval, isolation', async () => {
  const imp = await call('/api/app/reputation/reviews/import', { method: 'POST', cookie: A.cookie,
    body: { items: [
      { author_name: 'محمد', rating: 1, text: 'انتظار طويل والموظف سالم تعامله سيئ، لن أعود أبدًا' },
      { author_name: 'نورة', rating: 5, text: 'خدمة رائعة ونظافة ممتازة' },
      { author_name: 'خالد', rating: 2, text: 'شكوى تسمم بعد الأكل، خطر على الصحة' },
    ] } });
  assert.equal(imp.status, 200, JSON.stringify(imp.json));
  assert.equal(imp.json.created, 3);
  const list = await call('/api/app/reputation/reviews', { cookie: A.cookie });
  assert.equal(list.json.items.length, 3);
  const critical = list.json.items.find(r => r.severity === 'critical');
  assert.ok(critical, 'critical incident classified');
  const wont = list.json.items.find(r => r.wont_return);
  assert.ok(wont, 'wont-return detected');
  assert.ok(wont.staff_mentions.includes('سالم'), 'staff by name');
  assert.ok(wont.areas.some(a => a.key === 'waiting'), 'complaint area');
  for (const r of list.json.items) {
    assert.equal(r.reply_status, 'pending_approval', 'draft awaits owner approval');
    assert.ok(r.reply_text && r.reply_text.length > 10, 'draft generated');
    assert.equal(r.publish_status, 'local_only', 'nothing claimed published');
  }
  const alerts = await call('/api/app/reputation/alerts', { cookie: A.cookie });
  assert.ok(alerts.json.items.some(a => a.kind === 'critical_review'));
  assert.ok(alerts.json.items.some(a => a.kind === 'wont_return'));
  // isolation: B sees nothing, foreign id 404
  const bList = await call('/api/app/reputation/reviews', { cookie: B.cookie });
  assert.equal(bList.json.items.length, 0);
  const foreign = await call(`/api/app/reputation/reviews/${critical.id}/approve`,
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(foreign.status, 404);
  // approve without live Google: approved locally, honestly not published
  const appr = await call(`/api/app/reputation/reviews/${critical.id}/approve`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(appr.status, 200, JSON.stringify(appr.json));
  assert.equal(appr.json.published, false);
  assert.match(appr.json.note, /لم يُنشر/);
});

test('CSV import, templates, settings, posts, qa, profile, report, audit', async () => {
  const csv = await call('/api/app/reputation/reviews/import', { method: 'POST', cookie: A.cookie,
    body: { csv: 'author,rating,text\n"سارة, أ",4,"تجربة جميلة"\nعمر,3,متوسطة' } });
  assert.equal(csv.json.created, 2, JSON.stringify(csv.json));
  const tpl = await call('/api/app/reputation/templates', { method: 'POST', cookie: A.cookie,
    body: { name: 'شكر إيجابي', star_min: 4, star_max: 5, body: 'شكرًا {name}، نورت {business}' } });
  assert.equal(tpl.status, 200, JSON.stringify(tpl.json));
  const imp2 = await call('/api/app/reputation/reviews/import', { method: 'POST', cookie: A.cookie,
    body: { items: [{ author_name: 'ليلى', rating: 5, text: 'ممتاز' }] } });
  assert.equal(imp2.json.created, 1);
  const list = await call('/api/app/reputation/reviews', { cookie: A.cookie });
  const layla = list.json.items.find(r => r.author_name === 'ليلى');
  assert.equal(layla.reply_source, 'template');
  assert.match(layla.reply_text, /شكرًا ليلى/);
  const set = await call('/api/app/reputation/settings', { method: 'PUT', cookie: A.cookie,
    body: { tone: 'warm', dialect: 'saudi', auto_reply_enabled: false,
      band_rules: { positive: { mode: 'draft' }, neutral: { mode: 'draft' }, negative: { mode: 'draft' } } } });
  assert.equal(set.status, 200);
  const loc = await call('/api/app/reputation/locations', { method: 'POST', cookie: A.cookie,
    body: { name: 'فرع الرياض الرئيسي', address: 'طريق الملك فهد، الرياض' } });
  assert.equal(loc.status, 200, JSON.stringify(loc.json));
  const post = await call('/api/app/reputation/posts', { method: 'POST', cookie: A.cookie,
    body: { title: 'عرض الأسبوع', body: 'خصم خاص هذا الأسبوع', cta_type: 'learn_more',
      cta_url: 'https://example.sa', status: 'pending_approval', apply_all_locations: true } });
  assert.equal(post.status, 200, JSON.stringify(post.json));
  const postAppr = await call(`/api/app/reputation/posts/${post.json.item.id}/approve`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(postAppr.json.published, false, 'no live claim without connection');
  const qa = await call('/api/app/reputation/qa', { method: 'POST', cookie: A.cookie,
    body: { question: 'هل يوجد توصيل؟', answer: 'نعم، داخل الرياض.' } });
  assert.equal(qa.status, 200);
  const report = await call('/api/app/reputation/report', { cookie: A.cookie });
  assert.match(report.json.csv, /author,rating|date,location,author/);
  const audit = await call('/api/app/reputation/audit', { cookie: A.cookie });
  assert.ok(audit.json.items.length >= 5, 'audit trail recorded');
  const link = await call('/api/app/reputation/connection/review-link',
    { method: 'POST', cookie: A.cookie, body: { review_link: 'https://g.page/r/example/review' } });
  assert.equal(link.status, 200);
  const qr = await call('/api/app/reputation/review-qr', { cookie: A.cookie });
  assert.match(qr.json.qr, /^data:image\/png;base64,/);
});

test('one-step connect + first sync against fake Google, branch match suggested', async () => {
  // booking branch with a similar name for the matcher
  await pool.query(`INSERT INTO orbit_booking_branches(tenant_id, slug, name_ar, address_ar, status)
    VALUES ($1,'riyadh-main','فرع الرياض','طريق الملك فهد','published')
    ON CONFLICT (tenant_id, slug) DO NOTHING`, [B.tenant.id]);
  const url = await call('/api/app/reputation/connection/connect-url',
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(url.status, 200, JSON.stringify(url.json));
  const state = new URL(url.json.url).searchParams.get('state');
  assert.ok(state);
  const cb = await fetch(`${base}/api/app/reputation/google/callback?code=fake-code&state=${encodeURIComponent(state)}`,
    { headers: { cookie: B.cookie }, redirect: 'manual' });
  assert.equal(cb.status, 302);
  assert.match(cb.headers.get('location') || '', /connected=1/);
  const conn = await call('/api/app/reputation/connection', { cookie: B.cookie });
  assert.equal(conn.json.connection.status, 'connected');
  const locs = await call('/api/app/reputation/locations', { cookie: B.cookie });
  assert.equal(locs.json.items.length, 1);
  assert.equal(locs.json.items[0].verification_status, 'verified');
  assert.equal(locs.json.items[0].match_status, 'suggested', 'branch match suggested for one-tap confirm');
  const reviews = await call('/api/app/reputation/reviews', { cookie: B.cookie });
  assert.equal(reviews.json.items.length, 1, 'first sync imported reviews');
  assert.equal(reviews.json.items[0].reply_status, 'pending_approval');
  const qa = await call('/api/app/reputation/qa', { cookie: B.cookie });
  assert.equal(qa.json.items.length, 1, 'questions synced (Orbit addition)');
  // approve now publishes through the fake Google
  const appr = await call(`/api/app/reputation/reviews/${reviews.json.items[0].id}/approve`,
    { method: 'POST', cookie: B.cookie, body: {} });
  assert.equal(appr.json.published, true, JSON.stringify(appr.json));
  // A remains unconnected and isolated from B's Google data
  const aConn = await call('/api/app/reputation/connection', { cookie: A.cookie });
  assert.notEqual(aConn.json.connection.status, 'connected');
});

test('unconfigured Google refuses honestly', async () => {
  const saved = { ...process.env };
  delete process.env.GOOGLE_OAUTH_CLIENT_ID;
  delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  try {
    const G = require('../src/modules/reputation/google');
    assert.equal(G.configured(), false);
    assert.throws(() => G.authUrl('x'), (e) => e.code === 'google_not_configured' && e.status === 503);
  } finally {
    process.env.GOOGLE_OAUTH_CLIENT_ID = saved.GOOGLE_OAUTH_CLIENT_ID;
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = saved.GOOGLE_OAUTH_CLIENT_SECRET;
  }
});
