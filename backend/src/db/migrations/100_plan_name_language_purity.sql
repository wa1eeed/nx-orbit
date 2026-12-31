-- Plan name language purity (2026-12-31): the demo plans' English names
-- carried the Arabic word for "demo" in parentheses, so the English
-- plans page mixed scripts. Fix name_en only, only where it still has
-- the exact seeded form; prices, modules and limits are untouched.
-- Idempotent: a second run matches nothing.
UPDATE saas_plans SET name_en = 'Demo plan: Starter (demo)'
 WHERE slug = 'demo-starter' AND name_en = 'Demo plan: Starter (تجريبي)';
UPDATE saas_plans SET name_en = 'Demo plan: Growth (demo)'
 WHERE slug = 'demo-growth' AND name_en = 'Demo plan: Growth (تجريبي)';
UPDATE saas_plans SET name_en = 'Demo plan: Pro (demo)'
 WHERE slug = 'demo-pro' AND name_en = 'Demo plan: Pro (تجريبي)';
