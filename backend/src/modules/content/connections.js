'use strict';
/* Outside services of the content engine (owner 6.74, generalized 6.79): the scheduled MCP worker
 * (any third-party assistant; Claude's routine is only an optional instant-start link), the blog
 * app (publishes articles) and Buffer (publishes social posts). One settings key, `content_connections`;
 * every secret is sealed and never returned. Hosts are fixed here, so a saved value can never point the
 * Hub at another server. CONTENT_TEST_ORIGIN (tests only, ignored in production) redirects them. */
const { query, tx } = require('../../db/pool');
const { requirePerm } = require('../../core/actor');
const { audit } = require('../../core/audit');
const { getSetting, putSetting } = require('../../core/settings');
const { seal, open, describe } = require('../../core/secrets');
const { HttpError } = require('../../lib/http');
const { verifyPassword } = require('../../lib/auth');
const crypto = require('node:crypto');
const SC = require('./scope');

const bad = (m, c = 'bad_request') => new HttpError(400, m, c);
const testOrigin = () => (process.env.NODE_ENV === 'test' && process.env.CONTENT_TEST_ORIGIN) || null;
const at = (prod, name) => (testOrigin() ? `${testOrigin()}/${name}` : prod);
const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/(trig_[A-Za-z0-9]{10,60})\/fire$/;
const CHANNELS = ['twitter', 'instagram', 'tiktok', 'linkedin', 'facebook', 'threads'];

// The scheduled worker (any MCP assistant) comes to the Hub by itself at these Riyadh times, on a
// schedule kept in that assistant. Claude's optional start link makes Claude start at the exact minute
// instead. The Hub uses the times to know when to worry. `worker.token_id` optionally pins the work to
// one connector key; empty means any eligible MCP connection may claim it (the historical behaviour).
const POLL_TIMES = ['05:58', '10:58', '18:58', '23:58'];
// Standby cadence (owner 6.89): an assistant that is not the pinned executor
// checks in cheaply twice a day instead of running its full pass, so an
// executor change wastes no credit and re-pinning resumes on its own.
const STANDBY_TIMES = ['06:00', '18:00'];
const PASS_METHODS = ['scheduled', 'instant', 'standby'];
const linked = (c) => !!(c.claude.url && c.claude.token);
const SYNC_TIMES = ['08:00', '14:00', '19:30', '23:40'];
/** Connection config for one scope. Platform: the settings key (unchanged).
 *  Tenant: its tenant_content_connections row, shaped exactly like the
 *  platform config so every consumer keeps one code path. The tenant blog
 *  is its own storefront blog, so blog/claude stay empty by design. */
async function raw(db = { query }, tenantId = null) {
  if (tenantId && !(await SC.isPlatformScope(tenantId, db))) {
    await SC.ensureTenantContent(db, tenantId);
    const r = (await db.query('SELECT * FROM tenant_content_connections WHERE tenant_id=$1', [tenantId])).rows[0] || {};
    return { tenant_id: Number(tenantId), claude: {}, blog: {},
      worker: { token_id: r.assigned_tenant_token_id ? Number(r.assigned_tenant_token_id) : null,
        poll_times: r.poll_times || POLL_TIMES, standby_times: r.standby_times || STANDBY_TIMES },
      buffer: { api_key: r.buffer_api_key_sealed || null, organization_id: r.buffer_organization_id || null,
        organization: r.buffer_organization || null, organizations: r.buffer_organizations || [],
        channels: r.buffer_channels || [], queue_limit: r.buffer_queue_limit || 10,
        checked_at: r.buffer_checked_at || null, sync_times: r.buffer_sync_times || SYNC_TIMES,
        last_sync_at: r.buffer_last_sync_at || null, sync_error: r.buffer_sync_error || null,
        budget: { limit: r.buffer_budget_limit || 2400, count: r.buffer_calls_count || 0,
          window_start: r.buffer_calls_window_start || null, paused_until: r.buffer_paused_until || null } },
      media_policy: { auto_delete_days: r.media_auto_delete_days || 30,
        notice_days: r.media_notice_days == null ? 7 : r.media_notice_days,
        grace_hours: r.media_grace_hours == null ? 24 : r.media_grace_hours } };
  }
  return { claude: {}, worker: {}, buffer: {}, blog: {}, ...(await getSetting(db, 'content_connections')) };
}
const isTenantScope = async (tenantId, db = { query }) =>
  !!tenantId && !(await SC.isPlatformScope(tenantId, db));
const pollTimes = (c) => (c.worker && c.worker.poll_times) || c.claude.poll_times || POLL_TIMES;
const standbyTimes = (c) => (c.worker && c.worker.standby_times) || STANDBY_TIMES;
const workerTokenId = (c) => (c.worker && c.worker.token_id ? Number(c.worker.token_id) : null);
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** HH:MM list, deduplicated and sorted. `min` 1 for saved schedules, 0 when
 *  an assistant registers a method that needs no times of its own. */
function validTimes(v, name, min = 1) {
  if (!Array.isArray(v)) throw bad(`${name}: an array of HH:MM times (Riyadh)`);
  const a = [...new Set(v.map(x => String(x).trim()))].sort();
  if (a.length < min || a.length > 24 || a.some(x => !HM.test(x))) throw bad(`${name}: ${min} to 24 times as HH:MM (Riyadh)`);
  return a;
}
/** The pinned executor key, if any, with whether it may still claim content work. */
async function workerInfo(c, tenantId = null) {
  const conf = c || await raw({ query }, tenantId);
  if (await isTenantScope(tenantId || conf.tenant_id)) {
    const id = workerTokenId(conf);
    if (!id) return { connection_id: null, name: null, client_type: null, eligible: true, immediate: false, immediate_claude: false };
    const t = (await query(`SELECT * FROM saas_tenant_api_tokens WHERE id=$1 AND tenant_id=$2`,
      [id, tenantId || conf.tenant_id])).rows[0];
    const eligible = !!t && !t.revoked_at && !(t.expires_at && new Date(t.expires_at) < new Date())
      && (t.scopes || []).includes('content.write');
    return { connection_id: id, name: t ? t.name : null, client_type: t ? (t.client_type || 'tenant') : null, eligible,
      immediate: eligible && !!(t.instant_url && t.instant_secret), immediate_claude: false };
  }
  const id = workerTokenId(conf);
  if (!id) return { connection_id: null, name: null, client_type: null, eligible: true, immediate: linked(conf), immediate_claude: linked(conf) };
  const { rows } = await query(`SELECT t.id, t.name, t.client_type, t.scopes, t.revoked_at, t.expires_at, t.instant_url, t.instant_secret
      FROM api_tokens t JOIN users u ON u.id=t.user_id JOIN user_roles r ON r.user_id=u.id AND r.role_key='ai_agent'
     WHERE t.id=$1 AND u.status='active'`, [id]);
  const t = rows[0];
  const eligible = !!t && !t.revoked_at && !(t.expires_at && new Date(t.expires_at) < new Date())
    && (!t.scopes.length || t.scopes.includes('content.write'));
  const own = eligible && !!t && !!(t.instant_url && t.instant_secret);
  const legacy = linked(conf) && eligible && !!t && ['claude', 'env'].includes(t.client_type);
  return { connection_id: id, name: t ? t.name : null, client_type: t ? t.client_type : null, eligible,
    immediate: own || legacy, immediate_claude: legacy };
}

/** Every MCP connection that may execute content work now (active key, content.write). */
async function eligibleExecutors(tenantId = null) {
  if (await isTenantScope(tenantId)) {
    const { rows } = await query(`SELECT * FROM saas_tenant_api_tokens
      WHERE tenant_id=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
      ORDER BY id`, [tenantId]);
    return rows.filter(t => (t.scopes || []).includes('content.write'))
      .map(t => { const own = !!(t.instant_url && t.instant_secret);
        return { connection_id: Number(t.id), name: t.name, client_type: t.client_type || 'tenant',
          instant_linked: own, method: own ? 'instant' : 'pass' }; });
  }
  const { rows } = await query(`SELECT t.id, t.name, t.client_type, t.scopes, t.instant_url, t.instant_secret
      FROM api_tokens t JOIN users u ON u.id=t.user_id JOIN user_roles r ON r.user_id=u.id AND r.role_key='ai_agent'
     WHERE u.status='active' AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > now())
     ORDER BY t.id`);
  return rows.filter(t => !t.scopes.length || t.scopes.includes('content.write'))
    .map(t => { const own = !!(t.instant_url && t.instant_secret);
      return { connection_id: Number(t.id), name: t.name, client_type: t.client_type === 'env' ? 'claude' : t.client_type,
        instant_linked: own, method: own ? 'instant' : 'pass' }; });
}
/** Who executes one queued run: the owner's choice for this run, else the pinned executor,
 *  else any eligible connection. `immediate_claude` only when that executor is Claude-type
 *  (or unpinned legacy) and Claude's start link is set; a Muse executor never fires Claude. */
async function resolveExecutor(tokenId, c, tenantId = null) {
  const conf = c || await raw({ query }, tenantId);
  const tid = tenantId || conf.tenant_id || null;
  const pinned = await workerInfo(conf, tid);
  if (tokenId == null && !pinned.connection_id)
    return { connection_id: null, name: null, client_type: null, pinned: false, immediate: linked(conf), immediate_claude: linked(conf) };
  const id = tokenId == null ? pinned.connection_id : Number(tokenId);
  const chosen = (await eligibleExecutors(tid)).find(e => e.connection_id === id);
  if (!chosen) throw bad('the chosen executor is not an active MCP connection with content.write permission', 'executor_not_eligible');
  const legacy = linked(conf) && ['claude', 'env'].includes(chosen.client_type);
  return { ...chosen, pinned: id === pinned.connection_id,
    immediate: !!chosen.instant_linked || legacy, immediate_claude: legacy };
}

/** Pass registry (owner 6.89): every eligible connection, its mode against
 *  the pin, how it passes (instant link, registered method, plain pass), its
 *  pass and standby times, and when it last checked in or claimed work.
 *  Registered times win; otherwise the global pass/standby times apply. */
async function passRegistry(c, tenantId = null) {
  const conf = c || await raw({ query }, tenantId);
  if (await isTenantScope(tenantId || conf.tenant_id)) {
    const pinned = workerTokenId(conf);
    const { rows } = await query(`SELECT * FROM saas_tenant_api_tokens
      WHERE tenant_id=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
      ORDER BY id`, [tenantId || conf.tenant_id]);
    const times = (v, fallback) => (Array.isArray(v) && v.length ? v : fallback);
    return rows.filter(t => (t.scopes || []).includes('content.write')).map(t => ({
      connection_id: Number(t.id), name: t.name, client_type: t.client_type || 'tenant',
      mode: !pinned ? 'any_eligible' : Number(t.id) === pinned ? 'pinned' : 'standby',
      method: t.instant_url && t.instant_secret ? 'instant' : t.pass_method || 'pass',
      pass_times: times(t.pass_times, pollTimes(conf)),
      standby_times: times(t.standby_times, standbyTimes(conf)),
      last_checkin_at: t.last_checkin_at, last_claim_at: t.last_claim_at,
      pending_order: t.pending_order, order_issued_at: t.order_issued_at,
      order_acknowledged_at: t.order_acknowledged_at, instant_linked: !!(t.instant_url && t.instant_secret) }));
  }
  const pinned = workerTokenId(conf);
  const { rows } = await query(`SELECT t.id, t.name, t.client_type, t.scopes, t.instant_url, t.instant_secret,
      t.pass_method, t.pass_times, t.standby_times, t.last_checkin_at, t.last_claim_at,
      t.pending_order, t.order_issued_at, t.order_acknowledged_at
      FROM api_tokens t JOIN users u ON u.id=t.user_id JOIN user_roles r ON r.user_id=u.id AND r.role_key='ai_agent'
     WHERE u.status='active' AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > now())
     ORDER BY t.id`);
  const times = (v, fallback) => (Array.isArray(v) && v.length ? v : fallback);
  return rows.filter(t => !t.scopes.length || t.scopes.includes('content.write')).map(t => {
    const instant = !!(t.instant_url && t.instant_secret);
    return { connection_id: Number(t.id), name: t.name,
      client_type: t.client_type === 'env' ? 'claude' : t.client_type,
      mode: !pinned ? 'any_eligible' : Number(t.id) === pinned ? 'pinned' : 'standby',
      method: instant ? 'instant' : t.pass_method || 'pass',
      pass_times: times(t.pass_times, pollTimes(conf)),
      standby_times: times(t.standby_times, standbyTimes(conf)),
      last_checkin_at: t.last_checkin_at, last_claim_at: t.last_claim_at,
      pending_order: t.pending_order, order_issued_at: t.order_issued_at,
      order_acknowledged_at: t.order_acknowledged_at,
      instant_linked: instant };
  });
}
/** An assistant registers its own pass (owner 6.89): only its own token row,
 *  never another connection's. Omitted fields keep their registered value. */
async function registerPass(actor, { method, pass_times, standby_times } = {}) {
  requirePerm(actor, 'content.write');
  const id = Number(actor.tokenId) || null;
  if (!id) throw new HttpError(403, 'register_executor_pass is for an assistant connection registering its own pass; a signed-in person edits the executor in /admin', 'forbidden');
  if (method !== undefined && !PASS_METHODS.includes(method)) throw bad(`method must be one of ${PASS_METHODS.join(', ')}`);
  const pass = pass_times === undefined ? undefined : validTimes(pass_times, 'pass_times', 0);
  const standby = standby_times === undefined ? undefined : validTimes(standby_times, 'standby_times', 0);
  const table = actor.tenant_id ? 'saas_tenant_api_tokens' : 'api_tokens';
  await tx(async (db) => {
    const cur = (await db.query(`SELECT pass_method, pass_times, standby_times FROM ${table} WHERE id=$1${actor.tenant_id ? ' AND tenant_id=$2' : ''} FOR UPDATE`,
      actor.tenant_id ? [id, actor.tenant_id] : [id])).rows[0];
    if (!cur) throw new HttpError(404, 'connection not found', 'not_found');
    const next = { method: method === undefined ? cur.pass_method : method,
      pass_times: pass === undefined ? cur.pass_times : pass,
      standby_times: standby === undefined ? cur.standby_times : standby };
    await db.query(`UPDATE ${table} SET pass_method=$2, pass_times=$3, standby_times=$4, last_checkin_at=now() WHERE id=$1`,
      [id, next.method, next.pass_times == null ? null : JSON.stringify(next.pass_times),
        next.standby_times == null ? null : JSON.stringify(next.standby_times)]);
    await audit(db, actor, 'executor_pass.register', { entityType: 'api_token', entityId: id, after: next });
  });
  const entry = (await passRegistry(null, actor.tenant_id || null)).find(e => e.connection_id === id);
  return { registered: true, ...(entry || { connection_id: id }),
    instruction: 'Registered. At every pass call get_executor_status first: active means claim work, standby means stop at once and check again at your standby times.' };
}
/** Best-effort proof of presence; a failed stamp never blocks the caller. */
async function touchCheckin(tokenId, tenantId = null) {
  if (!tokenId) return;
  const table = tenantId ? 'saas_tenant_api_tokens' : 'api_tokens';
  try { await query(`UPDATE ${table} SET last_checkin_at=now() WHERE id=$1${tenantId ? ' AND tenant_id=$2' : ''}`,
    tenantId ? [Number(tokenId), tenantId] : [Number(tokenId)]); } catch (_) { /* best effort */ }
}
async function touchClaim(tokenId, tenantId = null) {
  if (!tokenId) return;
  const table = tenantId ? 'saas_tenant_api_tokens' : 'api_tokens';
  try { await query(`UPDATE ${table} SET last_claim_at=now(), last_checkin_at=now() WHERE id=$1${tenantId ? ' AND tenant_id=$2' : ''}`,
    tenantId ? [Number(tokenId), tenantId] : [Number(tokenId)]); } catch (_) { /* best effort */ }
}
const ORDER_AR = {
  stop: 'أنت موقّف، لا تكرر المرور حتى يتم تفعيلك. أوقف مهمة مرورك المجدولة في حسابك فوراً، ولا تمر مرة أخرى حتى يصلك أمر التفعيل.',
  start: 'أنت الآن مفعّل، عالج مرورك وفق مواعيدك المعتادة المخزنة. أعد تفعيل مهمة مرورك المجدولة إن كنت أوقفتها، ثم استلم العمل المنتظر.',
};
/** Deliver the caller's pending STOP/START order once, stamping the
 *  acknowledgment as it is handed over in this status call (owner 6.89). */
async function takeOrder(tokenId, tenantId = null) {
  if (!tokenId) return { order: null, message_ar: null, issued_at: null };
  const table = tenantId ? 'saas_tenant_api_tokens' : 'api_tokens';
  const { rows } = await query(`UPDATE ${table} SET order_acknowledged_at=now()
      WHERE id=$1${tenantId ? ' AND tenant_id=$2' : ''} AND pending_order IS NOT NULL AND order_acknowledged_at IS NULL
      RETURNING pending_order, order_issued_at`, tenantId ? [Number(tokenId), tenantId] : [Number(tokenId)]);
  if (!rows[0]) return { order: null, message_ar: null, issued_at: null };
  const order = rows[0].pending_order;
  return { order, message_ar: ORDER_AR[order] || null, issued_at: rows[0].order_issued_at };
}

async function http(url, opts, { timeout = 20000 } = {}) {
  let r;
  // Explicit User-Agent on every outbound call (owner 2026-12-30): Cloudflare
  // in front of blog.orbit.nx.sa blocks default library signatures with
  // error 1010, whose 403 looks exactly like a rejected key.
  const headers = { 'user-agent': 'NX-Orbit-Hub/1.0', ...(opts.headers || {}) };
  try { r = await fetch(url, { redirect: 'error', ...opts, headers, signal: AbortSignal.timeout(timeout) }); } catch (e) {
    const err = new Error(e.name === 'TimeoutError' ? 'timed out' : 'could not connect'); err.ambiguous = true; throw err; // the other side may have received it
  }
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (_) { /* not JSON */ }
  return { status: r.status, json, text, headers: r.headers };
}

// ---------------- Claude: start a run ----------------
async function fireClaude(text) {
  const c = (await raw()).claude; const token = open(c.token);
  if (!c.url || !token) { const e = new Error('Claude start link is not set'); e.config = true; throw e; }
  const m = FIRE_URL.exec(c.url);
  const r = await http(at(c.url, `claude/${m[1]}/fire`), { method: 'POST', body: JSON.stringify({ text }),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01' } });
  if (r.status >= 200 && r.status < 300) return { session_url: (r.json && r.json.claude_code_session_url) || null };
  const e = new Error(`Claude answered ${r.status}${r.json && r.json.error && r.json.error.message ? `: ${r.json.error.message}` : ''}`);
  e.retry = r.status === 429 || r.status >= 500; throw e;
}


// ---------------- Instant start, generic per assistant (owner 6.82) ----------------
// Reverse direction: the Hub calls the assistant provider's trigger link so a
// session starts now instead of at the assistant's scheduled pass. Any
// provider accepting an external trigger can be linked on its connection row;
// providers without one (Muse/ChatGPT today) simply stay on the pass, and the
// fields remain available if they open it. The legacy Claude link above stays
// as a fallback for a Claude executor with no link of its own.
const net = require('node:net');
function privateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (net.isIPv4(h)) { const [a, b] = h.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224; }
  if (net.isIPv6(h)) return h === '::1' || h.startsWith('fe8') || h.startsWith('fe9') || h.startsWith('fea') || h.startsWith('feb') || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('::ffff:127.') || h.startsWith('::ffff:10.') || h.startsWith('::ffff:192.168.');
  return false;
}
function validateInstantUrl(value) {
  let u; try { u = new URL(String(value || '').trim()); } catch (_) { throw bad('رابط التشغيل غير صالح'); }
  if (u.protocol !== 'https:') throw bad('رابط التشغيل يجب أن يبدأ بـ https');
  if (u.username || u.password) throw bad('رابط التشغيل لا يحمل اسم مستخدم أو كلمة مرور');
  if (privateHost(u.hostname)) throw bad('رابط التشغيل يجب أن يشير إلى مزود خارجي، لا إلى عنوان داخلي');
  return u.toString();
}
const presentInstant = (t) => ({ connection_id: Number(t.id), name: t.name,
  client_type: t.client_type === 'env' ? 'claude' : t.client_type,
  url: t.instant_url || '', secret: describe(t.instant_secret),
  linked: !!(t.instant_url && t.instant_secret), method: t.instant_url && t.instant_secret ? 'instant' : 'pass' });
async function instantStarts(actor) {
  requirePerm(actor, 'content.manage');
  if (actor.tenant_id) {
    const { rows } = await query(`SELECT id, name, client_type, instant_url, instant_secret, scopes
        FROM saas_tenant_api_tokens WHERE tenant_id=$1 AND revoked_at IS NULL ORDER BY id`, [actor.tenant_id]);
    return { items: rows.filter(t => (t.scopes || []).includes('content.write'))
      .map(t => presentInstant({ ...t, client_type: t.client_type || 'tenant' })) };
  }
  const { rows } = await query(`SELECT t.id, t.name, t.client_type, t.instant_url, t.instant_secret
      FROM api_tokens t JOIN users u ON u.id=t.user_id JOIN user_roles r ON r.user_id=u.id AND r.role_key='ai_agent'
     WHERE u.status='active' AND t.revoked_at IS NULL ORDER BY t.id`);
  return { items: rows.map(presentInstant) };
}
async function instantRow(id, tenantId = null) {
  if (tenantId) {
    const { rows } = await query(`SELECT * FROM saas_tenant_api_tokens WHERE id=$1 AND tenant_id=$2`,
      [Number(id) || 0, tenantId]);
    if (!rows[0]) throw new HttpError(404, 'connection not found', 'not_found');
    return rows[0];
  }
  const { rows } = await query(`SELECT t.* FROM api_tokens t JOIN users u ON u.id=t.user_id
     JOIN user_roles r ON r.user_id=u.id AND r.role_key='ai_agent' WHERE t.id=$1 AND u.status='active'`, [Number(id) || 0]);
  if (!rows[0]) throw new HttpError(404, 'connection not found', 'not_found');
  return rows[0];
}
const personOnly = (actor) => { if (actor.type !== 'user') throw new HttpError(403, 'instant start is edited by a signed-in person in the panel only', 'forbidden'); };
async function saveInstantStart(actor, id, b = {}) {
  requirePerm(actor, 'content.manage'); personOnly(actor);
  const t = await instantRow(id, actor.tenant_id || null);
  const url = b.url !== undefined ? (String(b.url || '').trim() ? validateInstantUrl(b.url) : null) : t.instant_url;
  let secret = t.instant_secret;
  if (b.secret) { const v = String(b.secret).trim(); if (v.length < 8 || /\s/.test(v)) throw bad('الرمز قصير أو غير صالح'); secret = seal(v); }
  if (url && !secret) throw bad('أدخل الرمز مع رابط التشغيل');
  if (!url) secret = null;
  const table = actor.tenant_id ? 'saas_tenant_api_tokens' : 'api_tokens';
  const { rows } = await tx(async (db) => {
    const r = await db.query(`UPDATE ${table} SET instant_url=$2, instant_secret=$3 WHERE id=$1${actor.tenant_id ? ' AND tenant_id=$4' : ''} RETURNING id, name, client_type, instant_url, instant_secret`,
      actor.tenant_id ? [t.id, url, secret, actor.tenant_id] : [t.id, url, secret]);
    await audit(db, actor, url ? 'instant_start.save' : 'instant_start.remove', { entityType: 'api_token', entityId: t.id, after: { name: t.name, linked: !!url } });
    return r;
  });
  return presentInstant({ ...rows[0], client_type: rows[0].client_type || 'tenant' });
}
async function removeInstantStart(actor, id) { return saveInstantStart(actor, id, { url: '' }); }
/** Call one connection's trigger link. Claude routine links keep their exact
 *  request shape; any other provider gets POST {text} with Bearer secret. */
async function fireInstant(t, text) {
  const secret = open(t.instant_secret);
  if (!t.instant_url || !secret) { const e = new Error('instant start link is not set for this assistant'); e.config = true; throw e; }
  validateInstantUrl(t.instant_url);
  const m = FIRE_URL.exec(t.instant_url);
  const headers = { authorization: `Bearer ${secret}`, 'content-type': 'application/json',
    ...(m ? { 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01' } : {}) };
  const r = await http(at(t.instant_url, `instant/${t.id}`), { method: 'POST', body: JSON.stringify({ text }), headers }, { timeout: 20000 });
  if (r.status >= 200 && r.status < 300) return { session_url: (r.json && (r.json.claude_code_session_url || r.json.session_url)) || null };
  const e = new Error(`the assistant provider answered ${r.status}${r.json && r.json.error && r.json.error.message ? `: ${r.json.error.message}` : ''}`);
  e.retry = r.status === 429 || r.status >= 500; throw e;
}
/** Fire for a resolved executor: its own link first, legacy Claude link only
 *  for a Claude executor (or unpinned legacy). Never fires another assistant. */
async function fireExecutor(executor, text, tenantId = null) {
  if (executor && executor.connection_id) {
    const t = await instantRow(executor.connection_id, tenantId).catch(() => null);
    if (t && t.instant_url && t.instant_secret) return fireInstant(t, text);
    if (executor.immediate_claude) return fireClaude(text);
    const e = new Error('this assistant has no instant start link; it starts at its scheduled pass'); e.config = true; throw e;
  }
  return fireClaude(text);
}
async function testInstantStart(actor, id) {
  requirePerm(actor, 'content.manage'); personOnly(actor);
  const t = await instantRow(id, actor.tenant_id || null);
  try { const r = await fireInstant(t, 'NX instant start test: no work is waiting, end this session.');
    await audit({ query }, actor, 'instant_start.test', { entityType: 'api_token', entityId: t.id, after: { ok: true } });
    return { ok: true, session_url: r.session_url }; }
  catch (e) { await audit({ query }, actor, 'instant_start.test', { entityType: 'api_token', entityId: t.id, after: { ok: false, error: e.message.slice(0, 200) } });
    return { ok: false, error: e.message }; }
}

// ---------------- Blog: its MCP endpoint ----------------
async function blog(tool, args = {}, tenantId = null) {
  if (await isTenantScope(tenantId)) { const e = new Error('the tenant blog is local'); e.config = true; throw e; }
  const token = open((await raw()).blog.token);
  if (!token) { const e = new Error('the blog key is not set'); e.config = true; throw e; }
  const r = await http(`${at('https://blog.orbit.nx.sa/mcp', 'blog')}/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }) }, { timeout: 45000 });
  if (r.status === 403) throw new Error('the blog refused the key');
  const res = r.json && r.json.result;
  if (!res) throw new Error(`the blog answered ${r.status}${r.json && r.json.error ? `: ${r.json.error.message}` : ''}`);
  const body = (res.content && res.content[0] && res.content[0].text) || '';
  if (res.isError) throw new Error(body.replace(/^Error:\s*/, '').slice(0, 400));
  try { return JSON.parse(body); } catch (_) { throw new Error('the blog sent an unreadable answer'); }
}
const blogReady = async (tenantId = null) => (await isTenantScope(tenantId)) ? true : !!open((await raw()).blog.token);

// ---------------- Blog: per-assistant keys (owner 6.80) ----------------
// The blog app's own env MCP_TOKEN (Claude's key, sealed above as blog.token)
// is untouched and the blog accepts it directly. Extra assistant keys live
// hashed in blog_keys; the blog verifies a presented key through
// verifyBlogKey below, authenticating itself with that same env token.
const BLOG_CLIENT_TYPES = ['muse', 'claude', 'chatgpt', 'custom'];
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const presentBlogKey = (r) => ({ id: Number(r.id), name: r.name, client_type: r.client_type,
  created_at: r.created_at, last_used_at: r.last_used_at, expires_at: r.expires_at, revoked_at: r.revoked_at,
  // Value reveal/edit like Claude's row (owner, 2026-12-18): only whether a
  // sealed value exists and its last 4 ever reach the UI, never the value.
  value: describe(r.sealed_value),
  active: !r.revoked_at && !(r.expires_at && new Date(r.expires_at) < new Date()) });
const BLOG_KEY_COLS = 'id, name, client_type, sealed_value, created_at, last_used_at, expires_at, revoked_at';
async function blogKeys(actor) {
  requirePerm(actor, 'content.manage');
  if (actor.tenant_id) return { client_types: BLOG_CLIENT_TYPES, items: [] };
  const { rows } = await query(`SELECT ${BLOG_KEY_COLS} FROM blog_keys ORDER BY created_at DESC LIMIT 100`);
  return { client_types: BLOG_CLIENT_TYPES, items: rows.map(presentBlogKey) };
}
async function createBlogKey(actor, { name, client_type = 'custom', expires_days = null } = {}) {
  requirePerm(actor, 'content.manage');
  if (actor.tenant_id) throw bad('your blog is inside your panel; blog keys belong to the platform blog only', 'platform_only');
  if (actor.type !== 'user') throw new HttpError(403, 'blog keys are created by a signed-in person in the panel only', 'forbidden');
  const rawType = String(client_type || 'custom').trim().toLowerCase();
  const clientType = rawType === 'fares' ? 'muse' : rawType; // legacy name
  if (!BLOG_CLIENT_TYPES.includes(clientType)) throw bad(`client_type must be one of ${BLOG_CLIENT_TYPES.join(', ')}`);
  let expiresAt = null;
  if (expires_days !== null && expires_days !== undefined && expires_days !== '') {
    const days = Number(expires_days);
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw bad('expires_days must be 1 to 3650, or empty for no expiry');
    expiresAt = new Date(Date.now() + days * 864e5).toISOString();
  }
  const fallback = { muse: 'Muse', claude: 'Claude', chatgpt: 'ChatGPT', custom: 'مساعد مدونة' }[clientType];
  const label = String(name || '').trim().slice(0, 80) || `${fallback} ${new Date().toISOString().slice(0, 10)}`;
  const token = `nxb_${crypto.randomBytes(24).toString('base64url')}`;
  const row = await tx(async (db) => {
    const { rows } = await db.query(`INSERT INTO blog_keys(name, client_type, token_hash, sealed_value, expires_at)
      VALUES ($1,$2,$3,$4,$5) RETURNING ${BLOG_KEY_COLS}`,
      [label, clientType, sha256(token), seal(token), expiresAt]);
    await audit(db, actor, 'blog_key.create', { entityType: 'blog_key', entityId: rows[0].id,
      after: { name: label, client_type: clientType, expires_at: expiresAt } });
    return rows[0];
  });
  return { ...presentBlogKey(row), token, connector_url: `https://blog.orbit.nx.sa/mcp/${token}`,
    note: 'Shown once. Paste connector_url into the assistant MCP connector settings, or send the token as a Bearer header to https://blog.orbit.nx.sa/mcp.' };
}
/** Unified row actions (owner, 2026-12-18): assistant keys get the same
 * اختبار/تعديل as Claude's row. Test checks the stored hash's state without
 * exposing the key; edit changes name/expiry and the key value itself. */
const blogKeyId = (id) => { const n = Number(id); if (!Number.isInteger(n) || n < 1) throw bad('blog key id must be a positive integer'); return n; };
const blogKeyPerson = (actor) => { requirePerm(actor, 'content.manage');
  if (actor.tenant_id) throw new HttpError(404, 'blog key not found', 'not_found');
  if (actor.type !== 'user') throw new HttpError(403, 'blog keys are managed by a signed-in person in the panel only', 'forbidden'); };
async function testBlogKey(actor, id) {
  blogKeyPerson(actor);
  const { rows } = await query(`SELECT ${BLOG_KEY_COLS} FROM blog_keys WHERE id=$1`, [blogKeyId(id)]);
  if (!rows[0]) throw new HttpError(404, 'blog key not found', 'not_found');
  const item = presentBlogKey(rows[0]);
  const status = rows[0].revoked_at ? 'revoked' : item.active ? 'active' : 'expired';
  if (!item.active) return { ok: false, status, error: status === 'revoked' ? 'المفتاح ملغى' : 'المفتاح منتهي', ...item };
  // Real test (owner 2026-12-30): actually call the blog app with this key.
  // The old test only checked the row was active, so it reported success
  // while every real connection was being refused.
  const token = open(rows[0].sealed_value);
  if (!token) return { ok: false, status, error: 'لا قيمة محفوظة لهذا المفتاح بعد: الصق قيمته الحالية مرة واحدة في صف التعديل', ...item };
  try {
    const r = await http(`${at('https://blog.orbit.nx.sa/mcp', 'blog')}`, { method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'blog_status', arguments: {} } }) }, { timeout: 20000 });
    if (r.status === 403 && /1010|cloudflare/i.test(r.text || ''))
      return { ok: false, status, error: 'Cloudflare يحجب طلب الاختبار قبل وصوله المدونة (خطأ 1010)، وليس رفضًا للمفتاح', ...item };
    if (r.status === 403) return { ok: false, status, error: 'المدونة رفضت المفتاح (403): تحقق أن قيمته المحفوظة هي الصادرة نفسها', ...item };
    const res = r.json && r.json.result;
    if (!res || res.isError) return { ok: false, status, error: `المدونة أجابت ${r.status} دون نتيجة صالحة`, ...item };
    await audit({ query }, actor, 'blog_key.test', { entityType: 'blog_key', entityId: item.id, after: { ok: true } });
    return { ok: true, status, ...item };
  } catch (e) {
    return { ok: false, status, error: `تعذر الاتصال بالمدونة: ${e.message}`, ...item };
  }
}
async function updateBlogKey(actor, id, { name, expires_days, token, value } = {}) {
  blogKeyPerson(actor);
  const keyId = blogKeyId(id);
  let label;
  if (name !== undefined) { label = String(name || '').trim().slice(0, 80); if (!label) throw bad('name must not be empty'); }
  let expiresAt; // undefined = keep, null = clear, date = set from now
  if (expires_days !== undefined) {
    if (expires_days === null || expires_days === '') expiresAt = null;
    else { const days = Number(expires_days);
      if (!Number.isInteger(days) || days < 1 || days > 3650) throw bad('expires_days must be 1 to 3650, or empty for no expiry');
      expiresAt = new Date(Date.now() + days * 864e5).toISOString(); }
  }
  // Value edit like Claude's row: paste the key alone or its connector URL.
  // Pasting the current value only stores it sealed (keys issued before
  // sealed storage); a different value replaces the key — the blog then
  // accepts the new one and rejects the old (60 s verification cache aside).
  let newValue;
  const pasted = token !== undefined ? token : value;
  if (pasted !== undefined && String(pasted).trim() !== '') {
    newValue = String(pasted).trim().replace(/^https:\/\/blog\.(orbit\.)?nx\.sa\/mcp\//, '').replace(/\/$/, '');
    try { newValue = decodeURIComponent(newValue); } catch (_) { /* keep as pasted */ }
    if (!/^nxb_[A-Za-z0-9_-]{16,200}$/.test(newValue))
      throw bad('paste the blog key (nxb_…) or its https://blog.orbit.nx.sa/mcp/… connector link');
  }
  return tx(async (db) => {
    const { rows: before } = await db.query(`SELECT ${BLOG_KEY_COLS}, token_hash FROM blog_keys WHERE id=$1 FOR UPDATE`, [keyId]);
    if (!before[0]) throw new HttpError(404, 'blog key not found', 'not_found');
    let hash = before[0].token_hash; let sealed = before[0].sealed_value; let valueChange = null;
    if (newValue) {
      if (sha256(newValue) === before[0].token_hash) { sealed = seal(newValue); valueChange = 'stored'; }
      else { hash = sha256(newValue); sealed = seal(newValue); valueChange = 'replaced'; }
    }
    let rows;
    try {
      ({ rows } = await db.query(`UPDATE blog_keys SET name=$2, expires_at=$3, token_hash=$4, sealed_value=$5 WHERE id=$1
        RETURNING ${BLOG_KEY_COLS}`,
        [keyId, label === undefined ? before[0].name : label, expiresAt === undefined ? before[0].expires_at : expiresAt, hash, sealed]));
    } catch (e) {
      if (e && e.code === '23505') throw bad('that key value already belongs to another blog key');
      throw e;
    }
    await audit(db, actor, 'blog_key.update', { entityType: 'blog_key', entityId: keyId,
      before: { name: before[0].name, expires_at: before[0].expires_at },
      after: { name: rows[0].name, expires_at: rows[0].expires_at, ...(valueChange ? { value: valueChange } : {}) } });
    return presentBlogKey(rows[0]);
  });
}
/** Reveal a blog key value (owner, 2026-12-18), mirroring secret-reveal:
 * signed-in person, content.manage, password re-entry, audited, rate
 * limited by the route, value returned once and never cached by the page. */
async function revealBlogKey(actor, id, { password } = {}) {
  blogKeyPerson(actor);
  const keyId = blogKeyId(id);
  const u = (await query(`SELECT password_hash FROM users WHERE id=$1 AND status='active'`, [actor.userId])).rows[0];
  if (!u || !(await verifyPassword(String(password || ''), u.password_hash))) {
    await audit({ query }, actor, 'blog_key.reveal_denied', { entityType: 'blog_key', entityId: keyId });
    throw bad('password is wrong');
  }
  const { rows } = await query(`SELECT sealed_value FROM blog_keys WHERE id=$1`, [keyId]);
  if (!rows[0]) throw new HttpError(404, 'blog key not found', 'not_found');
  const revealed = open(rows[0].sealed_value);
  if (!revealed) throw new HttpError(404, 'no saved value for this key yet: paste its current value once in the edit row to store it sealed', 'not_found');
  await audit({ query }, actor, 'blog_key.reveal', { entityType: 'blog_key', entityId: keyId });
  return { id: keyId, value: revealed };
}
async function revokeBlogKey(actor, id) {
  requirePerm(actor, 'content.manage');
  if (actor.type !== 'user') throw new HttpError(403, 'blog keys are revoked by a signed-in person in /admin only', 'forbidden');
  const keyId = Number(id);
  if (!Number.isInteger(keyId) || keyId < 1) throw bad('blog key id must be a positive integer');
  return tx(async (db) => {
    const { rows } = await db.query(`UPDATE blog_keys SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL
      RETURNING ${BLOG_KEY_COLS}`, [keyId]);
    if (!rows[0]) throw new HttpError(404, 'blog key not found or already revoked', 'not_found');
    await audit(db, actor, 'blog_key.revoke', { entityType: 'blog_key', entityId: keyId,
      after: { name: rows[0].name, client_type: rows[0].client_type } });
    return presentBlogKey(rows[0]);
  });
}
/** The blog app verifies an assistant key; it proves itself with its env token. */
async function verifyBlogKey(callerToken, presented) {
  const mine = open((await raw()).blog.token);
  const equal = (a, b) => !!a && !!b && crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
  if (!equal(mine, callerToken)) throw new HttpError(403, 'Forbidden', 'forbidden');
  const token = String(presented || '').trim();
  if (!/^nxb_[A-Za-z0-9_-]{16,200}$/.test(token)) return { ok: false };
  const { rows } = await query(`UPDATE blog_keys SET last_used_at=now() WHERE token_hash=$1
      AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
    RETURNING id, name, client_type`, [sha256(token)]);
  if (!rows[0]) return { ok: false };
  return { ok: true, id: Number(rows[0].id), name: rows[0].name, client_type: rows[0].client_type };
}

// ---------------- Buffer: GraphQL and the upload service ----------------
async function bufferKey(tenantId = null) { const k = open((await raw({ query }, tenantId)).buffer.api_key); if (!k) { const e = new Error('the Buffer key is not set'); e.config = true; throw e; } return k; }
/** Per-account Buffer call budget (free plan: 3,000 calls/30 days; we guard
 *  at the tenant's limit, default 2,400) + 12h circuit breaker after a 429.
 *  Auto-sync pauses; publishing may probe once an hour (engine), and a
 *  person pressing sync/test probes manually. Counts every API call. */
async function bufferGuard(tenantId, { probe = false } = {}) {
  if (!(await isTenantScope(tenantId))) return;
  const r = await tx(async (db) => {
    await SC.ensureTenantContent(db, tenantId);
    const row = (await db.query('SELECT * FROM tenant_content_connections WHERE tenant_id=$1 FOR UPDATE', [tenantId])).rows[0];
    const now = new Date();
    let start = row.buffer_calls_window_start ? new Date(row.buffer_calls_window_start) : null;
    let count = row.buffer_calls_count || 0;
    if (!start || now - start > 30 * 864e5) { start = now; count = 0; }
    if (row.buffer_paused_until && new Date(row.buffer_paused_until) > now && !probe) {
      const e = new Error('Buffer is paused after a rate limit (429); auto-sync resumes later');
      e.retry = true; e.rateLimited = true; e.pausedUntil = row.buffer_paused_until; throw e;
    }
    if (count >= (row.buffer_budget_limit || 2400)) {
      const e = new Error('Buffer call budget for this account is exhausted for the 30-day window');
      e.retry = true; e.budget = true; throw e;
    }
    await db.query(`UPDATE tenant_content_connections
      SET buffer_calls_window_start=$2, buffer_calls_count=$3, updated_at=now() WHERE tenant_id=$1`,
      [tenantId, start, count + 1]);
    return true;
  });
  return r;
}
async function bufferRateLimited(tenantId) {
  if (!(await isTenantScope(tenantId))) return;
  await query(`UPDATE tenant_content_connections
    SET buffer_paused_until=now() + interval '12 hours', updated_at=now() WHERE tenant_id=$1`,
    [tenantId]).catch(() => {});
}
async function gql(q, variables, key, tenantId = null, opts = {}) {
  await bufferGuard(tenantId, opts);
  const r = await http(at('https://api.buffer.com', 'buffer'), { method: 'POST', headers: { authorization: `Bearer ${key || await bufferKey(tenantId)}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: q, variables }) });
  if (r.status === 401 || r.status === 403) throw new Error('Buffer refused the key');
  if (r.status === 429) { await bufferRateLimited(tenantId); const e = new Error('Buffer request limit reached'); e.retry = true; e.rateLimited = true; throw e; }
  if (r.status >= 500) { const e = new Error(`Buffer answered ${r.status}`); e.ambiguous = true; throw e; }
  if (!r.json || (r.json.errors && r.json.errors.length)) throw new Error(`Buffer: ${(r.json && r.json.errors[0].message) || `answered ${r.status}`}`.slice(0, 400));
  return r.json.data;
}
async function bufferAccount(key, tenantId = null, opts = {}) {
  const orgs = (await gql('query{account{organizations{id name}}}', {}, key, tenantId, opts)).account.organizations || [];
  const out = [];
  for (const o of orgs) {
    const ch = (await gql('query($o:OrganizationId!){channels(input:{organizationId:$o}){id name displayName service isDisconnected}}', { o: o.id }, key, tenantId, opts)).channels || [];
    out.push({ id: o.id, name: o.name, channels: ch.map(c => ({ id: c.id, name: c.displayName || c.name, service: c.service, disconnected: !!c.isDisconnected })) });
  }
  return out;
}
const enabledChannels = async (tenantId = null) => ((await raw({ query }, tenantId)).buffer.channels || []).filter(c => c.enabled && !c.disconnected);

async function listPosts({ status, since }, tenantId = null, opts = {}) {
  const b = (await raw({ query }, tenantId)).buffer; const out = []; let after = null;
  const ids = (b.channels || []).filter(c => c.enabled).map(c => c.id);
  if (!ids.length) return out;
  // Assets carry the media URLs so imported posts show their image/video in the Hub.
  // If Buffer's schema ever rejects the field, retry once without it: sync must not break.
  let fields = 'id text status dueAt sentAt channelId externalLink error{message} assets{id url mimeType thumbnailUrl altText}';
  for (let i = 0; i < 6; i++) {
    let d;
    try {
      d = await gql(`query($first:Int,$after:String,$input:PostsInput!){posts(first:$first,after:$after,input:$input){edges{node{${fields}}}pageInfo{hasNextPage endCursor}}}`,
        { first: 100, after, input: { organizationId: b.organization_id, filter: { status, channelIds: ids, ...(since ? { dueAt: { start: since.toISOString() } } : {}) } } }, null, tenantId, opts);
    } catch (e) {
      if (!fields.includes('assets') || !/asset|field|Cannot query/i.test(e.message)) throw e;
      fields = fields.replace(/ assets\{[^}]*\}/, ''); i--; continue;
    }
    out.push(...d.posts.edges.map(e => e.node));
    if (!d.posts.pageInfo.hasNextPage) break;
    after = d.posts.pageInfo.endCursor;
  }
  return out;
}
// Copy a public file to Buffer. → { id, status: ready | processing | failed }
async function uploadByUrl(url, name, tenantId = null, opts = {}) {
  const b = (await raw({ query }, tenantId)).buffer;
  await bufferGuard(tenantId, opts);
  const r = await http(at('https://uploads.buffer.com/uploads/url', 'buffer-upload'), { method: 'POST', headers: { authorization: `Bearer ${await bufferKey(tenantId)}`, 'content-type': 'application/json', prefer: 'wait=30' },
    body: JSON.stringify({ url, metadata: { name, organizationId: b.organization_id } }) }, { timeout: 45000 });
  if ((r.status === 200 || r.status === 202) && r.json && r.json.id) return { id: r.json.id, status: r.json.status || 'ready' };
  if (r.status === 429) await bufferRateLimited(tenantId);
  const e = new Error(`Buffer could not take the file ${name} (${r.status})`); e.retry = r.status === 429 || r.status >= 500; e.rateLimited = r.status === 429; throw e;
}
async function assetStatus(ids, tenantId = null, opts = {}) {
  const b = (await raw({ query }, tenantId)).buffer;
  const d = await gql('query($i:AssetsInput!){assets(input:$i){edges{node{id status}}}}', { i: { organizationId: b.organization_id, ids } }, null, tenantId, opts);
  return new Map(d.assets.edges.map(e => [e.node.id, e.node.status]));
}
const RESULT = '__typename ... on PostActionSuccess{post{id status dueAt}} ... on MutationError{message}';
async function mutate(name, type, input, tenantId = null, opts = {}) {
  const d = (await gql(`mutation($input:${type}!){${name}(input:$input){${RESULT}}}`, { input }, null, tenantId, opts))[name];
  if (!d.post) throw new Error(`Buffer: ${d.message || 'the post was refused'}`);
  return d.post;
}
const createPost = (input, tenantId = null, opts = {}) => mutate('createPost', 'CreatePostInput', input, tenantId, opts);
const editPost = (input, tenantId = null, opts = {}) => mutate('editPost', 'EditPostInput', input, tenantId, opts);
async function deletePost(id, tenantId = null, opts = {}) {
  const d = (await gql('mutation($input:DeletePostInput!){deletePost(input:$input){__typename ... on DeletePostSuccess{id} ... on MutationError{message}}}', { input: { id } }, null, tenantId, opts)).deletePost;
  if (!d.id) throw new Error(`Buffer: ${d.message || 'the post was not deleted'}`);
}

// ---------------- settings ----------------
function present(c) {
  return { worker: { token_id: workerTokenId(c), poll_times: pollTimes(c), standby_times: standbyTimes(c) },
    claude: { url: c.claude.url || '', token: describe(c.claude.token), linked: linked(c), poll_times: pollTimes(c) }, blog: { token: describe(c.blog.token), checked_at: c.blog.checked_at || null },
    buffer: { api_key: describe(c.buffer.api_key), organization_id: c.buffer.organization_id || null, organization: c.buffer.organization || null, organizations: c.buffer.organizations || [],
      channels: c.buffer.channels || [], queue_limit: c.buffer.queue_limit || 10, checked_at: c.buffer.checked_at || null,
      ...(c.tenant_id ? { sync_times: c.buffer.sync_times || SYNC_TIMES, last_sync_at: c.buffer.last_sync_at || null,
        sync_error: c.buffer.sync_error || null, budget: c.buffer.budget || null } : {}) },
    ...(c.tenant_id ? { media_policy: c.media_policy } : {}) };
}
async function get(actor) { requirePerm(actor, 'content.manage');
  const tid = await SC.scopeOf(actor); const c = await raw({ query }, tid);
  return { ...present(c), instant_starts: (await instantStarts(actor)).items, pass_registry: await passRegistry(c, tid) }; }

/** Tenant connections save: same request/response shape as the platform,
 *  stored on the tenant row. Claude start link and blog key are platform
 *  infrastructure (the tenant blog is local, its executor passes on
 *  schedule); sending real values for them is refused, empty is ignored. */
async function saveTenant(actor, tid, b = {}) {
  if (b.claude && (b.claude.url || b.claude.token))
    throw bad('the Claude start link is platform infrastructure; your executor claims work at its pass times');
  if (b.blog && b.blog.token)
    throw bad('your blog is inside your panel; no blog key is needed');
  const cur = await raw({ query }, tid);
  const next = JSON.parse(JSON.stringify(cur)); const changed = [];
  next.worker = next.worker || {}; next.buffer = next.buffer || {};
  if (b.worker) {
    if (b.worker.token_id !== undefined) {
      const id = b.worker.token_id === null || b.worker.token_id === '' ? null : Number(b.worker.token_id);
      if (id !== null && (!Number.isInteger(id) || id < 1)) throw bad('worker.token_id must be a connector key id or empty');
      if (id !== null) {
        const info = await workerInfo({ ...next, worker: { ...next.worker, token_id: id } }, tid);
        if (!info.eligible) throw bad('the scheduled worker must be one of your active assistant keys with content.write scope');
      }
      next.worker.token_id = id; changed.push('worker.token_id');
    }
    if (b.worker.poll_times !== undefined) { next.worker.poll_times = validTimes(b.worker.poll_times, 'poll_times'); changed.push('worker.poll_times'); }
    if (b.worker.standby_times !== undefined) { next.worker.standby_times = validTimes(b.worker.standby_times, 'standby_times'); changed.push('worker.standby_times'); }
  }
  if (b.buffer) {
    if (b.buffer.clear) { next.buffer = { queue_limit: next.buffer.queue_limit || 10, sync_times: next.buffer.sync_times || SYNC_TIMES }; changed.push('buffer.clear'); }
    else {
      let key = null;
      if (b.buffer.api_key) { key = String(b.buffer.api_key).trim(); if (key.length < 16 || /\s/.test(key)) throw bad('the Buffer key looks incomplete'); next.buffer.api_key = seal(key); changed.push('buffer.api_key'); }
      if (key || b.buffer.refresh || b.buffer.organization_id) {
        let orgs; try { orgs = await bufferAccount(key || open(next.buffer.api_key), tid, { probe: true }); } catch (e) { throw bad(e.message); }
        const want = b.buffer.organization_id || next.buffer.organization_id;
        const org = orgs.find(o => o.id === want) || orgs[0];
        if (!org) throw bad('this Buffer account has no organization');
        const was = new Map((next.buffer.channels || []).map(c => [c.id, c]));
        Object.assign(next.buffer, { organization_id: org.id, organization: org.name,
          organizations: orgs.map(o => ({ id: o.id, name: o.name })), checked_at: new Date().toISOString(),
          channels: org.channels.filter(c => CHANNELS.includes(c.service))
            .map(c => ({ ...c, enabled: was.has(c.id) ? !!was.get(c.id).enabled : ['twitter', 'instagram', 'tiktok'].includes(c.service) })) });
        changed.push('buffer.account');
      }
      if (Array.isArray(b.buffer.enabled)) {
        const on = new Set(b.buffer.enabled.map(String)); const seen = new Set();
        for (const c of next.buffer.channels || []) { c.enabled = on.has(c.id);
          if (c.enabled) { if (seen.has(c.service)) throw bad(`choose one ${c.service} account`); seen.add(c.service); } }
        changed.push('buffer.channels');
      }
      if (b.buffer.queue_limit !== undefined) { const n = Number(b.buffer.queue_limit);
        if (!Number.isInteger(n) || n < 1 || n > 2000) throw bad('queue_limit must be 1 to 2000');
        next.buffer.queue_limit = n; changed.push('buffer.queue_limit'); }
      if (b.buffer.sync_times !== undefined) { next.buffer.sync_times = validTimes(b.buffer.sync_times, 'sync_times'); changed.push('buffer.sync_times'); }
      if (b.buffer.budget_limit !== undefined) { const n = Number(b.buffer.budget_limit);
        if (!Number.isInteger(n) || n < 1 || n > 100000) throw bad('budget_limit must be 1 to 100000');
        next.buffer.budget = { ...(next.buffer.budget || {}), limit: n }; changed.push('buffer.budget_limit'); }
    }
  }
  let mediaPolicy = cur.media_policy;
  if (b.media_policy) {
    const int = (k, lo, hi) => { const n = Number(b.media_policy[k]);
      if (!Number.isInteger(n) || n < lo || n > hi) throw bad(`media_policy.${k} must be ${lo} to ${hi}`); return n; };
    mediaPolicy = { ...mediaPolicy,
      ...(b.media_policy.auto_delete_days !== undefined ? { auto_delete_days: int('auto_delete_days', 1, 365) } : {}),
      ...(b.media_policy.notice_days !== undefined ? { notice_days: int('notice_days', 0, 60) } : {}),
      ...(b.media_policy.grace_hours !== undefined ? { grace_hours: int('grace_hours', 0, 720) } : {}) };
    changed.push('media_policy');
  }
  if (!changed.length) return present(cur);
  const previousId = workerTokenId(cur); const currentId = workerTokenId(next);
  await tx(async (db) => {
    await SC.ensureTenantContent(db, tid);
    await db.query(`UPDATE tenant_content_connections SET
        assigned_tenant_token_id=$2, poll_times=$3, standby_times=$4,
        buffer_api_key_sealed=$5, buffer_organization_id=$6, buffer_organization=$7,
        buffer_organizations=$8, buffer_channels=$9, buffer_queue_limit=$10,
        buffer_checked_at=$11, buffer_sync_times=$12,
        buffer_budget_limit=COALESCE($13, buffer_budget_limit),
        media_auto_delete_days=$14, media_notice_days=$15, media_grace_hours=$16,
        updated_at=now() WHERE tenant_id=$1`,
      [tid, next.worker.token_id || null, JSON.stringify(next.worker.poll_times || POLL_TIMES),
       JSON.stringify(next.worker.standby_times || STANDBY_TIMES),
       next.buffer.api_key || null, next.buffer.organization_id || null,
       next.buffer.organization || null, JSON.stringify(next.buffer.organizations || []),
       JSON.stringify(next.buffer.channels || []), next.buffer.queue_limit || 10,
       next.buffer.checked_at || null, JSON.stringify(next.buffer.sync_times || SYNC_TIMES),
       next.buffer.budget && next.buffer.budget.limit ? next.buffer.budget.limit : null,
       mediaPolicy.auto_delete_days, mediaPolicy.notice_days, mediaPolicy.grace_hours]);
    await audit(db, actor, 'settings.content_connections',
      { entityType: 'settings', entityId: 'content_connections', after: { changed } });
    if (previousId !== currentId && previousId)
      await db.query(`UPDATE saas_tenant_api_tokens SET pending_order=$2, order_issued_at=now(),
        order_acknowledged_at=NULL WHERE id=$1 AND tenant_id=$3`,
        [previousId, currentId ? 'stop' : null, tid]);
    if (previousId !== currentId && currentId)
      await db.query(`UPDATE saas_tenant_api_tokens SET pending_order='start', order_issued_at=now(),
        order_acknowledged_at=NULL WHERE id=$1 AND tenant_id=$2`, [currentId, tid]);
  });
  const saved = await raw({ query }, tid);
  if (previousId === currentId) return present(saved);
  const registry = await passRegistry(saved, tid);
  const nameOf = (id) => (registry.find(e => e.connection_id === id) || {}).name || null;
  const resume = !currentId
    ? 'أُلغي تثبيت المنفّذ: أي مساعد مؤهل من مساعديك يستلم العمل عند مروره القادم.'
    : `صدر أمر تفعيل صريح إلى «${nameOf(currentId)}» ويصله عند فحصه القادم فيعود تلقائياً وفق مواعيده المعتادة المخزنة.${previousId ? ` وصدر أمر إيقاف للمساعد السابق «${nameOf(previousId)}» يصله عند فحصه القادم.` : ''}`;
  let fired = false; let stopFired = false; let fireError = null;
  if (currentId) { try { await fireExecutor({ connection_id: currentId },
      'Executor change: you are now the pinned executor. Platform order: START. Call get_executor_status, then claim_content_run and follow its steps. If nothing waits, stop.', tid);
      fired = true; } catch (e) { if (!e.config) fireError = e.message; } }
  if (previousId && currentId) { try { await fireExecutor({ connection_id: previousId },
      'Executor change: you are no longer the pinned executor. Platform order: STOP. Call get_executor_status to acknowledge, disable your scheduled pass task immediately, and do not pass again until a START order.', tid);
      stopFired = true; } catch (_) { /* order waits for its next check-in */ } }
  const change = { changed: true, previous_id: previousId, current_id: currentId,
    previous_name: nameOf(previousId), current_name: nameOf(currentId),
    fired, stop_fired: stopFired,
    orders: { previous: previousId && currentId ? 'stop' : null, current: currentId ? 'start' : null },
    fire_error: fireError, resume };
  await tx(async (db) => {
    await audit(db, actor, 'executor.change', { entityType: 'settings', entityId: 'content_connections',
      before: { token_id: previousId, name: change.previous_name },
      after: { token_id: currentId, name: change.current_name } });
    const { emit } = require('../../core/events');
    await emit(db, 'executor.changed', { aggregateType: 'settings', aggregateId: 'content_connections',
      payload: { tenant_id: tid, executor_change: change },
      idempotencyKey: `executor.changed:t${tid}:${previousId || 0}:${currentId || 0}:${Date.now()}` });
  });
  return { ...present(saved), executor_change: change };
}

async function save(actor, b = {}) {
  requirePerm(actor, 'content.manage');
  if (actor.type !== 'user') throw new HttpError(403, 'connections are edited by a signed-in person in /admin only', 'forbidden');
  const tid = await SC.scopeOf(actor);
  if (await isTenantScope(tid)) {
    const saved = await saveTenant(actor, tid, b);
    return { ...(await get(actor)), ...(saved.executor_change ? { executor_change: saved.executor_change } : {}) };
  }
  const cur = await raw(); const next = JSON.parse(JSON.stringify(cur)); const changed = [];
  next.worker = next.worker || {};
  if (b.worker) {
    if (b.worker.token_id !== undefined) {
      const id = b.worker.token_id === null || b.worker.token_id === '' ? null : Number(b.worker.token_id);
      if (id !== null && (!Number.isInteger(id) || id < 1)) throw bad('worker.token_id must be a connector key id or empty');
      if (id !== null) {
        const info = await workerInfo({ ...next, worker: { ...next.worker, token_id: id } });
        if (!info.eligible) throw bad('the scheduled worker must be an active MCP key with content.write permission');
      }
      next.worker.token_id = id; changed.push('worker.token_id');
    }
    if (b.worker.poll_times !== undefined) { const a = validTimes(b.worker.poll_times, 'poll_times'); next.worker.poll_times = a; next.claude.poll_times = a; changed.push('worker.poll_times'); }
    if (b.worker.standby_times !== undefined) { next.worker.standby_times = validTimes(b.worker.standby_times, 'standby_times'); changed.push('worker.standby_times'); }
  }
  if (b.claude) {
    if (b.claude.url !== undefined) { const u = String(b.claude.url || '').trim(); if (u && !FIRE_URL.test(u)) throw bad('the link must look like https://api.anthropic.com/v1/claude_code/routines/trig_.../fire'); next.claude.url = u || null; changed.push('claude.url'); }
    if (b.claude.token) { const t = String(b.claude.token).trim(); if (!/^sk-ant-[A-Za-z0-9_-]{16,400}$/.test(t)) throw bad('the Claude token should start with sk-ant-'); next.claude.token = seal(t); changed.push('claude.token'); }
    if (b.claude.poll_times !== undefined) { const a = validTimes(b.claude.poll_times, 'poll_times'); next.claude.poll_times = a; next.worker.poll_times = a; changed.push('claude.poll_times'); }
    if (b.claude.clear) { next.claude = { poll_times: next.claude.poll_times }; changed.push('claude.clear'); }
  }
  if (b.blog) {
    if (b.blog.clear) { next.blog = {}; changed.push('blog.clear'); } else if (b.blog.token) {
      const t = String(b.blog.token).trim().replace(/^https:\/\/blog\.(orbit\.)?nx\.sa\/mcp\//, '').replace(/\/$/, '');
      if (!/^[A-Za-z0-9_\-.~%]{12,200}$/.test(t)) throw bad('paste the blog connector link or its key');
      next.blog = { token: seal(decodeURIComponent(t)) }; changed.push('blog.token');
    }
  }
  if (b.buffer) {
    if (b.buffer.clear) { next.buffer = {}; changed.push('buffer.clear'); } else {
      let key = null;
      if (b.buffer.api_key) { key = String(b.buffer.api_key).trim(); if (key.length < 16 || /\s/.test(key)) throw bad('the Buffer key looks incomplete'); next.buffer.api_key = seal(key); changed.push('buffer.api_key'); }
      if (key || b.buffer.refresh || b.buffer.organization_id) {
        let orgs; try { orgs = await bufferAccount(key || open(next.buffer.api_key)); } catch (e) { throw bad(e.message); }
        const want = b.buffer.organization_id || next.buffer.organization_id; const org = orgs.find(o => o.id === want) || orgs[0];
        if (!org) throw bad('this Buffer account has no organization');
        const was = new Map((next.buffer.channels || []).map(c => [c.id, c]));
        // New channels start enabled only for the three NX social accounts; never Google Business.
        Object.assign(next.buffer, { organization_id: org.id, organization: org.name, organizations: orgs.map(o => ({ id: o.id, name: o.name })), checked_at: new Date().toISOString(),
          channels: org.channels.filter(c => CHANNELS.includes(c.service)).map(c => ({ ...c, enabled: was.has(c.id) ? !!was.get(c.id).enabled : ['twitter', 'instagram', 'tiktok'].includes(c.service) })) });
        changed.push('buffer.account');
      }
      if (Array.isArray(b.buffer.enabled)) {
        const on = new Set(b.buffer.enabled.map(String)); const seen = new Set();
        for (const c of next.buffer.channels || []) { c.enabled = on.has(c.id); if (c.enabled) { if (seen.has(c.service)) throw bad(`choose one ${c.service} account`); seen.add(c.service); } }
        changed.push('buffer.channels');
      }
      if (b.buffer.queue_limit !== undefined) { const n = Number(b.buffer.queue_limit); if (!Number.isInteger(n) || n < 1 || n > 2000) throw bad('queue_limit must be 1 to 2000'); next.buffer.queue_limit = n; changed.push('buffer.queue_limit'); }
    }
  }
  if (!changed.length) return present(cur);
  const previousId = workerTokenId(cur); const currentId = workerTokenId(next);
  await tx(async (db) => {
    await putSetting(db, 'content_connections', next);
    await audit(db, actor, 'settings.content_connections', { entityType: 'settings', entityId: 'content_connections', after: { changed } });
    // Explicit platform orders (owner 6.89), issued with the change itself:
    // previous executor STOP, new executor START on its stored schedule.
    // Unpinning clears the previous order: any eligible connection may pass.
    if (previousId !== currentId && previousId)
      await db.query(`UPDATE api_tokens SET pending_order=$2, order_issued_at=now(), order_acknowledged_at=NULL WHERE id=$1`,
        [previousId, currentId ? 'stop' : null]);
    if (previousId !== currentId && currentId)
      await db.query(`UPDATE api_tokens SET pending_order='start', order_issued_at=now(), order_acknowledged_at=NULL WHERE id=$1`, [currentId]);
  });
  if (previousId === currentId) return present(next);
  // Executor switch (owner 6.89): the previous assistant drops to cheap
  // standby checks on its own at its next pass; the new executor starts now
  // when it has an instant-start link, otherwise it resumes by itself at its
  // next standby check, or at once if the owner re-enables its pass task.
  const registry = await passRegistry(next);
  const nameOf = (id) => (registry.find(e => e.connection_id === id) || {}).name || null;
  let fired = false; let stopFired = false; let fireError = null;
  // Instant-linked assistants receive their order immediately through the
  // trigger link; scheduled assistants receive it at their next check-in.
  const fireOrder = async (id, text, ownLinkOnly = false) => {
    // STOP goes only through the previous assistant's own link: the legacy
    // Claude link may serve the new executor, and contradictory orders must
    // never land in the same routine. Otherwise it arrives at next check-in.
    if (ownLinkOnly && !(registry.find(e => e.connection_id === id) || {}).instant_linked) return false;
    const executor = await resolveExecutor(id, next).catch(() => null);
    if (!executor || !executor.immediate) return false;
    await fireExecutor(executor, text); return true;
  };
  if (currentId) {
    try {
      fired = await fireOrder(currentId, 'NX executor reactivated: you are now the pinned executor. Platform order: START. أنت الآن مفعّل، عالج مرورك وفق مواعيدك المعتادة المخزنة. Re-enable your scheduled pass task if you disabled it. Call get_executor_status, then claim_content_run and follow its steps. If nothing waits, stop.');
    } catch (e) { fireError = e.message.slice(0, 300); }
  }
  if (previousId && currentId) {
    try {
      stopFired = await fireOrder(previousId, 'NX executor change: you are no longer the pinned executor. Platform order: STOP. أنت موقّف، لا تكرر المرور حتى يتم تفعيلك. Call get_executor_status to acknowledge, disable your scheduled pass task immediately, and do not pass again until a START order.', true);
    } catch (e) { fireError = fireError || e.message.slice(0, 300); }
  }
  const entry = registry.find(e => e.connection_id === currentId);
  const stopNote = previousId && currentId
    ? ` صدر أمر إيقاف صريح للمساعد السابق «${nameOf(previousId)}»${stopFired ? ' ووصل إليه فوراً عبر رابط تشغيله' : ' ويصله عند فحصه القادم'}، فيوقف مهمة مروره في حسابه ولا يكرر المرور حتى يتم تفعيله.`
    : '';
  const resume = !currentId
    ? 'أُلغي تثبيت المنفّذ: أي اتصال مؤهل يستلم العمل عند مروره القادم، ولا حاجة إلى تغيير أي مهمة مجدولة.'
    : fired
      ? `صدر أمر تفعيل صريح إلى «${nameOf(currentId)}» ووصل إليه الآن عبر رابط التشغيل الفوري، فيعالج مروره وفق مواعيده المعتادة المخزنة ويستلم أي عمل منتظر.${stopNote}`
      : `صدر أمر تفعيل صريح إلى «${nameOf(currentId)}» ويصله عند فحصه القادم (مواعيد الاحتياط: ${(entry ? entry.standby_times : standbyTimes(next)).join('، ')} بتوقيت الرياض) فيعود تلقائياً وفق مواعيده المعتادة المخزنة، أو فعّل مهمة مروره المجدولة في حسابه الآن خطوة واحدة ليبدأ فوراً.${stopNote}`;
  const change = { changed: true, previous_id: previousId, current_id: currentId,
    previous_name: nameOf(previousId), current_name: nameOf(currentId), fired, stop_fired: stopFired,
    orders: { previous: previousId && currentId ? 'stop' : null, current: currentId ? 'start' : null },
    fire_error: fireError, resume };
  await tx(async (db) => {
    await audit(db, actor, 'executor.change', { entityType: 'settings', entityId: 'content_connections',
      before: { token_id: previousId, name: change.previous_name },
      after: { token_id: currentId, name: change.current_name, fired, fire_error: fireError } });
    const { emit } = require('../../core/events');
    await emit(db, 'executor.changed', { aggregateType: 'settings', aggregateId: 'content_connections',
      payload: { executor_change: change }, idempotencyKey: `executor.changed:${previousId || 0}:${currentId || 0}:${Date.now()}` });
  });
  return { ...present(next), executor_change: change };
}
async function test(actor, what) {
  requirePerm(actor, 'content.manage');
  const tid = await SC.scopeOf(actor);
  try {
    if (what === 'blog') {
      if (await isTenantScope(tid)) {
        const r = (await query(`SELECT count(*) FILTER (WHERE status='published')::int AS live,
            count(*) FILTER (WHERE status='scheduled')::int AS scheduled
          FROM content_items WHERE tenant_id=$1 AND kind='article'`, [tid])).rows[0];
        return { ok: true, live: r.live, scheduled: r.scheduled };
      }
      const s = await blog('blog_status'); return { ok: true, live: s.lastBuild && s.lastBuild.live, scheduled: s.lastBuild && s.lastBuild.scheduled };
    }
    if (what === 'buffer') { const o = await bufferAccount(await bufferKey(tid), tid, { probe: true });
      return { ok: true, organizations: o.length, channels: o.reduce((n, x) => n + x.channels.length, 0) }; }
  } catch (e) { return { ok: false, error: e.message }; }
  throw bad('what must be blog or buffer');
}

/* Reveal one stored secret after password re-entry (frontend contract:
 * POST /api/app/content/connections/secrets/reveal {id, password}, also
 * POST /api/app/settings/secrets/reveal). Tenant ids: 'buffer' /
 * 'content.buffer.api_key' (own Buffer key), 'content.blog.token'
 * (platform scope only; tenant blog is local, honestly not configured),
 * 'tap.test.secret_key' / 'tap.live.secret_key' (own Tap keys),
 * 'instant:<token_id>' (own instant secret). Anything else is 404.
 * Unconfigured ids answer 404 not_configured, never a fabricated value.
 * The route verifies the tenant user's password before calling this. */
async function revealTenantSecret(actor, id) {
  requirePerm(actor, 'content.manage');
  if (!actor.tenant_id) throw new HttpError(404, 'secret not found', 'not_found');
  const tid = Number(actor.tenant_id);
  const done = async (value, entityType, entityId) => {
    if (!value) throw new HttpError(404, 'this secret is not configured yet', 'not_configured');
    await audit({ query }, actor, 'secret.reveal', { entityType, entityId });
    return { id, value, secret: value };
  };
  if (id === 'buffer' || id === 'content.buffer.api_key') {
    const c = await raw({ query }, tid);
    return done(open(c.buffer.api_key), 'settings', 'content.buffer.api_key');
  }
  if (id === 'content.blog.token') {
    // The tenant blog is local (no external blog token); only the
    // platform scope has one. Honest not-configured for tenants.
    const c = await raw({ query }, tid);
    return done(open(c.blog && c.blog.token), 'settings', 'content.blog.token');
  }
  const tapM = /^tap\.(test|live)\.secret_key$/.exec(String(id || ''));
  if (tapM) {
    const mode = tapM[1];
    if (await SC.isPlatformScope(tid)) {
      const { getSetting } = require('../../core/settings');
      const tap = (await getSetting({ query }, 'tap')) || {};
      return done(open(tap[mode] && tap[mode].secret_key), 'settings', id);
    }
    const row = (await query(
      `SELECT tap_${mode}_secret_sealed AS sealed FROM saas_tenants WHERE id=$1`,
      [tid])).rows[0];
    return done(row && open(row.sealed), 'settings', id);
  }
  const m = /^instant:(\d+)$/.exec(String(id || ''));
  if (m) {
    const t = await instantRow(Number(m[1]), tid);
    return done(open(t.instant_secret), 'api_token', t.id);
  }
  throw new HttpError(404, 'secret not found', 'not_found');
}
module.exports = { revealTenantSecret, POLL_TIMES, STANDBY_TIMES, SYNC_TIMES, PASS_METHODS, bufferGuard, bufferRateLimited, isTenantScope, linked, pollTimes, standbyTimes, validTimes, workerTokenId, workerInfo, eligibleExecutors, resolveExecutor, passRegistry, registerPass, touchCheckin, touchClaim, takeOrder, ORDER_AR, raw, get, save, test, fireClaude, fireExecutor, validateInstantUrl, instantStarts, saveInstantStart, removeInstantStart, testInstantStart, blog, blogReady, BLOG_CLIENT_TYPES, blogKeys, createBlogKey, testBlogKey, updateBlogKey, revealBlogKey, revokeBlogKey, verifyBlogKey, enabledChannels, listPosts, uploadByUrl, assetStatus, createPost, editPost, deletePost, CHANNELS };
