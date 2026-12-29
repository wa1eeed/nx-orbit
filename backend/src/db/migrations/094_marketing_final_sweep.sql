-- Marketing/finance final sweep (2026-12-29): a tenant marketer who
-- applies through the tenant's own public program page
-- (/{username}/affiliate) has no platform user account, so the profile
-- itself must carry the contact email the application arrived with.
-- Platform marketers keep their email on users; presenters coalesce.
ALTER TABLE affiliate_profiles
  ADD COLUMN IF NOT EXISTS contact_email TEXT;
CREATE INDEX IF NOT EXISTS affiliate_profiles_tenant_contact_email
  ON affiliate_profiles(tenant_id, lower(contact_email))
  WHERE contact_email IS NOT NULL;
