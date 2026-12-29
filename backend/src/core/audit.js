'use strict';
/* Append-only audit trail (Spec §22, §56, §61 I6). Write it inside the same
 * transaction as the change, so a change without its audit row cannot exist.
 * Tenant actors (tenantAudit + tenant_id) are mirrored into saas_audit with
 * the same channel/entity/before/after/meta columns (migration 091), so the
 * tenant panel audit log has the super-admin shape, tenant-scoped. */
async function audit(db, actor, action, { entityType, entityId, before, after, meta } = {}) {
  await db.query(
    `INSERT INTO audit_logs(actor_type, actor_id, actor_label, channel, action, entity_type, entity_id, before, after, meta)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [actor.type, actor.id, actor.label, actor.channel || 'api', action, entityType || null,
      entityId == null ? null : String(entityId), before === undefined ? null : before,
      after === undefined ? null : after, meta || {}]);
  // Tenant panel audit surface reads saas_audit; mirror tenant actors there.
  if (actor.tenantAudit && actor.tenant_id) {
    await db.query(
      `INSERT INTO saas_audit(tenant_id, actor, action, detail, channel, entity_type, entity_id, before, after, meta)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [actor.tenant_id, actor.label, action,
       { ...(meta || {}), entity_type: entityType || null,
         entity_id: entityId == null ? null : String(entityId),
         before: before === undefined ? null : before,
         after: after === undefined ? null : after },
       actor.channel || 'tenant-panel', entityType || null,
       entityId == null ? null : String(entityId),
       before === undefined ? null : before,
       after === undefined ? null : after, meta || {}]);
  }
}
module.exports = { audit };
