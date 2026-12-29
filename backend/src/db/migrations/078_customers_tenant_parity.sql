-- NX Orbit customers panel parity (2026-12-29): the tenant customers
-- list is the super-admin list (status chips with counts, trash,
-- search, opportunities/requests per row), tenant-scoped in SQL.
-- No new columns: customers/opportunities already carry tenant_id
-- (migrations 070/076). This only adds the tenant indexes the list,
-- trash, restore-clash check and detail lookups run on, so a tenant
-- scan never walks other tenants' customers. Idempotent.
CREATE INDEX IF NOT EXISTS customers_tenant_list
  ON customers(tenant_id, status, created_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS customers_tenant_trash
  ON customers(tenant_id, deleted_at DESC)
  WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS customers_tenant_email
  ON customers(tenant_id, lower(email))
  WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS customers_tenant_phone
  ON customers(tenant_id, phone)
  WHERE phone IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS hub_leads_tenant_customer
  ON hub_leads(tenant_id, customer_id)
  WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payment_records_tenant_customer
  ON payment_records(tenant_id, customer_id);
CREATE INDEX IF NOT EXISTS invoices_tenant_customer
  ON invoices(tenant_id, customer_id);
