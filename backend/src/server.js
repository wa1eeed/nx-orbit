'use strict';
const app = require('./app');
const config = require('./config');
const { pool } = require('./db/pool');
const { ensureMcpTokenFromEnv, ensureHubAdminFromEnv } = require('./core/users');
const events = require('./core/events');
const landing = require('./modules/landing/service');
const tracking = require('./modules/tracking/service');
const finance = require('./modules/finance/service');
const content = require('./modules/content/engine');
const requests = require('./modules/requests/service');

let server;
let lifecycle;
let healthTimer;
function shutdown(sig) {
  console.log(`[nx-orbit] ${sig} — shutting down`);
  events.stopWorker();
  if (lifecycle) clearInterval(lifecycle);
  if (healthTimer) clearInterval(healthTimer);
  if (server) server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 8000).unref();
}
['SIGINT', 'SIGTERM'].forEach(s => process.on(s, () => shutdown(s)));

(async () => {
  server = app.listen(config.port, () => console.log(`[nx-orbit] listening on :${config.port} (${config.env})`));
  // optional bootstraps from env — after listen, never block boot (6.144)
  try { if (await ensureHubAdminFromEnv()) console.log('[hub-admin] super admin ready'); } catch (e) { console.error('[hub-admin] bootstrap failed:', e.message); }
  try { const demo = await require('./modules/orbit/demo-seed').ensureDemoCatalogue(); if (demo) console.log('[demo-seed]', demo); } catch (e) { console.error('[demo-seed] failed:', e.message); }
  try { if (await ensureMcpTokenFromEnv()) console.log('[mcp] MCP_TOKEN identity ready'); } catch (e) { console.error('[mcp] token bootstrap failed:', e.message); }
  events.startWorker(pool);
    // scheduled publishing and campaign expiry (Spec §21)
  let ticking = false;
  const tick = () => {
    if (ticking) return; // single-flight: a hung job must not pile up ticks and exhaust the pool (6.144)
    ticking = true;
    setTimeout(() => { ticking = false; }, 55e3).unref();
    // NX Orbit: no landing lifecycle runs here; the content engine clock runs per tenant.
    tracking.expireAttributions().then(n => n && console.log('[tracking] expired attributions:', n)).catch(e => console.error('[tracking] expiry', e.message));
    // commission holding periods (§49): approved → payable when the hold ends
    // Content engine clock (2026-12-29 parity): streams stay OFF until their
    // owner enables them, so this resumes scheduling/delivery/sync only for
    // already-enabled sections and already-approved posts, each tenant
    // through its own Buffer. See modules/content/engine.js tick decision.
    content.tick().catch(e => console.error('[content] tick', e.message));
    require('./modules/backup/service').tick().then(r => r.ran && console.log('[backup] scheduled run:', r.status)).catch(e => console.error('[backup] tick', e.message));
    finance.releaseDue().then(n => n && console.log('[finance] commissions now payable:', n)).catch(e => console.error('[finance] release', e.message));
    // follow-up reminder: a request still "new" after one business day (once per request per day)
    requests.remindStale().then(n => n && console.log('[requests] follow-up reminders raised:', n)).catch(e => console.error('[requests] reminder', e.message));
    require('./modules/leads/service').remindStaleLeads().then(n => n && console.log('[leads] stale reminders raised:', n)).catch(e => console.error('[leads] reminder', e.message));
    require('./modules/media/lifecycle').tick().then(r => r.ran && (r.deleted || r.notified) && console.log('[media] orphan cleanup:', r)).catch(e => console.error('[media] orphan tick', e.message));
    requests.purgeExpiredTrash().then(r => (r.requests || r.leads || r.customers) && console.log('[trash] 90-day purge:', r)).catch(e => console.error('[trash] purge', e.message));
    require('./modules/leads/service').remindDueReminders().then(n => n && console.log('[leads] due reminders raised:', n)).catch(e => console.error('[leads] due reminder', e.message));
    // booking reminders (097): WhatsApp on the business's own integration,
    // else existing email + panel notice; status stored honestly.
    require('./modules/orbit/service').processDueBookingReminders()
      .then(rows => rows.length && console.log('[bookings] reminders processed:', rows.length))
      .catch(e => console.error('[bookings] reminder', e.message));
  };
  lifecycle = setInterval(tick, 60e3); lifecycle.unref(); tick();
  // Health self-check (owner 6.84): logs what the platform depends on and sends
  // deduplicated failure notices. Non-blocking; a failed check never stops boot.
  const health = require('./modules/health/service');
  health.bootCheck();
  healthTimer = setInterval(() => health.bootCheck(), 30 * 60e3); healthTimer.unref();
})();
