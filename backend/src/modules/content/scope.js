'use strict';
/* Content scope (2026-12-29 parity): every content query runs inside one
 * tenant. The super-admin panel and the platform MCP are the platform
 * tenant (slug 'orbit'); a subscriber panel/MCP actor carries its own
 * tenant_id. There is no unscoped content query left: an actor without a
 * tenant_id resolves to the platform tenant, never to "all tenants", so a
 * foreign id answers 404 exactly like the rest of the tenant panel. */
const { query } = require('../../db/pool');

const STREAM_KEYS = ['blog', 'blog_social', 'social', 'command'];
const GUIDE_KEYS = ['blog-guide', 'blog-run', 'blog-social-run', 'social-playbook', 'social-run'];

let platformCache = null;
async function platformTenantId(db = { query }) {
  if (platformCache && db.query === query) return platformCache;
  const r = (await db.query("SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0];
  const id = r ? Number(r.id) : null;
  if (id && db.query === query) platformCache = id;
  return id;
}
/** The tenant an actor's content work belongs to. */
async function scopeOf(actor, db = { query }) {
  if (actor && actor.tenant_id) return Number(actor.tenant_id);
  return platformTenantId(db);
}
const isPlatformScope = async (tenantId, db = { query }) =>
  Number(tenantId) === await platformTenantId(db);

/** Streams (OFF), guides (empty) and the connections row for one tenant.
 *  Idempotent; called at registration, by migration 074 for existing
 *  tenants, and lazily before tenant content work so a tenant created by
 *  any path can never hit a missing-stream foreign key. */
async function ensureTenantContent(db, tenantId) {
  const tid = Number(tenantId);
  if (!tid) return;
  await db.query(
    `INSERT INTO content_streams(tenant_id, key, enabled)
     SELECT $1, k, false FROM unnest($2::text[]) AS k
     ON CONFLICT (tenant_id, key) DO NOTHING`, [tid, STREAM_KEYS]);
  await db.query(
    `INSERT INTO content_guides(tenant_id, key)
     SELECT $1, k FROM unnest($2::text[]) AS k
     ON CONFLICT (tenant_id, key) DO NOTHING`, [tid, GUIDE_KEYS]);
  if (!(await isPlatformScope(tid, db))) {
    await db.query(
      `INSERT INTO tenant_content_connections(tenant_id) VALUES ($1)
       ON CONFLICT (tenant_id) DO NOTHING`, [tid]);
  }
}

module.exports = { STREAM_KEYS, GUIDE_KEYS, platformTenantId, scopeOf,
  cachedPlatformId: () => platformCache,
  isPlatformScope, ensureTenantContent };
