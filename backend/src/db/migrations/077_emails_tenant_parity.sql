-- NX Orbit emails panel parity (2026-12-29): the tenant email center
-- mirrors the super-admin one on tenant data only. Two shared tables
-- gain tenant_id so tracking and opt-outs can never cross businesses:
--
-- * email_events: Resend webhook events are stamped with the tenant of
--   the message they belong to (backfilled from the outbound email, or
--   from the request submission for request replies). Platform events
--   keep tenant_id NULL. A tenant reads only their own message's events.
-- * email_optouts: opting out is per business, not per address globally
--   — unsubscribing from one tenant's campaigns must not block another
--   tenant's mail to the same person, and one tenant's audience count
--   must not reveal another's opt-outs. The platform list keeps
--   tenant_id NULL. Backfilled from the lead's tenant where the lead is
--   not a platform lead.
--
-- Campaign status gains 'skipped': a tenant campaign whose mail was
-- never attempted because sending is unconfigured (or every recipient
-- had opted out) is honestly skipped, not failed.
-- Idempotent throughout.

ALTER TABLE email_events
  ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
UPDATE email_events e SET tenant_id = o.tenant_id
  FROM outbound_emails o
 WHERE e.outbound_id = o.id AND e.tenant_id IS NULL AND o.tenant_id IS NOT NULL;
UPDATE email_events e SET tenant_id = o.tenant_id
  FROM outbound_emails o
 WHERE e.email_id = o.provider_id AND e.tenant_id IS NULL AND o.tenant_id IS NOT NULL;
UPDATE email_events e SET tenant_id = s.tenant_id
  FROM form_submissions s
 WHERE e.submission_id = s.id AND e.tenant_id IS NULL AND s.tenant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS email_events_tenant
  ON email_events(tenant_id, email_id) WHERE tenant_id IS NOT NULL;

ALTER TABLE email_optouts
  ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE;
UPDATE email_optouts o SET tenant_id = l.tenant_id
  FROM hub_leads l
 WHERE o.lead_id = l.id AND o.tenant_id IS NULL
   AND l.tenant_id IS NOT NULL
   AND l.tenant_id <> (SELECT id FROM saas_tenants WHERE slug = 'orbit');
ALTER TABLE email_optouts DROP CONSTRAINT IF EXISTS email_optouts_pkey;
CREATE UNIQUE INDEX IF NOT EXISTS email_optouts_tenant_email
  ON email_optouts(COALESCE(tenant_id, 0), email);

ALTER TABLE email_campaigns DROP CONSTRAINT IF EXISTS email_campaigns_status_check;
ALTER TABLE email_campaigns ADD CONSTRAINT email_campaigns_status_check
  CHECK (status IN ('sending', 'sent', 'failed', 'skipped'));

CREATE INDEX IF NOT EXISTS outbound_emails_tenant_campaign
  ON outbound_emails(tenant_id, campaign_id);
CREATE INDEX IF NOT EXISTS outbound_emails_tenant_lead
  ON outbound_emails(tenant_id, lead_id, created_at DESC);
