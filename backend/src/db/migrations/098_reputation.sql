-- Google Business reputation module (2026-12-31): reviews, reply drafts
-- with approval, complaints analysis, Google posts, profile management,
-- alerts, reports, Q&A. Every row is tenant-scoped; a foreign id answers
-- 404. Google tokens are sealed (core/secrets), never returned to any UI.
-- Live Google calls need platform env (GOOGLE_OAUTH_CLIENT_ID/SECRET and
-- GBP API approval); without them the module works locally (manual/CSV
-- import, review-request link/QR, drafts, analysis, reports) and every
-- external action refuses honestly.

INSERT INTO permissions(key, description, is_financial) VALUES
 ('reputation.read','Read Google Business reputation (reviews, posts, profile, reports)',false),
 ('reputation.manage','Manage Google Business reputation (replies, posts, profile, connection)',false)
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions(role_key, permission_key)
 SELECT 'super_admin', key FROM permissions WHERE key LIKE 'reputation.%' ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_key, permission_key) VALUES
 ('marketing_manager','reputation.read'),('marketing_manager','reputation.manage'),
 ('marketing_editor','reputation.read'),('marketing_editor','reputation.manage'),
 ('sales_agent','reputation.read')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS rep_connections (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'google',
  status TEXT NOT NULL DEFAULT 'not_connected'
    CHECK (status IN ('not_connected','pending_approval','connected','expired','manual')),
  google_account_id TEXT,
  google_account_email TEXT,
  scopes TEXT,
  access_token_sealed TEXT,
  refresh_token_sealed TEXT,
  token_expires_at TIMESTAMPTZ,
  pubsub_topic TEXT,
  notifications_mode TEXT NOT NULL DEFAULT 'polling'
    CHECK (notifications_mode IN ('pubsub','polling')),
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  review_link TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, provider)
);

CREATE TABLE IF NOT EXISTS rep_locations (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  connection_id BIGINT REFERENCES rep_connections(id) ON DELETE SET NULL,
  google_location_id TEXT,
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  website TEXT,
  description TEXT,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  hours JSONB NOT NULL DEFAULT '{}'::jsonb,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  verification_status TEXT NOT NULL DEFAULT 'unknown',
  rating NUMERIC(3,2),
  reviews_count INT NOT NULL DEFAULT 0,
  branch_id BIGINT REFERENCES orbit_booking_branches(id) ON DELETE SET NULL,
  match_status TEXT NOT NULL DEFAULT 'unmatched'
    CHECK (match_status IN ('suggested','confirmed','unmatched')),
  match_score INT,
  google_sync_status TEXT NOT NULL DEFAULT 'local_only'
    CHECK (google_sync_status IN ('local_only','pending_google','synced','failed')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('google','manual')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS rep_locations_tenant_google
  ON rep_locations(tenant_id, google_location_id) WHERE google_location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS rep_locations_tenant ON rep_locations(tenant_id, id);

CREATE TABLE IF NOT EXISTS rep_reviews (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  location_id BIGINT REFERENCES rep_locations(id) ON DELETE SET NULL,
  google_review_id TEXT,
  author_name TEXT,
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  text TEXT,
  lang TEXT,
  reviewed_at TIMESTAMPTZ,
  areas JSONB NOT NULL DEFAULT '[]'::jsonb,
  severity TEXT NOT NULL DEFAULT 'normal'
    CHECK (severity IN ('normal','high','critical')),
  wont_return BOOLEAN NOT NULL DEFAULT false,
  staff_mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
  reply_text TEXT,
  reply_status TEXT NOT NULL DEFAULT 'none'
    CHECK (reply_status IN ('none','draft','pending_approval','approved','published','failed')),
  reply_source TEXT CHECK (reply_source IN ('template','generated','manual','auto')),
  publish_status TEXT NOT NULL DEFAULT 'local_only'
    CHECK (publish_status IN ('local_only','pending_google','published','failed')),
  imported_via TEXT NOT NULL DEFAULT 'manual'
    CHECK (imported_via IN ('google','manual','csv')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS rep_reviews_tenant_google
  ON rep_reviews(tenant_id, google_review_id) WHERE google_review_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS rep_reviews_tenant ON rep_reviews(tenant_id, reviewed_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS rep_reviews_tenant_status ON rep_reviews(tenant_id, reply_status);

CREATE TABLE IF NOT EXISTS rep_reply_settings (
  tenant_id BIGINT PRIMARY KEY REFERENCES saas_tenants(id) ON DELETE CASCADE,
  tone TEXT NOT NULL DEFAULT 'warm' CHECK (tone IN ('warm','formal','brief','apologetic')),
  dialect TEXT NOT NULL DEFAULT 'saudi' CHECK (dialect IN ('saudi','fusha','en')),
  signature TEXT,
  auto_reply_enabled BOOLEAN NOT NULL DEFAULT false,
  band_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  notify JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rep_templates (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  star_min INT NOT NULL DEFAULT 1 CHECK (star_min BETWEEN 1 AND 5),
  star_max INT NOT NULL DEFAULT 5 CHECK (star_max BETWEEN 1 AND 5),
  tone TEXT NOT NULL DEFAULT 'warm',
  body TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rep_templates_tenant ON rep_templates(tenant_id, active, id);

CREATE TABLE IF NOT EXISTS rep_posts (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  location_id BIGINT REFERENCES rep_locations(id) ON DELETE SET NULL,
  apply_all_locations BOOLEAN NOT NULL DEFAULT false,
  title TEXT,
  body TEXT NOT NULL,
  photo_url TEXT,
  cta_type TEXT CHECK (cta_type IN ('learn_more','call','book','order','shop','sign_up')),
  cta_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_approval','scheduled','published','failed')),
  publish_status TEXT NOT NULL DEFAULT 'local_only'
    CHECK (publish_status IN ('local_only','pending_google','published','failed')),
  scheduled_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  google_post_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rep_posts_tenant ON rep_posts(tenant_id, status, scheduled_at);

CREATE TABLE IF NOT EXISTS rep_alerts (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'normal' CHECK (severity IN ('normal','high','critical')),
  title TEXT NOT NULL,
  body TEXT,
  review_id BIGINT REFERENCES rep_reviews(id) ON DELETE CASCADE,
  location_id BIGINT REFERENCES rep_locations(id) ON DELETE SET NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rep_alerts_tenant ON rep_alerts(tenant_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS rep_qa (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  location_id BIGINT REFERENCES rep_locations(id) ON DELETE SET NULL,
  question TEXT NOT NULL,
  answer TEXT,
  status TEXT NOT NULL DEFAULT 'unanswered'
    CHECK (status IN ('unanswered','draft','pending_approval','answered')),
  publish_status TEXT NOT NULL DEFAULT 'local_only'
    CHECK (publish_status IN ('local_only','pending_google','published','failed')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('google','manual')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rep_qa_tenant ON rep_qa(tenant_id, status, id DESC);

CREATE TABLE IF NOT EXISTS rep_audit (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id BIGINT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rep_audit_tenant ON rep_audit(tenant_id, created_at DESC, id DESC);
