-- NX Orbit panel parity (2026-12-29): every super-admin page has a tenant
-- equivalent in /app. The remaining tenant-owned tables gain tenant_id so
-- the subscriber panel can scope them exactly like the earlier parity
-- migrations (069/070): emails + campaigns, forms, outbound webhooks,
-- in-app notifications (per tenant user), and content command runs.
-- Platform rows keep tenant_id NULL (or the platform tenant where the
-- earlier pattern backfilled); tenant queries always filter tenant_id=$1,
-- so a foreign id answers 404. Idempotent throughout.

ALTER TABLE outbound_emails   ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
ALTER TABLE email_campaigns   ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
ALTER TABLE forms             ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
ALTER TABLE content_runs      ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;

-- Notifications: admin rows address a hub user; tenant rows address a
-- tenant user instead, so user_id becomes nullable and the tenant pair
-- (tenant_id, tenant_user_id) scopes the subscriber bell.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS tenant_user_id BIGINT REFERENCES saas_tenant_users(id) ON DELETE CASCADE;
ALTER TABLE notifications ALTER COLUMN user_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS outbound_emails_tenant ON outbound_emails(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS email_campaigns_tenant ON email_campaigns(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS forms_tenant ON forms(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS webhook_endpoints_tenant ON webhook_endpoints(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS content_runs_tenant ON content_runs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_tenant_user
  ON notifications(tenant_id, tenant_user_id, read_at, created_at DESC);

-- Tenant command runs share the command stream with the platform; the
-- one-open-run guard already excludes the command stream (migration 028).
-- Tenant form keys are prefixed server-side (t<tenant>-<slug>) so the
-- global forms.key uniqueness keeps holding without a schema change.

-- New plan modules for the pages that had no module yet. Existing plans
-- keep them locked (visible with an upgrade prompt) until the super-admin
-- enables them; demo plans mirror the earlier parity rollout.
UPDATE saas_plans SET modules = modules ||
  '{"emails":true,"forms":true,"integrations":true,"commands":true}'::jsonb
 WHERE slug IN ('demo-growth','demo-pro');

-- Invoice instalments recorded from the tenant panel stay tenant-scoped.
ALTER TABLE payment_records ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS payment_records_tenant ON payment_records(tenant_id, created_at DESC);
