# Configuration

Environment variables read by `backend/src` (names only — never commit values).
Tap keys are **not** environment variables: platform keys live in super-admin
Settings → Payments and each tenant's store keys in panel Settings, both sealed
at rest. The docs-sync test fails if code reads a variable missing here.

- `ADMIN_EMAIL` — First super-admin email (seed).
- `ADMIN_NAME` — First super-admin name (seed).
- `ADMIN_PASSWORD` — First super-admin password (seed; remove after first sign-in).
- `ADMIN_PASSWORD_RESET` — Set once to reset the super-admin password on boot.
- `BACKUP_R2_ACCESS_KEY_ID` — Backup storage access key.
- `BACKUP_R2_ACCOUNT_ID` — Backup storage account id.
- `BACKUP_R2_BUCKET` — Backup bucket.
- `BACKUP_R2_ENDPOINT` — Backup storage endpoint.
- `BACKUP_R2_PREFIX` — Backup object prefix.
- `BACKUP_R2_SECRET_ACCESS_KEY` — Backup storage secret.
- `BLOG_INTERNAL_URL` — Blog app internal URL.
- `BLOG_URL` — Blog app public URL.
- `CONTENT_TEST_ORIGIN` — Test-only content origin.
- `COOKIE_DOMAIN` — Cookie domain override.
- `DATABASE_URL` — PostgreSQL connection string (required).
- `HUB_PROXY_SECRET` — Shared secret for proxied hub calls.
- `IP_SALT` — Salt for hashing visitor IPs in statistics.
- `MAIL_ADMIN` — Admin notification address.
- `MAIL_FROM` — Sender address.
- `MAIL_REPLY_TO` — Reply-to address.
- `MCP_EXTRA_ROLES` — Extra hub MCP roles.
- `MCP_TOKEN` — Hub assistant token.
- `MCP_TOKEN_SCOPES` — Hub assistant token scopes.
- `MEDIA_HOSTS` — Allowed external media hosts.
- `MONID_API_BASE` — Verification provider base URL override.
- `MONID_API_KEY` — Verification-center provider key (free endpoints only).
- `NODE_ENV` — `production` in deployment.
- `ORBIT_DEMO_SEED` — Seed demo catalogue data.
- `PGHOST` — PostgreSQL host (when not using DATABASE_URL).
- `PGPASSWORD` — PostgreSQL password.
- `PGPORT` — PostgreSQL port.
- `PGSSLMODE` — PostgreSQL SSL mode.
- `PGUSER` — PostgreSQL user.
- `PG_DUMP_PATH` — Path to pg_dump for backups.
- `PG_POOL_MAX` — Connection pool size.
- `PORT` — HTTP port (default 4000).
- `PUBLIC_MCP_BLOG_RSS_URL` — Blog feed read by the public assistant.
- `PUBLIC_MCP_ENABLED` — Enable the public assistant endpoint.
- `PUBLIC_ORIGIN` — Public origin override.
- `R2_ACCESS_KEY_ID` — Media storage access key.
- `R2_ACCOUNT_ID` — Storage account id.
- `R2_BUCKET` — Media bucket.
- `R2_ENDPOINT` — Object-storage endpoint for media uploads.
- `R2_OLD_PUBLIC_URLS` — Legacy public media bases still recognised.
- `R2_PUBLIC_URL` — Public media base URL.
- `R2_SECRET_ACCESS_KEY` — Media storage secret.
- `RESEND_API_KEY` — Resend key for outgoing mail; without it mail features say so honestly and invite links are shown to copy.
- `RESEND_INBOUND_SECRET` — Svix secret verifying inbound mail webhooks.
- `RESET_TOKEN_MINUTES` — Password-reset token lifetime override.
- `SAAS_BASE_DOMAIN` — Base domain for tenant subdomains (default derived from SITE_URL host).
- `SESSION_SECRET` — Session signing secret.
- `SETTINGS_ENCRYPTION_KEY` — Key sealing stored provider secrets (Tap keys) at rest.
- `SITE_URL` — Public origin, e.g. `https://orbit.nx.sa`; used in links, webhooks, invite/reset URLs.
- `STANDARDS_DIR` — Design-standards directory read by admin tooling.
- `TAP_API_BASE` — Tap API base override (tests point it at a local fake).
- `TRUST_PROXY` — Trust proxy headers (Coolify/Traefik).
- `WEBHOOK_SECRET` — Generic webhook signing secret.

## Buffer sync and API quota guard

Buffer is the platform owner's social publishing connection (super admin →
AI & connections → Blog & social → Buffer card); subscribers have no Buffer
keys today, and the scheduled content engine stays off in Orbit until the
owner enables it. The free Buffer plan allows 10 queued posts per channel
but only 3,000 API calls per rolling 30 days, so sync is scheduled, not
polled: automatic sync runs at editable Asia/Riyadh times (default 08:00,
14:00, 19:30, 23:40; 1–12 per day, one combined posts query per sync,
≈120 calls/month by default). Settings live in
`content_connections.buffer.sync` (`enabled`, `times`, `monthly_budget`
default 2400, `pause_hours` default 12, `publish_probe_hours` default 1,
allowed 0–12). Runtime state (rolling 30-day call counter, pause, last
sync, last publish probe) lives in `buffer_api_usage`, scoped per Buffer
account (organization id, else key fingerprint): reaching the budget
pauses automatic sync only, while a Buffer 429 opens a circuit breaker
pausing automatic sync for the full `pause_hours`. Publishing may probe
through that pause with at most one otherwise-deliverable approved post
per `publish_probe_hours` interval (first probe one interval after the
pause started; 0 = full pause), only when a post is waiting — no waiting
post means no call, and a probe never triggers a sync. A successful probe
clears the pause, another 429 renews it and spaces the next probe, and a
non-429 failure keeps the existing fail handling while still spending the
probe; probe calls are counted like any other. One explicit manual
sync/test probe by the owner is also allowed through the pause. The
Buffer card status shows the pause end and the next publish-probe time.
Tenant social posts (`content_items.tenant_id` set) are never delivered
through the owner's Buffer connection.
