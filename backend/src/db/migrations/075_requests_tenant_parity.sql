-- NX Orbit requests panel parity (2026-12-29): the tenant orders/inquiries
-- page mirrors the super-admin requests inbox. Assignment there points at a
-- platform hub user (form_submissions.assigned_to -> users); a tenant assigns
-- to their own team instead, so the tenant assignee gets its own column
-- referencing saas_tenant_users. The platform column is untouched and the
-- two never mix: admin reads assigned_to, the tenant panel reads
-- assigned_tenant_user_id, each scoped to its own people. Idempotent.
ALTER TABLE form_submissions
  ADD COLUMN IF NOT EXISTS assigned_tenant_user_id BIGINT
    REFERENCES saas_tenant_users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS form_submissions_tenant_assignee
  ON form_submissions(tenant_id, assigned_tenant_user_id)
  WHERE assigned_tenant_user_id IS NOT NULL;

-- A tenant reply while platform mail is unconfigured is recorded honestly
-- as 'skipped' in the conversation (never claimed sent), like outbound
-- emails already allow.
ALTER TABLE request_messages DROP CONSTRAINT IF EXISTS request_messages_status_check;
ALTER TABLE request_messages ADD CONSTRAINT request_messages_status_check
  CHECK (status IN ('sent','failed','received','skipped'));
