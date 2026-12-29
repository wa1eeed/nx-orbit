-- NX Orbit leads panel parity (2026-12-29): the tenant leads pipeline
-- mirrors the super-admin CRM. Assignment there points at a platform hub
-- user (hub_leads.assigned_to -> users); a tenant assigns to their own
-- team instead, so the tenant assignee gets its own column referencing
-- saas_tenant_users (same split as form_submissions in migration 075).
-- The platform column is untouched and the two never mix: admin reads
-- assigned_to, the tenant panel reads assigned_tenant_user_id.
-- Opportunities and WhatsApp interaction references also gain tenant_id
-- (backfilled from their customer / the platform tenant, defaulted to
-- the platform tenant like migration 070) so convert/customer detail
-- and reference lookup can scope by tenant in SQL. Idempotent.
ALTER TABLE hub_leads
  ADD COLUMN IF NOT EXISTS assigned_tenant_user_id BIGINT
    REFERENCES saas_tenant_users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS hub_leads_tenant_assignee
  ON hub_leads(tenant_id, assigned_tenant_user_id)
  WHERE assigned_tenant_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS hub_leads_tenant_status
  ON hub_leads(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS hub_leads_tenant_email
  ON hub_leads(tenant_id, lower(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS hub_leads_tenant_phone
  ON hub_leads(tenant_id, phone) WHERE phone IS NOT NULL;

DO $$
DECLARE
  platform_id BIGINT;
BEGIN
  SELECT id INTO platform_id FROM saas_tenants WHERE slug = 'orbit';

  ALTER TABLE opportunities
    ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id);
  UPDATE opportunities o SET tenant_id = c.tenant_id
    FROM customers c WHERE c.id = o.customer_id AND o.tenant_id IS NULL;
  UPDATE opportunities SET tenant_id = platform_id WHERE tenant_id IS NULL;
  EXECUTE format(
    'ALTER TABLE opportunities ALTER COLUMN tenant_id SET DEFAULT %s',
    platform_id);
  ALTER TABLE opportunities ALTER COLUMN tenant_id SET NOT NULL;
  CREATE INDEX IF NOT EXISTS opportunities_tenant_customer
    ON opportunities(tenant_id, customer_id);
  CREATE INDEX IF NOT EXISTS opportunities_tenant_lead
    ON opportunities(tenant_id, lead_id) WHERE lead_id IS NOT NULL;

  ALTER TABLE interaction_refs
    ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id);
  UPDATE interaction_refs SET tenant_id = platform_id WHERE tenant_id IS NULL;
  EXECUTE format(
    'ALTER TABLE interaction_refs ALTER COLUMN tenant_id SET DEFAULT %s',
    platform_id);
  ALTER TABLE interaction_refs ALTER COLUMN tenant_id SET NOT NULL;
  CREATE INDEX IF NOT EXISTS interaction_refs_tenant_code
    ON interaction_refs(tenant_id, code);

  -- A form idempotency key is one tenant's retry token, not a global
  -- one: the same key at two tenants is two submissions (the shared
  -- orbit-inquiry/orbit-order forms serve every tenant storefront).
  DROP INDEX IF EXISTS form_submissions_idempotency;
  CREATE UNIQUE INDEX IF NOT EXISTS form_submissions_tenant_idempotency
    ON form_submissions(tenant_id, form_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;
END $$;
