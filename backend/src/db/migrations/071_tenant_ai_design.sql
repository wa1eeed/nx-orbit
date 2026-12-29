-- Radical per-tenant AI design (2026-12-29): design as data, no deploy.
-- Draft vs published spec per tenant plus immutable published versions for
-- one-click rollback. Custom HTML/CSS sections live inside the JSON spec,
-- already sanitized and CSS-scoped by modules/saas/design.js.
CREATE TABLE IF NOT EXISTS tenant_designs (
  tenant_id          BIGINT PRIMARY KEY REFERENCES saas_tenants(id) ON DELETE CASCADE,
  draft              JSONB NOT NULL DEFAULT '{}'::jsonb,
  published          JSONB NOT NULL DEFAULT '{}'::jsonb,
  draft_version      INTEGER NOT NULL DEFAULT 1,
  published_version  INTEGER NOT NULL DEFAULT 1,
  preview_token_hash TEXT,
  preview_expires_at TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tenant_design_versions (
  id         BIGSERIAL PRIMARY KEY,
  tenant_id  BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  design     JSONB NOT NULL,
  source     TEXT NOT NULL DEFAULT 'panel',
  actor      TEXT,
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, version)
);
CREATE INDEX IF NOT EXISTS tenant_design_versions_tenant
  ON tenant_design_versions(tenant_id, version DESC);

-- The design module ships in every demo plan: radical AI design is the
-- headline, gated like every other module so plans can price it later.
UPDATE saas_plans SET modules = modules || '{"design":true}'::jsonb;
