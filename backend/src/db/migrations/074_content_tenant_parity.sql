-- Content parity (2026-12-29): the tenant panel mirrors the super-admin
-- content engine exactly, so every content table becomes tenant-scoped.
-- The platform's own rows belong to the platform tenant (slug 'orbit'),
-- exactly like content_items (069) and media_assets (070): backfilled to
-- it, defaulted to it (a still-running old instance keeps writing platform
-- rows during a rolling deploy), then NOT NULL. Every tenant gets its own
-- streams (all OFF), guides (empty until the tenant approves text) and a
-- content-connections row (pinned executor, pass times, own sealed Buffer
-- key, channels, queue limit, sync times, call budget + 429 breaker, media
-- lifecycle policy). Idempotent throughout: safe to re-run by hand.

-- ---------- tenant content connections (one row per tenant) ----------
CREATE TABLE IF NOT EXISTS tenant_content_connections (
  tenant_id                 BIGINT PRIMARY KEY REFERENCES saas_tenants(id) ON DELETE CASCADE,
  assigned_tenant_token_id  BIGINT REFERENCES saas_tenant_api_tokens(id) ON DELETE SET NULL,
  poll_times                JSONB NOT NULL DEFAULT '["05:58","10:58","18:58","23:58"]'::jsonb,
  standby_times             JSONB NOT NULL DEFAULT '["06:00","18:00"]'::jsonb,
  buffer_api_key_sealed     TEXT,             -- core/secrets seal, never returned
  buffer_organization_id    TEXT,
  buffer_organization       TEXT,
  buffer_organizations      JSONB NOT NULL DEFAULT '[]'::jsonb,
  buffer_channels           JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{id,name,service,disconnected,enabled}]
  buffer_queue_limit        INTEGER NOT NULL DEFAULT 10 CHECK (buffer_queue_limit BETWEEN 1 AND 2000),
  buffer_checked_at         TIMESTAMPTZ,
  buffer_sync_times         JSONB NOT NULL DEFAULT '["08:00","14:00","19:30","23:40"]'::jsonb,
  buffer_last_sync_at       TIMESTAMPTZ,
  buffer_sync_error         TEXT,
  buffer_calls_window_start TIMESTAMPTZ,
  buffer_calls_count        INTEGER NOT NULL DEFAULT 0,
  buffer_budget_limit       INTEGER NOT NULL DEFAULT 2400 CHECK (buffer_budget_limit BETWEEN 1 AND 100000),
  buffer_paused_until       TIMESTAMPTZ,      -- 429 circuit breaker (12h)
  media_auto_delete_days    INTEGER NOT NULL DEFAULT 30 CHECK (media_auto_delete_days BETWEEN 1 AND 365),
  media_notice_days         INTEGER NOT NULL DEFAULT 7 CHECK (media_notice_days BETWEEN 0 AND 60),
  media_grace_hours         INTEGER NOT NULL DEFAULT 24 CHECK (media_grace_hours BETWEEN 0 AND 720),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- tenant article versions (the tenant blog's own store) ----------
CREATE TABLE IF NOT EXISTS tenant_article_versions (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  item_id     BIGINT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  slug        TEXT NOT NULL,
  lang        TEXT NOT NULL CHECK (lang IN ('ar','en')),
  version     INTEGER NOT NULL,
  fields      JSONB NOT NULL DEFAULT '{}'::jsonb,
  body        TEXT NOT NULL DEFAULT '',
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, item_id, lang, version)
);
CREATE INDEX IF NOT EXISTS tenant_article_versions_item
  ON tenant_article_versions(tenant_id, item_id, lang, version DESC);

-- Tenant assistant tokens gain the executor pass registry (owner 6.89
-- parity): method, pass/standby times, check-ins and STOP/START orders.
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS pass_method TEXT;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS pass_times JSONB;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS standby_times JSONB;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS last_checkin_at TIMESTAMPTZ;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS last_claim_at TIMESTAMPTZ;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS pending_order TEXT;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS order_issued_at TIMESTAMPTZ;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS order_acknowledged_at TIMESTAMPTZ;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS instant_url TEXT;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS instant_secret TEXT;
ALTER TABLE saas_tenant_api_tokens ADD COLUMN IF NOT EXISTS client_type TEXT NOT NULL DEFAULT 'tenant';

-- ---------- tenant_id on the remaining global content tables ----------
DO $$
DECLARE
  platform_id BIGINT;
  t TEXT;
BEGIN
  SELECT id INTO platform_id FROM saas_tenants WHERE slug = 'orbit';
  FOREACH t IN ARRAY ARRAY[
    'content_streams','content_guides','content_guide_versions',
    'knowledge_entries','knowledge_revisions','content_runs'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id) ON DELETE CASCADE', t);
    EXECUTE format('UPDATE %I SET tenant_id = $1 WHERE tenant_id IS NULL', t) USING platform_id;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET DEFAULT %s', t, platform_id);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET NOT NULL', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I(tenant_id)', t || '_tenant_idx', t);
  END LOOP;
END $$;

-- ---------- composite keys: (tenant_id, key) everywhere ----------
DO $$
DECLARE
  c TEXT;
BEGIN
  -- Drop single-column FKs that pointed at the old global keys.
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE contype = 'f' AND conrelid IN ('content_runs'::regclass, 'content_items'::regclass,
                                          'content_guide_versions'::regclass)
       AND pg_get_constraintdef(oid) LIKE '%REFERENCES content_streams(key)%'
        OR contype = 'f' AND conrelid = 'content_guide_versions'::regclass
       AND pg_get_constraintdef(oid) LIKE '%REFERENCES content_guides(key)%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',
      (SELECT conrelid::regclass::text FROM pg_constraint WHERE conname = c), c);
  END LOOP;
END $$;

ALTER TABLE content_streams DROP CONSTRAINT IF EXISTS content_streams_pkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'content_streams_tenant_key_pk') THEN
    ALTER TABLE content_streams ADD CONSTRAINT content_streams_tenant_key_pk PRIMARY KEY (tenant_id, key);
  END IF;
END $$;
ALTER TABLE content_guides DROP CONSTRAINT IF EXISTS content_guides_pkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'content_guides_tenant_key_pk') THEN
    ALTER TABLE content_guides ADD CONSTRAINT content_guides_tenant_key_pk PRIMARY KEY (tenant_id, key);
  END IF;
END $$;
ALTER TABLE content_guide_versions DROP CONSTRAINT IF EXISTS content_guide_versions_pkey;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'content_guide_versions_tenant_pk') THEN
    ALTER TABLE content_guide_versions ADD CONSTRAINT content_guide_versions_tenant_pk
      PRIMARY KEY (tenant_id, key, version);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'content_guide_versions_guide_fk') THEN
    ALTER TABLE content_guide_versions ADD CONSTRAINT content_guide_versions_guide_fk
      FOREIGN KEY (tenant_id, key) REFERENCES content_guides(tenant_id, key) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'content_runs_stream_fk') THEN
    ALTER TABLE content_runs ADD CONSTRAINT content_runs_stream_fk
      FOREIGN KEY (tenant_id, stream) REFERENCES content_streams(tenant_id, key) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'content_items_stream_fk') THEN
    ALTER TABLE content_items ADD CONSTRAINT content_items_stream_fk
      FOREIGN KEY (tenant_id, stream) REFERENCES content_streams(tenant_id, key) ON DELETE CASCADE;
  END IF;
END $$;

-- Knowledge: key unique per tenant, revisions numbered per tenant.
ALTER TABLE knowledge_entries DROP CONSTRAINT IF EXISTS knowledge_entries_key_key;
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_entries_tenant_key
  ON knowledge_entries(tenant_id, key);
ALTER TABLE knowledge_revisions DROP CONSTRAINT IF EXISTS knowledge_revisions_key_rev_key;
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_revisions_tenant_key_rev
  ON knowledge_revisions(tenant_id, key, rev);
CREATE INDEX IF NOT EXISTS knowledge_revisions_tenant_key
  ON knowledge_revisions(tenant_id, key, rev DESC);

-- Runs: slot uniqueness and the one-open-run guard become per tenant; a run
-- is assigned to a platform connection OR a tenant connection, never both.
ALTER TABLE content_runs DROP CONSTRAINT IF EXISTS content_runs_stream_slot_key_key;
CREATE UNIQUE INDEX IF NOT EXISTS content_runs_tenant_slot
  ON content_runs(tenant_id, stream, slot_key) WHERE slot_key IS NOT NULL;
DROP INDEX IF EXISTS content_runs_one_open;
CREATE UNIQUE INDEX IF NOT EXISTS content_runs_one_open
  ON content_runs(tenant_id, stream)
  WHERE status IN ('queued', 'fired', 'claimed') AND stream <> 'command';
ALTER TABLE content_runs ADD COLUMN IF NOT EXISTS assigned_tenant_token_id
  BIGINT REFERENCES saas_tenant_api_tokens(id) ON DELETE SET NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'content_runs_one_assignee') THEN
    ALTER TABLE content_runs ADD CONSTRAINT content_runs_one_assignee
      CHECK (assigned_token_id IS NULL OR assigned_tenant_token_id IS NULL);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS content_runs_tenant_stream
  ON content_runs(tenant_id, stream, id DESC);

-- Buffer ids are unique inside one Buffer account, not across accounts.
ALTER TABLE content_items DROP CONSTRAINT IF EXISTS content_items_buffer_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS content_items_tenant_buffer
  ON content_items(tenant_id, buffer_id) WHERE buffer_id IS NOT NULL;

-- ---------- channel naming: x becomes twitter (the admin/Buffer name) ----------
UPDATE content_items SET channel = 'twitter' WHERE channel = 'x';
UPDATE content_items SET data = jsonb_set(data, '{channels}',
  (SELECT COALESCE(jsonb_agg(CASE WHEN v = 'x' THEN 'twitter' ELSE v END), '[]'::jsonb)
     FROM jsonb_array_elements_text(data->'channels') AS v))
 WHERE data->'channels' @> '["x"]'::jsonb;
DELETE FROM saas_tenant_social_accounts a
 WHERE a.platform = 'x' AND EXISTS (
   SELECT 1 FROM saas_tenant_social_accounts b
    WHERE b.tenant_id = a.tenant_id AND b.platform = 'twitter' AND b.handle = a.handle);
UPDATE saas_tenant_social_accounts SET platform = 'twitter' WHERE platform = 'x';
DO $$
DECLARE c TEXT;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'saas_tenant_social_accounts'::regclass AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%platform%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE saas_tenant_social_accounts DROP CONSTRAINT %I', c); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saas_tenant_social_accounts_platform_check') THEN
    ALTER TABLE saas_tenant_social_accounts ADD CONSTRAINT saas_tenant_social_accounts_platform_check
      CHECK (platform IN ('twitter','instagram','tiktok','snapchat','linkedin','youtube','facebook','threads','whatsapp','other'));
  END IF;
END $$;

-- A tenant soft-deleted file is deleted in the lifecycle too, so no scan
-- resurrects it as an orphan of another scope.
UPDATE media_assets SET lifecycle_status = 'deleted'
 WHERE deleted_at IS NOT NULL AND lifecycle_status <> 'deleted';

-- ---------- seed every existing tenant: streams OFF, empty guides, row ----------
INSERT INTO content_streams(tenant_id, key, enabled)
SELECT t.id, k, false FROM saas_tenants t
 CROSS JOIN unnest(ARRAY['blog','blog_social','social','command']) AS k
ON CONFLICT (tenant_id, key) DO NOTHING;
INSERT INTO content_guides(tenant_id, key)
SELECT t.id, k FROM saas_tenants t
 CROSS JOIN unnest(ARRAY['blog-guide','blog-run','blog-social-run','social-playbook','social-run']) AS k
ON CONFLICT (tenant_id, key) DO NOTHING;
INSERT INTO tenant_content_connections(tenant_id)
SELECT t.id FROM saas_tenants t WHERE t.slug <> 'orbit'
ON CONFLICT (tenant_id) DO NOTHING;

-- The commands module exists in the registry but no plan granted it, so the
-- tenant Commands page could never open. Growth/Pro gain it (Starter keeps
-- it as a locked selling point, like social/mcp).
UPDATE saas_plans SET modules = modules || '{"commands":true}'::jsonb
 WHERE slug IN ('demo-growth', 'demo-pro');
