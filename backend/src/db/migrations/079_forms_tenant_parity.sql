-- NX Orbit forms panel parity (2026-12-29): the tenant forms page mirrors
-- the super-admin forms editor (list, create dialog, schema field editor,
-- versioned save with expected_version, archive/activate, preview and
-- submissions) on the tenant's own forms only.
--
-- Key isolation: forms.key stays globally unique and internal. A tenant
-- form's internal key is prefixed (t<tenant>-<slug>, migration 073), so it
-- can never collide with a platform form or another tenant's form. The
-- slug the tenant sees and shares on their page is tenant_key; the same
-- slug at two tenants is two different forms, enforced by the partial
-- unique index below. Platform/shared forms keep tenant_id NULL and
-- tenant_key NULL (orbit-inquiry/orbit-order serve every storefront; the
-- submission row, not the form, carries the tenant).
-- Idempotent throughout.

ALTER TABLE forms ADD COLUMN IF NOT EXISTS tenant_key TEXT;

-- Backfill tenant forms created before this column: strip the owning
-- tenant's own prefix, exactly as the old panel presented the key.
UPDATE forms
   SET tenant_key = substring(key FROM length('t' || tenant_id::text || '-') + 1)
 WHERE tenant_id IS NOT NULL
   AND tenant_key IS NULL
   AND key LIKE 't' || tenant_id::text || '-%';

DO $$ BEGIN
  ALTER TABLE forms ADD CONSTRAINT forms_tenant_key_slug
    CHECK (tenant_key IS NULL
           OR tenant_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS forms_tenant_key_unique
  ON forms(tenant_id, tenant_key)
  WHERE tenant_id IS NOT NULL AND tenant_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS forms_tenant_status_updated
  ON forms(tenant_id, status, updated_at DESC);

-- Submissions list per form inside one tenant (panel replies + counts).
CREATE INDEX IF NOT EXISTS form_submissions_tenant_form_created
  ON form_submissions(tenant_id, form_id, created_at DESC);
