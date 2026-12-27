-- NX Orbit multi-tenant SaaS foundation (2026-12-27).
-- Tenants sell through the same catalogue/order/booking/content tables,
-- scoped by tenant_id. The existing storefront becomes the platform tenant
-- (slug 'orbit'); every pre-existing row is backfilled to it and new rows
-- default to it, so the current single-store behaviour is unchanged until a
-- tenant is resolved explicitly (subdomain, custom domain or ?tenant=slug).
-- Idempotent throughout: safe to re-run by hand.

-- ---------- SaaS plans (what a tenant subscribes to) ----------
CREATE TABLE IF NOT EXISTS saas_plans (
  id            BIGSERIAL PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ar       TEXT NOT NULL,
  name_en       TEXT,
  price_monthly NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price_monthly >= 0),
  currency      TEXT NOT NULL DEFAULT 'SAR',
  modules       JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {"services":true,...}
  limits        JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {"products":5,...} null = unlimited
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  sort          INT NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Demo plans: labelled تجريبي, prices are placeholders until the owner sets
-- real SaaS pricing. Registration assigns the lowest (sort) active plan.
INSERT INTO saas_plans(slug, name_ar, name_en, price_monthly, modules, limits, sort) VALUES
  ('demo-starter', 'باقة تجريبية: البداية', 'Demo plan: Starter (تجريبي)', 0,
   '{"services":true,"blog":true}'::jsonb,
   '{"products":5,"selling_plans":0,"booking_services":0,"orders_per_month":50,"bookings_per_month":0,"users":1,"content_items":20}'::jsonb, 1),
  ('demo-growth', 'باقة تجريبية: النمو', 'Demo plan: Growth (تجريبي)', 99,
   '{"services":true,"digital":true,"subscriptions":true,"bookings":true,"blog":true,"content-calendar":true,"social":true}'::jsonb,
   '{"products":50,"selling_plans":10,"booking_services":10,"orders_per_month":500,"bookings_per_month":500,"users":5,"content_items":200}'::jsonb, 2),
  ('demo-pro', 'باقة تجريبية: الاحترافية', 'Demo plan: Pro (تجريبي)', 249,
   '{"services":true,"digital":true,"physical":true,"subscriptions":true,"bookings":true,"blog":true,"content-calendar":true,"social":true,"affiliate":true,"mcp":true,"verification":true}'::jsonb,
   '{"products":null,"selling_plans":null,"booking_services":null,"orders_per_month":null,"bookings_per_month":null,"users":null,"content_items":null}'::jsonb, 3)
ON CONFLICT (slug) DO NOTHING;

-- ---------- Tenants ----------
CREATE TABLE IF NOT EXISTS saas_tenants (
  id            BIGSERIAL PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,30}$'),
  name          TEXT NOT NULL,
  owner_email   TEXT,
  custom_domain TEXT UNIQUE CHECK (custom_domain IS NULL OR custom_domain = lower(custom_domain)),
  status        TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial','active','suspended')),
  plan_id       BIGINT REFERENCES saas_plans(id) ON DELETE SET NULL,
  trial_ends_at TIMESTAMPTZ,
  branding      JSONB NOT NULL DEFAULT '{}'::jsonb,
  settings      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The platform tenant: the existing NX Orbit storefront. No plan = full
-- entitlements in the service layer; it can never be suspended via the API.
INSERT INTO saas_tenants(slug, name, status, branding)
VALUES ('orbit', 'NX Orbit', 'active', '{}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

-- ---------- Tenant users + sessions (own cookie: orbit_tenant) ----------
CREATE TABLE IF NOT EXISTS saas_tenant_users (
  id            BIGSERIAL PRIMARY KEY,
  tenant_id     BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT,
  role          TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','admin')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  last_login_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email)
);
CREATE INDEX IF NOT EXISTS saas_tenant_users_email ON saas_tenant_users(lower(email));

CREATE TABLE IF NOT EXISTS saas_tenant_sessions (
  token_hash     TEXT PRIMARY KEY,  -- sha256 of the cookie token, never the token
  tenant_user_id BIGINT NOT NULL REFERENCES saas_tenant_users(id) ON DELETE CASCADE,
  expires_at     TIMESTAMPTZ NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_tenant_sessions_user ON saas_tenant_sessions(tenant_user_id);

-- ---------- Per-tenant entitlement overrides (super-admin set) ----------
CREATE TABLE IF NOT EXISTS saas_entitlement_overrides (
  tenant_id  BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  module     TEXT NOT NULL,
  enabled    BOOLEAN,  -- NULL = inherit from plan, only limits overridden
  limits     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, module)
);

-- ---------- SaaS audit (super-admin mutations, registrations) ----------
CREATE TABLE IF NOT EXISTS saas_audit (
  id        BIGSERIAL PRIMARY KEY,
  actor     TEXT NOT NULL,
  tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE SET NULL,
  action    TEXT NOT NULL,
  detail    JSONB NOT NULL DEFAULT '{}'::jsonb,
  at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_audit_tenant ON saas_audit(tenant_id, at DESC);
CREATE INDEX IF NOT EXISTS saas_audit_at ON saas_audit(at DESC);

-- ---------- tenant_id on every tenant-owned table ----------
-- Backfill to the platform tenant, default new rows to it, then NOT NULL.
DO $$
DECLARE
  platform_id BIGINT;
  t TEXT;
BEGIN
  SELECT id INTO platform_id FROM saas_tenants WHERE slug = 'orbit';
  FOREACH t IN ARRAY ARRAY[
    'orbit_products','orbit_plans','orbit_booking_services','orbit_bookings',
    'orbit_orders','orbit_clients','orbit_client_subscriptions',
    'content_items','form_submissions'
  ] LOOP
    IF to_regclass(t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id)', t);
    EXECUTE format('UPDATE %I SET tenant_id = $1 WHERE tenant_id IS NULL', t) USING platform_id;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET DEFAULT %s', t, platform_id);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET NOT NULL', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I(tenant_id)', t || '_tenant_idx', t);
  END LOOP;
END $$;

-- Composite indexes for the scoped list queries.
CREATE INDEX IF NOT EXISTS orbit_products_tenant_status ON orbit_products(tenant_id, status, sort, id);
CREATE INDEX IF NOT EXISTS orbit_plans_tenant_status ON orbit_plans(tenant_id, status, sort, id);
CREATE INDEX IF NOT EXISTS orbit_booking_services_tenant_status ON orbit_booking_services(tenant_id, status, sort, id);
CREATE INDEX IF NOT EXISTS orbit_bookings_tenant_starts ON orbit_bookings(tenant_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS orbit_orders_tenant_created ON orbit_orders(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orbit_client_subscriptions_tenant_status ON orbit_client_subscriptions(tenant_id, status);
CREATE INDEX IF NOT EXISTS content_items_tenant_stream ON content_items(tenant_id, stream, status);
CREATE INDEX IF NOT EXISTS form_submissions_tenant_created ON form_submissions(tenant_id, created_at DESC);

-- ---------- Uniqueness becomes per-tenant ----------
-- Two tenants may both sell a product/plan/booking service with the same
-- slug, register the same client email, or plan an article with the same
-- slug. Global uniques that stay global on purpose: form_submissions
-- ref_code (unguessable public reference), orbit_orders invoice_ref and
-- Tap charge_id (provider/reference uniqueness across the platform).
ALTER TABLE orbit_products DROP CONSTRAINT IF EXISTS orbit_products_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS orbit_products_tenant_slug ON orbit_products(tenant_id, slug);
ALTER TABLE orbit_plans DROP CONSTRAINT IF EXISTS orbit_plans_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS orbit_plans_tenant_slug ON orbit_plans(tenant_id, slug);
ALTER TABLE orbit_booking_services DROP CONSTRAINT IF EXISTS orbit_booking_services_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS orbit_booking_services_tenant_slug ON orbit_booking_services(tenant_id, slug);
DROP INDEX IF EXISTS orbit_clients_email;
CREATE UNIQUE INDEX IF NOT EXISTS orbit_clients_tenant_email ON orbit_clients(tenant_id, lower(email));
DROP INDEX IF EXISTS content_items_article_slug;
CREATE UNIQUE INDEX IF NOT EXISTS content_items_tenant_article_slug
  ON content_items(tenant_id, slug) WHERE kind = 'article' AND slug IS NOT NULL;
