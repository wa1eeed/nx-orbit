-- NX Orbit MCP / audit / notifications panel parity (2026-12-29): the
-- tenant panel gets the super-admin shapes for assistant connections,
-- the audit log and notification rules, tenant-scoped throughout.
--   * saas_audit gains the audit_logs columns (channel, entity, before/
--     after, meta), backfilled from the legacy detail JSON, and becomes
--     append-only like audit_logs (the tenant_id ON DELETE SET NULL
--     cascade is the one allowed update, so deleting a tenant still works
--     and its history survives anonymised).
--   * notification_rules gains tenant_id: platform rules keep
--     tenant_id NULL, every business seeds its own rows lazily from the
--     platform defaults (roles mapped, platform addresses never copied).
--   * Per-tenant stale-reminder settings live on saas_tenants; NULL means
--     "follow the platform reminder settings".
--   * Tenant MCP tokens: client_type defaults to 'custom' (the old
--     'tenant' default was not a client type at all) and every live token
--     carries the read scope its preset implies.
-- Idempotent throughout: safe to re-run by hand.

-- ---------- saas_audit: admin audit columns ----------
ALTER TABLE saas_audit ADD COLUMN IF NOT EXISTS channel TEXT;
ALTER TABLE saas_audit ADD COLUMN IF NOT EXISTS entity_type TEXT;
ALTER TABLE saas_audit ADD COLUMN IF NOT EXISTS entity_id TEXT;
ALTER TABLE saas_audit ADD COLUMN IF NOT EXISTS before JSONB;
ALTER TABLE saas_audit ADD COLUMN IF NOT EXISTS after JSONB;
ALTER TABLE saas_audit ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;

UPDATE saas_audit SET
  channel = COALESCE(channel, detail->>'channel',
    CASE WHEN actor LIKE 'mcp:%' THEN 'tenant-mcp'
         WHEN actor LIKE 'tenant:%' THEN 'tenant-panel'
         ELSE 'admin' END),
  entity_type = COALESCE(entity_type, detail->>'entity_type'),
  entity_id = COALESCE(entity_id, detail->>'entity_id'),
  before = COALESCE(before, detail->'before'),
  after = COALESCE(after, detail->'after'),
  meta = CASE WHEN meta = '{}'::jsonb
    THEN detail - 'channel' - 'entity_type' - 'entity_id' - 'before' - 'after'
    ELSE meta END
WHERE channel IS NULL OR entity_type IS NULL OR meta = '{}'::jsonb;

CREATE INDEX IF NOT EXISTS saas_audit_tenant_entity
  ON saas_audit(tenant_id, entity_type, entity_id, at DESC);
CREATE INDEX IF NOT EXISTS saas_audit_tenant_channel
  ON saas_audit(tenant_id, channel, at DESC);

CREATE OR REPLACE FUNCTION saas_audit_append_only() RETURNS trigger AS $$
BEGIN
  -- The tenant_id foreign key is ON DELETE SET NULL: that single-column
  -- anonymising update (and nothing else) stays allowed.
  IF TG_OP = 'UPDATE' AND NEW.tenant_id IS NULL AND OLD.tenant_id IS NOT NULL
     AND NEW.actor = OLD.actor AND NEW.action = OLD.action
     AND NEW.detail = OLD.detail AND NEW.at = OLD.at
     AND NEW.channel IS NOT DISTINCT FROM OLD.channel
     AND NEW.entity_type IS NOT DISTINCT FROM OLD.entity_type
     AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
     AND NEW.before IS NOT DISTINCT FROM OLD.before
     AND NEW.after IS NOT DISTINCT FROM OLD.after
     AND NEW.meta = OLD.meta THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'saas_audit is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS saas_audit_append_only ON saas_audit;
CREATE TRIGGER saas_audit_append_only
  BEFORE UPDATE OR DELETE ON saas_audit
  FOR EACH ROW EXECUTE FUNCTION saas_audit_append_only();

-- ---------- notification_rules: per-tenant rules ----------
ALTER TABLE notification_rules
  ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
-- The old platform-wide unique (event_type, channel) would block a tenant
-- row for the same event; replace it with the tenant-scoped unique plus a
-- partial unique that keeps exactly one platform row per event/channel
-- (NULL tenant_id never conflicts in a plain unique index).
DO $$
DECLARE c TEXT;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'notification_rules'::regclass AND contype = 'u'
     AND pg_get_constraintdef(oid) = 'UNIQUE (event_type, channel)';
  IF c IS NOT NULL THEN
    EXECUTE format('ALTER TABLE notification_rules DROP CONSTRAINT %I', c);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS notification_rules_tenant_event_channel
  ON notification_rules(tenant_id, event_type, channel);
CREATE UNIQUE INDEX IF NOT EXISTS notification_rules_platform_event_channel
  ON notification_rules(event_type, channel) WHERE tenant_id IS NULL;
CREATE INDEX IF NOT EXISTS notification_rules_tenant
  ON notification_rules(tenant_id, event_type, channel);

-- ---------- per-tenant stale-reminder settings ----------
ALTER TABLE saas_tenants
  ADD COLUMN IF NOT EXISTS notification_reminder_settings JSONB;

-- ---------- tenant MCP tokens: real client types, read scope ----------
ALTER TABLE saas_tenant_api_tokens ALTER COLUMN client_type SET DEFAULT 'custom';
UPDATE saas_tenant_api_tokens SET client_type = 'custom'
 WHERE client_type IS NULL OR client_type NOT IN ('muse', 'claude', 'chatgpt', 'custom');
UPDATE saas_tenant_api_tokens
   SET scopes = CASE WHEN cardinality(scopes) = 0 THEN ARRAY['read']
                     ELSE array_append(scopes, 'read') END
 WHERE NOT ('read' = ANY(scopes));
