-- NX Orbit SaaS parity + billing (2026-12-27).
-- Subscriber panel reaches (nearly) every super-admin surface, tenant-scoped:
-- tenant_id lands on the remaining tenant-owned tables (media, affiliates,
-- customers, leads, invoices, visits, tracking links, campaigns, verify),
-- backfilled/defaulted to the platform tenant exactly like migration 069, so
-- existing single-store behaviour is unchanged.
-- Plus: SaaS subscription billing (invoices + Tap payment attempts), per-tenant
-- Tap keys sealed at rest, custom-domain DNS verification, team invites,
-- password resets, tenant API/MCP tokens, tenant social accounts and tenant
-- affiliate referrals. Idempotent throughout: safe to re-run by hand.

-- ---------- tenant billing / domain / payment columns ----------
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS activity TEXT;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS current_period_start TIMESTAMPTZ;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS grace_ends_at TIMESTAMPTZ;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS auto_renew BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS pending_plan_id BIGINT REFERENCES saas_plans(id) ON DELETE SET NULL;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS domain_status TEXT NOT NULL DEFAULT 'none'
  CHECK (domain_status IN ('none','pending','verified','failed'));
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS domain_verify_token TEXT;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS domain_verified_at TIMESTAMPTZ;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS domain_checked_at TIMESTAMPTZ;
-- The tenant's own Tap keys (their store money goes to their Tap account).
-- Secret keys are sealed with core/secrets, exactly like platform settings.
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS tap_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS tap_mode TEXT NOT NULL DEFAULT 'test'
  CHECK (tap_mode IN ('test','live'));
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS tap_test_public_key TEXT;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS tap_test_secret_sealed TEXT;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS tap_live_public_key TEXT;
ALTER TABLE saas_tenants ADD COLUMN IF NOT EXISTS tap_live_secret_sealed TEXT;
-- Domains set before verification existed stay working (grandfathered).
UPDATE saas_tenants SET domain_status='verified', domain_verified_at=COALESCE(domain_verified_at, now())
 WHERE custom_domain IS NOT NULL AND domain_status='none';

-- Tenant status gains past_due (grace period before suspension).
DO $$
DECLARE c TEXT;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid='saas_tenants'::regclass AND contype='c'
     AND pg_get_constraintdef(oid) LIKE '%trial%active%suspended%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE saas_tenants DROP CONSTRAINT %I', c); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='saas_tenants_status_check') THEN
    ALTER TABLE saas_tenants ADD CONSTRAINT saas_tenants_status_check
      CHECK (status IN ('trial','active','past_due','suspended'));
  END IF;
END $$;

-- Team roles: owner / admin / staff.
DO $$
DECLARE c TEXT;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid='saas_tenant_users'::regclass AND contype='c'
     AND pg_get_constraintdef(oid) LIKE '%owner%admin%' AND pg_get_constraintdef(oid) NOT LIKE '%staff%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE saas_tenant_users DROP CONSTRAINT %I', c); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='saas_tenant_users_role_check') THEN
    ALTER TABLE saas_tenant_users ADD CONSTRAINT saas_tenant_users_role_check
      CHECK (role IN ('owner','admin','staff'));
  END IF;
END $$;

-- ---------- SaaS subscription billing ----------
CREATE TABLE IF NOT EXISTS saas_billing_invoices (
  id            BIGSERIAL PRIMARY KEY,
  ref           TEXT NOT NULL UNIQUE,               -- ORB-SUB-XXXXXX
  tenant_id     BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  plan_id       BIGINT REFERENCES saas_plans(id) ON DELETE SET NULL,
  kind          TEXT NOT NULL DEFAULT 'subscription'
                CHECK (kind IN ('subscription','renewal','upgrade','downgrade','manual')),
  status        TEXT NOT NULL DEFAULT 'issued'
                CHECK (status IN ('issued','paid','void','past_due')),
  subtotal      NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),  -- excl. VAT
  vat_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  total         NUMERIC(12,2) NOT NULL CHECK (total >= 0),
  currency      TEXT NOT NULL DEFAULT 'SAR',
  period_start  TIMESTAMPTZ,
  period_end    TIMESTAMPTZ,
  due_at        TIMESTAMPTZ,
  paid_at       TIMESTAMPTZ,
  paid_via      TEXT,                               -- tap | manual | free
  note          TEXT,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (subtotal + vat_amount = total)
);
CREATE INDEX IF NOT EXISTS saas_billing_invoices_tenant
  ON saas_billing_invoices(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS saas_billing_invoices_status
  ON saas_billing_invoices(status, due_at);

CREATE TABLE IF NOT EXISTS saas_billing_payments (
  id            BIGSERIAL PRIMARY KEY,
  invoice_id    BIGINT NOT NULL REFERENCES saas_billing_invoices(id) ON DELETE CASCADE,
  tenant_id     BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  provider      TEXT NOT NULL DEFAULT 'tap',
  mode          TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('test','live')),
  charge_id     TEXT NOT NULL UNIQUE,
  status        TEXT NOT NULL DEFAULT 'INITIATED',
  amount        NUMERIC(12,2) NOT NULL,
  currency      TEXT NOT NULL DEFAULT 'SAR',
  payment_url   TEXT,
  last_payload  JSONB,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_billing_payments_invoice
  ON saas_billing_payments(invoice_id, created_at DESC);

-- ---------- team invites + password resets (hashed tokens, expiring) ----------
CREATE TABLE IF NOT EXISTS saas_tenant_invites (
  id            BIGSERIAL PRIMARY KEY,
  tenant_id     BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff')),
  token_hash    TEXT NOT NULL UNIQUE,
  invited_by    TEXT,
  expires_at    TIMESTAMPTZ NOT NULL,
  accepted_at   TIMESTAMPTZ,
  revoked_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_tenant_invites_tenant
  ON saas_tenant_invites(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS saas_password_resets (
  id              BIGSERIAL PRIMARY KEY,
  tenant_user_id  BIGINT NOT NULL REFERENCES saas_tenant_users(id) ON DELETE CASCADE,
  token_hash      TEXT NOT NULL UNIQUE,
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_password_resets_user
  ON saas_password_resets(tenant_user_id, created_at DESC);

-- ---------- tenant assistant (MCP/API) tokens: named, hashed, revocable ----------
CREATE TABLE IF NOT EXISTS saas_tenant_api_tokens (
  id            BIGSERIAL PRIMARY KEY,
  tenant_id     BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  token_hash    TEXT NOT NULL UNIQUE,
  scopes        TEXT[] NOT NULL DEFAULT '{}',
  last_used_at  TIMESTAMPTZ,
  expires_at    TIMESTAMPTZ,
  revoked_at    TIMESTAMPTZ,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_tenant_api_tokens_tenant
  ON saas_tenant_api_tokens(tenant_id, created_at DESC);

-- ---------- tenant social accounts (handles the tenant publishes from) ----------
CREATE TABLE IF NOT EXISTS saas_tenant_social_accounts (
  id            BIGSERIAL PRIMARY KEY,
  tenant_id     BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  platform      TEXT NOT NULL CHECK (platform IN
                ('x','instagram','tiktok','snapchat','linkedin','youtube','facebook','whatsapp','other')),
  handle        TEXT NOT NULL,
  url           TEXT,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, platform, handle)
);

-- ---------- tenant affiliate referrals (partner code on a tenant order) ----------
CREATE TABLE IF NOT EXISTS saas_tenant_referrals (
  id              BIGSERIAL PRIMARY KEY,
  tenant_id       BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  profile_id      BIGINT NOT NULL REFERENCES affiliate_profiles(id) ON DELETE CASCADE,
  submission_id   BIGINT REFERENCES form_submissions(id) ON DELETE SET NULL,
  code            TEXT NOT NULL,
  order_total     NUMERIC(12,2) NOT NULL DEFAULT 0,
  commission_rate NUMERIC(5,2) NOT NULL DEFAULT 0,   -- percent snapshot
  commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','approved','paid','rejected')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, submission_id)
);
CREATE INDEX IF NOT EXISTS saas_tenant_referrals_tenant
  ON saas_tenant_referrals(tenant_id, status, created_at DESC);

-- ---------- tenant_id on the remaining tenant-owned tables ----------
DO $$
DECLARE
  platform_id BIGINT;
  t TEXT;
BEGIN
  SELECT id INTO platform_id FROM saas_tenants WHERE slug = 'orbit';
  FOREACH t IN ARRAY ARRAY[
    'media_assets','affiliate_profiles','customers','hub_leads','invoices',
    'visits','tracking_links','campaigns',
    'verify_runs','verify_results','verify_investigations','verify_watchlists'
  ] LOOP
    IF to_regclass(t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id)', t);
    EXECUTE format('UPDATE %I SET tenant_id = $1 WHERE tenant_id IS NULL', t) USING platform_id;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET DEFAULT %s', t, platform_id);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET NOT NULL', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I(tenant_id)', t || '_tenant_idx', t);
  END LOOP;
END $$;

-- Uniqueness becomes per-tenant where the value is tenant-owned.
ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_url_key;
CREATE UNIQUE INDEX IF NOT EXISTS media_assets_tenant_url ON media_assets(tenant_id, url);
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_tenant_slug ON campaigns(tenant_id, slug);
DROP INDEX IF EXISTS invoices_number;
CREATE UNIQUE INDEX IF NOT EXISTS invoices_tenant_number
  ON invoices(tenant_id, number) WHERE number IS NOT NULL;
CREATE INDEX IF NOT EXISTS visits_tenant_started ON visits(tenant_id, started_at DESC);
CREATE INDEX IF NOT EXISTS hub_leads_tenant_created ON hub_leads(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS invoices_tenant_created ON invoices(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS verify_runs_tenant_created ON verify_runs(tenant_id, created_at DESC);

-- ---------- demo plans gain the new modules (locked = visible selling point) ----------
UPDATE saas_plans SET modules = modules ||
  '{"media":true,"customers":true}'::jsonb,
  limits = limits || '{"media_items":50,"affiliate_partners":0,"api_tokens":0,"verify_runs_month":0}'::jsonb
 WHERE slug='demo-starter';
UPDATE saas_plans SET modules = modules ||
  '{"media":true,"customers":true,"analytics":true,"finance":true,"tracking":true,"campaigns":true}'::jsonb,
  limits = limits || '{"media_items":500,"affiliate_partners":0,"api_tokens":0,"verify_runs_month":0}'::jsonb
 WHERE slug='demo-growth';
UPDATE saas_plans SET modules = modules ||
  '{"media":true,"customers":true,"analytics":true,"finance":true,"tracking":true,"campaigns":true}'::jsonb,
  limits = limits || '{"media_items":null,"affiliate_partners":null,"api_tokens":null,"verify_runs_month":null}'::jsonb
 WHERE slug='demo-pro';
