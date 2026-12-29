-- Tenant AI design v2 (2026-12-29): the tenant's own AI provider key for
-- chat-design in the panel. The key is sealed (AES-256-GCM via
-- core/secrets) and never returned to the browser — only provider/model
-- status. Design v2 spec blocks (background/hero_media/header/motion/
-- pages) live inside the existing draft/published JSONB, no columns needed.
ALTER TABLE tenant_designs ADD COLUMN IF NOT EXISTS ai_provider TEXT;
ALTER TABLE tenant_designs ADD COLUMN IF NOT EXISTS ai_model TEXT;
ALTER TABLE tenant_designs ADD COLUMN IF NOT EXISTS ai_base_url TEXT;
ALTER TABLE tenant_designs ADD COLUMN IF NOT EXISTS ai_key_sealed TEXT;
