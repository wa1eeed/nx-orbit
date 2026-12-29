-- NX Orbit settings & integrations parity (2026-12-29):
--
-- * Webhook signing secrets are sealed at rest (AES-256-GCM, core/secrets)
--   like every other secret in the panel. `secret_sealed` holds the sealed
--   value; the legacy plaintext `secret` column becomes nullable and the
--   app seals + clears any remaining plaintext row on boot / first use
--   (the encryption key lives in the app, never in SQL), for platform
--   (tenant_id NULL) and tenant endpoints alike.
-- * Tenant team security: per-member failed-login counter + lock expiry
--   so a tenant's own security policy (lock after N attempts for M
--   minutes) is enforced on tenant sign-in, and the owner can see and
--   clear a lock. Session rows remember the device (user agent) so the
--   account page can name each session like the admin one.
-- Idempotent throughout: safe to re-run by hand.

ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS secret_sealed TEXT;
ALTER TABLE webhook_endpoints ALTER COLUMN secret DROP NOT NULL;
CREATE INDEX IF NOT EXISTS webhook_endpoints_tenant_active
  ON webhook_endpoints(tenant_id, active);

ALTER TABLE saas_tenant_users
  ADD COLUMN IF NOT EXISTS failed_logins INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

ALTER TABLE saas_tenant_sessions
  ADD COLUMN IF NOT EXISTS user_agent TEXT;
