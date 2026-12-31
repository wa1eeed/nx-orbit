-- Reputation plan gate fix (2026-12-31): migration 098 added the
-- reputation module but never added it to any plan, so every tenant
-- panel showed the upgrade gate. Owner decision: سمعة قوقل starts at
-- the middle plan — demo-growth and demo-pro include it, demo-starter
-- and the trial do not. Tenants without it get a read-only sample
-- preview (GET /api/app/reputation/preview) with an upgrade path;
-- every real action stays module-gated. Idempotent.
UPDATE saas_plans SET modules = modules || '{"reputation":true}'::jsonb
 WHERE slug IN ('demo-growth', 'demo-pro');
