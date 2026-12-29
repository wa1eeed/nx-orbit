-- Marketing tenant parity (2026-12-29): tenant tracking links, campaigns,
-- analytics, verification center, marketers, referrals and the affiliate
-- program reach the super-admin pages/workflow, tenant-scoped.
--   * affiliate_groups gain tenant_id (existing groups = platform tenant);
--     group keys become unique per tenant, not platform-wide.
--   * tenant_affiliate_terms: versioned terms + contract per tenant (the
--     platform affiliate_terms table stays the platform program's own).
--   * saas_tenant_referrals gain a review stage + mandatory-reason review
--     trail. The money status vocabulary (pending/approved/paid/rejected)
--     is unchanged: approved still means a confirmed collected payment.
--   * campaign tenant pages/products: a tenant campaign groups the tenant's
--     own storefront pages (paths) and orbit_products, mirroring the admin
--     campaign_pages / campaign_products pickers.
-- Idempotent throughout: safe to re-run by hand.

DO $$
DECLARE platform_id BIGINT;
BEGIN
  SELECT id INTO platform_id FROM saas_tenants WHERE slug = 'orbit';
  ALTER TABLE affiliate_groups
    ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id);
  UPDATE affiliate_groups SET tenant_id = platform_id WHERE tenant_id IS NULL;
  IF platform_id IS NOT NULL THEN
    EXECUTE format('ALTER TABLE affiliate_groups ALTER COLUMN tenant_id SET DEFAULT %s', platform_id);
  END IF;
  ALTER TABLE affiliate_groups ALTER COLUMN tenant_id SET NOT NULL;
END $$;
ALTER TABLE affiliate_groups DROP CONSTRAINT IF EXISTS affiliate_groups_key_key;
CREATE UNIQUE INDEX IF NOT EXISTS affiliate_groups_tenant_key
  ON affiliate_groups(tenant_id, key);
CREATE INDEX IF NOT EXISTS affiliate_groups_tenant ON affiliate_groups(tenant_id);

CREATE TABLE IF NOT EXISTS tenant_affiliate_terms (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  version     TEXT NOT NULL,
  lang_ar     TEXT NOT NULL,
  lang_en     TEXT NOT NULL,
  contract_ar TEXT,
  contract_en TEXT,
  is_current  BOOLEAN NOT NULL DEFAULT false,
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS tenant_affiliate_terms_one_current
  ON tenant_affiliate_terms(tenant_id) WHERE is_current;

ALTER TABLE saas_tenant_referrals
  ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'under_review'
    CHECK (stage IN ('under_review','interested_lead','qualified',
                     'in_progress','awaiting_payment','cancelled')),
  ADD COLUMN IF NOT EXISTS status_reason TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS campaign_tenant_pages (
  campaign_id BIGINT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  label       TEXT,
  PRIMARY KEY (campaign_id, path)
);
CREATE TABLE IF NOT EXISTS campaign_tenant_products (
  campaign_id BIGINT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  product_id  BIGINT NOT NULL REFERENCES orbit_products(id) ON DELETE CASCADE,
  PRIMARY KEY (campaign_id, product_id)
);

-- Tenant analytics/link stats read visits + events by tenant and link.
CREATE INDEX IF NOT EXISTS visits_tenant_link ON visits(tenant_id, link_id);
CREATE INDEX IF NOT EXISTS tracking_events_visit ON tracking_events(visit_id, at);
CREATE INDEX IF NOT EXISTS affiliate_profiles_tenant_status
  ON affiliate_profiles(tenant_id, status);
