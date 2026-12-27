-- NX Orbit settings identity (2026-12-27): the copied hub seeded NX-website
-- defaults. Align what surfaces in the Orbit dashboard; invent nothing.
UPDATE settings SET value = jsonb_set(value, '{code_prefix}', '"ORB-A"')
 WHERE key = 'hub_affiliate' AND value->>'code_prefix' = 'NX-A';
-- Public assistant belongs to the NX website, not Orbit: keep it off.
INSERT INTO settings(key, value) VALUES ('public_mcp', '{"enabled":false}'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = settings.value || '{"enabled":false}'::jsonb;
-- No scheduled content executor runs on Orbit.
UPDATE content_streams SET enabled = false WHERE enabled;
-- MCP identity: Muse فارس (one-time rename of the copied 'Claude' seed).
UPDATE users SET full_name = 'Muse فارس'
 WHERE email = 'mcp-agent@system.orbit.nx.sa' AND full_name IN ('MCP agent', 'Claude');
UPDATE api_tokens SET name = 'Muse فارس', client_type = 'muse'
 WHERE name IN ('Claude', 'MCP agent') AND client_type IN ('claude', 'env');
