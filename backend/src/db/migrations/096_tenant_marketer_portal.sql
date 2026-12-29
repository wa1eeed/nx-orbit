-- Tenant marketer portal (2026-12-30): a marketer of a tenant business
-- (affiliate_profiles row scoped to that tenant) gets their own sign-in
-- account to see their link, referrals, commissions and payout state —
-- theirs only. This closes the named parity gap "no marketer portal/login
-- for tenants" (docs/PANEL-PARITY.md). The platform program keeps its own
-- portal (/affiliate, users + nx_aff); nothing here touches it.
--
-- Security mirrors the tenant-account pattern (migrations 069/092/093):
-- bcrypt password hash (lib/auth, cost 12), hashed session tokens,
-- failed-login lockout per the tenant security policy, TOTP two-factor
-- with a sealed secret, replay protection and hashed single-use recovery
-- codes, and a 10-minute pending-MFA session that never resolves as
-- signed in. Suspending/closing/rejecting the marketer deletes these
-- sessions in the same transaction (marketing-panel setAffiliateStatus),
-- and session resolution also requires the profile to still be active.
-- Idempotent throughout: safe to re-run by hand.

CREATE TABLE IF NOT EXISTS tenant_marketer_accounts (
  id                 BIGSERIAL PRIMARY KEY,
  tenant_id          BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  profile_id         BIGINT NOT NULL UNIQUE REFERENCES affiliate_profiles(id) ON DELETE CASCADE,
  email              TEXT NOT NULL,
  -- NULL until the marketer sets a password (application password or the
  -- one-time activation link the tenant issues from its panel).
  password_hash      TEXT,
  failed_logins      INT NOT NULL DEFAULT 0,
  locked_until       TIMESTAMPTZ,
  totp_secret        TEXT,   -- sealed (core/secrets), never plaintext
  totp_pending_secret TEXT,  -- sealed, during enrolment only
  totp_enabled_at    TIMESTAMPTZ,
  totp_last_step     BIGINT,
  last_login_at      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One login email per business; the same person may market for two
-- businesses with the same email and gets one account in each.
CREATE UNIQUE INDEX IF NOT EXISTS tenant_marketer_accounts_tenant_email
  ON tenant_marketer_accounts(tenant_id, lower(email));
CREATE INDEX IF NOT EXISTS tenant_marketer_accounts_tenant
  ON tenant_marketer_accounts(tenant_id);

CREATE TABLE IF NOT EXISTS tenant_marketer_sessions (
  token_hash  TEXT PRIMARY KEY,  -- sha256 of the cookie token, never the token
  account_id  BIGINT NOT NULL REFERENCES tenant_marketer_accounts(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  mfa_pending BOOLEAN NOT NULL DEFAULT false,
  mfa_attempts INT NOT NULL DEFAULT 0,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tenant_marketer_sessions_account
  ON tenant_marketer_sessions(account_id);

CREATE TABLE IF NOT EXISTS tenant_marketer_recovery_codes (
  id         BIGSERIAL PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES tenant_marketer_accounts(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,  -- SHA-256 (core/security hashCode), single use
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tenant_marketer_recovery_codes_account
  ON tenant_marketer_recovery_codes(account_id);

-- One-time set-password links: tenant-issued activation/reset (shown once
-- in the tenant panel to copy) and the marketer's own forgot-password
-- email. Only the hash is stored; a link dies on use, on a newer link for
-- the same purpose, and when the password changes.
CREATE TABLE IF NOT EXISTS tenant_marketer_tokens (
  token_hash TEXT PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES tenant_marketer_accounts(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('set_password','reset_password')),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tenant_marketer_tokens_account
  ON tenant_marketer_tokens(account_id, purpose);
