'use strict';
/* The clock of the content engine (owner 6.74), called every minute by server.js. No AI here:
 *  1 schedule   a stream whose time has come gets one run (slot_key is unique per tenant, so never twice)
 *  2 fire       only when the run's executor has an instant-start link: start it for waiting runs; a
 *               refused start is retried, then reported. Otherwise the chosen MCP worker comes at
 *               its pass times and claims what waits
 *  3 watch      a run that is not finished by its alert time is closed and reported (once);
 *               a tenant article whose scheduled time came is published on its storefront blog
 *  4 deliver    approved posts go to that tenant's own Buffer: scheduled while its queue has room,
 *               else sent at their time. Without a Buffer key nothing is marked published.
 *  5 sync       read back from the blog (platform) and Buffer (per tenant) what is live, moved,
 *               failed or added there by hand
 * Every step runs inside one tenant scope: the platform tenant for the
 * super-admin engine, each subscriber tenant for its own streams, executor,
 * Buffer account, budget and 429 breaker. A post is never sent twice: the
 * row is marked `sending` first, and when Buffer's answer is lost the sync
 * looks for it there; if it is not found the post is reported, not sent again.
 *
 * Tick decision (2026-12-29 parity): server.js calls tick() again. Streams
 * stay OFF until their owner enables them (migration 074 seeds tenant
 * streams disabled; platform streams keep their current enabled state), so
 * enabling the clock does not switch any section on. What it does resume:
 * scheduling for already-enabled streams, missed-run watching, delivery of
 * already-approved posts (command posts always, stream posts only while
 * their stream is on) through the owning tenant's Buffer, and sync. */
const { query, tx } = require('../../db/pool');
const { emit } = require('../../core/events');
const { audit } = require('../../core/audit');
const { systemActor } = require('../../core/actor');
const C = require('./connections');
const S = require('./service');
const SC = require('./scope');
const { tagText } = require('../tracking/utm');

const CATCH_UP = 30 * 60e3;       // a restart may start a run up to 30 minutes late
const RETRY = [60, 180, 600];     // seconds between start attempts
const states = new Map();
function stateFor(tid) {
  // Platform state lives under key 0; once the platform tenant id is known
  // it maps to the same object, so the historical `state` export and
  // stateFor(platformId) can never disagree.
  const n = Number(tid) || 0;
  const k = (!n || n === SC.cachedPlatformId()) ? 0 : n;
  if (!states.has(k)) states.set(k, { syncedAt: null, syncError: null, nextSync: 0, nextBlog: 0, lastSyncSlot: null, lastProbe: 0 });
  return states.get(k);
}
const state = stateFor(0); // platform state, historical export
const problem = (db, payload, key) => emit(db, 'content.problem', { aggregateType: 'content', aggregateId: payload.run_id || payload.item_id || null, payload, idempotencyKey: `content.problem:${key}` });
const actor = systemActor('content-engine');
const tenantActor = (tid) => ({ ...actor, tenant_id: Number(tid), tenantAudit: true, label: 'content-engine' });

/** Scopes with anything for the clock to do, platform first. */
async function scopes() {
  const platform = await SC.platformTenantId();
  const rows = (await query(`
    SELECT tenant_id FROM content_streams WHERE enabled
    UNION SELECT tenant_id FROM content_runs WHERE status = ANY($1)
    UNION SELECT tenant_id FROM content_items WHERE (kind='post' AND status IN ('approved','sending'))
       OR (kind='article' AND status='scheduled')
    UNION SELECT tenant_id FROM tenant_content_connections WHERE buffer_api_key_sealed IS NOT NULL`,
    [S.OPEN_RUN])).rows.map(r => Number(r.tenant_id));
  return [platform, ...rows.filter(t => t && t !== platform)];
}

async function schedule(now = new Date(), onlyTid = null) {
  for (const tid of onlyTid ? [onlyTid] : await scopes()) {
    const tenant = await C.isTenantScope(tid);
    for (const key of S.STREAMS) {
      const s = await S.stream(key, { query }, tid); if (!s.enabled) continue;
      const today = S.day(now);
      for (const d of [S.addDays(today, -1), today]) if (s.settings.days.includes(S.weekday(d))) for (const t of s.settings.run_times) {
        const due = S.at(d, t); const late = now - due;
        if (late < 0 || late > CATCH_UP || due < new Date(s.updated_at)) continue;
        await tx(async (db) => {
          const open = (await db.query('SELECT id FROM content_runs WHERE tenant_id=$1 AND stream=$2 AND status = ANY($3)', [tid, key, S.OPEN_RUN])).rows[0];
          if (open) return;
          const conf = await C.raw(db, tid);
          const pinned = C.workerTokenId(conf);
          await db.query(`INSERT INTO content_runs(tenant_id, stream, origin, slot_key, due_at, alert_at, created_by, assigned_token_id, assigned_tenant_token_id)
              VALUES ($1,$2,'schedule',$3,$4,$5,'schedule',$6,$7) ON CONFLICT DO NOTHING`,
            [tid, key, `${d}T${t}`, due, await S.alertAt(due, s.settings.alert_after_minutes, db, tid),
             tenant ? null : pinned, tenant ? pinned : null]);
        });
      }
    }
  }
}

async function fire(run) {
  const tid = Number(run.tenant_id) || await SC.platformTenantId();
  const tenant = await C.isTenantScope(tid);
  const r = (await query(`UPDATE content_runs SET fire_attempts=fire_attempts+1, next_fire_at=now() + make_interval(secs => $3) WHERE tenant_id=$1 AND id=$2 AND status='queued' RETURNING *`,
    [tid, run.id, RETRY[Math.min(run.fire_attempts, RETRY.length - 1)]])).rows[0];
  if (!r) return run;
  try {
    const assigned = tenant ? r.assigned_tenant_token_id : r.assigned_token_id;
    const executor = await C.resolveExecutor(assigned == null ? null : Number(assigned), null, tid);
    const x = await C.fireExecutor(executor, `NX content run ${r.id} (${r.stream})`, tenant ? tid : null);
    return (await query(`UPDATE content_runs SET status=CASE WHEN status='queued' THEN 'fired' ELSE status END, session_url=$3, fire_error=NULL WHERE tenant_id=$1 AND id=$2 RETURNING *`, [tid, r.id, x.session_url])).rows[0];
  } catch (e) {
    if (e.ambiguous) return (await query(`UPDATE content_runs SET status=CASE WHEN status='queued' THEN 'fired' ELSE status END, fire_error=$3 WHERE tenant_id=$1 AND id=$2 RETURNING *`, [tid, r.id, e.message])).rows[0];
    const last = !e.retry || r.fire_attempts > RETRY.length;
    return tx(async (db) => {
      const u = (await db.query(`UPDATE content_runs SET fire_error=$3, next_fire_at=CASE WHEN $4 THEN NULL ELSE next_fire_at END WHERE tenant_id=$1 AND id=$2 RETURNING *`, [tid, r.id, e.message.slice(0, 400), last])).rows[0];
      if (last) await problem(db, { run_id: Number(r.id), what: 'fire', tenant_id: tid }, `fire:${r.id}`);
      return u;
    });
  }
}
async function fireWaiting(onlyTid = null) {
  const rows = (await query(`SELECT * FROM content_runs WHERE status='queued' AND alert_at > now()
      AND (fire_attempts=0 OR next_fire_at <= now()) ${onlyTid ? 'AND tenant_id=$1' : ''} ORDER BY id LIMIT 20`,
    onlyTid ? [onlyTid] : [])).rows;
  for (const r of rows) {
    const tid = Number(r.tenant_id);
    const assigned = await C.isTenantScope(tid) ? r.assigned_tenant_token_id : r.assigned_token_id;
    let executor; try { executor = await C.resolveExecutor(assigned == null ? null : Number(assigned), null, tid); }
    catch (_) { continue; }
    if (executor.immediate) await fire(r);
  }
}
async function watch(onlyTid = null) {
  for (const { id, tenant_id } of (await query(`SELECT id, tenant_id FROM content_runs WHERE status = ANY($1) AND alert_at <= now() ${onlyTid ? 'AND tenant_id=$2' : ''}`,
    onlyTid ? [S.OPEN_RUN, onlyTid] : [S.OPEN_RUN])).rows) await tx(async (db) => {
    const r = (await db.query(`UPDATE content_runs SET status='missed', error='not finished in time', finished_at=now() WHERE tenant_id=$1 AND id=$2 AND status = ANY($3) RETURNING *`, [tenant_id, id, S.OPEN_RUN])).rows[0];
    if (!r) return; await S.releaseItems(db, id, tenant_id);
    await problem(db, { run_id: Number(id), what: 'missed', tenant_id: Number(tenant_id) }, `run:${id}`);
  });
  // Tenant scheduled articles publish on their storefront at their time.
  const platform = await SC.platformTenantId();
  for (const it of (await query(`SELECT * FROM content_items WHERE kind='article' AND status='scheduled'
      AND publish_at <= now() AND tenant_id <> $1 ${onlyTid ? 'AND tenant_id=$2' : ''}`,
    onlyTid ? [platform, onlyTid] : [platform])).rows) {
    await tx(async (db) => {
      const r = (await db.query(`UPDATE content_items SET status='published', error=NULL, updated_at=now()
        WHERE tenant_id=$1 AND id=$2 AND status='scheduled' AND publish_at <= now() RETURNING id`,
        [it.tenant_id, it.id])).rows[0];
      if (r) await audit(db, tenantActor(it.tenant_id), 'content.publish',
        { entityType: 'content_item', entityId: it.id, after: { slug: it.slug, scheduled: true } });
    });
  }
  // Platform: an article the blog should be showing by now but is not.
  if (!onlyTid || onlyTid === platform) {
    for (const it of (await query(`SELECT id FROM content_items WHERE tenant_id=$1 AND kind='article' AND status='scheduled' AND publish_at < now() - interval '30 minutes'`, [platform])).rows)
      await tx((db) => problem(db, { item_id: Number(it.id), what: 'article_not_live', tenant_id: platform }, `live:${it.id}:${S.day(new Date())}`));
  }
}

// ---------------- deliver posts ----------------
const ext = (m) => (/\.(png|jpe?g|mp4)$/i.exec(new URL(m.url).pathname) || [m.type === 'video' ? '.mp4' : '.png'])[0];
async function ensureAssets(it, tid, opts = {}) {
  const files = [...it.media, ...(it.data.thread || []).flatMap(t => t.media || [])]; const have = { ...(it.data.assets || {}) };
  for (const m of files) if (!have[m.url]) have[m.url] = await C.uploadByUrl(m.url, `nx-${it.id}-${files.indexOf(m) + 1}${ext(m)}`, tid, opts);
  const wait = Object.values(have).filter(a => a.status === 'processing').map(a => a.id);
  if (wait.length) { const st = await C.assetStatus(wait, tid, opts); for (const a of Object.values(have)) if (st.has(a.id)) a.status = st.get(a.id); }
  if (Object.values(have).some(a => a.status === 'failed')) throw new Error('Buffer could not read one of the files');
  it.data = { ...it.data, assets: have };
  await query(`UPDATE content_items SET data = data || $3 WHERE tenant_id=$1 AND id=$2`, [tid, it.id, { assets: have }]);
  return Object.values(have).every(a => a.status === 'ready');
}
function postInput(it, channelId, now) {
  const A = (list) => (list || []).map(m => { const id = it.data.assets[m.url].id;
    return m.type === 'video' ? { video: { id, ...(m.thumbnail_ms != null ? { metadata: { thumbnailOffset: m.thumbnail_ms } } : {}) } } : { image: { id, metadata: { altText: m.alt || '' } } }; });
  const thread = it.data.thread || []; const video = it.media.some(m => m.type === 'video'); const meta = {};
  if (it.channel === 'instagram') meta.instagram = { type: video ? 'reel' : 'post', shouldShareToFeed: true };
  if (it.channel === 'tiktok') meta.tiktok = { isBrandOrganic: it.data.promotional === true, isAiGenerated: false };
  const tag = (t) => tagText(t, { source: it.channel, medium: it.stream === 'blog_social' ? 'blog-share' : 'social' });
  if (it.channel === 'twitter' && thread.length) meta.twitter = { thread: thread.map(t => ({ text: tag(t.text), assets: A(t.media) })) };
  return { channelId, schedulingType: 'automatic', text: tag(it.text), assets: thread.length ? A(thread[0].media) : A(it.media), ...(Object.keys(meta).length ? { metadata: meta } : {}), ...(now ? { mode: 'shareNow' } : { mode: 'customScheduled', dueAt: new Date(it.publish_at).toISOString() }) };
}
const failItem = (it, message) => tx(async (db) => {
  const r = (await db.query(`UPDATE content_items SET status='failed', error=$3, updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status IN ('approved','sending') RETURNING id`,
    [it.tenant_id, it.id, String(message).slice(0, 500)])).rows[0];
  if (r) await problem(db, { item_id: Number(it.id), what: 'post_failed', tenant_id: Number(it.tenant_id) }, `item:${it.id}:${Date.now()}`);
});

async function deliverOne(tid) {
  const conf = (await C.raw({ query }, tid)).buffer; if (!conf.api_key) return;
  const channels = await C.enabledChannels(tid);
  const list = (await query(`SELECT * FROM content_items WHERE tenant_id=$1 AND kind='post' AND status='approved' AND publish_at < now() + interval '30 days' ORDER BY publish_at LIMIT 100`, [tid])).rows;
  if (!list.length) return;
  const queued = Object.fromEntries((await query(`SELECT channel, count(*)::int AS n FROM content_items WHERE tenant_id=$1 AND kind='post' AND status IN ('scheduled','sending') AND publish_at > now() GROUP BY channel`, [tid])).rows.map(r => [r.channel, r.n]));
  const st = stateFor(tid);
  // After a 429 the account pauses 12h; publishing probes once an hour with
  // one waiting post so a recovered account resumes without a manual sync.
  const probe = Date.now() - st.lastProbe > 3600e3;
  let sent = 0;
  for (const it of list) {
    if (sent >= 6) break;
    const ch = channels.find(c => c.service === it.channel); const left = it.publish_at - Date.now();
    if (!ch) { if (left < 0) await failItem(it, 'القناة غير مفعّلة في Buffer'); continue; }
    // Stream switched off: hold its posts. A command post goes out either
    // way, but only when a real command run of this tenant made it: a
    // data.command flag a person typed is never trusted.
    let command = false;
    if (it.data.command && it.run_id) {
      command = !!(await query(`SELECT 1 FROM content_runs WHERE tenant_id=$1 AND id=$2 AND stream='command'`, [tid, it.run_id])).rows[0];
    }
    if (!command && !(await S.stream(it.stream, { query }, tid)).enabled) continue;
    if (left < -3600e3) { await failItem(it, 'فات موعد المنشور بأكثر من ساعة ولم يُرسل'); continue; }
    const room = (queued[it.channel] || 0) < (conf.queue_limit || 10); const now = left <= 60e3;
    if (!room && left > 20 * 60e3) continue;
    const opts = probe && sent === 0 ? { probe: true } : {};
    try { if (!(await ensureAssets(it, tid, opts))) continue; }
    catch (e) {
      if (e.config || e.rateLimited || e.budget) { if (probe) st.lastProbe = Date.now(); return; }
      if (left < 0 || !(e.retry || e.ambiguous)) await failItem(it, e.message); continue;
    }
    if (!room && !now) continue;
    if (!(await query(`UPDATE content_items SET status='sending', sending_at=now() WHERE tenant_id=$1 AND id=$2 AND status='approved' RETURNING id`, [tid, it.id])).rows[0]) continue;
    sent++;
    try {
      const p = await C.createPost(postInput(it, ch.id, now), tid, opts);
      if (probe) st.lastProbe = Date.now();
      await query(`UPDATE content_items SET status='scheduled', buffer_id=$3, error=NULL, updated_at=now() WHERE tenant_id=$1 AND id=$2`, [tid, it.id, p.id]);
      queued[it.channel] = (queued[it.channel] || 0) + 1;
      if (now) st.nextSync = Math.min(st.nextSync, Date.now() + 120e3);
    } catch (e) {
      if (probe) st.lastProbe = Date.now();
      if (e.ambiguous) { st.nextSync = 0; continue; }
      if (e.rateLimited || e.budget) {
        await query(`UPDATE content_items SET status='approved', sending_at=NULL WHERE tenant_id=$1 AND id=$2 AND status='sending'`, [tid, it.id]);
        return;
      }
      if (e.retry && left > -1800e3) { await query(`UPDATE content_items SET status='approved', sending_at=NULL WHERE tenant_id=$1 AND id=$2 AND status='sending'`, [tid, it.id]); return; }
      await failItem(it, e.message);
    }
  }
}
async function deliver(onlyTid = null) {
  for (const tid of onlyTid ? [onlyTid] : await scopes()) {
    try { await deliverOne(tid); } catch (e) { console.error(`[content] deliver tenant ${tid}:`, e.message); }
  }
}

// ---------------- read back ----------------
const key = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 180);
const articleIn = (t) => { const m = /\/blog\/([a-z0-9-]+)/.exec(String(t || '')); return m ? m[1] : null; };
const mediaOf = (p) => (p.assets || []).filter(a => a && a.url).map(a => ({ type: /^video\//.test(a.mimeType || '') || /\.mp4(\?|$)/i.test(a.url) ? 'video' : 'image', url: a.url, ...(a.altText ? { alt: a.altText } : {}), ...(a.thumbnailUrl ? { thumbnail: a.thumbnailUrl } : {}) }));

async function syncBuffer(tid = null, opts = {}) {
  const scope = tid || await SC.platformTenantId();
  const conf = (await C.raw({ query }, scope)).buffer;
  const byId = new Map((conf.channels || []).map(c => [c.id, c.service]));
  if (!conf.api_key || !(conf.channels || []).some(c => c.enabled)) return;
  const startedAt = new Date();
  const open = await C.listPosts({ status: ['scheduled', 'sending', 'error'] }, scope, opts);
  const done = await C.listPosts({ status: ['sent'], since: new Date(Date.now() - 14 * 864e5) }, scope, opts);
  const seen = new Set();
  for (const p of [...open, ...done]) {
    seen.add(p.id); const service = byId.get(p.channelId); if (!service) continue;
    const status = p.status === 'sent' ? 'published' : p.status === 'error' ? 'failed' : 'scheduled';
    const when = p.status === 'sent' ? (p.sentAt || p.dueAt) : p.dueAt;
    let it = (await query('SELECT * FROM content_items WHERE tenant_id=$1 AND buffer_id=$2', [scope, p.id])).rows[0];
    if (!it) {
      const lost = (await query(`SELECT * FROM content_items WHERE tenant_id=$1 AND kind='post' AND status='sending' AND buffer_id IS NULL AND channel=$2`, [scope, service])).rows.find(x => key(x.text) === key(p.text));
      if (lost) it = (await query(`UPDATE content_items SET buffer_id=$3 WHERE tenant_id=$1 AND id=$2 RETURNING *`, [scope, lost.id, p.id])).rows[0];
    }
    if (!it) {
      await query(`INSERT INTO content_items(tenant_id, stream, kind, status, title, publish_at, channel, text, media, buffer_id, external_url, error, origin, slug, created_by)
          VALUES ($1,$2,'post',$3,$4,$5,$6,$7,$8,$9,$10,$11,'import',$12,'Buffer')
          ON CONFLICT (tenant_id, buffer_id) WHERE buffer_id IS NOT NULL DO NOTHING`,
        [scope, articleIn(p.text) ? 'blog_social' : 'social', status, key(p.text).slice(0, 120), when, service,
         p.text || '', JSON.stringify(mediaOf(p)), p.id, p.externalLink || null,
         (p.error && p.error.message) || null, articleIn(p.text)]);
      continue;
    }
    if (!(it.media || []).length && mediaOf(p).length)
      await query(`UPDATE content_items SET media=$3, updated_at=now() WHERE tenant_id=$1 AND id=$2 AND media='[]'::jsonb`, [scope, it.id, JSON.stringify(mediaOf(p))]);
    if (it.status === 'cancelled') continue;
    const r = (await query(`UPDATE content_items SET status=$3, publish_at=coalesce($4, publish_at), external_url=coalesce($5, external_url), error=$6, text=CASE WHEN $3='scheduled' AND $7 <> '' THEN $7 ELSE text END, updated_at=now()
        WHERE tenant_id=$1 AND id=$2 AND (status IS DISTINCT FROM $3 OR publish_at IS DISTINCT FROM $4 OR external_url IS DISTINCT FROM coalesce($5, external_url) OR ($3='scheduled' AND text IS DISTINCT FROM $7)) RETURNING status`,
      [scope, it.id, status, when, p.externalLink || null, (p.error && p.error.message) || null, p.text || ''])).rows[0];
    if (r && status === 'failed' && it.status !== 'failed')
      await tx((db) => problem(db, { item_id: Number(it.id), what: 'post_failed', tenant_id: scope }, `buffer:${scope}:${p.id}`));
  }
  for (const it of (await query(`SELECT id, buffer_id FROM content_items WHERE tenant_id=$1 AND kind='post' AND status='scheduled' AND buffer_id IS NOT NULL AND updated_at < $2 AND publish_at > now() - interval '13 days'`,
    [scope, new Date(startedAt - 120e3)])).rows) {
    if (!seen.has(it.buffer_id))
      await query(`UPDATE content_items SET status='cancelled', error='حُذف من Buffer', updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status='scheduled'`, [scope, it.id]);
  }
  for (const it of (await query(`SELECT * FROM content_items WHERE tenant_id=$1 AND status='sending' AND buffer_id IS NULL AND sending_at < $2::timestamptz - interval '3 minutes'`, [scope, startedAt])).rows)
    await failItem(it, 'لم يؤكد Buffer استلام المنشور ولم نجده هناك. تأكد من الحساب ثم أعد الإرسال.');
}

async function syncBlog() {
  const platform = await SC.platformTenantId();
  const { posts } = await C.blog('list_posts'); const bySlug = new Map();
  for (const p of posts) { const x = bySlug.get(p.slug) || { slug: p.slug, langs: [] }; x.langs.push(p.lang); if (p.lang === 'ar' || !x.main) x.main = p; if (p.lang === 'en') x.title_en = p.title; bySlug.set(p.slug, x); }
  for (const x of bySlug.values()) {
    const p = x.main; const live = p.status === 'published' && p.live;
    const status = live ? 'published' : p.status === 'published' ? 'scheduled' : null;
    const it = (await query(`SELECT * FROM content_items WHERE tenant_id=$1 AND kind='article' AND slug=$2`, [platform, x.slug])).rows[0];
    const data = { category: p.category, langs: x.langs, ...(x.title_en ? { title_en: x.title_en } : {}) };
    if (!it) {
      if (status) await query(`INSERT INTO content_items(tenant_id, stream, kind, status, title, publish_at, slug, data, external_url, origin, created_by) VALUES ($1,'blog','article',$2,$3,$4,$5,$6,$7,'import','blog') ON CONFLICT DO NOTHING`,
        [platform, status, p.title, p.date, x.slug, data, p.url]);
      continue;
    }
    if (status && ['scheduled', 'published', 'cancelled', 'review', 'changes'].includes(it.status))
      await query(`UPDATE content_items SET status=$3, title=$4, publish_at=$5, data=data || $6, external_url=$7, error=NULL, updated_at=now() WHERE tenant_id=$1 AND id=$2 AND (status, title, publish_at) IS DISTINCT FROM ($3, $4, $5::timestamptz)`,
        [platform, it.id, status, p.title, p.date, data, p.url]);
    else if (!status && ['scheduled', 'published'].includes(it.status))
      await query(`UPDATE content_items SET status='cancelled', error='سُحب من المدونة', updated_at=now() WHERE tenant_id=$1 AND id=$2`, [platform, it.id]);
  }
}

async function syncScope(tid, force) {
  const st = stateFor(tid); const now = Date.now(); let err = null; let did = false;
  const tenant = await C.isTenantScope(tid);
  if (!tenant && (force || now >= st.nextBlog)) {
    st.nextBlog = now + 5 * 60e3;
    if (await C.blogReady()) { did = true; try { await syncBlog(); } catch (e) { err = `المدونة: ${e.message}`; } }
  }
  let bufferDue = force || now >= st.nextSync;
  if (tenant && !force) {
    // Tenant Buffer sync runs at the tenant's own sync times (default four a
    // day), one combined pass per slot, inside its call budget.
    const conf = await C.raw({ query }, tid);
    const times = (conf.buffer && conf.buffer.sync_times) || C.SYNC_TIMES;
    const today = S.day(new Date());
    const slot = times.map(t => `${today}T${t}`).find(x => {
      const atMs = +S.at(today, x.slice(11));
      return now >= atMs && now < atMs + 15 * 60e3 && st.lastSyncSlot !== x;
    });
    bufferDue = !!slot;
    if (slot) st.lastSyncSlot = slot;
  }
  if (bufferDue) {
    st.nextSync = now + 15 * 60e3; did = true;
    try { await syncBuffer(tid, force ? { probe: true } : {}); }
    catch (e) { err = `Buffer: ${e.message}`; }
    if (tenant) {
      await query(`UPDATE tenant_content_connections SET buffer_last_sync_at=now(), buffer_sync_error=$2 WHERE tenant_id=$1`,
        [tid, err]).catch(() => {});
    }
  }
  if (!did && !err) return;
  st.syncError = err; if (!err) st.syncedAt = new Date().toISOString();
}
async function sync(force, onlyTid = null) {
  for (const tid of onlyTid ? [onlyTid] : await scopes()) {
    try { await syncScope(tid, force); } catch (e) { console.error(`[content] sync tenant ${tid}:`, e.message); }
  }
}
async function syncNow(a) {
  require('../../core/actor').requirePerm(a, 'content.write');
  const tid = await SC.scopeOf(a);
  await sync(true, tid);
  const st = stateFor(tid);
  await audit({ query }, a, 'content.sync', { entityType: 'content', after: { error: st.syncError } });
  return { ok: !st.syncError, error: st.syncError, synced_at: st.syncedAt };
}

let busy = false;
async function tick() {
  if (busy) return; busy = true;
  try {
    for (const step of [schedule, fireWaiting, watch, deliver, sync])
      try { await step(); } catch (e) { console.error(`[content] ${step.name}:`, e.message); }
  } finally { busy = false; }
}
module.exports = { tick, schedule, fire, fireWaiting, watch, deliver, sync, syncNow, syncBlog, syncBuffer, postInput, state, stateFor, scopes, actor };
