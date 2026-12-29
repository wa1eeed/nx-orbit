'use strict';
/* Visitor journey (2026-12-29): tenant storefront recording sessionizes
 * through the shared tracking engine (one visit + page_view events, not
 * one visit per page view), legacy duplicate rows group into one session
 * with collapsed repeat pages, counters are Riyadh-day based, duration is
 * null when unmeasured, and isolation holds in both panels. Isolated
 * throwaway PostgreSQL; no live data. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

let pool, server, base, A, B;
const PW = 'tenant-pass-1234';
async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* not json */ }
  return { status: r.status, json, setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (s) => { const m = /orbit_tenant=([^;]+)/.exec(s || ''); return m ? `orbit_tenant=${m[1]}` : null; };
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`, password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
}

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('journey-a');
  B = await register('journey-b');
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
     VALUES ($1,'analytics',true),($2,'analytics',true)
     ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=true`,
    [A.tenant.id, B.tenant.id]);
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('storefront recording: one session, page_view per page, repeats collapse', async () => {
  const O = require('../src/modules/orbit/service');
  const vid = crypto.randomUUID();
  const meta = { ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537', ip: '203.0.113.9' };
  for (const path of ['/journey-a/blog/', '/journey-a/blog/', '/journey-a/booking/']) {
    const r = await O.recordVisit(A.tenant, { path, visitor_id: vid }, meta);
    assert.equal(r.recorded, true);
  }
  const visits = (await pool.query(
    'SELECT id FROM visits WHERE tenant_id=$1 AND visitor_id=$2', [A.tenant.id, vid])).rows;
  assert.equal(visits.length, 1, 'three page views = one session row');
  const events = (await pool.query(
    "SELECT path FROM tracking_events WHERE visit_id=$1 AND type='page_view' ORDER BY at, id",
    [visits[0].id])).rows;
  assert.equal(events.length, 3, 'one page_view event per page');

  const j = await call(`/api/app/analytics/visitors/${vid}`, { cookie: A.cookie });
  assert.equal(j.status, 200, JSON.stringify(j.json));
  assert.equal(j.json.counters.total, 1);
  assert.equal(j.json.counters.today, 1);
  assert.equal(j.json.counters.page_views, 3);
  assert.equal(j.json.visits.length, 1);
  assert.deepEqual(j.json.visits[0].pages.map(p => [p.path, p.count]),
    [['/journey-a/blog/', 2], ['/journey-a/booking/', 1]]);
  assert.equal(j.json.summary.device, 'desktop');
  assert.equal(j.json.summary.channel, 'direct');

  const foreign = await call(`/api/app/analytics/visitors/${vid}`, { cookie: B.cookie });
  assert.equal(foreign.status, 404, 'foreign tenant visitor is 404');
});

test('legacy duplicate rows group; counters by Riyadh day; duration null unmeasured', async () => {
  const vid = crypto.randomUUID();
  await pool.query('INSERT INTO visitors(id) VALUES ($1)', [vid]);
  const ua = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537';
  // Legacy shape: one row per page view, same minute, zero duration.
  for (const [path, ago] of [['/journey-a/blog/', '2 minutes'], ['/journey-a/blog/', '1 minute'],
    ['/journey-a/booking/', '0 minutes']]) {
    await pool.query(
      `INSERT INTO visits(tenant_id, visitor_id, landing_path, ua, started_at, last_activity_at)
       VALUES ($1,$2,$3,$4, now() - $5::interval, now() - $5::interval)`,
      [A.tenant.id, vid, path, ua, ago]);
  }
  // Older sessions for counter boundaries.
  for (const days of [6, 20, 60, 120]) {
    await pool.query(
      `INSERT INTO visits(tenant_id, visitor_id, landing_path, ua, started_at, last_activity_at)
       VALUES ($1,$2,'/journey-a/',$3, now() - make_interval(days => $4),
               now() - make_interval(days => $4) + interval '5 minutes')`,
      [A.tenant.id, vid, ua, days]);
  }
  const j = await call(`/api/app/analytics/visitors/${vid}`, { cookie: A.cookie });
  assert.equal(j.status, 200, JSON.stringify(j.json));
  assert.equal(j.json.counters.total, 5, 'legacy trio groups into one session');
  assert.equal(j.json.counters.today, 1);
  assert.equal(j.json.counters.last_7_days, 2);
  assert.equal(j.json.counters.last_30_days, 3);
  assert.equal(j.json.counters.last_90_days, 4);
  const newest = j.json.visits[0];
  assert.deepEqual(newest.pages.map(p => [p.path, p.count]),
    [['/journey-a/blog/', 2], ['/journey-a/booking/', 1]]);
  assert.ok(newest.duration_seconds >= 110 && newest.duration_seconds <= 130,
    `grouped duration measured from first to last, got ${newest.duration_seconds}`);

  // A single instant visit: duration is null, never a misleading zero.
  const solo = crypto.randomUUID();
  await pool.query('INSERT INTO visitors(id) VALUES ($1)', [solo]);
  await pool.query(
    `INSERT INTO visits(tenant_id, visitor_id, landing_path, ua) VALUES ($1,$2,'/journey-a/',$3)`,
    [A.tenant.id, solo, ua]);
  const js = await call(`/api/app/analytics/visitors/${solo}`, { cookie: A.cookie });
  assert.equal(js.json.visits[0].duration_seconds, null);
});

test('admin journey reads platform visitors only, same shape', async () => {
  const EX = require('../src/modules/analytics/explorer');
  const actor = { label: 'test', permissions: new Set(['analytics.read', 'leads.read']) };
  const tenantOnly = crypto.randomUUID();
  await pool.query('INSERT INTO visitors(id) VALUES ($1)', [tenantOnly]);
  await pool.query(
    `INSERT INTO visits(tenant_id, visitor_id, landing_path, ua) VALUES ($1,$2,'/journey-a/','Mozilla/5.0')`,
    [A.tenant.id, tenantOnly]);
  await assert.rejects(() => EX.journey(actor, tenantOnly), /visitor not found/);

  const platformId = (await pool.query(
    "SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0].id;
  const vid = crypto.randomUUID();
  await pool.query('INSERT INTO visitors(id) VALUES ($1)', [vid]);
  await pool.query(
    `INSERT INTO visits(tenant_id, visitor_id, landing_path, ua, country, city)
     VALUES ($1,$2,'/ar/','Mozilla/5.0 (iPhone) Safari/604','SA','Riyadh')`,
    [platformId, vid]);
  const j = await EX.journey(actor, vid);
  assert.equal(j.counters.total, 1);
  assert.equal(j.summary.device, 'mobile');
  assert.equal(j.summary.country, 'SA');
  assert.equal(j.summary.city, 'Riyadh');
  assert.equal(j.summary.language, 'ar');
  assert.ok(j.pagination && j.summary && j.counters, 'same shape as tenant panel');
});

test('analytics KPIs: unified page views, avg duration null when unmeasured', async () => {
  const empty = await call('/api/app/analytics/overview', { cookie: B.cookie });
  assert.equal(empty.status, 200, JSON.stringify(empty.json));
  assert.equal(empty.json.kpis.visits, 0);
  assert.equal(empty.json.kpis.avg_duration_seconds, null, 'no misleading 0s average');
  assert.equal(empty.json.kpis.visitor_to_lead, null);
  const d = await call('/api/app/analytics/overview', { cookie: A.cookie });
  assert.equal(d.status, 200, JSON.stringify(d.json));
  const seriesPv = d.json.series.reduce((a, x) => a + x.page_views, 0);
  const sourcesPv = d.json.sources.reduce((a, x) => a + x.page_views, 0);
  assert.equal(seriesPv, d.json.kpis.page_views, 'daily series matches KPI page views');
  assert.equal(sourcesPv, d.json.kpis.page_views, 'sources match KPI page views');
  assert.ok(Array.isArray(d.json.notes) && d.json.notes.length >= 2, 'panel notes served');
  const feed = await call('/api/app/analytics/visits?limit=5', { cookie: A.cookie });
  assert.equal(feed.status, 200, 'tenant visits feed route exists');
  assert.ok(feed.json.items.length >= 1);
});

test('migration 095 sessionizes legacy rows and is idempotent', async () => {
  const fs = require('fs'); const path = require('path');
  const sql = fs.readFileSync(path.join(__dirname, '../src/db/migrations/095_sessionize_legacy_visits.sql'), 'utf8');
  const vid = crypto.randomUUID();
  await pool.query('INSERT INTO visitors(id) VALUES ($1)', [vid]);
  for (const [p, ago] of [['/journey-a/blog/', '3 minutes'], ['/journey-a/blog/', '2 minutes'], ['/journey-a/booking/', '1 minute']]) {
    await pool.query(`INSERT INTO visits(tenant_id, visitor_id, landing_path, started_at, last_activity_at)
      VALUES ($1,$2,$3, now() - $4::interval, now() - $4::interval)`, [A.tenant.id, vid, p, ago]);
  }
  await pool.query(sql);
  await pool.query(sql);
  const rows = (await pool.query('SELECT id FROM visits WHERE tenant_id=$1 AND visitor_id=$2', [A.tenant.id, vid])).rows;
  assert.equal(rows.length, 1, 'three legacy rows merged into one session');
  const ev = (await pool.query("SELECT count(*)::int AS n FROM tracking_events WHERE visit_id=$1 AND type='page_view'", [rows[0].id])).rows[0];
  assert.equal(ev.n, 3, 'one page_view event per legacy row, no duplicates on re-run');
});
