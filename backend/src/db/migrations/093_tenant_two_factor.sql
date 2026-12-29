-- Tenant two-factor authentication (final panel-parity sweep, 2026-12-29):
-- the admin panel has TOTP 2FA (migration 012: sealed secret, pending
-- secret during enrolment, replay-protection step, hashed single-use
-- recovery codes, pending-MFA sessions); tenant accounts get the exact
-- same mechanism on their own tables. Secrets are sealed at rest
-- (AES-256-GCM, core/secrets); recovery codes are stored as SHA-256
-- hashes only. Idempotent throughout: safe to re-run by hand.

ALTER TABLE saas_tenant_users
  ADD COLUMN IF NOT EXISTS totp_secret TEXT,
  ADD COLUMN IF NOT EXISTS totp_pending_secret TEXT,
  ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS totp_last_step BIGINT;

CREATE TABLE IF NOT EXISTS saas_tenant_recovery_codes (
  id BIGSERIAL PRIMARY KEY,
  tenant_user_id BIGINT NOT NULL REFERENCES saas_tenant_users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_tenant_recovery_codes_user
  ON saas_tenant_recovery_codes(tenant_user_id);

ALTER TABLE saas_tenant_sessions
  ADD COLUMN IF NOT EXISTS mfa_pending BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mfa_attempts INT NOT NULL DEFAULT 0;
