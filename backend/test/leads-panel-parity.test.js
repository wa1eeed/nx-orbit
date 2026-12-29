'use strict';
/* Leads panel parity DB suite (2026-12-29): the tenant leads pipeline
 * mirrors the admin seven-stage workflow on tenant data only — board,
 * funnel metrics, stage moves (drag equivalent), follow-up, reminders,
 * duplicate check + merge, convert to customer + linked customer detail,
 * archive/delete/restore, CSV export, locked-module 403. Intake isolation:
 * the same email/phone at two tenants is two separate leads that never
 * leak into each other; foreign ids answer 404.
 * Isolated throwaway PostgreSQL; mail unconfigured (helpers blank Resend),
 * so reminder/notification email is recorded skipped, never claimed sent. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');

let pool, server, base, A, B, leadA, leadB;
const PW = 'tenant-pass-1234';
const SAME = { name: 'نفس الشخص', email: 'same@example.com',
  phone: '0555000999', interest: 'استفسار', message: 'أبغى التفاصيل' };

async function call(p, { method = 'GET', cookie, body } = {}) {
  const r = await fetch(base + p, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* csv */ }
  return { status: r.status, json, text,
    setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (setCookie) => {
  const m = /orbit_tenant=([^;]+)/.exec(setCookie || '');
  return m ? `orbit_tenant=${m[1]}` : null;
};
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`,
    password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
}
const leadsOf = async (t) => {
  const r = await call('/api/app/leads', { cookie: t.cookie });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json;
};

test.before(async () => {
  await H.createDb();
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool'));
  await migrate(pool, { log: () => {} });
  const app = require('../src/app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  A = await register('lead-a');
  B = await register('lead-b');
  for (const slug of ['lead-a', 'lead-b']) {
    const r = await call(`/api/orbit/inquiries?tenant=${slug}`,
      { method: 'POST', body: SAME });
    assert.equal(r.status, 201, JSON.stringify(r.json));
  }
  leadA = (await leadsOf(A)).items[0];
  leadB = (await leadsOf(B)).items[0];
});
test.after(async () => {
  if (server) server.close();
  if (pool) await pool.end();
  await H.dropDb();
});

test('intake isolation: same email at two tenants = two separate leads', async () => {
  assert.ok(leadA && leadB);
  assert.notEqual(leadA.id, leadB.id);
  assert.equal((await leadsOf(A)).total, 1);
  assert.equal((await leadsOf(B)).total, 1);
  // Foreign detail/patch/notes/reminders answer 404, never leak.
  for (const [method, p, body] of [
    ['GET', `/api/app/leads/${leadB.id}`],
    ['PATCH', `/api/app/leads/${leadB.id}`, { status: 'contacted' }],
    ['POST', `/api/app/leads/${leadB.id}/notes`, { body: 'x' }],
    ['POST', `/api/app/leads/${leadB.id}/reminders`,
      { title: 'x', due_at: new Date(Date.now() + 864e5).toISOString() }],
    ['POST', `/api/app/leads/${leadB.id}/convert`, {}],
  ]) {
    const r = await call(p, { method, cookie: A.cookie, body });
    assert.equal(r.status, 404, `${method} ${p} -> ${r.status}`);
  }
  // Repeat contact at A joins A's own lead, still one lead at each tenant.
  const again = await call('/api/orbit/inquiries?tenant=lead-a',
    { method: 'POST', body: SAME });
  assert.equal(again.status, 201, JSON.stringify(again.json));
  assert.equal((await leadsOf(A)).total, 1);
  assert.equal((await leadsOf(B)).total, 1);
});

test('board: admin seven stages in order; metrics: funnel shape', async () => {
  const board = await call('/api/app/leads/board', { cookie: A.cookie });
  assert.equal(board.status, 200, JSON.stringify(board.json));
  assert.deepEqual(board.json.stages.map((s) => s.stage),
    ['new', 'contacted', 'qualified', 'proposal', 'negotiation',
      'converted', 'lost']);
  assert.equal(board.json.stages[0].items.length, 1);
  const m = await call('/api/app/leads/metrics', { cookie: A.cookie });
  assert.equal(m.status, 200, JSON.stringify(m.json));
  assert.ok(m.json.funnel && typeof m.json.funnel === 'object');
  for (const k of ['conversions', 'first_response', 'won_by_source',
    'stale_count', 'open_count', 'open_pipeline_value']) {
    assert.ok(k in m.json, `metrics missing ${k}`);
  }
});

test('stage moves: drag equivalent, lost needs reason, converted guarded', async () => {
  for (const status of ['contacted', 'qualified', 'proposal']) {
    const r = await call(`/api/app/leads/${leadA.id}`,
      { method: 'PATCH', cookie: A.cookie, body: { status } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.status, status);
  }
  const noReason = await call(`/api/app/leads/${leadA.id}`,
    { method: 'PATCH', cookie: A.cookie, body: { status: 'lost' } });
  assert.ok(noReason.status >= 400, `lost without reason: ${noReason.status}`);
  const direct = await call(`/api/app/leads/${leadA.id}`,
    { method: 'PATCH', cookie: A.cookie, body: { status: 'converted' } });
  assert.ok(direct.status >= 400,
    `converted by patch must be refused: ${direct.status}`);
});

test('follow-up + reminder create/snooze/done; foreign reminder 404', async () => {
  const fu = await call(`/api/app/leads/${leadA.id}`, { method: 'PATCH',
    cookie: A.cookie,
    body: { next_follow_up_at: new Date(Date.now() + 2 * 864e5).toISOString(),
      next_step: 'إرسال العرض' } });
  assert.equal(fu.status, 200, JSON.stringify(fu.json));
  const rem = await call(`/api/app/leads/${leadA.id}/reminders`,
    { method: 'POST', cookie: A.cookie, body: { title: 'اتصل به',
      due_at: new Date(Date.now() + 864e5).toISOString() } });
  assert.equal(rem.status, 200, JSON.stringify(rem.json));
  const rid = rem.json.id || (rem.json.reminder && rem.json.reminder.id)
    || (rem.json.reminders && rem.json.reminders[0].id);
  assert.ok(rid, JSON.stringify(rem.json));
  const foreign = await call(`/api/app/leads/${leadB.id}/reminders/${rid}`,
    { method: 'PATCH', cookie: B.cookie, body: { done: true } });
  assert.equal(foreign.status, 404);
  const snooze = await call(`/api/app/leads/${leadA.id}/reminders/${rid}`,
    { method: 'PATCH', cookie: A.cookie,
      body: { due_at: new Date(Date.now() + 3 * 864e5).toISOString() } });
  assert.equal(snooze.status, 200, JSON.stringify(snooze.json));
  const done = await call(`/api/app/leads/${leadA.id}/reminders/${rid}`,
    { method: 'PATCH', cookie: A.cookie, body: { done: true } });
  assert.equal(done.status, 200, JSON.stringify(done.json));
});

test('manual create, duplicate check, merge (foreign target 404)', async () => {
  const dup = await call('/api/app/leads/check-duplicate',
    { method: 'POST', cookie: A.cookie,
      body: { email: SAME.email, phone: SAME.phone } });
  assert.equal(dup.status, 200, JSON.stringify(dup.json));
  const manual = await call('/api/app/leads', { method: 'POST',
    cookie: A.cookie, body: { name: 'نسخة مكررة', source: 'manual',
      email: 'dup-a@example.com', phone: '0555000888' } });
  assert.ok(manual.status < 300, JSON.stringify(manual.json));
  const dupId = manual.json.id;
  const foreignMerge = await call(`/api/app/leads/${leadA.id}/merge`,
    { method: 'POST', cookie: A.cookie, body: { into: leadB.id } });
  assert.equal(foreignMerge.status, 404,
    `merge foreign: ${foreignMerge.status} ${JSON.stringify(foreignMerge.json)}`);
  const merged = await call(`/api/app/leads/${dupId}/merge`,
    { method: 'POST', cookie: A.cookie, body: { into: leadA.id } });
  assert.equal(merged.status, 200, JSON.stringify(merged.json));
  const gone = await call(`/api/app/leads/${dupId}`, { cookie: A.cookie });
  assert.ok(gone.status === 200
    ? gone.json.merged_into_id || gone.json.status === 'merged'
    : gone.status === 404, JSON.stringify(gone.json));
});

test('convert creates tenant customer + opportunity; detail isolated', async () => {
  const conv = await call(`/api/app/leads/${leadA.id}/convert`,
    { method: 'POST', cookie: A.cookie,
      body: { opportunity_title: 'صفقة أولى', opportunity_value: 5000 } });
  assert.equal(conv.status, 200, JSON.stringify(conv.json));
  assert.ok(conv.json.customer_id, JSON.stringify(conv.json));
  const cid = conv.json.customer_id;
  const detail = await call(`/api/app/customers/${cid}`, { cookie: A.cookie });
  assert.equal(detail.status, 200, JSON.stringify(detail.json));
  assert.ok(Array.isArray(detail.json.opportunities));
  assert.ok(detail.json.opportunities.length >= 1);
  const foreign = await call(`/api/app/customers/${cid}`, { cookie: B.cookie });
  assert.equal(foreign.status, 404);
  const oid = detail.json.opportunities[0].id;
  const won = await call(`/api/app/opportunities/${oid}/status`,
    { method: 'POST', cookie: A.cookie, body: { status: 'won' } });
  assert.equal(won.status, 200, JSON.stringify(won.json));
  const foreignOpp = await call(`/api/app/opportunities/${oid}/status`,
    { method: 'POST', cookie: B.cookie, body: { status: 'lost' } });
  assert.equal(foreignOpp.status, 404);
});

test('archive/unarchive, delete/restore, CSV tenant-only', async () => {
  const manual = await call('/api/app/leads', { method: 'POST',
    cookie: A.cookie, body: { name: 'للأرشفة', source: 'manual',
      email: 'arch-a@example.com', phone: '0555000777' } });
  const id = manual.json.id;
  const arch = await call(`/api/app/leads/${id}/archive`,
    { method: 'POST', cookie: A.cookie, body: { reason: 'انتهى' } });
  assert.equal(arch.status, 200, JSON.stringify(arch.json));
  const un = await call(`/api/app/leads/${id}/unarchive`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(un.status, 200, JSON.stringify(un.json));
  const del = await call(`/api/app/leads/${id}/delete`,
    { method: 'POST', cookie: A.cookie, body: { reason: 'تجريبي' } });
  assert.equal(del.status, 200, JSON.stringify(del.json));
  const res = await call(`/api/app/leads/${id}/restore`,
    { method: 'POST', cookie: A.cookie, body: {} });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const csv = await call('/api/app/leads/export.csv', { cookie: A.cookie });
  assert.equal(csv.status, 200);
  assert.ok(csv.text.includes('same@example.com'));
  const csvB = await call('/api/app/leads/export.csv', { cookie: B.cookie });
  assert.ok(!csvB.text.includes('arch-a@example.com'),
    'foreign lead must not appear in CSV');
});

test('locked customers module: 403 upgrade_required', async () => {
  await pool.query(
    `INSERT INTO saas_entitlement_overrides(tenant_id, module, enabled)
     VALUES ($1,'customers',false)
     ON CONFLICT (tenant_id, module) DO UPDATE SET enabled=false`,
    [A.tenant.id]);
  try {
    const r = await call('/api/app/leads', { cookie: A.cookie });
    assert.equal(r.status, 403, JSON.stringify(r.json));
    assert.equal(r.json.code, 'upgrade_required');
  } finally {
    await pool.query(
      "DELETE FROM saas_entitlement_overrides WHERE tenant_id=$1 AND module='customers'",
      [A.tenant.id]);
  }
});
