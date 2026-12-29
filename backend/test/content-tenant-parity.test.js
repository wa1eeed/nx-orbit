'use strict';
/* Content tenant parity (2026-12-29): the tenant panel runs the admin
 * content engine inside its own scope. Admin sees platform only, tenant A
 * never sees B (foreign id = 404), a tenant post is delivered only through
 * the tenant's own Buffer account, no Buffer means no "published" claim,
 * and the tenant executor claims only its own runs. Buffer/instant are a
 * local stand-in; two Buffer keys tell platform and tenant apart. */
const H = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

let pool, server, base, out, admin, A, B, E, ML;
const PW = 'tenant-pass-1234';
const W = { buffer: new Map(), fires: [], rateLimit: false };
let n = 0; const oid = () => (++n).toString(16).padStart(24, '0');

function outside(req, res) {
  let b = []; req.on('data', c => b.push(c)); req.on('end', () => {
    b = Buffer.concat(b).toString();
    const J = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url.startsWith('/instant/')) {
      W.fires.push({ url: req.url, auth: req.headers.authorization, text: JSON.parse(b).text });
      return J(200, { session_url: 'https://provider.example/s1' });
    }
    if (req.url === '/buffer') {
      const key = (req.headers.authorization || '').replace('Bearer ', '');
      if (!['platform-buffer-key-123', 'tenant-a-buffer-key-123'].includes(key)) return J(401, {});
      if (W.rateLimit && key.startsWith('tenant')) return J(429, { error: 'rate limited' });
      const { query: q, variables: v } = JSON.parse(b); const D = (data) => J(200, { data });
      if (q.includes('account{')) return D({ account: { organizations: [{ id: `org-${key.slice(0, 8)}`, name: 'Org' }] } });
      if (q.includes('channels(')) return D({ channels: [['tw', 'twitter'], ['ig', 'instagram'], ['tt', 'tiktok']]
        .map(([id, service]) => ({ id: `${key.slice(0, 8)}-${id}`, name: id, displayName: null, service, isDisconnected: false })) });
      if (q.includes('posts(')) {
        const want = v.input.filter.status;
        return D({ posts: { edges: [...W.buffer.values()]
          .filter(p => p.key === key && want.includes(p.status)).map(node => ({ node })),
          pageInfo: { hasNextPage: false } } });
      }
      if (q.includes('createPost(')) {
        const p = { id: oid(), key, text: v.input.text, channelId: v.input.channelId,
          status: v.input.mode === 'shareNow' ? 'sent' : 'scheduled',
          dueAt: v.input.dueAt || new Date().toISOString() };
        W.buffer.set(p.id, p); return D({ createPost: { post: p } });
      }
      if (q.includes('deletePost(')) { W.buffer.delete(v.input.id); return D({ deletePost: { id: v.input.id } }); }
      if (q.includes('editPost(')) { const p = W.buffer.get(v.input.id); Object.assign(p, { text: v.input.text }); return D({ editPost: { post: p } }); }
    }
    J(404, {});
  });
}
async function call(p, { method = 'GET', cookie, body, headers = {}, raw } = {}) {
  const r = await fetch(base + p, { method,
    headers: { ...(raw === undefined ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}), ...headers },
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = null;
  try { json = JSON.parse(text); } catch (_) { /* html */ }
  return { status: r.status, json, setCookie: r.headers.get('set-cookie') || '' };
}
const cookieOf = (s) => { const m = /orbit_tenant=([^;]+)/.exec(s || ''); return m ? `orbit_tenant=${m[1]}` : null; };
async function register(slug) {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: `منشأة ${slug}`, slug, email: `${slug}@example.com`, password: PW, plan_slug: 'demo-pro' } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { cookie: cookieOf(r.setCookie), tenant: r.json.tenant, slug };
}
const ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json; };
const q1 = async (sql, a) => (await pool.query(sql, a)).rows[0];
const tidOf = async (slug) => Number((await q1('SELECT id FROM saas_tenants WHERE slug=$1', [slug])).id);
async function mcp(token, name, args = {}) {
  const r = await fetch(`${base}/mcp/tenant`, { method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const j = await r.json();
  const res = j.result || {};
  return { isError: !!res.isError, data: res.structuredContent
    || (res.content ? (() => { try { return JSON.parse(res.content[0].text); } catch (_) { return { message: res.content[0].text }; } })() : j.error) };
}

test.before(async () => {
  await H.createDb();
  out = http.createServer(outside).listen(0); await new Promise(r => out.once('listening', r));
  process.env.CONTENT_TEST_ORIGIN = `http://127.0.0.1:${out.address().port}`;
  const { migrate } = require('../src/db/migrate');
  ({ pool } = require('../src/db/pool')); await migrate(pool, { log: () => {} });
  E = require('../src/modules/content/engine');
  ML = require('../src/modules/media/lifecycle');
  const users = require('../src/core/users');
  server = require('../src/app').listen(0); base = `http://127.0.0.1:${server.address().port}`;
  await users.createUser({ email: 'owner@nx.test', full_name: 'Owner', password: 'Maple-grove-6612', roles: ['super_admin'] });
  const r = await fetch(`${base}/api/hub/auth/login`, { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'owner@nx.test', password: 'Maple-grove-6612' }) });
  admin = r.headers.get('set-cookie').split(';')[0];
  A = await register('parity-a'); B = await register('parity-b');
});
test.after(async () => {
  server.close(); out.close(); out.closeAllConnections();
  require('../src/core/events').stopWorker();
  await pool.end(); await H.dropDb();
});

test('migration/registration seed: streams off with admin default times, guides, connection row', async () => {
  const tid = await tidOf('parity-a');
  assert.equal((await q1('SELECT count(*)::int n FROM content_streams WHERE tenant_id=$1 AND NOT enabled', [tid])).n, 4);
  assert.equal((await q1('SELECT count(*)::int n FROM content_guides WHERE tenant_id=$1', [tid])).n, 5);
  assert.ok(await q1('SELECT tenant_id FROM tenant_content_connections WHERE tenant_id=$1', [tid]));
  const o = ok(await call('/api/app/content/overview', { cookie: A.cookie }));
  const blog = o.streams.find(s => s.key === 'blog');
  const share = o.streams.find(s => s.key === 'blog_social');
  assert.deepEqual(blog.settings.run_times, ['05:37']);
  assert.equal(blog.settings.publish_time, '08:00');
  assert.ok(share.settings.run_times.includes('10:55'));
  assert.ok(o.claude && 'linked' in o.claude && Array.isArray(o.claude.pass_times));
  assert.ok('executors' in o && 'worker' in o && 'next_pass' in o && 'next_share' in o
    && 'sync_error' in o && 'synced_at' in o);
  const st = ok(await call('/api/app/content/status', { cookie: A.cookie }));
  assert.ok(st.key && st.worker && st.blog && st.buffer && st.guides && st.streams);
});

test('isolation: tenant content invisible to admin and to tenant B; foreign ids are 404', async () => {
  const topics = ok(await call('/api/app/content/topics', { method: 'POST', cookie: A.cookie,
    body: { items: [{ title: 'موضوع خاص بألفا', planned_for: '2027-01-05' }] } }));
  const itemId = topics.ids[0];
  const adminItems = ok(await call('/api/hub/content/items?limit=500', { cookie: admin }));
  assert.ok(!adminItems.items.some(i => i.id === itemId), 'admin must not see tenant item');
  const bItems = ok(await call('/api/app/content/items?limit=500', { cookie: B.cookie }));
  assert.ok(!bItems.items.some(i => i.id === itemId));
  for (const [method, p, body] of [
    ['PATCH', `/api/app/content/items/${itemId}`, { title: 'x' }],
    ['POST', `/api/app/content/items/${itemId}/approve`, {}],
    ['POST', `/api/app/content/items/${itemId}/cancel`, {}],
    ['POST', `/api/app/content/items/${itemId}/retry`, {}],
  ]) assert.equal((await call(p, { method, cookie: B.cookie, body })).status, 404, p);
  // guides + knowledge scoped
  ok(await call('/api/app/content/guides/blog-guide', { method: 'PUT', cookie: A.cookie,
    body: { body: 'دليل ألفا السري' } }));
  const bGuides = ok(await call('/api/app/content/guides', { cookie: B.cookie }));
  assert.ok(!JSON.stringify(bGuides).includes('دليل ألفا'));
  const adminGuides = ok(await call('/api/hub/content/guides', { cookie: admin }));
  assert.ok(!JSON.stringify(adminGuides).includes('دليل ألفا'));
  ok(await call('/api/app/content/knowledge', { method: 'POST', cookie: A.cookie, body: {
    key: 'alpha-fact', kind: 'company_profile', title: 'حقيقة ألفا', body: 'سر ألفا', approve: true } }));
  assert.equal((await call('/api/app/content/knowledge/alpha-fact', { cookie: B.cookie })).status, 404);
  assert.equal((await call('/api/hub/content/knowledge/alpha-fact', { cookie: admin })).status, 404);
  A.itemId = itemId;
});

test('data.command injection refused; no Buffer means no published claim anywhere', async () => {
  const bad = await call('/api/app/social/posts', { method: 'PUT', cookie: A.cookie, body: {
    title: 'حقن', text: 'نص', channel: 'twitter', status: 'approved',
    publish_at: new Date(Date.now() + 3600e3).toISOString(), data: { command: true } } });
  assert.equal(bad.status, 400, JSON.stringify(bad.json));
  const put = ok(await call('/api/app/social/posts', { method: 'PUT', cookie: A.cookie, body: {
    title: 'منشور ألفا', text: 'نص منشور ألفا', channel: 'x', status: 'published',
    publish_at: new Date(Date.now() - 60e3).toISOString() } }));
  assert.equal(put.item.channel, 'twitter', 'x converted to twitter');
  assert.notEqual(put.item.status, 'published', 'local flip must not claim published');
  await E.deliver();
  const row = await q1('SELECT status, buffer_id FROM content_items WHERE id=$1', [put.item.id]);
  assert.notEqual(row.status, 'published');
  assert.equal(row.buffer_id, null);
  A.postId = put.item.id;
});

test('tenant Buffer: own key only, delivery through tenant account, platform receives nothing', async () => {
  // platform connects its own Buffer
  ok(await call('/api/hub/content/connections', { method: 'PUT', cookie: admin,
    body: { buffer: { api_key: 'platform-buffer-key-123' } } }));
  const conn = ok(await call('/api/app/content/connections', { method: 'PUT', cookie: A.cookie,
    body: { buffer: { api_key: 'tenant-a-buffer-key-123' } } }));
  assert.ok(conn.buffer.channels.some(c => c.service === 'twitter' && c.enabled));
  assert.ok(!JSON.stringify(conn).includes('tenant-a-buffer-key'), 'secret never returned');
  assert.ok(Array.isArray(conn.pass_registry) && Array.isArray(conn.instant_starts)
    && Array.isArray(conn.worker.poll_times));
  const sealed = await q1('SELECT buffer_api_key_sealed AS buffer_api_key FROM tenant_content_connections WHERE tenant_id=$1',
    [await tidOf('parity-a')]);
  assert.ok(sealed.buffer_api_key && !sealed.buffer_api_key.includes('tenant-a-buffer-key'));
  for (const g of ['social-playbook', 'social-run']) {
    ok(await call(`/api/app/content/guides/${g}`, { method: 'PUT', cookie: A.cookie,
      body: { body: `دليل ${g}` } }));
  }
  ok(await call('/api/app/content/streams/social', { method: 'PUT', cookie: A.cookie,
    body: { enabled: true } }));
  // approve the waiting post (due) and deliver
  await pool.query("UPDATE content_items SET status='approved', publish_at=now() WHERE id=$1", [A.postId]);
  await E.deliver();
  const mine = [...W.buffer.values()].filter(p => p.text === 'نص منشور ألفا');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].key, 'tenant-a-buffer-key-123', 'delivered via tenant Buffer only');
  const row = await q1('SELECT status, buffer_id FROM content_items WHERE id=$1', [A.postId]);
  assert.ok(row.buffer_id);
});

test('secret reveal: adopted endpoint, password gate, own secrets only', async () => {
  const wrong = await call('/api/app/content/connections/secrets/reveal', { method: 'POST',
    cookie: A.cookie, body: { id: 'buffer', password: 'nope-nope-nope' } });
  assert.equal(wrong.status, 401);
  const right = ok(await call('/api/app/content/connections/secrets/reveal', { method: 'POST',
    cookie: A.cookie, body: { id: 'buffer', password: PW } }));
  assert.equal(right.secret, 'tenant-a-buffer-key-123');
  const foreign = await call('/api/app/content/connections/secrets/reveal', { method: 'POST',
    cookie: B.cookie, body: { id: 'buffer', password: PW } });
  assert.equal(foreign.status, 404, 'B has no buffer secret to reveal');
  // blog-keys: platform-only surface, empty + refused
  const keys = ok(await call('/api/app/content/blog-keys', { cookie: A.cookie }));
  assert.deepEqual(keys.items, []);
  assert.equal((await call('/api/app/content/blog-keys', { method: 'POST', cookie: A.cookie,
    body: { name: 'x' } })).status, 400);
});

test('commands: full admin shape, cancel scoped, foreign command 404', async () => {
  const list = ok(await call('/api/app/commands', { cookie: A.cookie }));
  for (const k of ['can_free', 'can_send', 'setup', 'channels', 'articles', 'executor',
    'starts_now', 'next_pass', 'items']) assert.ok(k in list, k);
  const created = ok(await call('/api/app/commands', { method: 'POST', cookie: A.cookie,
    body: { kind: 'social', text: 'اكتب منشورًا عن منتجنا', channels: ['twitter'] } }));
  assert.ok(created.id && created.request && 'report' in created && 'session_url' in created
    && 'fire_error' in created);
  assert.equal((await call(`/api/app/commands/${created.id}/cancel`,
    { method: 'POST', cookie: B.cookie, body: {} })).status, 404);
  ok(await call(`/api/app/commands/${created.id}/cancel`, { method: 'POST', cookie: A.cookie, body: {} }));
});

test('article workflow: save preserves data/excerpt_en/review, slug locked, preview token, scheduled publishes', async () => {
  const put = ok(await call('/api/app/blog', { method: 'PUT', cookie: A.cookie, body: {
    title: 'مقال ألفا', slug: 'alpha-article', status: 'draft', body_ar: 'نص عربي',
    excerpt_en: 'English excerpt', data: { custom: 'keep-me' } } }));
  const id = put.item.id;
  await pool.query("UPDATE content_items SET status='review' WHERE id=$1", [id]);
  const put2 = ok(await call('/api/app/blog', { method: 'PUT', cookie: A.cookie, body: {
    id, title: 'مقال ألفا المعدل', slug: 'alpha-article', body_ar: 'نص عربي معدل' } }));
  const row = await q1('SELECT status, data FROM content_items WHERE id=$1', [id]);
  assert.equal(row.status, 'review', 'saving must not reset review to draft');
  assert.equal(row.data.excerpt_en, 'English excerpt');
  assert.equal(row.data.custom, 'keep-me');
  // preview token renders draft only with the token
  const pv = ok(await call('/api/app/content/articles/alpha-article/ar/preview',
    { method: 'POST', cookie: A.cookie, body: { fields: { title: 'معاينة' }, body: 'جسم المعاينة' } }));
  assert.match(pv.url, /preview_token=/);
  const token = /preview_token=([^&]+)/.exec(pv.url)[1];
  const pub = ok(await call(`/api/orbit/blog/alpha-article?tenant=parity-a&preview_token=${token}`));
  assert.equal(pub.item.body_ar, 'جسم المعاينة');
  assert.equal((await call('/api/orbit/blog/alpha-article?tenant=parity-a')).status, 404);
  // schedule in the past via DB, engine watch flips to published
  await pool.query(`UPDATE content_items SET status='scheduled',
    publish_at=now() - interval '1 minute' WHERE id=$1`, [id]);
  await E.watch();
  assert.equal((await q1('SELECT status FROM content_items WHERE id=$1', [id])).status, 'published');
  const locked = await call('/api/app/blog', { method: 'PUT', cookie: A.cookie, body: {
    id, title: 'مقال ألفا', slug: 'other-slug', body_ar: 'نص' } });
  assert.equal(locked.status, 409, 'slug locked after publication');
  const versions = ok(await call('/api/app/content/articles/alpha-article/ar/versions',
    { cookie: A.cookie }));
  assert.ok(Array.isArray(versions.items));
});

test('return needs a note; retry never lands in the past', async () => {
  const topics = ok(await call('/api/app/content/social-topics', { method: 'POST', cookie: A.cookie,
    body: { items: [{ title: 'موضوع مراجعة', channels: ['twitter'] }] } }));
  const id = topics.ids[0];
  await pool.query("UPDATE content_items SET status='review' WHERE id=$1", [id]);
  assert.equal((await call(`/api/app/content/items/${id}/return`,
    { method: 'POST', cookie: A.cookie, body: {} })).status, 400);
  ok(await call(`/api/app/content/items/${id}/return`,
    { method: 'POST', cookie: A.cookie, body: { note: 'غيّر الزاوية' } }));
  await pool.query(`UPDATE content_items SET status='failed',
    publish_at=now() - interval '2 days' WHERE id=$1`, [id]);
  const retried = ok(await call(`/api/app/content/items/${id}/retry`,
    { method: 'POST', cookie: A.cookie, body: {} }));
  assert.ok(new Date(retried.publish_at) > new Date(), 'retry must be in the future');
});

test('media: upload with alt, tenant orphan survives platform policy, soft delete hides from admin', async () => {
  const tid = await tidOf('parity-a');
  const png = Buffer.alloc(33); png.writeUInt32BE(0x89504E47, 0);
  png.write('IHDR', 12, 'latin1'); png.writeUInt32BE(800, 16); png.writeUInt32BE(600, 20);
  const noAlt = await call('/api/app/media/upload?filename=x.png', { method: 'POST',
    cookie: A.cookie, raw: png, headers: { 'content-type': 'image/png' } });
  assert.equal(noAlt.status, 400, JSON.stringify(noAlt.json));
  // orphan: old, unreferenced, tenant-owned
  const orphan = (await pool.query(
    `INSERT INTO media_assets(tenant_id, url, kind, alt_ar, source, created_by, created_at, lifecycle_status, orphaned_at)
     VALUES ($1,'https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/tenants/parity-a/old.png','image','قديمة','test','test',
             now() - interval '90 days','orphaned', now() - interval '90 days') RETURNING id`,
    [tid])).rows[0];
  await ML.tick(new Date(), true);
  const after = await q1('SELECT lifecycle_status, deleted_at FROM media_assets WHERE id=$1', [orphan.id]);
  assert.equal(after.deleted_at, null, 'platform policy must not delete a tenant orphan');
  // tenant usage (product image) protects from orphaning
  const used = (await pool.query(
    `INSERT INTO media_assets(tenant_id, url, kind, alt_ar, source, created_by, created_at)
     VALUES ($1,'https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/tenants/parity-a/product.png','image','منتج','test','test',
             now() - interval '90 days') RETURNING id`, [tid])).rows[0];
  await pool.query(
    `INSERT INTO orbit_products(tenant_id, slug, name_ar, image_url, status)
     VALUES ($1,'p1','منتج','https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/tenants/parity-a/product.png','published')
     ON CONFLICT (tenant_id, slug) DO UPDATE SET image_url=EXCLUDED.image_url`, [tid]);
  await ML.refresh(pool, 'test', tid);
  assert.notEqual((await q1('SELECT lifecycle_status FROM media_assets WHERE id=$1', [used.id]))
    .lifecycle_status, 'orphaned');
  // soft delete hides from admin list/report
  ok(await call(`/api/app/media/${used.id}`, { method: 'DELETE', cookie: A.cookie }));
  const adminMedia = ok(await call('/api/hub/media?tab=all&limit=500', { cookie: admin }));
  assert.ok(!(adminMedia.items || []).some(i => i.id === Number(used.id)));
});

test('tenant MCP executor: claims only own runs, platform run untouched', async () => {
  const tok = ok(await call('/api/app/mcp/tokens', { method: 'POST', cookie: A.cookie,
    body: { name: 'مساعد ألفا', scopes: ['content.write'] } }));
  assert.ok(tok.token);
  const tid = await tidOf('parity-a');
  const run = (await pool.query(
    `INSERT INTO content_runs(tenant_id, stream, status, due_at, alert_at, request, origin, created_by)
     VALUES ($1,'social','queued',now(),now()+interval '1 hour','{}','schedule','test') RETURNING id`, [tid])).rows[0];
  const pid = await tidOf('orbit');
  const platformRun = (await pool.query(
    `INSERT INTO content_runs(tenant_id, stream, status, due_at, alert_at, request, origin, created_by)
     VALUES ($1,'social','queued',now(),now()+interval '1 hour','{}','schedule','test') RETURNING id`, [pid])).rows[0];
  const status = await mcp(tok.token, 'get_executor_status');
  assert.equal(status.isError, false, JSON.stringify(status.data));
  const claim = await mcp(tok.token, 'claim_content_run', { run_id: Number(platformRun.id) });
  assert.equal(claim.data.claimed, false, 'tenant executor must not claim platform run');
  const own = await mcp(tok.token, 'claim_content_run', { run_id: Number(run.id) });
  assert.equal(own.data.claimed, true, JSON.stringify(own.data));
  const done = await mcp(tok.token, 'complete_content_run',
    { run_id: Number(run.id), claim: own.data.claim, status: 'failed', report: 'اختبار فقط' });
  assert.equal(done.isError, false, JSON.stringify(done.data));
  // knowledge via MCP is tenant-scoped
  const k = await mcp(tok.token, 'get_marketing_knowledge', { key: 'alpha-fact' });
  assert.equal(k.isError, false);
  A.token = tok.token; A.tokenId = tok.id;
});

test('instant starts: tenant token link fires, foreign id 404, reveal own secret', async () => {
  const saved = ok(await call(`/api/app/content/instant-starts/${A.tokenId}`,
    { method: 'POST', cookie: A.cookie,
      body: { url: 'https://provider.example/trigger/alpha', secret: 'instant-secret-123' } }));
  assert.equal(saved.linked, true);
  assert.ok(!JSON.stringify(saved).includes('instant-secret-123'));
  const tested = ok(await call(`/api/app/content/instant-starts/${A.tokenId}/test`,
    { method: 'POST', cookie: A.cookie, body: {} }));
  assert.equal(tested.ok, true, JSON.stringify(tested));
  assert.ok(W.fires.some(f => f.url === `/instant/${A.tokenId}`));
  assert.equal((await call(`/api/app/content/instant-starts/${A.tokenId}/test`,
    { method: 'POST', cookie: B.cookie, body: {} })).status, 404);
  const revealed = ok(await call('/api/app/content/connections/secrets/reveal',
    { method: 'POST', cookie: A.cookie, body: { id: `instant:${A.tokenId}`, password: PW } }));
  assert.equal(revealed.secret, 'instant-secret-123');
});

test('buffer 429: breaker pauses tenant sync, post stays approved, budget counted per tenant', async () => {
  const tid = await tidOf('parity-a');
  await pool.query('UPDATE tenant_content_connections SET buffer_paused_until=NULL WHERE tenant_id=$1', [tid]);
  const post = (await pool.query(
    `INSERT INTO content_items(tenant_id, stream, kind, status, title, text, channel, publish_at, created_by)
     VALUES ($1,'social','post','approved','x','منشور حد المعدل','twitter',now(),'test') RETURNING id`,
    [tid])).rows[0];
  W.rateLimit = true;
  await E.deliver(tid).catch(() => {});
  W.rateLimit = false;
  const row = await q1('SELECT status FROM content_items WHERE id=$1', [post.id]);
  assert.equal(row.status, 'approved', 'rate-limited post must not fail or claim published');
  const conn = await q1(`SELECT buffer_paused_until, buffer_calls_count AS buffer_calls FROM tenant_content_connections
    WHERE tenant_id=$1`, [tid]);
  assert.ok(conn.buffer_paused_until && new Date(conn.buffer_paused_until) > new Date(),
    '12h breaker set');
  assert.ok(conn.buffer_calls > 0, 'calls counted against tenant budget');
});

test('notifications + audit land in the tenant scope with panel links', async () => {
  const tid = await tidOf('parity-a');
  const audit = await q1(`SELECT count(*)::int n FROM saas_audit WHERE tenant_id=$1`, [tid]);
  assert.ok(audit.n > 0, 'tenant audit rows exist');
  const { emit } = require('../src/core/events');
  await pool.query('BEGIN').catch(() => {});
  await pool.query('ROLLBACK').catch(() => {});
  const item = await q1(`SELECT id FROM content_items WHERE tenant_id=$1 AND status='review' LIMIT 1`, [tid]);
  if (item) {
    const { tx } = require('../src/db/pool');
    await tx(async (db) => emit(db, 'content.review', {
      aggregateType: 'content', aggregateId: item.id,
      payload: { tenant_id: tid, item_id: Number(item.id) },
      idempotencyKey: `test-review-${item.id}` }));
    for (let i = 0; i < 4; i++) await require('../src/core/events').runOnce(pool);
    const note = await q1(`SELECT * FROM notifications WHERE tenant_id=$1 AND type='content.review'
      ORDER BY id DESC LIMIT 1`, [tid]);
    assert.ok(note, 'tenant notification delivered');
    assert.match(note.link || '', /^\/app\//);
  }
});

test('plan gate: starter tenant gets 403 upgrade_required on social/commands; calendar shape', async () => {
  const r = await call('/api/saas/register', { method: 'POST', body: {
    business_name: 'منشأة البداية', slug: 'parity-starter',
    email: 'parity-starter@example.com', password: PW } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const cookie = cookieOf(r.setCookie);
  const social = await call('/api/app/content/social-topics', { method: 'POST', cookie,
    body: { items: [{ title: 'x', channels: ['twitter'] }] } });
  assert.equal(social.status, 403);
  assert.equal(social.json.code, 'upgrade_required');
  const cmds = await call('/api/app/commands', { cookie });
  assert.equal(cmds.status, 403);
  assert.equal(cmds.json.code, 'upgrade_required');
  const cal = ok(await call('/api/app/content/calendar?from=2026-12-29&to=2027-01-05',
    { cookie: A.cookie }));
  assert.ok(Array.isArray(cal.items) && Array.isArray(cal.loose) && Array.isArray(cal.free)
    && 'min_gap_minutes' in cal);
  if (cal.items.length) assert.ok('day' in cal.items[0] && 'expected_at' in cal.items[0]);
});
