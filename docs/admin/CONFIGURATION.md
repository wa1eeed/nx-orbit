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
- `BLOG_PUBLIC_URL` — Public NX blog origin for platform article links (default `https://nx.sa`).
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
- `WHATSAPP_API_BASE` — Meta WhatsApp Cloud API base override (default `https://graph.facebook.com/v21.0`; tests point it at a local fake). Per-business phone-number id/token/template live in booking settings, never in env.
- `TRUST_PROXY` — Trust proxy headers (Coolify/Traefik).
- `WEBHOOK_SECRET` — Generic webhook signing secret.

## Google Business reputation (module `reputation`)

| Variable | Purpose |
|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | Platform OAuth client id for the one-step Google connect. Coolify env only. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Platform OAuth client secret. Coolify env only, never in the repo or chat. |
| `GOOGLE_OAUTH_REDIRECT_URI` | Optional override; default `{SITE_URL}/api/app/reputation/google/callback`. |
| `GBP_PUBSUB_TOPIC` | Optional Pub/Sub topic for push review notifications; without it sync is quota-aware polling. |
| `GBP_API_BASE` | Test fake override for the Business Information API base. |
| `GBP_ACCOUNTS_BASE` | Test fake override for the Account Management API base. |
| `GBP_REVIEWS_BASE` | Test fake override for the reviews/posts API base. |
| `GOOGLE_OAUTH_BASE` | Test fake override for the OAuth token endpoint base. |

Live Google also needs Business Profile API approval for the platform
project; until then the module works locally (manual/CSV import,
review-request link/QR, drafts, analysis, reports) and external
actions refuse or stay `pending_google`.
